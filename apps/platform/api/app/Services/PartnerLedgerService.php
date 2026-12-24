<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;
use App\Helpers\Period;
use App\Helpers\SqlParams;
use App\Helpers\Spreadsheet;

/**
 * The affiliate's / sales agent's own Transactions page: their wallet statement — every
 * wallet_transactions entry of their own wallet (with the balance before and after) plus their
 * commissions still in the validation period (shown, not yet in the balance). Read-only;
 * filtered, totalled and paginated in SQL.
 *
 * The owner is the signed-in user (TransactionService::scope) — nothing in the query string can
 * point at another wallet.
 */
final class PartnerLedgerService
{
    public const TYPES = ['commission', 'payout', 'refund', 'adjustment', 'reward'];
    public const STATUSES = ['completed', 'pending', 'processing', 'rejected', 'reversed'];
    private const PAGE_SIZES = [10, 20, 25, 50, 100];

    /** GET /api/transactions for an affiliate or a sales agent. */
    public static function list(Request $request, array $scope): array
    {
        CommissionService::releaseDue($request);
        $f = self::filters($request);
        $w = self::wallet($scope);

        $sb = new SqlParams();
        $s = DB::first(
            'SELECT COUNT(*) AS n,
                    COALESCE(SUM(CASE WHEN x.balance IS NOT NULL AND x.amount > 0 THEN x.amount END), 0) AS money_in,
                    COALESCE(SUM(CASE WHEN x.balance IS NOT NULL AND x.amount < 0 THEN -x.amount END), 0) AS money_out,
                    COALESCE(SUM(CASE WHEN x.balance IS NULL THEN x.amount END), 0) AS pending
               FROM ' . self::source($scope, $w, $f['period'], $sb) . ' WHERE ' . self::where($f, $sb),
            $sb->all(),
        ) ?? [];
        $total = (int) ($s['n'] ?? 0);
        $pages = max(1, (int) ceil($total / $f['pageSize']));
        $page = min($f['page'], $pages);

        $rb = new SqlParams();
        $rows = DB::all(
            'SELECT x.* FROM ' . self::source($scope, $w, $f['period'], $rb) . ' WHERE ' . self::where($f, $rb)
                . ' ORDER BY x.at DESC, x.src_id DESC LIMIT ' . $f['pageSize'] . ' OFFSET ' . (($page - 1) * $f['pageSize']),
            $rb->all(),
        );
        $ab = new SqlParams();
        $all = (int) DB::value('SELECT COUNT(*) FROM ' . self::source($scope, $w, Period::resolve('all'), $ab), $ab->all());

        return [
            'items' => array_map(self::present(...), $rows),
            'page' => $page, 'pageSize' => $f['pageSize'], 'total' => $total, 'totalPages' => $pages,
            'summary' => [
                'count' => $total,
                'moneyIn' => Money::out($s['money_in'] ?? 0),
                'moneyOut' => Money::out($s['money_out'] ?? 0),
                'pending' => Money::out($s['pending'] ?? 0),
            ],
            'balance' => Money::out($w['available_balance'] ?? 0),
            'all' => $all,
            'period' => $f['period']->toArray(),
            'scope' => 'partner',
            'role' => $scope['role'],
        ];
    }

    /** GET /api/transactions/{WTX-… | COM-…} — only an entry of your own statement (else 404). */
    public static function show(Request $request, array $scope, string $id): array
    {
        $w = self::wallet($scope);
        $b = new SqlParams();
        $row = null;
        if (preg_match('/^(WTX|COM)-(\d{1,12})$/i', trim($id), $m)) {
            $row = DB::first(
                'SELECT x.* FROM ' . self::source($scope, $w, Period::resolve('all'), $b) . ' WHERE x.kind = ' . $b->add(strtoupper($m[1]) === 'WTX' ? 'wallet' : 'commission')
                    . ' AND x.src_id = ' . $b->add((int) $m[2]),
                $b->all(),
            );
        }
        if (!$row) {
            throw HttpException::notFound('Transaction not found.');
        }
        $t = self::present($row);
        [$note, $context] = self::explain($row, $scope);
        return $t + ['newBalance' => $t['balance'], 'note' => $note, 'context' => $context];
    }

