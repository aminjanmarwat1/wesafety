<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;

/**
 * The signed-in sales agent's wallet, ledger, payouts and profile — read models over the shared
 * financial tables (WalletService / PayoutService own every balance change). The wallet is the
 * agent's owner_type 'sales_agent' wallet; nothing here can read another agent's or an
 * affiliate's money.
 */
final class SalesWalletService
{
    private const METHOD = ['bank_transfer' => 'bank', 'jazzcash' => 'jazzcash', 'easypaisa' => 'easypaisa'];

    // ------------------------------------------------------------------ wallet

    /** GET /api/sales/wallet */
    public static function wallet(Request $request): array
    {
        $agent = SalesService::agentId($request);
        CommissionService::releaseDue($request);
        $w = DB::transaction(fn () => WalletService::getOrCreateSalesWallet($request, $agent));
        $w = DB::first('SELECT * FROM wallets WHERE id = ?', [(int) $w['id']]);
        $eligibility = self::eligibility($agent, $w);
        $opened = Dates::dayOf((string) $w['created_at']);
        $from = max($opened, Dates::addDays(Dates::today(), -89));
        $credits = [];
        foreach (DB::all("SELECT created_at, amount, type FROM wallet_transactions WHERE wallet_id = ? AND type IN ('commission_available', 'commission_reinstatement', 'commission_reversal') AND created_at >= ?",
            [(int) $w['id'], Dates::dayBoundUtc($from)]) as $t) {
            $d = Dates::dayOf((string) $t['created_at']);
            $credits[$d] = ($credits[$d] ?? 0) + ($t['type'] === 'commission_reversal' ? -1 : 1) * (float) $t['amount'];
        }
        $pending = [];
        foreach (DB::all("SELECT earned_at, amount - reversed_amount AS amt FROM commissions WHERE source_type = 'sales_agent' AND beneficiary_user_id = ? AND status = 'pending' AND earned_at >= ?",
            [$agent, Dates::dayBoundUtc($from)]) as $c) {
            $d = Dates::dayOf((string) $c['earned_at']);
            $pending[$d] = ($pending[$d] ?? 0) + (float) $c['amt'];
        }
        $series = [];
        for ($d = $from; $d <= Dates::today(); $d = Dates::addDays($d, 1)) {
            $series[] = ['label' => gmdate('d M', strtotime($d . ' UTC')), 'credited' => round($credits[$d] ?? 0, 2), 'pending' => round($pending[$d] ?? 0, 2)];
        }
        $profile = DB::first('SELECT * FROM sales_agent_profiles WHERE user_id = ?', [$agent]) ?? [];
        return [
            'openedAt' => AuthService::iso($w['created_at']),
            'available' => (float) $w['available_balance'],
            'pending' => (float) $w['pending_balance'],
            'lifetime' => (float) Money::add(Money::sub(Money::of($w['lifetime_earned']), Money::of($w['lifetime_reversed'])), Money::of($w['pending_balance'])),
            'paid' => (float) $w['lifetime_paid'],
            'processing' => (float) $w['reserved_balance'],
            'owed' => (float) $w['amount_owed'],
            'status' => $w['status'],
            'minimumPayout' => (float) PayoutService::minAmount(),
            'eligible' => $eligibility['eligible'],
            'eligibility' => $eligibility['message'],
            'methods' => self::methods($profile),
            'series' => $series,
            'transactions' => array_slice(self::entries($agent, $w), 0, 50),
        ];
    }

    /** @return list<array{id: string, label: string, detail: string, eta: string}> the agent's registered payout account */
    private static function methods(array $profile): array
    {
        if (empty($profile['payout_method']) || empty($profile['payout_account'])) {
            return [];
        }
        $m = $profile['payout_method'];
        return [[
            'id' => self::METHOD[$m] ?? $m,
            'label' => AffiliateService::PAYOUT_METHODS[$m] ?? $m,
            'detail' => trim(($profile['payout_bank'] ? $profile['payout_bank'] . ' ' : '') . AffiliateService::maskAccount($profile['payout_account'])),
            'eta' => PayoutService::PROCESSING_TIME[$m] ?? '',
        ]];
    }

