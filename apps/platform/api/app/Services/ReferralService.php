<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Cookie;
use App\Helpers\Dates;
use App\Middleware\PermissionMiddleware;
use App\Models\Session;
use App\Models\User;

/**
 * Referral attribution: link → click → referral → learner → order.
 *
 * Policy: the last valid affiliate click before conversion wins, inside the attribution window
 * (`app.referrals.attribution_days`). A click opens (or refreshes) a `clicked` referral for the
 * visitor; signing up — or signing in as an existing learner without a referral — turns the
 * newest valid one into `registered`. Orders placed inside the window are attributed to it and
 * keep that attribution forever: qualified (order placed) → converted (order paid). A learner
 * has at most one live referral, and a live attribution is never overwritten.
 *
 * The browser only ever holds a random visitor id (HttpOnly cookie); affiliate ids are never
 * taken from the request. Commissions are not calculated here.
 */
final class ReferralService
{
    public const STATUSES = ['clicked', 'registered', 'qualified', 'converted', 'rejected', 'expired'];
    /** Statuses that hold a learner's attribution. */
    public const LIVE = ['registered', 'qualified', 'converted'];
    public const SOURCES = ['link' => 'Referral link', 'code' => 'Referral code', 'manual' => 'Added by staff'];
    public const STATUS_LABELS = [
        'clicked' => 'Clicked', 'registered' => 'Registered', 'qualified' => 'Qualified',
        'converted' => 'Converted', 'rejected' => 'Rejected', 'expired' => 'Expired',
    ];
    /** SQL for an order `o`: not attributed through a rejected referral (those never count for the affiliate). */
    public const COUNTED = "NOT EXISTS (SELECT 1 FROM referrals rx WHERE rx.id = o.referral_id AND rx.status = 'rejected')";
    private const CODE = '/^[A-Z0-9][A-Z0-9-]{2,39}$/';
    /** Counted clicks per link from one network (daily-salted IP hash) per 24 hours. */
    private const MAX_CLICKS_PER_NETWORK = 20;

    public static function windowDays(): int
    {
        return max(1, (int) Config::get('app.referrals.attribution_days', 30));
    }

    /** REF-000123 ↔ 123 */
    public static function number(int $id): string
    {
        return sprintf('REF-%06d', $id);
    }

    public static function idFrom(string $public): ?int
    {
        return preg_match('/^REF-(\d{1,12})$/i', trim($public), $m) ? (int) $m[1] : null;
    }

    /** Referrals whose window passed without a sign-up (clicked) or an order (registered) expire. */
    public static function expireStale(): void
    {
        static $done = false; // once per request is enough
        if ($done) {
            return;
        }
        $done = true;
        DB::query(
            "UPDATE referrals SET status = 'expired' WHERE status IN ('clicked', 'registered') AND expires_at IS NOT NULL AND expires_at < ?",
            [DB::now()],
        );
    }

    // ------------------------------------------------------------------ public tracking

    /**
     * A referral code (link code, or an affiliate's partner code → their default link) that can
     * attribute right now: active link of an active affiliate. Null otherwise.
     * @return array<string, mixed>|null
     */
    public static function resolveCode(string $code): ?array
    {
        $code = strtoupper(trim($code));
        if (!preg_match(self::CODE, $code)) {
            return null;
        }
        $sql = 'SELECT l.*, a.status AS affiliate_status, a.user_id AS affiliate_user_id, a.partner_code
                  FROM affiliate_links l JOIN affiliates a ON a.id = l.affiliate_id WHERE ';
        $row = DB::first($sql . 'l.code = ?', [$code]);
        if (!$row) {
            $affiliate = DB::first("SELECT id, status FROM affiliates WHERE partner_code = ?", [$code]);
            if ($affiliate && $affiliate['status'] === 'active') {
                $row = DB::first($sql . 'l.id = ?', [AffiliateLinkService::ensureDefault((int) $affiliate['id'])]);
            }
        }
        if (!$row || $row['status'] !== 'active' || $row['affiliate_status'] !== 'active') {
            return null;
        }
        return $row;
    }

    /** GET /api/referrals/lookup?code= — public: is this a referral code we accept? Nothing private. */
    public static function lookup(string $code): array
    {
        $link = self::resolveCode($code);
        return $link ? ['valid' => true, 'code' => strtoupper(trim($code)), 'kind' => 'affiliate'] : ['valid' => false];
    }

