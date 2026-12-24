<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Str;
use App\Middleware\PermissionMiddleware;
use App\Models\ActivityLog;

/**
 * Loyalty & Rewards for students — the only code that moves points.
 *
 * Earning (server-side, from real events, never from the browser):
 *   purchase    points per PKR 100 of an order's net paid amount (paid − refunded), at the rate in
 *               force when the order became fully paid; refunds / reversed payments take points back
 *   completion  when an enrollment is completed: the course's own loyalty points when set,
 *               otherwise the rule's fixed value (only while the rule is active at that time)
 *   welcome     once, when a learner creates their own account
 * Each event posts the difference between what it's worth now and what the ledger already holds
 * for it, under a deterministic unique `reference` (order_reward:{uuid}, completion:{uuid},
 * welcome:user:{id}, …), so repeated hooks, retries and reloads never post twice.
 *
 * Spending: a reward request moves points from the balance into reserved (`redeemed` debit);
 * completing it redeems them for good, rejecting / cancelling returns them (`returned` credit).
 * Staff may adjust points (reason + notes). Balances expire after `loyalty.expiry_months`
 * without activity (`expired` debit). Tier = lifetime points (earned − reversed + added).
 *
 * Every change locks the account row FOR UPDATE inside one transaction and appends to the
 * immutable ledger; no balance is ever written without its ledger row. Points are not cash:
 * this service never touches orders, payments, commissions, wallets or payouts.
 */
final class LoyaltyService
{
    public const TIERS = ['Bronze' => 0, 'Silver' => 1000, 'Gold' => 3000, 'Platinum' => 6000];

    /** key => [name, description, unit (per_100 | fixed), Admin min, Admin max] */
    public const RULES = [
        'purchase' => ['Course purchase', 'Points for every PKR 100 a student pays for a course.', 'per_100', 0.5, 2],
        'completion' => ['Course completion', "When a student completes a course — the course's own loyalty points when set, otherwise this value.", 'fixed', 25, 300],
        'welcome' => ['Welcome bonus', 'Once, when a new student creates their account.', 'fixed', 0, 200],
    ];

    public const ADJUST_REASONS = ['Goodwill', 'Missing points', 'Correction', 'Promotion', 'Other'];
    public const CATEGORIES = ['discount', 'exam', 'materials', 'merchandise', 'course', 'session'];
    public const REDEMPTION_STATUSES = ['pending', 'approved', 'completed', 'rejected', 'cancelled'];
    /** Ledger types → the activity type the screens show. */
    public const TYPES = ['earned', 'redeemed', 'adjusted', 'reversed', 'returned', 'expired'];
    public const SOURCES = ['purchase', 'completion', 'welcome', 'adjustment', 'redemption', 'expiry'];

    private const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    public static function txNumber(int $id): string
    {
        return sprintf('LTX-%06d', $id);
    }

    public static function rewardNumber(int $id): string
    {
        return sprintf('LR-%03d', $id);
    }

    public static function redemptionNumber(int $id): string
    {
        return sprintf('RDM-%05d', $id);
    }

    public static function tierFor(int $lifetime): string
    {
        $tier = 'Bronze';
        foreach (self::TIERS as $name => $at) {
            if ($lifetime >= $at) {
                $tier = $name;
            }
        }
        return $tier;
    }

    private static function tierRank(string $tier): int
    {
        return (int) array_search($tier, array_keys(self::TIERS), true);
    }

    private static function pts(int $n): string
    {
        return number_format($n) . ' ' . (abs($n) === 1 ? 'point' : 'points');
    }

    private static function isSuperAdmin(Request $request): bool
    {
        return ($request->user['role_slug'] ?? '') === 'super_admin';
    }

    private static function idFrom(string $public, string $prefix): ?int
    {
        return preg_match('/^' . $prefix . '-(\d{1,12})$/i', trim($public), $m) ? (int) $m[1] : null;
    }

    /** Activity log entry for an event that may have no staff actor (engine, learner). Never contains staff notes. */
    private static function sysLog(?int $actor, string $action, string $text, ?int $targetId, ?array $meta, ?Request $request, string $targetType = 'loyalty_account'): void
    {
        ActivityLog::insert($actor, $action, 'loyalty', $text, $targetId === null ? null : $targetType, $targetId, $meta, $request?->ip(), $request?->userAgent());
    }

    // ------------------------------------------------------------------ accounts

    /** Opens the loyalty account of a learner's login (idempotent). Used wherever a student account is created. */
    public static function openAccount(int $userId): int
    {
        DB::query('INSERT IGNORE INTO loyalty_accounts (uuid, user_id) VALUES (?, ?)', [Str::uuid(), $userId]);
        return (int) DB::value('SELECT id FROM loyalty_accounts WHERE user_id = ?', [$userId]);
    }

    /** The account row locked FOR UPDATE (opened first if the student has none). Call inside a transaction. */
    private static function lockAccount(int $userId): array
    {
        $a = DB::first('SELECT * FROM loyalty_accounts WHERE user_id = ? FOR UPDATE', [$userId]);
        if (!$a) {
            self::openAccount($userId);
            $a = DB::first('SELECT * FROM loyalty_accounts WHERE user_id = ? FOR UPDATE', [$userId]);
        }
        return $a;
    }

    // ------------------------------------------------------------------ the one way points move

    /**
     * Appends one ledger row and updates the locked account to match. Returns the row id, or
     * null when the reference was already posted (a repeat — nothing changes).
     *
     * @param array{type: string, points: int, source: string, reference: string, description: string,
     *              reference_type?: ?string, reference_id?: ?int, reward_id?: ?int, redemption_id?: ?int,
     *              reason?: ?string, notes?: ?string} $tx
     */
    private static function post(Request $request, array &$a, array $tx, ?int $actor): ?int
    {
        if (DB::value('SELECT 1 FROM loyalty_transactions WHERE reference = ?', [$tx['reference']])) {
            return null;
        }
        $points = (int) $tx['points'];
        if ($points === 0) {
            return null;
        }
        $type = $tx['type'];
        $before = (int) $a['points_balance'];
        $after = $before + $points;
        if ($after < 0) {
            throw new \RuntimeException('Loyalty points can never go below zero.');
        }
        $reserved = (int) $a['reserved_points'];
        $lifetime = (int) $a['lifetime_points'];
        $expired = (int) $a['lifetime_expired'];
        match ($type) {
            'earned' => $lifetime += $points,
            'reversed' => $lifetime = max(0, $lifetime + $points),
            'adjusted' => $lifetime += max(0, $points),          // added points count towards the tier; removed points don't lower it
            'redeemed' => $reserved -= $points,                  // debit → reserved until completed / returned
            'returned' => $reserved -= $points,
            'expired' => $expired -= $points,
            default => throw new \InvalidArgumentException("Unknown loyalty transaction type {$type}."),
        };
        if ($reserved < 0) {
            throw new \RuntimeException('More points returned than reserved.');
        }
        $tier = self::tierFor($lifetime);
        $now = DB::now();
        DB::query(
            'INSERT INTO loyalty_transactions (uuid, loyalty_account_id, user_id, type, direction, points, balance_before, balance_after, source,
                    loyalty_reward_id, redemption_id, reference_type, reference_id, reference, description, reason, notes, created_at, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [Str::uuid(), (int) $a['id'], (int) $a['user_id'], $type, $points > 0 ? 'credit' : 'debit', $points, $before, $after, $tx['source'],
                $tx['reward_id'] ?? null, $tx['redemption_id'] ?? null, $tx['reference_type'] ?? null, $tx['reference_id'] ?? null, $tx['reference'],
                mb_substr($tx['description'], 0, 255), $tx['reason'] ?? null, $tx['notes'] ?? null, $now, $actor],
        );
        $id = DB::lastId();
        $activity = $type === 'expired' ? $a['last_activity_at'] : $now;
        DB::query(
            'UPDATE loyalty_accounts SET points_balance = ?, reserved_points = ?, lifetime_points = ?, lifetime_expired = ?, tier = ?, last_activity_at = ? WHERE id = ?',
            [$after, $reserved, $lifetime, $expired, $tier, $activity, (int) $a['id']],
        );
        if ($type === 'earned') {
            NotificationService::loyaltyEarned((int) $a['user_id'], $points, $tx['description'], $id);
        }
        if ($tier !== $a['tier']) {
            self::sysLog($actor, 'loyalty.tier_changed', "Loyalty tier {$a['tier']} → {$tier}", (int) $a['id'], ['from' => $a['tier'], 'to' => $tier], $request);
        }
        $a = array_merge($a, ['points_balance' => $after, 'reserved_points' => $reserved, 'lifetime_points' => $lifetime, 'lifetime_expired' => $expired, 'tier' => $tier, 'last_activity_at' => $activity]);
        return $id;
    }

    /** Points a rule gives at a moment (0 while paused or before the programme started). */
    public static function ruleValue(string $key, string $at): string
    {
        $r = DB::first('SELECT value, active FROM loyalty_earning_rules WHERE rule_key = ? AND effective_from <= ? ORDER BY effective_from DESC, id DESC LIMIT 1', [$key, $at]);
        return $r && (int) $r['active'] === 1 ? (string) $r['value'] : '0';
    }

    /**
     * Brings one source event's points in line with what it's worth now (earn the rest, or take
     * back what it no longer earns). Taking back never goes below a zero balance: points already
     * spent are not recovered (logged as loyalty.reversal_shortfall).
     */
    private static function syncSource(Request $request, int $userId, string $source, string $refType, int $refId, string $refKey, int $target, string $earnText, string $reverseText): void
    {
        $held = (int) DB::value(
            'SELECT COALESCE(SUM(points), 0) FROM loyalty_transactions WHERE reference_type = ? AND reference_id = ? AND source = ?',
            [$refType, $refId, $source],
        );
        if ($target === $held) {
            return;
        }
        $a = self::lockAccount($userId);
        // Re-read under the lock: a concurrent sync may have posted in the meantime.
        $held = (int) DB::value('SELECT COALESCE(SUM(points), 0) FROM loyalty_transactions WHERE reference_type = ? AND reference_id = ? AND source = ?', [$refType, $refId, $source]);
        $delta = $target - $held;
        if ($delta === 0) {
            return;
        }
        $n = (int) DB::value('SELECT COUNT(*) FROM loyalty_transactions WHERE reference_type = ? AND reference_id = ? AND source = ?', [$refType, $refId, $source]);
        if ($delta > 0) {
            self::post($request, $a, [
                'type' => 'earned', 'points' => $delta, 'source' => $source, 'reference_type' => $refType, 'reference_id' => $refId,
                'reference' => $n === 0 ? $refKey : "{$refKey}:{$n}", 'description' => $earnText,
            ], null);
            return;
        }
        $take = min(-$delta, (int) $a['points_balance']);
        if ($take < -$delta) {
            self::sysLog(null, 'loyalty.reversal_shortfall', "{$reverseText}: " . self::pts(-$delta - $take) . ' already spent, not recovered', (int) $a['id'],
                ['source' => $source, 'reference' => $refKey, 'shortfall' => -$delta - $take], $request);
        }
        if ($take > 0) {
            self::post($request, $a, [
                'type' => 'reversed', 'points' => -$take, 'source' => $source, 'reference_type' => $refType, 'reference_id' => $refId,
                'reference' => "{$refKey}:reversal:{$n}", 'description' => $reverseText,
            ], null);
        }
    }

