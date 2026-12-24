<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Str;
use App\Helpers\Validator;
use App\Middleware\PermissionMiddleware;
use App\Models\Session;
use App\Models\User;

/**
 * Affiliates: a `users` login (role affiliate) plus its `affiliates` row. Staff manage them
 * with the affiliates.* permissions; an affiliate only ever sees their own record (scope()).
 *
 * Status rules: pending → active (approve) | rejected (reject); active ⇄ suspended
 * (suspend / activate); any → inactive (deactivate, login disabled) → active (activate).
 * Only active affiliates generate new attribution. Commission rate is configuration only —
 * commissions are calculated by the (not yet migrated) Commissions module.
 */
final class AffiliateService
{
    public const STATUSES = ['pending', 'active', 'suspended', 'rejected', 'inactive'];
    public const TYPES = ['individual' => 'Individual', 'influencer' => 'Influencer', 'agency' => 'Agency', 'corporate' => 'Corporate'];
    public const PAYOUT_METHODS = ['bank_transfer' => 'Bank transfer', 'jazzcash' => 'JazzCash', 'easypaisa' => 'Easypaisa'];

    private const COLUMNS = 'SELECT a.*, u.uuid AS user_uuid, u.full_name, u.email, u.phone, u.city, u.status AS user_status,
               u.last_login_at, ab.full_name AS approved_by_name
          FROM affiliates a
          JOIN users u ON u.id = a.user_id
          LEFT JOIN users ab ON ab.id = a.approved_by';

    public static function number(int $id): string
    {
        return sprintf('AFF-%04d', $id);
    }

    /** AFF-0001, a partner code (KAMRAN31) or a numeric id → affiliates.id */
    public static function idFromPublic(string $v): ?int
    {
        $v = strtoupper(trim($v));
        if (preg_match('/^AFF-(\d{1,10})$/', $v, $m)) {
            return (int) $m[1];
        }
        if (ctype_digit($v)) {
            return (int) $v;
        }
        if (preg_match('/^[A-Z0-9]{3,30}$/', $v)) {
            $id = DB::value('SELECT id FROM affiliates WHERE partner_code = ?', [$v]);
            return $id ? (int) $id : null;
        }
        return null;
    }

    /**
     * Who's asking: an affiliate gets their own row (and may only ever touch that); anyone else
     * must hold $permission and gets null (= all affiliates).
     * @return array<string, mixed>|null
     */
    public static function scope(Request $request, string $permission): ?array
    {
        if (($request->user['role_slug'] ?? '') === 'affiliate') {
            $a = DB::first('SELECT * FROM affiliates WHERE user_id = ?', [$request->userId()]);
            if (!$a) {
                throw HttpException::forbidden('No affiliate account is linked to this sign-in.');
            }
            return $a;
        }
        PermissionMiddleware::authorize($request, $permission);
        return null;
    }

    // ------------------------------------------------------------------ dates & series

    /**
     * date_from / date_to (business-calendar days) → UTC bounds. Defaults to the last 30 days.
     * @return array{0: string, 1: string, 2: string, 3: string} UTC from, UTC to, first day, last day
     */
    public static function range(Request $request, string $fromKey = 'date_from', string $toKey = 'date_to'): array
    {
        $day = '/^\d{4}-\d{2}-\d{2}$/';
        $today = Dates::today();
        $to = (string) $request->query($toKey, '');
        $from = (string) $request->query($fromKey, '');
        $to = preg_match($day, $to) && $to <= $today ? $to : $today;
        $from = preg_match($day, $from) ? $from : gmdate('Y-m-d', strtotime("{$to} -29 days"));
        if ($from > $to) {
            $from = $to;
        }
        if ($from < '2015-01-01') {
            $from = '2015-01-01';
        }
        return [Dates::dayBoundUtc($from), Dates::dayBoundUtc($to, true), $from, $to];
    }

    /**
     * Bucketed series (day ≤ 62 days, week ≤ 190, else month) from queries that select
     * `DAY{expr} d, … n` and end with `BETWEEN ? AND ?` (UTC bounds appended here).
     * @param array<string, array{0: string, 1: list<mixed>}> $defs metric => [sql, params]
     * @return list<array<string, mixed>>
     */
    public static function series(array $defs, string $fromUtc, string $toUtc): array
    {
        $off = Dates::offsetSeconds();
        $fromDay = gmdate('Y-m-d', strtotime($fromUtc . ' UTC') + $off);
        $toDay = gmdate('Y-m-d', strtotime($toUtc . ' UTC') + $off);
        $days = (int) round((strtotime($toDay) - strtotime($fromDay)) / 86400) + 1;
        $grain = $days <= 62 ? 'day' : ($days <= 190 ? 'week' : 'month');
        $bucket = static function (string $d) use ($grain): string {
            return match ($grain) {
                'day' => $d,
                'week' => gmdate('Y-m-d', strtotime($d) - ((int) gmdate('N', strtotime($d)) - 1) * 86400),
                default => substr($d, 0, 7) . '-01',
            };
        };
        $points = [];
        for ($t = strtotime($fromDay); $t <= strtotime($toDay); $t += 86400) {
            $k = $bucket(gmdate('Y-m-d', $t));
            if (!isset($points[$k])) {
                $points[$k] = ['date' => $k, 'label' => match ($grain) {
                    'day' => gmdate('d M', strtotime($k)),
                    'week' => 'Wk ' . gmdate('d M', strtotime($k)),
                    default => gmdate('M Y', strtotime($k)),
                }] + array_fill_keys(array_keys($defs), 0);
            }
        }
        foreach ($defs as $metric => [$sql, $params]) {
            $sql = (string) preg_replace('/DAY\{(.+?)\}/', "DATE(DATE_ADD($1, INTERVAL {$off} SECOND))", $sql);
            foreach (DB::all($sql, [...$params, $fromUtc, $toUtc]) as $row) {
                $k = $bucket((string) $row['d']);
                if (isset($points[$k])) {
                    $points[$k][$metric] += in_array($metric, ['revenue', 'commission'], true) ? round((float) $row['n'], 2) : (int) $row['n'];
                }
            }
        }
        return array_values(array_map(static fn ($p) => $p + ['granularity' => $grain], $points));
    }

