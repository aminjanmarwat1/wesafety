<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Money;
use App\Helpers\Period;
use App\Helpers\SqlParams;
use App\Middleware\PermissionMiddleware;

/**
 * Transactions — a read-only view over the financial records the other modules own. There is no
 * transactions table: every row is normalised on the fly (SQL UNION ALL) from its source record,
 * so nothing is ever copied and the numbers always agree with the source modules.
 *
 *   course_payment / refund        payments (type payment / refund)
 *   commission                     commissions (amount − reversed while live; the original amount once void)
 *   payout                         payout_requests
 *   wallet_credit / wallet_debit   wallet_transactions of type manual_adjustment
 *   loyalty_reward / adjustment    loyalty_transactions — points, never money (unit "points")
 *
 * Commission credits, reversals and payout movements inside a wallet are not repeated as rows of
 * their own (the commission and payout rows already are those events); partners read their wallet
 * statement in PartnerLedgerService. Money definitions are the Reports ones (ReportService::CASH,
 * ::LIVE); totals are summed by SQL DECIMAL arithmetic.
 *
 * Scope comes from the session only: staff see the sources their permissions open
 * (transactions.view opens all of them), learners only their own payments and refunds, and
 * affiliates / sales agents their own wallet statement (PartnerLedgerService).
 */
final class TransactionService
{
    public const TYPES = ['course_payment', 'commission', 'payout', 'wallet_credit', 'wallet_debit', 'loyalty_reward', 'adjustment', 'refund'];
    public const STATUSES = ['completed', 'pending', 'processing', 'failed', 'reversed', 'cancelled'];
    public const VIEWS = [
        'all' => self::TYPES,
        'course' => ['course_payment', 'refund'],
        'commission' => ['commission'],
        'wallet' => ['wallet_credit', 'wallet_debit', 'payout'],
    ];
    private const SOURCE_OF = [
        'course_payment' => 'payments', 'refund' => 'payments', 'commission' => 'commissions', 'payout' => 'payouts',
        'wallet_credit' => 'wallets', 'wallet_debit' => 'wallets', 'loyalty_reward' => 'loyalty', 'adjustment' => 'loyalty',
    ];
    /** source → the view permission that opens it for staff without transactions.view */
    private const SOURCE_PERMISSION = [
        'payments' => 'payments.view', 'commissions' => 'commissions.view', 'payouts' => 'payouts.view',
        'wallets' => 'wallets.view', 'loyalty' => 'loyalty.view',
    ];
    /** sort key → column of the normalised row (anything else is refused) */
    private const SORTS = ['date' => 'x.at', 'amount' => 'x.amount', 'type' => 'x.type', 'status' => 'x.status', 'reference' => 'x.txn_id'];
    private const PAGE_SIZES = [10, 20, 25, 50, 100];
    public const EXPORT_LIMIT = 50000;

    private const SOURCE_LABELS = [
        'payment' => ['pending' => 'Pending', 'paid' => 'Paid', 'failed' => 'Failed', 'refunded' => 'Refunded', 'partially_refunded' => 'Partially refunded', 'cancelled' => 'Cancelled'],
        'commission' => ['pending' => 'Pending', 'available' => 'Available', 'paid' => 'Paid', 'cancelled' => 'Cancelled', 'reversed' => 'Reversed'],
        'payout' => ['pending' => 'Pending', 'under_review' => 'Under review', 'approved' => 'Approved', 'processing' => 'Processing', 'paid' => 'Paid',
            'rejected' => 'Rejected', 'cancelled' => 'Cancelled', 'failed' => 'Failed'],
        'wallet' => ['pending' => 'Pending', 'completed' => 'Posted', 'failed' => 'Failed'],
        'loyalty' => ['earned' => 'Earned', 'redeemed' => 'Redeemed', 'expired' => 'Expired', 'adjusted' => 'Adjusted', 'reversed' => 'Reversed', 'returned' => 'Returned'],
    ];

    // ================================================================== endpoints

