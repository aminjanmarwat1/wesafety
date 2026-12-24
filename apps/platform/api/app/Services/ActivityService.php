<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Period;
use App\Helpers\SqlParams;
use App\Middleware\PermissionMiddleware;

/**
 * GET /api/activity — the audit trail (`user_activity_logs`) as an activity feed. Read-only.
 *
 * Staff see the modules their role may view (Super Admin: everything, including sign-ins, team and
 * role changes; IP addresses are shown to the Super Admin only). Sales agents, affiliates and
 * learners see only what they did themselves — without IPs or internal metadata. Ownership always
 * comes from the session; a `user` filter can only narrow a staff member's own scope.
 */
final class ActivityService
{
    /** module → the view permission that opens it for staff (unlisted = Super Admin only). */
    private const MODULE_PERMISSION = [
        'students' => 'students.view', 'courses' => 'courses.view', 'orders' => 'orders.view', 'payments' => 'orders.view',
        'enrollments' => 'enrollments.view', 'affiliates' => 'affiliates.view', 'affiliate_links' => 'affiliates.view',
        'referrals' => 'referrals.view', 'sales' => 'sales_agents.view', 'sales_agents' => 'sales_agents.view',
        'commissions' => 'commissions.view', 'commission_rules' => 'commissions.view', 'wallets' => 'wallets.view',
        'payouts' => 'payouts.view', 'loyalty' => 'loyalty.view', 'reports' => 'reports.view',
    ];

    /** module → feed type. */
    private const TYPE = [
        'students' => 'student', 'courses' => 'course', 'orders' => 'order', 'payments' => 'order', 'enrollments' => 'enrollment',
        'affiliates' => 'affiliate', 'affiliate_links' => 'affiliate', 'referrals' => 'referral', 'sales' => 'sales_agent', 'sales_agents' => 'sales_agent',
        'commissions' => 'commission', 'commission_rules' => 'commission', 'wallets' => 'wallet', 'payouts' => 'payout', 'loyalty' => 'loyalty',
        'team' => 'admin', 'roles' => 'admin', 'auth' => 'system', 'reports' => 'system',
        // Stage 1.3.9: website enquiries become sales leads, so their audit rows sit with the sales activity.
        'enquiries' => 'sales_agent',
    ];

    private const FINANCIAL = ['payments', 'commissions', 'wallets', 'payouts', 'commission_rules'];
    private const SECURITY = ['auth', 'team', 'roles'];

