<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\Request;
use App\Models\ActivityLog;

/**
 * Proves every loyalty account from its ledger — read-only: it reports and logs mismatches and
 * never changes a balance (a real discrepancy is investigated and corrected with an adjustment).
 *
 * For each account (opening balance is 0):
 *   earned − reversed + adjustments − redeemed + returned − expired = points_balance
 *   each row starts where the previous one ended (balance chain), none below zero
 *   redeemed − returned = reserved + lifetime redeemed
 *   reserved = open (pending / approved) redemptions; lifetime redeemed = completed redemptions
 *   lifetime points = earned − reversed + added points; lifetime expired = expired points
 *   tier = the tier for the lifetime points
 *   every redemption has exactly the ledger rows its status requires
 */
final class LoyaltyReconciliationService
{
    /** @return array{checkedAt: string, accounts: int, ok: int, mismatched: int, results: list<array<string, mixed>>} */
    public static function run(?Request $request = null, bool $log = true): array
    {
        $results = [];
        foreach (DB::all('SELECT id FROM loyalty_accounts ORDER BY id') as $row) {
            $results[] = self::checkAccount((int) $row['id'], $log, $request);
        }
        $bad = array_values(array_filter($results, static fn ($r) => !$r['ok']));
        return [
            'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'),
            'accounts' => count($results),
            'ok' => count($results) - count($bad),
            'mismatched' => count($bad),
            'results' => $bad,
        ];
    }

    /** @return array{account: int, ok: bool, issues: list<string>, ledger: array<string, int>} */
    public static function checkAccount(int $accountId, bool $log = false, ?Request $request = null): array
    {
        $a = DB::first('SELECT * FROM loyalty_accounts WHERE id = ?', [$accountId]);
        if (!$a) {
            return ['account' => $accountId, 'ok' => false, 'issues' => ['Account not found.'], 'ledger' => []];
        }
        $issues = [];
        $sum = array_fill_keys(['earned', 'reversed', 'adjusted', 'added', 'redeemed', 'returned', 'expired'], 0);
        $prev = 0;
        $n = 0;
        foreach (DB::all('SELECT * FROM loyalty_transactions WHERE loyalty_account_id = ? ORDER BY id', [$accountId]) as $t) {
            $n++;
            $p = (int) $t['points'];
            $no = LoyaltyService::txNumber((int) $t['id']);
            if ((int) $t['balance_before'] !== $prev) {
                $issues[] = "{$no} doesn't start where the previous transaction ended.";
            }
            if ((int) $t['balance_after'] !== (int) $t['balance_before'] + $p || (int) $t['balance_after'] < 0) {
                $issues[] = "{$no} has inconsistent balances.";
            }
            if ((int) $t['user_id'] !== (int) $a['user_id']) {
                $issues[] = "{$no} belongs to another member.";
            }
            $sum[$t['type']] += abs($p) * ($t['type'] === 'adjusted' ? ($p > 0 ? 1 : -1) : 1);
            if ($t['type'] === 'adjusted' && $p > 0) {
                $sum['added'] += $p;
            }
            $prev = (int) $t['balance_after'];
        }
        $balance = (int) $a['points_balance'];
        $ledger = $sum['earned'] - $sum['reversed'] + $sum['adjusted'] - $sum['redeemed'] + $sum['returned'] - $sum['expired'];
        if ($ledger !== $balance) {
            $issues[] = "Balance is {$balance} points, but the ledger adds up to {$ledger}.";
        }
        if ($n > 0 && $prev !== $balance) {
            $issues[] = "Balance is {$balance} points, the last transaction ended at {$prev}.";
        }
        $reserved = (int) $a['reserved_points'];
        $redeemed = (int) $a['lifetime_redeemed'];
        if ($sum['redeemed'] - $sum['returned'] !== $reserved + $redeemed) {
            $issues[] = 'Redeemed − returned is ' . ($sum['redeemed'] - $sum['returned']) . ' points, but reserved + lifetime redeemed is ' . ($reserved + $redeemed) . '.';
        }
        $r = DB::first(
            "SELECT COALESCE(SUM(CASE WHEN status IN ('pending','approved') THEN points END), 0) AS open_p,
                    COALESCE(SUM(CASE WHEN status = 'completed' THEN points END), 0) AS done_p
               FROM loyalty_redemptions WHERE loyalty_account_id = ?",
            [$accountId],
        ) ?? ['open_p' => 0, 'done_p' => 0];
        if ($reserved !== (int) $r['open_p']) {
            $issues[] = "Reserved is {$reserved} points, open redemptions add up to {$r['open_p']}.";
        }
        if ($redeemed !== (int) $r['done_p']) {
            $issues[] = "Lifetime redeemed is {$redeemed} points, completed redemptions add up to {$r['done_p']}.";
        }
        $lifetime = $sum['earned'] - $sum['reversed'] + $sum['added'];
        if ((int) $a['lifetime_points'] !== max(0, $lifetime)) {
            $issues[] = "Lifetime points are {$a['lifetime_points']}, the ledger says {$lifetime}.";
        }
        if ((int) $a['lifetime_expired'] !== $sum['expired']) {
            $issues[] = "Lifetime expired is {$a['lifetime_expired']}, the ledger says {$sum['expired']}.";
        }
        if ($a['tier'] !== LoyaltyService::tierFor((int) $a['lifetime_points'])) {
            $issues[] = "Tier is {$a['tier']}, lifetime points give " . LoyaltyService::tierFor((int) $a['lifetime_points']) . '.';
        }
        foreach (DB::all(
            "SELECT x.id, x.status, x.points,
                    (SELECT COUNT(*) FROM loyalty_transactions t WHERE t.redemption_id = x.id AND t.type = 'redeemed' AND t.points = -x.points) AS reserve_n,
                    (SELECT COUNT(*) FROM loyalty_transactions t WHERE t.redemption_id = x.id AND t.type = 'returned' AND t.points = x.points) AS return_n,
                    (SELECT COUNT(*) FROM loyalty_transactions t WHERE t.redemption_id = x.id) AS all_n
               FROM loyalty_redemptions x WHERE x.loyalty_account_id = ?",
            [$accountId],
        ) as $x) {
            $back = in_array($x['status'], ['rejected', 'cancelled'], true);
            if ((int) $x['reserve_n'] !== 1 || (int) $x['return_n'] !== ($back ? 1 : 0) || (int) $x['all_n'] !== ($back ? 2 : 1)) {
                $issues[] = LoyaltyService::redemptionNumber((int) $x['id']) . " ({$x['status']}) doesn't have the ledger entries its status requires.";
            }
        }
        if ($issues && $log) {
            ActivityLog::insert(null, 'loyalty.reconciliation_mismatch', 'loyalty', "Loyalty account #{$accountId}: " . count($issues) . ' reconciliation issue(s) — ' . mb_substr($issues[0], 0, 300),
                'loyalty_account', $accountId, ['issues' => array_slice($issues, 0, 20)], $request?->ip(), $request?->userAgent());
        }
        return [
            'account' => $accountId,
            'ok' => $issues === [],
            'issues' => $issues,
            'ledger' => [
                'transactions' => $n, 'earned' => $sum['earned'], 'reversed' => $sum['reversed'], 'adjusted' => $sum['adjusted'],
                'redeemed' => $sum['redeemed'], 'returned' => $sum['returned'], 'expired' => $sum['expired'],
                'balance' => $balance, 'reserved' => $reserved, 'lifetimeRedeemed' => $redeemed,
            ],
        ];
    }
}