    /** @return array{eligible: bool, message: string} */
    private static function eligibility(int $agent, array $w): array
    {
        $u = DB::first('SELECT u.status, p.payout_method, p.payout_account FROM users u LEFT JOIN sales_agent_profiles p ON p.user_id = u.id WHERE u.id = ?', [$agent]) ?? [];
        $available = Money::of($w['available_balance']);
        $min = PayoutService::minAmount();
        $msg = match (true) {
            ($u['status'] ?? '') !== 'active' => 'Only active sales agents can request payouts.',
            $w['status'] === 'on_hold' => 'Your wallet is on hold — contact TST before requesting a payout.',
            $w['status'] === 'closed' => 'Your wallet is closed.',
            empty($u['payout_method']) || empty($u['payout_account']) => 'Add your payout details first — ask TST to update your payout account.',
            Money::cmp($available, $min) < 0 => 'You need at least PKR ' . number_format((float) $min) . ' available to request a payout.',
            default => null,
        };
        return $msg === null
            ? ['eligible' => true, 'message' => 'You can withdraw up to PKR ' . number_format((float) Money::min($available, PayoutService::maxAmount())) . '.']
            : ['eligible' => false, 'message' => $msg];
    }

    // ------------------------------------------------------------------ ledger

    /**
     * Every wallet entry (newest first) plus commissions still pending (not credited yet).
     * @return list<array<string, mixed>> WalletTxn
     */
    private static function entries(int $agent, array $w): array
    {
        $rows = DB::all(
            'SELECT t.*, c.order_id, o.order_number, s.full_name AS student_name, co.title AS course_title, p.status AS payout_status, p.method AS payout_method, p.account_masked
               FROM wallet_transactions t LEFT JOIN commissions c ON c.id = t.commission_id LEFT JOIN orders o ON o.id = c.order_id
               LEFT JOIN students s ON s.id = c.student_id LEFT JOIN courses co ON co.id = c.course_id LEFT JOIN payout_requests p ON p.id = t.payout_id
              WHERE t.wallet_id = ? ORDER BY t.id DESC',
            [(int) $w['id']],
        );
        $out = [];
        foreach ($rows as $t) {
            $amount = (float) $t['amount'] * ($t['direction'] === 'credit' ? 1 : -1);
            $who = trim(($t['student_name'] ?? '') . ($t['course_title'] ? " · {$t['course_title']}" : ''));
            [$type, $desc, $detail, $status, $ref] = match ($t['type']) {
                'commission_available', 'commission_reinstatement' => ['commission', 'Commission · ' . $t['order_number'], $who ?: null, 'completed', $t['order_number']],
                'commission_reversal' => ['refund', 'Refund · ' . $t['order_number'] . ' — commission reversed', $who ?: null, 'completed', $t['order_number']],
                'manual_adjustment' => ['adjustment', 'Adjustment — ' . $t['reason'], null, 'completed', WalletService::txNumber((int) $t['id'])],
                'payout' => ['payout', 'Payout to ' . (AffiliateService::PAYOUT_METHODS[$t['payout_method']] ?? 'your account') . ($t['account_masked'] ? " ({$t['account_masked']})" : ''),
                    PayoutService::number((int) $t['payout_id']), self::payoutTxStatus((string) $t['payout_status']), PayoutService::number((int) $t['payout_id'])],
                'payout_reversal' => ['payout', 'Payout ' . PayoutService::number((int) $t['payout_id']) . ' returned to your wallet', ucfirst((string) $t['payout_status']), 'completed', PayoutService::number((int) $t['payout_id'])],
                default => ['adjustment', (string) $t['description'], null, 'completed', null],
            };
            $out[] = [
                'id' => WalletService::txNumber((int) $t['id']),
                'type' => $type,
                'description' => $desc,
                'detail' => $detail,
                'amount' => round($amount, 2),
                'balance' => (float) $t['balance_after'],
                'status' => $status,
                'date' => AuthService::iso($t['created_at']),
                'commissionId' => $t['commission_id'] ? CommissionService::number((int) $t['commission_id']) : null,
                'reference' => $ref,
                'previousBalance' => (float) $t['balance_before'],
            ];
        }
        // Commissions still in their pending period: shown, but not in the balance yet.
        foreach (DB::all(
            "SELECT c.id, c.amount - c.reversed_amount AS amt, c.earned_at, c.validation_ends_at, o.order_number, s.full_name AS student_name, co.title AS course_title
               FROM commissions c JOIN orders o ON o.id = c.order_id LEFT JOIN students s ON s.id = c.student_id LEFT JOIN courses co ON co.id = c.course_id
              WHERE c.source_type = 'sales_agent' AND c.beneficiary_user_id = ? AND c.status = 'pending' ORDER BY c.earned_at DESC",
            [$agent],
        ) as $c) {
            $out[] = [
                'id' => CommissionService::number((int) $c['id']),
                'type' => 'commission',
                'description' => 'Commission · ' . $c['order_number'],
                'detail' => trim("{$c['student_name']} · {$c['course_title']}") . ' · available ' . gmdate('d M Y', strtotime((string) $c['validation_ends_at'] . ' UTC')),
                'amount' => (float) $c['amt'],
                'balance' => null,
                'status' => 'pending',
                'date' => AuthService::iso($c['earned_at']),
                'commissionId' => CommissionService::number((int) $c['id']),
                'reference' => $c['order_number'],
                'previousBalance' => null,
            ];
        }
        usort($out, static fn ($a, $b) => strcmp((string) $b['date'], (string) $a['date']));
        return $out;
    }