    /** OrderService hook (same transaction as the payment / refund): purchase points for one order. */
    public static function syncOrder(Request $request, int $orderId): void
    {
        $o = DB::first(
            'SELECT o.id, o.uuid, o.order_number, o.payment_status, o.amount_paid, o.amount_refunded, o.confirmed_at, o.created_at, s.user_id
               FROM orders o JOIN students s ON s.id = o.student_id WHERE o.id = ?',
            [$orderId],
        );
        if (!$o || !$o['user_id']) {
            return; // offline student records (no login) have no loyalty account
        }
        $target = 0;
        if (in_array($o['payment_status'], ['paid', 'partially_refunded'], true)) {
            $net = bcsub((string) $o['amount_paid'], (string) $o['amount_refunded'], 2);
            $rate = self::ruleValue('purchase', (string) ($o['confirmed_at'] ?? $o['created_at']));
            $target = max(0, (int) bcdiv(bcmul($net, $rate, 4), '100', 0));
        }
        self::syncSource($request, (int) $o['user_id'], 'purchase', 'order', (int) $o['id'], "order_reward:{$o['uuid']}", $target,
            "Course purchase {$o['order_number']}", "Purchase {$o['order_number']} refunded — points taken back");
    }

    /** EnrollmentService hook: completion points for one enrollment. */
    public static function syncEnrollment(Request $request, int $enrollmentId): void
    {
        $e = DB::first(
            'SELECT e.id, e.uuid, e.enrollment_code, e.status, e.completed_at, c.title, c.loyalty_points, s.user_id
               FROM enrollments e JOIN courses c ON c.id = e.course_id JOIN students s ON s.id = e.student_id WHERE e.id = ?',
            [$enrollmentId],
        );
        if (!$e || !$e['user_id']) {
            return;
        }
        $target = 0;
        if ($e['status'] === 'completed' && $e['completed_at']) {
            $rule = self::ruleValue('completion', (string) $e['completed_at']);
            if (bccomp($rule, '0', 2) > 0) {
                $target = $e['loyalty_points'] !== null ? (int) $e['loyalty_points'] : (int) $rule;
            }
        }
        self::syncSource($request, (int) $e['user_id'], 'completion', 'enrollment', (int) $e['id'], "completion:{$e['uuid']}", $target,
            "Completed {$e['title']}", "Completion of {$e['title']} undone — points taken back");
    }

    /** AuthService hook (self-registration, same transaction): the welcome bonus, once per learner. */
    public static function welcome(Request $request, int $userId): void
    {
        $points = (int) self::ruleValue('welcome', DB::now());
        if ($points <= 0) {
            return;
        }
        $a = self::lockAccount($userId);
        self::post($request, $a, [
            'type' => 'earned', 'points' => $points, 'source' => 'welcome', 'reference_type' => 'user', 'reference_id' => $userId,
            'reference' => "welcome:user:{$userId}", 'description' => 'Welcome bonus for joining',
        ], null);
    }

    /** migrate.php --seed: opens missing accounts and recomputes tiers (idempotent; awards nothing). Returns tiers corrected. */
    public static function syncAll(): int
    {
        DB::query('INSERT IGNORE INTO loyalty_accounts (uuid, user_id) SELECT UUID(), s.user_id FROM students s WHERE s.user_id IS NOT NULL');
        $fixed = 0;
        foreach (DB::all('SELECT id, lifetime_points, tier FROM loyalty_accounts') as $a) {
            $tier = self::tierFor((int) $a['lifetime_points']);
            if ($tier !== $a['tier']) {
                DB::query('UPDATE loyalty_accounts SET tier = ? WHERE id = ?', [$tier, (int) $a['id']]);
                $fixed++;
            }
        }
        return $fixed;
    }

    // ------------------------------------------------------------------ expiry

    /**
     * Expires the whole spendable balance of accounts with no loyalty activity for
     * `loyalty.expiry_months` (CLI: php api/database/expire-loyalty.php). Reserved points in open
     * redemptions are not touched. Idempotent: the reference carries the inactivity date.
     * @return array{accounts: int, points: int}
     */
    public static function expireInactive(?Request $request = null): array
    {
        $request ??= Request::capture();
        $months = (int) Config::get('app.loyalty.expiry_months', 24);
        $cutoff = gmdate('Y-m-d H:i:s', (int) strtotime("-{$months} months"));
        $count = 0;
        $total = 0;
        foreach (DB::all('SELECT id FROM loyalty_accounts WHERE points_balance > 0 AND last_activity_at IS NOT NULL AND last_activity_at < ?', [$cutoff]) as $row) {
            DB::transaction(function () use ($request, $row, $cutoff, $months, &$count, &$total): void {
                $a = DB::first('SELECT * FROM loyalty_accounts WHERE id = ? FOR UPDATE', [(int) $row['id']]);
                if (!$a || (int) $a['points_balance'] <= 0 || !$a['last_activity_at'] || $a['last_activity_at'] >= $cutoff) {
                    return;
                }
                $points = (int) $a['points_balance'];
                $id = self::post($request, $a, [
                    'type' => 'expired', 'points' => -$points, 'source' => 'expiry', 'reference_type' => 'account', 'reference_id' => (int) $a['id'],
                    'reference' => "expiry:{$a['uuid']}:" . str_replace([' ', ':'], ['T', ''], (string) $a['last_activity_at']),
                    'description' => "Points expired after {$months} months without activity",
                ], null);
                if ($id) {
                    $count++;
                    $total += $points;
                }
            });
        }
        if ($count) {
            self::sysLog(null, 'loyalty.points_expired', "{$count} loyalty balance(s) expired — " . self::pts($total), null, ['accounts' => $count, 'points' => $total], $request);
        }
        return ['accounts' => $count, 'points' => $total];
    }

    // ------------------------------------------------------------------ manual adjustments

    /** POST /api/loyalty/members/{student}/adjustments {direction, points, reason, notes, idempotencyKey?} (loyalty.adjust) */
    public static function adjust(Request $request, string $studentCode): array
    {
        $direction = $request->str('direction');
        $raw = $request->input('points');
        $points = is_int($raw) ? $raw : (is_string($raw) && preg_match('/^\d{1,9}$/', trim($raw)) ? (int) trim($raw) : 0);
        $reason = $request->str('reason');
        $notes = $request->str('notes');
        $key = strtolower($request->str('idempotencyKey'));
        $limit = (int) Config::get('app.loyalty.admin_adjust_limit', 1000);
        $errors = [];
        if (!in_array($direction, ['add', 'remove'], true)) {
            $errors['direction'] = 'Choose add or remove.';
        }
        if ($points < 1) {
            $errors['points'] = 'Enter a whole number of points.';
        } elseif (!self::isSuperAdmin($request) && $points > $limit) {
            $errors['points'] = 'Adjustments over ' . self::pts($limit) . ' need a Super Admin.';
        } elseif ($points > 1000000) {
            $errors['points'] = 'Enter at most 1,000,000 points.';
        }
        if (!in_array($reason, self::ADJUST_REASONS, true)) {
            $errors['reason'] = 'Choose a reason.';
        }
        if (mb_strlen($notes) < 5 || mb_strlen($notes) > 500) {
            $errors['notes'] = mb_strlen($notes) < 5 ? 'Add a short note (at least 5 characters).' : 'Keep the note under 500 characters.';
        }
        if ($key !== '' && !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $key)) {
            $errors['idempotencyKey'] = 'Invalid request key.';
        }
        $student = DB::first('SELECT id, student_code, full_name, user_id FROM students WHERE student_code = ? AND deleted_at IS NULL', [$studentCode]);
        if (!$student) {
            throw HttpException::notFound('Member not found.');
        }
        if (!$student['user_id']) {
            throw HttpException::validation(['member' => "{$student['full_name']} has no learner account, so no loyalty account."]);
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $actor = $request->userId() ?: null;
        return DB::transaction(function () use ($request, $student, $direction, $points, $reason, $notes, $key, $actor): array {
            $a = self::lockAccount((int) $student['user_id']);
            $reference = 'adjustment:' . ($key !== '' ? "{$a['uuid']}:{$key}" : Str::uuid());
            if ($existing = DB::value('SELECT id FROM loyalty_transactions WHERE reference = ?', [$reference])) {
                return ['transaction' => self::txRow((int) $existing), 'member' => self::memberSummary($a), 'duplicate' => true];
            }
            if ($direction === 'remove' && $points > (int) $a['points_balance']) {
                $msg = "{$student['full_name']} only has " . self::pts((int) $a['points_balance']) . ' available.';
                throw HttpException::validation(['points' => $msg], $msg);
            }
            $signed = $direction === 'add' ? $points : -$points;
            $id = self::post($request, $a, [
                'type' => 'adjusted', 'points' => $signed, 'source' => 'adjustment', 'reference_type' => 'adjustment', 'reference_id' => null,
                'reference' => $reference, 'description' => "{$reason} — {$notes}", 'reason' => $reason, 'notes' => $notes,
            ], $actor);
            ActivityLogger::log($request, 'loyalty.points_adjusted',
                ($signed > 0 ? 'Added ' : 'Removed ') . self::pts($points) . ($signed > 0 ? ' to ' : ' from ') . "{$student['full_name']} ({$student['student_code']}) — {$reason}",
                (int) $a['id'], ['points' => $signed, 'reason' => $reason, 'balanceAfter' => (int) $a['points_balance'], 'transaction' => self::txNumber((int) $id)], null, 'loyalty_account');
            return ['transaction' => self::txRow((int) $id), 'member' => self::memberSummary($a), 'duplicate' => false];
        });
    }

    // ------------------------------------------------------------------ earning rules

    /** GET /api/loyalty/rules */
    public static function rules(): array
    {
        $since = gmdate('Y-m-d H:i:s', time() - 30 * 86400);
        $out = [];
        foreach (self::RULES as $key => [$name, $description, $unit, $min, $max]) {
            $versions = DB::all(
                'SELECT r.*, u.full_name AS by_name FROM loyalty_earning_rules r LEFT JOIN users u ON u.id = r.created_by WHERE r.rule_key = ? ORDER BY r.effective_from DESC, r.id DESC',
                [$key],
            );
            $v = array_map(static fn ($r) => [
                'from' => AuthService::iso($r['effective_from']), 'value' => (float) $r['value'], 'active' => (int) $r['active'] === 1,
                'by' => $r['by_name'] ?? 'Super Admin', 'note' => $r['note'],
            ], $versions);
            $last = DB::first("SELECT COUNT(*) AS n, COALESCE(SUM(points), 0) AS p FROM loyalty_transactions WHERE type = 'earned' AND source = ? AND created_at >= ?", [$key, $since]) ?? [];
            $out[] = [
                'key' => $key, 'name' => $name, 'description' => $description, 'unit' => $unit, 'min' => $min, 'max' => $max,
                'current' => $v[0] ?? ['from' => null, 'value' => 0, 'active' => false, 'by' => '', 'note' => ''],
                'versions' => $v,
                'last30' => ['events' => (int) ($last['n'] ?? 0), 'points' => (int) ($last['p'] ?? 0)],
            ];
        }
        return $out;
    }

