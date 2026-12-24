<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;

/**
 * Referral links (`affiliate_links`). A link is identified by its public code (AFF-7K2M9Q or a
 * custom code), never by its row id. Affiliates manage only their own links; staff need the
 * affiliate_links.* permissions. Codes are unique across links *and* partner codes (both can
 * be used as ?ref=) and can't change once created, so shared links keep working.
 */
final class AffiliateLinkService
{
    public const LANDINGS = [
        'register' => ['label' => 'Learner sign-up page', 'path' => '/student/register'],
        'login' => ['label' => 'Learner sign-in page', 'path' => '/student/login'],
    ];
    private const MAX_LINKS = 50;
    private const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    private const COLUMNS = 'SELECT l.*, a.partner_code, a.status AS affiliate_status, u.full_name AS affiliate_name,
               c.code AS course_code, c.title AS course_title
          FROM affiliate_links l
          JOIN affiliates a ON a.id = l.affiliate_id
          JOIN users u ON u.id = a.user_id
          LEFT JOIN courses c ON c.id = l.course_id';

    /** The affiliate's default link (used when someone enters their partner code); created if missing. */
    public static function ensureDefault(int $affiliateId): int
    {
        $id = DB::value('SELECT id FROM affiliate_links WHERE affiliate_id = ? AND is_default = 1 ORDER BY id LIMIT 1', [$affiliateId]);
        if ($id) {
            return (int) $id;
        }
        DB::query(
            "INSERT INTO affiliate_links (affiliate_id, name, code, target_url, landing, is_default, status)
             VALUES (?, 'Default link', ?, ?, 'register', 1, 'active')",
            [$affiliateId, self::generateCode(), self::LANDINGS['register']['path']],
        );
        return DB::lastId();
    }

    /** GET /api/affiliate-links — own links (affiliate) or all (staff; ?affiliate=). Stats for ?date_from/date_to. */
    public static function list(Request $request): array
    {
        $own = AffiliateService::scope($request, 'affiliate_links.view');
        $where = ['1 = 1'];
        $params = [];
        if ($own !== null) {
            if ($own['status'] === 'active') {
                self::ensureDefault((int) $own['id']);
            }
            $where[] = 'l.affiliate_id = :own';
            $params['own'] = (int) $own['id'];
        } elseif (($aff = trim((string) $request->query('affiliate', ''))) !== '') {
            $where[] = 'l.affiliate_id = :aff';
            $params['aff'] = AffiliateService::idFromPublic($aff) ?? 0;
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, ['active', 'disabled'], true)) {
            $where[] = 'l.status = :status';
            $params['status'] = $status;
        }
        $q = trim((string) $request->query('search', ''));
        if ($q !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $where[] = '(l.name LIKE :q1 OR l.code LIKE :q2' . ($own === null ? ' OR u.full_name LIKE :q3 OR a.partner_code LIKE :q4' : '') . ')';
            $params += ['q1' => $like, 'q2' => $like] + ($own === null ? ['q3' => $like, 'q4' => $like] : []);
        }
        [$from, $to] = AffiliateService::range($request);
        $rows = DB::all(self::COLUMNS . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY l.is_default DESC, l.status, l.created_at DESC, l.id DESC LIMIT 500', $params);
        $stats = self::stats(array_map(static fn ($r) => (int) $r['id'], $rows), $from, $to);
        $items = array_map(static fn ($r) => self::present($r, $stats[(int) $r['id']] ?? null), $rows);
        $monthStart = gmdate('Y-m-01 00:00:00');
        return [
            'items' => $items,
            'kpis' => [
                'total' => count($rows),
                'active' => count(array_filter($rows, static fn ($r) => $r['status'] === 'active')),
                'disabled' => count(array_filter($rows, static fn ($r) => $r['status'] === 'disabled')),
                'createdThisMonth' => count(array_filter($rows, static fn ($r) => (string) $r['created_at'] >= $monthStart)),
                'clicks' => array_sum(array_column(array_column($items, 'stats'), 'clicks')),
                'referrals' => array_sum(array_column(array_column($items, 'stats'), 'referrals')),
                'conversions' => array_sum(array_column(array_column($items, 'stats'), 'conversions')),
                'revenue' => round(array_sum(array_column(array_column($items, 'stats'), 'revenue')), 2),
                'commission' => round(array_sum(array_column(array_column($items, 'stats'), 'commission')), 2),
            ],
            'landings' => array_map(static fn ($k, $v) => ['value' => $k, 'label' => $v['label'], 'path' => $v['path']], array_keys(self::LANDINGS), self::LANDINGS),
            'courses' => array_map(static fn ($c) => ['id' => (int) $c['id'], 'code' => $c['code'], 'title' => $c['title']],
                DB::all("SELECT id, code, title FROM courses WHERE status = 'active' ORDER BY title")),
        ];
    }