    private static function payoutTxStatus(string $status): string
    {
        return match ($status) {
            'paid' => 'completed',
            'processing' => 'processing',
            'rejected', 'cancelled', 'failed' => 'rejected',
            default => 'pending',
        };
    }

    /** GET /api/sales/transactions */
    public static function ledger(Request $request): array
    {
        $agent = SalesService::agentId($request);
        CommissionService::releaseDue($request);
        $w = DB::transaction(fn () => WalletService::getOrCreateSalesWallet($request, $agent));
        $w = DB::first('SELECT * FROM wallets WHERE id = ?', [(int) $w['id']]);
        [$from, $to] = SalesService::listRange($request);
        $type = (string) $request->query('type', 'all');
        $status = (string) $request->query('status', 'all');
        $q = mb_strtolower(trim((string) $request->query('q', '')));
        $all = array_values(array_filter(self::entries($agent, $w), static function ($t) use ($from, $to, $type, $status, $q) {
            $at = gmdate('Y-m-d H:i:s', strtotime((string) $t['date']));
            if ($from !== null && ($at < $from || $at > $to)) {
                return false;
            }
            if ($type !== 'all' && $t['type'] !== $type) {
                return false;
            }
            if ($status !== 'all' && $t['status'] !== $status) {
                return false;
            }
            return $q === '' || str_contains(mb_strtolower($t['id']), $q) || str_contains(mb_strtolower((string) $t['reference']), $q)
                || str_contains(mb_strtolower($t['description']), $q) || str_contains(mb_strtolower((string) $t['detail']), $q);
        }));
        $counted = array_filter($all, static fn ($t) => $t['balance'] !== null);
        ['page' => $page, 'per' => $per] = SalesService::paging($request);
        $page = min($page, max(1, (int) ceil(count($all) / $per)));
        return [
            'kpis' => [
                'balance' => (float) $w['available_balance'],
                'moneyIn' => round(array_sum(array_map(static fn ($t) => max(0, $t['amount']), $counted)), 2),
                'moneyOut' => round(abs(array_sum(array_map(static fn ($t) => min(0, $t['amount']), $counted))), 2),
                'notCredited' => round(array_sum(array_map(static fn ($t) => $t['status'] === 'pending' && $t['balance'] === null ? $t['amount'] : 0, $all)), 2),
            ],
            'total' => count($all),
            'rows' => array_slice($all, ($page - 1) * $per, $per),
            'all' => array_slice($all, 0, 1000),
        ];
    }

    /** GET /api/sales/transactions/{WTX-… | COM-…} */
    public static function ledgerEntry(Request $request, string $id): array
    {
        $agent = SalesService::agentId($request);
        $w = DB::transaction(fn () => WalletService::getOrCreateSalesWallet($request, $agent));
        foreach (self::entries($agent, $w) as $t) {
            if (strcasecmp($t['id'], trim($id)) === 0) {
                return $t;
            }
        }
        throw HttpException::notFound('Transaction not found.');
    }

    // ------------------------------------------------------------------ payouts