    public const STATUS_SQL = "(CASE WHEN l.action LIKE '%failed' OR l.action LIKE '%.rejected' OR l.action LIKE '%mismatch' OR l.action LIKE '%shortfall' OR l.action LIKE '%conflict' THEN 'failed'
                                     WHEN l.action LIKE '%.requested' OR l.action IN ('affiliates.registered', 'payouts.review_started') THEN 'pending' ELSE 'completed' END)";

    private const PAGE_SIZES = [10, 20, 25, 50, 100];

    public static function list(Request $request): array
    {
        $scope = self::scope($request);
        $size = (int) ($request->query('pageSize') ?? 20);
        $size = in_array($size, self::PAGE_SIZES, true) ? $size : 20;
        $page = max(1, (int) ($request->query('page') ?? 1));
        $period = Period::resolve($request->query('range'), $request->query('from'), $request->query('to'), '30d', 'range');

        $b = new SqlParams();
        $base = self::scopeWhere($scope, $b);
        $base[] = $period->sql('l.created_at', $b);
        $where = [...$base, ...self::filters($request, $b, $scope)];
        $sql = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id LEFT JOIN roles r ON r.id = u.role_id WHERE {$sql}", $b->all());
        $pages = max(1, (int) ceil($total / $size));
        $page = min($page, $pages);
        $rows = DB::all(
            'SELECT l.id, l.user_id, l.action, l.module, l.description, l.target_type, l.target_id, l.metadata, l.ip_address, l.created_at,
                    u.full_name AS actor_name, r.name AS role_name, r.slug AS role_slug, r.portal AS role_portal, ' . self::STATUS_SQL . " AS status
               FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id LEFT JOIN roles r ON r.id = u.role_id
              WHERE {$sql} ORDER BY l.created_at DESC, l.id DESC LIMIT {$size} OFFSET " . (($page - 1) * $size),
            $b->all(),
        );

        // KPIs for the period (before search / type / user / status narrow it).
        $sb = new SqlParams();
        $sw = self::scopeWhere($scope, $sb);
        $sw[] = $period->sql('l.created_at', $sb);
        $s = DB::first(
            "SELECT COUNT(*) AS total, COALESCE(SUM(" . self::STATUS_SQL . " = 'failed'), 0) AS failed,
                    COALESCE(SUM(l.module IN ('payments', 'commissions', 'wallets', 'payouts', 'auth', 'team', 'roles') OR " . self::STATUS_SQL . " = 'failed'), 0) AS important,
                    COALESCE(SUM(l.user_id IS NULL), 0) AS system_n, COALESCE(SUM(r.portal IN ('super_admin', 'admin', 'staff')), 0) AS staff_n
               FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id LEFT JOIN roles r ON r.id = u.role_id WHERE " . implode(' AND ', $sw),
            $sb->all(),
        ) ?? [];
        $tb = new SqlParams();
        $stw = self::scopeWhere($scope, $tb);
        $stw[] = Period::resolve('today')->sql('l.created_at', $tb);
        $today = (int) DB::value('SELECT COUNT(*) FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id LEFT JOIN roles r ON r.id = u.role_id WHERE ' . implode(' AND ', $stw), $tb->all());

        $users = [];
        if ($scope['kind'] === 'staff') {
            $ub = new SqlParams();
            $uw = self::scopeWhere($scope, $ub);
            $users = array_column(DB::all('SELECT DISTINCT u.full_name FROM user_activity_logs l JOIN users u ON u.id = l.user_id LEFT JOIN roles r ON r.id = u.role_id
                                            WHERE ' . implode(' AND ', $uw) . ' ORDER BY u.full_name LIMIT 300', $ub->all()), 'full_name');
            $nb = new SqlParams();
            $nw = self::scopeWhere($scope, $nb);
            if (DB::value('SELECT 1 FROM user_activity_logs l WHERE l.user_id IS NULL AND ' . implode(' AND ', $nw) . ' LIMIT 1', $nb->all())) {
                array_unshift($users, 'System');
            }
        }
        return [
            'items' => self::present($rows, $scope),
            'page' => $page, 'pageSize' => $size, 'total' => $total, 'totalPages' => $pages,
            'period' => $period->toArray(),
            'stats' => ['total' => (int) ($s['total'] ?? 0), 'today' => $today, 'important' => (int) ($s['important'] ?? 0), 'failed' => (int) ($s['failed'] ?? 0),
                'system' => (int) ($s['system_n'] ?? 0), 'staff' => (int) ($s['staff_n'] ?? 0)],
            'users' => $users,
            'types' => array_values(array_unique(array_map(static fn ($m) => self::TYPE[$m] ?? 'system', $scope['modules'] ?? array_keys(self::TYPE)))),
            'scope' => $scope['kind'],
        ];
    }

    // ------------------------------------------------------------------ scope & filters

    /** @return array{kind: string, portal: string, userId: int, modules: list<string>|null, super: bool} */
    private static function scope(Request $request): array
    {
        $portal = $request->user['role_portal'] ?? '';
        $slug = $request->user['role_slug'] ?? '';
        $uid = $request->userId();
        if ($slug === 'super_admin') {
            return ['kind' => 'staff', 'portal' => 'super_admin', 'userId' => $uid, 'modules' => null, 'super' => true];
        }
        if (in_array($portal, ['admin', 'staff'], true)) {
            $modules = array_keys(array_filter(self::MODULE_PERMISSION, static fn ($perm) => PermissionMiddleware::allows($request, $perm)));
            if (!$modules) {
                throw HttpException::forbidden("You don't have permission to view activity.");
            }
            return ['kind' => 'staff', 'portal' => 'admin', 'userId' => $uid, 'modules' => $modules, 'super' => false];
        }
        // Sales agents, affiliates and learners: only what they did themselves.
        return ['kind' => 'own', 'portal' => $portal ?: 'student', 'userId' => $uid, 'modules' => null, 'super' => false];
    }

    /** @return list<string> */
    private static function scopeWhere(array $scope, SqlParams $b): array
    {
        if ($scope['kind'] === 'own') {
            return ['l.user_id = ' . $b->add($scope['userId'])];
        }
        return $scope['modules'] === null ? ['1 = 1'] : ['l.module IN ' . $b->in($scope['modules'])];
    }

    /** @return list<string> */
    private static function filters(Request $request, SqlParams $b, array $scope): array
    {
        $w = [];
        $search = trim((string) ($request->query('search') ?? ''));
        if ($search !== '') {
            $like = '%' . addcslashes(mb_substr($search, 0, 100), '%_\\') . '%';
            $w[] = '(l.description LIKE ' . $b->add($like) . ' OR l.action LIKE ' . $b->add($like) . ($scope['kind'] === 'staff' ? ' OR u.full_name LIKE ' . $b->add($like) : '') . ')';
        }
        $type = (string) ($request->query('type') ?? 'all');
        if ($type !== 'all' && $type !== '') {
            $modules = array_keys(array_filter(self::TYPE, static fn ($t) => $t === $type));
            if (!$modules) {
                throw HttpException::validation(['type' => 'Choose a valid activity type.']);
            }
            $w[] = 'l.module IN ' . $b->in($modules);
        }
        $category = (string) ($request->query('category') ?? 'all');
        $w[] = match ($category) {
            'financial' => 'l.module IN ' . $b->in(self::FINANCIAL),
            'security' => 'l.module IN ' . $b->in(self::SECURITY),
            'staff' => "r.portal IN ('super_admin', 'admin', 'staff')",
            'system' => 'l.user_id IS NULL',
            default => '1 = 1',
        };
        $status = (string) ($request->query('status') ?? 'all');
        if (in_array($status, ['completed', 'pending', 'failed'], true)) {
            $w[] = self::STATUS_SQL . ' = ' . $b->add($status);
        }
        $user = trim((string) ($request->query('user') ?? ''));
        if ($user !== '' && $user !== 'all' && $scope['kind'] === 'staff') {
            $w[] = $user === 'System' ? 'l.user_id IS NULL' : 'u.full_name = ' . $b->add($user);
        }
        return $w;
    }

    // ------------------------------------------------------------------ presentation

    /** @param list<array<string, mixed>> $rows */
    private static function present(array $rows, array $scope): array
    {
        $refs = self::references($rows);
        $now = time();
        return array_map(static function (array $l) use ($refs, $scope, $now) {
            $module = (string) $l['module'];
            $status = (string) $l['status'];
            $action = (string) $l['action'];
            $severity = match (true) {
                $status === 'failed' => 'error',
                (bool) preg_match('/(cancelled|reversed|suspended|deactivated|on_hold|shortfall|refunded|deleted|archived|reset)/', $action) => 'warning',
                (bool) preg_match('/(confirmed|completed|approved|available|activated|paid|converted|created|registered)/', $action) => 'success',
                default => 'info',
            };
            $ref = $l['target_type'] && $l['target_id'] !== null ? ($refs[$l['target_type']][(int) $l['target_id']] ?? null) : null;
            $at = strtotime($l['created_at'] . ' UTC') ?: $now;
            $day = Dates::dayOf((string) $l['created_at']);
            $today = Dates::today();
            $item = [
                'id' => sprintf('ACT-%06d', (int) $l['id']),
                'type' => self::TYPE[$module] ?? 'system',
                'module' => $module,
                'action' => $action,
                'title' => self::title($action),
                'description' => (string) $l['description'],
                'actor' => ['name' => $l['actor_name'] ?? 'System', 'role' => $l['role_name'] ?? ($l['user_id'] === null ? 'Automated' : 'User')],
                'record' => $ref ? ['kind' => $ref[0], 'id' => $ref[1], 'label' => $ref[2]] : null,
                'amount' => null,
                'status' => $status,
                'severity' => $severity,
                'important' => in_array($module, [...self::FINANCIAL, ...self::SECURITY], true) || $status === 'failed',
                'source' => match (true) {
                    $l['user_id'] === null => 'System',
                    $l['role_portal'] === 'student' => 'Learner portal',
                    $l['role_portal'] === 'affiliate' => 'Affiliate portal',
                    $l['role_portal'] === 'sales_agent' => 'Sales portal',
                    $l['role_slug'] === 'super_admin' => 'Super Admin',
                    default => 'Admin panel',
                },
                'occurredAt' => AuthService::iso((string) $l['created_at']),
                'dateGroup' => $day === $today ? 'today' : ($day === Dates::addDays($today, -1) ? 'yesterday' : 'earlier'),
                'relatedUrl' => $ref ? self::url($scope['portal'], $ref[0], $ref[1]) : null,
                'ipAddress' => $scope['super'] ? $l['ip_address'] : null,
                'details' => [],
            ];
            if ($scope['kind'] === 'staff') {
                $meta = json_decode((string) ($l['metadata'] ?? ''), true) ?: [];
                if (isset($meta['amount']) && is_numeric($meta['amount'])) {
                    $item['amount'] = round((float) $meta['amount'], 2);
                }
                foreach ($meta as $k => $v) {
                    if (is_scalar($v) && $v !== '' && !preg_match('/(account|password|token|secret|iban|card|ip|agent)/i', (string) $k)) {
                        $item['details'][] = ['label' => ucfirst(trim(strtolower((string) preg_replace('/(?<!^)[A-Z]/', ' $0', str_replace('_', ' ', (string) $k))))), 'value' => is_bool($v) ? ($v ? 'Yes' : 'No') : (string) $v];
                    }
                }
                $item['details'] = array_slice($item['details'], 0, 12);
            }
            return $item;
        }, $rows);
    }

    /** "payments.confirmed" → "Payment confirmed". */
    private static function title(string $action): string
    {
        // Stage 1.3.9: one action records every enquiry status change (closed, spam, reopened; see the description).
        if ($action === 'enquiries.status') {
            return 'Website enquiry status changed';
        }
        [$module, $verb] = array_pad(explode('.', $action, 2), 2, '');
        $noun = ['payments' => 'Payment', 'orders' => 'Order', 'students' => 'Student', 'courses' => 'Course', 'enrollments' => 'Enrollment',
            'affiliates' => 'Affiliate', 'affiliate_links' => 'Referral link', 'referrals' => 'Referral', 'sales' => 'Sales', 'sales_agents' => 'Sales agent',
            'commissions' => 'Commission', 'commission_rules' => 'Commission rule', 'wallets' => 'Wallet', 'payouts' => 'Payout', 'loyalty' => 'Loyalty',
            'team' => 'Team', 'roles' => 'Role', 'auth' => 'Account', 'reports' => 'Report', 'enquiries' => 'Website enquiry'][$module] ?? ucfirst(str_replace('_', ' ', $module));
        return $noun . ' ' . str_replace('_', ' ', $verb);
    }

    /**
     * Public references for the page's target records — one query per record type (no N+1).
     * @param list<array<string, mixed>> $rows
     * @return array<string, array<int, array{0: string, 1: string, 2: string}>>
     */
    private static function references(array $rows): array
    {
        $byType = [];
        foreach ($rows as $l) {
            if ($l['target_type'] && $l['target_id'] !== null) {
                $byType[(string) $l['target_type']][] = (int) $l['target_id'];
            }
        }
        $q = [
            'order' => ['order', 'SELECT o.id, o.order_number AS ref, o.order_number AS label FROM orders o WHERE o.id IN '],
            'enrollment' => ['enrollment', 'SELECT e.id, e.enrollment_code AS ref, e.enrollment_code AS label FROM enrollments e WHERE e.id IN '],
            'student' => ['student', 'SELECT s.id, s.student_code AS ref, s.full_name AS label FROM students s WHERE s.id IN '],
            'course' => ['course', 'SELECT c.id, CAST(c.id AS CHAR) AS ref, c.title AS label FROM courses c WHERE c.id IN '],
            'affiliate' => ['affiliate', "SELECT a.id, CONCAT('AFF-', LPAD(a.id, 4, '0')) AS ref, u.full_name AS label FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id IN "],
            'commission' => ['commission', "SELECT c.id, CONCAT('COM-', LPAD(c.id, 6, '0')) AS ref, CONCAT('COM-', LPAD(c.id, 6, '0')) AS label FROM commissions c WHERE c.id IN "],
            'payout' => ['payout', "SELECT p.id, CONCAT('PAY-', LPAD(p.id, 6, '0')) AS ref, CONCAT('PAY-', LPAD(p.id, 6, '0')) AS label FROM payout_requests p WHERE p.id IN "],
            'wallet' => ['wallet', "SELECT w.id, CONCAT('WAL-', LPAD(w.id, 5, '0')) AS ref, CONCAT('WAL-', LPAD(w.id, 5, '0')) AS label FROM wallets w WHERE w.id IN "],
            'referral' => ['referral', "SELECT r.id, CONCAT('REF-', LPAD(r.id, 6, '0')) AS ref, CONCAT('REF-', LPAD(r.id, 6, '0')) AS label FROM referrals r WHERE r.id IN "],
            'loyalty_redemption' => ['redemption', "SELECT x.id, CONCAT('RDM-', LPAD(x.id, 5, '0')) AS ref, x.reward_name AS label FROM loyalty_redemptions x WHERE x.id IN "],
            'sales_agent' => ['sales_agent', "SELECT u.id, COALESCE(p.agent_code, CONCAT('AGT-', LPAD(u.id, 4, '0'))) AS ref, u.full_name AS label FROM users u LEFT JOIN sales_agent_profiles p ON p.user_id = u.id WHERE u.id IN "],
            'user' => ['user', 'SELECT u.id, CAST(u.id AS CHAR) AS ref, u.full_name AS label FROM users u WHERE u.id IN '],
            // Stage 1.3.9: the enquiry number only, never the contact's name or details.
            'website_enquiry' => ['enquiry', "SELECT e.id, CONCAT('ENQ-', LPAD(e.id, 5, '0')) AS ref, CONCAT('ENQ-', LPAD(e.id, 5, '0')) AS label FROM website_enquiries e WHERE e.id IN "],
        ];
        $out = [];
        foreach ($byType as $type => $ids) {
            if (!isset($q[$type])) {
                continue;
            }
            $b = new SqlParams();
            foreach (DB::all($q[$type][1] . $b->in(array_values(array_unique($ids))), $b->all()) as $r) {
                $out[$type][(int) $r['id']] = [$q[$type][0], (string) $r['ref'], (string) $r['label']];
            }
        }
        return $out;
    }

    private static function url(string $portal, string $kind, string $id): ?string
    {
        $e = rawurlencode($id);
        if ($portal === 'super_admin') {
            return match ($kind) {
                'student' => "/students/{$e}", 'order' => '/orders', 'enrollment' => '/enrollments', 'affiliate', 'referral' => '/affiliates',
                'commission' => '/commissions', 'payout' => '/payouts', 'wallet' => '/wallets', 'redemption' => '/loyalty/redemptions', 'sales_agent' => '/sales-agents',
                'course' => '/courses', 'enquiry' => '/enquiries', default => null,
            };
        }
        if ($portal === 'admin') {
            return match ($kind) {
                'student' => "/admin/students/{$e}", 'order' => "/admin/orders/{$e}", 'enrollment' => "/admin/enrollments/{$e}", 'affiliate' => "/admin/affiliates/{$e}",
                'commission' => "/admin/commissions/{$e}", 'payout' => "/admin/payouts/{$e}", 'wallet' => "/admin/wallets/{$e}", 'sales_agent' => "/admin/sales-agents/{$e}",
                'course' => "/admin/courses/{$e}", 'referral' => "/admin/referrals/{$e}", 'redemption' => "/admin/loyalty/redemptions?rdm={$e}", default => null,
            };
        }
        return null;
    }
}