    /** GET /api/affiliate-links/{code} — the link with a daily click / referral / conversion series. */
    public static function show(Request $request, string $code): array
    {
        $own = AffiliateService::scope($request, 'affiliate_links.view');
        $l = self::find($code, $own);
        [$from, $to] = AffiliateService::range($request);
        $id = (int) $l['id'];
        $series = AffiliateService::series(
            [
                'clicks' => ['SELECT DAY{created_at} d, COUNT(*) n FROM referral_clicks WHERE affiliate_link_id = ? AND created_at BETWEEN ? AND ? GROUP BY d', [$id]],
                'referrals' => ['SELECT DAY{COALESCE(registered_at, clicked_at, created_at)} d, COUNT(*) n FROM referrals WHERE affiliate_link_id = ? AND student_id IS NOT NULL AND COALESCE(registered_at, clicked_at, created_at) BETWEEN ? AND ? GROUP BY d', [$id]],
                'conversions' => ["SELECT DAY{converted_at} d, COUNT(*) n FROM referrals WHERE affiliate_link_id = ? AND status = 'converted' AND converted_at BETWEEN ? AND ? GROUP BY d", [$id]],
                'revenue' => ["SELECT DAY{o.placed_at} d, SUM(o.amount_paid - o.amount_refunded) n FROM orders o JOIN referrals r ON r.id = o.referral_id WHERE r.affiliate_link_id = ? AND r.status <> 'rejected' AND o.status IN ('confirmed', 'completed') AND o.placed_at BETWEEN ? AND ? GROUP BY d", [$id]],
            ],
            $from, $to,
        );
        $stats = self::stats([$id], $from, $to)[$id] ?? null;
        return ['link' => self::present($l, $stats), 'range' => ['from' => substr($from, 0, 10), 'to' => substr($to, 0, 10)], 'series' => $series];
    }