    /** GET /api/sales/payouts */
    public static function payouts(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $w = DB::transaction(fn () => WalletService::getOrCreateSalesWallet($request, $agent));
        $w = DB::first('SELECT * FROM wallets WHERE id = ?', [(int) $w['id']]);
        $rows = array_map([self::class, 'payoutRow'], DB::all("SELECT * FROM payout_requests WHERE wallet_id = ? AND owner_type = 'sales_agent' ORDER BY requested_at DESC, id DESC", [(int) $w['id']]));
        $sum = static fn (string $s) => array_values(array_filter($rows, static fn ($r) => $r['status'] === $s));
        $paid = $sum('completed');
        $e = self::eligibility($agent, $w);
        return [
            'kpis' => [
                'available' => (float) $w['available_balance'],
                'pending' => round(array_sum(array_column($sum('pending'), 'amount')), 2), 'pendingCount' => count($sum('pending')),
                'processing' => round(array_sum(array_column($sum('processing'), 'amount')), 2), 'processingCount' => count($sum('processing')),
                'paid' => round(array_sum(array_column($paid, 'amount')), 2), 'paidCount' => count($paid),
                'lastPaidAt' => $paid[0]['processedAt'] ?? null,
            ],
            'rows' => $rows,
            'eligible' => $e['eligible'],
            'eligibility' => $e['message'],
        ];
    }

    /** @param array<string, mixed> $p payout_requests row → PayoutRow */
    private static function payoutRow(array $p): array
    {
        $status = match ($p['status']) {
            'processing' => 'processing',
            'paid' => 'completed',
            'rejected', 'cancelled', 'failed' => 'rejected',
            default => 'pending',
        };
        $details = json_decode((string) ($p['account_details'] ?? ''), true) ?: [];
        return [
            'id' => PayoutService::number((int) $p['id']),
            'amount' => (float) $p['amount'],
            'method' => self::METHOD[$p['method']] ?? $p['method'],
            'methodLabel' => AffiliateService::PAYOUT_METHODS[$p['method']] ?? $p['method'],
            'methodDetail' => trim((($details['bank'] ?? '') ? $details['bank'] . ' ' : '') . (string) $p['account_masked']),
            'eta' => PayoutService::PROCESSING_TIME[$p['method']] ?? '',
            'requestedAt' => AuthService::iso($p['requested_at']),
            'processedAt' => AuthService::iso($p['paid_at'] ?? $p['rejected_at'] ?? $p['cancelled_at'] ?? $p['failed_at'] ?? null),
            'status' => $status,
            'note' => (string) ($p['notes'] ?? ''),
            'reason' => $p['rejection_reason'] ?? ($p['cancel_reason'] ?? $p['failure_reason']),
            'reference' => $p['transaction_reference'],
            'stage' => $p['status'],
        ];
    }