    /**
     * Clicks, leads (every referral: visitors + sign-ups), sign-ups, conversions, orders and
     * revenue (net paid on paid attributed orders) inside the window. Null affiliate = all.
     * @return array<string, int|float>
     */
    public static function totals(?int $affiliateId, string $from, string $to): array
    {
        $a = $affiliateId === null ? '1 = 1' : 'l.affiliate_id = ' . (int) $affiliateId;
        $r = $affiliateId === null ? '1 = 1' : 'r.affiliate_id = ' . (int) $affiliateId;
        $o = ($affiliateId === null ? 'o.affiliate_id IS NOT NULL' : 'o.affiliate_id = ' . (int) $affiliateId) . ' AND ' . ReferralService::COUNTED;
        $clicks = DB::first("SELECT COUNT(*) n, COUNT(DISTINCT c.visitor_hash) v FROM referral_clicks c JOIN affiliate_links l ON l.id = c.affiliate_link_id
                              WHERE {$a} AND c.created_at BETWEEN ? AND ?", [$from, $to]);
        $refs = DB::first(
            "SELECT SUM(COALESCE(r.clicked_at, r.created_at) BETWEEN ? AND ?) leads,
                    SUM(r.student_id IS NOT NULL AND r.status <> 'rejected' AND COALESCE(r.registered_at, r.created_at) BETWEEN ? AND ?) signups,
                    SUM(r.status = 'converted' AND r.converted_at BETWEEN ? AND ?) conversions
               FROM referrals r WHERE {$r}",
            [$from, $to, $from, $to, $from, $to],
        );
        $orders = DB::first(
            "SELECT SUM(o.status <> 'cancelled') orders, COALESCE(SUM(CASE WHEN o.status IN ('confirmed', 'completed') THEN o.amount_paid - o.amount_refunded END), 0) revenue,
                    SUM(o.status IN ('confirmed', 'completed')) paid
               FROM orders o WHERE {$o} AND o.placed_at BETWEEN ? AND ?",
            [$from, $to],
        );
        $signups = (int) ($refs['signups'] ?? 0);
        $conversions = (int) ($refs['conversions'] ?? 0);
        return [
            'clicks' => (int) ($clicks['n'] ?? 0),
            'uniqueVisitors' => (int) ($clicks['v'] ?? 0),
            'leads' => (int) ($refs['leads'] ?? 0),
            'signups' => $signups,
            'conversions' => $conversions,
            'orders' => (int) ($orders['orders'] ?? 0),
            'paidOrders' => (int) ($orders['paid'] ?? 0),
            'revenue' => round((float) ($orders['revenue'] ?? 0), 2),
            'conversionRate' => $signups ? round($conversions / $signups * 100, 1) : 0.0,
            'commission' => CommissionService::summary($affiliateId, $from, $to),
        ];
    }

    // ------------------------------------------------------------------ staff: list / show

    /**
     * GET /api/affiliates — search (name, email, code), status, date_from/to (joined), period
     * (metrics window: 30d|90d|12m|all), sort (name|joined|clicks|leads|signups|conversions|revenue|status), direction, page, per_page.
     */
    public static function list(Request $request): array
    {
        ReferralService::expireStale();
        CommissionService::releaseDue($request);
        $counted = ReferralService::COUNTED;
        [$mf, $mt] = self::periodBounds((string) $request->query('period', 'all'));
        $where = ['1 = 1'];
        $params = [];
        $q = trim((string) $request->query('search', ''));
        if ($q !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $where[] = '(u.full_name LIKE :q1 OR u.email LIKE :q2 OR a.partner_code LIKE :q3 OR a.contact_person LIKE :q4'
                . (($id = self::idFromPublic($q)) !== null && str_starts_with(strtoupper($q), 'AFF-') ? ' OR a.id = :qid' : '') . ')';
            $params += ['q1' => $like, 'q2' => $like, 'q3' => $like, 'q4' => $like];
            if ($id !== null && str_starts_with(strtoupper($q), 'AFF-')) {
                $params['qid'] = $id;
            }
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, self::STATUSES, true)) {
            $where[] = 'a.status = :status';
            $params['status'] = $status;
        }
        $type = (string) $request->query('type', '');
        if (isset(self::TYPES[$type])) {
            $where[] = 'a.partner_type = :type';
            $params['type'] = $type;
        }
        foreach (['date_from' => '>=', 'date_to' => '<='] as $key => $op) {
            $d = (string) $request->query($key, '');
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $d)) {
                $where[] = "a.created_at {$op} :{$key}";
                $params[$key] = Dates::dayBoundUtc($d, $op === '<=');
            }
        }
        $page = max(1, (int) ($request->query('page') ?? 1));
        $per = min(100, max(1, (int) ($request->query('per_page') ?? 10)));
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $sort = match ((string) $request->query('sort', 'joined')) {
            'name' => "u.full_name {$dir}",
            'status' => "FIELD(a.status, 'pending', 'active', 'suspended', 'inactive', 'rejected') {$dir}, u.full_name ASC",
            'clicks' => "clicks {$dir}, u.full_name ASC",
            'leads' => "leads {$dir}, u.full_name ASC",
            'signups' => "signups {$dir}, u.full_name ASC",
            'conversions' => "conversions {$dir}, u.full_name ASC",
            'revenue' => "revenue {$dir}, u.full_name ASC",
            'commission' => "commission {$dir}, u.full_name ASC",
            default => "a.created_at {$dir}, a.id {$dir}",
        };
        $metrics = ", (SELECT COUNT(*) FROM referral_clicks c JOIN affiliate_links l ON l.id = c.affiliate_link_id WHERE l.affiliate_id = a.id AND c.created_at BETWEEN :m1 AND :m2) AS clicks,
                     (SELECT COUNT(*) FROM referrals r WHERE r.affiliate_id = a.id AND COALESCE(r.clicked_at, r.created_at) BETWEEN :m3 AND :m4) AS leads,
                     (SELECT COUNT(*) FROM referrals r WHERE r.affiliate_id = a.id AND r.student_id IS NOT NULL AND r.status <> 'rejected' AND COALESCE(r.registered_at, r.created_at) BETWEEN :m5 AND :m6) AS signups,
                     (SELECT COUNT(*) FROM referrals r WHERE r.affiliate_id = a.id AND r.status = 'converted' AND r.converted_at BETWEEN :m7 AND :m8) AS conversions,
                     (SELECT COUNT(*) FROM orders o WHERE o.affiliate_id = a.id AND o.status <> 'cancelled' AND {$counted} AND o.placed_at BETWEEN :m9 AND :m10) AS orders,
                     (SELECT COALESCE(SUM(o.amount_paid - o.amount_refunded), 0) FROM orders o WHERE o.affiliate_id = a.id AND o.status IN ('confirmed', 'completed') AND {$counted} AND o.placed_at BETWEEN :m11 AND :m12) AS revenue,
                     (SELECT COALESCE(SUM(c.amount - c.reversed_amount), 0) FROM commissions c WHERE c.affiliate_id = a.id AND c.status IN ('pending', 'available', 'paid') AND c.earned_at BETWEEN :m13 AND :m14) AS commission";
        $mParams = [];
        for ($i = 1; $i <= 14; $i += 2) {
            $mParams["m{$i}"] = $mf;
            $mParams['m' . ($i + 1)] = $mt;
        }
        $sqlWhere = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM affiliates a JOIN users u ON u.id = a.user_id WHERE {$sqlWhere}", $params);
        $base = str_replace(' FROM affiliates a', "{$metrics} FROM affiliates a", self::COLUMNS);
        $rows = DB::all("{$base} WHERE {$sqlWhere} ORDER BY {$sort} LIMIT {$per} OFFSET " . (($page - 1) * $per), $params + $mParams);

        $counts = DB::first("SELECT COUNT(*) total, SUM(status = 'active') active, SUM(status = 'pending') pending, SUM(status = 'suspended') suspended,
                                    SUM(status = 'rejected') rejected, SUM(status = 'inactive') inactive FROM affiliates") ?? [];
        $top = DB::first("SELECT a.id, u.full_name, SUM(o.amount_paid - o.amount_refunded) revenue, COUNT(*) paid FROM orders o
                            JOIN affiliates a ON a.id = o.affiliate_id JOIN users u ON u.id = a.user_id
                           WHERE o.status IN ('confirmed', 'completed') AND {$counted} AND o.placed_at BETWEEN ? AND ?
                           GROUP BY a.id, u.full_name ORDER BY revenue DESC LIMIT 1", [$mf, $mt]);
        return [
            'items' => array_map(static fn ($r) => self::present($r, true) + ['metrics' => self::metricsOf($r)], $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'stats' => array_map('intval', array_intersect_key($counts, array_flip(['total', 'active', 'pending', 'suspended', 'rejected', 'inactive'])))
                + ['totals' => self::totals(null, $mf, $mt),
                    'top' => $top ? ['id' => self::number((int) $top['id']), 'name' => $top['full_name'], 'revenue' => round((float) $top['revenue'], 2), 'conversions' => (int) $top['paid']] : null],
        ];
    }

    /** GET /api/affiliates/{id} — profile, metrics, links, referrals, attributed orders, activity. */
    public static function show(Request $request, string $public): array
    {
        ReferralService::expireStale();
        CommissionService::releaseDue($request);
        $counted = ReferralService::COUNTED;
        $a = self::find($public);
        $aid = (int) $a['id'];
        $now = gmdate('Y-m-d H:i:s');
        $d30 = gmdate('Y-m-d H:i:s', time() - 30 * 86400);
        $d60 = gmdate('Y-m-d H:i:s', time() - 60 * 86400);
        if ($a['status'] === 'active') {
            AffiliateLinkService::ensureDefault($aid);
        }
        $links = DB::all('SELECT l.*, a.partner_code, a.status AS affiliate_status, u.full_name AS affiliate_name, c.code AS course_code, c.title AS course_title
                            FROM affiliate_links l JOIN affiliates a ON a.id = l.affiliate_id JOIN users u ON u.id = a.user_id LEFT JOIN courses c ON c.id = l.course_id
                           WHERE l.affiliate_id = ? ORDER BY l.is_default DESC, l.created_at DESC', [$aid]);
        $linkStats = AffiliateLinkService::stats(array_map(static fn ($l) => (int) $l['id'], $links), '2000-01-01 00:00:00', $now);
        $referrals = DB::all(self::referralColumns() . ' WHERE r.affiliate_id = ? ORDER BY COALESCE(r.registered_at, r.clicked_at, r.created_at) DESC, r.id DESC LIMIT 100', [$aid]);
        $orders = DB::all(
            "SELECT o.order_number, o.status, o.payment_status, o.total, o.amount_paid, o.amount_refunded, o.placed_at, o.referral_id,
                    s.student_code, s.full_name AS student_name,
                    (SELECT c.title FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS course_title,
                    (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count
               FROM orders o JOIN students s ON s.id = o.student_id WHERE o.affiliate_id = ? ORDER BY o.placed_at DESC, o.id DESC LIMIT 100",
            [$aid],
        );
        $rank = null;
        if ($a['status'] === 'active') {
            $mine = (float) DB::value("SELECT COALESCE(SUM(o.amount_paid - o.amount_refunded), 0) FROM orders o WHERE o.affiliate_id = ? AND o.status IN ('confirmed', 'completed') AND {$counted}", [$aid]);
            $rank = $mine > 0 ? 1 + (int) DB::value(
                "SELECT COUNT(*) FROM (SELECT o.affiliate_id, SUM(o.amount_paid - o.amount_refunded) rev FROM orders o JOIN affiliates x ON x.id = o.affiliate_id
                  WHERE x.status = 'active' AND o.status IN ('confirmed', 'completed') AND {$counted} GROUP BY o.affiliate_id HAVING rev > ?) t",
                [$mine],
            ) : null;
        }
        return [
            'affiliate' => self::present($a, true),
            'metrics' => [
                'lifetime' => self::totals($aid, '2000-01-01 00:00:00', $now),
                'last30' => self::totals($aid, $d30, $now),
                'prev30' => self::totals($aid, $d60, $d30),
            ],
            'rank' => $rank,
            'links' => array_map(static fn ($l) => AffiliateLinkService::present($l, $linkStats[(int) $l['id']] ?? null), $links),
            'referrals' => array_map(static fn ($r) => ReferralService::present($r), $referrals),
            'orders' => array_map(static fn ($o) => [
                'id' => $o['order_number'], 'status' => $o['status'], 'paymentStatus' => $o['payment_status'],
                'student' => ['id' => $o['student_code'], 'name' => $o['student_name']],
                'courseTitle' => $o['course_title'], 'itemCount' => (int) $o['item_count'],
                'total' => (float) $o['total'], 'netPaid' => round((float) $o['amount_paid'] - (float) $o['amount_refunded'], 2),
                'referralId' => $o['referral_id'] ? ReferralService::number((int) $o['referral_id']) : null,
                'countsAsConversion' => in_array($o['status'], ['confirmed', 'completed'], true),
                'placedAt' => AuthService::iso($o['placed_at']),
            ], $orders),
            'activity' => self::activity($aid),
            'wallet' => PermissionMiddleware::allows($request, 'wallets.view') ? WalletService::brief($aid) : null,
            'can' => [
                'edit' => PermissionMiddleware::allows($request, 'affiliates.edit'),
                'approve' => PermissionMiddleware::allows($request, 'affiliates.approve'),
                'suspend' => PermissionMiddleware::allows($request, 'affiliates.suspend'),
                'deactivate' => PermissionMiddleware::allows($request, 'affiliates.delete'),
                'manageLinks' => PermissionMiddleware::allows($request, 'affiliate_links.edit'),
                'reviewReferrals' => PermissionMiddleware::allows($request, 'referrals.edit'),
                'viewCommissions' => PermissionMiddleware::allows($request, 'commissions.view'),
                'viewWallet' => PermissionMiddleware::allows($request, 'wallets.view'),
            ],
            'adminMaxRate' => self::maxRate($request),
        ];
    }

    // ------------------------------------------------------------------ staff: create / update

    /** POST /api/affiliates — staff onboarding (status active or pending). */
    public static function create(Request $request): array
    {
        $errors = [];
        $in = self::readProfile($request, $errors, null, true);
        $status = $request->str('status') ?: 'active';
        if (!in_array($status, ['active', 'pending'], true)) {
            $errors['status'] = 'New affiliates start as active or pending.';
        }
        if ($status === 'active' && !PermissionMiddleware::allows($request, 'affiliates.approve')) {
            $errors['status'] = "You don't have permission to approve affiliates — create it as pending.";
        }
        $code = strtoupper($request->str('referralCode'));
        if ($code !== '') {
            if (!preg_match('/^[A-Z0-9]{4,16}$/', $code)) {
                $errors['referralCode'] = 'Use 4–16 letters and numbers.';
            } elseif (AffiliateLinkService::codeTaken($code)) {
                $errors['referralCode'] = 'This code is already used by another affiliate or link.';
            }
        }
        $temp = $request->text('temporaryPassword');
        if ($temp !== '' && ($p = Validator::password($temp))) {
            $errors['temporaryPassword'] = $p;
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $code = $code ?: self::suggestCode($in['name']);
        $id = DB::transaction(function () use ($request, $in, $status, $code, $temp): int {
            $by = $request->userId() ?: null;
            DB::query(
                "INSERT INTO users (uuid, full_name, email, phone, password_hash, must_change_password, role_id, city, status, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = 'affiliate'), ?, ?, ?)",
                [Str::uuid(), $in['name'], $in['email'], $in['phone'], password_hash($temp !== '' ? $temp : Str::token(), PASSWORD_DEFAULT),
                    $temp !== '' ? 1 : 0, $in['city'] ?: null, $status === 'active' ? 'active' : 'pending', $by],
            );
            $userId = DB::lastId();
            DB::query(
                'INSERT INTO affiliates (user_id, partner_code, partner_type, contact_person, website, pitch, notes, tier, commission_rate,
                        status, payout_method, payout_bank, payout_account_title, payout_account, approved_at, approved_by, created_by, updated_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$userId, $code, $in['partnerType'], $in['contactPerson'] ?: null, $in['website'] ?: null, $in['pitch'] ?: null, $in['notes'] ?: null,
                    $in['tier'] ?: null, $in['commissionRate'], $status, $in['payout']['method'], $in['payout']['bank'], $in['payout']['accountTitle'],
                    $in['payout']['account'], $status === 'active' ? DB::now() : null, $status === 'active' ? $by : null, $by, $by],
            );
            $aid = DB::lastId();
            if ($status === 'active') {
                AffiliateLinkService::ensureDefault($aid);
            }
            ActivityLogger::log($request, 'affiliates.created', "Created affiliate {$in['name']} ({$code}) as {$status}", $aid,
                ['code' => $code, 'status' => $status, 'hasPassword' => $temp !== ''], null, 'affiliate');
            WalletService::getOrCreateAffiliateWallet($request, $aid);
            return $aid;
        });
        return self::show($request, self::number($id));
    }

    /** PUT /api/affiliates/{id} — profile, tier, commission rate (config), notes, payout details. */
    public static function update(Request $request, string $public): array
    {
        $a = self::find($public);
        $errors = [];
        $body = $request->input();
        if (array_key_exists('referralCode', $body) && strtoupper($request->str('referralCode')) !== $a['partner_code']) {
            $errors['referralCode'] = "The partner code can't be changed — it's in links people already use.";
        }
        if (array_key_exists('status', $body) && $request->str('status') !== $a['status']) {
            $errors['status'] = 'Use approve, reject, suspend, activate or deactivate to change the status.';
        }
        $in = self::readProfile($request, $errors, $a, true);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        self::saveProfile($request, $a, $in, 'affiliates.updated');
        return self::show($request, self::number((int) $a['id']));
    }

    // ------------------------------------------------------------------ status actions

    public static function approve(Request $request, string $public): array
    {
        return self::transition($request, $public, 'active', ['pending', 'rejected'], 'affiliates.approved', 'Approved');
    }

    public static function reject(Request $request, string $public): array
    {
        return self::transition($request, $public, 'rejected', ['pending'], 'affiliates.rejected', 'Rejected', true);
    }

    public static function suspend(Request $request, string $public): array
    {
        return self::transition($request, $public, 'suspended', ['active'], 'affiliates.suspended', 'Suspended', true);
    }

    public static function activate(Request $request, string $public): array
    {
        return self::transition($request, $public, 'active', ['suspended', 'inactive'], 'affiliates.activated', 'Reactivated');
    }

    public static function deactivate(Request $request, string $public): array
    {
        return self::transition($request, $public, 'inactive', ['pending', 'active', 'suspended'], 'affiliates.deactivated', 'Deactivated');
    }

    /** @param list<string> $from */
    private static function transition(Request $request, string $public, string $to, array $from, string $action, string $verb, bool $needsReason = false): array
    {
        $a = self::find($public);
        $reason = $request->str('reason');
        if ($needsReason && $reason === '') {
            throw HttpException::validation(['reason' => 'Give a reason — the affiliate and other staff will see it.']);
        }
        if (mb_strlen($reason) > 255) {
            throw HttpException::validation(['reason' => 'Keep the reason under 255 characters.']);
        }
        if (!in_array($a['status'], $from, true)) {
            $msg = "A {$a['status']} affiliate can't be " . strtolower($verb) . '.';
            throw HttpException::validation(['status' => $msg], $msg);
        }
        DB::transaction(function () use ($request, $a, $to, $action, $verb, $reason): void {
            $aid = (int) $a['id'];
            $by = $request->userId() ?: null;
            $now = DB::now();
            $sets = ['status' => $to, 'status_reason' => $reason !== '' ? $reason : null, 'updated_by' => $by];
            match ($to) {
                'active' => $sets += $a['approved_at'] === null || $a['status'] === 'rejected' ? ['approved_at' => $now, 'approved_by' => $by, 'rejected_at' => null] : [],
                'rejected' => $sets += ['rejected_at' => $now],
                'suspended' => $sets += ['suspended_at' => $now],
                default => null,
            };
            DB::query('UPDATE affiliates SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?', [...array_values($sets), $aid]);
            // The login follows: active affiliates can sign in, inactive/rejected ones are signed out.
            $userStatus = match ($to) { 'active', 'suspended' => 'active', 'pending' => 'pending', default => 'inactive' };
            if ($to === 'rejected') {
                $userStatus = 'pending';
            }
            User::setStatus((int) $a['user_id'], $userStatus);
            if (in_array($to, ['rejected', 'inactive'], true)) {
                Session::revokeAllFor((int) $a['user_id']);
            }
            if ($to === 'active') {
                AffiliateLinkService::ensureDefault($aid);
            }
            ActivityLogger::log($request, $action, "{$verb} affiliate {$a['full_name']} ({$a['partner_code']})" . ($reason !== '' ? " — {$reason}" : ''),
                $aid, ['from' => $a['status'], 'to' => $to, 'reason' => $reason ?: null], null, 'affiliate');
        });
        return self::show($request, self::number((int) $a['id']));
    }

    // ------------------------------------------------------------------ public registration

    /** POST /api/affiliates/register — creates a pending affiliate (no session until approved). */
    public static function register(Request $request): array
    {
        MaintenanceMode::publicBusiness();
        // Super Admin → Settings → Registration. Existing affiliates and staff tools aren't affected.
        if (!Config::get('app.registration.affiliate', true)) {
            throw new HttpException(403, 'Partner applications are closed right now. Please contact TST if you would like to partner with us.', null, 'applications_closed');
        }
        $errors = [];
        $in = self::readProfile($request, $errors, null, false);
        $password = $request->text('password');
        if (($p = Validator::password($password, 'Password is required.'))) {
            $errors['password'] = $p;
        }
        if (!$request->input('acceptTerms')) {
            $errors['acceptTerms'] = 'Accept the affiliate terms to apply.';
        }
        if ($errors) {
            throw HttpException::validation($errors, $errors['email'] ?? 'Please correct the highlighted fields.');
        }
        AuthService::signupThrottle($request);
        $code = self::suggestCode($in['name']);
        DB::transaction(function () use ($request, $in, $password, $code): void {
            // The role is always affiliate and the account always starts pending.
            DB::query(
                "INSERT INTO users (uuid, full_name, email, phone, password_hash, role_id, city, status)
                 VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = 'affiliate'), ?, 'pending')",
                [Str::uuid(), $in['name'], $in['email'], $in['phone'], password_hash($password, PASSWORD_DEFAULT), $in['city'] ?: null],
            );
            $userId = DB::lastId();
            DB::query(
                "INSERT INTO affiliates (user_id, partner_code, partner_type, contact_person, website, pitch, status, created_by, updated_by)
                 VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
                [$userId, $code, $in['partnerType'], $in['contactPerson'] ?: null, $in['website'] ?: null, $in['pitch'] ?: null, $userId, $userId],
            );
            $aid = DB::lastId();
            ActivityLogger::log($request, 'affiliates.registered', "Applied to become an affiliate ({$code})", $aid,
                ['code' => $code, 'type' => $in['partnerType']], $userId, 'affiliate');
            WalletService::getOrCreateAffiliateWallet($request, $aid);
        });
        return ['affiliate' => ['code' => $code, 'status' => 'pending', 'name' => $in['name'], 'email' => $in['email']]];
    }

    // ------------------------------------------------------------------ the affiliate's own data

    /** GET /api/affiliates/me */
    public static function me(Request $request): array
    {
        $own = self::requireOwn($request);
        CommissionService::releaseDue($request);
        $aid = (int) $own['id'];
        if ($own['status'] === 'active') {
            AffiliateLinkService::ensureDefault($aid);
        }
        $a = DB::first(self::COLUMNS . ' WHERE a.id = ?', [$aid]);
        $default = DB::first('SELECT l.*, NULL AS course_code, NULL AS course_title, ? AS partner_code, ? AS affiliate_name FROM affiliate_links l
                               WHERE l.affiliate_id = ? AND l.is_default = 1 LIMIT 1', [$a['partner_code'], $a['full_name'], $aid]);
        return [
            'affiliate' => self::present($a, false),
            'lifetime' => self::totals($aid, '2000-01-01 00:00:00', gmdate('Y-m-d H:i:s')),
            'defaultLink' => $default ? AffiliateLinkService::present($default + ['course_id' => null], null) : null,
            'attributionDays' => ReferralService::windowDays(),
            'commission' => CommissionService::summary($aid, '2000-01-01 00:00:00', gmdate('Y-m-d H:i:s')) + ['validationDays' => CommissionService::validationDays()],
        ];
    }

    /** PUT /api/affiliates/me — name, phone, city, website and payout details only. */
    public static function updateMe(Request $request): array
    {
        $own = self::requireOwn($request);
        $a = DB::first(self::COLUMNS . ' WHERE a.id = ?', [(int) $own['id']]);
        $errors = [];
        $body = $request->input();
        foreach (['status' => 'Your status is managed by TST.', 'commissionRate' => 'Commission rates are set by TST.', 'tier' => 'Tiers are set by TST.',
            'referralCode' => "Your partner code can't be changed.", 'email' => 'Contact support to change your sign-in email.', 'notes' => "This can't be changed."] as $key => $message) {
            if (array_key_exists($key, $body)) {
                $errors[$key] = $message;
            }
        }
        $in = self::readProfile($request, $errors, $a, false, true);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        self::saveProfile($request, $a, $in, 'affiliates.profile_updated');
        return self::me($request);
    }

    /**
     * GET /api/affiliates/me/performance and GET /api/affiliates/performance (staff, ?affiliate=):
     * totals + previous period, series, per-link and per-course rows, recent referrals.
     */
    public static function performance(Request $request, bool $own): array
    {
        ReferralService::expireStale();
        CommissionService::releaseDue($request);
        $counted = ReferralService::COUNTED;
        $aid = null;
        if ($own) {
            $aid = (int) self::requireOwn($request)['id'];
        } elseif (($q = trim((string) $request->query('affiliate', ''))) !== '') {
            $aid = self::idFromPublic($q) ?? 0;
        }
        [$from, $to, $fromDay, $toDay] = self::range($request);
        $span = strtotime($to . ' UTC') - strtotime($from . ' UTC') + 1;
        $prevTo = gmdate('Y-m-d H:i:s', strtotime($from . ' UTC') - 1);
        $prevFrom = gmdate('Y-m-d H:i:s', strtotime($from . ' UTC') - $span);
        $a = $aid === null ? '1 = 1' : 'l.affiliate_id = ' . (int) $aid;
        $r = $aid === null ? '1 = 1' : 'r.affiliate_id = ' . (int) $aid;
        $o = ($aid === null ? 'o.affiliate_id IS NOT NULL' : 'o.affiliate_id = ' . (int) $aid) . ' AND ' . ReferralService::COUNTED;
        $series = self::series([
            'clicks' => ["SELECT DAY{c.created_at} d, COUNT(*) n FROM referral_clicks c JOIN affiliate_links l ON l.id = c.affiliate_link_id WHERE {$a} AND c.created_at BETWEEN ? AND ? GROUP BY d", []],
            'leads' => ["SELECT DAY{COALESCE(r.clicked_at, r.created_at)} d, COUNT(*) n FROM referrals r WHERE {$r} AND COALESCE(r.clicked_at, r.created_at) BETWEEN ? AND ? GROUP BY d", []],
            'signups' => ["SELECT DAY{COALESCE(r.registered_at, r.created_at)} d, COUNT(*) n FROM referrals r WHERE {$r} AND r.student_id IS NOT NULL AND r.status <> 'rejected' AND COALESCE(r.registered_at, r.created_at) BETWEEN ? AND ? GROUP BY d", []],
            'conversions' => ["SELECT DAY{r.converted_at} d, COUNT(*) n FROM referrals r WHERE {$r} AND r.status = 'converted' AND r.converted_at BETWEEN ? AND ? GROUP BY d", []],
            'revenue' => ["SELECT DAY{o.placed_at} d, SUM(o.amount_paid - o.amount_refunded) n FROM orders o WHERE {$o} AND o.status IN ('confirmed', 'completed') AND o.placed_at BETWEEN ? AND ? GROUP BY d", []],
            'commission' => ["SELECT DAY{c.earned_at} d, SUM(c.amount - c.reversed_amount) n FROM commissions c WHERE " . ($aid === null ? '1 = 1' : 'c.affiliate_id = ' . (int) $aid) . " AND c.status IN ('pending', 'available', 'paid') AND c.earned_at BETWEEN ? AND ? GROUP BY d", []],
        ], $from, $to);

        $linkRows = DB::all(
            'SELECT l.*, a.partner_code, a.status AS affiliate_status, u.full_name AS affiliate_name, c.code AS course_code, c.title AS course_title
               FROM affiliate_links l JOIN affiliates a ON a.id = l.affiliate_id JOIN users u ON u.id = a.user_id LEFT JOIN courses c ON c.id = l.course_id
              WHERE ' . $a . ' ORDER BY l.created_at',
        );
        $linkStats = AffiliateLinkService::stats(array_map(static fn ($l) => (int) $l['id'], $linkRows), $from, $to);
        $links = array_map(static fn ($l) => AffiliateLinkService::present($l, $linkStats[(int) $l['id']] ?? null), $linkRows);
        usort($links, static fn ($x, $y) => [$y['stats']['revenue'], $y['stats']['clicks']] <=> [$x['stats']['revenue'], $x['stats']['clicks']]);
        $courses = array_map(static fn ($c) => [
            'courseId' => (int) $c['id'], 'code' => $c['code'], 'title' => $c['title'],
            'orders' => (int) $c['orders'], 'paidOrders' => (int) $c['paid'], 'revenue' => round((float) $c['revenue'], 2),
        ], DB::all(
            "SELECT c.id, c.code, c.title, COUNT(DISTINCT CASE WHEN o.status <> 'cancelled' THEN o.id END) orders,
                    COUNT(DISTINCT CASE WHEN o.status IN ('confirmed', 'completed') THEN o.id END) paid,
                    COALESCE(SUM(CASE WHEN o.status IN ('confirmed', 'completed') THEN oi.total * (o.amount_paid - o.amount_refunded) / NULLIF(o.total, 0) END), 0) revenue
               FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN courses c ON c.id = oi.course_id
              WHERE {$o} AND o.placed_at BETWEEN ? AND ? GROUP BY c.id, c.code, c.title ORDER BY revenue DESC, orders DESC LIMIT 20",
            [$from, $to],
        ));
        $recent = DB::all(self::referralColumns() . " WHERE {$r} ORDER BY COALESCE(r.registered_at, r.clicked_at, r.created_at) DESC, r.id DESC LIMIT 8");
        $leaderboard = [];
        if (!$own && $aid === null) {
            $leaderboard = array_map(static fn ($x) => [
                'id' => self::number((int) $x['id']), 'name' => $x['full_name'], 'code' => $x['partner_code'], 'status' => $x['status'],
                'orders' => (int) $x['orders'], 'revenue' => round((float) $x['revenue'], 2),
                'commission' => round((float) DB::value("SELECT COALESCE(SUM(amount - reversed_amount), 0) FROM commissions WHERE affiliate_id = ? AND status IN ('pending', 'available', 'paid') AND earned_at BETWEEN ? AND ?", [(int) $x['id'], $from, $to]), 2),
            ], DB::all(
                "SELECT a.id, a.partner_code, a.status, u.full_name, COUNT(o.id) orders, COALESCE(SUM(o.amount_paid - o.amount_refunded), 0) revenue
                   FROM affiliates a JOIN users u ON u.id = a.user_id
                   JOIN orders o ON o.affiliate_id = a.id AND o.status IN ('confirmed', 'completed') AND {$counted} AND o.placed_at BETWEEN ? AND ?
                  GROUP BY a.id, a.partner_code, a.status, u.full_name ORDER BY revenue DESC LIMIT 10",
                [$from, $to],
            ));
        }
        return [
            'range' => ['from' => $fromDay, 'to' => $toDay, 'granularity' => $series[0]['granularity'] ?? 'day'],
            'totals' => self::totals($aid, $from, $to),
            'previous' => self::totals($aid, $prevFrom, $prevTo),
            'series' => $series,
            'links' => array_slice($links, 0, 20),
            'courses' => $courses,
            'recentReferrals' => array_map(static fn ($x) => ReferralService::present($x, $own), $recent),
            'leaderboard' => $leaderboard,
            'commission' => CommissionService::summary($aid, $from, $to) + ['validationDays' => CommissionService::validationDays()],
        ];
    }

    // ------------------------------------------------------------------ helpers

    /** @return array<string, mixed> */
    public static function requireOwn(Request $request): array
    {
        if (($request->user['role_slug'] ?? '') !== 'affiliate') {
            throw HttpException::forbidden('This is only available to affiliates.');
        }
        return self::scope($request, 'affiliates.view');
    }

    /** @return array<string, mixed> */
    private static function find(string $public): array
    {
        $id = self::idFromPublic($public);
        $a = $id ? DB::first(self::COLUMNS . ' WHERE a.id = ?', [$id]) : null;
        if (!$a) {
            throw HttpException::notFound('Affiliate not found.');
        }
        return $a;
    }

    private static function referralColumns(): string
    {
        return "SELECT r.*, a.partner_code, au.full_name AS affiliate_name, l.code AS link_code, l.name AS link_name,
                       s.student_code, s.full_name AS student_name, s.email AS student_email,
                       ord.order_number, ord.status AS order_status,
                       (SELECT COUNT(*) FROM orders o2 WHERE o2.referral_id = r.id) AS order_count,
                       (SELECT COALESCE(SUM(o3.amount_paid - o3.amount_refunded), 0) FROM orders o3 WHERE o3.referral_id = r.id AND o3.status IN ('confirmed', 'completed')) AS revenue,
                       (SELECT COUNT(*) FROM referral_clicks c WHERE c.referral_id = r.id) AS click_count,
                       (SELECT COALESCE(SUM(cm.amount - cm.reversed_amount), 0) FROM commissions cm WHERE cm.referral_id = r.id AND cm.status IN ('pending', 'available', 'paid')) AS commission,
                       (SELECT o4.order_number FROM orders o4 WHERE o4.referral_id = r.id ORDER BY o4.placed_at DESC, o4.id DESC LIMIT 1) AS last_order_number,
                       (SELECT o5.status FROM orders o5 WHERE o5.referral_id = r.id ORDER BY o5.placed_at DESC, o5.id DESC LIMIT 1) AS last_order_status
                  FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id JOIN users au ON au.id = a.user_id
                  LEFT JOIN affiliate_links l ON l.id = r.affiliate_link_id LEFT JOIN students s ON s.id = r.student_id
                  LEFT JOIN orders ord ON ord.id = r.order_id";
    }

    /** @return array{0: string, 1: string} */
    private static function periodBounds(string $period): array
    {
        $now = gmdate('Y-m-d H:i:s');
        return match ($period) {
            '30d' => [gmdate('Y-m-d H:i:s', time() - 30 * 86400), $now],
            '90d' => [gmdate('Y-m-d H:i:s', time() - 90 * 86400), $now],
            '12m' => [gmdate('Y-m-d H:i:s', strtotime('-12 months')), $now],
            default => ['2000-01-01 00:00:00', $now],
        };
    }

    /** @return array<string, int|float> */
    private static function metricsOf(array $r): array
    {
        $signups = (int) $r['signups'];
        return [
            'clicks' => (int) $r['clicks'], 'leads' => (int) $r['leads'], 'signups' => $signups,
            'conversions' => (int) $r['conversions'], 'orders' => (int) $r['orders'], 'revenue' => round((float) $r['revenue'], 2),
            'commission' => round((float) ($r['commission'] ?? 0), 2),
            'conversionRate' => $signups ? round((int) $r['conversions'] / $signups * 100, 1) : 0.0,
        ];
    }

    /** @return list<array<string, mixed>> */
    private static function activity(int $aid): array
    {
        $rows = DB::all(
            "SELECT l.id, l.action, l.description, l.created_at, u.full_name AS actor
               FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id
              WHERE (l.target_type = 'affiliate' AND l.target_id = ?)
                 OR (l.target_type = 'referral' AND l.target_id IN (SELECT id FROM referrals WHERE affiliate_id = ?) AND l.action IN ('referrals.attributed', 'referrals.converted', 'referrals.rejected', 'referrals.restored'))
              ORDER BY l.created_at DESC, l.id DESC LIMIT 60",
            [$aid, $aid],
        );
        return array_map(static fn ($l) => [
            'id' => 'log-' . $l['id'],
            'kind' => match (true) {
                str_starts_with($l['action'], 'affiliate_links.') => 'link',
                str_starts_with($l['action'], 'referrals.converted') => 'conversion',
                str_starts_with($l['action'], 'referrals.') => 'referral',
                in_array($l['action'], ['affiliates.created', 'affiliates.registered'], true) => 'account',
                default => 'admin',
            },
            'action' => $l['action'],
            'text' => $l['description'],
            'actor' => $l['actor'] ?? 'System',
            'at' => AuthService::iso($l['created_at']),
        ], $rows);
    }

    private static function maxRate(Request $request): float
    {
        return ($request->user['role_slug'] ?? '') === 'super_admin' ? 100.0 : (float) Config::get('app.referrals.admin_max_commission_rate', 15);
    }

    /**
     * Shared validation for create / update / register / self-service.
     * @return array<string, mixed>
     */
    private static function readProfile(Request $request, array &$errors, ?array $a, bool $staff, bool $self = false): array
    {
        $body = $request->input();
        $pick = static fn (string $key, mixed $current) => array_key_exists($key, $body) ? (is_scalar($body[$key]) ? trim((string) $body[$key]) : '') : (string) ($current ?? '');
        $name = (string) preg_replace('/\s+/', ' ', $pick('name', $a['full_name'] ?? null));
        if ($name === '' || mb_strlen($name) < 3) {
            $errors['name'] = 'Enter the full name (at least 3 characters).';
        } elseif (mb_strlen($name) > 120) {
            $errors['name'] = 'Keep the name under 120 characters.';
        }
        $email = mb_strtolower($self ? (string) ($a['email'] ?? '') : $pick('email', $a['email'] ?? null));
        if (!$self) {
            if (($e = Validator::email($email))) {
                $errors['email'] = $e;
            } elseif (($owner = User::emailOwner($email)) && (int) $owner['id'] !== (int) ($a['user_id'] ?? 0)) {
                $errors['email'] = 'An account with this email already exists.';
            }
        }
        $phone = $pick('phone', $a['phone'] ?? null);
        if (($e = Validator::phone($phone))) {
            $errors['phone'] = $e;
        }
        $city = $pick('city', $a['city'] ?? null);
        if (mb_strlen($city) > 80) {
            $errors['city'] = 'Keep the city under 80 characters.';
        }
        $website = $pick('website', $a['website'] ?? null);
        if ($website !== '' && (mb_strlen($website) > 255 || !preg_match('#^(https?://)?[\w.-]+\.[a-z]{2,}(/\S*)?$#i', $website))) {
            $errors['website'] = 'Enter a website or profile link, e.g. instagram.com/yourname.';
        }
        $type = $pick('partnerType', $a['partner_type'] ?? 'individual') ?: 'individual';
        if (!isset(self::TYPES[$type])) {
            $errors['partnerType'] = 'Choose a partner type.';
        }
        $contact = $pick('contactPerson', $a['contact_person'] ?? null);
        if (mb_strlen($contact) > 120) {
            $errors['contactPerson'] = 'Keep the contact name under 120 characters.';
        }
        $pitch = $pick('pitch', $a['pitch'] ?? null);
        if (mb_strlen($pitch) > 1000) {
            $errors['pitch'] = 'Keep it under 1,000 characters.';
        }
        $in = [
            'name' => $name, 'email' => $email, 'phone' => $phone, 'city' => $city, 'website' => $website,
            'partnerType' => $type, 'contactPerson' => $contact, 'pitch' => $pitch,
            'tier' => (string) ($a['tier'] ?? ''), 'notes' => (string) ($a['notes'] ?? ''),
            'commissionRate' => isset($a['commission_rate']) ? (float) $a['commission_rate'] : ($a === null ? null : null),
            'payout' => [
                'method' => $a['payout_method'] ?? null, 'bank' => $a['payout_bank'] ?? null,
                'accountTitle' => $a['payout_account_title'] ?? null, 'account' => $a['payout_account'] ?? null,
            ],
        ];
        if ($a !== null && $a['commission_rate'] === null) {
            $in['commissionRate'] = null;
        }
        if ($staff) {
            $tier = $pick('tier', $a['tier'] ?? null);
            if (mb_strlen($tier) > 40) {
                $errors['tier'] = 'Keep the tier under 40 characters.';
            }
            $notes = $pick('notes', $a['notes'] ?? null);
            if (mb_strlen($notes) > 2000) {
                $errors['notes'] = 'Keep notes under 2,000 characters.';
            }
            $in['tier'] = $tier;
            $in['notes'] = $notes;
            if (array_key_exists('commissionRate', $body)) {
                $raw = $body['commissionRate'];
                if ($raw === null || $raw === '') {
                    $in['commissionRate'] = null;
                } elseif (!is_numeric($raw) || (float) $raw < 0 || (float) $raw > 100) {
                    $errors['commissionRate'] = 'Enter a rate between 0 and 100%.';
                } elseif ((float) $raw > self::maxRate($request)) {
                    $errors['commissionRate'] = 'Rates above ' . rtrim(rtrim(number_format(self::maxRate($request), 2), '0'), '.') . '% need a Super Admin.';
                } else {
                    $in['commissionRate'] = round((float) $raw, 2);
                }
            }
        }
        if (($staff || $self) && array_key_exists('payout', $body)) {
            $p = is_array($body['payout']) ? $body['payout'] : [];
            $method = is_scalar($p['method'] ?? null) ? trim((string) $p['method']) : '';
            if ($method === '') {
                $in['payout'] = ['method' => null, 'bank' => null, 'accountTitle' => null, 'account' => null];
            } elseif (!isset(self::PAYOUT_METHODS[$method])) {
                $errors['payout.method'] = 'Choose a payout method.';
            } else {
                $title = is_scalar($p['accountTitle'] ?? null) ? trim((string) $p['accountTitle']) : '';
                $account = is_scalar($p['account'] ?? null) ? strtoupper((string) preg_replace('/[\s-]/', '', (string) $p['account'])) : '';
                $bank = is_scalar($p['bank'] ?? null) ? trim((string) $p['bank']) : '';
                // Blank account keeps the saved one (it's never sent back in full).
                if ($account === '' && $method === ($a['payout_method'] ?? null)) {
                    $account = (string) ($a['payout_account'] ?? '');
                }
                if (mb_strlen($title) < 3 || mb_strlen($title) > 120) {
                    $errors['payout.accountTitle'] = 'Enter the full name on the account.';
                }
                if ($method === 'bank_transfer' && !preg_match('/^(PK\d{2}[A-Z]{4}\d{16}|\d{10,20})$/', $account)) {
                    $errors['payout.account'] = 'Enter an IBAN like PK36SCBL0000001123456702 or an account number.';
                } elseif ($method !== 'bank_transfer' && !preg_match('/^(03\d{9}|923\d{9})$/', $account)) {
                    $errors['payout.account'] = 'Enter the mobile wallet number, e.g. 03001234567.';
                }
                if ($method === 'bank_transfer' && ($bank === '' || mb_strlen($bank) > 80)) {
                    $errors['payout.bank'] = 'Enter the bank name.';
                }
                $in['payout'] = ['method' => $method, 'bank' => $method === 'bank_transfer' ? $bank : null, 'accountTitle' => $title, 'account' => $account];
            }
        }
        return $in;
    }

    /** @param array<string, mixed> $in */
    private static function saveProfile(Request $request, array $a, array $in, string $action): void
    {
        $userChanges = array_filter([
            'full_name' => $in['name'] !== $a['full_name'] ? $in['name'] : null,
            'email' => $in['email'] !== $a['email'] ? $in['email'] : null,
            'phone' => $in['phone'] !== (string) $a['phone'] ? $in['phone'] : null,
            'city' => $in['city'] !== (string) $a['city'] ? $in['city'] : null,
        ], static fn ($v) => $v !== null);
        $affChanges = [];
        foreach ([
            'partner_type' => $in['partnerType'], 'contact_person' => $in['contactPerson'] ?: null, 'website' => $in['website'] ?: null,
            'pitch' => $in['pitch'] ?: null, 'tier' => $in['tier'] ?: null, 'notes' => $in['notes'] ?: null, 'commission_rate' => $in['commissionRate'],
            'payout_method' => $in['payout']['method'], 'payout_bank' => $in['payout']['bank'],
            'payout_account_title' => $in['payout']['accountTitle'], 'payout_account' => $in['payout']['account'],
        ] as $col => $value) {
            $cur = $a[$col];
            $same = $col === 'commission_rate' ? ($cur === null ? $value === null : $value !== null && abs((float) $cur - (float) $value) < 0.001) : (string) $cur === (string) ($value ?? '');
            if (!$same) {
                $affChanges[$col] = $value;
            }
        }
        if (!$userChanges && !$affChanges) {
            return;
        }
        DB::transaction(function () use ($request, $a, $userChanges, $affChanges, $action): void {
            if ($userChanges) {
                DB::query('UPDATE users SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($userChanges))) . ' WHERE id = ?', [...array_values($userChanges), (int) $a['user_id']]);
            }
            $affChanges['updated_by'] = $request->userId() ?: null;
            DB::query('UPDATE affiliates SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($affChanges))) . ' WHERE id = ?', [...array_values($affChanges), (int) $a['id']]);
            // Field names only — payout account numbers never go into the log.
            $fields = array_values(array_unique(array_map(static fn ($c) => str_starts_with($c, 'payout_') ? 'payout' : $c, array_keys(array_diff_key($userChanges + $affChanges, ['updated_by' => 1])))));
            ActivityLogger::log($request, $action, "Updated affiliate {$a['partner_code']} (" . implode(', ', $fields) . ')', (int) $a['id'], ['fields' => $fields], null, 'affiliate');
        });
    }

    /** KAMRAN + 2 digits, unique across partner codes and link codes. */
    private static function suggestCode(string $name): string
    {
        $base = substr((string) preg_replace('/[^A-Z]/', '', strtoupper(explode(' ', trim($name))[0] ?? '')), 0, 8);
        if (strlen($base) < 3) {
            $base = 'PARTNER';
        }
        do {
            $code = $base . random_int(10, 99);
        } while (AffiliateLinkService::codeTaken($code));
        return $code;
    }

    /**
     * PayoutService: saves the payout details sent with a payout request (`payout`), validated exactly
     * as on the affiliate's profile. Only payout.* errors count here; the account is never logged.
     */
    public static function savePayoutDetails(Request $request, int $affiliateId): void
    {
        $a = DB::first(self::COLUMNS . ' WHERE a.id = ?', [$affiliateId]);
        if (!$a) {
            throw HttpException::notFound('Affiliate not found.');
        }
        $errors = [];
        $in = self::readProfile($request, $errors, $a, false, true);
        $errors = array_filter($errors, static fn ($k) => str_starts_with((string) $k, 'payout'), ARRAY_FILTER_USE_KEY);
        if ($errors) {
            throw HttpException::validation($errors, 'Check your payout details.');
        }
        $p = $in['payout'];
        if ((string) $a['payout_method'] === (string) $p['method'] && (string) $a['payout_bank'] === (string) $p['bank']
            && (string) $a['payout_account_title'] === (string) $p['accountTitle'] && (string) $a['payout_account'] === (string) $p['account']) {
            return;
        }
        DB::query('UPDATE affiliates SET payout_method = ?, payout_bank = ?, payout_account_title = ?, payout_account = ?, updated_by = ? WHERE id = ?',
            [$p['method'], $p['bank'], $p['accountTitle'], $p['account'], $request->userId() ?: null, $affiliateId]);
        ActivityLogger::log($request, 'affiliates.profile_updated', "Updated affiliate {$a['partner_code']} (payout)", $affiliateId,
            ['fields' => ['payout']], null, 'affiliate');
    }

    /** •••• 1234 */
    public static function maskAccount(?string $account): ?string
    {
        return self::mask($account);
    }

    private static function mask(?string $account): ?string
    {
        if (!$account) {
            return null;
        }
        return str_repeat('•', 4) . ' ' . substr($account, -4);
    }

    public static function present(array $a, bool $staff): array
    {
        $out = [
            'id' => self::number((int) $a['id']),
            'code' => $a['partner_code'],
            'name' => $a['full_name'],
            'email' => $a['email'],
            'phone' => $a['phone'],
            'city' => $a['city'],
            'contactPerson' => $a['contact_person'],
            'website' => $a['website'],
            'partnerType' => $a['partner_type'],
            'partnerTypeLabel' => self::TYPES[$a['partner_type']] ?? $a['partner_type'],
            'tier' => $a['tier'],
            'status' => $a['status'],
            'statusReason' => $a['status_reason'],
            'commissionRate' => $a['commission_rate'] === null ? null : (float) $a['commission_rate'],
            'pitch' => $a['pitch'],
            'payout' => $a['payout_method'] ? [
                'method' => $a['payout_method'],
                'methodLabel' => self::PAYOUT_METHODS[$a['payout_method']] ?? $a['payout_method'],
                'bank' => $a['payout_bank'],
                'accountTitle' => $a['payout_account_title'],
                'account' => self::mask($a['payout_account']),
            ] : null,
            'joinedAt' => AuthService::iso($a['created_at']),
            'approvedAt' => AuthService::iso($a['approved_at']),
            'suspendedAt' => AuthService::iso($a['suspended_at']),
            'rejectedAt' => AuthService::iso($a['rejected_at']),
            'updatedAt' => AuthService::iso($a['updated_at']),
        ];
        if ($staff) {
            $out['notes'] = $a['notes'];
            $out['approvedBy'] = $a['approved_by_name'] ?? null;
            $out['lastLoginAt'] = AuthService::iso($a['last_login_at'] ?? null);
        }
        return $out;
    }
}