    /** POST /api/affiliate-links {name, courseId?, landing?, code?} (+ affiliateId for staff). */
    public static function create(Request $request): array
    {
        $own = AffiliateService::scope($request, 'affiliate_links.create');
        if ($own === null) {
            $affiliateId = AffiliateService::idFromPublic($request->str('affiliateId'));
            $affiliate = $affiliateId ? DB::first('SELECT id, status, partner_code FROM affiliates WHERE id = ?', [$affiliateId]) : null;
            if (!$affiliate) {
                throw HttpException::validation(['affiliateId' => 'Choose an affiliate.']);
            }
        } else {
            $affiliate = $own;
        }
        if ($affiliate['status'] !== 'active') {
            throw HttpException::validation(['status' => 'Only active affiliates can create referral links.'], 'Only active affiliates can create referral links.');
        }
        $errors = [];
        $in = self::readInput($request, $errors, null);
        $code = strtoupper($request->str('code'));
        if ($code !== '') {
            if (!preg_match('/^[A-Z0-9][A-Z0-9-]{3,23}$/', $code)) {
                $errors['code'] = 'Use 4–24 letters, numbers or dashes.';
            } elseif (self::codeTaken($code)) {
                $errors['code'] = 'This code is already in use. Choose another.';
            }
        }
        if ((int) DB::value('SELECT COUNT(*) FROM affiliate_links WHERE affiliate_id = ?', [(int) $affiliate['id']]) >= self::MAX_LINKS) {
            $errors['name'] = 'You can have up to ' . self::MAX_LINKS . ' referral links.';
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $code = $code ?: self::generateCode();
        $id = DB::transaction(function () use ($request, $affiliate, $in, $code): int {
            $by = $request->userId() ?: null;
            DB::query(
                "INSERT INTO affiliate_links (affiliate_id, course_id, name, code, target_url, landing, is_default, status, created_by, updated_by)
                 VALUES (?, ?, ?, ?, ?, ?, 0, 'active', ?, ?)",
                [(int) $affiliate['id'], $in['courseId'], $in['name'], $code, self::LANDINGS[$in['landing']]['path'], $in['landing'], $by, $by],
            );
            $id = DB::lastId();
            ActivityLogger::log($request, 'affiliate_links.created', "Created referral link {$code} \"{$in['name']}\" for {$affiliate['partner_code']}",
                (int) $affiliate['id'], ['link' => $code, 'landing' => $in['landing'], 'course' => $in['courseId']], null, 'affiliate');
            return $id;
        });
        return self::showById($request, $id);
    }

    /** PUT /api/affiliate-links/{code} — name, course and landing page; the code can't change. */
    public static function update(Request $request, string $code): array
    {
        $own = AffiliateService::scope($request, 'affiliate_links.edit');
        $l = self::find($code, $own);
        $errors = [];
        if (array_key_exists('code', $request->input()) && strtoupper($request->str('code')) !== $l['code']) {
            $errors['code'] = "A link's code can't be changed — people may already be using it. Create a new link instead.";
        }
        $in = self::readInput($request, $errors, $l);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $changes = [];
        foreach (['name' => $in['name'], 'course_id' => $in['courseId'], 'landing' => $in['landing']] as $col => $value) {
            if ((string) $value !== (string) $l[$col]) {
                $changes[$col] = $value;
            }
        }
        if ($changes) {
            DB::transaction(function () use ($request, $l, $changes): void {
                $sets = $changes + ['target_url' => self::LANDINGS[$changes['landing'] ?? $l['landing']]['path'], 'updated_by' => $request->userId() ?: null];
                DB::query('UPDATE affiliate_links SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?', [...array_values($sets), (int) $l['id']]);
                ActivityLogger::log($request, 'affiliate_links.updated', "Updated referral link {$l['code']} (" . implode(', ', array_keys($changes)) . ')',
                    (int) $l['affiliate_id'], ['link' => $l['code'], 'fields' => array_keys($changes)], null, 'affiliate');
            });
        }
        return self::showById($request, (int) $l['id']);
    }

    /** POST /api/affiliate-links/{code}/activate|deactivate */
    public static function setStatus(Request $request, string $code, bool $active): array
    {
        $own = AffiliateService::scope($request, 'affiliate_links.edit');
        $l = self::find($code, $own);
        $to = $active ? 'active' : 'disabled';
        if ($l['status'] === $to) {
            throw HttpException::validation(['status' => $active ? 'This link is already active.' : 'This link is already turned off.']);
        }
        if (!$active && (int) $l['is_default'] === 1) {
            throw HttpException::validation(['status' => "Your default link can't be turned off — it's used when people enter your partner code."],
                "The default link can't be turned off.");
        }
        if ($active && $l['affiliate_status'] !== 'active') {
            throw HttpException::validation(['status' => 'Links can only be turned on while the affiliate is active.'], 'Links can only be turned on while the affiliate is active.');
        }
        DB::transaction(function () use ($request, $l, $to, $active): void {
            DB::query('UPDATE affiliate_links SET status = ?, updated_by = ? WHERE id = ?', [$to, $request->userId() ?: null, (int) $l['id']]);
            ActivityLogger::log($request, $active ? 'affiliate_links.activated' : 'affiliate_links.deactivated',
                ($active ? 'Turned on' : 'Turned off') . " referral link {$l['code']}", (int) $l['affiliate_id'], ['link' => $l['code']], null, 'affiliate');
        });
        return self::showById($request, (int) $l['id']);
    }

    /**
     * Clicks, unique visitors, referrals (learners), conversions, orders and revenue per link.
     * @param list<int> $ids
     * @return array<int, array<string, int|float>>
     */
    public static function stats(array $ids, string $from, string $to): array
    {
        if (!$ids) {
            return [];
        }
        $in = implode(',', array_map('intval', $ids));
        $out = [];
        foreach ($ids as $id) {
            $out[$id] = ['clicks' => 0, 'uniqueVisitors' => 0, 'referrals' => 0, 'conversions' => 0, 'orders' => 0, 'revenue' => 0.0, 'commission' => 0.0];
        }
        foreach (DB::all("SELECT affiliate_link_id id, COUNT(*) clicks, COUNT(DISTINCT visitor_hash) visitors FROM referral_clicks
                           WHERE affiliate_link_id IN ({$in}) AND created_at BETWEEN ? AND ? GROUP BY affiliate_link_id", [$from, $to]) as $r) {
            $out[(int) $r['id']]['clicks'] = (int) $r['clicks'];
            $out[(int) $r['id']]['uniqueVisitors'] = (int) $r['visitors'];
        }
        foreach (DB::all("SELECT affiliate_link_id id, SUM(student_id IS NOT NULL AND status <> 'rejected' AND COALESCE(registered_at, created_at) BETWEEN ? AND ?) refs,
                                 SUM(status = 'converted' AND converted_at BETWEEN ? AND ?) conv
                            FROM referrals WHERE affiliate_link_id IN ({$in}) GROUP BY affiliate_link_id", [$from, $to, $from, $to]) as $r) {
            $out[(int) $r['id']]['referrals'] = (int) $r['refs'];
            $out[(int) $r['id']]['conversions'] = (int) $r['conv'];
        }
        foreach (DB::all("SELECT r.affiliate_link_id id, SUM(o.status <> 'cancelled') orders,
                                 COALESCE(SUM(CASE WHEN o.status IN ('confirmed', 'completed') THEN o.amount_paid - o.amount_refunded END), 0) revenue
                            FROM orders o JOIN referrals r ON r.id = o.referral_id
                           WHERE r.affiliate_link_id IN ({$in}) AND r.status <> 'rejected' AND o.placed_at BETWEEN ? AND ? GROUP BY r.affiliate_link_id", [$from, $to]) as $r) {
            $out[(int) $r['id']]['orders'] = (int) $r['orders'];
            $out[(int) $r['id']]['revenue'] = round((float) $r['revenue'], 2);
        }
        foreach (DB::all("SELECT r.affiliate_link_id id, COALESCE(SUM(c.amount - c.reversed_amount), 0) commission
                            FROM commissions c JOIN referrals r ON r.id = c.referral_id
                           WHERE r.affiliate_link_id IN ({$in}) AND c.status IN ('pending', 'available', 'paid') AND c.earned_at BETWEEN ? AND ? GROUP BY r.affiliate_link_id", [$from, $to]) as $r) {
            $out[(int) $r['id']]['commission'] = round((float) $r['commission'], 2);
        }
        return $out;
    }

    public static function present(array $l, ?array $stats): array
    {
        $url = self::LANDINGS[$l['landing']]['path'] . '?ref=' . rawurlencode($l['code']) . ($l['course_code'] ? '&course=' . rawurlencode($l['course_code']) : '');
        return [
            'id' => $l['code'],
            'code' => $l['code'],
            'name' => $l['name'],
            'affiliate' => ['id' => AffiliateService::number((int) $l['affiliate_id']), 'name' => $l['affiliate_name'], 'code' => $l['partner_code']],
            'course' => $l['course_id'] ? ['id' => (int) $l['course_id'], 'code' => $l['course_code'], 'title' => $l['course_title']] : null,
            'landing' => $l['landing'],
            'landingLabel' => self::LANDINGS[$l['landing']]['label'],
            /** Relative — React prefixes its own origin, so no domain is hard-coded. */
            'path' => $url,
            'status' => $l['status'],
            'isDefault' => (bool) $l['is_default'],
            'stats' => $stats ?? ['clicks' => 0, 'uniqueVisitors' => 0, 'referrals' => 0, 'conversions' => 0, 'orders' => 0, 'revenue' => 0.0, 'commission' => 0.0],
            'createdAt' => AuthService::iso($l['created_at']),
            'updatedAt' => AuthService::iso($l['updated_at']),
        ];
    }

    public static function codeTaken(string $code): bool
    {
        return (bool) DB::value('SELECT 1 FROM affiliate_links WHERE code = ?', [$code])
            || (bool) DB::value('SELECT 1 FROM affiliates WHERE partner_code = ?', [$code]);
    }

    /** AFF- + 6 characters from an unambiguous alphabet (≈ 10⁹ codes), unique across links and partner codes. */
    public static function generateCode(): string
    {
        do {
            $code = 'AFF-';
            for ($i = 0; $i < 6; $i++) {
                $code .= self::ALPHABET[random_int(0, strlen(self::ALPHABET) - 1)];
            }
        } while (!preg_match('/[A-Z]/', substr($code, 4)) || self::codeTaken($code)); // never all digits (looks like AFF-0001)
        return $code;
    }

    private static function showById(Request $request, int $id): array
    {
        $l = DB::first(self::COLUMNS . ' WHERE l.id = ?', [$id]);
        [$from, $to] = AffiliateService::range($request);
        return self::present($l, self::stats([$id], $from, $to)[$id] ?? null);
    }

    /** @return array<string, mixed> */
    private static function find(string $code, ?array $own): array
    {
        $l = DB::first(self::COLUMNS . ' WHERE l.code = ?', [strtoupper(trim($code))]);
        // Another affiliate's link is reported exactly like a missing one.
        if (!$l || ($own !== null && (int) $l['affiliate_id'] !== (int) $own['id'])) {
            throw HttpException::notFound('Referral link not found.');
        }
        return $l;
    }

    /** @return array{name: string, courseId: ?int, landing: string} */
    private static function readInput(Request $request, array &$errors, ?array $l): array
    {
        $body = $request->input();
        $name = array_key_exists('name', $body) ? preg_replace('/\s+/', ' ', $request->str('name')) : (string) ($l['name'] ?? '');
        if ($name === '' || mb_strlen($name) < 3) {
            $errors['name'] = 'Give the link a name of at least 3 characters.';
        } elseif (mb_strlen($name) > 120) {
            $errors['name'] = 'Keep the name under 120 characters.';
        }
        $landing = array_key_exists('landing', $body) ? $request->str('landing') : (string) ($l['landing'] ?? 'register');
        if (!isset(self::LANDINGS[$landing])) {
            $errors['landing'] = 'Choose a landing page from the list.';
            $landing = 'register';
        }
        $courseId = $l['course_id'] ?? null;
        if (array_key_exists('courseId', $body) || array_key_exists('courseCode', $body)) {
            $raw = $body['courseId'] ?? $body['courseCode'] ?? null;
            if ($raw === null || $raw === '') {
                $courseId = null;
            } else {
                $course = is_numeric($raw)
                    ? DB::first('SELECT id, status FROM courses WHERE id = ?', [(int) $raw])
                    : DB::first('SELECT id, status FROM courses WHERE code = ?', [(string) $raw]);
                if (!$course || $course['status'] !== 'active') {
                    $errors['courseId'] = 'Choose an active course.';
                } else {
                    $courseId = (int) $course['id'];
                }
            }
        }
        return ['name' => (string) $name, 'courseId' => $courseId === null ? null : (int) $courseId, 'landing' => $landing];
    }
}