    /** GET /api/sales/payouts/{PAY-…} */
    public static function payout(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        $id = PayoutService::idFrom($public) ?? 0;
        $p = DB::first("SELECT * FROM payout_requests WHERE id = ? AND owner_type = 'sales_agent' AND user_id = ?", [$id, $agent]);
        if (!$p) {
            throw HttpException::notFound('Payout not found.');
        }
        $row = self::payoutRow($p);
        $t = [];
        $add = static function (?string $at, string $title, ?string $detail, string $tone, bool $upcoming = false) use (&$t, $row): void {
            $t[] = ['id' => $row['id'] . '-' . count($t), 'at' => $at ?? AuthService::iso(DB::now()), 'title' => $title, 'detail' => $detail, 'tone' => $tone, 'upcoming' => $upcoming];
        };
        $add(AuthService::iso($p['requested_at']), 'Payout requested', SalesService::pkr($p['amount']) . " to {$row['methodLabel']} ({$row['methodDetail']})" . ($row['note'] ? " · {$row['note']}" : ''), 'default');
        if ($p['reviewed_at']) {
            $add(AuthService::iso($p['reviewed_at']), 'Under review', 'Details being checked by the finance team', 'default');
        }
        if ($p['approved_at']) {
            $add(AuthService::iso($p['approved_at']), 'Approved', 'Details checked by the finance team', 'success');
        }
        if ($p['processed_at']) {
            $add(AuthService::iso($p['processed_at']), 'Being sent', "{$row['methodLabel']} · {$row['eta']}", 'default');
        }
        if ($p['paid_at']) {
            $add(AuthService::iso($p['paid_at']), 'Paid', "Sent to {$row['methodDetail']}" . ($p['transaction_reference'] ? " · ref {$p['transaction_reference']}" : ''), 'success');
        }
        foreach (['rejected' => 'Rejected', 'cancelled' => 'Cancelled', 'failed' => 'Payment failed'] as $k => $label) {
            if ($p["{$k}_at"]) {
                $add(AuthService::iso($p["{$k}_at"]), $label, $row['reason'], 'danger');
                $add(AuthService::iso($p["{$k}_at"]), 'Returned to your wallet', SalesService::pkr($p['amount']) . ' is available again', 'default');
            }
        }
        $next = match ($p['status']) {
            'pending' => ['Under review', 'Usually within a working day'], 'under_review' => ['Approval', 'Finance checks your details'],
            'approved' => ['Being sent', "{$row['methodLabel']} · {$row['eta']}"], 'processing' => ['Paid', "{$row['methodLabel']} · {$row['eta']}"], default => null,
        };
        $done = array_values($t);
        usort($done, static fn ($a, $b) => strcmp((string) $a['at'], (string) $b['at']));
        if ($next) {
            $done[] = ['id' => $row['id'] . '-next', 'at' => AuthService::iso(DB::now()), 'title' => $next[0], 'detail' => $next[1], 'tone' => 'warning', 'upcoming' => true];
        }
        return ['row' => $row, 'timeline' => $done, 'commissions' => ['count' => 0, 'amount' => 0], 'charges' => 0, 'canCancel' => $p['status'] === 'pending'];
    }

    /** POST /api/sales/payouts {amount, method?, note?, idempotencyKey?} — through PayoutService (reserve, no overspending). */
    public static function requestPayout(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $method = $request->str('method');
        $profile = DB::first('SELECT payout_method FROM sales_agent_profiles WHERE user_id = ?', [$agent]) ?? [];
        if ($method !== '' && $profile && $profile['payout_method'] && (self::METHOD[$profile['payout_method']] ?? '') !== $method) {
            throw HttpException::validation(['method' => 'Payouts go to your registered payout account.'], 'Payouts go to your registered payout account.');
        }
        if (mb_strlen($request->str('note')) > 140) {
            throw HttpException::validation(['note' => 'Keep the note under 140 characters.'], 'Keep the note under 140 characters.');
        }
        $r = PayoutService::requestForSalesAgent($request);
        $p = DB::first('SELECT * FROM payout_requests WHERE id = ?', [$r['id']]);
        $row = self::payoutRow($p);
        return ['id' => $row['id'], 'amount' => $row['amount'], 'method' => ['label' => $row['methodLabel'], 'detail' => $row['methodDetail'], 'eta' => $row['eta']],
            'eta' => $row['eta'], 'duplicate' => $r['duplicate']];
    }

    /** POST /api/sales/payouts/{id}/cancel — only while the request is still pending. */
    public static function cancelPayout(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        PayoutService::cancel($request, $public, ['salesUserId' => $agent]);
        $p = DB::first('SELECT id, amount FROM payout_requests WHERE id = ?', [PayoutService::idFrom($public) ?? 0]);
        return ['id' => PayoutService::number((int) $p['id']), 'amount' => (float) $p['amount']];
    }

    // ------------------------------------------------------------------ profile