    /**
     * POST /api/referrals/track {code, landingPage} — public. Records a (de-duplicated) click,
     * opens or refreshes the visitor's referral for that affiliate and sets the visitor cookie.
     */
    public static function track(Request $request): array
    {
        MaintenanceMode::publicBusiness(); // a public business write, like registration
        $codeIn = $request->str('code');
        $landing = self::cleanLanding($request->str('landingPage'));
        $link = self::resolveCode($codeIn);
        if (!$link) {
            return ['valid' => false];
        }
        $visitor = self::visitorId($request);
        $vhash = hash('sha256', $visitor);
        $days = self::windowDays();
        Cookie::setVisitor($visitor, time() + $days * 86400);

        $user = self::sessionUser($request);
        // Clicking your own link never counts.
        if ($user && (int) $user['id'] === (int) $link['affiliate_user_id']) {
            return ['valid' => true, 'code' => $link['code'], 'counted' => false];
        }
        $studentId = $user && $user['role_slug'] === 'student'
            ? (int) (DB::value('SELECT id FROM students WHERE user_id = ? AND deleted_at IS NULL', [(int) $user['id']]) ?: 0)
            : 0;

        return DB::transaction(function () use ($request, $link, $landing, $vhash, $days, $user, $studentId): array {
            $now = DB::now();
            $expires = gmdate('Y-m-d H:i:s', time() + $days * 86400);
            $dedupe = max(1, (int) Config::get('app.referrals.click_dedupe_minutes', 1440));
            $recent = DB::value(
                'SELECT id FROM referral_clicks WHERE affiliate_link_id = ? AND visitor_hash = ? AND created_at >= ? LIMIT 1',
                [(int) $link['id'], $vhash, gmdate('Y-m-d H:i:s', time() - $dedupe * 60)],
            );
            // Cookie-less scripts get a new visitor id every time: cap counted clicks per network too.
            $ipHash = self::ipHash($request->ip());
            $flood = (int) DB::value(
                'SELECT COUNT(*) FROM referral_clicks WHERE affiliate_link_id = ? AND ip_hash = ? AND created_at >= ?',
                [(int) $link['id'], $ipHash, gmdate('Y-m-d H:i:s', time() - 86400)],
            ) >= self::MAX_CLICKS_PER_NETWORK;
            $ref = DB::first(
                "SELECT id FROM referrals WHERE affiliate_id = ? AND visitor_hash = ? AND status = 'clicked' ORDER BY id DESC LIMIT 1 FOR UPDATE",
                [(int) $link['affiliate_id'], $vhash],
            );
            if ($ref) {
                $refId = (int) $ref['id'];
                DB::query(
                    'UPDATE referrals SET affiliate_link_id = ?, landing_page = ?, clicked_at = ?, expires_at = ? WHERE id = ?',
                    [(int) $link['id'], $landing, $now, $expires, $refId],
                );
            } else {
                DB::query(
                    "INSERT INTO referrals (affiliate_id, affiliate_link_id, visitor_hash, source, landing_page, status, clicked_at, expires_at)
                     VALUES (?, ?, ?, 'link', ?, 'clicked', ?, ?)",
                    [(int) $link['affiliate_id'], (int) $link['id'], $vhash, $landing, $now, $expires],
                );
                $refId = DB::lastId();
            }
            if (!$recent && !$flood) {
                DB::query(
                    'INSERT INTO referral_clicks (affiliate_link_id, referral_id, ip_hash, visitor_hash, user_id, user_agent, referer, landing_page)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    [(int) $link['id'], $refId, $ipHash, $vhash, $user ? (int) $user['id'] : null,
                        $request->userAgent() ?: null, self::cleanReferer($request->str('referrer')), $landing],
                );
            }
            // A signed-in learner without a referral is attributed straight away.
            if ($studentId) {
                self::attachToStudent($request, $refId, $studentId, (int) $user['id'], 'login');
            }
            return ['valid' => true, 'code' => $link['code'], 'counted' => !$recent && !$flood];
        });
    }

    // ------------------------------------------------------------------ attribution

    /**
     * Called inside learner self-registration. The code typed/carried on the form and the
     * visitor's referral cookie are both resolved server-side; the newest valid one wins.
     * @return array{affiliateReferral: bool, referralId: ?int}
     */
    public static function attachOnRegistration(Request $request, int $userId, int $studentId, string $code): array
    {
        self::expireStale();
        $vhash = self::visitorHash($request);
        $link = $code !== '' ? self::resolveCode($code) : null;
        $cookieRef = $vhash ? self::openReferralForVisitor($vhash) : null;

        $refId = null;
        if ($link && $cookieRef && (int) $cookieRef['affiliate_id'] === (int) $link['affiliate_id']) {
            $refId = (int) $cookieRef['id'];
        } elseif ($link) {
            // The learner entered (or arrived with) this code at sign-up — their latest choice.
            $now = DB::now();
            DB::query(
                "INSERT INTO referrals (affiliate_id, affiliate_link_id, visitor_hash, source, landing_page, status, clicked_at, expires_at)
                 VALUES (?, ?, ?, 'code', '/student/register', 'clicked', ?, ?)",
                [(int) $link['affiliate_id'], (int) $link['id'], $vhash, $now, gmdate('Y-m-d H:i:s', time() + self::windowDays() * 86400)],
            );
            $refId = DB::lastId();
        } elseif ($cookieRef) {
            $refId = (int) $cookieRef['id'];
        }
        if ($refId === null) {
            return ['affiliateReferral' => false, 'referralId' => null];
        }
        $attached = self::attachToStudent($request, $refId, $studentId, $userId, 'registration');
        if ($attached && $vhash) {
            // Other affiliates' open referrals for this visitor lose out to the one that converted.
            DB::query(
                "UPDATE referrals SET status = 'expired', reason = 'Another affiliate referral was used at sign-up.'
                  WHERE visitor_hash = ? AND status = 'clicked' AND id <> ?",
                [$vhash, $refId],
            );
        }
        return ['affiliateReferral' => $attached, 'referralId' => $attached ? $refId : null];
    }

    /** An existing learner who signs in after clicking a referral link (and has no referral yet). */
    public static function attachOnLogin(Request $request, array $user): void
    {
        if ($user['role_slug'] !== 'student') {
            return;
        }
        $vhash = self::visitorHash($request);
        if (!$vhash) {
            return;
        }
        self::expireStale();
        $ref = self::openReferralForVisitor($vhash);
        $studentId = (int) (DB::value('SELECT id FROM students WHERE user_id = ? AND deleted_at IS NULL', [(int) $user['id']]) ?: 0);
        if ($ref && $studentId) {
            DB::transaction(fn () => self::attachToStudent($request, (int) $ref['id'], $studentId, (int) $user['id'], 'login'));
        }
    }

    /**
     * clicked → registered for a learner. Never replaces a live attribution; rejects self-referrals
     * (the affiliate's own email or phone). @return bool attributed
     */
    private static function attachToStudent(Request $request, int $refId, int $studentId, int $userId, string $how): bool
    {
        if (DB::value('SELECT 1 FROM referrals WHERE student_id = ? AND status IN (\'registered\', \'qualified\', \'converted\')', [$studentId])) {
            return false;
        }
        $ref = DB::first(
            'SELECT r.*, a.status AS affiliate_status, a.partner_code, u.full_name AS affiliate_name, u.email AS affiliate_email, u.phone AS affiliate_phone
               FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id JOIN users u ON u.id = a.user_id
              WHERE r.id = ? FOR UPDATE',
            [$refId],
        );
        if (!$ref || $ref['status'] !== 'clicked' || $ref['affiliate_status'] !== 'active') {
            return false;
        }
        $student = DB::first('SELECT student_code, full_name, email, phone FROM students WHERE id = ?', [$studentId]);
        $now = DB::now();
        $digits = static fn (?string $p): string => substr((string) preg_replace('/\D/', '', (string) $p), -10);
        $self = (strcasecmp((string) $student['email'], (string) $ref['affiliate_email']) === 0)
            || ($digits($student['phone']) !== '' && $digits($student['phone']) === $digits($ref['affiliate_phone']));
        if ($self) {
            DB::query(
                "UPDATE referrals SET status = 'rejected', reason = 'Self-referral: the learner matches the affiliate.', student_id = ?, referred_user_id = ?, rejected_at = ? WHERE id = ?",
                [$studentId, $userId, $now, $refId],
            );
            ActivityLogger::log($request, 'referrals.rejected', 'Referral ' . self::number($refId) . " rejected automatically — {$student['student_code']} matches affiliate {$ref['partner_code']} (self-referral)",
                $refId, ['reason' => 'self_referral', 'affiliate' => $ref['partner_code']], $userId, 'referral');
            return false;
        }
        try {
            DB::query(
                "UPDATE referrals SET status = 'registered', student_id = ?, referred_user_id = ?, registered_at = ?, expires_at = ? WHERE id = ?",
                [$studentId, $userId, $now, gmdate('Y-m-d H:i:s', time() + self::windowDays() * 86400), $refId],
            );
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000') {
                return false; // another live referral won a race (unique per learner)
            }
            throw $e;
        }
        ActivityLogger::log(
            $request, 'referrals.attributed',
            'Referral ' . self::number($refId) . " attributed to {$ref['affiliate_name']} ({$ref['partner_code']}) — {$student['full_name']} ({$student['student_code']}) "
                . ($how === 'registration' ? 'signed up' : 'signed in'),
            $refId, ['affiliate' => $ref['partner_code'], 'student' => $student['student_code'], 'via' => $how], $userId, 'referral',
        );
        return true;
    }

    /**
     * The referral an order for this learner is attributed to: live, inside the window, and the
     * affiliate still active. Null = no affiliate attribution.
     * @return array{id: int, affiliate_id: int}|null
     */
    public static function attributionForStudent(int $studentId): ?array
    {
        self::expireStale();
        $row = DB::first(
            "SELECT r.id, r.affiliate_id FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id
              WHERE r.student_id = ? AND r.status IN ('registered', 'qualified', 'converted') AND r.expires_at >= ? AND a.status = 'active'
              LIMIT 1",
            [$studentId, DB::now()],
        );
        return $row ? ['id' => (int) $row['id'], 'affiliate_id' => (int) $row['affiliate_id']] : null;
    }

    /** For the Create order form: which referral (if any) a new order for this learner would use. */
    public static function attributionSummary(string $studentCode): ?array
    {
        $sid = DB::value('SELECT id FROM students WHERE student_code = ?', [$studentCode]);
        $a = $sid ? self::attributionForStudent((int) $sid) : null;
        if (!$a) {
            return null;
        }
        $row = DB::first('SELECT a.partner_code, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ?', [$a['affiliate_id']]);
        return ['referralId' => self::number($a['id']), 'affiliate' => ['id' => AffiliateService::number($a['affiliate_id']), 'name' => $row['full_name'], 'code' => $row['partner_code']]];
    }

    /**
     * Re-derives a referral's stage from its attributed orders: any paid (confirmed/completed)
     * order → converted; an open (pending) order → qualified; otherwise registered or expired.
     * Cancelled and fully refunded orders never count as conversions. Rejected stays rejected.
     */
    public static function syncReferral(Request $request, int $refId): void
    {
        $r = DB::first('SELECT * FROM referrals WHERE id = ? FOR UPDATE', [$refId]);
        if (!$r || in_array($r['status'], ['rejected', 'clicked'], true)) {
            return;
        }
        $orders = DB::all('SELECT id, order_number, status, placed_at, confirmed_at FROM orders WHERE referral_id = ? ORDER BY placed_at, id', [$refId]);
        $paid = null;
        $open = false;
        foreach ($orders as $o) {
            if (in_array($o['status'], ['confirmed', 'completed'], true) && $paid === null) {
                $paid = $o;
            }
            $open = $open || $o['status'] === 'pending';
        }
        $status = $paid ? 'converted' : ($open ? 'qualified' : ((string) $r['expires_at'] < DB::now() ? 'expired' : 'registered'));
        $sets = [
            'status' => $status,
            'qualified_at' => $orders ? ($r['qualified_at'] ?? $orders[0]['placed_at']) : null,
            'converted_at' => $paid ? ($paid['confirmed_at'] ?? DB::now()) : null,
            'order_id' => $paid ? (int) $paid['id'] : null,
        ];
        DB::query('UPDATE referrals SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?', [...array_values($sets), $refId]);
        if ($status !== $r['status']) {
            $action = $status === 'converted' ? 'referrals.converted' : 'referrals.status_changed';
            $text = $status === 'converted'
                ? 'Referral ' . self::number($refId) . " converted — order {$paid['order_number']} paid"
                : 'Referral ' . self::number($refId) . ' ' . self::STATUS_LABELS[$r['status']] . ' → ' . self::STATUS_LABELS[$status];
            ActivityLogger::log($request, $action, $text, $refId, ['from' => $r['status'], 'to' => $status, 'order' => $paid['order_number'] ?? null], null, 'referral');
        }
    }

    // ------------------------------------------------------------------ queries

    private const COLUMNS = "SELECT r.*, a.partner_code, au.full_name AS affiliate_name,
               l.code AS link_code, l.name AS link_name,
               s.student_code, s.full_name AS student_name, s.email AS student_email,
               ord.order_number AS order_number, ord.status AS order_status, ord.total AS order_total,
               (SELECT COUNT(*) FROM orders o2 WHERE o2.referral_id = r.id) AS order_count,
               (SELECT COALESCE(SUM(o3.amount_paid - o3.amount_refunded), 0) FROM orders o3 WHERE o3.referral_id = r.id AND o3.status IN ('confirmed', 'completed')) AS revenue,
               (SELECT COUNT(*) FROM referral_clicks c WHERE c.referral_id = r.id) AS click_count,
               (SELECT COALESCE(SUM(cm.amount - cm.reversed_amount), 0) FROM commissions cm WHERE cm.referral_id = r.id AND cm.status IN ('pending', 'available', 'paid')) AS commission,
               (SELECT o4.order_number FROM orders o4 WHERE o4.referral_id = r.id ORDER BY o4.placed_at DESC, o4.id DESC LIMIT 1) AS last_order_number,
               (SELECT o5.status FROM orders o5 WHERE o5.referral_id = r.id ORDER BY o5.placed_at DESC, o5.id DESC LIMIT 1) AS last_order_status
          FROM referrals r
          JOIN affiliates a ON a.id = r.affiliate_id
          JOIN users au ON au.id = a.user_id
          LEFT JOIN affiliate_links l ON l.id = r.affiliate_link_id
          LEFT JOIN students s ON s.id = r.student_id
          LEFT JOIN orders ord ON ord.id = r.order_id";

    /**
     * GET /api/referrals — affiliates see only their own; staff need referrals.view.
     * search, status, affiliate, link, source, date_from/to, sort (date|status|student|affiliate|revenue), direction, page, per_page.
     */
    public static function list(Request $request): array
    {
        $own = AffiliateService::scope($request, 'referrals.view');
        self::expireStale();
        [$where, $params] = self::filters($request, $own);
        $page = max(1, (int) ($request->query('page') ?? 1));
        $per = min(100, max(1, (int) ($request->query('per_page') ?? 10)));
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $sort = match ((string) $request->query('sort', 'date')) {
            'status' => "FIELD(r.status, 'clicked', 'registered', 'qualified', 'converted', 'expired', 'rejected') {$dir}, r.id DESC",
            'student' => "s.full_name {$dir}, r.id DESC",
            'affiliate' => "au.full_name {$dir}, r.id DESC",
            'revenue' => "revenue {$dir}, r.id DESC",
            default => "COALESCE(r.registered_at, r.clicked_at, r.created_at) {$dir}, r.id {$dir}",
        };
        $sqlWhere = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id JOIN users au ON au.id = a.user_id
                                   LEFT JOIN affiliate_links l ON l.id = r.affiliate_link_id LEFT JOIN students s ON s.id = r.student_id WHERE {$sqlWhere}", $params);
        $rows = DB::all(self::COLUMNS . " WHERE {$sqlWhere} ORDER BY {$sort} LIMIT {$per} OFFSET " . (($page - 1) * $per), $params);
        return [
            'items' => array_map(static fn ($r) => self::present($r, $own !== null), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'stats' => self::stats($request, $own),
        ];
    }

    /** @return array{0: list<string>, 1: array<string, mixed>} */
    private static function filters(Request $request, ?array $own, bool $statsOnly = false): array
    {
        $where = ['1 = 1'];
        $params = [];
        if ($own !== null) {
            $where[] = 'r.affiliate_id = :own';
            $params['own'] = (int) $own['id'];
        } elseif (($aff = trim((string) $request->query('affiliate', ''))) !== '') {
            $affiliateId = AffiliateService::idFromPublic($aff);
            $where[] = 'r.affiliate_id = :aff';
            $params['aff'] = $affiliateId ?? 0;
        }
        $from = (string) $request->query('date_from', '');
        $to = (string) $request->query('date_to', '');
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) {
            $where[] = 'COALESCE(r.registered_at, r.clicked_at, r.created_at) >= :from';
            $params['from'] = Dates::dayBoundUtc($from);
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) {
            $where[] = 'COALESCE(r.registered_at, r.clicked_at, r.created_at) <= :to';
            $params['to'] = Dates::dayBoundUtc($to, true);
        }
        if ($statsOnly) {
            return [$where, $params];
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, self::STATUSES, true)) {
            $where[] = 'r.status = :status';
            $params['status'] = $status;
        } elseif ($status === 'learners') {
            // Everyone who became a learner (hides anonymous clicks).
            $where[] = 'r.student_id IS NOT NULL';
        } elseif ($status === 'pending') {
            // Learners who haven't paid yet (registered or with an unpaid order).
            $where[] = "r.status IN ('registered', 'qualified')";
        }
        $source = (string) $request->query('source', '');
        if (isset(self::SOURCES[$source])) {
            $where[] = 'r.source = :source';
            $params['source'] = $source;
        }
        if (($link = strtoupper(trim((string) $request->query('link', '')))) !== '') {
            $where[] = 'l.code = :link';
            $params['link'] = $link;
        }
        $q = trim((string) $request->query('search', ''));
        if ($q !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['s.full_name LIKE :q1', 's.student_code LIKE :q2', 'l.code LIKE :q3', 'l.name LIKE :q4'];
            $params += ['q1' => $like, 'q2' => $like, 'q3' => $like, 'q4' => $like];
            if ($own === null) {
                $parts[] = 's.email LIKE :q5';
                $parts[] = 'au.full_name LIKE :q6';
                $parts[] = 'a.partner_code LIKE :q7';
                $params += ['q5' => $like, 'q6' => $like, 'q7' => $like];
            }
            if (($id = self::idFrom($q)) !== null) {
                $parts[] = 'r.id = :qid';
                $params['qid'] = $id;
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        return [$where, $params];
    }

    /** Counts per stage for the scope and date range (not the status/search filters). */
    public static function stats(Request $request, ?array $own): array
    {
        [$where, $params] = self::filters($request, $own, true);
        $row = DB::first(
            "SELECT COUNT(*) AS total,
                    SUM(r.status = 'clicked') AS clicked, SUM(r.status = 'registered') AS registered,
                    SUM(r.status = 'qualified') AS qualified, SUM(r.status = 'converted') AS converted,
                    SUM(r.status = 'rejected') AS rejected, SUM(r.status = 'expired') AS expired,
                    SUM(r.student_id IS NOT NULL AND r.status <> 'rejected') AS learners,
                    COALESCE(SUM(CASE WHEN r.status <> 'rejected' THEN (SELECT COALESCE(SUM(o.amount_paid - o.amount_refunded), 0) FROM orders o WHERE o.referral_id = r.id AND o.status IN ('confirmed', 'completed')) END), 0) AS revenue,
                    COALESCE(SUM((SELECT COALESCE(SUM(cm.amount - cm.reversed_amount), 0) FROM commissions cm WHERE cm.referral_id = r.id AND cm.status IN ('pending', 'available', 'paid'))), 0) AS commission
               FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id WHERE " . implode(' AND ', $where),
            $params,
        ) ?? [];
        $int = static fn ($k) => (int) ($row[$k] ?? 0);
        $learners = $int('learners');
        return [
            'total' => $int('total'), 'clicked' => $int('clicked'), 'registered' => $int('registered'),
            'qualified' => $int('qualified'), 'converted' => $int('converted'), 'rejected' => $int('rejected'),
            'expired' => $int('expired'), 'learners' => $learners,
            'conversionRate' => $learners ? round($int('converted') / $learners * 100, 1) : 0.0,
            'revenue' => round((float) ($row['revenue'] ?? 0), 2),
            'commission' => round((float) ($row['commission'] ?? 0), 2),
        ];
    }

    /** GET /api/referrals/{id} — with click/order timeline. */
    public static function show(Request $request, string $public): array
    {
        $own = AffiliateService::scope($request, 'referrals.view');
        self::expireStale();
        $r = self::find($public, $own);
        $id = (int) $r['id'];
        $clicks = DB::first('SELECT COUNT(*) AS n, MIN(created_at) AS first_at, MAX(created_at) AS last_at FROM referral_clicks WHERE referral_id = ?', [$id]);
        $orders = DB::all(
            "SELECT o.order_number, o.status, o.payment_status, o.total, o.amount_paid, o.amount_refunded, o.placed_at, o.confirmed_at, o.cancelled_at, o.refunded_at,
                    (SELECT c.title FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS course_title
               FROM orders o WHERE o.referral_id = ? ORDER BY o.placed_at, o.id",
            [$id],
        );
        $timeline = [];
        if ($r['clicked_at'] || (int) $clicks['n'] > 0) {
            $timeline[] = ['kind' => 'click', 'at' => AuthService::iso($clicks['first_at'] ?? $r['clicked_at']),
                'text' => (int) $clicks['n'] > 1 ? "Clicked the referral link ({$clicks['n']} visits)" : ($r['source'] === 'code' ? 'Entered the referral code' : 'Clicked the referral link')];
        }
        if ($r['registered_at']) {
            $timeline[] = ['kind' => 'signup', 'at' => AuthService::iso($r['registered_at']), 'text' => 'Linked to learner ' . ($own ? $r['student_name'] : "{$r['student_name']} ({$r['student_code']})")];
        }
        foreach ($orders as $o) {
            $timeline[] = ['kind' => 'order', 'at' => AuthService::iso($o['placed_at']), 'text' => "Order {$o['order_number']} placed · PKR " . number_format((float) $o['total'], 2)];
            if ($o['confirmed_at']) {
                $timeline[] = ['kind' => 'payment', 'at' => AuthService::iso($o['confirmed_at']), 'text' => "Order {$o['order_number']} paid"];
            }
            if ($o['cancelled_at']) {
                $timeline[] = ['kind' => 'cancel', 'at' => AuthService::iso($o['cancelled_at']), 'text' => "Order {$o['order_number']} cancelled — not a conversion"];
            }
            if ($o['refunded_at']) {
                $timeline[] = ['kind' => 'refund', 'at' => AuthService::iso($o['refunded_at']), 'text' => "Order {$o['order_number']} refunded"];
            }
        }
        if ($r['rejected_at']) {
            $timeline[] = ['kind' => 'admin', 'at' => AuthService::iso($r['rejected_at']), 'text' => 'Rejected' . ($r['reason'] ? " — {$r['reason']}" : '')];
        }
        if ($r['status'] === 'expired') {
            $timeline[] = ['kind' => 'expiry', 'at' => AuthService::iso($r['expires_at']), 'text' => $r['reason'] ?: 'Attribution window ended'];
        }
        usort($timeline, static fn ($a, $b) => strcmp((string) $a['at'], (string) $b['at']));

        return [
            'referral' => self::present($r, $own !== null),
            'attribution' => [
                'model' => 'Last valid affiliate click',
                'windowDays' => self::windowDays(),
                'clicks' => (int) $clicks['n'],
                'firstClickAt' => AuthService::iso($clicks['first_at']),
                'lastClickAt' => AuthService::iso($clicks['last_at'] ?? $r['clicked_at']),
                'landingPage' => $r['landing_page'],
            ],
            'orders' => array_map(static fn ($o) => [
                'id' => $o['order_number'], 'status' => $o['status'], 'paymentStatus' => $o['payment_status'],
                'courseTitle' => $o['course_title'], 'total' => (float) $o['total'],
                'netPaid' => round((float) $o['amount_paid'] - (float) $o['amount_refunded'], 2),
                'placedAt' => AuthService::iso($o['placed_at']), 'paidAt' => AuthService::iso($o['confirmed_at']),
                'countsAsConversion' => in_array($o['status'], ['confirmed', 'completed'], true),
            ], $orders),
            'timeline' => $timeline,
            'actions' => [
                'reject' => $own === null && $r['status'] !== 'rejected' && PermissionMiddleware::allows($request, 'referrals.edit'),
                'restore' => $own === null && $r['status'] === 'rejected' && PermissionMiddleware::allows($request, 'referrals.edit'),
            ],
        ];
    }

    /** POST /api/referrals/{id}/reject {reason} — staff review (fraud, duplicate, policy). Orders keep their attribution. */
    public static function reject(Request $request, string $public): array
    {
        $r = self::find($public, null);
        $reason = $request->str('reason');
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw HttpException::validation(['reason' => $reason === '' ? 'Give a reason for rejecting this referral.' : 'Keep the reason under 255 characters.']);
        }
        if ($r['status'] === 'rejected') {
            throw HttpException::validation(['status' => 'This referral is already rejected.'], 'This referral is already rejected.');
        }
        DB::transaction(function () use ($request, $r, $reason): void {
            DB::query("UPDATE referrals SET status = 'rejected', reason = ?, rejected_at = ?, updated_by = ? WHERE id = ?",
                [$reason, DB::now(), $request->userId() ?: null, (int) $r['id']]);
            ActivityLogger::log($request, 'referrals.rejected', 'Rejected referral ' . self::number((int) $r['id']) . " ({$r['partner_code']}) — {$reason}",
                (int) $r['id'], ['from' => $r['status'], 'reason' => $reason], null, 'referral');
            // Its unpaid commissions are voided with it (orders keep their attribution history).
            CommissionService::voidForReferral($request, (int) $r['id'], $reason);
        });
        return self::show($request, $public);
    }

    /** POST /api/referrals/{id}/restore — undo a rejection; the stage is re-derived from its orders. */
    public static function restore(Request $request, string $public): array
    {
        $r = self::find($public, null);
        if ($r['status'] !== 'rejected') {
            throw HttpException::validation(['status' => 'Only rejected referrals can be restored.'], 'Only rejected referrals can be restored.');
        }
        DB::transaction(function () use ($request, $r): void {
            $id = (int) $r['id'];
            $next = $r['student_id'] ? 'registered' : 'clicked';
            try {
                DB::query('UPDATE referrals SET status = ?, reason = NULL, rejected_at = NULL, updated_by = ? WHERE id = ?', [$next, $request->userId() ?: null, $id]);
            } catch (\PDOException $e) {
                if ($e->getCode() === '23000') {
                    throw HttpException::validation(['status' => 'This learner already has another live referral.'], 'This learner already has another live referral.');
                }
                throw $e;
            }
            ActivityLogger::log($request, 'referrals.restored', 'Restored referral ' . self::number($id) . " ({$r['partner_code']})", $id, null, null, 'referral');
            if ($next === 'registered') {
                self::syncReferral($request, $id);
            }
            CommissionService::reinstateForReferral($request, $id);
        });
        self::expireStale();
        return self::show($request, $public);
    }

    /** @return array<string, mixed> */
    private static function find(string $public, ?array $own): array
    {
        $id = self::idFrom($public);
        $r = $id ? DB::first(self::COLUMNS . ' WHERE r.id = ?', [$id]) : null;
        // Another affiliate's referral looks exactly like a missing one.
        if (!$r || ($own !== null && (int) $r['affiliate_id'] !== (int) $own['id'])) {
            throw HttpException::notFound('Referral not found.');
        }
        return $r;
    }

    /** @param bool $forAffiliate the affiliate's own view: no learner email / staff fields */
    public static function present(array $r, bool $forAffiliate = false): array
    {
        $orderNumber = $r['order_number'] ?? $r['last_order_number'] ?? null;
        $orderStatus = $r['order_status'] ?? $r['last_order_status'] ?? null;
        return [
            'id' => self::number((int) $r['id']),
            'status' => $r['status'],
            'statusLabel' => self::STATUS_LABELS[$r['status']] ?? $r['status'],
            'reason' => $r['reason'],
            'source' => $r['source'],
            'sourceLabel' => self::SOURCES[$r['source']] ?? $r['source'],
            'affiliate' => ['id' => AffiliateService::number((int) $r['affiliate_id']), 'name' => $r['affiliate_name'], 'code' => $r['partner_code']],
            'link' => $r['link_code'] ? ['code' => $r['link_code'], 'name' => $r['link_name']] : null,
            'customer' => $r['student_id'] ? array_filter([
                'id' => $r['student_code'],
                'name' => $r['student_name'],
                'email' => $forAffiliate ? null : $r['student_email'],
            ], static fn ($v) => $v !== null) : null,
            'landingPage' => $r['landing_page'],
            'clicks' => (int) ($r['click_count'] ?? 0),
            'order' => $orderNumber ? ['id' => $orderNumber, 'status' => $orderStatus] : null,
            'orderCount' => (int) ($r['order_count'] ?? 0),
            'revenue' => round((float) ($r['revenue'] ?? 0), 2),
            /** Payable commission earned through this referral (pending + available + paid). */
            'commission' => round((float) ($r['commission'] ?? 0), 2),
            'converted' => $r['status'] === 'converted',
            'clickedAt' => AuthService::iso($r['clicked_at']),
            'registeredAt' => AuthService::iso($r['registered_at']),
            'qualifiedAt' => AuthService::iso($r['qualified_at']),
            'convertedAt' => AuthService::iso($r['converted_at']),
            'rejectedAt' => AuthService::iso($r['rejected_at']),
            'expiresAt' => AuthService::iso($r['expires_at']),
            'date' => AuthService::iso($r['registered_at'] ?? $r['clicked_at'] ?? $r['created_at']),
            'createdAt' => AuthService::iso($r['created_at']),
        ];
    }

    // ------------------------------------------------------------------ helpers

    /** @return array<string, mixed>|null newest open referral for this visitor with an active affiliate + link */
    private static function openReferralForVisitor(string $vhash): ?array
    {
        return DB::first(
            "SELECT r.* FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id LEFT JOIN affiliate_links l ON l.id = r.affiliate_link_id
              WHERE r.visitor_hash = ? AND r.status = 'clicked' AND r.expires_at >= ? AND a.status = 'active' AND (l.id IS NULL OR l.status = 'active')
              ORDER BY r.clicked_at DESC, r.id DESC LIMIT 1",
            [$vhash, DB::now()],
        );
    }

    private static function visitorId(Request $request): string
    {
        $v = (string) $request->cookie((string) Config::get('app.referrals.visitor_cookie', 'tst_vid'));
        return preg_match('/^[a-f0-9]{32}$/', $v) ? $v : bin2hex(random_bytes(16));
    }

    private static function visitorHash(Request $request): ?string
    {
        $v = (string) $request->cookie((string) Config::get('app.referrals.visitor_cookie', 'tst_vid'));
        return preg_match('/^[a-f0-9]{32}$/', $v) ? hash('sha256', $v) : null;
    }

    /** The signed-in user on a public endpoint, if the session cookie is valid (no error otherwise). */
    private static function sessionUser(Request $request): ?array
    {
        $token = $request->cookie((string) Config::get('app.session.cookie'));
        if (!$token || !preg_match('/^[a-f0-9]{64}$/', $token)) {
            return null;
        }
        $session = Session::findActive(hash('sha256', $token));
        $user = $session ? User::findById((int) $session['user_id']) : null;
        return $user && $user['status'] === 'active' ? $user : null;
    }

    /** Daily-salted, so it can't be joined across days or reversed into an address. */
    private static function ipHash(string $ip): string
    {
        return hash('sha256', 'tst-referral|' . gmdate('Y-m-d') . '|' . $ip);
    }

    /** Only same-site paths are stored as landing pages (no external URLs, no personal data). */
    private static function cleanLanding(string $v): string
    {
        $path = (string) parse_url($v, PHP_URL_PATH);
        $query = (string) parse_url($v, PHP_URL_QUERY);
        // Absolute URLs (another site, or a scheme) aren't landing pages on this platform.
        if (parse_url($v, PHP_URL_HOST) !== null || parse_url($v, PHP_URL_SCHEME) !== null) {
            $path = '';
            $query = '';
        }
        if ($path === '' || $path[0] !== '/' || str_starts_with($path, '//')) {
            $path = '/student/register';
        }
        parse_str($query, $q);
        $keep = array_intersect_key($q, array_flip(['ref', 'course', 'utm_source', 'utm_medium', 'utm_campaign']));
        $keep = array_map(static fn ($x) => is_string($x) ? mb_substr($x, 0, 60) : '', $keep);
        return mb_substr(preg_replace('/[^\/A-Za-z0-9._-]/', '', $path) . ($keep ? '?' . http_build_query($keep) : ''), 0, 255);
    }

    private static function cleanReferer(string $v): ?string
    {
        $host = (string) parse_url($v, PHP_URL_HOST);
        return $host !== '' ? mb_substr(strtolower($host), 0, 255) : null;
    }
}
