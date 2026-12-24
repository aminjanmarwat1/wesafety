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

/**
 * Payouts: an affiliate's available wallet money, reserved by a payout request and either paid
 * out or released back. The only code that moves payout money (through WalletService).
 *
 *   request    pending       available → reserved   wallet `payout` debit + payout ledger `reserve`
 *   review     under_review  (no money)
 *   approve    approved      (no money; affiliate, wallet and reservation re-checked)
 *   process    processing    (no money; handed to the bank / wallet provider)
 *   complete   paid          reserved → lifetime_paid   payout ledger `paid` (bank reference)
 *   reject / cancel / fail   reserved → available   wallet `payout_reversal` credit + payout ledger `reversal`
 *
 * Every mutation runs in one database transaction with the payout row and then the wallet row
 * locked FOR UPDATE, so two requests can never reserve the same money; each money event has a
 * deterministic key (payout:{uuid}:reserve|paid|reversal) that is unique in both ledgers.
 * Repeating an action that already happened (approve twice, complete twice…) changes nothing.
 * Commissions are never touched: a payout pays out wallet money, not specific commissions.
 *
 * Payout account numbers are stored once (the snapshot needed to send the money) and only ever
 * shown masked — never logged, never in error messages.
 */
final class PayoutService
{
    public const STATUSES = ['pending', 'under_review', 'approved', 'processing', 'paid', 'rejected', 'cancelled', 'failed'];
    public const OPEN = ['pending', 'under_review', 'approved', 'processing'];
    public const LABELS = [
        'pending' => 'Pending', 'under_review' => 'Under review', 'approved' => 'Approved', 'processing' => 'Processing',
        'paid' => 'Paid', 'rejected' => 'Rejected', 'cancelled' => 'Cancelled', 'failed' => 'Failed',
    ];
    public const PROCESSING_TIME = ['bank_transfer' => '1–2 business days', 'jazzcash' => 'Same day', 'easypaisa' => 'Same day'];

    // The payee is the payout's user: an affiliate (affiliate_id set) or a sales agent (owner_type sales_agent).
    private const COLUMNS = "SELECT p.*, a.partner_code, a.status AS affiliate_status, u.full_name AS affiliate_name, u.email AS affiliate_email,
                   sp.agent_code, CASE WHEN p.owner_type = 'affiliate' THEN a.status ELSE u.status END AS owner_status,
                   w.status AS wallet_status, rv.full_name AS reviewed_by_name, ap.full_name AS approved_by_name, pr.full_name AS processed_by_name,
                   pd.full_name AS paid_by_name, rj.full_name AS rejected_by_name, cn.full_name AS cancelled_by_name, fl.full_name AS failed_by_name,
                   cr.full_name AS created_by_name
              FROM payout_requests p
              LEFT JOIN affiliates a ON a.id = p.affiliate_id
              JOIN users u ON u.id = p.user_id
              LEFT JOIN sales_agent_profiles sp ON sp.user_id = p.user_id AND p.owner_type = 'sales_agent'
              JOIN wallets w ON w.id = p.wallet_id
              LEFT JOIN users rv ON rv.id = p.reviewed_by
              LEFT JOIN users ap ON ap.id = p.approved_by
              LEFT JOIN users pr ON pr.id = p.processed_by
              LEFT JOIN users pd ON pd.id = p.paid_by
              LEFT JOIN users rj ON rj.id = p.rejected_by
              LEFT JOIN users cn ON cn.id = p.cancelled_by
              LEFT JOIN users fl ON fl.id = p.failed_by
              LEFT JOIN users cr ON cr.id = p.created_by";

    private const COUNT_FROM = "FROM payout_requests p LEFT JOIN affiliates a ON a.id = p.affiliate_id JOIN users u ON u.id = p.user_id
                                LEFT JOIN sales_agent_profiles sp ON sp.user_id = p.user_id AND p.owner_type = 'sales_agent'";

    public static function number(int $id): string
    {
        return sprintf('PAY-%06d', $id);
    }