    /** PUT /api/loyalty/rules/{key} {value, active, note} (loyalty.edit) — adds a version in force from now. */
    public static function updateRule(Request $request, string $key): array
    {
        if (!isset(self::RULES[$key])) {
            throw HttpException::notFound('Rule not found.');
        }
        [$name, , $unit, $min, $max] = self::RULES[$key];
        $raw = $request->input('value');
        $value = is_numeric($raw) ? (float) $raw : null;
        $active = (bool) $request->input('active');
        $note = $request->str('note');
        $step = $unit === 'per_100' ? 0.1 : 1;
        $errors = [];
        if ($value === null || $value < 0 || abs($value / $step - round($value / $step)) > 1e-9) {
            $errors['value'] = $unit === 'per_100' ? 'Use steps of 0.1.' : 'Enter a whole number.';
        } elseif ($value > 100000) {
            $errors['value'] = 'Enter a smaller value.';
        } elseif ($active && !self::isSuperAdmin($request) && ($value < $min || $value > $max)) {
            $errors['value'] = "Admins can set {$min}–{$max}" . ($unit === 'per_100' ? ' points per PKR 100' : ' points') . '. More needs a Super Admin.';
        }
        if (mb_strlen($note) < 5 || mb_strlen($note) > 255) {
            $errors['note'] = mb_strlen($note) < 5 ? "Say why you're changing it (at least 5 characters)." : 'Keep the note under 255 characters.';
        }
        if (!$errors) {
            $cur = DB::first('SELECT value, active FROM loyalty_earning_rules WHERE rule_key = ? ORDER BY effective_from DESC, id DESC LIMIT 1', [$key]);
            if ($cur && abs((float) $cur['value'] - $value) < 1e-9 && (int) $cur['active'] === ($active ? 1 : 0)) {
                $errors['value'] = 'Nothing has changed.';
            }
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        DB::query('INSERT INTO loyalty_earning_rules (rule_key, value, active, effective_from, note, created_by) VALUES (?, ?, ?, ?, ?, ?)',
            [$key, number_format((float) $value, 2, '.', ''), $active ? 1 : 0, DB::now(), $note, $request->userId() ?: null]);
        ActivityLogger::log($request, 'loyalty.rule_changed', "{$name}: " . ($active ? rtrim(rtrim(number_format((float) $value, 2, '.', ''), '0'), '.') . ($unit === 'per_100' ? ' points per PKR 100' : ' points') : 'paused') . " — {$note}",
            null, ['rule' => $key, 'value' => $value, 'active' => $active]);
        foreach (self::rules() as $r) {
            if ($r['key'] === $key) {
                return $r;
            }
        }
        return [];
    }

    // ------------------------------------------------------------------ settings

    private static function settingsRow(): array
    {
        return DB::first('SELECT s.*, u.full_name AS by_name FROM loyalty_settings s LEFT JOIN users u ON u.id = s.updated_by WHERE s.id = 1')
            ?? ['min_balance' => 300, 'auto_approve_up_to' => 500, 'max_per_month' => 3, 'physical_needs_approval' => 1, 'updated_at' => null, 'by_name' => null];
    }

    private static function tierCounts(): array
    {
        $counts = array_fill_keys(array_keys(self::TIERS), 0);
        // Members = accounts of students that aren't deleted (same as the member list and KPIs).
        foreach (DB::all('SELECT a.tier, COUNT(*) AS n FROM loyalty_accounts a JOIN students s ON s.user_id = a.user_id WHERE s.deleted_at IS NULL GROUP BY a.tier') as $r) {
            $counts[$r['tier']] = (int) $r['n'];
        }
        return array_map(static fn ($name, $at) => ['name' => $name, 'at' => $at, 'members' => $counts[$name] ?? 0], array_keys(self::TIERS), self::TIERS);
    }

    /** GET /api/loyalty/settings */
    public static function settings(): array
    {
        $s = self::settingsRow();
        $adjust = (int) Config::get('app.loyalty.admin_adjust_limit', 1000);
        $reward = (int) Config::get('app.loyalty.admin_reward_limit', 5000);
        return [
            'settings' => [
                'minBalance' => (int) $s['min_balance'], 'autoApproveUpTo' => (int) $s['auto_approve_up_to'], 'maxPerMonth' => (int) $s['max_per_month'],
                'physicalNeedsApproval' => (int) $s['physical_needs_approval'] === 1,
                'updatedAt' => AuthService::iso($s['updated_at']), 'updatedBy' => $s['by_name'] ?? 'Programme launch',
            ],
            'locked' => [
                ['label' => 'Points expiry', 'value' => Config::get('app.loyalty.expiry_months', 24) . ' months', 'description' => 'Points expire after this long without any loyalty activity.'],
                ['label' => 'Point value', 'value' => 'PKR ' . Config::get('app.loyalty.point_value_pkr', '1') . ' per point', 'description' => 'Used to value the outstanding points balance. Points are never paid out as cash.'],
                ['label' => 'Manual adjustments', 'value' => 'Up to ' . self::pts($adjust), 'description' => 'Larger adjustments are made by a Super Admin.'],
                ['label' => 'Reward price limit', 'value' => 'Up to ' . self::pts($reward), 'description' => 'Pricier rewards are created by a Super Admin.'],
            ],
            'tiers' => self::tierCounts(),
        ];
    }

    /** PUT /api/loyalty/settings {minBalance, autoApproveUpTo, maxPerMonth, physicalNeedsApproval} (loyalty.edit) */
    public static function saveSettings(Request $request): array
    {
        $int = static function ($v): ?int {
            return is_int($v) ? $v : (is_string($v) && preg_match('/^\d{1,6}$/', $v) ? (int) $v : null);
        };
        $min = $int($request->input('minBalance'));
        $auto = $int($request->input('autoApproveUpTo'));
        $max = $int($request->input('maxPerMonth'));
        $errors = [];
        if ($min === null || $min > 1000) {
            $errors['minBalance'] = 'Enter 0–1,000 points.';
        }
        if ($auto === null || $auto > 2000) {
            $errors['autoApproveUpTo'] = 'Enter 0–2,000 points.';
        }
        if ($max === null || $max < 1 || $max > 10) {
            $errors['maxPerMonth'] = 'Enter 1–10 redemptions.';
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        DB::query('UPDATE loyalty_settings SET min_balance = ?, auto_approve_up_to = ?, max_per_month = ?, physical_needs_approval = ?, updated_by = ? WHERE id = 1',
            [$min, $auto, $max, $request->input('physicalNeedsApproval') ? 1 : 0, $request->userId() ?: null]);
        ActivityLogger::log($request, 'loyalty.settings_changed', 'Redemption settings updated', null,
            ['minBalance' => $min, 'autoApproveUpTo' => $auto, 'maxPerMonth' => $max, 'physicalNeedsApproval' => (bool) $request->input('physicalNeedsApproval')]);
        return self::settings();
    }

    // ------------------------------------------------------------------ rewards (catalogue)

    private const REWARD_STATS = "SELECT r.*, cu.full_name AS created_by_name,
            (SELECT COUNT(*) FROM loyalty_redemptions x WHERE x.loyalty_reward_id = r.id AND x.status IN ('approved','completed')) AS redeemed_n,
            (SELECT COALESCE(SUM(points), 0) FROM loyalty_redemptions x WHERE x.loyalty_reward_id = r.id AND x.status IN ('approved','completed')) AS redeemed_points,
            (SELECT COUNT(*) FROM loyalty_redemptions x WHERE x.loyalty_reward_id = r.id AND x.status = 'pending') AS pending_n,
            (SELECT COUNT(*) FROM loyalty_redemptions x WHERE x.loyalty_reward_id = r.id AND x.status IN ('pending','approved','completed')) AS used_n
          FROM loyalty_rewards r LEFT JOIN users cu ON cu.id = r.created_by";

    private static function rewardRow(array $r): array
    {
        return [
            'id' => self::rewardNumber((int) $r['id']),
            'name' => $r['name'],
            'description' => (string) $r['description'],
            'category' => $r['category'],
            'fulfilment' => $r['fulfilment'],
            'pointsRequired' => (int) $r['points_cost'],
            'valuePkr' => $r['value_pkr'] === null ? null : (float) $r['value_pkr'],
            'stock' => $r['stock'] === null ? null : (int) $r['stock'],
            'minTier' => $r['min_tier'],
            'limitPerMember' => $r['limit_per_member'] === null ? null : (int) $r['limit_per_member'],
            'status' => $r['status'],
            'createdAt' => AuthService::iso($r['created_at']),
            'updatedAt' => AuthService::iso($r['updated_at']),
            'createdBy' => $r['created_by_name'] ?? 'Super Admin',
            'redemptions' => (int) ($r['redeemed_n'] ?? 0),
            'pointsRedeemed' => (int) ($r['redeemed_points'] ?? 0),
            'pending' => (int) ($r['pending_n'] ?? 0),
            'stockLeft' => $r['stock'] === null ? null : max(0, (int) $r['stock'] - (int) ($r['used_n'] ?? 0)),
        ];
    }

    /** GET /api/loyalty/rewards (search, status, category, sort = points|redemptions|name, direction) */
    public static function rewards(Request $request): array
    {
        $all = array_map(self::rewardRow(...), DB::all(self::REWARD_STATS . ' ORDER BY r.id'));
        $q = mb_strtolower(trim((string) $request->query('search', '')));
        $status = (string) $request->query('status', '');
        $category = (string) $request->query('category', '');
        $rows = array_values(array_filter($all, static fn ($r) =>
            (!in_array($status, ['active', 'draft', 'archived'], true) || $r['status'] === $status)
            && (!in_array($category, self::CATEGORIES, true) || $r['category'] === $category)
            && ($q === '' || str_contains(mb_strtolower("{$r['id']} {$r['name']} {$r['description']}"), $q))));
        $dir = strtolower((string) $request->query('direction', 'asc')) === 'desc' ? -1 : 1;
        $sort = (string) $request->query('sort', 'points');
        usort($rows, static fn ($a, $b) => ($sort === 'name' ? strcasecmp($a['name'], $b['name'])
            : ($sort === 'redemptions' ? $a['redemptions'] <=> $b['redemptions'] : $a['pointsRequired'] <=> $b['pointsRequired'])) * $dir ?: strcasecmp($a['name'], $b['name']));
        $count = static fn ($s) => count(array_filter($all, static fn ($r) => $r['status'] === $s));
        return [
            'items' => $rows,
            'stats' => [
                'active' => $count('active'), 'draft' => $count('draft'), 'archived' => $count('archived'),
                'redemptions' => array_sum(array_column($all, 'redemptions')), 'pointsRedeemed' => array_sum(array_column($all, 'pointsRedeemed')),
            ],
        ];
    }

    /** GET /api/loyalty/rewards/{id} */
    public static function reward(string $public): array
    {
        $id = self::idFrom($public, 'LR') ?? 0;
        $r = DB::first(self::REWARD_STATS . ' WHERE r.id = ?', [$id]);
        if (!$r) {
            throw HttpException::notFound('Reward not found.');
        }
        $recent = DB::all(self::REDEMPTION_SELECT . ' WHERE x.loyalty_reward_id = ? ORDER BY x.requested_at DESC, x.id DESC LIMIT 6', [$id]);
        return self::rewardRow($r) + ['recent' => array_map(self::redemptionRow(...), $recent)];
    }

    /** @return array<string, mixed> validated reward columns */
    private static function readReward(Request $request, ?array $current): array
    {
        $name = $request->str('name');
        $description = $request->str('description');
        $category = $request->str('category');
        $fulfilment = $request->str('fulfilment');
        $intOrNull = static function ($v): int|false|null {
            if ($v === null || $v === '') {
                return null;
            }
            return is_int($v) ? $v : (is_string($v) && preg_match('/^\d{1,9}$/', $v) ? (int) $v : false);
        };
        $points = $intOrNull($request->input('pointsRequired'));
        $value = $intOrNull($request->input('valuePkr'));
        $stock = $intOrNull($request->input('stock'));
        $limit = $intOrNull($request->input('limitPerMember'));
        $minTier = $request->str('minTier') ?: 'Bronze';
        $status = $request->str('status') ?: 'draft';
        $rewardLimit = (int) Config::get('app.loyalty.admin_reward_limit', 5000);
        $errors = [];
        if (mb_strlen($name) < 3 || mb_strlen($name) > 120) {
            $errors['name'] = 'Give the reward a name (3–120 characters).';
        } elseif (DB::value('SELECT 1 FROM loyalty_rewards WHERE LOWER(name) = LOWER(?) AND id <> ?', [$name, (int) ($current['id'] ?? 0)])) {
            $errors['name'] = 'A reward with this name already exists.';
        }
        if (mb_strlen($description) < 10 || mb_strlen($description) > 255) {
            $errors['description'] = 'Describe the reward in a sentence (10–255 characters).';
        }
        if (!in_array($category, self::CATEGORIES, true)) {
            $errors['category'] = 'Choose a category.';
        }
        if (!in_array($fulfilment, ['digital', 'physical'], true)) {
            $errors['fulfilment'] = 'Choose digital or physical.';
        }
        if (!is_int($points) || $points < 50) {
            $errors['pointsRequired'] = 'Enter a whole number of points (at least 50).';
        } elseif ($points > 1000000) {
            $errors['pointsRequired'] = 'Enter at most 1,000,000 points.';
        } elseif (!self::isSuperAdmin($request) && $points > $rewardLimit) {
            $errors['pointsRequired'] = 'Rewards over ' . self::pts($rewardLimit) . ' need a Super Admin.';
        }
        if ($value === false || (is_int($value) && ($value < 1 || $value > 100000))) {
            $errors['valuePkr'] = 'Enter a value between PKR 1 and PKR 100,000, or leave it empty.';
        }
        if ($stock === false || $stock === 0) {
            $errors['stock'] = 'Enter how many are available, or leave it empty for unlimited.';
        } elseif (is_int($stock) && $current) {
            $used = (int) DB::value("SELECT COUNT(*) FROM loyalty_redemptions WHERE loyalty_reward_id = ? AND status IN ('pending','approved','completed')", [(int) $current['id']]);
            if ($stock < $used) {
                $errors['stock'] = "{$used} have already been redeemed — stock can't be lower than that.";
            }
        }
        if ($limit === false || (is_int($limit) && ($limit < 1 || $limit > 10))) {
            $errors['limitPerMember'] = 'Enter a limit from 1 to 10, or leave it empty for no limit.';
        }
        if (!isset(self::TIERS[$minTier])) {
            $errors['minTier'] = 'Choose a tier.';
        }
        if (!in_array($status, ['active', 'draft'], true)) {
            $errors['status'] = 'Save the reward as active or draft.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        return ['name' => $name, 'description' => $description, 'category' => $category, 'fulfilment' => $fulfilment, 'points_cost' => $points,
            'value_pkr' => $value, 'stock' => $stock, 'min_tier' => $minTier, 'limit_per_member' => $limit, 'status' => $status];
    }

    /** POST /api/loyalty/rewards (loyalty.create) */
    public static function createReward(Request $request): array
    {
        $in = self::readReward($request, null);
        $slug = trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($in['name'])), '-') . '-' . substr(bin2hex(random_bytes(3)), 0, 6);
        $by = $request->userId() ?: null;
        DB::query(
            'INSERT INTO loyalty_rewards (name, slug, description, category, fulfilment, points_cost, value_pkr, stock, min_tier, limit_per_member, status, created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$in['name'], $slug, $in['description'], $in['category'], $in['fulfilment'], $in['points_cost'], $in['value_pkr'], $in['stock'], $in['min_tier'], $in['limit_per_member'], $in['status'], $by, $by],
        );
        $id = DB::lastId();
        ActivityLogger::log($request, 'loyalty.reward_created', 'Created reward ' . self::rewardNumber($id) . " {$in['name']} (" . self::pts($in['points_cost']) . ", {$in['status']})", $id, ['points' => $in['points_cost'], 'status' => $in['status']], null, 'loyalty_reward');
        return self::reward(self::rewardNumber($id));
    }