    /** GET /api/transactions/export — the whole filtered statement (CSV, Excel or PDF). */
    public static function export(Request $request, array $scope, string $format): array
    {
        $f = self::filters($request);
        $w = self::wallet($scope);
        $b = new SqlParams();
        $from = self::source($scope, $w, $f['period'], $b);
        $where = self::where($f, $b);
        if ((int) DB::value("SELECT COUNT(*) FROM {$from} WHERE {$where}", $b->all()) > TransactionService::EXPORT_LIMIT) {
            throw HttpException::validation(['export' => 'That is too many transactions for one file — narrow the dates or filters first.']);
        }
        $rows = array_map(self::present(...), DB::all("SELECT x.* FROM {$from} WHERE {$where} ORDER BY x.at DESC, x.src_id DESC", $b->all()));
        $table = [['Transaction ID', 'Date', 'Type', 'Description', 'Detail', 'Amount', 'Balance after', 'Status', 'Reference']];
        foreach ($rows as $r) {
            $table[] = [$r['id'], TransactionService::localTime($r['date']), ucfirst($r['type']), $r['description'], $r['detail'], $r['amount'],
                $r['balance'], ucfirst($r['status']), $r['reference']];
        }
        $filename = 'tst-transactions-' . Dates::today() . ".{$format}";
        $parts = array_filter([
            $f['type'] !== 'all' ? 'Type: ' . ucfirst($f['type']) : null,
            $f['status'] !== 'all' ? 'Status: ' . ucfirst($f['status']) : null,
            $f['search'] !== '' ? "Search: \"{$f['search']}\"" : null,
        ]);
        $body = match ($format) {
            'xlsx' => Spreadsheet::xlsx([['name' => 'Transactions', 'rows' => $table, 'bold' => [0], 'money' => [5, 6]]]),
            'pdf' => TransactionService::pdf('My transactions', $f['period']->label(), implode(' · ', $parts), $table, 5),
            default => Spreadsheet::csv([['name' => 'Transactions', 'rows' => $table]]),
        };
        TransactionService::logExport($request, $format, $filename, count($rows), $f['period']->label());
        return ['body' => $body, 'filename' => $filename, 'mime' => ReportExportService::FORMATS[$format]];
    }

    // ------------------------------------------------------------------ SQL

    private static function filters(Request $request): array
    {
        $type = trim((string) ($request->query('type') ?? 'all'));
        if ($type !== 'all' && !in_array($type, self::TYPES, true)) {
            throw HttpException::validation(['type' => 'Choose a valid transaction type.']);
        }
        $status = trim((string) ($request->query('status') ?? 'all'));
        if ($status !== 'all' && !in_array($status, self::STATUSES, true)) {
            throw HttpException::validation(['status' => 'Choose a valid status.']);
        }
        $size = (int) ($request->query('pageSize') ?? 20);
        return [
            'type' => $type, 'status' => $status,
            'search' => mb_substr(trim((string) ($request->query('search') ?? $request->query('q') ?? '')), 0, 100),
            'period' => Period::resolve($request->query('date'), $request->query('from'), $request->query('to')),
            'page' => max(1, (int) ($request->query('page') ?? 1)),
            'pageSize' => in_array($size, self::PAGE_SIZES, true) ? $size : 20,
        ];
    }

    /** The signed-in partner's wallet (null until their first credit opened one). */
    private static function wallet(array $scope): ?array
    {
        return DB::first('SELECT id, available_balance FROM wallets WHERE user_id = ? AND owner_type = ?', [$scope['userId'], $scope['role']]);
    }

