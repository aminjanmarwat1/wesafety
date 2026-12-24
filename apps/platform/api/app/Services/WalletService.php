<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;
use App\Helpers\Str;
use App\Middleware\PermissionMiddleware;
use App\Models\ActivityLog;

/**
 * Wallets: one per affiliate, and the only code that changes a wallet balance.
 *
 *   commission pending   → wallet.pending_balance (a projection of the commissions table)
 *   commission available → commission_available credit      (exactly once per commission)
 *   refund / void        → commission_reversal debit        (only for what was credited)
 *   restored             → commission_reinstatement credit  (undoes an earlier reversal)
 *   Super Admin          → manual_adjustment credit/debit   (reason + notes, never past zero)
 *   PayoutService        → payout debit (available → reserved) when a payout is requested,
 *                          payout_reversal credit (reserved → available) when it's rejected,
 *                          cancelled or fails; payPayout() moves reserved → lifetime_paid when paid
 *
 * The ledger (wallet_transactions) is append-only (database triggers) and every row carries the
 * balances before and after it. syncCommission() makes a commission's ledger total match what
 * the commission is worth right now, so running it twice — or after any commission event —
 * posts nothing new; deterministic references (commission_available:{uuid}, …) are unique in the
 * database as a second guard, and the wallet row is locked FOR UPDATE while it posts.
 *
 * Negative balances: a reversal larger than the available balance (money already adjusted away
 * or, later, paid out) takes the available balance to zero and records the rest as amount_owed;
 * the next credits pay that back before anything becomes available again. Neither balance is
 * ever negative, and available − owed always equals the ledger's credits − debits. Reserved
 * payout money is untouched by commission reversals (a payout in flight isn't clawed back).
 *
 * Money: bcmath strings only (App\Helpers\Money); floats only when presenting.
 */
final class WalletService
{
    public const STATUSES = ['active', 'on_hold', 'closed'];
    public const STATUS_LABELS = ['active' => 'Active', 'on_hold' => 'On hold', 'closed' => 'Closed'];
    public const TYPES = ['commission_available', 'commission_reversal', 'commission_reinstatement', 'manual_adjustment', 'payout', 'payout_reversal'];
    public const TYPE_LABELS = [
        'commission_available' => 'Commission', 'commission_reversal' => 'Reversal', 'commission_reinstatement' => 'Reinstatement',
        'manual_adjustment' => 'Adjustment', 'payout' => 'Payout', 'payout_reversal' => 'Payout reversal',
    ];
    /** Why a Super Admin adjusts a balance — shown on the affiliate's statement (the notes are not). */
    public const ADJUSTMENT_REASONS = [
        'credit' => ['Missed commission', 'Goodwill credit', 'Promotional bonus', 'Correction of an earlier debit', 'Other'],
        'debit' => ['Duplicate credit', 'Chargeback recovery', 'Correction of an earlier credit', 'Policy violation', 'Other'],
    ];
    private const VOID_REASONS = [
        'refund' => 'refunded in full', 'order_cancelled' => 'order cancelled', 'referral' => 'referral rejected', 'manual' => 'reversed by TST',
    ];

    private const COLUMNS = "SELECT w.*, a.partner_code, a.status AS affiliate_status, u.full_name AS affiliate_name, u.email AS affiliate_email,
                   lt.id AS last_tx_id, lt.type AS last_tx_type, lt.direction AS last_tx_direction, lt.amount AS last_tx_amount,
                   lt.description AS last_tx_description, lt.created_at AS last_tx_at, sb.full_name AS status_changed_by_name
              FROM wallets w
              JOIN affiliates a ON a.id = w.affiliate_id
              JOIN users u ON u.id = a.user_id
              LEFT JOIN wallet_transactions lt ON lt.id = (SELECT MAX(t2.id) FROM wallet_transactions t2 WHERE t2.wallet_id = w.id)
              LEFT JOIN users sb ON sb.id = w.status_changed_by";

    private const TX_COLUMNS = 'SELECT t.*, a.partner_code, u.full_name AS affiliate_name, cu.full_name AS created_by_name, o.order_number
              FROM wallet_transactions t
              JOIN affiliates a ON a.id = t.affiliate_id
              JOIN users u ON u.id = a.user_id
              LEFT JOIN users cu ON cu.id = t.created_by
              LEFT JOIN commissions c ON c.id = t.commission_id
              LEFT JOIN orders o ON o.id = c.order_id';

    public static function number(int $id): string
    {
        return sprintf('WAL-%05d', $id);
    }

    public static function txNumber(int $id): string
    {
        return sprintf('WTX-%06d', $id);
    }