    /** PUT /api/loyalty/rewards/{id} (loyalty.edit) */
    public static function updateReward(Request $request, string $public): array
    {
        $id = self::idFrom($public, 'LR') ?? 0;
        $r = DB::first('SELECT * FROM loyalty_rewards WHERE id = ?', [$id]);
        if (!$r) {
            throw HttpException::notFound('Reward not found.');
        }
        if ($r['status'] === 'archived') {
            throw HttpException::validation(['status' => 'Restore the reward before editing it.'], 'Restore the reward before editing it.');
        }
        $in = self::readReward($request, $r);
        DB::query(
            'UPDATE loyalty_rewards SET name = ?, description = ?, category = ?, fulfilment = ?, points_cost = ?, value_pkr = ?, stock = ?, min_tier = ?, limit_per_member = ?, status = ?, updated_by = ? WHERE id = ?',
            [$in['name'], $in['description'], $in['category'], $in['fulfilment'], $in['points_cost'], $in['value_pkr'], $in['stock'], $in['min_tier'], $in['limit_per_member'], $in['status'], $request->userId() ?: null, $id],
        );
        ActivityLogger::log($request, 'loyalty.reward_updated', 'Updated reward ' . self::rewardNumber($id) . " {$in['name']}", $id, ['points' => $in['points_cost'], 'status' => $in['status']], null, 'loyalty_reward');
        return self::reward($public);
    }

    /** POST /api/loyalty/rewards/{id}/status {status: active|draft|archived} (loyalty.edit) */
    public static function setRewardStatus(Request $request, string $public): array
    {
        $id = self::idFrom($public, 'LR') ?? 0;
        $r = DB::first('SELECT * FROM loyalty_rewards WHERE id = ?', [$id]);
        if (!$r) {
            throw HttpException::notFound('Reward not found.');
        }
        $to = $request->str('status');
        if (!in_array($to, ['active', 'draft', 'archived'], true)) {
            throw HttpException::validation(['status' => 'Choose active, draft or archived.']);
        }
        $limit = (int) Config::get('app.loyalty.admin_reward_limit', 5000);
        if ($to === 'active' && !self::isSuperAdmin($request) && (int) $r['points_cost'] > $limit) {
            throw HttpException::validation(['status' => 'Rewards over ' . self::pts($limit) . ' need a Super Admin.'], 'Rewards over ' . self::pts($limit) . ' need a Super Admin.');
        }
        if ($to !== $r['status']) {
            DB::query('UPDATE loyalty_rewards SET status = ?, updated_by = ? WHERE id = ?', [$to, $request->userId() ?: null, $id]);
            ActivityLogger::log($request, 'loyalty.reward_status_changed', 'Reward ' . self::rewardNumber($id) . " {$r['name']}: {$r['status']} → {$to}", $id, ['from' => $r['status'], 'to' => $to], null, 'loyalty_reward');
        }
        return self::reward($public);
    }

    /** DELETE /api/loyalty/rewards/{id} (loyalty.delete) — only drafts that were never redeemed. */
    public static function deleteReward(Request $request, string $public): void
    {
        $id = self::idFrom($public, 'LR') ?? 0;
        $r = DB::first('SELECT * FROM loyalty_rewards WHERE id = ?', [$id]);
        if (!$r) {
            throw HttpException::notFound('Reward not found.');
        }
        if ($r['status'] !== 'draft' || DB::value('SELECT 1 FROM loyalty_redemptions WHERE loyalty_reward_id = ?', [$id])
            || DB::value('SELECT 1 FROM loyalty_transactions WHERE loyalty_reward_id = ?', [$id])) {
            $msg = 'Only drafts that were never redeemed can be deleted — archive it instead.';
            throw HttpException::validation(['status' => $msg], $msg);
        }
        DB::query('DELETE FROM loyalty_rewards WHERE id = ?', [$id]);
        ActivityLogger::log($request, 'loyalty.reward_deleted', 'Deleted draft reward ' . self::rewardNumber($id) . " {$r['name']}", $id, null, null, 'loyalty_reward');
    }

    // ------------------------------------------------------------------ redemptions

    private const REDEMPTION_SELECT = "SELECT x.*, s.student_code, s.full_name AS member_name, u.email AS member_email, a.tier AS member_tier,
            r.category AS reward_category, ap.full_name AS approved_by_name, cp.full_name AS completed_by_name,
            rj.full_name AS rejected_by_name, cn.full_name AS cancelled_by_name
          FROM loyalty_redemptions x
          JOIN loyalty_accounts a ON a.id = x.loyalty_account_id
          JOIN users u ON u.id = x.user_id
          LEFT JOIN students s ON s.user_id = x.user_id
          LEFT JOIN loyalty_rewards r ON r.id = x.loyalty_reward_id
          LEFT JOIN users ap ON ap.id = x.approved_by
          LEFT JOIN users cp ON cp.id = x.completed_by
          LEFT JOIN users rj ON rj.id = x.rejected_by
          LEFT JOIN users cn ON cn.id = x.cancelled_by";

    private static function member(array $r): array
    {
        return ['id' => (string) ($r['student_code'] ?? ''), 'name' => (string) ($r['member_name'] ?? ''), 'email' => (string) ($r['member_email'] ?? ''), 'tier' => (string) ($r['member_tier'] ?? 'Bronze')];
    }