    /**
     * Columns: kind, src_id, txn_id, type, status, source_type, amount (signed), balance, prev_balance, at, commission_id,
     * payout_id, order_number, student_name, course_title, payout_method, account_masked, payout_status, reason, available_from.
     */
    private static function source(array $scope, ?array $w, Period $period, SqlParams $b): string
    {
        $parts = [];
        if ($w !== null) {
            $parts[] = "SELECT 'wallet' AS kind, t.id AS src_id, CONCAT('WTX-', LPAD(t.id, 6, '0')) AS txn_id,
                               CASE t.type WHEN 'commission_available' THEN 'commission' WHEN 'commission_reinstatement' THEN 'commission'
                                           WHEN 'commission_reversal' THEN 'refund' WHEN 'manual_adjustment' THEN 'adjustment' ELSE 'payout' END AS type,
                               CASE WHEN t.type = 'payout' THEN (CASE p.status WHEN 'paid' THEN 'completed' WHEN 'processing' THEN 'processing'
                                                                  WHEN 'rejected' THEN 'rejected' WHEN 'cancelled' THEN 'rejected' WHEN 'failed' THEN 'rejected' ELSE 'pending' END)
                                    WHEN t.status = 'pending' THEN 'pending' WHEN t.status = 'failed' THEN 'rejected' ELSE 'completed' END AS status,
                               t.type AS source_type, IF(t.direction = 'credit', t.amount, -t.amount) AS amount,
                               t.balance_after AS balance, t.balance_before AS prev_balance, t.created_at AS at,
                               t.commission_id, t.payout_id, o.order_number, s.full_name AS student_name, co.title AS course_title,
                               p.method AS payout_method, p.account_masked, p.status AS payout_status, t.reason, NULL AS available_from
                          FROM wallet_transactions t LEFT JOIN commissions c ON c.id = t.commission_id LEFT JOIN orders o ON o.id = c.order_id
                          LEFT JOIN students s ON s.id = c.student_id LEFT JOIN courses co ON co.id = c.course_id
                          LEFT JOIN payout_requests p ON p.id = t.payout_id
                         WHERE t.wallet_id = " . $b->add((int) $w['id']) . ' AND ' . $period->sql('t.created_at', $b);
        }
        // Commissions still in their validation period: shown, not in the balance yet.
        $date = 'COALESCE(c.earned_at, c.created_at)';
        $parts[] = "SELECT 'commission' AS kind, c.id AS src_id, CONCAT('COM-', LPAD(c.id, 6, '0')) AS txn_id, 'commission' AS type, 'pending' AS status,
                           'pending_commission' AS source_type, c.amount - c.reversed_amount AS amount, NULL AS balance, NULL AS prev_balance, {$date} AS at,
                           c.id AS commission_id, NULL AS payout_id, o.order_number, s.full_name AS student_name, co.title AS course_title,
                           NULL AS payout_method, NULL AS account_masked, NULL AS payout_status, NULL AS reason, c.validation_ends_at AS available_from
                      FROM commissions c JOIN orders o ON o.id = c.order_id LEFT JOIN students s ON s.id = c.student_id LEFT JOIN courses co ON co.id = c.course_id
                     WHERE c.beneficiary_user_id = " . $b->add((int) $scope['userId']) . ' AND c.source_type = ' . $b->add($scope['role'])
            . " AND c.status = 'pending' AND " . $period->sql($date, $b);
        return '(' . implode(' UNION ALL ', $parts) . ') x';
    }

    private static function where(array $f, SqlParams $b): string
    {
        $w = ['1 = 1'];
        if ($f['type'] !== 'all') {
            $w[] = 'x.type = ' . $b->add($f['type']);
        }
        if ($f['status'] !== 'all') {
            $w[] = 'x.status = ' . $b->add($f['status']);
        }
        if ($f['search'] !== '') {
            $like = '%' . addcslashes($f['search'], '%_\\') . '%';
            $cols = ['x.txn_id', 'x.order_number', 'x.student_name', 'x.course_title', 'x.reason', "CONCAT('COM-', LPAD(x.commission_id, 6, '0'))", "CONCAT('PAY-', LPAD(x.payout_id, 6, '0'))"];
            $w[] = '(' . implode(' OR ', array_map(static fn ($c) => "{$c} LIKE " . $b->add($like), $cols)) . ')';
        }
        return implode(' AND ', $w);
    }

    // ------------------------------------------------------------------ presentation