    /** PAY-000123 or a payout uuid → payout_requests.id */
    public static function idFrom(string $public): ?int
    {
        $v = trim($public);
        if (preg_match('/^PAY-(\d{1,12})$/i', $v, $m)) {
            return (int) $m[1];
        }
        if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v)) {
            $id = DB::value('SELECT id FROM payout_requests WHERE uuid = ?', [strtolower($v)]);
            return $id ? (int) $id : null;
        }
        return null;
    }

    public static function minAmount(): string
    {
        return Money::of((string) Config::get('app.payouts.min_amount', '5000'));
    }

    public static function maxAmount(): string
    {
        return Money::of((string) Config::get('app.payouts.max_amount', '1000000'));
    }

    // ------------------------------------------------------------------ requests

    /** POST /api/affiliates/me/payouts {amount, notes?, idempotencyKey?, payout?} — the signed-in affiliate's own wallet only. */
    public static function requestOwn(Request $request): array
    {
        $own = self::own($request);
        $r = self::create($request, (int) $own['id'], 'affiliate');
        return ['payout' => self::show($request, self::number($r['id']), $own), 'duplicate' => $r['duplicate']];
    }

    /** POST /api/payouts {affiliate, amount, notes?, idempotencyKey?} — staff pay out an affiliate's balance (payouts.create). */
    public static function createForAffiliate(Request $request): array
    {
        $aid = AffiliateService::idFromPublic($request->str('affiliate'));
        if (!$aid || !DB::value('SELECT 1 FROM affiliates WHERE id = ?', [$aid])) {
            throw HttpException::validation(['affiliate' => 'Choose an affiliate.'], 'Choose an affiliate.');
        }
        $r = self::create($request, $aid, 'staff');
        return ['payout' => self::show($request, self::number($r['id'])), 'duplicate' => $r['duplicate']];
    }

    /**
     * POST /api/sales/payouts {amount, notes?, idempotencyKey?} — the signed-in sales agent's own
     * wallet only, through the same reservation as affiliate payouts.
     * @return array{id: int, duplicate: bool}
     */
    public static function requestForSalesAgent(Request $request): array
    {
        [$amount, $notes, $key] = self::readRequest($request);
        $userId = $request->userId();
        return DB::transaction(function () use ($request, $userId, $amount, $notes, $key): array {
            $u = DB::first(
                "SELECT u.id, u.full_name, u.status, sp.agent_code, sp.payout_method, sp.payout_bank, sp.payout_account_title, sp.payout_account
                   FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN sales_agent_profiles sp ON sp.user_id = u.id
                  WHERE u.id = ? AND r.slug = 'sales_agent' FOR UPDATE",
                [$userId],
            );
            if (!$u) {
                throw HttpException::forbidden('Only sales agents have a sales wallet.');
            }
            $w = WalletService::getOrCreateSalesWallet($request, (int) $u['id'], true);
            return self::open($request, [
                'type' => 'sales_agent', 'affiliateId' => null, 'userId' => (int) $u['id'], 'name' => $u['full_name'], 'code' => $u['agent_code'] ?? '',
                'active' => $u['status'] === 'active', 'inactive' => 'Only active sales agents can request payouts.', 'self' => true,
                'method' => $u['payout_method'], 'bank' => $u['payout_bank'], 'title' => $u['payout_account_title'], 'account' => $u['payout_account'],
                'noDetails' => 'Add your payout details first — ask TST to update your payout account.',
            ], $w, $amount, $notes, $key, 'sales_agent', $request->userId() ?: null);
        });
    }

    /** @return array{0: string, 1: string, 2: string} amount, notes, idempotency key (validated) */
    private static function readRequest(Request $request): array
    {
        $raw = $request->input('amount');
        // Phase 1.1: a non-scalar amount (array/object) becomes '' and fails validation (422), not a 500.
        $raw = is_int($raw) ? (string) $raw : (is_float($raw) ? rtrim(rtrim(number_format($raw, 2, '.', ''), '0'), '.') : (is_scalar($raw) ? trim((string) $raw) : ''));
        $raw = str_replace(',', '', $raw);
        $notes = $request->str('notes');
        $key = strtolower($request->str('idempotencyKey'));
        $errors = [];
        $amount = '0.00';
        if (!preg_match('/^\d{1,10}(\.\d{1,2})?$/', $raw)) {
            $errors['amount'] = 'Enter an amount in PKR (up to 2 decimal places).';
        } elseif (!Money::isPositive($amount = Money::of($raw))) {
            $errors['amount'] = 'The amount must be more than zero.';
        }
        if (mb_strlen($notes) > 500) {
            $errors['notes'] = 'Keep the note under 500 characters.';
        }
        if ($key !== '' && !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $key)) {
            $errors['idempotencyKey'] = 'Invalid request key.';
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        return [$amount, $notes, $key];
    }

    /** @return array{id: int, duplicate: bool} */
    private static function create(Request $request, int $affiliateId, string $source): array
    {
        [$amount, $notes, $key] = self::readRequest($request);
        $actor = $request->userId() ?: null;
        return DB::transaction(function () use ($request, $affiliateId, $source, $amount, $notes, $key, $actor): array {
            // New payout details sent with the request are saved first (same rules as the profile).
            if ($source === 'affiliate' && is_array($request->input('payout'))) {
                AffiliateService::savePayoutDetails($request, $affiliateId);
            }
            $a = DB::first('SELECT a.*, u.full_name, u.email FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ? FOR UPDATE', [$affiliateId]);
            if (!$a) {
                throw HttpException::notFound('Affiliate not found.');
            }
            // The wallet row stays locked until commit: a second request waits here and sees what's left.
            $w = WalletService::getOrCreateAffiliateWallet($request, $affiliateId, true);
            $self = $source === 'affiliate';
            return self::open($request, [
                'type' => 'affiliate', 'affiliateId' => $affiliateId, 'userId' => (int) $a['user_id'], 'name' => $a['full_name'], 'code' => $a['partner_code'],
                'active' => $a['status'] === 'active', 'inactive' => $self ? 'Only active affiliates can request payouts.' : "{$a['full_name']} isn't an active affiliate.",
                'self' => $self, 'method' => $a['payout_method'], 'bank' => $a['payout_bank'], 'title' => $a['payout_account_title'], 'account' => $a['payout_account'],
                'noDetails' => $self ? 'Add your payout details first.' : "{$a['full_name']} hasn't added payout details yet.",
            ], $w, $amount, $notes, $key, $source, $actor);
        });
    }

    /**
     * Opens a payout for a payee whose wallet row is locked FOR UPDATE by the caller's transaction:
     * eligibility, limits and the balance are checked against that locked row, then the amount is
     * reserved (wallet `payout` debit + payout ledger `reserve`). A repeated idempotency key
     * returns the first request.
     * @param array<string, mixed> $owner payee: type, affiliateId, userId, name, code, active, inactive, self, method, bank, title, account, noDetails
     * @return array{id: int, duplicate: bool}
     */
    private static function open(Request $request, array $owner, array $w, string $amount, string $notes, string $key, string $source, ?int $actor): array
    {
        if ($key !== '' && ($existing = DB::value('SELECT id FROM payout_requests WHERE wallet_id = ? AND request_key = ?', [(int) $w['id'], $key]))) {
            return ['id' => (int) $existing, 'duplicate' => true];
        }
        $self = (bool) $owner['self'];
        $who = $self ? 'You' : $owner['name'];
        if (!$owner['active']) {
            throw HttpException::validation([$owner['type'] === 'affiliate' ? 'affiliate' : 'agent' => $owner['inactive']], $owner['inactive']);
        }
        if ($w['status'] !== 'active') {
            $msg = $w['status'] === 'on_hold'
                ? ($self ? 'Your wallet is on hold — contact TST before requesting a payout.' : 'This wallet is on hold.')
                : 'This wallet is closed.';
            throw HttpException::validation(['wallet' => $msg], $msg);
        }
        if (!$owner['method'] || !$owner['account']) {
            throw HttpException::validation(['payout.method' => $owner['noDetails']], $owner['noDetails']);
        }
        $available = Money::of($w['available_balance']);
        $min = self::minAmount();
        $max = self::maxAmount();
        if (Money::cmp($amount, $min) < 0) {
            throw HttpException::validation(['amount' => 'The minimum payout is ' . self::pkr($min) . '.'], 'The minimum payout is ' . self::pkr($min) . '.');
        }
        if (Money::cmp($amount, $max) > 0) {
            throw HttpException::validation(['amount' => 'A single payout can\'t be more than ' . self::pkr($max) . '.'], 'A single payout can\'t be more than ' . self::pkr($max) . '.');
        }
        if (Money::cmp($amount, $available) > 0) {
            $msg = "{$who} only " . ($self ? 'have ' : 'has ') . self::pkr($available) . ' available.';
            throw HttpException::validation(['amount' => $msg], $msg);
        }
        $uuid = Str::uuid();
        $now = DB::now();
        $snapshot = json_encode(['method' => $owner['method'], 'bank' => $owner['bank'], 'accountTitle' => $owner['title'], 'account' => $owner['account']], JSON_UNESCAPED_UNICODE);
        DB::query(
            "INSERT INTO payout_requests (uuid, wallet_id, user_id, owner_type, affiliate_id, amount, currency, method, account_details, account_masked, source, request_key,
                    notes, status, requested_at, created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)",
            [$uuid, (int) $w['id'], $owner['userId'], $owner['type'], $owner['affiliateId'], $amount, $w['currency'], $owner['method'], $snapshot,
                AffiliateService::maskAccount($owner['account']), $source, $key !== '' ? $key : null, $notes !== '' ? $notes : null, $now, $actor, $actor],
        );
        $id = DB::lastId();
        $p = DB::first('SELECT * FROM payout_requests WHERE id = ?', [$id]);
        $before = self::snap($w);
        $wtx = WalletService::reservePayout($request, $w, $id, $uuid, $amount, 'Payout ' . self::number($id) . ' requested — ' . self::pkr($amount) . ' reserved', $actor);
        self::ledger($p, 'reserve', $before, self::snap($w), $wtx, null, null, $actor);
        ActivityLogger::log($request, 'payouts.requested',
            self::number($id) . ' — ' . self::pkr($amount) . " for {$owner['name']} ({$owner['code']}) via " . (AffiliateService::PAYOUT_METHODS[$owner['method']] ?? $owner['method'])
                . ($source === 'staff' ? ' (created by staff)' : ''),
            $id, ['amount' => $amount, 'method' => $owner['method'], 'source' => $source, 'owner' => $owner['type'], 'availableAfter' => $w['available_balance']], null, 'payout');
        return ['id' => $id, 'duplicate' => false];
    }

    // ------------------------------------------------------------------ staff workflow

    /** POST /api/payouts/{id}/review — pending → under_review (payouts.edit). */
    public static function review(Request $request, string $public): array
    {
        return self::act($request, $public, function (array $p) use ($request): void {
            if ($p['status'] === 'under_review') {
                return;
            }
            self::requireStatus($p, ['pending'], 'start a review on');
            self::update($request, $p, ['status' => 'under_review', 'reviewed_at' => DB::now(), 'reviewed_by' => $request->userId() ?: null]);
            self::log($request, $p, 'payouts.review_started', 'review started', ['from' => $p['status'], 'to' => 'under_review']);
        });
    }

    /** POST /api/payouts/{id}/approve {note?} — pending / under_review → approved (payouts.approve). */
    public static function approve(Request $request, string $public): array
    {
        $note = $request->str('note');
        if (mb_strlen($note) > 500) {
            throw HttpException::validation(['note' => 'Keep the note under 500 characters.']);
        }
        return self::act($request, $public, function (array $p) use ($request, $note): void {
            if ($p['status'] === 'approved') {
                return; // already approved — nothing moves twice
            }
            self::requireStatus($p, ['pending', 'under_review'], 'approve');
            self::requireEligible($p);
            self::requireReserved($p);
            $now = DB::now();
            self::update($request, $p, ['status' => 'approved', 'approved_at' => $now, 'approved_by' => $request->userId() ?: null,
                'staff_note' => $note !== '' ? $note : $p['staff_note']]);
            self::log($request, $p, 'payouts.approved', 'approved', ['from' => $p['status'], 'to' => 'approved', 'note' => $note ?: null]);
        });
    }

    /** POST /api/payouts/{id}/reject {reason} — pending / under_review → rejected; the money goes back (payouts.approve). */
    public static function reject(Request $request, string $public): array
    {
        $reason = self::reason($request);
        return self::act($request, $public, function (array $p) use ($request, $reason): void {
            if ($p['status'] === 'rejected') {
                return;
            }
            self::requireStatus($p, ['pending', 'under_review'], 'reject');
            self::update($request, $p, ['status' => 'rejected', 'rejected_at' => DB::now(), 'rejected_by' => $request->userId() ?: null, 'rejection_reason' => $reason]);
            self::log($request, $p, 'payouts.rejected', "rejected — {$reason}", ['from' => $p['status'], 'to' => 'rejected', 'reason' => $reason]);
            self::release($request, $p, 'rejected', $reason);
        });
    }

    /**
     * POST /api/payouts/{id}/cancel {reason} — staff (payouts.cancel): pending / under_review / approved.
     * POST /api/affiliates/me/payouts/{id}/cancel — the affiliate's own pending request only.
     */
    public static function cancel(Request $request, string $public, ?array $own = null): array
    {
        $reason = $own !== null ? ($request->str('reason') ?: (isset($own['salesUserId']) ? 'Cancelled by the sales agent' : 'Cancelled by the affiliate')) : self::reason($request);
        if (mb_strlen($reason) > 255) {
            throw HttpException::validation(['reason' => 'Keep the reason under 255 characters.']);
        }
        return self::act($request, $public, function (array $p) use ($request, $reason, $own): void {
            if ($own !== null && !self::owns($p, $own)) {
                throw HttpException::notFound('Payout not found.');
            }
            if ($p['status'] === 'cancelled') {
                return;
            }
            if ($own !== null) {
                if ($p['status'] !== 'pending') {
                    $msg = 'Only pending requests can be cancelled — this one is ' . strtolower(self::LABELS[$p['status']]) . '.';
                    throw HttpException::validation(['status' => $msg], $msg);
                }
            } else {
                self::requireStatus($p, ['pending', 'under_review', 'approved'], 'cancel');
            }
            self::update($request, $p, ['status' => 'cancelled', 'cancelled_at' => DB::now(), 'cancelled_by' => $request->userId() ?: null, 'cancel_reason' => $reason]);
            self::log($request, $p, 'payouts.cancelled', "cancelled — {$reason}", ['from' => $p['status'], 'to' => 'cancelled', 'reason' => $reason, 'by' => $own !== null ? $p['owner_type'] : 'staff']);
            self::release($request, $p, 'cancelled', $reason);
        }, $own);
    }

    /** POST /api/payouts/{id}/process {reference?} — approved → processing, handed to the bank / wallet provider (payouts.process). */
    public static function process(Request $request, string $public): array
    {
        $ref = strtoupper($request->str('reference'));
        if ($ref !== '' && !preg_match('/^[A-Z0-9][A-Z0-9\/._-]{0,79}$/', $ref)) {
            throw HttpException::validation(['reference' => 'Use letters, numbers and - _ . / only (up to 80).']);
        }
        return self::act($request, $public, function (array $p) use ($request, $ref): void {
            if ($p['status'] === 'processing') {
                return;
            }
            self::requireStatus($p, ['approved'], 'send');
            self::requireEligible($p);
            self::requireReserved($p);
            self::update($request, $p, ['status' => 'processing', 'processed_at' => DB::now(), 'processed_by' => $request->userId() ?: null,
                'processing_reference' => $ref !== '' ? $ref : null]);
            self::log($request, $p, 'payouts.processing', 'sent for payment' . ($ref !== '' ? " (batch {$ref})" : ''), ['from' => 'approved', 'to' => 'processing', 'batch' => $ref ?: null]);
        });
    }

    /** POST /api/payouts/{id}/complete {reference} — processing → paid: reserved → lifetime_paid, exactly once (payouts.process). */
    public static function complete(Request $request, string $public): array
    {
        $ref = strtoupper($request->str('reference'));
        if (!preg_match('/^[A-Z0-9][A-Z0-9\/._-]{2,79}$/', $ref)) {
            throw HttpException::validation(['reference' => $ref === '' ? 'Enter the bank or wallet transaction reference.' : 'Use letters, numbers and - _ . / only (3–80).']);
        }
        return self::act($request, $public, function (array $p) use ($request, $ref): void {
            if ($p['status'] === 'paid') {
                return; // already paid — never twice
            }
            self::requireStatus($p, ['processing'], 'mark as paid');
            self::requireReserved($p);
            $actor = $request->userId() ?: null;
            $now = DB::now();
            $w = DB::first('SELECT * FROM wallets WHERE id = ? FOR UPDATE', [(int) $p['wallet_id']]);
            $before = self::snap($w);
            WalletService::payPayout($w, Money::of($p['amount']), $actor);
            self::update($request, $p, ['status' => 'paid', 'paid_at' => $now, 'paid_by' => $actor, 'transaction_reference' => $ref]);
            $p['paid_at'] = $now;
            self::ledger($p, 'paid', $before, self::snap($w), null, $ref, null, $actor);
            self::log($request, $p, 'payouts.completed', "paid (reference {$ref})", ['from' => 'processing', 'to' => 'paid', 'reference' => $ref, 'lifetimePaidAfter' => $w['lifetime_paid']]);
        });
    }

    /** POST /api/payouts/{id}/fail {reason} — processing → failed; the money goes back to available (payouts.process). */
    public static function fail(Request $request, string $public): array
    {
        $reason = self::reason($request);
        return self::act($request, $public, function (array $p) use ($request, $reason): void {
            if ($p['status'] === 'failed') {
                return;
            }
            self::requireStatus($p, ['processing'], 'mark as failed');
            self::update($request, $p, ['status' => 'failed', 'failed_at' => DB::now(), 'failed_by' => $request->userId() ?: null, 'failure_reason' => $reason]);
            self::log($request, $p, 'payouts.failed', "failed — {$reason}", ['from' => 'processing', 'to' => 'failed', 'reason' => $reason]);
            self::release($request, $p, 'failed', $reason);
        });
    }

    // ------------------------------------------------------------------ helpers

    /** Locks the payout, runs $fn, returns the fresh detail. */
    private static function act(Request $request, string $public, callable $fn, ?array $own = null): array
    {
        $id = self::idFrom($public) ?? 0;
        DB::transaction(function () use ($id, $fn): void {
            $p = DB::first('SELECT * FROM payout_requests WHERE id = ? FOR UPDATE', [$id]);
            if (!$p) {
                throw HttpException::notFound('Payout not found.');
            }
            $fn($p);
        });
        return self::show($request, self::number($id), $own);
    }

    /**
     * Whether $own (an affiliate row with `id`, or ['salesUserId' => …] for a sales agent) is the
     * payee of the payout. Another payee's payout is reported like a missing one.
     */
    private static function owns(array $p, array $own): bool
    {
        if (isset($own['salesUserId'])) {
            return $p['owner_type'] === 'sales_agent' && (int) $p['user_id'] === (int) $own['salesUserId'];
        }
        return $p['owner_type'] === 'affiliate' && (int) $p['affiliate_id'] === (int) $own['id'];
    }

    /** reserved → available for a rejected / cancelled / failed payout (wallet + payout ledgers). */
    private static function release(Request $request, array $p, string $outcome, string $reason): void
    {
        $actor = $request->userId() ?: null;
        $w = DB::first('SELECT * FROM wallets WHERE id = ? FOR UPDATE', [(int) $p['wallet_id']]);
        $before = self::snap($w);
        $amount = Money::of($p['amount']);
        $wtx = WalletService::releasePayout($request, $w, (int) $p['id'], (string) $p['uuid'], $amount,
            'Payout ' . self::number((int) $p['id']) . " {$outcome} — " . self::pkr($amount) . ' returned to available', $actor);
        self::ledger($p, 'reversal', $before, self::snap($w), $wtx, null, $reason, $actor);
        self::log($request, $p, 'payouts.reversed', self::pkr($amount) . " returned to the wallet ({$outcome})", ['outcome' => $outcome, 'availableAfter' => $w['available_balance']]);
    }

    /** One append-only payout ledger row, keyed payout:{uuid}:{type}. */
    private static function ledger(array $p, string $type, array $before, array $after, ?int $walletTxId, ?string $reference, ?string $failure, ?int $actor): void
    {
        $now = DB::now();
        DB::query(
            "INSERT INTO payout_transactions (uuid, payout_request_id, type, wallet_id, owner_type, affiliate_id, transaction_ref, amount, currency, method, status,
                    wallet_transaction_id, available_before, available_after, reserved_before, reserved_after, paid_before, paid_after,
                    reference, failure_reason, processed_at, paid_at, completed_at, created_at, created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [Str::uuid(), (int) $p['id'], $type, (int) $p['wallet_id'], $p['owner_type'], $p['affiliate_id'] === null ? null : (int) $p['affiliate_id'], "payout:{$p['uuid']}:{$type}", Money::of($p['amount']), $p['currency'], $p['method'],
                $walletTxId, $before['available'], $after['available'], $before['reserved'], $after['reserved'], $before['paid'], $after['paid'],
                $reference, $failure !== null ? mb_substr($failure, 0, 255) : null, $p['processed_at'] ?? null,
                $type === 'paid' ? $now : null, $type === 'reserve' ? null : $now, $now, $actor, $actor],
        );
    }

    /** @return array{available: string, reserved: string, paid: string} */
    private static function snap(array $w): array
    {
        return ['available' => Money::of($w['available_balance']), 'reserved' => Money::of($w['reserved_balance']), 'paid' => Money::of($w['lifetime_paid'])];
    }

    private static function update(Request $request, array $p, array $sets): void
    {
        $sets['updated_by'] = $request->userId() ?: null;
        DB::query('UPDATE payout_requests SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?',
            [...array_values($sets), (int) $p['id']]);
    }

    private static function log(Request $request, array $p, string $action, string $what, array $meta): void
    {
        ActivityLogger::log($request, $action, self::number((int) $p['id']) . ' (' . self::pkr(Money::of($p['amount'])) . ") {$what}", (int) $p['id'],
            array_filter(['amount' => Money::of($p['amount'])] + $meta, static fn ($v) => $v !== null), null, 'payout');
    }

    /** @param list<string> $allowed */
    private static function requireStatus(array $p, array $allowed, string $verb): void
    {
        if (!in_array($p['status'], $allowed, true)) {
            $msg = "You can't {$verb} a payout that is " . strtolower(self::LABELS[$p['status']]) . '.';
            throw HttpException::validation(['status' => $msg], $msg);
        }
    }

    /** The payee (affiliate / sales agent) must still be active and the wallet active (not on hold / closed). */
    private static function requireEligible(array $p): void
    {
        if ($p['owner_type'] === 'sales_agent') {
            $r = DB::first('SELECT u.status AS user_status, w.status AS wallet_status FROM payout_requests p JOIN users u ON u.id = p.user_id JOIN wallets w ON w.id = p.wallet_id WHERE p.id = ?', [(int) $p['id']]);
            if (($r['user_status'] ?? '') !== 'active') {
                $msg = 'The sales agent is ' . ($r['user_status'] ?? 'unavailable') . ' — reactivate them before this payout moves on.';
                throw HttpException::validation(['agent' => $msg], $msg);
            }
            if (($r['wallet_status'] ?? '') !== 'active') {
                $msg = ($r['wallet_status'] ?? '') === 'on_hold' ? 'The wallet is on hold — release it before this payout moves on.' : 'The wallet is closed.';
                throw HttpException::validation(['wallet' => $msg], $msg);
            }
            return;
        }
        $r = DB::first('SELECT a.status AS affiliate_status, w.status AS wallet_status FROM affiliates a JOIN wallets w ON w.affiliate_id = a.id WHERE a.id = ?', [(int) $p['affiliate_id']]);
        if (($r['affiliate_status'] ?? '') !== 'active') {
            $msg = 'The affiliate is ' . ($r['affiliate_status'] ?? 'unavailable') . ' — reactivate them before this payout moves on.';
            throw HttpException::validation(['affiliate' => $msg], $msg);
        }
        if (($r['wallet_status'] ?? '') !== 'active') {
            $msg = ($r['wallet_status'] ?? '') === 'on_hold' ? 'The wallet is on hold — release it before this payout moves on.' : 'The wallet is closed.';
            throw HttpException::validation(['wallet' => $msg], $msg);
        }
    }

    /** The money must still be reserved for this payout: its reserve row exists and nothing released it. */
    private static function requireReserved(array $p): void
    {
        $r = DB::first(
            "SELECT COALESCE(SUM(type = 'payout'), 0) AS reserved, COALESCE(SUM(type = 'payout_reversal'), 0) AS released FROM wallet_transactions WHERE payout_id = ?",
            [(int) $p['id']],
        );
        if ((int) ($r['reserved'] ?? 0) !== 1 || (int) ($r['released'] ?? 0) !== 0) {
            throw new \RuntimeException('Payout ' . self::number((int) $p['id']) . ' is not properly reserved.');
        }
    }

    private static function reason(Request $request): string
    {
        $reason = $request->str('reason');
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw HttpException::validation(['reason' => $reason === '' ? 'Give a reason.' : 'Keep the reason under 255 characters.']);
        }
        return $reason;
    }

    private static function pkr(string $amount): string
    {
        return 'PKR ' . number_format((float) $amount, 2);
    }

    /** The affiliate payout endpoints (sales agents use /api/sales/payouts). */
    public static function own(Request $request): array
    {
        $role = $request->user['role_slug'] ?? '';
        if ($role === 'sales_agent') {
            throw HttpException::forbidden('Sales agents request payouts in the Sales portal.');
        }
        if ($role !== 'affiliate') {
            throw HttpException::forbidden('Only affiliates have payouts.');
        }
        return AffiliateService::requireOwn($request);
    }

    // ------------------------------------------------------------------ queries

    /** GET /api/payouts (staff, payouts.view) and GET /api/affiliates/me/payouts (own). */
    public static function list(Request $request, ?array $own = null): array
    {
        if ($own !== null) {
            DB::transaction(fn () => WalletService::getOrCreateAffiliateWallet($request, (int) $own['id']));
        }
        // Staff see one queue — affiliate and sales agent payouts — unless narrowed by payee type.
        $where = ['1 = 1'];
        $params = [];
        if ($own !== null) {
            $where[] = "p.owner_type = 'affiliate' AND p.affiliate_id = ?";
            $params[] = (int) $own['id'];
        } elseif (($aff = trim((string) $request->query('affiliate', ''))) !== '') {
            $where[] = 'p.affiliate_id = ?';
            $params[] = AffiliateService::idFromPublic($aff) ?? 0;
        }
        if ($own === null && in_array($ownerType = (string) $request->query('owner', ''), ['affiliate', 'sales_agent'], true)) {
            $where[] = 'p.owner_type = ?';
            $params[] = $ownerType;
        }
        if ($own === null && ($agent = trim((string) $request->query('agent', ''))) !== '') {
            $where[] = "p.owner_type = 'sales_agent' AND sp.agent_code = ?";
            $params[] = strtoupper($agent);
        }
        if (isset(AffiliateService::PAYOUT_METHODS[$m = (string) $request->query('method', '')])) {
            $where[] = 'p.method = ?';
            $params[] = $m;
        }
        if (in_array($src = (string) $request->query('source', ''), ['affiliate', 'staff'], true)) {
            $where[] = 'p.source = ?';
            $params[] = $src;
        }
        $day = '/^\d{4}-\d{2}-\d{2}$/';
        if (preg_match($day, $from = (string) $request->query('date_from', ''))) {
            $where[] = 'p.requested_at >= ?';
            $params[] = Dates::dayBoundUtc($from);
        }
        if (preg_match($day, $to = (string) $request->query('date_to', ''))) {
            $where[] = 'p.requested_at <= ?';
            $params[] = Dates::dayBoundUtc($to, true);
        }
        foreach (['amount_min' => '>=', 'amount_max' => '<='] as $k => $op) {
            if (preg_match('/^\d{1,10}(\.\d{1,2})?$/', $v = (string) $request->query($k, ''))) {
                $where[] = "p.amount {$op} ?";
                $params[] = Money::of($v);
            }
        }
        if (($q = trim((string) $request->query('search', ''))) !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['p.transaction_reference LIKE ?', 'p.processing_reference LIKE ?'];
            array_push($params, $like, $like);
            if ($own === null) {
                array_push($parts, 'u.full_name LIKE ?', 'u.email LIKE ?', 'a.partner_code LIKE ?', 'sp.agent_code LIKE ?');
                array_push($params, $like, $like, $like, $like);
            }
            if (($id = self::idFrom($q)) !== null) {
                $parts[] = 'p.id = ?';
                $params[] = $id;
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        $base = implode(' AND ', $where);
        // Tab counts ignore the status filter.
        $counts = array_fill_keys(self::STATUSES, 0);
        foreach (DB::all('SELECT p.status, COUNT(*) AS n ' . self::COUNT_FROM . " WHERE {$base} GROUP BY p.status", $params) as $r) {
            $counts[$r['status']] = (int) $r['n'];
        }
        $sqlWhere = $base;
        $listParams = $params;
        $statuses = array_values(array_intersect(explode(',', (string) $request->query('status', '')), self::STATUSES));
        if ($statuses) {
            $sqlWhere .= ' AND p.status IN (' . implode(',', array_fill(0, count($statuses), '?')) . ')';
            array_push($listParams, ...$statuses);
        }
        $agg = DB::first('SELECT COUNT(*) AS n, COALESCE(SUM(p.amount), 0) AS amt ' . self::COUNT_FROM . " WHERE {$sqlWhere}", $listParams) ?? [];
        $total = (int) $agg['n'];
        $page = max(1, (int) ($request->query('page') ?? 1));
        $per = min(100, max(1, (int) ($request->query('per_page') ?? 10)));
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $sort = match ((string) $request->query('sort', 'requested')) {
            'amount' => "p.amount {$dir}, p.id DESC",
            'updated' => "p.updated_at {$dir}, p.id DESC",
            'status' => "FIELD(p.status, 'pending', 'under_review', 'approved', 'processing', 'paid', 'failed', 'rejected', 'cancelled') {$dir}, p.id DESC",
            'affiliate' => "u.full_name {$dir}, p.id DESC",
            default => "p.requested_at {$dir}, p.id {$dir}",
        };
        $rows = DB::all(self::COLUMNS . " WHERE {$sqlWhere} ORDER BY {$sort} LIMIT {$per} OFFSET " . (($page - 1) * $per), $listParams);
        $out = [
            'items' => array_map(static fn ($p) => self::present($p, $own !== null), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'counts' => $counts + ['all' => array_sum($counts)],
            'filteredAmount' => Money::out($agg['amt']),
        ];
        if ($own !== null) {
            $out['summary'] = self::summary((int) $own['id']);
            $out['eligibility'] = self::eligibility((int) $own['id']);
        }
        return $out;
    }

    /** The affiliate's payout figures. */
    private static function summary(int $affiliateId): array
    {
        $w = DB::first('SELECT * FROM wallets WHERE affiliate_id = ?', [$affiliateId]);
        $r = DB::first(
            "SELECT COALESCE(SUM(amount), 0) AS requested, COALESCE(SUM(status IN ('pending','under_review','approved','processing')), 0) AS open_n,
                    COALESCE(SUM(status = 'paid'), 0) AS paid_n, COUNT(*) AS n
               FROM payout_requests WHERE affiliate_id = ? AND status NOT IN ('cancelled', 'rejected')",
            [$affiliateId],
        ) ?? [];
        return [
            'available' => Money::out($w['available_balance'] ?? 0),
            'pending' => Money::out($w['reserved_balance'] ?? 0),
            'pendingCount' => (int) ($r['open_n'] ?? 0),
            'paid' => Money::out($w['lifetime_paid'] ?? 0),
            'paidCount' => (int) ($r['paid_n'] ?? 0),
            'requested' => Money::out($r['requested'] ?? 0),
            'currency' => $w['currency'] ?? WalletService::currency(),
        ];
    }

    /** Whether the affiliate can request a payout right now, and why not. */
    private static function eligibility(int $affiliateId): array
    {
        $a = DB::first('SELECT a.status, a.payout_method, a.payout_bank, a.payout_account_title, a.payout_account, w.status AS wallet_status, w.available_balance
                          FROM affiliates a LEFT JOIN wallets w ON w.affiliate_id = a.id WHERE a.id = ?', [$affiliateId]) ?? [];
        $available = Money::of($a['available_balance'] ?? '0');
        $min = self::minAmount();
        $reasons = [];
        if (($a['status'] ?? '') !== 'active') {
            $reasons[] = 'Your affiliate account is ' . ($a['status'] ?? 'unavailable') . '.';
        }
        if (($a['wallet_status'] ?? '') === 'on_hold') {
            $reasons[] = 'Your wallet is on hold.';
        } elseif (($a['wallet_status'] ?? 'active') === 'closed') {
            $reasons[] = 'Your wallet is closed.';
        }
        if (Money::cmp($available, $min) < 0) {
            $reasons[] = 'You need at least ' . self::pkr($min) . ' available.';
        }
        return [
            'eligible' => $reasons === [],
            'reasons' => $reasons,
            'available' => Money::out($available),
            'minimum' => Money::out($min),
            'maximum' => Money::out(Money::min(self::maxAmount(), $available)),
            'payoutDetails' => !empty($a['payout_method']) ? [
                'method' => $a['payout_method'], 'methodLabel' => AffiliateService::PAYOUT_METHODS[$a['payout_method']] ?? $a['payout_method'],
                'bank' => $a['payout_bank'], 'accountTitle' => $a['payout_account_title'], 'account' => AffiliateService::maskAccount($a['payout_account']),
                'processingTime' => self::PROCESSING_TIME[$a['payout_method']] ?? '',
            ] : null,
        ];
    }

    /** GET /api/payouts/stats — counts and amounts by status (staff). */
    public static function stats(Request $request): array
    {
        $by = [];
        foreach (self::STATUSES as $s) {
            $by[$s] = ['count' => 0, 'amount' => 0.0];
        }
        foreach (DB::all('SELECT status, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amt FROM payout_requests GROUP BY status') as $r) {
            $by[$r['status']] = ['count' => (int) $r['n'], 'amount' => Money::out($r['amt'])];
        }
        $month = Dates::dayBoundUtc(Dates::monthStart(Dates::today()));
        $t = DB::first(
            "SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amt,
                    COALESCE(SUM(CASE WHEN status = 'paid' AND paid_at >= ? THEN amount END), 0) AS paid_month,
                    COALESCE(SUM(status = 'paid' AND paid_at >= ?), 0) AS paid_month_n
               FROM payout_requests",
            [$month, $month],
        ) ?? [];
        $open = array_sum(array_map(static fn ($s) => $by[$s]['count'], self::OPEN));
        $openAmt = array_sum(array_map(static fn ($s) => $by[$s]['amount'], self::OPEN));
        return [
            'byStatus' => $by,
            'totalRequested' => ['count' => (int) $t['n'], 'amount' => Money::out($t['amt'])],
            'open' => ['count' => $open, 'amount' => round($openAmt, 2)],
            'awaitingReview' => $by['pending']['count'] + $by['under_review']['count'],
            'totalPaid' => $by['paid']['amount'],
            'paidThisMonth' => ['count' => (int) $t['paid_month_n'], 'amount' => Money::out($t['paid_month'])],
            'currency' => WalletService::currency(),
        ];
    }

    /** GET /api/payouts/options — limits, methods, statuses and (affiliate) eligibility or (staff) permissions. */
    public static function options(Request $request): array
    {
        $role = $request->user['role_slug'] ?? '';
        $out = [
            'minimum' => Money::out(self::minAmount()),
            'maximum' => Money::out(self::maxAmount()),
            'currency' => WalletService::currency(),
            'currencies' => [WalletService::currency()],
            'methods' => array_map(static fn ($k, $v) => ['key' => $k, 'label' => $v, 'processingTime' => self::PROCESSING_TIME[$k] ?? ''],
                array_keys(AffiliateService::PAYOUT_METHODS), AffiliateService::PAYOUT_METHODS),
            'statuses' => array_map(static fn ($s) => ['id' => $s, 'label' => self::LABELS[$s]], self::STATUSES),
        ];
        if ($role === 'affiliate') {
            $own = AffiliateService::requireOwn($request);
            return $out + ['eligibility' => self::eligibility((int) $own['id'])];
        }
        if ($role === 'sales_agent') {
            throw HttpException::forbidden('Sales agents see their payouts in the Sales portal.');
        }
        PermissionMiddleware::authorize($request, 'payouts.view');
        return $out + ['can' => self::can($request)];
    }

    /** @return array<string, bool> */
    private static function can(Request $request): array
    {
        return [
            'create' => PermissionMiddleware::allows($request, 'payouts.create'),
            'review' => PermissionMiddleware::allows($request, 'payouts.edit'),
            'approve' => PermissionMiddleware::allows($request, 'payouts.approve'),
            'process' => PermissionMiddleware::allows($request, 'payouts.process'),
            'cancel' => PermissionMiddleware::allows($request, 'payouts.cancel'),
        ];
    }

    /** GET /api/payouts/{id} (staff) or GET /api/affiliates/me/payouts/{id} (own). */
    public static function show(Request $request, string $public, ?array $own = null): array
    {
        $id = self::idFrom($public);
        $p = $id ? DB::first(self::COLUMNS . ' WHERE p.id = ?', [$id]) : null;
        // Another payee's payout is reported exactly like a missing one.
        if (!$p || ($own !== null && !self::owns($p, $own))) {
            throw HttpException::notFound('Payout not found.');
        }
        $forAffiliate = $own !== null;
        $w = DB::first('SELECT * FROM wallets WHERE id = ?', [(int) $p['wallet_id']]);
        $ledger = DB::all('SELECT x.*, u.full_name AS by_name FROM payout_transactions x LEFT JOIN users u ON u.id = x.created_by WHERE x.payout_request_id = ? ORDER BY x.id', [(int) $p['id']]);
        $reserve = null;
        foreach ($ledger as $x) {
            if ($x['type'] === 'reserve') {
                $reserve = $x;
            }
        }
        $walletTx = DB::all(
            'SELECT t.*, a.partner_code, wu.full_name AS affiliate_name, cu.full_name AS created_by_name, NULL AS order_number
               FROM wallet_transactions t JOIN wallets tw ON tw.id = t.wallet_id JOIN users wu ON wu.id = tw.user_id
               LEFT JOIN affiliates a ON a.id = t.affiliate_id LEFT JOIN users cu ON cu.id = t.created_by
              WHERE t.payout_id = ? ORDER BY t.id',
            [(int) $p['id']],
        );
        $details = json_decode((string) ($p['account_details'] ?? ''), true) ?: [];
        $fullAccount = !$forAffiliate && PermissionMiddleware::allows($request, 'payouts.process');
        $out = [
            'payout' => self::present($p, $forAffiliate),
            'payment' => [
                'method' => $p['method'],
                'methodLabel' => AffiliateService::PAYOUT_METHODS[$p['method']] ?? $p['method'],
                'bank' => $details['bank'] ?? null,
                'accountTitle' => $details['accountTitle'] ?? null,
                // The full account only for staff who send the money; everyone else sees it masked.
                'account' => $fullAccount ? ($details['account'] ?? null) : $p['account_masked'],
                'masked' => !$fullAccount,
                'processingTime' => self::PROCESSING_TIME[$p['method']] ?? '',
            ],
            'wallet' => [
                'id' => WalletService::number((int) $w['id']),
                'status' => $w['status'],
                'available' => Money::out($w['available_balance']),
                'reserved' => Money::out($w['reserved_balance']),
                'pending' => Money::out($w['pending_balance']),
                'lifetimePaid' => Money::out($w['lifetime_paid']),
            ],
            'atRequest' => $reserve ? ['availableBefore' => Money::out($reserve['available_before']), 'availableAfter' => Money::out($reserve['available_after'])] : null,
            'timeline' => self::timeline($p, $forAffiliate),
            'ledger' => array_map(static fn ($x) => [
                'id' => strtoupper(substr((string) $x['uuid'], 0, 8)),
                'type' => $x['type'],
                'amount' => Money::out($x['amount']),
                'availableBefore' => Money::out($x['available_before']), 'availableAfter' => Money::out($x['available_after']),
                'reservedBefore' => Money::out($x['reserved_before']), 'reservedAfter' => Money::out($x['reserved_after']),
                'paidBefore' => Money::out($x['paid_before']), 'paidAfter' => Money::out($x['paid_after']),
                'reference' => $x['reference'],
                'reason' => $x['failure_reason'],
                'at' => AuthService::iso($x['created_at']),
                'by' => $forAffiliate ? null : ($x['by_name'] ?? ($x['created_by'] ? 'Staff' : 'System')),
            ], $ledger),
            'walletTransactions' => array_map(static fn ($t) => WalletService::presentTx($t, $forAffiliate), $walletTx),
        ];
        if ($forAffiliate) {
            $out['canCancel'] = $p['status'] === 'pending';
        } else {
            $can = self::can($request);
            $eligible = $p['owner_status'] === 'active' && $p['wallet_status'] === 'active';
            $payee = $p['owner_type'] === 'sales_agent' ? 'sales agent' : 'affiliate';
            $why = $p['owner_status'] !== 'active' ? "The {$payee} is {$p['owner_status']}." : ($p['wallet_status'] !== 'active' ? 'The wallet is ' . str_replace('_', ' ', (string) $p['wallet_status']) . '.' : null);
            $guard = static fn (bool $perm, bool $state, bool $needsEligible = false) => ['visible' => $perm && $state, 'blocked' => $perm && $state && $needsEligible && !$eligible ? $why : null];
            $s = $p['status'];
            $out['actions'] = [
                'review' => $guard($can['review'], $s === 'pending'),
                'approve' => $guard($can['approve'], in_array($s, ['pending', 'under_review'], true), true),
                'reject' => $guard($can['approve'], in_array($s, ['pending', 'under_review'], true)),
                'cancel' => $guard($can['cancel'], in_array($s, ['pending', 'under_review', 'approved'], true)),
                'process' => $guard($can['process'], $s === 'approved', true),
                'complete' => $guard($can['process'], $s === 'processing'),
                'fail' => $guard($can['process'], $s === 'processing'),
            ];
            $out['reconciliation'] = WalletReconciliationService::checkWallet((int) $w['id']);
        }
        return $out;
    }

    /** @return list<array<string, mixed>> the lifecycle, oldest first */
    private static function timeline(array $p, bool $forAffiliate): array
    {
        $by = static fn (?string $name, $id) => $forAffiliate ? null : ($id ? ($name ?? 'Staff') : null);
        $steps = [['key' => 'requested', 'label' => $p['source'] === 'staff' ? 'Payout created by staff' : 'Payout requested', 'at' => $p['requested_at'], 'by' => $forAffiliate ? null : ($p['source'] === 'staff' ? ($p['created_by_name'] ?? 'Staff') : $p['affiliate_name'])]];
        if ($p['reviewed_at'] && $p['status'] !== 'pending') {
            $steps[] = ['key' => 'under_review', 'label' => 'Review started', 'at' => $p['reviewed_at'], 'by' => $by($p['reviewed_by_name'], $p['reviewed_by'])];
        }
        if ($p['approved_at']) {
            $steps[] = ['key' => 'approved', 'label' => 'Approved', 'at' => $p['approved_at'], 'by' => $by($p['approved_by_name'], $p['approved_by'])];
        }
        if ($p['processed_at']) {
            $steps[] = ['key' => 'processing', 'label' => 'Sent for payment', 'at' => $p['processed_at'], 'by' => $by($p['processed_by_name'], $p['processed_by'])];
        }
        if ($p['paid_at']) {
            $steps[] = ['key' => 'paid', 'label' => 'Paid', 'at' => $p['paid_at'], 'by' => $by($p['paid_by_name'], $p['paid_by'])];
        }
        if ($p['rejected_at']) {
            $steps[] = ['key' => 'rejected', 'label' => 'Rejected — amount returned to the wallet', 'at' => $p['rejected_at'], 'by' => $by($p['rejected_by_name'], $p['rejected_by'])];
        }
        if ($p['cancelled_at']) {
            $steps[] = ['key' => 'cancelled', 'label' => 'Cancelled — amount returned to the wallet', 'at' => $p['cancelled_at'], 'by' => $by($p['cancelled_by_name'], $p['cancelled_by'])];
        }
        if ($p['failed_at']) {
            $steps[] = ['key' => 'failed', 'label' => 'Payment failed — amount returned to the wallet', 'at' => $p['failed_at'], 'by' => $by($p['failed_by_name'], $p['failed_by'])];
        }
        usort($steps, static fn ($a, $b) => strcmp((string) $a['at'], (string) $b['at']));
        $next = match ($p['status']) {
            'pending' => 'Review by TST', 'under_review' => 'Approval', 'approved' => 'Sent for payment', 'processing' => 'Paid', default => null,
        };
        $out = array_map(static fn ($s) => ['key' => $s['key'], 'label' => $s['label'], 'at' => AuthService::iso($s['at']), 'by' => $s['by'], 'upcoming' => false], $steps);
        if ($next) {
            $out[] = ['key' => 'next', 'label' => $next, 'at' => null, 'by' => null, 'upcoming' => true];
        }
        return $out;
    }

    /** @param array<string, mixed> $p payout row from COLUMNS */
    public static function present(array $p, bool $forAffiliate = false): array
    {
        $reason = $p['rejection_reason'] ?? $p['cancel_reason'] ?? $p['failure_reason'] ?? null;
        $out = [
            'id' => self::number((int) $p['id']),
            'status' => $p['status'],
            'statusLabel' => self::LABELS[$p['status']] ?? $p['status'],
            'amount' => Money::out($p['amount']),
            'currency' => $p['currency'],
            'method' => $p['method'],
            'methodLabel' => AffiliateService::PAYOUT_METHODS[$p['method']] ?? $p['method'],
            'account' => $p['account_masked'],
            'source' => $p['source'],
            'notes' => $p['notes'],
            'reason' => $reason,
            'reference' => $p['transaction_reference'],
            'requestedAt' => AuthService::iso($p['requested_at']),
            'reviewedAt' => AuthService::iso($p['reviewed_at']),
            'approvedAt' => AuthService::iso($p['approved_at']),
            'processedAt' => AuthService::iso($p['processed_at']),
            'paidAt' => AuthService::iso($p['paid_at']),
            'rejectedAt' => AuthService::iso($p['rejected_at']),
            'cancelledAt' => AuthService::iso($p['cancelled_at']),
            'failedAt' => AuthService::iso($p['failed_at']),
            'updatedAt' => AuthService::iso($p['updated_at']),
            'ownerType' => $p['owner_type'],
            // Affiliate payouts only; sales agent payouts carry `payee` (both have it).
            'affiliate' => $p['owner_type'] === 'affiliate' ? array_filter([
                'id' => AffiliateService::number((int) $p['affiliate_id']), 'name' => $p['affiliate_name'], 'code' => $p['partner_code'],
                'status' => $p['affiliate_status'], 'email' => $forAffiliate ? null : $p['affiliate_email'],
            ], static fn ($v) => $v !== null) : null,
            'payee' => array_filter([
                'type' => $p['owner_type'],
                'id' => $p['owner_type'] === 'affiliate' ? AffiliateService::number((int) $p['affiliate_id']) : ($p['agent_code'] ?? null),
                'name' => $p['affiliate_name'],
                'code' => $p['owner_type'] === 'affiliate' ? $p['partner_code'] : ($p['agent_code'] ?? null),
                'status' => $p['owner_status'],
                'email' => $forAffiliate ? null : $p['affiliate_email'],
            ], static fn ($v) => $v !== null),
        ];
        if (!$forAffiliate) {
            $out += [
                'wallet' => ['id' => WalletService::number((int) $p['wallet_id']), 'status' => $p['wallet_status']],
                'staffNote' => $p['staff_note'],
                'processingReference' => $p['processing_reference'],
                'createdBy' => $p['source'] === 'staff' ? ($p['created_by_name'] ?? 'Staff') : null,
            ];
        }
        return $out;
    }
}