    private static function redemptionRow(array $x): array
    {
        return [
            'id' => self::redemptionNumber((int) $x['id']),
            'user' => self::member($x),
            'reward' => ['id' => self::rewardNumber((int) $x['loyalty_reward_id']), 'name' => $x['reward_name'], 'category' => $x['reward_category'], 'fulfilment' => $x['fulfilment']],
            'points' => (int) $x['points'],
            'status' => $x['status'],
            'requestedAt' => AuthService::iso($x['requested_at']),
            'completedAt' => AuthService::iso($x['completed_at']),
            'code' => $x['code'],
            'channel' => $x['channel'] === 'admin' ? 'Admin' : 'Learner portal',
        ];
    }

    /** A readable voucher code, e.g. TST-K7QM-3XPA (no 0/O or 1/I), unique. */
    private static function voucherCode(): string
    {
        do {
            $code = 'TST-';
            for ($i = 0; $i < 8; $i++) {
                $code .= self::CODE_CHARS[random_int(0, 31)] . ($i === 3 ? '-' : '');
            }
        } while (DB::value('SELECT 1 FROM loyalty_redemptions WHERE code = ?', [$code]));
        return $code;
    }

    /** The signed-in student: [student row, user id]. Sales agents, affiliates and staff have no loyalty account. */
    private static function ownStudent(Request $request): array
    {
        if (($request->user['role_slug'] ?? '') !== 'student') {
            throw HttpException::forbidden('Loyalty points are for learners.');
        }
        $s = DB::first('SELECT id, student_code, full_name, status, user_id FROM students WHERE user_id = ? AND deleted_at IS NULL', [$request->userId()]);
        if (!$s) {
            throw HttpException::forbidden('No learner profile is linked to this account.');
        }
        return $s;
    }