    private static function present(array $t): array
    {
        $order = (string) ($t['order_number'] ?? '');
        $who = trim(($t['student_name'] ?? '') . ($t['course_title'] ? ' · ' . $t['course_title'] : ''), ' ·');
        $payout = $t['payout_id'] ? PayoutService::number((int) $t['payout_id']) : null;
        $commission = $t['commission_id'] ? CommissionService::number((int) $t['commission_id']) : null;
        $method = AffiliateService::PAYOUT_METHODS[$t['payout_method']] ?? 'your account';
        [$description, $detail, $reference] = match ((string) $t['source_type']) {
            'commission_available' => ["Commission · {$order}", $who ?: null, $order],
            'commission_reinstatement' => ["Commission restored · {$order}", $who ?: null, $order],
            'commission_reversal' => ["Refund · {$order} — commission reversed", $who ?: null, $order],
            'manual_adjustment' => ['Adjustment — ' . ($t['reason'] ?: 'balance correction'), null, WalletService::txNumber((int) $t['src_id'])],
            'payout' => ["Payout to {$method}" . ($t['account_masked'] ? " ({$t['account_masked']})" : ''), $payout, $payout],
            'payout_reversal' => ["Payout {$payout} returned to your wallet", ucfirst((string) $t['payout_status']), $payout],
            'pending_commission' => ["Commission · {$order}",
                trim(($who ? "{$who} · " : '') . 'available ' . ($t['available_from'] ? gmdate('d M Y', (int) strtotime($t['available_from'] . ' UTC')) : 'after validation')), $order],
            default => ['Wallet entry', null, null],
        };
        $isPayout = in_array($t['source_type'], ['payout', 'payout_reversal'], true);
        return [
            'id' => (string) $t['txn_id'],
            'type' => $t['type'],
            'description' => $description,
            'detail' => $detail,
            'amount' => Money::out($t['amount']),
            'balance' => $t['balance'] === null ? null : Money::out($t['balance']),
            'previousBalance' => $t['prev_balance'] === null ? null : Money::out($t['prev_balance']),
            'status' => $t['status'],
            'date' => AuthService::iso((string) $t['at']),
            'commissionId' => $commission,
            'reference' => $reference,
            // The record the entry belongs to, for the portal's link.
            'ref' => $isPayout ? $payout : $commission,
            'refKind' => $isPayout ? 'payout' : ($commission ? 'commission' : null),
        ];
    }

    /** @return array{0: string, 1: list<array{label: string, value: string}>} */
    private static function explain(array $t, array $scope): array
    {
        $context = [];
        if ($t['commission_id']) {
            $c = DB::first('SELECT c.rate_type, c.rate, c.amount, c.reversed_amount, o.order_number, o.total FROM commissions c JOIN orders o ON o.id = c.order_id
                             WHERE c.id = ? AND c.beneficiary_user_id = ?', [(int) $t['commission_id'], $scope['userId']]);
            if ($c) {
                $context = array_values(array_filter([
                    $t['student_name'] ? ['label' => 'Customer', 'value' => (string) $t['student_name']] : null,
                    $t['course_title'] ? ['label' => 'Course', 'value' => (string) $t['course_title']] : null,
                    ['label' => 'Order', 'value' => "{$c['order_number']} · PKR " . number_format((float) $c['total'])],
                    ['label' => 'Commission rate', 'value' => CommissionRuleService::summary($c['rate_type'], $c['rate'])],
                ]));
            }
        } elseif ($t['payout_id']) {
            $context = [
                ['label' => 'Payment method', 'value' => trim((AffiliateService::PAYOUT_METHODS[$t['payout_method']] ?? '') . ' ' . ($t['account_masked'] ?? ''))],
                ['label' => 'Payout status', 'value' => ucfirst(str_replace('_', ' ', (string) $t['payout_status']))],
            ];
        }
        $note = match ((string) $t['source_type']) {
            'pending_commission' => 'Not in your balance yet — credited when the validation period ends'
                . ($t['available_from'] ? ' on ' . gmdate('d M Y', (int) strtotime($t['available_from'] . ' UTC')) : '') . '.',
            'commission_available' => 'Credited to your balance when the validation period ended.',
            'commission_reinstatement' => 'The commission was restored, so it was credited again.',
            'commission_reversal' => 'The order was refunded, so this commission was taken back from your balance.',
            'payout' => $t['status'] === 'rejected'
                ? 'The amount was held from your balance when the payout was requested, then returned when it did not go ahead.'
                : 'The amount is held from your balance while the payout is reviewed and sent.',
            'payout_reversal' => 'The payout did not go ahead, so the amount it held was returned to your balance.',
            'manual_adjustment' => 'A correction made by TST to your balance.',
            default => '',
        };
        return [$note, $context];
    }
}
