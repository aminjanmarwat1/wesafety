<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\Request;
use App\Helpers\Money;
use App\Models\ActivityLog;

/**
 * Proves every wallet from its ledger — read-only: it reports and logs mismatches, it never
 * changes a balance (a real discrepancy is investigated and corrected with a new ledger row).
 *
 * For each wallet:
 *   opening balance + credits − debits = available − owed           (opening is 0 for every wallet)
 *   each row starts where the previous one ended (balance/owed chain)
 *   the wallet's balances equal the last row's
 *   lifetime earned = commission credits, reversed = reversals − reinstatements
 *   payout debits − payout reversals = reserved + lifetime paid; reserved = open payout requests,
 *   lifetime paid = paid payout requests (wallet ledger + payout ledger = wallet state)
 *   lifetime earned − reversed − paid − reserved + net manual adjustments = available − owed
 *   every payout has exactly the wallet- and payout-ledger rows its status calls for
 *   pending balance = commissions still in their validation period
 *   every commission's ledger total = what it's worth now (available/paid: amount − reversed, else 0)
 */
final class WalletReconciliationService
{
    /**
     * GET /api/wallets/reconciliation (and the CLI script): every affiliate wallet, or one.
     * @return array{checkedAt: string, wallets: int, ok: int, mismatched: int, results: list<array<string, mixed>>}
     */
    public static function run(?Request $request = null, bool $log = true): array
    {
        $results = [];
        // Affiliate and sales agent wallets alike.
        foreach (DB::all('SELECT id FROM wallets ORDER BY id') as $row) {
            $results[] = self::checkWallet((int) $row['id'], $log, $request);
        }
        $bad = array_values(array_filter($results, static fn ($r) => !$r['ok']));
        return [
            'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'),
            'wallets' => count($results),
            'ok' => count($results) - count($bad),
            'mismatched' => count($bad),
            'results' => $bad,
        ];
    }

    /** @return array{wallet: string, ok: bool, issues: list<string>, ledger: array<string, float>} */
    public static function checkWallet(int $walletId, bool $log = false, ?Request $request = null): array
    {
        $w = DB::first('SELECT * FROM wallets WHERE id = ?', [$walletId]);
        $number = WalletService::number($walletId);
        if (!$w) {
            return ['wallet' => $number, 'ok' => false, 'issues' => ['Wallet not found.'], 'ledger' => []];
        }
        $issues = [];
        $credits = $debits = $earned = $reversed = $payoutOut = $payoutBack = $manual = '0.00';
        $prevBalance = $prevOwed = '0.00';
        $n = 0;
        foreach (DB::all('SELECT * FROM wallet_transactions WHERE wallet_id = ? ORDER BY id', [$walletId]) as $t) {
            $n++;
            $amount = Money::of($t['amount']);
            $tx = WalletService::txNumber((int) $t['id']);
            if (Money::cmp(Money::of($t['balance_before']), $prevBalance) !== 0 || Money::cmp(Money::of($t['owed_before']), $prevOwed) !== 0) {
                $issues[] = "{$tx} doesn't start where the previous transaction ended.";
            }
            if ($t['currency'] !== $w['currency']) {
                $issues[] = "{$tx} is in {$t['currency']}, the wallet in {$w['currency']}.";
            }
            if ($t['owner_type'] !== $w['owner_type'] || (int) $t['affiliate_id'] !== (int) $w['affiliate_id']) {
                $issues[] = "{$tx} belongs to another owner.";
            }
            if ($t['direction'] === 'credit') {
                $credits = Money::add($credits, $amount);
            } else {
                $debits = Money::add($debits, $amount);
            }
            match ($t['type']) {
                'commission_available' => $earned = Money::add($earned, $amount),
                'commission_reversal' => $reversed = Money::add($reversed, $amount),
                'commission_reinstatement' => $reversed = Money::sub($reversed, $amount),
                'payout' => $payoutOut = Money::add($payoutOut, $amount),
                'payout_reversal' => $payoutBack = Money::add($payoutBack, $amount),
                'manual_adjustment' => $manual = $t['direction'] === 'credit' ? Money::add($manual, $amount) : Money::sub($manual, $amount),
                default => null,
            };
            $prevBalance = Money::of($t['balance_after']);
            $prevOwed = Money::of($t['owed_after']);
        }
        $available = Money::of($w['available_balance']);
        $owed = Money::of($w['amount_owed']);
        $netStored = Money::sub($available, $owed);
        $netLedger = Money::sub($credits, $debits);
        if (Money::cmp($netStored, $netLedger) !== 0) {
            $issues[] = "Available − owed is PKR {$netStored}, but credits − debits is PKR {$netLedger}.";
        }
        if (Money::cmp($available, $prevBalance) !== 0 || Money::cmp($owed, $prevOwed) !== 0) {
            $issues[] = "The wallet balance (PKR {$available}, owed PKR {$owed}) differs from the last transaction (PKR {$prevBalance}, owed PKR {$prevOwed}).";
        }
        foreach (['lifetime_earned' => $earned, 'lifetime_reversed' => $reversed] as $col => $expected) {
            if (Money::cmp(Money::of($w[$col]), $expected) !== 0) {
                $issues[] = str_replace('_', ' ', ucfirst($col)) . " is PKR {$w[$col]}, the ledger says PKR {$expected}.";
            }
        }
        // Payouts: the wallet ledger's payout debits − reversals = what's reserved + what's been paid,
        // and both must match the payout requests themselves.
        $reservedStored = Money::of($w['reserved_balance']);
        $paidStored = Money::of($w['lifetime_paid']);
        $payoutNet = Money::sub($payoutOut, $payoutBack);
        if (Money::cmp($payoutNet, Money::add($reservedStored, $paidStored)) !== 0) {
            $issues[] = "Payout debits − reversals are PKR {$payoutNet}, but reserved + lifetime paid is PKR " . Money::add($reservedStored, $paidStored) . '.';
        }
        $p = DB::first(
            "SELECT COALESCE(SUM(CASE WHEN status IN ('pending','under_review','approved','processing') THEN amount END), 0) AS open_amt,
                    COALESCE(SUM(CASE WHEN status = 'paid' THEN amount END), 0) AS paid_amt
               FROM payout_requests WHERE wallet_id = ?",
            [$walletId],
        ) ?? ['open_amt' => 0, 'paid_amt' => 0];
        if (Money::cmp($reservedStored, Money::of($p['open_amt'])) !== 0) {
            $issues[] = "Reserved balance is PKR {$reservedStored}, open payouts add up to PKR " . Money::of($p['open_amt']) . '.';
        }
        if (Money::cmp($paidStored, Money::of($p['paid_amt'])) !== 0) {
            $issues[] = "Lifetime paid is PKR {$paidStored}, paid payouts add up to PKR " . Money::of($p['paid_amt']) . '.';
        }
        $position = Money::add(Money::sub(Money::sub(Money::sub(Money::of($w['lifetime_earned']), Money::of($w['lifetime_reversed'])), $paidStored), $reservedStored), $manual);
        if (Money::cmp($position, $netStored) !== 0) {
            $issues[] = "Earned − reversed − paid − reserved + adjustments is PKR {$position}, but available − owed is PKR {$netStored}.";
        }
        // Every payout has exactly the ledger rows its status calls for, for its full amount.
        foreach (DB::all(
            "SELECT p.id, p.status, p.amount,
                    (SELECT COUNT(*) FROM wallet_transactions t WHERE t.payout_id = p.id AND t.type = 'payout' AND t.amount = p.amount) AS w_reserve,
                    (SELECT COUNT(*) FROM wallet_transactions t WHERE t.payout_id = p.id AND t.type = 'payout_reversal' AND t.amount = p.amount) AS w_reversal,
                    (SELECT COUNT(*) FROM wallet_transactions t WHERE t.payout_id = p.id) AS w_all,
                    (SELECT COUNT(*) FROM payout_transactions x WHERE x.payout_request_id = p.id AND x.type = 'reserve' AND x.amount = p.amount) AS p_reserve,
                    (SELECT COUNT(*) FROM payout_transactions x WHERE x.payout_request_id = p.id AND x.type = 'paid' AND x.amount = p.amount) AS p_paid,
                    (SELECT COUNT(*) FROM payout_transactions x WHERE x.payout_request_id = p.id AND x.type = 'reversal' AND x.amount = p.amount) AS p_reversal,
                    (SELECT COUNT(*) FROM payout_transactions x WHERE x.payout_request_id = p.id) AS p_all
               FROM payout_requests p WHERE p.wallet_id = ?",
            [$walletId],
        ) as $r) {
            $released = in_array($r['status'], ['rejected', 'cancelled', 'failed'], true);
            $paidOut = $r['status'] === 'paid';
            $want = ['w_reserve' => 1, 'w_reversal' => $released ? 1 : 0, 'w_all' => $released ? 2 : 1,
                'p_reserve' => 1, 'p_paid' => $paidOut ? 1 : 0, 'p_reversal' => $released ? 1 : 0, 'p_all' => ($released || $paidOut) ? 2 : 1];
            foreach ($want as $k => $n) {
                if ((int) $r[$k] !== $n) {
                    $issues[] = PayoutService::number((int) $r['id']) . " ({$r['status']}) doesn't have the ledger entries its status requires ({$k}: {$r[$k]}, expected {$n}).";
                    break;
                }
            }
        }
        [$scope, $owner] = WalletService::commissionScope($w);
        $pending = Money::of(DB::value(
            "SELECT COALESCE(SUM(amount - reversed_amount), 0) FROM commissions WHERE {$scope} AND status = 'pending' AND currency = ?",
            [$owner, $w['currency']],
        ));
        if (Money::cmp($pending, Money::of($w['pending_balance'])) !== 0) {
            $issues[] = "Pending balance is PKR {$w['pending_balance']}, pending commissions add up to PKR {$pending}.";
        }
        foreach (DB::all(
            "SELECT c.id, c.status, c.amount, c.reversed_amount,
                    COALESCE(SUM(CASE WHEN t.type IN ('commission_available', 'commission_reinstatement') THEN t.amount WHEN t.type = 'commission_reversal' THEN -t.amount END), 0) AS net
               FROM commissions c LEFT JOIN wallet_transactions t ON t.commission_id = c.id
              WHERE c.{$scope} AND c.currency = ?
              GROUP BY c.id, c.status, c.amount, c.reversed_amount",
            [$owner, $w['currency']],
        ) as $c) {
            $worth = in_array($c['status'], ['available', 'paid'], true) ? Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount'])) : '0.00';
            if (Money::cmp(Money::of($c['net']), $worth) !== 0) {
                $issues[] = CommissionService::number((int) $c['id']) . " is worth PKR {$worth} ({$c['status']}) but the ledger holds PKR " . Money::of($c['net']) . '.';
            }
        }
        if ($issues && $log) {
            ActivityLog::insert(null, 'wallets.reconciliation_mismatch', 'wallets', "{$number}: " . count($issues) . ' reconciliation issue(s) — ' . mb_substr($issues[0], 0, 300),
                'wallet', $walletId, ['issues' => array_slice($issues, 0, 20)], $request?->ip(), $request?->userAgent());
        }
        return [
            'wallet' => $number,
            'ok' => $issues === [],
            'issues' => $issues,
            'ledger' => [
                'transactions' => $n, 'credits' => Money::out($credits), 'debits' => Money::out($debits),
                'earned' => Money::out($earned), 'reversed' => Money::out($reversed), 'payouts' => Money::out($payoutOut),
                'payoutReversals' => Money::out($payoutBack), 'reserved' => Money::out($reservedStored), 'paid' => Money::out($paidStored), 'adjustments' => Money::out($manual),
            ],
        ];
    }
}