    /** GET /api/sales/profile — the agent's Team account, agent profile, lifetime figures and sessions. */
    public static function profile(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $u = DB::first(
            'SELECT u.*, d.name AS department_name, p.agent_code, p.region, p.commission_rate, m.full_name AS manager_name, m.job_title AS manager_title
               FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN sales_agent_profiles p ON p.user_id = u.id
               LEFT JOIN users m ON m.id = p.manager_user_id WHERE u.id = ?',
            [$agent],
        );
        $life = DB::first(
            "SELECT COUNT(*) AS n, COALESCE(SUM(o.total - o.amount_refunded), 0) AS revenue FROM orders o JOIN sales_orders so ON so.order_id = o.id
              WHERE so.sales_agent_id = ? AND o.status IN ('confirmed', 'completed')",
            [$agent],
        ) ?? [];
        $customers = (int) DB::value("SELECT COUNT(DISTINCT student_id) FROM sales_leads WHERE sales_agent_id = ? AND status = 'converted' AND deleted_at IS NULL", [$agent]);
        $perf = SalesInsightsService::performance($request, $agent, '30d');
        $dash = SalesInsightsService::dashboard($request, '30d');
        $security = AccountService::security($request);
        return [
            'agent' => [
                'name' => $u['full_name'],
                'agentId' => (string) $u['agent_code'],
                'phone' => (string) $u['phone'],
                'email' => $u['email'],
                'department' => (string) ($u['department_name'] ?? 'Sales'),
                'region' => (string) ($u['region'] ?? $u['city'] ?? ''),
                'manager' => $u['manager_name'] ? $u['manager_name'] . ($u['manager_title'] ? " ({$u['manager_title']})" : '') : '',
                'joinedAt' => AuthService::iso($u['created_at']),
                'status' => $u['status'] === 'active' ? 'active' : 'suspended',
                'photo' => TeamService::photoUrl($u),
            ],
            'sales' => [
                'commissionRate' => (float) SalesService::rateOf($agent),
                'monthlyTarget' => SalesInsightsService::target($agent, 'revenue', substr(Dates::today(), 0, 7)),
                'totalSales' => (float) $life['revenue'],
                'totalOrders' => (int) $life['n'],
                'totalCustomers' => $customers,
                'totalCommission' => SalesCommissionService::summary($agent)['earned'],
            ],
            'performance' => [
                'label' => $perf['range']['label'],
                'revenue' => $perf['kpis']['revenue'],
                'orders' => $perf['kpis']['orders'],
                'conversionRate' => $perf['kpis']['conversionRate'],
                'targetAchievement' => $dash['kpis']['targetAchievement'],
            ],
            'security' => ['passwordChangedAt' => $security['passwordChangedAt'], 'sessions' => $security['sessions']],
        ];
    }

    /** PUT /api/sales/profile {phone?, photo?} — the only fields an agent changes themselves. */
    public static function updateProfile(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $body = (array) $request->input();
        $sets = [];
        if (array_key_exists('phone', $body)) {
            $phone = trim($request->str('phone'));
            if (!preg_match('/^(\+92\s?3\d{2}\s?\d{7}|03\d{2}\s?\d{7})$/', $phone)) {
                throw HttpException::validation(['phone' => 'Enter a mobile number like 0300 1234567.'], 'Enter a mobile number like 0300 1234567.');
            }
            $sets['phone'] = $phone;
        }
        $old = null;
        if (array_key_exists('photo', $body)) {
            $photo = $request->input('photo');
            $old = DB::value('SELECT profile_photo FROM users WHERE id = ?', [$agent]);
            if ($photo === null || $photo === '') {
                $sets['profile_photo'] = null;
            } elseif (is_string($photo) && preg_match('/^data:image\/(png|jpe?g|webp);base64,/', $photo)) {
                if (strlen($photo) > 2_800_000) {
                    throw HttpException::validation(['photo' => 'That image is too large — keep it under 2 MB.'], 'That image is too large — keep it under 2 MB.');
                }
                $sets['profile_photo'] = PhotoStorage::storeDataUrl($photo);
            } else {
                throw HttpException::validation(['photo' => 'Use a PNG, JPG or WebP image.'], 'Use a PNG, JPG or WebP image.');
            }
        }
        if ($sets) {
            DB::query('UPDATE users SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?', [...array_values($sets), $agent]);
            if (array_key_exists('profile_photo', $sets) && $old) {
                PhotoStorage::delete((string) $old);
            }
            ActivityLogger::log($request, 'sales.profile_updated', 'Updated own sales agent profile (' . implode(', ', array_map(static fn ($k) => $k === 'profile_photo' ? 'photo' : $k, array_keys($sets))) . ')',
                $agent, ['fields' => array_keys($sets)], null, 'user');
        }
        return self::profile($request);
    }

    /**
     * POST /api/sales/profile/sessions/revoke {ids: [...] | "others"} — the shared account session
     * sign-out (AccountService), kept for the Sales Agent portal. Never the session in use.
     */
    public static function revokeSessions(Request $request): array
    {
        SalesService::agentId($request);
        return AccountService::revokeSessions($request);
    }
}