    /** GET /api/transactions — the normalised ledger, filtered, sorted and paginated in SQL. */
    public static function list(Request $request): array
    {
        $scope = self::scope($request);
        if ($scope['kind'] === 'partner') {
            return PartnerLedgerService::list($request, $scope);
        }
        CommissionService::releaseDue($request);
        $f = self::filters($request, $scope);

        // Per-type counts: every filter except the type itself.
        $cb = new SqlParams();
        $typeCounts = array_fill_keys(self::VIEWS[$f['view']], 0);
        foreach (DB::all('SELECT x.type, COUNT(*) AS n FROM ' . self::source($scope, $f, $f['viewTypes'], $cb) . ' WHERE ' . self::where($f, $cb, false) . ' GROUP BY x.type', $cb->all()) as $r) {
            $typeCounts[$r['type']] = (int) $r['n'];
        }

        $sb = new SqlParams();
        $from = self::source($scope, $f, $f['types'], $sb);
        $where = self::where($f, $sb, true);
        $s = DB::first(
            "SELECT COUNT(*) AS n,
                    COALESCE(SUM(CASE WHEN x.status = 'completed' AND x.unit = 'PKR' AND x.direction = 'credit' THEN x.amount END), 0) AS credits,
                    COALESCE(SUM(CASE WHEN x.status = 'completed' AND x.unit = 'PKR' AND x.direction = 'debit' THEN x.amount END), 0) AS debits,
                    COALESCE(SUM(CASE WHEN x.status = 'completed' AND x.unit = 'points' THEN IF(x.direction = 'credit', x.amount, -x.amount) END), 0) AS points
               FROM {$from} WHERE {$where}",
            $sb->all(),
        ) ?? [];
        $total = (int) ($s['n'] ?? 0);
        $pages = max(1, (int) ceil($total / $f['pageSize']));
        $page = min($f['page'], $pages);

        $rb = new SqlParams();
        $rows = DB::all(
            'SELECT x.* FROM ' . self::source($scope, $f, $f['types'], $rb) . ' WHERE ' . self::where($f, $rb, true)
                . ' ORDER BY ' . self::order($f) . ' LIMIT ' . $f['pageSize'] . ' OFFSET ' . (($page - 1) * $f['pageSize']),
            $rb->all(),
        );

        return [
            'items' => self::present($rows, $scope),
            'page' => $page, 'pageSize' => $f['pageSize'], 'total' => $total, 'totalPages' => $pages,
            'summary' => ['count' => $total, 'credits' => Money::out($s['credits'] ?? 0), 'debits' => Money::out($s['debits'] ?? 0), 'points' => (int) ($s['points'] ?? 0)],
            'stats' => self::stats($scope),
            'typeCounts' => $typeCounts,
            'users' => $scope['kind'] === 'staff' ? self::users($scope, $f['viewTypes']) : [],
            'types' => $scope['types'],
            'period' => $f['period']->toArray(),
            'scope' => $scope['kind'],
        ];
    }