    /** POST /api/me/loyalty/redemptions {reward, idempotencyKey?} — the signed-in learner redeems a reward. */
    public static function redeemOwn(Request $request): array
    {
        $student = self::ownStudent($request);
        $rewardId = self::idFrom($request->str('reward'), 'LR');
        $key = strtolower($request->str('idempotencyKey'));
        if ($key !== '' && !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $key)) {
            throw HttpException::validation(['idempotencyKey' => 'Invalid request key.']);
        }
        if (!$rewardId) {
            throw HttpException::validation(['reward' => 'Choose a reward.'], 'Choose a reward.');
        }
        $userId = (int) $student['user_id'];
        $result = DB::transaction(function () use ($request, $student, $rewardId, $key, $userId): array {
            $a = self::lockAccount($userId);
            if ($key !== '' && ($dup = DB::value('SELECT id FROM loyalty_redemptions WHERE loyalty_account_id = ? AND request_key = ?', [(int) $a['id'], $key]))) {
                return ['id' => (int) $dup, 'duplicate' => true];
            }
            // The reward row is locked too, so its stock can't be oversold by parallel requests.
            $r = DB::first('SELECT * FROM loyalty_rewards WHERE id = ? FOR UPDATE', [$rewardId]);
            $fail = static function (string $msg): never {
                throw HttpException::validation(['reward' => $msg], $msg);
            };
            if (!$r || $r['status'] !== 'active') {
                $fail("This reward isn't available.");
            }
            if ($student['status'] === 'suspended' || $a['status'] !== 'active') {
                $fail('Your loyalty account is on hold — contact TST support.');
            }
            $cost = (int) $r['points_cost'];
            $balance = (int) $a['points_balance'];
            $s = self::settingsRow();
            if (self::tierRank($a['tier']) < self::tierRank($r['min_tier'])) {
                $fail("{$r['name']} is for {$r['min_tier']} members and above.");
            }
            if ($balance < (int) $s['min_balance']) {
                $fail('You need at least ' . self::pts((int) $s['min_balance']) . ' to redeem rewards.');
            }
            if ($balance < $cost) {
                $fail('You need ' . self::pts($cost - $balance) . ' more for this reward.');
            }
            $monthStart = Dates::dayBoundUtc(Dates::monthStart(Dates::today()));
            if ((int) DB::value("SELECT COUNT(*) FROM loyalty_redemptions WHERE loyalty_account_id = ? AND status IN ('pending','approved','completed') AND requested_at >= ?", [(int) $a['id'], $monthStart]) >= (int) $s['max_per_month']) {
                $fail('You can redeem up to ' . (int) $s['max_per_month'] . ' rewards a month.');
            }
            if ($r['limit_per_member'] !== null && (int) DB::value("SELECT COUNT(*) FROM loyalty_redemptions WHERE loyalty_account_id = ? AND loyalty_reward_id = ? AND status IN ('pending','approved','completed')", [(int) $a['id'], $rewardId]) >= (int) $r['limit_per_member']) {
                $fail("You've already redeemed {$r['name']} the maximum number of times.");
            }
            if ($r['stock'] !== null && (int) DB::value("SELECT COUNT(*) FROM loyalty_redemptions WHERE loyalty_reward_id = ? AND status IN ('pending','approved','completed')", [$rewardId]) >= (int) $r['stock']) {
                $fail("{$r['name']} is out of stock.");
            }
            $now = DB::now();
            DB::query(
                "INSERT INTO loyalty_redemptions (uuid, loyalty_account_id, user_id, loyalty_reward_id, reward_name, fulfilment, points, status, channel, request_key, requested_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 'portal', ?, ?)",
                [Str::uuid(), (int) $a['id'], $userId, $rewardId, $r['name'], $r['fulfilment'], $cost, $key !== '' ? $key : null, $now],
            );
            $id = DB::lastId();
            $x = DB::first('SELECT * FROM loyalty_redemptions WHERE id = ?', [$id]);
            self::post($request, $a, [
                'type' => 'redeemed', 'points' => -$cost, 'source' => 'redemption', 'reference_type' => 'redemption', 'reference_id' => $id,
                'reward_id' => $rewardId, 'redemption_id' => $id, 'reference' => "redemption:{$x['uuid']}:reserve", 'description' => "Redeemed: {$r['name']}",
            ], $userId);
            ActivityLogger::log($request, 'loyalty.redemption_requested', self::redemptionNumber($id) . " — {$student['full_name']} ({$student['student_code']}) redeemed {$r['name']} for " . self::pts($cost),
                $id, ['points' => $cost, 'reward' => self::rewardNumber($rewardId)], null, 'loyalty_redemption');
            // Digital rewards up to the auto-approve limit are issued straight away; physical ones
            // wait for staff unless the settings say otherwise.
            $auto = (int) $s['auto_approve_up_to'];
            if ($cost <= $auto && ($r['fulfilment'] === 'digital' || (int) $s['physical_needs_approval'] === 0)) {
                self::approveLocked($request, $x, $a, '', 'auto', null);
            }
            return ['id' => $id, 'duplicate' => false];
        });
        $detail = self::redemption(self::redemptionNumber($result['id']), $userId);
        return ['redemption' => $detail, 'duplicate' => $result['duplicate'], 'balance' => $detail['member']['balance']];
    }

    /** pending → completed (digital, code issued) or approved (physical, awaiting delivery). Account and redemption locked. */
    private static function approveLocked(Request $request, array $x, array &$a, string $note, string $how, ?int $actor): void
    {
        $now = DB::now();
        if ($x['fulfilment'] === 'digital') {
            DB::query("UPDATE loyalty_redemptions SET status = 'completed', approval = ?, approved_at = ?, approved_by = ?, completed_at = ?, completed_by = ?, code = ?, note = COALESCE(NULLIF(?, ''), note) WHERE id = ?",
                [$how, $now, $actor, $now, $actor, self::voucherCode(), $note, (int) $x['id']]);
            self::finishReserved($a, (int) $x['points']);
        } else {
            DB::query("UPDATE loyalty_redemptions SET status = 'approved', approval = ?, approved_at = ?, approved_by = ?, note = COALESCE(NULLIF(?, ''), note) WHERE id = ?",
                [$how, $now, $actor, $note, (int) $x['id']]);
        }
        self::sysLog($actor, 'loyalty.redemption_approved', self::redemptionNumber((int) $x['id']) . ' ' . ($how === 'auto' ? 'approved automatically' : 'approved') . ($x['fulfilment'] === 'digital' ? ' — code issued' : ''),
            (int) $x['id'], ['how' => $how], $request, 'loyalty_redemption');
    }

    /** reserved → redeemed for good (a completed redemption). The points already left the balance at request time. */
    private static function finishReserved(array &$a, int $points): void
    {
        $reserved = (int) $a['reserved_points'] - $points;
        if ($reserved < 0) {
            throw new \RuntimeException('More points redeemed than reserved.');
        }
        $redeemed = (int) $a['lifetime_redeemed'] + $points;
        DB::query('UPDATE loyalty_accounts SET reserved_points = ?, lifetime_redeemed = ? WHERE id = ?', [$reserved, $redeemed, (int) $a['id']]);
        $a['reserved_points'] = $reserved;
        $a['lifetime_redeemed'] = $redeemed;
    }

    /** Locks the redemption, then its account, runs $fn, returns the fresh detail. */
    private static function actOnRedemption(Request $request, string $public, callable $fn, ?int $ownUserId = null): array
    {
        $id = self::idFrom($public, 'RDM') ?? 0;
        DB::transaction(function () use ($id, $fn, $ownUserId): void {
            $x = DB::first('SELECT * FROM loyalty_redemptions WHERE id = ? FOR UPDATE', [$id]);
            if (!$x || ($ownUserId !== null && (int) $x['user_id'] !== $ownUserId)) {
                throw HttpException::notFound('Redemption not found.');
            }
            $a = DB::first('SELECT * FROM loyalty_accounts WHERE id = ? FOR UPDATE', [(int) $x['loyalty_account_id']]);
            $fn($x, $a);
        });
        return self::redemption(self::redemptionNumber($id), $ownUserId, $ownUserId === null ? $request : null);
    }

    private static function returnPoints(Request $request, array $x, array &$a, string $why, ?int $actor): void
    {
        self::post($request, $a, [
            'type' => 'returned', 'points' => (int) $x['points'], 'source' => 'redemption', 'reference_type' => 'redemption', 'reference_id' => (int) $x['id'],
            'reward_id' => (int) $x['loyalty_reward_id'], 'redemption_id' => (int) $x['id'], 'reference' => "redemption:{$x['uuid']}:return",
            'description' => "Returned: {$x['reward_name']} ({$why})",
        ], $actor);
    }

    /** POST /api/loyalty/redemptions/{id}/approve {note?} (loyalty.redemptions) */
    public static function approve(Request $request, string $public): array
    {
        $note = mb_substr($request->str('note'), 0, 500);
        return self::actOnRedemption($request, $public, function (array $x, array $a) use ($request, $note): void {
            if ($x['status'] !== 'pending') {
                throw HttpException::validation(['status' => 'Only pending redemptions can be approved.'], 'Only pending redemptions can be approved.');
            }
            self::approveLocked($request, $x, $a, $note, 'staff', $request->userId() ?: null);
        });
    }

    /** POST /api/loyalty/redemptions/{id}/complete {note?} — an approved physical reward was delivered. */
    public static function complete(Request $request, string $public): array
    {
        $note = mb_substr($request->str('note'), 0, 500);
        return self::actOnRedemption($request, $public, function (array $x, array $a) use ($request, $note): void {
            if ($x['status'] !== 'approved') {
                throw HttpException::validation(['status' => 'Only approved redemptions can be marked delivered.'], 'Only approved redemptions can be marked delivered.');
            }
            $actor = $request->userId() ?: null;
            DB::query("UPDATE loyalty_redemptions SET status = 'completed', completed_at = ?, completed_by = ?, note = COALESCE(NULLIF(?, ''), note) WHERE id = ?", [DB::now(), $actor, $note, (int) $x['id']]);
            self::finishReserved($a, (int) $x['points']);
            ActivityLogger::log($request, 'loyalty.redemption_completed', self::redemptionNumber((int) $x['id']) . " {$x['reward_name']} delivered", (int) $x['id'], null, null, 'loyalty_redemption');
        });
    }

    /** POST /api/loyalty/redemptions/{id}/reject {reason} — the points go back to the member. */
    public static function reject(Request $request, string $public): array
    {
        $reason = $request->str('reason');
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw HttpException::validation(['reason' => $reason === '' ? 'Give a reason.' : 'Keep the reason under 255 characters.']);
        }
        return self::actOnRedemption($request, $public, function (array $x, array $a) use ($request, $reason): void {
            if (!in_array($x['status'], ['pending', 'approved'], true)) {
                throw HttpException::validation(['status' => 'Only pending or approved redemptions can be rejected.'], 'Only pending or approved redemptions can be rejected.');
            }
            $actor = $request->userId() ?: null;
            DB::query("UPDATE loyalty_redemptions SET status = 'rejected', rejected_at = ?, rejected_by = ?, rejection_reason = ? WHERE id = ?", [DB::now(), $actor, $reason, (int) $x['id']]);
            self::returnPoints($request, $x, $a, 'rejected', $actor);
            ActivityLogger::log($request, 'loyalty.redemption_rejected', self::redemptionNumber((int) $x['id']) . " rejected — {$reason}; " . self::pts((int) $x['points']) . ' returned', (int) $x['id'], ['reason' => $reason], null, 'loyalty_redemption');
        });
    }

    /** POST /api/me/loyalty/redemptions/{id}/cancel — the learner withdraws their own pending request. */
    public static function cancelOwn(Request $request, string $public): array
    {
        $student = self::ownStudent($request);
        return self::actOnRedemption($request, $public, function (array $x, array $a) use ($request): void {
            if ($x['status'] !== 'pending') {
                throw HttpException::validation(['status' => 'Only pending requests can be cancelled.'], 'Only pending requests can be cancelled.');
            }
            $actor = $request->userId() ?: null;
            DB::query("UPDATE loyalty_redemptions SET status = 'cancelled', cancelled_at = ?, cancelled_by = ? WHERE id = ?", [DB::now(), $actor, (int) $x['id']]);
            self::returnPoints($request, $x, $a, 'cancelled', $actor);
            ActivityLogger::log($request, 'loyalty.redemption_cancelled', self::redemptionNumber((int) $x['id']) . ' cancelled by the member; ' . self::pts((int) $x['points']) . ' returned', (int) $x['id'], null, null, 'loyalty_redemption');
        }, (int) $student['user_id']);
    }

    /** GET /api/loyalty/redemptions (search, status, reward, fulfilment, date_from/to, sort = date|points, direction, page, per_page) */
    public static function redemptions(Request $request): array
    {
        $where = ['1=1'];
        $params = [];
        if (($rid = self::idFrom((string) $request->query('reward', ''), 'LR')) !== null) {
            $where[] = 'x.loyalty_reward_id = ?';
            $params[] = $rid;
        }
        if (in_array($f = (string) $request->query('fulfilment', ''), ['digital', 'physical'], true)) {
            $where[] = 'x.fulfilment = ?';
            $params[] = $f;
        }
        self::dateFilter($request, 'x.requested_at', $where, $params);
        if (($q = trim((string) $request->query('search', ''))) !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['s.full_name LIKE ?', 's.student_code LIKE ?', 'u.email LIKE ?', 'x.reward_name LIKE ?', 'x.code LIKE ?'];
            array_push($params, $like, $like, $like, $like, $like);
            if (($id = self::idFrom($q, 'RDM')) !== null) {
                $parts[] = 'x.id = ?';
                $params[] = $id;
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        $base = implode(' AND ', $where);
        $from = ' FROM loyalty_redemptions x JOIN users u ON u.id = x.user_id LEFT JOIN students s ON s.user_id = x.user_id';
        $counts = array_fill_keys(self::REDEMPTION_STATUSES, 0);
        foreach (DB::all("SELECT x.status, COUNT(*) AS n {$from} WHERE {$base} GROUP BY x.status", $params) as $r) {
            $counts[$r['status']] = (int) $r['n'];
        }
        $listWhere = $base;
        $listParams = $params;
        if (in_array($st = (string) $request->query('status', ''), self::REDEMPTION_STATUSES, true)) {
            $listWhere .= ' AND x.status = ?';
            $listParams[] = $st;
        }
        $total = (int) DB::value("SELECT COUNT(*) {$from} WHERE {$listWhere}", $listParams);
        [$page, $per] = self::paging($request, 25);
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $order = (string) $request->query('sort', 'date') === 'points' ? "x.points {$dir}, x.id DESC" : "x.requested_at {$dir}, x.id {$dir}";
        $rows = DB::all(self::REDEMPTION_SELECT . " WHERE {$listWhere} ORDER BY {$order} LIMIT {$per} OFFSET " . (($page - 1) * $per), $listParams);
        $since = gmdate('Y-m-d H:i:s', time() - 30 * 86400);
        $st = DB::first(
            "SELECT COALESCE(SUM(status = 'pending'), 0) AS pn, COALESCE(SUM(CASE WHEN status = 'pending' THEN points END), 0) AS pp,
                    COALESCE(SUM(status = 'approved'), 0) AS an,
                    COALESCE(SUM(status = 'completed' AND completed_at >= ?), 0) AS cn, COALESCE(SUM(CASE WHEN status = 'completed' AND completed_at >= ? THEN points END), 0) AS cp,
                    COALESCE(SUM(status = 'rejected' AND requested_at >= ?), 0) AS rn
               FROM loyalty_redemptions",
            [$since, $since, $since],
        ) ?? [];
        return [
            'items' => array_map(self::redemptionRow(...), $rows),
            'total' => $total,
            'page' => $page,
            'pageCount' => max(1, (int) ceil($total / $per)),
            'counts' => $counts,
            'stats' => [
                'pending' => ['count' => (int) $st['pn'], 'points' => (int) $st['pp']],
                'approved' => (int) $st['an'],
                'completed30' => ['count' => (int) $st['cn'], 'points' => (int) $st['cp']],
                'rejected30' => (int) $st['rn'],
            ],
            'rewards' => array_map(static fn ($r) => ['id' => self::rewardNumber((int) $r['id']), 'name' => $r['name']],
                DB::all('SELECT DISTINCT r.id, r.name FROM loyalty_rewards r JOIN loyalty_redemptions x ON x.loyalty_reward_id = r.id ORDER BY r.name')),
        ];
    }

    /** GET /api/loyalty/redemptions/{id} (staff) — or the learner's own (ownUserId). */
    public static function redemption(string $public, ?int $ownUserId = null, ?Request $request = null): array
    {
        $id = self::idFrom($public, 'RDM') ?? 0;
        $x = DB::first(self::REDEMPTION_SELECT . ' WHERE x.id = ?', [$id]);
        if (!$x || ($ownUserId !== null && (int) $x['user_id'] !== $ownUserId)) {
            throw HttpException::notFound('Redemption not found.');
        }
        $own = $ownUserId !== null;
        $history = [['at' => AuthService::iso($x['requested_at']), 'action' => 'requested', 'actor' => $x['member_name'] ?? 'Member', 'note' => self::pts((int) $x['points'])]];
        if ($x['approved_at']) {
            $history[] = ['at' => AuthService::iso($x['approved_at']), 'action' => $x['approval'] === 'auto' ? 'auto_approved' : 'approved',
                'actor' => $x['approval'] === 'auto' ? 'Loyalty engine' : ($own ? 'TST' : ($x['approved_by_name'] ?? 'Staff')), 'note' => $own ? '' : (string) ($x['note'] ?? '')];
        }
        if ($x['completed_at']) {
            $history[] = ['at' => AuthService::iso($x['completed_at']), 'action' => 'completed',
                'actor' => $x['fulfilment'] === 'digital' ? 'Loyalty engine' : ($own ? 'TST' : ($x['completed_by_name'] ?? 'Staff')),
                'note' => $x['code'] ? "Code {$x['code']} issued." : 'Delivered.'];
        }
        if ($x['rejected_at']) {
            $history[] = ['at' => AuthService::iso($x['rejected_at']), 'action' => 'rejected', 'actor' => $own ? 'TST' : ($x['rejected_by_name'] ?? 'Staff'),
                'note' => "{$x['rejection_reason']} " . self::pts((int) $x['points']) . ' returned.'];
        }
        if ($x['cancelled_at']) {
            $history[] = ['at' => AuthService::iso($x['cancelled_at']), 'action' => 'cancelled', 'actor' => $x['member_name'] ?? 'Member', 'note' => self::pts((int) $x['points']) . ' returned.'];
        }
        $a = DB::first('SELECT * FROM loyalty_accounts WHERE id = ?', [(int) $x['loyalty_account_id']]);
        $reward = DB::first(self::REWARD_STATS . ' WHERE r.id = ?', [(int) $x['loyalty_reward_id']]);
        $can = $request !== null && PermissionMiddleware::allows($request, 'loyalty.redemptions');
        return self::redemptionRow($x) + [
            'history' => $history,
            'rejectionReason' => $x['rejection_reason'],
            'member' => self::memberSummary($a, (string) ($x['student_code'] ?? '')),
            'rewardInfo' => $reward ? self::rewardRow($reward) : null,
            'actions' => [
                'approve' => $can && $x['status'] === 'pending',
                'complete' => $can && $x['status'] === 'approved',
                'reject' => $can && in_array($x['status'], ['pending', 'approved'], true),
            ],
        ];
    }

    // ------------------------------------------------------------------ members, activity, overview

    public static function memberSummary(array $a, string $studentCode = ''): array
    {
        $lifetime = (int) $a['lifetime_points'];
        $tier = self::tierFor($lifetime);
        $names = array_keys(self::TIERS);
        $next = $names[self::tierRank($tier) + 1] ?? null;
        return [
            'studentId' => $studentCode,
            'tier' => $tier,
            'balance' => (int) $a['points_balance'],
            'lifetime' => $lifetime,
            'reserved' => (int) $a['reserved_points'],
            'redeemed' => (int) $a['lifetime_redeemed'],
            'expired' => (int) $a['lifetime_expired'],
            'nextTier' => $next ? ['name' => $next, 'at' => self::TIERS[$next]] : null,
            'lastActivityAt' => AuthService::iso($a['last_activity_at']),
        ];
    }

    private const TX_SELECT = "SELECT t.*, s.student_code, s.full_name AS member_name, u.email AS member_email, a.tier AS member_tier,
            cu.full_name AS created_by_name, o.order_number, e.enrollment_code
          FROM loyalty_transactions t
          JOIN loyalty_accounts a ON a.id = t.loyalty_account_id
          JOIN users u ON u.id = t.user_id
          LEFT JOIN students s ON s.user_id = t.user_id
          LEFT JOIN users cu ON cu.id = t.created_by
          LEFT JOIN orders o ON t.reference_type = 'order' AND o.id = t.reference_id
          LEFT JOIN enrollments e ON t.reference_type = 'enrollment' AND e.id = t.reference_id";

    private static function txRow(int $id): array
    {
        return self::presentTx(DB::first(self::TX_SELECT . ' WHERE t.id = ?', [$id]) ?? []);
    }

    /** One ledger row as an activity row. Learners see their own rows without staff notes or staff names. */
    public static function presentTx(array $t, bool $own = false): array
    {
        $ref = match ($t['reference_type'] ?? null) {
            'order' => ['kind' => 'order', 'id' => $t['order_number'], 'label' => (string) $t['order_number']],
            'enrollment' => ['kind' => 'enrollment', 'id' => $t['enrollment_code'], 'label' => (string) $t['enrollment_code']],
            'redemption' => ['kind' => 'redemption', 'id' => self::redemptionNumber((int) $t['reference_id']), 'label' => self::redemptionNumber((int) $t['reference_id'])],
            'adjustment' => ['kind' => 'adjustment', 'id' => self::txNumber((int) $t['id']), 'label' => self::txNumber((int) $t['id'])],
            default => ['kind' => 'none', 'id' => null, 'label' => $t['source'] === 'welcome' ? 'Sign-up' : ($t['source'] === 'expiry' ? 'Expiry' : '—')],
        };
        $actor = match (true) {
            $t['source'] === 'redemption' && (int) ($t['created_by'] ?? 0) === (int) $t['user_id'] => 'Member',
            $t['created_by'] !== null => $own ? 'TST' : ($t['created_by_name'] ?? 'Staff'),
            default => 'Loyalty engine',
        };
        $description = $t['type'] === 'adjusted' && $own ? (string) $t['reason'] . ' — ' . (string) $t['notes'] : (string) $t['description'];
        return [
            'id' => self::txNumber((int) $t['id']),
            'user' => self::member($t),
            'activity' => $description,
            'points' => (int) $t['points'],
            'balanceAfter' => (int) $t['balance_after'],
            'type' => $t['type'],
            'source' => $t['source'],
            'status' => 'posted',
            'at' => AuthService::iso($t['created_at']),
            'ref' => $ref,
            'actor' => $actor,
        ];
    }

    private static function dateFilter(Request $request, string $col, array &$where, array &$params): void
    {
        $day = '/^\d{4}-\d{2}-\d{2}$/';
        if (preg_match($day, $f = (string) $request->query('date_from', ''))) {
            $where[] = "{$col} >= ?";
            $params[] = Dates::dayBoundUtc($f);
        }
        if (preg_match($day, $t = (string) $request->query('date_to', ''))) {
            $where[] = "{$col} <= ?";
            $params[] = Dates::dayBoundUtc($t, true);
        }
    }

    /** @return array{int, int} */
    private static function paging(Request $request, int $default): array
    {
        return [max(1, (int) ($request->query('page') ?? 1)), min(100, max(1, (int) ($request->query('per_page') ?? $default)))];
    }

    /**
     * GET /api/loyalty/transactions (search, type, source, tier, member, date_from/to, sort = date|points, direction, page, per_page)
     * and the learner's own history (ownUserId: type, page, per_page only).
     */
    public static function transactions(Request $request, ?int $ownUserId = null): array
    {
        $where = ['1=1'];
        $params = [];
        if ($ownUserId !== null) {
            $where[] = 't.user_id = ?';
            $params[] = $ownUserId;
        } else {
            if (isset(self::TIERS[$tier = (string) $request->query('tier', '')])) {
                $where[] = 'a.tier = ?';
                $params[] = $tier;
            }
            if (($m = trim((string) $request->query('member', ''))) !== '') {
                $where[] = 's.student_code = ?';
                $params[] = $m;
            }
            if (in_array($src = (string) $request->query('source', ''), self::SOURCES, true)) {
                $where[] = 't.source = ?';
                $params[] = $src;
            }
            if (($q = trim((string) $request->query('search', ''))) !== '') {
                $like = '%' . addcslashes($q, '\\%_') . '%';
                $parts = ['s.full_name LIKE ?', 's.student_code LIKE ?', 'u.email LIKE ?', 't.description LIKE ?', 'o.order_number LIKE ?', 'e.enrollment_code LIKE ?'];
                array_push($params, $like, $like, $like, $like, $like, $like);
                if (($id = self::idFrom($q, 'LTX')) !== null) {
                    $parts[] = 't.id = ?';
                    $params[] = $id;
                }
                $where[] = '(' . implode(' OR ', $parts) . ')';
            }
        }
        if (in_array($type = (string) $request->query('type', ''), self::TYPES, true)) {
            $where[] = 't.type = ?';
            $params[] = $type;
        }
        self::dateFilter($request, 't.created_at', $where, $params);
        $w = implode(' AND ', $where);
        $from = " FROM loyalty_transactions t JOIN loyalty_accounts a ON a.id = t.loyalty_account_id JOIN users u ON u.id = t.user_id
                  LEFT JOIN students s ON s.user_id = t.user_id
                  LEFT JOIN orders o ON t.reference_type = 'order' AND o.id = t.reference_id
                  LEFT JOIN enrollments e ON t.reference_type = 'enrollment' AND e.id = t.reference_id";
        $agg = DB::first("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN t.points > 0 THEN t.points END), 0) AS inflow,
                                 COALESCE(SUM(CASE WHEN t.points < 0 THEN -t.points END), 0) AS outflow {$from} WHERE {$w}", $params) ?? [];
        $total = (int) $agg['n'];
        [$page, $per] = self::paging($request, 25);
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $order = (string) $request->query('sort', 'date') === 'points' ? "ABS(t.points) {$dir}, t.id DESC" : "t.created_at {$dir}, t.id {$dir}";
        $rows = DB::all(self::TX_SELECT . " WHERE {$w} ORDER BY {$order} LIMIT {$per} OFFSET " . (($page - 1) * $per), $params);
        return [
            'items' => array_map(static fn ($t) => self::presentTx($t, $ownUserId !== null), $rows),
            'total' => $total,
            'page' => $page,
            'pageCount' => max(1, (int) ceil($total / $per)),
            'summary' => ['earned' => (int) $agg['inflow'], 'redeemed' => (int) $agg['outflow'], 'net' => (int) $agg['inflow'] - (int) $agg['outflow']],
        ];
    }

    /** GET /api/loyalty/members (search, tier, status, balance_min/max, sort = balance|lifetime|redeemed|name|activity, direction, page, per_page) */
    public static function members(Request $request): array
    {
        $where = ['s.deleted_at IS NULL'];
        $params = [];
        if (isset(self::TIERS[$tier = (string) $request->query('tier', '')])) {
            $where[] = 'a.tier = ?';
            $params[] = $tier;
        }
        if (in_array($st = (string) $request->query('status', ''), ['active', 'suspended'], true)) {
            $where[] = 'a.status = ?';
            $params[] = $st;
        }
        foreach (['balance_min' => '>=', 'balance_max' => '<='] as $k => $op) {
            if (preg_match('/^\d{1,9}$/', $v = (string) $request->query($k, ''))) {
                $where[] = "a.points_balance {$op} ?";
                $params[] = (int) $v;
            }
        }
        if (($q = trim((string) $request->query('search', ''))) !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $where[] = '(s.full_name LIKE ? OR s.student_code LIKE ? OR u.email LIKE ?)';
            array_push($params, $like, $like, $like);
        }
        self::dateFilter($request, 'a.last_activity_at', $where, $params);
        $w = implode(' AND ', $where);
        $from = ' FROM loyalty_accounts a JOIN users u ON u.id = a.user_id JOIN students s ON s.user_id = a.user_id';
        $total = (int) DB::value("SELECT COUNT(*) {$from} WHERE {$w}", $params);
        [$page, $per] = self::paging($request, 10);
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $order = match ((string) $request->query('sort', 'balance')) {
            'lifetime' => "a.lifetime_points {$dir}", 'redeemed' => "a.lifetime_redeemed {$dir}", 'name' => "s.full_name {$dir}",
            'activity' => "a.last_activity_at IS NULL, a.last_activity_at {$dir}", default => "a.points_balance {$dir}",
        };
        $rows = DB::all("SELECT a.*, s.student_code, s.full_name, u.email, s.status AS student_status {$from} WHERE {$w} ORDER BY {$order}, s.full_name ASC LIMIT {$per} OFFSET " . (($page - 1) * $per), $params);
        return [
            'items' => array_map(static fn ($a) => [
                'id' => $a['student_code'], 'name' => $a['full_name'], 'email' => $a['email'], 'tier' => $a['tier'], 'status' => $a['status'],
                'studentStatus' => $a['student_status'],
            ] + self::memberSummary($a, (string) $a['student_code']), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
        ];
    }

    /** GET /api/loyalty/members/{student} — one member's account with recent activity and redemptions. */
    public static function memberDetail(string $studentCode): array
    {
        $a = DB::first('SELECT a.*, s.student_code, s.full_name, u.email FROM loyalty_accounts a JOIN students s ON s.user_id = a.user_id JOIN users u ON u.id = a.user_id WHERE s.student_code = ? AND s.deleted_at IS NULL', [$studentCode]);
        if (!$a) {
            throw HttpException::notFound('Member not found.');
        }
        return [
            'member' => ['id' => $a['student_code'], 'name' => $a['full_name'], 'email' => $a['email'], 'tier' => $a['tier'], 'status' => $a['status']] + self::memberSummary($a, (string) $a['student_code']),
            'activity' => array_map(static fn ($t) => self::presentTx($t), DB::all(self::TX_SELECT . ' WHERE t.loyalty_account_id = ? ORDER BY t.id DESC LIMIT 20', [(int) $a['id']])),
            'redemptions' => array_map(self::redemptionRow(...), DB::all(self::REDEMPTION_SELECT . ' WHERE x.loyalty_account_id = ? ORDER BY x.id DESC LIMIT 10', [(int) $a['id']])),
            'reconciliation' => LoyaltyReconciliationService::checkAccount((int) $a['id']),
        ];
    }

    /** GET /api/loyalty/stats — programme overview from the ledger. */
    public static function overview(): array
    {
        $since30 = gmdate('Y-m-d H:i:s', time() - 30 * 86400);
        $since90 = gmdate('Y-m-d H:i:s', time() - 90 * 86400);
        $issuedSql = "(t.type = 'earned' OR (t.type = 'adjusted' AND t.points > 0))";
        $k = DB::first(
            "SELECT COALESCE(SUM(CASE WHEN {$issuedSql} THEN t.points END), 0) AS issued,
                    COALESCE(SUM(CASE WHEN {$issuedSql} AND t.created_at >= ? THEN t.points END), 0) AS issued30,
                    COALESCE(SUM(CASE WHEN t.type = 'expired' THEN -t.points END), 0) AS expired
               FROM loyalty_transactions t",
            [$since30],
        ) ?? [];
        $r = DB::first(
            "SELECT COALESCE(SUM(CASE WHEN status IN ('approved','completed') THEN points END), 0) AS redeemed,
                    COALESCE(SUM(CASE WHEN status IN ('approved','completed') AND requested_at >= ? THEN points END), 0) AS redeemed30,
                    COALESCE(SUM(status = 'pending'), 0) AS pn, COALESCE(SUM(CASE WHEN status = 'pending' THEN points END), 0) AS pp
               FROM loyalty_redemptions",
            [$since30],
        ) ?? [];
        $acc = DB::first(
            "SELECT COUNT(*) AS members, COALESCE(SUM(a.status = 'active'), 0) AS active_accounts, COALESCE(SUM(a.points_balance), 0) AS outstanding,
                    COALESCE(SUM(a.last_activity_at >= ?), 0) AS active_members
               FROM loyalty_accounts a JOIN students s ON s.user_id = a.user_id WHERE s.deleted_at IS NULL",
            [$since90],
        ) ?? [];
        $monthly = [];
        $today = Dates::today();
        for ($i = 11; $i >= 0; $i--) {
            $start = Dates::monthStart($today, -$i);
            $end = Dates::monthStart($today, -$i + 1);
            [$fromUtc, $toUtc] = [Dates::dayBoundUtc($start), Dates::dayBoundUtc($end)];
            $monthly[] = [
                'label' => date('M y', (int) strtotime($start)),
                'issued' => (int) DB::value("SELECT COALESCE(SUM(t.points), 0) FROM loyalty_transactions t WHERE {$issuedSql} AND t.created_at >= ? AND t.created_at < ?", [$fromUtc, $toUtc]),
                'redeemed' => (int) DB::value("SELECT COALESCE(SUM(points), 0) FROM loyalty_redemptions WHERE status IN ('approved','completed') AND requested_at >= ? AND requested_at < ?", [$fromUtc, $toUtc]),
            ];
        }
        $sources = array_map(static fn ($row) => ['source' => $row['source'], 'points' => (int) $row['p']], DB::all(
            "SELECT t.source, SUM(t.points) AS p FROM loyalty_transactions t WHERE {$issuedSql} GROUP BY t.source HAVING p > 0 ORDER BY p DESC",
        ));
        $top = DB::all('SELECT a.*, s.student_code, s.full_name, u.email FROM loyalty_accounts a JOIN students s ON s.user_id = a.user_id JOIN users u ON u.id = a.user_id
                         WHERE s.deleted_at IS NULL AND a.points_balance > 0 ORDER BY a.points_balance DESC, s.full_name LIMIT 5');
        $popular = DB::all("SELECT x.loyalty_reward_id AS id, MAX(x.reward_name) AS name, COUNT(*) AS n, SUM(x.points) AS p FROM loyalty_redemptions x
                             WHERE x.status IN ('pending','approved','completed') GROUP BY x.loyalty_reward_id ORDER BY n DESC, p DESC LIMIT 5");
        return [
            'kpis' => [
                'issued' => (int) $k['issued'], 'issuedLast30' => (int) $k['issued30'],
                'redeemed' => (int) $r['redeemed'], 'redeemedLast30' => (int) $r['redeemed30'],
                'expired' => (int) $k['expired'],
                'members' => (int) $acc['members'], 'activeMembers' => (int) $acc['active_members'], 'activeAccounts' => (int) $acc['active_accounts'],
                'pending' => ['count' => (int) $r['pn'], 'points' => (int) $r['pp']],
                'outstanding' => (int) $acc['outstanding'],
            ],
            'monthly' => $monthly,
            'tiers' => self::tierCounts(),
            'sources' => $sources,
            'topMembers' => array_map(static fn ($a) => ['id' => $a['student_code'], 'name' => $a['full_name'], 'email' => $a['email'], 'tier' => $a['tier'],
                'balance' => (int) $a['points_balance'], 'lifetime' => (int) $a['lifetime_points']], $top),
            'popularRewards' => array_map(static fn ($p) => ['id' => self::rewardNumber((int) $p['id']), 'name' => $p['name'], 'redemptions' => (int) $p['n'], 'points' => (int) $p['p']], $popular),
            'recent' => array_map(static fn ($t) => self::presentTx($t), DB::all(self::TX_SELECT . ' ORDER BY t.id DESC LIMIT 6')),
        ];
    }

    /** GET /api/loyalty/options — tiers, reasons, limits and what this user may do. */
    public static function options(Request $request): array
    {
        $super = self::isSuperAdmin($request);
        return [
            'tiers' => array_map(static fn ($n, $at) => ['name' => $n, 'at' => $at], array_keys(self::TIERS), self::TIERS),
            'adjustReasons' => self::ADJUST_REASONS,
            'categories' => self::CATEGORIES,
            'limits' => [
                'adjust' => $super ? null : (int) Config::get('app.loyalty.admin_adjust_limit', 1000),
                'rewardPoints' => $super ? null : (int) Config::get('app.loyalty.admin_reward_limit', 5000),
                'expiryMonths' => (int) Config::get('app.loyalty.expiry_months', 24),
            ],
            'can' => [
                'adjust' => PermissionMiddleware::allows($request, 'loyalty.adjust'),
                'create' => PermissionMiddleware::allows($request, 'loyalty.create'),
                'edit' => PermissionMiddleware::allows($request, 'loyalty.edit'),
                'delete' => PermissionMiddleware::allows($request, 'loyalty.delete'),
                'redemptions' => PermissionMiddleware::allows($request, 'loyalty.redemptions'),
            ],
        ];
    }

    // ------------------------------------------------------------------ the learner's own

    /** GET /api/me/loyalty — balance, tier, the reward catalogue with what's affordable, recent history and redemptions. */
    public static function mine(Request $request): array
    {
        $student = self::ownStudent($request);
        $userId = (int) $student['user_id'];
        $a = DB::first('SELECT * FROM loyalty_accounts WHERE user_id = ?', [$userId]);
        if (!$a) {
            DB::transaction(fn () => self::openAccount($userId));
            $a = DB::first('SELECT * FROM loyalty_accounts WHERE user_id = ?', [$userId]);
        }
        $summary = self::memberSummary($a, (string) $student['student_code']);
        $s = self::settingsRow();
        $balance = (int) $a['points_balance'];
        $used = [];
        foreach (DB::all("SELECT loyalty_reward_id AS id, COUNT(*) AS n FROM loyalty_redemptions WHERE loyalty_account_id = ? AND status IN ('pending','approved','completed') GROUP BY loyalty_reward_id", [(int) $a['id']]) as $u) {
            $used[(int) $u['id']] = (int) $u['n'];
        }
        $rewards = [];
        foreach (DB::all(self::REWARD_STATS . " WHERE r.status = 'active' ORDER BY r.points_cost, r.name") as $r) {
            $row = self::rewardRow($r);
            $reason = match (true) {
                self::tierRank($summary['tier']) < self::tierRank($r['min_tier']) => "For {$r['min_tier']} members and above",
                $row['stockLeft'] === 0 => 'Out of stock',
                $r['limit_per_member'] !== null && ($used[(int) $r['id']] ?? 0) >= (int) $r['limit_per_member'] => 'Already redeemed the maximum',
                $balance < (int) $s['min_balance'] => 'Needs a balance of ' . self::pts((int) $s['min_balance']),
                $balance < (int) $r['points_cost'] => null,
                default => null,
            };
            $rewards[] = [
                'id' => $row['id'], 'title' => $row['name'], 'description' => $row['description'], 'points' => $row['pointsRequired'],
                'category' => $row['category'], 'fulfilment' => $row['fulfilment'], 'minTier' => $row['minTier'],
                'status' => $reason === null && $balance >= $row['pointsRequired'] ? 'available' : 'locked',
                'needed' => max(0, $row['pointsRequired'] - $balance),
                'lockedReason' => $reason,
            ];
        }
        $locked = array_values(array_filter($rewards, static fn ($r) => $r['status'] === 'locked' && $r['lockedReason'] === null));
        $redemptions = array_map(self::redemptionRow(...), DB::all(self::REDEMPTION_SELECT . ' WHERE x.loyalty_account_id = ? ORDER BY x.id DESC LIMIT 10', [(int) $a['id']]));
        return [
            'available' => $balance,
            'reserved' => (int) $a['reserved_points'],
            'lifetime' => (int) $a['lifetime_points'],
            'redeemed' => (int) $a['lifetime_redeemed'],
            'expired' => (int) $a['lifetime_expired'],
            'tier' => $summary['tier'],
            'nextTier' => $summary['nextTier']['name'] ?? $summary['tier'],
            'toNextTier' => $summary['nextTier'] ? max(0, $summary['nextTier']['at'] - (int) $a['lifetime_points']) : 0,
            'tiers' => array_map(static fn ($n, $at) => ['name' => $n, 'at' => $at], array_keys(self::TIERS), self::TIERS),
            'rewards' => $rewards,
            'next' => $locked ? ['reward' => $locked[0], 'remaining' => $locked[0]['needed']] : null,
            'redemptions' => array_map(static fn ($x) => $x + ['canCancel' => $x['status'] === 'pending'], $redemptions),
            'expiryMonths' => (int) Config::get('app.loyalty.expiry_months', 24),
            // How to earn, from the rules in force now (paused rules are left out).
            'ways' => array_values(array_filter(array_map(static function ($key) {
                $v = self::ruleValue($key, DB::now());
                if (bccomp($v, '0', 2) <= 0) {
                    return null;
                }
                $n = rtrim(rtrim($v, '0'), '.');
                return match ($key) {
                    'purchase' => ['label' => 'Buy a course', 'points' => "{$n} pts per PKR 100"],
                    'completion' => ['label' => 'Complete a course', 'points' => "{$n} pts (or the course's own points)"],
                    default => ['label' => 'Join TST (once)', 'points' => "{$n} pts"],
                };
            }, array_keys(self::RULES)))),
            'lastActivityAt' => $summary['lastActivityAt'],
            'settings' => ['minBalance' => (int) $s['min_balance'], 'maxPerMonth' => (int) $s['max_per_month']],
        ];
    }

    /** GET /api/me/loyalty/transactions (type, date_from/to, page, per_page) */
    public static function mineTransactions(Request $request): array
    {
        $student = self::ownStudent($request);
        return self::transactions($request, (int) $student['user_id']);
    }

    /** GET /api/me/loyalty/redemptions/{id} */
    public static function mineRedemption(Request $request, string $public): array
    {
        $student = self::ownStudent($request);
        return self::redemption($public, (int) $student['user_id']);
    }
}