    /** WAL-00012 or a wallet uuid → wallets.id */
    public static function idFrom(string $public): ?int
    {
        $v = trim($public);
        if (preg_match('/^WAL-(\d{1,12})$/i', $v, $m)) {
            return (int) $m[1];
        }
        if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v)) {
            $id = DB::value('SELECT id FROM wallets WHERE uuid = ?', [strtolower($v)]);
            return $id ? (int) $id : null;
        }
        return null;
    }

    public static function currency(): string
    {
        return (string) Config::get('app.wallets.currency', 'PKR');
    }

    // ------------------------------------------------------------------ wallets

    /**
     * The affiliate's wallet, created (and logged) the first time it's needed. With $lock the row
     * is locked FOR UPDATE — callers that post to the ledger always lock.
     * @return array<string, mixed>
     */
    public static function getOrCreateAffiliateWallet(Request $request, int $affiliateId, bool $lock = false): array
    {
        $sql = 'SELECT * FROM wallets WHERE affiliate_id = ?' . ($lock ? ' FOR UPDATE' : '');
        if ($w = DB::first($sql, [$affiliateId])) {
            return $w;
        }
        return DB::transaction(function () use ($request, $affiliateId): array {
            // Locking the affiliate serialises wallet creation for it (the unique key is the backstop).
            $a = DB::first('SELECT a.id, a.user_id, a.partner_code, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ? FOR UPDATE', [$affiliateId]);
            if (!$a) {
                throw HttpException::notFound('Affiliate not found.');
            }
            if ($w = DB::first('SELECT * FROM wallets WHERE affiliate_id = ? FOR UPDATE', [$affiliateId])) {
                return $w;
            }
            // A wallet the user already had (created before wallets belonged to affiliates) is adopted, never
            // duplicated — but only an empty one: a sales agent's wallet with history stays theirs.
            $legacy = DB::first('SELECT * FROM wallets WHERE user_id = ? FOR UPDATE', [(int) $a['user_id']]);
            if ($legacy) {
                if (DB::value('SELECT 1 FROM wallet_transactions WHERE wallet_id = ? LIMIT 1', [(int) $legacy['id']])) {
                    throw HttpException::validation(['affiliate' => 'This user already has a sales agent wallet with transactions.'], 'This user already has a sales agent wallet.');
                }
                DB::query("UPDATE wallets SET affiliate_id = ?, owner_type = 'affiliate' WHERE id = ? AND affiliate_id IS NULL", [$affiliateId, (int) $legacy['id']]);
                return DB::first('SELECT * FROM wallets WHERE id = ? FOR UPDATE', [(int) $legacy['id']]);
            }
            $by = $request->userId() ?: null;
            DB::query("INSERT INTO wallets (uuid, user_id, affiliate_id, currency, status, created_by, updated_by) VALUES (?, ?, ?, ?, 'active', ?, ?)",
                [Str::uuid(), (int) $a['user_id'], $affiliateId, self::currency(), $by, $by]);
            $id = DB::lastId();
            // Opening a wallet is automatic, so the system is the actor.
            ActivityLog::insert(null, 'wallets.created', 'wallets', self::number($id) . " opened for {$a['full_name']} ({$a['partner_code']})", 'wallet', $id,
                ['affiliate' => AffiliateService::number($affiliateId), 'currency' => self::currency()], $request->ip(), $request->userAgent());
            // Commissions the affiliate already has (a wallet opened after the fact) are brought in now.
            foreach (DB::all("SELECT id FROM commissions WHERE affiliate_id = ? AND source_type = 'affiliate' ORDER BY id", [$affiliateId]) as $c) {
                self::syncCommission($request, (int) $c['id'], null, true);
            }
            $w = DB::first('SELECT * FROM wallets WHERE id = ? FOR UPDATE', [$id]);
            self::refreshPending($w);
            return $w;
        });
    }

    /**
     * A sales agent's wallet (owner_type sales_agent, no affiliate), created and logged the first
     * time it's needed — through the same ledger code as affiliate wallets. With $lock the row is
     * locked FOR UPDATE.
     * @return array<string, mixed>
     */
    public static function getOrCreateSalesWallet(Request $request, int $userId, bool $lock = false): array
    {
        $sql = "SELECT * FROM wallets WHERE user_id = ? AND owner_type = 'sales_agent'" . ($lock ? ' FOR UPDATE' : '');
        if ($w = DB::first($sql, [$userId])) {
            return $w;
        }
        return DB::transaction(function () use ($request, $userId): array {
            // Locking the user serialises wallet creation for them (the unique user key is the backstop).
            $u = DB::first("SELECT u.id, u.full_name, r.slug AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? FOR UPDATE", [$userId]);
            if (!$u || $u['role'] !== 'sales_agent') {
                throw HttpException::notFound('Sales agent not found.');
            }
            if ($w = DB::first('SELECT * FROM wallets WHERE user_id = ? FOR UPDATE', [$userId])) {
                if ($w['owner_type'] !== 'sales_agent') {
                    throw HttpException::validation(['wallet' => 'This user already has an affiliate wallet.'], 'This user already has an affiliate wallet.');
                }
                return $w;
            }
            $by = $request->userId() ?: null;
            DB::query("INSERT INTO wallets (uuid, user_id, owner_type, affiliate_id, currency, status, created_by, updated_by) VALUES (?, ?, 'sales_agent', NULL, ?, 'active', ?, ?)",
                [Str::uuid(), $userId, self::currency(), $by, $by]);
            $id = DB::lastId();
            ActivityLog::insert(null, 'wallets.created', 'wallets', self::number($id) . " opened for sales agent {$u['full_name']}", 'wallet', $id,
                ['owner' => 'sales_agent', 'currency' => self::currency()], $request->ip(), $request->userAgent());
            foreach (DB::all("SELECT id FROM commissions WHERE beneficiary_user_id = ? AND source_type = 'sales_agent' ORDER BY id", [$userId]) as $c) {
                self::syncCommission($request, (int) $c['id'], null, true);
            }
            $w = DB::first('SELECT * FROM wallets WHERE id = ? FOR UPDATE', [$id]);
            self::refreshPending($w);
            return $w;
        });
    }

    /**
     * Every affiliate gets a wallet and every affiliate commission is brought in line with the
     * ledger (backfill / repair after a migration; idempotent).
     * @return array{created: int, transactions: int}
     */
    public static function syncAll(Request $request): array
    {
        $wallets = (int) DB::value('SELECT COUNT(*) FROM wallets');
        $txs = (int) DB::value('SELECT COUNT(*) FROM wallet_transactions');
        foreach (DB::all('SELECT a.id FROM affiliates a LEFT JOIN wallets w ON w.affiliate_id = a.id WHERE w.id IS NULL ORDER BY a.id') as $a) {
            DB::transaction(fn () => self::getOrCreateAffiliateWallet($request, (int) $a['id']));
        }
        foreach (DB::all("SELECT id FROM commissions WHERE source_type = 'affiliate' AND affiliate_id IS NOT NULL ORDER BY id") as $c) {
            self::syncCommission($request, (int) $c['id'], null, true);
        }
        // Sales commissions (their agent's wallet is opened by the first one).
        foreach (DB::all("SELECT id FROM commissions WHERE source_type = 'sales_agent' ORDER BY id") as $c) {
            self::syncCommission($request, (int) $c['id'], null, true);
        }
        foreach (DB::all('SELECT id FROM wallets') as $row) {
            DB::transaction(function () use ($row): void {
                $w = DB::first('SELECT * FROM wallets WHERE id = ? FOR UPDATE', [(int) $row['id']]);
                self::refreshPending($w);
            });
        }
        return ['created' => (int) DB::value('SELECT COUNT(*) FROM wallets') - $wallets, 'transactions' => (int) DB::value('SELECT COUNT(*) FROM wallet_transactions') - $txs];
    }

    // ------------------------------------------------------------------ commission → wallet

    /**
     * Brings one commission's wallet entries in line with what it's worth now: available (or paid)
     * commissions are worth amount − reversed, everything else nothing. Called by CommissionService
     * after every change, inside the same database transaction. $adjustmentId is the refund
     * adjustment the change created, so the debit is booked against it.
     */
    public static function syncCommission(Request $request, int $commissionId, ?int $adjustmentId = null, bool $system = false): void
    {
        DB::transaction(function () use ($request, $commissionId, $adjustmentId, $system): void {
            $c = DB::first(
                "SELECT c.id, c.uuid, c.source_type, c.beneficiary_user_id, c.affiliate_id, c.status, c.void_source, c.amount, c.reversed_amount, c.currency,
                        o.order_number, co.title AS course_title
                   FROM commissions c JOIN orders o ON o.id = c.order_id LEFT JOIN courses co ON co.id = c.course_id
                  WHERE c.id = ?",
                [$commissionId],
            );
            if (!$c || ($c['source_type'] === 'affiliate' && $c['affiliate_id'] === null)) {
                return;
            }
            // Affiliate commissions go to the affiliate's wallet, sales commissions to the agent's.
            $w = $c['source_type'] === 'sales_agent'
                ? self::getOrCreateSalesWallet($request, (int) $c['beneficiary_user_id'], true)
                : self::getOrCreateAffiliateWallet($request, (int) $c['affiliate_id'], true);
            $actor = $system ? null : ($request->userId() ?: null);
            $desired = in_array($c['status'], ['available', 'paid'], true)
                ? Money::max('0.00', Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount']))) : '0.00';
            if ($c['currency'] !== $w['currency']) {
                if (Money::isPositive($desired)) {
                    ActivityLog::insert($actor, 'wallets.currency_mismatch', 'wallets',
                        CommissionService::number($commissionId) . " is in {$c['currency']} but " . self::number((int) $w['id']) . " is in {$w['currency']} — not credited",
                        'wallet', (int) $w['id'], ['commission' => CommissionService::number($commissionId)], $request->ip(), $request->userAgent());
                }
                self::refreshPending($w);
                return;
            }
            $l = DB::first(
                "SELECT COALESCE(SUM(CASE WHEN type = 'commission_available' THEN amount END), 0) AS credited,
                        COALESCE(SUM(CASE WHEN type = 'commission_reversal' THEN amount END), 0) AS reversed,
                        COALESCE(SUM(CASE WHEN type = 'commission_reinstatement' THEN amount END), 0) AS reinstated,
                        COALESCE(SUM(type = 'commission_available'), 0) AS n_credit, COALESCE(SUM(type = 'commission_reversal'), 0) AS n_reversal,
                        COALESCE(SUM(type = 'commission_reinstatement'), 0) AS n_reinstatement
                   FROM wallet_transactions WHERE commission_id = ?",
                [$commissionId],
            );
            $credited = Money::of($l['credited']);
            $netReversed = Money::sub(Money::of($l['reversed']), Money::of($l['reinstated']));
            $net = Money::sub($credited, $netReversed);
            $cmp = Money::cmp($desired, $net);
            if ($cmp > 0) {
                $gap = Money::sub($desired, $net);
                // Money that was reversed comes back as a reinstatement; anything beyond is new earnings.
                $back = Money::min($gap, $netReversed);
                if (Money::isPositive($back)) {
                    self::post($request, $w, [
                        'type' => 'commission_reinstatement', 'direction' => 'credit', 'amount' => $back, 'commission_id' => $commissionId,
                        'reference' => "commission_reinstatement:{$c['uuid']}:" . ((int) $l['n_reinstatement'] + 1),
                        'description' => 'Commission ' . CommissionService::number($commissionId) . ' reinstated — ' . self::where($c),
                    ], $actor);
                }
                $new = Money::sub($gap, $back);
                if (Money::isPositive($new)) {
                    self::creditCommission($request, $w, $c, $new, (int) $l['n_credit'], $actor);
                }
            } elseif ($cmp < 0) {
                self::reverseCommission($request, $w, $c, Money::sub($net, $desired), $adjustmentId, (int) $l['n_reversal'], $actor);
            }
            self::refreshPending($w);
        });
    }

    /** The commission became available: one credit, keyed by the commission's uuid. */
    private static function creditCommission(Request $request, array &$w, array $c, string $amount, int $previousCredits, ?int $actor): void
    {
        $id = (int) $c['id'];
        self::post($request, $w, [
            'type' => 'commission_available', 'direction' => 'credit', 'amount' => $amount, 'commission_id' => $id,
            'reference' => 'commission_available:' . $c['uuid'] . ($previousCredits > 0 ? ':' . ($previousCredits + 1) : ''),
            'description' => 'Commission ' . CommissionService::number($id) . ($previousCredits > 0 ? ' increased — ' : ' available — ') . self::where($c),
        ], $actor);
    }

    /**
     * Takes back what was credited for a commission: first against the refund adjustment that
     * caused it (keyed by that adjustment), then any remainder (cancellation, referral rejection,
     * staff reversal) keyed by the commission and a sequence number.
     */
    private static function reverseCommission(Request $request, array &$w, array $c, string $amount, ?int $adjustmentId, int $previousReversals, ?int $actor): void
    {
        $id = (int) $c['id'];
        $com = CommissionService::number($id);
        $live = in_array($c['status'], ['available', 'paid'], true);
        if ($adjustmentId !== null) {
            $adj = DB::first('SELECT j.id, j.amount FROM commission_adjustments j LEFT JOIN wallet_transactions t ON t.commission_adjustment_id = j.id
                               WHERE j.id = ? AND j.commission_id = ? AND t.id IS NULL', [$adjustmentId, $id]);
            if ($adj) {
                $part = Money::min($amount, Money::of($adj['amount']));
                self::post($request, $w, [
                    'type' => 'commission_reversal', 'direction' => 'debit', 'amount' => $part, 'commission_id' => $id, 'commission_adjustment_id' => (int) $adj['id'],
                    'reference' => "commission_reversal:{$c['uuid']}:adjustment:{$adj['id']}",
                    'description' => "Commission {$com} " . ($live ? 'reduced — partial refund on ' : 'reversed — refund on ') . $c['order_number'],
                ], $actor);
                $amount = Money::sub($amount, $part);
                $previousReversals++;
            }
        }
        if (Money::isPositive($amount)) {
            $why = $live ? 'adjusted' : (self::VOID_REASONS[$c['void_source'] ?? ''] ?? 'reversed');
            self::post($request, $w, [
                'type' => 'commission_reversal', 'direction' => 'debit', 'amount' => $amount, 'commission_id' => $id,
                'reference' => "commission_reversal:{$c['uuid']}:" . ($previousReversals + 1),
                'description' => "Commission {$com} reversed — {$c['order_number']} {$why}",
            ], $actor);
        }
    }

    private static function where(array $c): string
    {
        return trim(($c['course_title'] ? "{$c['course_title']} · " : '') . $c['order_number']);
    }

    /**
     * Which commissions belong to a wallet: an affiliate's affiliate commissions, or a sales
     * agent's sales commissions. @return array{0: string, 1: int}
     */
    public static function commissionScope(array $w): array
    {
        return ($w['owner_type'] ?? 'affiliate') === 'sales_agent'
            ? ["beneficiary_user_id = ? AND source_type = 'sales_agent'", (int) $w['user_id']]
            : ["affiliate_id = ? AND source_type = 'affiliate'", (int) $w['affiliate_id']];
    }

    /** pending_balance = the owner's commissions still in their validation period. */
    private static function refreshPending(array &$w): void
    {
        [$scope, $owner] = self::commissionScope($w);
        $p = Money::of(DB::value(
            "SELECT COALESCE(SUM(amount - reversed_amount), 0) FROM commissions WHERE {$scope} AND status = 'pending' AND currency = ?",
            [$owner, $w['currency']],
        ));
        if (Money::cmp($p, Money::of($w['pending_balance'])) !== 0) {
            DB::query('UPDATE wallets SET pending_balance = ? WHERE id = ?', [$p, (int) $w['id']]);
            $w['pending_balance'] = $p;
        }
    }

    /**
     * Appends one ledger row and moves the wallet with it. $w is the wallet row, locked FOR UPDATE
     * by the caller, and is updated in place. Returns the transaction id, or null when the
     * reference was already posted (the same event seen again).
     * @param array<string, mixed> $tx type, direction, amount, reference, description [, commission_id, commission_adjustment_id, reason, notes]
     */
    private static function post(Request $request, array &$w, array $tx, ?int $actor): ?int
    {
        $amount = Money::of($tx['amount']);
        if (!Money::isPositive($amount) || DB::value('SELECT 1 FROM wallet_transactions WHERE reference = ?', [$tx['reference']])) {
            return null;
        }
        $available = Money::of($w['available_balance']);
        $owed = Money::of($w['amount_owed']);
        $reserved = Money::of($w['reserved_balance'] ?? '0');
        // A payout reservation moves available money into reserved_balance (never past zero); its
        // reversal moves it back. lifetime_paid only changes when the payout is paid (payPayout).
        if ($tx['type'] === 'payout') {
            if (Money::cmp($amount, $available) > 0) {
                throw new \RuntimeException('A payout can\'t reserve more than the available balance.');
            }
            $reserved = Money::add($reserved, $amount);
        } elseif ($tx['type'] === 'payout_reversal') {
            if (Money::cmp($amount, $reserved) > 0) {
                throw new \RuntimeException('A payout reversal can\'t release more than is reserved.');
            }
            $reserved = Money::sub($reserved, $amount);
        }
        $recovered = $shortfall = '0.00';
        if ($tx['direction'] === 'credit') {
            $recovered = Money::min($amount, $owed);
            $owedAfter = Money::sub($owed, $recovered);
            $availableAfter = Money::add($available, Money::sub($amount, $recovered));
        } else {
            $taken = Money::min($amount, $available);
            $availableAfter = Money::sub($available, $taken);
            $shortfall = Money::sub($amount, $taken);
            $owedAfter = Money::add($owed, $shortfall);
        }
        $earned = Money::of($w['lifetime_earned']);
        $reversed = Money::of($w['lifetime_reversed']);
        $paid = Money::of($w['lifetime_paid']);
        match ($tx['type']) {
            'commission_available' => $earned = Money::add($earned, $amount),
            'commission_reversal' => $reversed = Money::add($reversed, $amount),
            'commission_reinstatement' => $reversed = Money::sub($reversed, $amount),
            default => null,
        };
        $description = (string) $tx['description'];
        if (Money::isPositive($recovered)) {
            $description .= ' · ' . self::pkr($recovered) . ' recovered against the amount owed';
        }
        if (Money::isPositive($shortfall)) {
            $description .= ' · ' . self::pkr($shortfall) . ' more than the available balance — owed, recovered from future credits';
        }
        $now = DB::now();
        $wid = (int) $w['id'];
        try {
            DB::query(
                "INSERT INTO wallet_transactions (uuid, wallet_id, owner_type, affiliate_id, type, direction, amount, currency, balance_before, balance_after, owed_before, owed_after,
                        commission_id, commission_adjustment_id, payout_id, reference, description, reason, notes, status, created_at, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)",
                [Str::uuid(), $wid, $w['owner_type'] ?? 'affiliate', $w['affiliate_id'] === null ? null : (int) $w['affiliate_id'], $tx['type'], $tx['direction'], $amount, $w['currency'], $available, $availableAfter, $owed, $owedAfter,
                    $tx['commission_id'] ?? null, $tx['commission_adjustment_id'] ?? null, $tx['payout_id'] ?? null, $tx['reference'], mb_substr($description, 0, 255),
                    $tx['reason'] ?? null, $tx['notes'] ?? null, $now, $actor],
            );
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000' && (str_contains($e->getMessage(), 'uq_wallet_transactions_reference') || str_contains($e->getMessage(), 'uq_wallet_transactions_adjustment'))) {
                return null; // posted by a concurrent request — the ledger already has it
            }
            throw $e;
        }
        $txId = DB::lastId();
        DB::query(
            'UPDATE wallets SET available_balance = ?, amount_owed = ?, reserved_balance = ?, lifetime_earned = ?, lifetime_reversed = ?, lifetime_paid = ?, last_transaction_at = ?, updated_by = ? WHERE id = ?',
            [$availableAfter, $owedAfter, $reserved, $earned, $reversed, $paid, $now, $actor, $wid],
        );
        $w = array_merge($w, ['available_balance' => $availableAfter, 'amount_owed' => $owedAfter, 'reserved_balance' => $reserved, 'lifetime_earned' => $earned,
            'lifetime_reversed' => $reversed, 'lifetime_paid' => $paid, 'last_transaction_at' => $now]);

        $action = match ($tx['type']) {
            'commission_available' => 'wallets.credited', 'commission_reinstatement' => 'wallets.reinstated',
            'commission_reversal' => 'wallets.reversed', 'manual_adjustment' => 'wallets.adjusted',
            'payout' => 'wallets.payout_reserved', 'payout_reversal' => 'wallets.payout_released', default => 'wallets.posted',
        };
        $meta = array_filter([
            'transaction' => self::txNumber($txId), 'type' => $tx['type'], 'direction' => $tx['direction'], 'amount' => $amount,
            'availableAfter' => $availableAfter, 'owedAfter' => $owedAfter,
            'commission' => isset($tx['commission_id']) ? CommissionService::number((int) $tx['commission_id']) : null,
            'payout' => isset($tx['payout_id']) ? PayoutService::number((int) $tx['payout_id']) : null,
            'reservedAfter' => isset($tx['payout_id']) ? $reserved : null,
            'reason' => $tx['reason'] ?? null,
        ], static fn ($v) => $v !== null);
        ActivityLog::insert($actor, $action, 'wallets',
            self::number($wid) . ' ' . ($tx['direction'] === 'credit' ? 'credited ' : 'debited ') . self::pkr($amount) . ' — ' . mb_substr($description, 0, 400),
            'wallet', $wid, $meta, $request->ip(), $request->userAgent());
        if (Money::isPositive($shortfall)) {
            ActivityLog::insert($actor, 'wallets.shortfall', 'wallets',
                self::number($wid) . ': a ' . self::pkr($amount) . ' reversal exceeded the available balance by ' . self::pkr($shortfall) . ' — recorded as owed (now ' . self::pkr($owedAfter) . ')',
                'wallet', $wid, ['transaction' => self::txNumber($txId), 'shortfall' => $shortfall, 'owedAfter' => $owedAfter], $request->ip(), $request->userAgent());
        }
        return $txId;
    }

    private static function pkr(string $amount): string
    {
        return 'PKR ' . number_format((float) $amount, 2);
    }

    // ------------------------------------------------------------------ payouts (called by PayoutService only)
    // $w must be the wallet row locked FOR UPDATE inside the caller's transaction.

    /** available → reserved: a `payout` debit keyed payout:{uuid}:reserve. Returns the ledger row id. */
    public static function reservePayout(Request $request, array &$w, int $payoutId, string $payoutUuid, string $amount, string $description, ?int $actor): int
    {
        $id = self::post($request, $w, [
            'type' => 'payout', 'direction' => 'debit', 'amount' => $amount, 'payout_id' => $payoutId,
            'reference' => "payout:{$payoutUuid}:reserve", 'description' => $description,
        ], $actor);
        if ($id === null) {
            throw new \RuntimeException('This payout has already been reserved.');
        }
        return $id;
    }

    /** reserved → available: a `payout_reversal` credit keyed payout:{uuid}:reversal (rejected / cancelled / failed). */
    public static function releasePayout(Request $request, array &$w, int $payoutId, string $payoutUuid, string $amount, string $description, ?int $actor): int
    {
        $id = self::post($request, $w, [
            'type' => 'payout_reversal', 'direction' => 'credit', 'amount' => $amount, 'payout_id' => $payoutId,
            'reference' => "payout:{$payoutUuid}:reversal", 'description' => $description,
        ], $actor);
        if ($id === null) {
            throw new \RuntimeException('This payout has already been released.');
        }
        return $id;
    }

    /**
     * reserved → lifetime_paid when a payout is paid. The money already left the available balance
     * (and the wallet ledger) when it was reserved, so no new ledger row: the payout ledger
     * (payout_transactions, type paid) records it.
     */
    public static function payPayout(array &$w, string $amount, ?int $actor): void
    {
        $reserved = Money::of($w['reserved_balance']);
        if (Money::cmp($amount, $reserved) > 0) {
            throw new \RuntimeException('A payout can\'t pay out more than is reserved.');
        }
        $reserved = Money::sub($reserved, $amount);
        $paid = Money::add(Money::of($w['lifetime_paid']), $amount);
        DB::query('UPDATE wallets SET reserved_balance = ?, lifetime_paid = ?, updated_by = ? WHERE id = ?', [$reserved, $paid, $actor, (int) $w['id']]);
        $w['reserved_balance'] = $reserved;
        $w['lifetime_paid'] = $paid;
    }

    // ------------------------------------------------------------------ staff actions

    /**
     * POST /api/wallets/{id}/adjustments {direction, amount, reason, notes, idempotencyKey?}
     * Super Admin correction. The backend computes the balances; a debit can't exceed the
     * available balance, and a repeated idempotency key returns the original transaction.
     */
    public static function applyAdjustment(Request $request, string $public): array
    {
        $direction = $request->str('direction');
        $reason = $request->str('reason');
        $notes = $request->str('notes');
        $key = strtolower($request->str('idempotencyKey'));
        $raw = $request->input('amount');
        // Phase 1.1: a non-scalar amount (array/object) becomes '' and fails validation (422), not a 500.
        $raw = is_int($raw) ? (string) $raw : (is_float($raw) ? rtrim(rtrim(number_format($raw, 2, '.', ''), '0'), '.') : (is_scalar($raw) ? trim((string) $raw) : ''));
        $raw = str_replace(',', '', $raw);
        $max = Money::of((string) Config::get('app.wallets.adjustment_max', '1000000'));
        $errors = [];
        if (!in_array($direction, ['credit', 'debit'], true)) {
            $errors['direction'] = 'Choose credit or debit.';
        }
        $amount = '0.00';
        if (!preg_match('/^\d{1,10}(\.\d{1,2})?$/', $raw)) {
            $errors['amount'] = 'Enter an amount in PKR (up to 2 decimal places).';
        } elseif (!Money::isPositive($amount = Money::of($raw))) {
            $errors['amount'] = 'The amount must be more than zero.';
        } elseif (Money::cmp($amount, $max) > 0) {
            $errors['amount'] = 'A single adjustment can\'t be more than ' . self::pkr($max) . '.';
        }
        if (!isset($errors['direction']) && !in_array($reason, self::ADJUSTMENT_REASONS[$direction], true)) {
            $errors['reason'] = 'Choose a reason.';
        }
        if (mb_strlen($notes) < 5 || mb_strlen($notes) > 500) {
            $errors['notes'] = mb_strlen($notes) > 500 ? 'Keep the notes under 500 characters.' : 'Explain the adjustment in a few words (at least 5 characters).';
        }
        if ($key !== '' && !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $key)) {
            $errors['idempotencyKey'] = 'Invalid request key.';
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $wid = self::idFrom($public) ?? 0;
        $result = DB::transaction(function () use ($request, $wid, $direction, $amount, $reason, $notes, $key): array {
            $w = DB::first('SELECT * FROM wallets WHERE id = ? AND affiliate_id IS NOT NULL FOR UPDATE', [$wid]);
            if (!$w) {
                throw HttpException::notFound('Wallet not found.');
            }
            if ($w['status'] === 'closed') {
                throw HttpException::validation(['status' => 'This wallet is closed.'], 'This wallet is closed.');
            }
            $reference = "manual_adjustment:{$w['uuid']}:" . ($key !== '' ? $key : Str::uuid());
            if ($existing = DB::value('SELECT id FROM wallet_transactions WHERE reference = ?', [$reference])) {
                return ['id' => (int) $existing, 'duplicate' => true];
            }
            if ($direction === 'debit' && Money::cmp($amount, Money::of($w['available_balance'])) > 0) {
                $msg = 'A debit can\'t be more than the available balance (' . self::pkr(Money::of($w['available_balance'])) . ').';
                throw HttpException::validation(['amount' => $msg], $msg);
            }
            $id = self::post($request, $w, [
                'type' => 'manual_adjustment', 'direction' => $direction, 'amount' => $amount, 'reference' => $reference,
                'description' => 'Manual adjustment — ' . $reason, 'reason' => $reason, 'notes' => $notes,
            ], $request->userId() ?: null);
            return ['id' => (int) $id, 'duplicate' => false];
        });
        $tx = DB::first(self::TX_COLUMNS . ' WHERE t.id = ?', [$result['id']]);
        return [
            'transaction' => self::presentTx($tx, false),
            'wallet' => self::present(DB::first(self::COLUMNS . ' WHERE w.id = ?', [(int) $tx['wallet_id']])),
            'duplicate' => $result['duplicate'],
        ];
    }

    /** POST /api/wallets/{id}/status {status: on_hold|active, reason} — a hold blocks future payouts, not credits. */
    public static function setStatus(Request $request, string $public): array
    {
        $to = $request->str('status');
        $reason = $request->str('reason');
        if (!in_array($to, ['active', 'on_hold'], true)) {
            throw HttpException::validation(['status' => 'Choose on hold or active.']);
        }
        if (($to === 'on_hold' && $reason === '') || mb_strlen($reason) > 255) {
            throw HttpException::validation(['reason' => $reason === '' ? 'Give a reason for the hold.' : 'Keep the reason under 255 characters.']);
        }
        $wid = self::idFrom($public) ?? 0;
        DB::transaction(function () use ($request, $wid, $to, $reason): void {
            $w = DB::first('SELECT w.*, u.full_name AS affiliate_name FROM wallets w JOIN affiliates a ON a.id = w.affiliate_id JOIN users u ON u.id = a.user_id WHERE w.id = ?', [$wid]);
            $w = $w ? DB::first('SELECT * FROM wallets WHERE id = ? FOR UPDATE', [$wid]) + ['affiliate_name' => $w['affiliate_name']] : null;
            if (!$w) {
                throw HttpException::notFound('Wallet not found.');
            }
            if ($w['status'] === 'closed') {
                throw HttpException::validation(['status' => 'This wallet is closed.'], 'This wallet is closed.');
            }
            if ($w['status'] === $to) {
                $msg = $to === 'on_hold' ? 'This wallet is already on hold.' : 'This wallet is already active.';
                throw HttpException::validation(['status' => $msg], $msg);
            }
            $by = $request->userId() ?: null;
            DB::query('UPDATE wallets SET status = ?, status_reason = ?, status_changed_at = ?, status_changed_by = ?, updated_by = ? WHERE id = ?',
                [$to, $reason !== '' ? $reason : null, DB::now(), $by, $by, $wid]);
            ActivityLogger::log($request, 'wallets.status_changed',
                self::number($wid) . " ({$w['affiliate_name']}) " . ($to === 'on_hold' ? 'put on hold' : 'released from hold') . ($reason !== '' ? " — {$reason}" : ''),
                $wid, ['from' => $w['status'], 'to' => $to, 'reason' => $reason ?: null], null, 'wallet');
        });
        return self::show($request, self::number($wid));
    }

    // ------------------------------------------------------------------ queries (staff)

    /** GET /api/wallets — affiliate wallets with filters, sorting and totals. */
    public static function list(Request $request): array
    {
        CommissionService::releaseDue($request);
        $where = ['w.affiliate_id IS NOT NULL'];
        $params = [];
        if (($q = trim((string) $request->query('search', ''))) !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['u.full_name LIKE ?', 'u.email LIKE ?', 'a.partner_code LIKE ?'];
            array_push($params, $like, $like, $like);
            if (($id = self::idFrom($q)) !== null) {
                $parts[] = 'w.id = ?';
                $params[] = $id;
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        if (($aff = trim((string) $request->query('affiliate', ''))) !== '') {
            $where[] = 'w.affiliate_id = ?';
            $params[] = AffiliateService::idFromPublic($aff) ?? 0;
        }
        if (in_array($status = (string) $request->query('status', ''), self::STATUSES, true)) {
            $where[] = 'w.status = ?';
            $params[] = $status;
        }
        if (preg_match('/^[A-Za-z]{3}$/', $cur = (string) $request->query('currency', ''))) {
            $where[] = 'w.currency = ?';
            $params[] = strtoupper($cur);
        }
        $balance = match ((string) $request->query('balance', '')) {
            'high' => 'w.available_balance >= 100000',
            'medium' => 'w.available_balance >= 25000 AND w.available_balance < 100000',
            'low' => 'w.available_balance > 0 AND w.available_balance < 25000',
            'zero' => 'w.available_balance = 0',
            'pending' => 'w.pending_balance > 0',
            'owed' => 'w.amount_owed > 0',
            default => null,
        };
        if ($balance) {
            $where[] = $balance;
        }
        $day = '/^\d{4}-\d{2}-\d{2}$/';
        if (preg_match($day, $from = (string) $request->query('date_from', ''))) {
            $where[] = 'w.last_transaction_at >= ?';
            $params[] = Dates::dayBoundUtc($from);
        }
        if (preg_match($day, $to = (string) $request->query('date_to', ''))) {
            $where[] = 'w.last_transaction_at <= ?';
            $params[] = Dates::dayBoundUtc($to, true);
        }
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $sort = match ((string) $request->query('sort', 'available')) {
            'pending' => "w.pending_balance {$dir}",
            'earned' => "w.lifetime_earned {$dir}",
            'reversed' => "w.lifetime_reversed {$dir}",
            'owed' => "w.amount_owed {$dir}",
            'last' => "w.last_transaction_at IS NULL, w.last_transaction_at {$dir}",
            'updated' => "w.updated_at {$dir}",
            'name' => "u.full_name {$dir}",
            default => "w.available_balance {$dir}",
        };
        $page = max(1, (int) ($request->query('page') ?? 1));
        $per = min(100, max(1, (int) ($request->query('per_page') ?? 10)));
        $sqlWhere = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM wallets w JOIN affiliates a ON a.id = w.affiliate_id JOIN users u ON u.id = a.user_id WHERE {$sqlWhere}", $params);
        $rows = DB::all(self::COLUMNS . " WHERE {$sqlWhere} ORDER BY {$sort}, u.full_name ASC, w.id ASC LIMIT {$per} OFFSET " . (($page - 1) * $per), $params);
        $canAdjust = PermissionMiddleware::allows($request, 'wallets.adjust');
        return [
            'items' => array_map(static fn ($w) => self::present($w), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'totals' => self::totals(),
            'can' => ['adjust' => $canAdjust, 'manage' => PermissionMiddleware::allows($request, 'wallets.edit')],
            'adjustment' => $canAdjust ? ['reasons' => self::ADJUSTMENT_REASONS, 'max' => Money::out((string) Config::get('app.wallets.adjustment_max', '1000000'))] : null,
        ];
    }

    /** Money across all affiliate wallets. */
    public static function totals(): array
    {
        $r = DB::first(
            "SELECT COUNT(*) AS n, COALESCE(SUM(status = 'active'), 0) AS active, COALESCE(SUM(status = 'on_hold'), 0) AS on_hold, COALESCE(SUM(status = 'closed'), 0) AS closed,
                    COALESCE(SUM(available_balance), 0) AS available, COALESCE(SUM(pending_balance), 0) AS pending, COALESCE(SUM(amount_owed), 0) AS owed,
                    COALESCE(SUM(reserved_balance), 0) AS reserved,
                    COALESCE(SUM(lifetime_earned), 0) AS earned, COALESCE(SUM(lifetime_reversed), 0) AS reversed, COALESCE(SUM(lifetime_paid), 0) AS paid,
                    COALESCE(SUM(available_balance > 0), 0) AS with_available, COALESCE(SUM(pending_balance > 0), 0) AS with_pending, COALESCE(SUM(amount_owed > 0), 0) AS with_owed
               FROM wallets WHERE affiliate_id IS NOT NULL",
        ) ?? [];
        return [
            'wallets' => (int) $r['n'], 'active' => (int) $r['active'], 'onHold' => (int) $r['on_hold'], 'closed' => (int) $r['closed'],
            'available' => Money::out($r['available']), 'pending' => Money::out($r['pending']), 'owed' => Money::out($r['owed']),
            'reserved' => Money::out($r['reserved']),
            'earned' => Money::out($r['earned']), 'reversed' => Money::out($r['reversed']), 'paid' => Money::out($r['paid']),
            'withAvailable' => (int) $r['with_available'], 'withPending' => (int) $r['with_pending'], 'withOwed' => (int) $r['with_owed'],
            'currency' => self::currency(),
        ];
    }

    /** GET /api/wallets/stats — totals, 12-month cash flow, largest balances, latest ledger rows. */
    public static function stats(Request $request): array
    {
        CommissionService::releaseDue($request);
        $offset = Dates::offsetSeconds();
        $first = Dates::monthStart(Dates::today(), -11);
        $byMonth = [];
        foreach (DB::all(
            "SELECT DATE_FORMAT(created_at + INTERVAL {$offset} SECOND, '%Y-%m') AS m,
                    COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount END), 0) AS credits, COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount END), 0) AS debits
               FROM wallet_transactions WHERE owner_type = 'affiliate' AND created_at >= ? GROUP BY m",
            [Dates::dayBoundUtc($first)],
        ) as $r) {
            $byMonth[$r['m']] = $r;
        }
        $cashflow = [];
        for ($i = 11; $i >= 0; $i--) {
            $start = Dates::monthStart(Dates::today(), -$i);
            $m = substr($start, 0, 7);
            $cashflow[] = ['month' => $m, 'label' => gmdate('M y', strtotime($start)),
                'credits' => Money::out($byMonth[$m]['credits'] ?? 0), 'debits' => Money::out($byMonth[$m]['debits'] ?? 0)];
        }
        $ledger = DB::first(
            "SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount END), 0) AS credits,
                    COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount END), 0) AS debits, COALESCE(SUM(type = 'manual_adjustment'), 0) AS adjustments
               FROM wallet_transactions WHERE owner_type = 'affiliate'",
        ) ?? [];
        return [
            'totals' => self::totals(),
            'cashflow' => $cashflow,
            'ledger' => ['transactions' => (int) $ledger['n'], 'credits' => Money::out($ledger['credits']), 'debits' => Money::out($ledger['debits']), 'adjustments' => (int) $ledger['adjustments']],
            'topBalances' => array_map(static fn ($w) => self::present($w),
                DB::all(self::COLUMNS . ' WHERE w.affiliate_id IS NOT NULL AND (w.available_balance > 0 OR w.pending_balance > 0) ORDER BY w.available_balance + w.pending_balance DESC, w.id LIMIT 5')),
            'recent' => array_map(static fn ($t) => self::presentTx($t, false), DB::all(self::TX_COLUMNS . ' ORDER BY t.id DESC LIMIT 8')),
        ];
    }

    /** GET /api/wallets/{id} (staff) or the signed-in affiliate's own wallet ($own). */
    public static function show(Request $request, string $public, ?array $own = null): array
    {
        CommissionService::releaseDue($request);
        $id = self::idFrom($public);
        $w = $id ? DB::first(self::COLUMNS . ' WHERE w.id = ? AND w.affiliate_id IS NOT NULL', [$id]) : null;
        // Another affiliate's wallet is reported exactly like a missing one.
        if (!$w || ($own !== null && (int) $w['affiliate_id'] !== (int) $own['id'])) {
            throw HttpException::notFound('Wallet not found.');
        }
        return self::detail($request, $w, $own !== null);
    }

    /** @param array<string, mixed> $w wallet row from COLUMNS */
    private static function detail(Request $request, array $w, bool $forAffiliate): array
    {
        $wid = (int) $w['id'];
        $counts = array_fill_keys(self::TYPES, 0);
        foreach (DB::all('SELECT type, COUNT(*) AS n FROM wallet_transactions WHERE wallet_id = ? GROUP BY type', [$wid]) as $r) {
            $counts[$r['type']] = (int) $r['n'];
        }
        $ledger = DB::first("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount END), 0) AS credits,
                                    COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount END), 0) AS debits FROM wallet_transactions WHERE wallet_id = ?", [$wid]) ?? [];
        $pending = DB::all(
            "SELECT c.id, c.amount, c.reversed_amount, c.validation_ends_at, c.earned_at, o.order_number, co.title AS course_title
               FROM commissions c JOIN orders o ON o.id = c.order_id LEFT JOIN courses co ON co.id = c.course_id
              WHERE c.affiliate_id = ? AND c.source_type = 'affiliate' AND c.status = 'pending' ORDER BY c.validation_ends_at, c.id LIMIT 50",
            [(int) $w['affiliate_id']],
        );
        $out = [
            'wallet' => self::present($w, $forAffiliate),
            'counts' => $counts + ['all' => array_sum($counts)],
            'ledger' => ['transactions' => (int) $ledger['n'], 'credits' => Money::out($ledger['credits']), 'debits' => Money::out($ledger['debits'])],
            'pendingItems' => array_map(static fn ($c) => [
                'commission' => CommissionService::number((int) $c['id']),
                'order' => $c['order_number'],
                'course' => $c['course_title'],
                'amount' => Money::out(Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount']))),
                'earnedAt' => AuthService::iso($c['earned_at']),
                'releasesAt' => AuthService::iso($c['validation_ends_at']),
            ], $pending),
            'series' => $forAffiliate ? self::series($w, 'day') : self::series($w, 'month'),
            'validationDays' => CommissionService::validationDays(),
        ];
        if (!$forAffiliate) {
            $canAdjust = PermissionMiddleware::allows($request, 'wallets.adjust');
            $out += [
                'can' => [
                    'adjust' => $canAdjust && $w['status'] !== 'closed',
                    'manage' => PermissionMiddleware::allows($request, 'wallets.edit') && $w['status'] !== 'closed',
                ],
                'adjustment' => $canAdjust ? ['reasons' => self::ADJUSTMENT_REASONS, 'max' => Money::out((string) Config::get('app.wallets.adjustment_max', '1000000'))] : null,
                'reconciliation' => WalletReconciliationService::checkWallet($wid),
            ];
        }
        return $out;
    }

    /**
     * Available balance and pending commissions at the end of each day (last 90 days) or month
     * (last 12), rebuilt from the ledger and the commissions' dates.
     * @return list<array{label: string, balance: float, pending: float}>
     */
    private static function series(array $w, string $unit): array
    {
        $txs = DB::all('SELECT created_at, balance_after FROM wallet_transactions WHERE wallet_id = ? ORDER BY id', [(int) $w['id']]);
        $coms = DB::all(
            "SELECT amount, reversed_amount, earned_at, available_at, cancelled_at, reversed_at, status FROM commissions
              WHERE affiliate_id = ? AND source_type = 'affiliate' AND currency = ?",
            [(int) $w['affiliate_id'], $w['currency']],
        );
        $today = Dates::today();
        $points = [];
        if ($unit === 'day') {
            for ($i = 89; $i >= 0; $i--) {
                $day = Dates::addDays($today, -$i);
                $points[] = [gmdate('j M', strtotime($day)), Dates::dayBoundUtc($day, true)];
            }
        } else {
            for ($i = 11; $i >= 0; $i--) {
                $start = Dates::monthStart($today, -$i);
                $end = $i === 0 ? $today : Dates::addDays(Dates::monthStart($start, 1), -1);
                $points[] = [gmdate('M y', strtotime($start)), Dates::dayBoundUtc($end, true)];
            }
        }
        $out = [];
        $k = 0;
        $balance = '0.00';
        foreach ($points as [$label, $end]) {
            while ($k < count($txs) && (string) $txs[$k]['created_at'] <= $end) {
                $balance = Money::of($txs[$k]['balance_after']);
                $k++;
            }
            $pending = '0.00';
            foreach ($coms as $c) {
                $voidedAt = $c['cancelled_at'] ?? $c['reversed_at'];
                if ((string) $c['earned_at'] <= $end && ($c['available_at'] === null || (string) $c['available_at'] > $end)
                    && ($voidedAt === null || (string) $voidedAt > $end)) {
                    $pending = Money::add($pending, Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount'])));
                }
            }
            $out[] = ['label' => $label, 'balance' => Money::out($balance), 'pending' => Money::out($pending)];
        }
        return $out;
    }

    /**
     * GET /api/wallets/transactions, /api/wallets/{id}/transactions (staff) and the affiliate's own
     * ledger ($own). Filters: type, direction, date_from/date_to, search, affiliate (staff).
     */
    public static function transactions(Request $request, ?string $walletPublic = null, ?array $own = null): array
    {
        CommissionService::releaseDue($request);
        $where = ['1 = 1'];
        $params = [];
        if ($walletPublic === null && $own === null && ($q = trim((string) $request->query('wallet', ''))) !== '') {
            $walletPublic = $q;
        }
        if ($walletPublic !== null) {
            $id = self::idFrom($walletPublic);
            $w = $id ? DB::first('SELECT id, affiliate_id FROM wallets WHERE id = ? AND affiliate_id IS NOT NULL', [$id]) : null;
            if (!$w || ($own !== null && (int) $w['affiliate_id'] !== (int) $own['id'])) {
                throw HttpException::notFound('Wallet not found.');
            }
            $where[] = 't.wallet_id = ?';
            $params[] = (int) $w['id'];
        }
        if ($own !== null) {
            $where[] = 't.affiliate_id = ?';
            $params[] = (int) $own['id'];
        } elseif (($aff = trim((string) $request->query('affiliate', ''))) !== '') {
            $where[] = 't.affiliate_id = ?';
            $params[] = AffiliateService::idFromPublic($aff) ?? 0;
        }
        if (in_array($dirF = (string) $request->query('flow', ''), ['credit', 'debit'], true)) {
            $where[] = 't.direction = ?';
            $params[] = $dirF;
        }
        $day = '/^\d{4}-\d{2}-\d{2}$/';
        if (preg_match($day, $from = (string) $request->query('date_from', ''))) {
            $where[] = 't.created_at >= ?';
            $params[] = Dates::dayBoundUtc($from);
        }
        if (preg_match($day, $to = (string) $request->query('date_to', ''))) {
            $where[] = 't.created_at <= ?';
            $params[] = Dates::dayBoundUtc($to, true);
        }
        if (($q = trim((string) $request->query('search', ''))) !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['t.description LIKE ?', 'o.order_number LIKE ?'];
            array_push($params, $like, $like);
            if ($own === null) {
                array_push($parts, 'u.full_name LIKE ?', 'a.partner_code LIKE ?', 't.reason LIKE ?');
                array_push($params, $like, $like, $like);
            }
            if (preg_match('/^WTX-(\d{1,12})$/i', $q, $m)) {
                $parts[] = 't.id = ?';
                $params[] = (int) $m[1];
            }
            if (($cid = CommissionService::idFrom($q)) !== null) {
                $parts[] = 't.commission_id = ?';
                $params[] = $cid;
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        $base = implode(' AND ', $where);
        $countSql = 'SELECT COUNT(*) FROM wallet_transactions t JOIN affiliates a ON a.id = t.affiliate_id JOIN users u ON u.id = a.user_id
                       LEFT JOIN commissions c ON c.id = t.commission_id LEFT JOIN orders o ON o.id = c.order_id';
        // Tab counts ignore the type filter; the list and sums apply it.
        $counts = array_fill_keys(self::TYPES, 0);
        foreach (DB::all(str_replace('SELECT COUNT(*)', 'SELECT t.type, COUNT(*) AS n', $countSql) . " WHERE {$base} GROUP BY t.type", $params) as $r) {
            $counts[$r['type']] = (int) $r['n'];
        }
        $sqlWhere = $base;
        $listParams = $params;
        if (in_array($type = (string) $request->query('type', ''), self::TYPES, true)) {
            $sqlWhere .= ' AND t.type = ?';
            $listParams[] = $type;
        }
        $sums = DB::first(str_replace('SELECT COUNT(*)', "SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN t.direction = 'credit' THEN t.amount END), 0) AS credits,
                    COALESCE(SUM(CASE WHEN t.direction = 'debit' THEN t.amount END), 0) AS debits", $countSql) . " WHERE {$sqlWhere}", $listParams) ?? [];
        $total = (int) $sums['n'];
        $page = max(1, (int) ($request->query('page') ?? 1));
        $per = min(100, max(1, (int) ($request->query('per_page') ?? 20)));
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $sort = (string) $request->query('sort', 'date') === 'amount' ? "t.amount {$dir}, t.id DESC" : "t.id {$dir}";
        $rows = DB::all(self::TX_COLUMNS . " WHERE {$sqlWhere} ORDER BY {$sort} LIMIT {$per} OFFSET " . (($page - 1) * $per), $listParams);
        return [
            'items' => array_map(static fn ($t) => self::presentTx($t, $own !== null), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'sums' => ['credits' => Money::out($sums['credits']), 'debits' => Money::out($sums['debits'])],
            'counts' => $counts + ['all' => array_sum($counts)],
        ];
    }

    /** Small wallet summary for the staff affiliate profile (null if there's no wallet yet). */
    public static function brief(int $affiliateId): ?array
    {
        $w = DB::first(self::COLUMNS . ' WHERE w.affiliate_id = ?', [$affiliateId]);
        return $w ? self::present($w) : null;
    }

    // ------------------------------------------------------------------ the affiliate's own wallet

    /** GET /api/wallet and /api/affiliates/me/wallet — balances, pending commissions and the balance chart. */
    public static function mine(Request $request): array
    {
        $own = self::requireAffiliate($request);
        CommissionService::releaseDue($request);
        DB::transaction(fn () => self::getOrCreateAffiliateWallet($request, (int) $own['id']));
        $w = DB::first(self::COLUMNS . ' WHERE w.affiliate_id = ?', [(int) $own['id']]);
        return self::detail($request, $w, true);
    }

    /** GET /api/wallet/stats — the affiliate's balances and ledger totals only. */
    public static function mineStats(Request $request): array
    {
        $d = self::mine($request);
        return ['wallet' => $d['wallet'], 'ledger' => $d['ledger'], 'counts' => $d['counts']];
    }

    /** GET /api/wallet/transactions and /api/affiliates/me/wallet/transactions */
    public static function mineTransactions(Request $request): array
    {
        $own = self::requireAffiliate($request);
        DB::transaction(fn () => self::getOrCreateAffiliateWallet($request, (int) $own['id']));
        return self::transactions($request, null, $own);
    }

    /**
     * GET /api/wallet/{id} — an affiliate may open only their own wallet (another affiliate's is a
     * 404); staff with wallets.view may open any.
     */
    public static function find(Request $request, string $public): array
    {
        if (($request->user['role_slug'] ?? '') === 'affiliate') {
            return self::show($request, $public, AffiliateService::requireOwn($request));
        }
        PermissionMiddleware::authorize($request, 'wallets.view');
        return self::show($request, $public);
    }

    /** The affiliate wallet endpoints (sales agents use /api/sales/wallet). */
    private static function requireAffiliate(Request $request): array
    {
        $role = $request->user['role_slug'] ?? '';
        if ($role === 'sales_agent') {
            throw HttpException::forbidden('Sales agents see their wallet in the Sales portal.');
        }
        if ($role !== 'affiliate') {
            throw HttpException::forbidden('Only affiliates have a wallet.');
        }
        return AffiliateService::requireOwn($request);
    }

    // ------------------------------------------------------------------ presentation

    /** @param array<string, mixed> $w wallet row from COLUMNS */
    public static function present(array $w, bool $forAffiliate = false): array
    {
        $available = Money::of($w['available_balance']);
        $owed = Money::of($w['amount_owed']);
        $out = [
            'id' => self::number((int) $w['id']),
            'currency' => $w['currency'],
            'status' => $w['status'],
            'statusLabel' => self::STATUS_LABELS[$w['status']] ?? $w['status'],
            'affiliate' => array_filter([
                'id' => AffiliateService::number((int) $w['affiliate_id']), 'name' => $w['affiliate_name'], 'code' => $w['partner_code'],
                'status' => $w['affiliate_status'], 'email' => $forAffiliate ? null : $w['affiliate_email'],
            ], static fn ($v) => $v !== null),
            'available' => Money::out($available),
            'pending' => Money::out($w['pending_balance']),
            'reserved' => Money::out($w['reserved_balance']),
            'lifetimeEarned' => Money::out($w['lifetime_earned']),
            'lifetimeReversed' => Money::out($w['lifetime_reversed']),
            'lifetimePaid' => Money::out($w['lifetime_paid']),
            'amountOwed' => Money::out($owed),
            'net' => Money::out(Money::sub(Money::add($available, Money::of($w['reserved_balance'])), $owed)),
            'lastTransaction' => $w['last_tx_id'] ? [
                'id' => self::txNumber((int) $w['last_tx_id']), 'type' => $w['last_tx_type'], 'typeLabel' => self::TYPE_LABELS[$w['last_tx_type']] ?? $w['last_tx_type'],
                'direction' => $w['last_tx_direction'], 'amount' => Money::out($w['last_tx_amount']), 'description' => $w['last_tx_description'],
                'at' => AuthService::iso($w['last_tx_at']),
            ] : null,
            'createdAt' => AuthService::iso($w['created_at']),
            'updatedAt' => AuthService::iso($w['updated_at']),
        ];
        if (!$forAffiliate) {
            $out += [
                'statusReason' => $w['status_reason'],
                'statusChangedAt' => AuthService::iso($w['status_changed_at']),
                'statusChangedBy' => $w['status_changed_by'] ? ($w['status_changed_by_name'] ?? 'Staff') : null,
            ];
        }
        return $out;
    }

    /** @param array<string, mixed> $t transaction row from TX_COLUMNS */
    public static function presentTx(array $t, bool $forAffiliate): array
    {
        $out = [
            'id' => self::txNumber((int) $t['id']),
            'type' => $t['type'],
            'typeLabel' => self::TYPE_LABELS[$t['type']] ?? $t['type'],
            'direction' => $t['direction'],
            'amount' => Money::out($t['amount']),
            'currency' => $t['currency'],
            'balanceBefore' => Money::out($t['balance_before']),
            'balanceAfter' => Money::out($t['balance_after']),
            'owedBefore' => Money::out($t['owed_before']),
            'owedAfter' => Money::out($t['owed_after']),
            'description' => $t['description'],
            'reason' => $t['reason'],
            'status' => $t['status'],
            'commission' => $t['commission_id'] ? ['id' => CommissionService::number((int) $t['commission_id']), 'order' => $t['order_number']] : null,
            'payout' => $t['payout_id'] ? ['id' => PayoutService::number((int) $t['payout_id'])] : null,
            'createdAt' => AuthService::iso($t['created_at']),
        ];
        if (!$forAffiliate) {
            $out += [
                'wallet' => ['id' => self::number((int) $t['wallet_id']), 'affiliate' => $t['affiliate_id'] === null ? null
                    : ['id' => AffiliateService::number((int) $t['affiliate_id']), 'name' => $t['affiliate_name'], 'code' => $t['partner_code']]],
                'reference' => $t['reference'],
                'notes' => $t['notes'],
                'createdBy' => $t['created_by'] ? ($t['created_by_name'] ?? 'Staff') : null,
            ];
        }
        return $out;
    }
}