    /** GET /api/transactions/stats — the summary cards only. */
    public static function stats(array|Request $scopeOrRequest): array
    {
        $scope = $scopeOrRequest instanceof Request ? self::scope($scopeOrRequest) : $scopeOrRequest;
        if ($scope['kind'] === 'partner') {
            throw HttpException::forbidden('Your wallet totals are on your Transactions page.');
        }
        $has = static fn (string $source) => in_array($source, $scope['sources'], true);
        $since = Period::resolve('30d');
        $own = $scope['kind'] === 'learner';
        $card = static function (string $sql, array $params) use ($since): array {
            $b = new SqlParams();
            $r = DB::first(
                "SELECT COUNT(*) AS n, COALESCE(SUM(v), 0) AS amount, COALESCE(SUM(CASE WHEN " . $since->sql('d', $b) . " THEN v END), 0) AS last30
                   FROM ({$sql}) z",
                $b->all() + $params,
            ) ?? [];
            return ['amount' => Money::out($r['amount'] ?? 0), 'count' => (int) ($r['n'] ?? 0), 'last30' => Money::out($r['last30'] ?? 0)];
        };
        $ownSql = $own ? ' AND o.student_id = :own' : '';
        $ownParams = $own ? ['own' => $scope['studentId']] : [];
        return [
            // Paid = successful payments (Reports' "Gross paid"), on their paid date.
            'payments' => $has('payments') ? $card(
                "SELECT p.amount AS v, COALESCE(p.paid_at, p.created_at) AS d FROM payments p JOIN orders o ON o.id = p.order_id
                  WHERE p.type = 'payment' AND p.status IN ('paid', 'partially_refunded', 'refunded'){$ownSql}", $ownParams) : null,
            // Commission = amount − reversed for live commissions (pending / available / paid).
            'commissions' => $has('commissions') ? $card(
                "SELECT c.amount - c.reversed_amount AS v, COALESCE(c.earned_at, c.created_at) AS d FROM commissions c WHERE c.status IN ('pending', 'available', 'paid')", []) : null,
            'payouts' => $has('payouts') ? $card("SELECT p.amount AS v, p.paid_at AS d FROM payout_requests p WHERE p.status = 'paid'", []) : null,
            // Refunds = paid refund rows, on their own date.
            'refunds' => $has('payments') ? $card(
                "SELECT p.amount AS v, COALESCE(p.paid_at, p.created_at) AS d FROM payments p JOIN orders o ON o.id = p.order_id
                  WHERE p.type = 'refund' AND p.status = 'paid'{$ownSql}", $ownParams) : null,
        ];
    }

    /** GET /api/transactions/{id} — one transaction with its fields, timeline and related records. */
    public static function show(Request $request, string $id): array
    {
        $scope = self::scope($request);
        if ($scope['kind'] === 'partner') {
            return PartnerLedgerService::show($request, $scope, $id);
        }
        if (!preg_match('/^(PMT|RFD|COM|PAY|WTX|LTX)-(\d{1,12})$/i', trim($id), $m)) {
            throw HttpException::notFound('Transaction not found.');
        }
        $prefix = strtoupper($m[1]);
        $type = match ($prefix) {
            'PMT' => 'course_payment', 'RFD' => 'refund', 'COM' => 'commission', 'PAY' => 'payout', 'WTX' => 'wallet_credit', default => 'loyalty_reward',
        };
        if (!in_array(self::SOURCE_OF[$type], $scope['sources'], true)) {
            throw HttpException::notFound('Transaction not found.');
        }
        $kind = ['PMT' => 'payment', 'RFD' => 'payment', 'COM' => 'commission', 'PAY' => 'payout', 'WTX' => 'wallet', 'LTX' => 'loyalty'][$prefix];
        $b = new SqlParams();
        $f = ['period' => Period::resolve('all')];
        $sql = self::branch($kind, $scope, $f, $kind === 'payment' ? [$type] : self::typesOfKind($kind), $b);
        $row = DB::first("SELECT x.* FROM ({$sql}) x WHERE x.src_id = " . $b->add((int) $m[2]), $b->all());
        if (!$row || ($prefix === 'PMT' && $row['type'] !== 'course_payment') || ($prefix === 'RFD' && $row['type'] !== 'refund')) {
            throw HttpException::notFound('Transaction not found.');
        }
        $item = self::present([$row], $scope)[0];
        return $item + TransactionDetails::for($row, $scope);
    }

    /** GET /api/transactions/export?format= — every row the screen's filters match, same scope. */
    public static function export(Request $request): array
    {
        $scope = self::scope($request);
        $format = (string) ($request->query('format') ?? 'csv');
        if (!isset(ReportExportService::FORMATS[$format])) {
            throw HttpException::validation(['format' => 'Choose CSV, Excel or PDF.']);
        }
        if ($scope['kind'] === 'partner') {
            return PartnerLedgerService::export($request, $scope, $format);
        }
        $f = self::filters($request, $scope);
        $b = new SqlParams();
        $from = self::source($scope, $f, $f['types'], $b);
        $where = self::where($f, $b, true);
        $count = (int) DB::value("SELECT COUNT(*) FROM {$from} WHERE {$where}", $b->all());
        if ($count > self::EXPORT_LIMIT) {
            throw HttpException::validation(['export' => 'That is more than ' . number_format(self::EXPORT_LIMIT) . ' transactions — narrow the dates or filters first.']);
        }
        $rows = self::present(DB::all("SELECT x.* FROM {$from} WHERE {$where} ORDER BY " . self::order($f), $b->all()), $scope);
        $staff = $scope['kind'] === 'staff';
        $head = ['Transaction ID', 'Type', ...($staff ? ['User', 'User ID', 'User type'] : []), 'Reference', 'Description', 'Amount', 'Unit', 'Direction', 'Status', 'Source status', 'Date'];
        $table = [$head];
        foreach ($rows as $r) {
            $table[] = [
                $r['id'], $r['typeLabel'], ...($staff ? [$r['user']['name'], $r['user']['id'], $r['user']['roleLabel']] : []),
                $r['reference']['label'], $r['description'], $r['direction'] === 'credit' ? $r['amount'] : -$r['amount'], $r['unit'],
                ucfirst($r['direction']), ucfirst($r['status']), $r['sourceStatusLabel'], self::localTime($r['at']),
            ];
        }
        $filters = self::filterText($f, $scope);
        $title = 'Transactions';
        $filename = 'transactions-' . ($f['view'] === 'all' ? 'all' : $f['view']) . '-' . \App\Helpers\Dates::today() . ".{$format}";
        $amountCol = array_search('Amount', $head, true);
        $body = match ($format) {
            'xlsx' => \App\Helpers\Spreadsheet::xlsx([['name' => $title, 'rows' => $table, 'bold' => [0], 'money' => [$amountCol]]]),
            'pdf' => self::pdf($title, $f['period']->label(), $filters, $table, $amountCol),
            default => \App\Helpers\Spreadsheet::csv([['name' => $title, 'rows' => $table]]),
        };
        self::logExport($request, $format, $filename, count($rows), $f['period']->label());
        return ['body' => $body, 'filename' => $filename, 'mime' => ReportExportService::FORMATS[$format]];
    }

    // ================================================================== scope

    /**
     * Who is asking and what they may see — from the session only.
     * @return array{kind: string, role?: string, userId: int, studentId?: int, sources: list<string>, types: list<string>, super?: bool}
     */
    public static function scope(Request $request): array
    {
        $slug = $request->user['role_slug'] ?? '';
        $portal = $request->user['role_portal'] ?? '';
        $uid = $request->userId();
        if ($slug === 'affiliate') {
            AffiliateService::requireOwn($request);
            return ['kind' => 'partner', 'role' => 'affiliate', 'userId' => $uid, 'sources' => [], 'types' => []];
        }
        if ($slug === 'sales_agent') {
            return ['kind' => 'partner', 'role' => 'sales_agent', 'userId' => SalesService::agentId($request), 'sources' => [], 'types' => []];
        }
        if ($portal === 'student') {
            $sid = (int) (DB::value('SELECT id FROM students WHERE user_id = ? AND deleted_at IS NULL', [$uid]) ?? 0);
            return ['kind' => 'learner', 'userId' => $uid, 'studentId' => $sid, 'sources' => ['payments'], 'types' => ['course_payment', 'refund']];
        }
        if (in_array($portal, ['super_admin', 'admin', 'staff'], true)) {
            $all = $slug === 'super_admin' || PermissionMiddleware::allows($request, 'transactions.view');
            $sources = array_values(array_filter(array_keys(self::SOURCE_PERMISSION), static fn ($s) => $all || PermissionMiddleware::allows($request, self::SOURCE_PERMISSION[$s])));
            if (!$sources) {
                throw HttpException::forbidden("You don't have permission to view transactions.");
            }
            return ['kind' => 'staff', 'userId' => $uid, 'sources' => $sources, 'super' => $slug === 'super_admin',
                'types' => array_values(array_filter(self::TYPES, static fn ($t) => in_array(self::SOURCE_OF[$t], $sources, true)))];
        }
        throw HttpException::forbidden("You don't have permission to view transactions.");
    }

    // ================================================================== filters & SQL

    /** Validated filters. Ownership never comes from here — only from scope(). */
    private static function filters(Request $request, array $scope): array
    {
        $q = static fn (string $k, string $default = 'all'): string => trim((string) ($request->query($k) ?? $default));
        $view = $q('view');
        if (!isset(self::VIEWS[$view])) {
            throw HttpException::validation(['view' => 'Choose a valid view.']);
        }
        $viewTypes = array_values(array_intersect(self::VIEWS[$view], $scope['types']));
        $type = $q('type');
        if ($type !== 'all') {
            if (!in_array($type, self::VIEWS[$view], true)) {
                throw HttpException::validation(['type' => 'Choose a valid transaction type.']);
            }
            if (!in_array($type, $scope['types'], true)) {
                throw HttpException::forbidden("You don't have access to these transactions.");
            }
        }
        $status = $q('status');
        if ($status !== 'all' && !in_array($status, self::STATUSES, true)) {
            throw HttpException::validation(['status' => 'Choose a valid status.']);
        }
        $role = $q('role');
        if ($role !== 'all' && !in_array($role, ['student', 'affiliate', 'sales_agent'], true)) {
            throw HttpException::validation(['role' => 'Choose a valid user type.']);
        }
        $direction = $q('direction');
        if ($direction !== 'all' && !in_array($direction, ['credit', 'debit'], true)) {
            throw HttpException::validation(['direction' => 'Choose credits or debits.']);
        }
        $sort = $q('sort', 'date');
        if (!isset(self::SORTS[$sort])) {
            throw HttpException::validation(['sort' => 'Choose a valid sort.']);
        }
        $size = (int) ($request->query('pageSize') ?? 25);
        $user = $scope['kind'] === 'staff' ? mb_substr($q('user'), 0, 40) : 'all';
        return [
            'view' => $view, 'viewTypes' => $viewTypes,
            'types' => $type === 'all' ? $viewTypes : [$type], 'type' => $type,
            'status' => $status, 'role' => $scope['kind'] === 'staff' ? $role : 'all', 'user' => $user === '' ? 'all' : $user, 'direction' => $direction,
            'search' => mb_substr($q('search', ''), 0, 100),
            'period' => Period::resolve($request->query('date'), $request->query('from'), $request->query('to')),
            'sort' => $sort, 'dir' => strtolower($q('dir', 'desc')) === 'asc' ? 'ASC' : 'DESC',
            'page' => max(1, (int) ($request->query('page') ?? 1)),
            'pageSize' => in_array($size, self::PAGE_SIZES, true) ? $size : 25,
        ];
    }

    /** "(branch UNION ALL branch …) x" for the requested types — only sources in scope. */
    private static function source(array $scope, array $f, array $types, SqlParams $b): string
    {
        $parts = [];
        foreach (['payment', 'commission', 'payout', 'wallet', 'loyalty'] as $kind) {
            $mine = array_values(array_intersect(self::typesOfKind($kind), $types));
            if ($mine && in_array(self::SOURCE_OF[$mine[0]], $scope['sources'], true)) {
                $parts[] = self::branch($kind, $scope, $f, $mine, $b);
            }
        }
        // Nothing in scope for this selection: an empty, correctly shaped set.
        return '(' . ($parts ? implode(' UNION ALL ', $parts) : self::EMPTY) . ') x';
    }

    private const EMPTY = "SELECT 'payment' AS kind, 0 AS src_id, '' AS txn_id, 'course_payment' AS type, 'debit' AS direction, 'completed' AS status, '' AS source_status,
                                  0.00 AS amount, 'PKR' AS unit, NULL AS at, 'student' AS party_role, NULL AS party_id, NULL AS party_name, NULL AS party_email,
                                  'none' AS ref_kind, NULL AS ref_id, NULL AS order_id, NULL AS aux, NULL AS aux2, NULL AS extra FROM DUAL WHERE 1 = 0";

    /** @return list<string> */
    private static function typesOfKind(string $kind): array
    {
        return match ($kind) {
            'payment' => ['course_payment', 'refund'], 'commission' => ['commission'], 'payout' => ['payout'],
            'wallet' => ['wallet_credit', 'wallet_debit'], default => ['loyalty_reward', 'adjustment'],
        };
    }

    /**
     * One source normalised to the shared columns:
     * kind, src_id, txn_id, type, direction, status, source_status, amount, unit, at, party_role, party_id,
     * party_name, party_email, ref_kind, ref_id, order_id, aux, aux2, extra.
     * Date and learner ownership are applied inside the branch (on the source's own columns).
     * @param list<string> $types
     */
    private static function branch(string $kind, array $scope, array $f, array $types, SqlParams $b): string
    {
        /** @var Period $period */
        $period = $f['period'];
        $agentId = static fn (string $userCol) => "COALESCE(sp.agent_code, CONCAT('AGT-', LPAD({$userCol}, 4, '0')))";
        switch ($kind) {
            case 'payment':
                $date = 'COALESCE(p.paid_at, p.created_at)';
                $w = ['p.type IN ' . $b->in(array_map(static fn ($t) => $t === 'refund' ? 'refund' : 'payment', $types)), $period->sql($date, $b)];
                if ($scope['kind'] === 'learner') {
                    $w[] = 'o.student_id = ' . $b->add($scope['studentId']);
                }
                return "SELECT 'payment' AS kind, p.id AS src_id, CONCAT(IF(p.type = 'refund', 'RFD-', 'PMT-'), LPAD(p.id, 6, '0')) AS txn_id,
                               IF(p.type = 'refund', 'refund', 'course_payment') AS type, IF(p.type = 'refund', 'credit', 'debit') AS direction,
                               CASE p.status WHEN 'pending' THEN 'pending' WHEN 'failed' THEN 'failed' WHEN 'cancelled' THEN 'cancelled' ELSE 'completed' END AS status,
                               p.status AS source_status, p.amount AS amount, 'PKR' AS unit, {$date} AS at,
                               'student' AS party_role, s.student_code AS party_id, s.full_name AS party_name, s.email AS party_email,
                               'order' AS ref_kind, o.order_number AS ref_id, o.id AS order_id, p.method AS aux, p.transaction_ref AS aux2, p.gateway_ref AS extra
                          FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN students s ON s.id = o.student_id
                         WHERE " . implode(' AND ', $w);
            case 'commission':
                $date = 'COALESCE(c.earned_at, c.created_at)';
                return "SELECT 'commission' AS kind, c.id AS src_id, CONCAT('COM-', LPAD(c.id, 6, '0')) AS txn_id, 'commission' AS type, 'credit' AS direction,
                               CASE c.status WHEN 'pending' THEN 'pending' WHEN 'cancelled' THEN 'cancelled' WHEN 'reversed' THEN 'reversed' ELSE 'completed' END AS status,
                               c.status AS source_status,
                               IF(c.status IN ('cancelled', 'reversed'), c.amount, c.amount - c.reversed_amount) AS amount, 'PKR' AS unit, {$date} AS at,
                               c.source_type AS party_role,
                               IF(c.source_type = 'affiliate', CONCAT('AFF-', LPAD(c.affiliate_id, 4, '0')), {$agentId('u.id')}) AS party_id,
                               u.full_name AS party_name, u.email AS party_email,
                               'commission' AS ref_kind, CONCAT('COM-', LPAD(c.id, 6, '0')) AS ref_id, c.order_id AS order_id,
                               co.title AS aux, CONCAT(c.rate_type, ':', c.rate) AS aux2, o.order_number AS extra
                          FROM commissions c JOIN users u ON u.id = c.beneficiary_user_id JOIN orders o ON o.id = c.order_id
                          LEFT JOIN sales_agent_profiles sp ON sp.user_id = c.beneficiary_user_id LEFT JOIN courses co ON co.id = c.course_id
                         WHERE " . $period->sql($date, $b);
            case 'payout':
                return "SELECT 'payout' AS kind, p.id AS src_id, CONCAT('PAY-', LPAD(p.id, 6, '0')) AS txn_id, 'payout' AS type, 'debit' AS direction,
                               CASE p.status WHEN 'paid' THEN 'completed' WHEN 'processing' THEN 'processing' WHEN 'failed' THEN 'failed'
                                             WHEN 'rejected' THEN 'cancelled' WHEN 'cancelled' THEN 'cancelled' ELSE 'pending' END AS status,
                               p.status AS source_status, p.amount AS amount, 'PKR' AS unit, p.requested_at AS at,
                               p.owner_type AS party_role,
                               IF(p.owner_type = 'affiliate', CONCAT('AFF-', LPAD(p.affiliate_id, 4, '0')), {$agentId('u.id')}) AS party_id,
                               u.full_name AS party_name, u.email AS party_email,
                               'payout' AS ref_kind, CONCAT('PAY-', LPAD(p.id, 6, '0')) AS ref_id, NULL AS order_id,
                               p.method AS aux, p.account_masked AS aux2, p.transaction_reference AS extra
                          FROM payout_requests p JOIN users u ON u.id = p.user_id LEFT JOIN sales_agent_profiles sp ON sp.user_id = p.user_id
                         WHERE " . $period->sql('p.requested_at', $b);
            case 'wallet':
                $dirs = array_map(static fn ($t) => $t === 'wallet_credit' ? 'credit' : 'debit', $types);
                return "SELECT 'wallet' AS kind, t.id AS src_id, CONCAT('WTX-', LPAD(t.id, 6, '0')) AS txn_id,
                               IF(t.direction = 'credit', 'wallet_credit', 'wallet_debit') AS type, t.direction AS direction,
                               CASE t.status WHEN 'pending' THEN 'pending' WHEN 'failed' THEN 'failed' ELSE 'completed' END AS status,
                               t.status AS source_status, t.amount AS amount, 'PKR' AS unit, t.created_at AS at,
                               w.owner_type AS party_role,
                               IF(w.owner_type = 'affiliate', CONCAT('AFF-', LPAD(w.affiliate_id, 4, '0')), {$agentId('u.id')}) AS party_id,
                               u.full_name AS party_name, u.email AS party_email,
                               'wallet' AS ref_kind, CONCAT('WAL-', LPAD(w.id, 5, '0')) AS ref_id, NULL AS order_id,
                               t.reason AS aux, NULL AS aux2, t.description AS extra
                          FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id JOIN users u ON u.id = w.user_id
                          LEFT JOIN sales_agent_profiles sp ON sp.user_id = w.user_id
                         WHERE t.type = 'manual_adjustment' AND t.direction IN " . $b->in($dirs) . ' AND ' . $period->sql('t.created_at', $b);
            default:
                $w = [$period->sql('lt.created_at', $b)];
                if (count($types) === 1) {
                    $w[] = $types[0] === 'adjustment' ? "lt.type = 'adjusted'" : "lt.type <> 'adjusted'";
                }
                return "SELECT 'loyalty' AS kind, lt.id AS src_id, CONCAT('LTX-', LPAD(lt.id, 6, '0')) AS txn_id,
                               IF(lt.type = 'adjusted', 'adjustment', 'loyalty_reward') AS type, lt.direction AS direction, 'completed' AS status,
                               lt.type AS source_status, ABS(lt.points) AS amount, 'points' AS unit, lt.created_at AS at,
                               'student' AS party_role, s.student_code AS party_id, COALESCE(s.full_name, u.full_name) AS party_name, u.email AS party_email,
                               CASE WHEN lt.redemption_id IS NOT NULL THEN 'redemption' WHEN lo.id IS NOT NULL THEN 'order' WHEN le.id IS NOT NULL THEN 'enrollment' ELSE 'none' END AS ref_kind,
                               CASE WHEN lt.redemption_id IS NOT NULL THEN CONCAT('RDM-', LPAD(lt.redemption_id, 5, '0')) WHEN lo.id IS NOT NULL THEN lo.order_number
                                    WHEN le.id IS NOT NULL THEN le.enrollment_code ELSE NULL END AS ref_id,
                               lo.id AS order_id, lt.source AS aux, NULL AS aux2, lt.description AS extra
                          FROM loyalty_transactions lt JOIN users u ON u.id = lt.user_id LEFT JOIN students s ON s.user_id = lt.user_id
                          LEFT JOIN orders lo ON lt.reference_type = 'order' AND lo.id = lt.reference_id
                          LEFT JOIN enrollments le ON lt.reference_type = 'enrollment' AND le.id = lt.reference_id
                         WHERE " . implode(' AND ', $w);
        }
    }

    /** Filters on the normalised row. $withType = false for the per-type counts. */
    private static function where(array $f, SqlParams $b, bool $withType): string
    {
        $w = ['1 = 1'];
        if ($withType && $f['type'] !== 'all') {
            $w[] = 'x.type = ' . $b->add($f['type']);
        }
        if ($f['status'] !== 'all') {
            $w[] = 'x.status = ' . $b->add($f['status']);
        }
        if ($f['direction'] !== 'all') {
            $w[] = 'x.direction = ' . $b->add($f['direction']);
        }
        if ($f['role'] !== 'all') {
            $w[] = 'x.party_role = ' . $b->add($f['role']);
        }
        if ($f['user'] !== 'all') {
            $w[] = 'x.party_id = ' . $b->add($f['user']);
        }
        if ($f['search'] !== '') {
            $like = '%' . addcslashes($f['search'], '%_\\') . '%';
            $cols = ['x.txn_id', 'x.party_name', 'x.party_email', 'x.party_id', 'x.ref_id', 'x.aux', 'x.aux2', 'x.extra'];
            $w[] = '(' . implode(' OR ', array_map(static fn ($c) => "{$c} LIKE " . $b->add($like), $cols)) . ')';
        }
        return implode(' AND ', $w);
    }

    private static function order(array $f): string
    {
        $col = self::SORTS[$f['sort']];
        // Ties fall back to newest first, then a stable source order.
        return "{$col} {$f['dir']}, x.at DESC, x.kind ASC, x.src_id DESC";
    }

    // ================================================================== presentation

    /**
     * @param list<array<string, mixed>> $rows normalised rows
     * @return list<array<string, mixed>>
     */
    public static function present(array $rows, array $scope): array
    {
        $titles = self::courseTitles(array_values(array_unique(array_filter(array_map(
            static fn ($r) => $r['kind'] === 'payment' ? (int) $r['order_id'] : null,
            $rows,
        )))));
        $staff = ($scope['kind'] ?? '') === 'staff';
        return array_map(static function (array $r) use ($titles, $staff) {
            $kind = (string) $r['kind'];
            $role = (string) $r['party_role'];
            $refKind = (string) $r['ref_kind'];
            return [
                'id' => (string) $r['txn_id'],
                'type' => $r['type'],
                'typeLabel' => self::typeLabel((string) $r['type']),
                'direction' => $r['direction'],
                'status' => $r['status'],
                'sourceStatus' => (string) $r['source_status'],
                'sourceStatusLabel' => self::SOURCE_LABELS[$kind][(string) $r['source_status']] ?? ucfirst(str_replace('_', ' ', (string) $r['source_status'])),
                'amount' => $r['unit'] === 'points' ? (int) $r['amount'] : Money::out($r['amount']),
                'unit' => $r['unit'],
                'currency' => $r['unit'] === 'PKR' ? 'PKR' : null,
                'at' => AuthService::iso((string) $r['at']),
                'user' => [
                    'id' => (string) ($r['party_id'] ?? ''),
                    'name' => (string) ($r['party_name'] ?? 'Unknown'),
                    'role' => $role,
                    'roleLabel' => ['student' => 'Student', 'affiliate' => 'Affiliate', 'sales_agent' => 'Sales agent'][$role] ?? $role,
                    'email' => $staff ? (string) ($r['party_email'] ?? '') : '',
                ],
                'reference' => $r['ref_id'] !== null && $refKind !== 'none'
                    ? ['label' => (string) $r['ref_id'], 'kind' => $refKind, 'id' => (string) $r['ref_id']]
                    : ['label' => (string) $r['txn_id'], 'kind' => 'none', 'id' => null],
                'description' => self::describe($r, $titles),
            ];
        }, $rows);
    }

    public static function typeLabel(string $type): string
    {
        return [
            'course_payment' => 'Course Payment', 'commission' => 'Commission', 'payout' => 'Payout', 'wallet_credit' => 'Wallet Credit',
            'wallet_debit' => 'Wallet Debit', 'loyalty_reward' => 'Loyalty Reward', 'adjustment' => 'Adjustment', 'refund' => 'Refund',
        ][$type] ?? $type;
    }

    /** @param array<int, string> $titles order id → "Course" or "Course +1 more" */
    private static function describe(array $r, array $titles): string
    {
        $course = static fn () => $titles[(int) ($r['order_id'] ?? 0)] ?? 'Course order';
        return match ((string) $r['kind']) {
            'payment' => $r['type'] === 'refund'
                ? 'Refund · ' . $course()
                : $course() . ' · ' . (OrderService::METHODS[$r['aux']] ?? (string) $r['aux']),
            'commission' => (static function () use ($r) {
                [$rateType, $rate] = array_pad(explode(':', (string) $r['aux2']), 2, '0');
                $basis = $rateType === 'fixed' ? 'Flat' : rtrim(rtrim(number_format((float) $rate, 2), '0'), '.') . '%';
                return "{$basis} commission · " . ($r['aux'] ?? 'Course') . ' · ' . $r['extra'];
            })(),
            'payout' => 'Payout · ' . (AffiliateService::PAYOUT_METHODS[$r['aux']] ?? (string) $r['aux']) . ($r['aux2'] ? " ({$r['aux2']})" : ''),
            'wallet' => ($r['direction'] === 'credit' ? 'Wallet credit' : 'Wallet debit') . ($r['aux'] ? ' — ' . $r['aux'] : ''),
            default => (string) ($r['extra'] ?? 'Loyalty points'),
        };
    }

    /** @param list<int> $orderIds @return array<int, string> one query for the page */
    private static function courseTitles(array $orderIds): array
    {
        if (!$orderIds) {
            return [];
        }
        $b = new SqlParams();
        $out = [];
        $count = [];
        foreach (DB::all('SELECT oi.order_id, c.title FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id IN ' . $b->in($orderIds) . ' ORDER BY oi.id', $b->all()) as $r) {
            $id = (int) $r['order_id'];
            $out[$id] ??= (string) $r['title'];
            $count[$id] = ($count[$id] ?? 0) + 1;
        }
        foreach ($count as $id => $n) {
            if ($n > 1) {
                $out[$id] .= ' +' . ($n - 1) . ' more';
            }
        }
        return $out;
    }

    /**
     * People who can appear in the staff user filter (bounded; one query per kind of person).
     * @param list<string> $types
     * @return list<array{id: string, name: string, role: string}>
     */
    private static function users(array $scope, array $types): array
    {
        $sources = array_values(array_unique(array_map(static fn ($t) => self::SOURCE_OF[$t], $types)));
        $out = [];
        if (array_intersect($sources, ['payments', 'loyalty'])) {
            $parts = [];
            if (in_array('payments', $sources, true)) {
                $parts[] = 's.id IN (SELECT o.student_id FROM payments p JOIN orders o ON o.id = p.order_id)';
            }
            if (in_array('loyalty', $sources, true)) {
                $parts[] = 's.user_id IN (SELECT user_id FROM loyalty_transactions)';
            }
            foreach (DB::all('SELECT s.student_code AS id, s.full_name AS name FROM students s WHERE ' . implode(' OR ', $parts) . ' ORDER BY s.full_name LIMIT 300') as $r) {
                $out[] = ['id' => (string) $r['id'], 'name' => (string) $r['name'], 'role' => 'student'];
            }
        }
        if (array_intersect($sources, ['commissions', 'payouts', 'wallets'])) {
            $has = '(EXISTS (SELECT 1 FROM wallets w WHERE w.user_id = u.id) OR EXISTS (SELECT 1 FROM commissions c WHERE c.beneficiary_user_id = u.id))';
            foreach (DB::all("SELECT CONCAT('AFF-', LPAD(a.id, 4, '0')) AS id, u.full_name AS name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE {$has} ORDER BY u.full_name LIMIT 300") as $r) {
                $out[] = ['id' => (string) $r['id'], 'name' => (string) $r['name'], 'role' => 'affiliate'];
            }
            foreach (DB::all("SELECT COALESCE(sp.agent_code, CONCAT('AGT-', LPAD(u.id, 4, '0'))) AS id, u.full_name AS name
                                FROM sales_agent_profiles sp JOIN users u ON u.id = sp.user_id WHERE {$has} ORDER BY u.full_name LIMIT 300") as $r) {
                $out[] = ['id' => (string) $r['id'], 'name' => (string) $r['name'], 'role' => 'sales_agent'];
            }
        }
        return $out;
    }

    // ================================================================== export helpers

    private static function filterText(array $f, array $scope): string
    {
        $parts = [];
        if ($f['view'] !== 'all') {
            $parts[] = 'View: ' . ['course' => 'Course payments', 'commission' => 'Commissions', 'wallet' => 'Wallet'][$f['view']];
        }
        if ($f['type'] !== 'all') {
            $parts[] = 'Type: ' . self::typeLabel($f['type']);
        }
        if ($f['status'] !== 'all') {
            $parts[] = 'Status: ' . ucfirst($f['status']);
        }
        if ($f['role'] !== 'all') {
            $parts[] = 'User type: ' . ['student' => 'Students', 'affiliate' => 'Affiliates', 'sales_agent' => 'Sales agents'][$f['role']];
        }
        if ($f['user'] !== 'all') {
            $parts[] = 'User: ' . $f['user'];
        }
        if ($f['direction'] !== 'all') {
            $parts[] = ucfirst($f['direction']) . 's only';
        }
        if ($f['search'] !== '') {
            $parts[] = "Search: \"{$f['search']}\"";
        }
        if ($scope['kind'] !== 'staff') {
            $parts[] = 'Your own records only';
        }
        return implode(' · ', $parts);
    }

    /** "2026-10-07 14:05" in the business time zone. */
    public static function localTime(?string $iso): string
    {
        if ($iso === null || $iso === '') {
            return '';
        }
        $tz = new \DateTimeZone((string) \App\Core\Config::get('app.timezone', 'Asia/Karachi'));
        return (new \DateTimeImmutable($iso))->setTimezone($tz)->format('Y-m-d H:i');
    }

    /** @param list<list<mixed>> $table header row first */
    public static function pdf(string $title, string $period, string $filters, array $table, int|false $amountCol): string
    {
        $pdf = new \App\Helpers\SimplePdf("TST Partner · {$title} · {$period}");
        $pdf->line('TST PARTNER · TRANSACTIONS', 7.5, true, '0.45');
        $pdf->heading($title, 18);
        $pdf->line($period, 9);
        if ($filters !== '') {
            $pdf->line("Filters: {$filters}", 8.5);
        }
        $tz = new \DateTimeZone((string) \App\Core\Config::get('app.timezone', 'Asia/Karachi'));
        $pdf->line('Generated ' . (new \DateTimeImmutable('now', $tz))->format('d M Y H:i') . ' · ' . (count($table) - 1) . ' transactions', 8, false, '0.5');
        $pdf->gap(6);
        $head = array_shift($table);
        $rows = array_map(static fn ($r) => array_map(static fn ($v, $i) => $i === $amountCol && is_numeric($v) ? number_format((float) $v, 2) : (string) ($v ?? ''), $r, array_keys($r)), $table);
        $pdf->table($head, $rows, array_map(static fn ($i) => $i === $amountCol, array_keys($head)));
        return $pdf->output();
    }

    public static function logExport(Request $request, string $format, string $filename, int $rows, string $period): void
    {
        ActivityLogger::log($request, 'transactions.exported', sprintf('Exported transactions as %s (%d rows)', strtoupper($format), $rows), null,
            ['format' => $format, 'filename' => $filename, 'rows' => $rows, 'period' => $period]);
    }
}
