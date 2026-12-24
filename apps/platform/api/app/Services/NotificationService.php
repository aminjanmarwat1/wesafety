<?php

declare(strict_types=1);

namespace App\Services;

use App\Services\Mail\EmailNotifier;
use App\Services\Mail\MailSettingsService;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\SqlParams;
use App\Helpers\Str;

/**
 * User-facing notifications — the delivery layer on top of the audit trail.
 *
 *   business event → user_activity_logs (ActivityLog::insert) → NotificationService::fromActivity
 *                  → one row per recipient in `notifications`
 *
 * Only events that matter to someone become notifications (see route()). Recipients come from the
 * record itself (the learner of an order, the beneficiary of a commission, the owner of a payout…)
 * or, for staff work queues, from permissions (Super Admins always; other staff only with the
 * module permission). Routine actions do not notify their actor; critical Super Admin alerts
 * and explicitly requested personal escalation notices are narrow exceptions.
 *
 * Delivery is idempotent — UNIQUE (user_id, event_key) — and runs inside the caller's transaction,
 * so a rolled-back business operation leaves no notification behind. It never breaks that
 * operation: any error is logged and swallowed, except a deadlock (which already rolled the whole
 * transaction back, so the operation must fail as a whole).
 */
final class NotificationService
{
    private const CRITICAL_REVIEW_ACTIONS = ['wallets.reconciliation_mismatch', 'loyalty.reconciliation_mismatch', 'wallets.shortfall', 'commissions.rule_conflict', 'loyalty.reversal_shortfall'];
    /** Each event group → the category (tab) in each portal. */
    private const CATEGORY = [
        //               super_admin admin        affiliate      sales_agent    student
        'order' =>       ['order',   'orders',     'referrals',   'sales',       'order'],
        'enrollment' =>  ['order',   'students',   'referrals',   'sales',       'course'],
        'certificate' => ['order',   'students',   'referrals',   'sales',       'certificate'],
        'commission' =>  ['payout',  'financial',  'commissions', 'commissions', 'order'],
        'payout' =>      ['payout',  'financial',  'payouts',     'payouts',     'order'],
        'wallet' =>      ['payout',  'financial',  'payouts',     'payouts',     'order'],
        'affiliate' =>   ['partner', 'affiliates', 'system',      'system',      'announcement'],
        'referral' =>    ['partner', 'affiliates', 'referrals',   'sales',       'announcement'],
        'lead' =>        ['partner', 'affiliates', 'system',      'leads',       'announcement'],
        'target' =>      ['partner', 'affiliates', 'system',      'sales',       'announcement'],
        'loyalty' =>     ['payout',  'financial',  'system',      'system',      'reward'],
        'student' =>     ['order',   'students',   'system',      'sales',       'announcement'],
        'security' =>    ['system',  'system',     'system',      'system',      'announcement'],
        'system' =>      ['system',  'system',     'system',      'system',      'announcement'],
        // Stage 1.3.11: website enquiries (Super Admins: "Partner Network" tab and the "Affiliates & agents" email
        // switch, like CRM leads; sales agents: "Leads" tab, "New Lead" switch). Same columns as 'lead'.
        'enquiry' =>     ['partner', 'affiliates', 'system',      'leads',       'announcement'],
    ];
    private const PORTAL_INDEX = ['super_admin' => 0, 'admin' => 1, 'affiliate' => 2, 'sales_agent' => 3, 'student' => 4];

    /** Tabs of each portal's notification page (plus "all" / "unread"). */
    public const TABS = [
        'super_admin' => ['payout', 'order', 'partner', 'system'],
        'admin' => ['system', 'orders', 'students', 'affiliates', 'financial'],
        'affiliate' => ['commissions', 'referrals', 'payouts', 'system'],
        'sales_agent' => ['leads', 'sales', 'commissions', 'payouts', 'system'],
        'student' => ['course', 'order', 'certificate', 'reward', 'announcement'],
    ];

    /** Default preferences per portal (the Settings → Notifications sections). */
    public const DEFAULTS = [
        'admin' => [
            'channels' => [
                'orders' => ['inApp' => true, 'email' => false], 'students' => ['inApp' => true, 'email' => false],
                'affiliates' => ['inApp' => true, 'email' => true], 'financial' => ['inApp' => true, 'email' => true],
                'system' => ['inApp' => true, 'email' => true],
            ],
            'digest' => 'off', 'digestTime' => '08:00', 'quietHours' => false, 'quietFrom' => '22:00', 'quietTo' => '07:00',
            'escalations' => false, 'showBadge' => true, 'sound' => false,
        ],
        'affiliate' => ['email' => true, 'referrals' => true, 'commissions' => true, 'payouts' => true, 'campaigns' => true],
        'sales_agent' => ['newLead' => true, 'followUp' => true, 'order' => true, 'commission' => true, 'payout' => true, 'target' => true, 'email' => false],
        'student' => ['email' => true, 'course' => true, 'certificate' => true, 'order' => true, 'reward' => true, 'announcement' => true],
    ];

    private const PAGE_SIZES = [5, 6, 8, 10, 20, 25, 50];

    private static bool $muted = false;

    /** @var array<int, array{portal: string, active: bool}|null> */
    private static array $users = [];

    // ================================================================== delivery

    /** Called by ActivityLog::insert for every audit row. Never throws (except a deadlock). */
    public static function fromActivity(int $logId, ?int $actorId, string $action, ?string $targetType, ?int $targetId, ?array $meta): void
    {
        if (self::$muted) {
            return;
        }
        try {
            foreach (self::route($logId, $actorId, $action, $targetType, $targetId, $meta ?? []) as $n) {
                self::deliver($n + ['actor' => $actorId]);
            }
            // Account emails that have no in-app notification (welcome, invitations, request received).
            self::queueEmail(static fn () => EmailNotifier::fromActivity($action, $actorId, $targetId, $meta ?? []));
        } catch (\Throwable $e) {
            self::failed($e, $action);
        }
    }

    /** Points earned (not an audit event of its own — called by LoyaltyService after posting). */
    public static function loyaltyEarned(int $userId, int $points, string $description, int $txId): void
    {
        try {
            self::deliver([
                'to' => $userId, 'group' => 'loyalty', 'type' => 'loyalty.points_earned', 'severity' => 'success',
                'title' => 'You earned ' . number_format($points) . ' loyalty ' . ($points === 1 ? 'point' : 'points'),
                'body' => mb_substr($description, 0, 300), 'kind' => 'loyalty', 'entity' => ['loyalty_transaction', LoyaltyService::txNumber($txId)],
                'key' => "loyalty-earned:{$txId}",
            ]);
        } catch (\Throwable $e) {
            self::failed($e, 'loyalty.points_earned');
        }
    }

    /** Follow-ups due within the next hour (CLI: api/database/notify-due.php). Returns how many were sent. */
    public static function followUpsDue(): int
    {
        $sent = 0;
        $rows = DB::all(
            "SELECT f.id, f.lead_id, f.due_at, l.sales_agent_id, l.full_name
               FROM sales_follow_ups f JOIN sales_leads l ON l.id = f.lead_id
              WHERE f.status = 'due' AND f.due_at <= ? AND l.deleted_at IS NULL AND l.sales_agent_id IS NOT NULL",
            [gmdate('Y-m-d H:i:s', time() + 3600)],
        );
        foreach ($rows as $f) {
            $sent += self::deliver([
                'to' => (int) $f['sales_agent_id'], 'group' => 'lead', 'type' => 'sales.follow_up_due', 'severity' => 'warning',
                'title' => 'Follow-up due', 'body' => "Follow up with {$f['full_name']} (" . SalesService::leadNumber((int) $f['lead_id']) . ').',
                'kind' => 'lead', 'entity' => ['lead', SalesService::leadNumber((int) $f['lead_id'])], 'key' => "follow-up-due:{$f['id']}",
            ]) ? 1 : 0;
        }
        return $sent;
    }

    /**
     * Inserts one notification (unless the recipient switched the category off, or it was already
     * delivered). Keys: to, group, type, title, body, kind (link target), entity [type, id],
     * key (idempotency), severity, priority, details, actor. Returns true when a row was added.
     */
    public static function deliver(array $n): bool
    {
        if (self::$muted) {
            return false;
        }
        $to = (int) $n['to'];
        $u = self::user($to);
        if ($u === null || !$u['active']) {
            return false;
        }
        $portal = $u['portal'];
        $personal=self::personalEscalationType((string)$n['type']);
        if ($personal && ($portal!=='admin' || ($n['actor'] ?? null)!==$to || !self::preferencesFor($to,$portal)['escalations'])) return false;
        if (($n['actor'] ?? null)===$to && !$personal
            && !($portal==='super_admin' && in_array((string)$n['type'],array_map(static fn(string $action): string => 'system.'.str_replace('.','_',$action),self::CRITICAL_REVIEW_ACTIONS),true))) return false;
        $category = self::CATEGORY[$n['group']][self::PORTAL_INDEX[$portal]];
        [$entityType, $entityId] = $n['entity'] ?? [null, null];
        $link = self::link($portal, $n['kind'] ?? $n['group'], $entityId);
        // Email and in-app switches are independent. The outbox event key deduplicates copies.
        if (!self::wants($to, $portal, $category, $n['type'], $n['group'])) {
            self::queueEmail(static fn () => EmailNotifier::fromNotification($n, $portal, self::CATEGORY[$n['group']][self::PORTAL_INDEX['admin']], $link));
            return false;
        }
        $added = DB::query(
            'INSERT IGNORE INTO notifications (uuid, user_id, category, type, severity, priority, title, body, link_url, entity_type, entity_id,
                    actor_user_id, event_key, details, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [Str::uuid(), $to, $category, $n['type'], $n['severity'] ?? 'info', $n['priority'] ?? 'normal', mb_substr($n['title'], 0, 150),
                $n['body'] !== null ? mb_substr((string) $n['body'], 0, 500) : null,
                $link, $entityType, $entityId, $n['actor'] ?? null, $n['key'],
                !empty($n['details']) ? json_encode($n['details'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null, DB::now()],
        )->rowCount() > 0;
        self::queueEmail(static fn () => EmailNotifier::fromNotification($n, $portal, self::CATEGORY[$n['group']][self::PORTAL_INDEX['admin']], $link));
        return $added;
    }

    /** Optional mail work cannot deadlock/roll back the business transaction. */
    private static function queueEmail(callable $fn): void
    {
        DB::afterCommit(static function () use ($fn): void {
            try {
                $fn();
            } catch (\Throwable) {
                // Exception text may contain SQL parameters, credentials or links.
                error_log('Optional notification email could not be queued; business operation remains committed.');
            }
        });
    }

    /** Runs $fn without generating notifications (bulk back-fills). */
    public static function muted(callable $fn): mixed
    {
        $before = self::$muted;
        self::$muted = true;
        try {
            return $fn();
        } finally {
            self::$muted = $before;
        }
    }

    private static function failed(\Throwable $e, string $action): void
    {
        // A deadlock has already rolled the caller's transaction back: let the operation fail as a whole.
        if ($e instanceof \PDOException && in_array((string) ($e->errorInfo[1] ?? ''), ['1213'], true)) {
            throw $e;
        }
        error_log(sprintf('[%s] notification for %s skipped: %s', gmdate('c'), $action, $e->getMessage()));
    }

    /**
     * Who hears about an audit event, and what they're told.
     * @return list<array<string, mixed>>
     */
    private static function route(int $logId, ?int $actorId, string $action, ?string $targetType, ?int $targetId, array $meta): array
    {
        $pkr = static fn ($v) => 'PKR ' . number_format((float) $v, 0);
        $out = [];
        switch (true) {
            // ------------------------------------------------------------ orders & payments
            case $action === 'orders.payment_status_changed' && ($meta['to'] ?? '') === 'paid' && $targetId !== null:
                if ($o = self::order($targetId)) {
                    $out[] = ['to' => $o['student_user_id'], 'group' => 'order', 'type' => 'order.paid', 'severity' => 'success', 'kind' => 'order',
                        'title' => 'Payment confirmed', 'body' => "Your order {$o['order_number']} ({$o['course']}) is paid in full.",
                        'entity' => ['order', $o['order_number']], 'key' => "order-paid:{$targetId}"];
                }
                break;
            case $action === 'orders.refunded' && $targetId !== null:
                if ($o = self::order($targetId)) {
                    $out[] = ['to' => $o['student_user_id'], 'group' => 'order', 'type' => 'order.refunded', 'severity' => 'info', 'kind' => 'order',
                        'title' => 'Refund processed', 'body' => $pkr($meta['amount'] ?? 0) . " was refunded on order {$o['order_number']}.",
                        'entity' => ['order', $o['order_number']], 'key' => "order-refunded:{$logId}"];
                }
                break;
            case $action === 'payments.failed' && $targetId !== null:
                if ($o = self::order($targetId)) {
                    $out[] = ['to' => $o['student_user_id'], 'group' => 'order', 'type' => 'payment.failed', 'severity' => 'error', 'kind' => 'order',
                        'title' => 'Payment not received', 'body' => "A payment on order {$o['order_number']} could not be confirmed.",
                        'entity' => ['order', $o['order_number']], 'key' => 'payment-failed:' . ($meta['payment'] ?? $logId)];
                }
                break;
            case $action === 'payments.created' && ($meta['status'] ?? '') === 'pending' && $targetId !== null:
                if ($o = self::order($targetId)) {
                    foreach (self::staff('payments.create', $actorId) as $uid) {
                        $out[] = ['to' => $uid, 'group' => 'order', 'type' => 'payment.awaiting_verification', 'severity' => 'warning', 'priority' => 'high', 'kind' => 'order',
                            'title' => 'Payment awaiting verification', 'body' => $pkr($meta['amount'] ?? 0) . " recorded on {$o['order_number']}" . ($o['agent_name'] ? " by {$o['agent_name']}" : '') . ' needs checking.',
                            'entity' => ['order', $o['order_number']], 'key' => 'payment-pending:' . ($meta['payment'] ?? $logId),
                            'details' => [['label' => 'Order', 'value' => $o['order_number']], ['label' => 'Amount', 'value' => $pkr($meta['amount'] ?? 0)], ['label' => 'Reference', 'value' => (string) ($meta['payment'] ?? '—')]]];
                    }
                }
                break;
            case $action === 'payments.confirmed' && $targetId !== null:
                $o = self::order($targetId);
                if ($o && $o['agent_id']) {
                    $out[] = ['to' => $o['agent_id'], 'group' => 'order', 'type' => 'sale.payment_verified', 'severity' => 'success', 'kind' => 'order',
                        'title' => 'Payment verified', 'body' => $pkr($meta['amount'] ?? 0) . " on {$o['order_number']} ({$o['student_name']}) was verified.",
                        'entity' => ['order', $o['order_number']], 'key' => 'payment-verified:' . ($meta['payment'] ?? $logId)];
                }
                break;

            // ------------------------------------------------------------ enrollments
            case in_array($action, ['enrollments.activated', 'enrollments.suspended', 'enrollments.completed', 'enrollments.cancelled'], true) && $targetId !== null:
                $e = DB::first('SELECT e.enrollment_code, e.certificate_code, s.user_id, c.title FROM enrollments e JOIN students s ON s.id = e.student_id JOIN courses c ON c.id = e.course_id WHERE e.id = ?', [$targetId]);
                if ($e && $e['user_id']) {
                    $verb = substr($action, 12);
                    $cert = $verb === 'completed' && $e['certificate_code'];
                    [$title, $body, $severity] = match ($verb) {
                        'activated' => [($meta['from'] ?? '') === 'suspended' ? 'Enrollment resumed' : 'Enrollment active', "You can now study {$e['title']}.", 'success'],
                        'suspended' => ['Enrollment paused', "Your enrollment in {$e['title']} is on hold.", 'warning'],
                        'completed' => ['Course completed', "Congratulations — you completed {$e['title']}." . ($cert ? ' Your certificate is ready.' : ''), 'success'],
                        default => ['Enrollment cancelled', "Your enrollment in {$e['title']} was cancelled.", 'warning'],
                    };
                    $once = ($verb === 'activated' && ($meta['from'] ?? '') === 'pending') || in_array($verb, ['completed', 'cancelled'], true);
                    $out[] = ['to' => (int) $e['user_id'], 'group' => $cert ? 'certificate' : 'enrollment', 'type' => "enrollment.{$verb}", 'severity' => $severity,
                        'kind' => $cert ? 'certificate' : 'enrollment', 'title' => $title, 'body' => $body, 'entity' => ['enrollment', $e['enrollment_code']],
                        'key' => "enrollment-{$verb}:{$targetId}" . ($once ? '' : ":{$logId}")];
                }
                break;

            // ------------------------------------------------------------ commissions (affiliates and sales agents)
            case in_array($action, ['commissions.created', 'commissions.available', 'commissions.reversed', 'commissions.cancelled', 'commissions.adjusted'], true) && $targetId !== null:
                $c = DB::first('SELECT c.beneficiary_user_id, c.source_type, c.amount, c.reversed_amount, o.order_number FROM commissions c JOIN orders o ON o.id = c.order_id WHERE c.id = ?', [$targetId]);
                if ($c) {
                    $num = CommissionService::number($targetId);
                    $live = (float) $c['amount'] - (float) $c['reversed_amount'];
                    $verb = substr($action, 12);
                    [$title, $body, $severity] = match ($verb) {
                        'created' => ['Commission pending', $pkr($c['amount']) . " commission on {$c['order_number']} is in its validation period.", 'info'],
                        'available' => ['Commission available', $pkr($live) . " from {$c['order_number']} is now available in your wallet.", 'success'],
                        'adjusted' => ['Commission adjusted', "A refund on {$c['order_number']} reduced commission {$num} to " . $pkr($live) . '.', 'warning'],
                        default => ['Commission ' . ($verb === 'reversed' ? 'reversed' : 'cancelled'), "Commission {$num} on {$c['order_number']} was {$verb}.", 'warning'],
                    };
                    $out[] = ['to' => (int) $c['beneficiary_user_id'], 'group' => 'commission', 'type' => "commission.{$verb}", 'severity' => $severity, 'kind' => 'commission',
                        'title' => $title, 'body' => $body, 'entity' => ['commission', $num], 'key' => "commission-{$verb}:{$targetId}" . ($verb === 'adjusted' ? ":{$logId}" : '')];
                }
                break;

            // ------------------------------------------------------------ wallets (manual adjustments and holds only; commission credits notify above)
            case in_array($action, ['wallets.adjusted', 'wallets.status_changed'], true) && $targetId !== null:
                $w = DB::first('SELECT user_id FROM wallets WHERE id = ?', [$targetId]);
                if ($w) {
                    $credit = ($meta['direction'] ?? '') === 'credit';
                    [$type, $title, $body, $severity] = $action === 'wallets.adjusted'
                        ? [$credit ? 'wallet.credited' : 'wallet.debited', $credit ? 'Wallet credited' : 'Wallet debited',
                            ($credit ? 'An adjustment added ' : 'An adjustment deducted ') . $pkr($meta['amount'] ?? 0) . ($credit ? ' to' : ' from') . ' your wallet.', $credit ? 'success' : 'warning']
                        : ['wallet.' . (($meta['to'] ?? '') === 'on_hold' ? 'on_hold' : 'released'), ($meta['to'] ?? '') === 'on_hold' ? 'Wallet on hold' : 'Wallet released',
                            ($meta['to'] ?? '') === 'on_hold' ? 'Payouts from your wallet are paused for now.' : 'Your wallet is active again.', ($meta['to'] ?? '') === 'on_hold' ? 'warning' : 'success'];
                    $out[] = ['to' => (int) $w['user_id'], 'group' => 'wallet', 'type' => $type, 'severity' => $severity, 'kind' => 'wallet', 'title' => $title, 'body' => $body,
                        'entity' => ['wallet', WalletService::number($targetId)], 'key' => "wallet:{$logId}"];
                }
                break;

            // ------------------------------------------------------------ payouts
            case str_starts_with($action, 'payouts.') && $targetId !== null:
                $p = DB::first('SELECT p.user_id, p.amount, p.owner_type, p.status, u.full_name FROM payout_requests p JOIN users u ON u.id = p.user_id WHERE p.id = ?', [$targetId]);
                if (!$p) {
                    break;
                }
                $num = PayoutService::number($targetId);
                $verb = substr($action, 8);
                if ($verb === 'requested') {
                    $out[] = ['to' => (int) $p['user_id'], 'group' => 'payout', 'type' => 'payout.requested', 'severity' => 'info', 'kind' => 'payout',
                        'title' => 'Payout requested', 'body' => $pkr($p['amount']) . " payout {$num} was submitted for review.", 'entity' => ['payout', $num], 'key' => "payout-requested:{$targetId}"];
                    foreach (self::staff('payouts.approve', $actorId) as $uid) {
                        $out[] = ['to' => $uid, 'group' => 'payout', 'type' => 'payout.review', 'severity' => 'warning', 'priority' => 'high', 'kind' => 'payout',
                            'title' => 'Payout request to review', 'body' => "{$p['full_name']} requested " . $pkr($p['amount']) . " ({$num}).", 'entity' => ['payout', $num],
                            'key' => "payout-requested:{$targetId}",
                            'details' => [['label' => 'Payout', 'value' => $num], ['label' => 'Amount', 'value' => $pkr($p['amount'])], ['label' => 'Recipient', 'value' => $p['owner_type'] === 'affiliate' ? 'Affiliate' : 'Sales agent']]];
                    }
                    break;
                }
                $text = match ($verb) {
                    'approved' => ['Payout approved', "Payout {$num} (" . $pkr($p['amount']) . ') was approved.', 'success'],
                    'processing' => ['Payout sent for payment', "Payout {$num} is being paid.", 'info'],
                    'completed' => ['Payout paid', $pkr($p['amount']) . " (payout {$num}) has been paid to your account.", 'success'],
                    'rejected' => ['Payout rejected', "Payout {$num} was rejected; " . $pkr($p['amount']) . ' is back in your wallet.', 'error'],
                    'failed' => ['Payout failed', "Payout {$num} could not be paid; " . $pkr($p['amount']) . ' is back in your wallet.', 'error'],
                    'cancelled' => ($meta['by'] ?? 'staff') === 'staff' ? ['Payout cancelled', "Payout {$num} was cancelled; " . $pkr($p['amount']) . ' is back in your wallet.', 'warning'] : null,
                    default => null,
                };
                if ($text) {
                    $out[] = ['to' => (int) $p['user_id'], 'group' => 'payout', 'type' => "payout.{$verb}", 'severity' => $text[2], 'kind' => 'payout',
                        'title' => $text[0], 'body' => $text[1], 'entity' => ['payout', $num], 'key' => "payout-{$verb}:{$targetId}"];
                }
                break;

            // ------------------------------------------------------------ affiliates & referrals
            case $action === 'affiliates.registered' && $targetId !== null:
                $a = DB::first('SELECT a.partner_code, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ?', [$targetId]);
                if ($a) {
                    foreach (self::staff('affiliates.approve', $actorId) as $uid) {
                        $out[] = ['to' => $uid, 'group' => 'affiliate', 'type' => 'affiliate.applied', 'severity' => 'info', 'priority' => 'high', 'kind' => 'affiliate',
                            'title' => 'New affiliate application', 'body' => "{$a['full_name']} ({$a['partner_code']}) applied to become an affiliate.",
                            'entity' => ['affiliate', AffiliateService::number($targetId)], 'key' => "affiliate-applied:{$targetId}"];
                    }
                }
                break;
            case in_array($action, ['affiliates.approved', 'affiliates.rejected', 'affiliates.suspended', 'affiliates.activated', 'affiliates.deactivated'], true) && $targetId !== null:
                $uid = DB::value('SELECT user_id FROM affiliates WHERE id = ?', [$targetId]);
                if ($uid) {
                    $verb = substr($action, 11);
                    [$title, $body, $severity] = match ($verb) {
                        'approved' => ['Application approved', 'Welcome aboard — your affiliate account is active and your referral link is ready.', 'success'],
                        'rejected' => ['Application not approved', 'Your affiliate application was not approved.', 'error'],
                        'suspended' => ['Account suspended', 'Your affiliate account is suspended. New referrals will not earn commission.', 'warning'],
                        'activated' => ['Account reactivated', 'Your affiliate account is active again.', 'success'],
                        default => ['Account deactivated', 'Your affiliate account was deactivated.', 'warning'],
                    };
                    $out[] = ['to' => (int) $uid, 'group' => 'affiliate', 'type' => "affiliate.{$verb}", 'severity' => $severity, 'kind' => 'system',
                        'title' => $title, 'body' => $body, 'entity' => ['affiliate', AffiliateService::number($targetId)], 'key' => "affiliate-{$verb}:{$targetId}:{$logId}"];
                }
                break;
            case in_array($action, ['referrals.attributed', 'referrals.converted'], true) && $targetId !== null:
                $uid = DB::value('SELECT a.user_id FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id WHERE r.id = ?', [$targetId]);
                if ($uid) {
                    $converted = $action === 'referrals.converted';
                    $out[] = ['to' => (int) $uid, 'group' => 'referral', 'type' => $converted ? 'referral.converted' : 'referral.signed_up', 'severity' => $converted ? 'success' : 'info',
                        'kind' => 'referral', 'title' => $converted ? 'Referral converted' : 'New referral',
                        'body' => $converted ? 'A learner you referred has paid for a course.' : 'A new learner ' . (($meta['via'] ?? '') === 'registration' ? 'signed up' : 'signed in') . ' through your referral link.',
                        'entity' => ['referral', ReferralService::number($targetId)], 'key' => ($converted ? 'referral-converted:' : 'referral-attributed:') . $targetId];
                }
                break;

            // ------------------------------------------------------------ sales agents
            case in_array($action, ['sales.lead_assigned', 'sales.lead_reassigned'], true) && $targetId !== null && isset($meta['lead']):
                $out[] = ['to' => $targetId, 'group' => 'lead', 'type' => 'sales.lead_assigned', 'severity' => 'info', 'kind' => 'lead',
                    'title' => 'New lead assigned', 'body' => "Lead {$meta['lead']} was assigned to you.", 'entity' => ['lead', (string) $meta['lead']],
                    'key' => "lead-assigned:{$meta['lead']}:{$targetId}"];
                break;
            // ------------------------------------------------------------ website enquiries (Stage 1.3.11)
            // New → the market's enquiry team (Super Admins); assigned → the lead's sales agent; closed / reopened →
            // the rest of the enquiry team. Recipients and content: Enquiries\EnquiryNotifications.
            case in_array($action, ['enquiries.received', 'enquiries.assigned', 'enquiries.status'], true):
                $out = \App\Services\Enquiries\EnquiryNotifications::forActivity($logId, $actorId, $action, $targetType, $targetId, $meta);
                break;
            case $action === 'sales_agents.target_changed' && $targetId !== null:
                $out[] = ['to' => $targetId, 'group' => 'target', 'type' => 'sales.target_set', 'severity' => 'info', 'kind' => 'target',
                    'title' => 'Monthly target updated', 'body' => 'Your revenue target for ' . ($meta['period'] ?? 'this month') . ' is now ' . $pkr($meta['to'] ?? 0) . '.',
                    'entity' => ['sales_target', (string) ($meta['period'] ?? '')], 'key' => "target:{$targetId}:{$logId}"];
                break;

            // ------------------------------------------------------------ loyalty
            case $action === 'loyalty.redemption_requested' && $targetId !== null:
                $x = DB::first('SELECT status, reward_name, points FROM loyalty_redemptions WHERE id = ?', [$targetId]);
                if ($x && $x['status'] === 'pending') {
                    foreach (self::staff('loyalty.redemptions', $actorId) as $uid) {
                        $out[] = ['to' => $uid, 'group' => 'loyalty', 'type' => 'loyalty.redemption_review', 'severity' => 'info', 'kind' => 'redemption',
                            'title' => 'Reward redemption to approve', 'body' => "{$x['reward_name']} for " . number_format((int) $x['points']) . ' points is waiting for approval.',
                            'entity' => ['redemption', LoyaltyService::redemptionNumber($targetId)], 'key' => "redemption-requested:{$targetId}"];
                    }
                }
                break;
            case in_array($action, ['loyalty.redemption_approved', 'loyalty.redemption_rejected', 'loyalty.redemption_completed'], true) && $targetId !== null:
                $x = DB::first('SELECT user_id, reward_name, points FROM loyalty_redemptions WHERE id = ?', [$targetId]);
                if ($x) {
                    $verb = substr($action, 19);
                    [$title, $body, $severity] = match ($verb) {
                        'approved' => ['Reward approved', "Your {$x['reward_name']} redemption was approved.", 'success'],
                        'completed' => ['Reward delivered', "Your {$x['reward_name']} has been delivered.", 'success'],
                        default => ['Reward not approved', "Your {$x['reward_name']} redemption was rejected; " . number_format((int) $x['points']) . ' points were returned.', 'warning'],
                    };
                    $out[] = ['to' => (int) $x['user_id'], 'group' => 'loyalty', 'type' => "loyalty.redemption_{$verb}", 'severity' => $severity, 'kind' => 'loyalty',
                        'title' => $title, 'body' => $body, 'entity' => ['redemption', LoyaltyService::redemptionNumber($targetId)], 'key' => "redemption-{$verb}:{$targetId}"];
                }
                break;
            case in_array($action, ['loyalty.points_adjusted', 'loyalty.tier_changed'], true) && $targetId !== null:
                $uid = DB::value('SELECT user_id FROM loyalty_accounts WHERE id = ?', [$targetId]);
                if ($uid) {
                    $tier = $action === 'loyalty.tier_changed';
                    $pts = (int) ($meta['points'] ?? 0);
                    $out[] = ['to' => (int) $uid, 'group' => 'loyalty', 'type' => $tier ? 'loyalty.tier_changed' : 'loyalty.points_adjusted', 'severity' => $tier || $pts > 0 ? 'success' : 'info',
                        'kind' => 'loyalty', 'title' => $tier ? 'New loyalty tier: ' . ($meta['to'] ?? '') : 'Loyalty points adjusted',
                        'body' => $tier ? 'You moved up to the ' . ($meta['to'] ?? '') . ' tier.' : ($pts >= 0 ? 'We added ' : 'We removed ') . number_format(abs($pts)) . ' points ' . ($pts >= 0 ? 'to' : 'from') . ' your balance.',
                        'entity' => ['loyalty_account', (string) $targetId], 'key' => $tier ? "tier:{$targetId}:" . ($meta['to'] ?? '') : "points-adjusted:{$logId}"];
                }
                break;

            // ------------------------------------------------------------ security (to the account holder)
            case in_array($action, ['auth.password_changed', 'auth.password_change_forced'], true) && $actorId !== null:
                $out[] = ['to' => $actorId, 'actor' => null, 'group' => 'security', 'type' => 'security.password_changed', 'severity' => 'info', 'kind' => 'security',
                    'title' => 'Password changed', 'body' => 'Your password was changed. If this wasn’t you, contact support right away.', 'entity' => ['user', (string) $actorId],
                    'key' => "password-changed:{$logId}"];
                break;
            case $action === 'team.password_reset' && $targetId !== null:
                $out[] = ['to' => $targetId, 'group' => 'security', 'type' => 'security.password_reset', 'severity' => 'warning', 'kind' => 'security',
                    'title' => 'Password reset by an administrator', 'body' => 'An administrator reset your password. Choose a new one when you sign in.',
                    'entity' => ['user', (string) $targetId], 'key' => "password-reset:{$logId}"];
                break;

            // ------------------------------------------------------------ support requests
            // New request / requester follow-up → the staff who can see it (Admin-sent: Super Admins only).
            case in_array($action, ['support.requested', 'support.message_added'], true) && $targetId !== null:
                $s = DB::first('SELECT id, subject, requester_portal, requester_user_id FROM support_requests WHERE id = ?', [$targetId]);
                if ($s && (int) $s['requester_user_id'] === $actorId) {
                    $no = SupportService::number((int) $s['id']);
                    $to = $s['requester_portal'] === 'admin' ? self::superAdmins() : self::staff('support.view', $actorId);
                    $new = $action === 'support.requested';
                    foreach ($to as $uid) {
                        $out[] = ['to' => $uid, 'group' => 'system', 'type' => $new ? 'support.requested' : 'support.follow_up', 'severity' => 'info',
                            'priority' => $new ? 'high' : 'normal', 'kind' => 'support_inbox',
                            'title' => $new ? 'New support request' : 'New message on a support request',
                            'body' => "{$no} · " . mb_substr((string) $s['subject'], 0, 120), 'entity' => ['support_request', $no], 'key' => "support:{$logId}"];
                    }
                }
                break;
            // Staff reply / status change → the requester (never internal notes).
            case in_array($action, ['support.replied', 'support.status_changed'], true) && $targetId !== null && ($meta['by'] ?? 'staff') === 'staff':
                $s = DB::first('SELECT id, subject, requester_user_id FROM support_requests WHERE id = ?', [$targetId]);
                if ($s) {
                    $no = SupportService::number((int) $s['id']);
                    $replied = $action === 'support.replied';
                    $resolved = ($meta['to'] ?? '') === 'resolved';
                    $out[] = ['to' => (int) $s['requester_user_id'], 'group' => 'system', 'type' => $replied ? 'support.replied' : 'support.status_changed',
                        'severity' => $resolved ? 'success' : 'info', 'kind' => 'support_request',
                        'title' => $replied ? 'TST Support replied' : ($resolved ? 'Support request resolved' : 'Support request updated'),
                        'body' => "{$no} · " . mb_substr((string) $s['subject'], 0, 120), 'entity' => ['support_request', $no], 'key' => "support:{$logId}"];
                }
                break;

            // ------------------------------------------------------------ staff queues
            case $action === 'auth.registered' && $actorId !== null:
                $s = DB::first('SELECT student_code, full_name FROM students WHERE user_id = ?', [$actorId]);
                if ($s) {
                    foreach (self::staff('students.view', $actorId) as $uid) {
                        $out[] = ['to' => $uid, 'group' => 'student', 'type' => 'student.registered', 'severity' => 'info', 'kind' => 'student',
                            'title' => 'New learner registered', 'body' => "{$s['full_name']} ({$s['student_code']}) created a learner account.",
                            'entity' => ['student', $s['student_code']], 'key' => "learner-registered:{$actorId}"];
                    }
                }
                break;
            case in_array($action, self::CRITICAL_REVIEW_ACTIONS, true):
                foreach (self::superAdmins() as $uid) {
                    $out[] = ['to' => $uid, 'group' => 'system', 'type' => 'system.' . str_replace('.', '_', $action), 'severity' => 'error', 'priority' => 'high', 'kind' => 'system',
                        'title' => match ($action) {
                            'wallets.reconciliation_mismatch' => 'Wallet reconciliation mismatch', 'loyalty.reconciliation_mismatch' => 'Loyalty reconciliation mismatch',
                            'wallets.shortfall' => 'Wallet reversal shortfall', 'commissions.rule_conflict' => 'Commission rule conflict', default => 'Loyalty reversal shortfall',
                        },
                        'body' => 'Needs attention — see the activity log for details.', 'entity' => [$targetType, $targetId !== null ? (string) $targetId : null],
                        'key' => "alert:{$action}:" . ($targetId ?? 0) . ':' . Dates::today()];
                }
                $actor=$actorId!==null ? DB::first("SELECT u.status,u.deleted_at,r.slug FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?",[$actorId]) : null;
                if ($actor && $actor['status']==='active' && $actor['deleted_at']===null && $actor['slug']==='admin'
                    && self::preferencesFor($actorId,'admin')['escalations']) {
                    $out[]=['to'=>$actorId,'group'=>'system','type'=>'system.personal_escalation_'.str_replace('.','_',$action),
                        'severity'=>'warning','priority'=>'high','kind'=>'system',
                        'title'=>'Your operation needs Super Admin review',
                        'body'=>'A reconciliation, reversal shortfall or rule conflict requires review. Check the activity log or contact a Super Admin. Review and delivery have not been confirmed.',
                        'entity'=>[$targetType,$targetId!==null ? (string)$targetId : null],
                        'key'=>'personal-escalation:'.$action.':'.($targetId ?? 0).':'.Dates::today()];
                }
                break;
        }
        return $out;
    }

    // ------------------------------------------------------------------ recipients

    public static function personalEscalationType(string $type): bool
    {
        return in_array($type,array_map(static fn(string $action): string => 'system.personal_escalation_'.str_replace('.','_',$action),self::CRITICAL_REVIEW_ACTIONS),true);
    }

    /** @return array{portal: string, active: bool}|null */
    private static function user(int $id): ?array
    {
        if (!array_key_exists($id, self::$users)) {
            $u = DB::first('SELECT u.status, u.deleted_at, r.slug, r.portal FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [$id]);
            self::$users[$id] = $u === null ? null : [
                'portal' => match (true) {
                    $u['slug'] === 'super_admin' => 'super_admin',
                    $u['portal'] === 'affiliate' => 'affiliate',
                    $u['portal'] === 'sales_agent' => 'sales_agent',
                    $u['portal'] === 'student' => 'student',
                    default => 'admin',
                },
                'active' => $u['deleted_at'] === null && in_array($u['status'], ['active', 'pending'], true),
            ];
        }
        return self::$users[$id];
    }

    /** Super Admins plus active staff whose role holds $permission (never $exclude). @return list<int> */
    private static function staff(string $permission, ?int $exclude): array
    {
        $ids = array_map('intval', array_column(DB::all(
            "SELECT DISTINCT u.id FROM users u JOIN roles r ON r.id = u.role_id
               LEFT JOIN role_permissions rp ON rp.role_id = r.id LEFT JOIN permissions p ON p.id = rp.permission_id AND p.name = ?
              WHERE u.status = 'active' AND u.deleted_at IS NULL AND r.portal IN ('super_admin', 'admin', 'staff')
                AND (r.slug = 'super_admin' OR p.id IS NOT NULL)",
            [$permission],
        ), 'id'));
        return array_values(array_filter($ids, static fn ($id) => $id !== $exclude));
    }

    /** @return list<int> */
    private static function superAdmins(): array
    {
        return array_map('intval', array_column(DB::all("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.status = 'active' AND u.deleted_at IS NULL"), 'id'));
    }

    /** @return array{order_number: string, student_user_id: int, student_name: string, course: string, agent_id: ?int, agent_name: ?string}|null */
    private static function order(int $id): ?array
    {
        $o = DB::first(
            "SELECT o.order_number, s.user_id, s.full_name, so.sales_agent_id, ag.full_name AS agent_name,
                    (SELECT c.title FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS course
               FROM orders o JOIN students s ON s.id = o.student_id LEFT JOIN sales_orders so ON so.order_id = o.id LEFT JOIN users ag ON ag.id = so.sales_agent_id
              WHERE o.id = ?",
            [$id],
        );
        return $o === null ? null : [
            'order_number' => $o['order_number'], 'student_user_id' => (int) $o['user_id'], 'student_name' => $o['full_name'], 'course' => (string) ($o['course'] ?? 'your course'),
            'agent_id' => $o['sales_agent_id'] !== null ? (int) $o['sales_agent_id'] : null, 'agent_name' => $o['agent_name'],
        ];
    }

    // ------------------------------------------------------------------ preferences & links

    /** Whether the recipient wants in-app notifications for this category (security / system always). */
    private static function wants(int $userId, string $portal, string $category, string $type, string $group): bool
    {
        if (in_array($group, ['security', 'system'], true) || $portal === 'super_admin') {
            return true;
        }
        $p = self::preferencesFor($userId, $portal);
        return match ($portal) {
            'admin' => $category === 'system' || (bool) ($p['channels'][$category]['inApp'] ?? true),
            'affiliate' => $category === 'system' || (bool) ($p[$category] ?? true),
            'sales_agent' => match (true) {
                $type === 'sales.follow_up_due' => (bool) $p['followUp'],
                $type === 'sales.target_set' => (bool) $p['target'],
                default => (bool) ($p[['leads' => 'newLead', 'sales' => 'order', 'commissions' => 'commission', 'payouts' => 'payout'][$category] ?? ''] ?? true),
            },
            'student' => (bool) ($p[$category] ?? true),
            default => true,
        };
    }

    /** Where a notification opens, in the recipient's own portal. */
    private static function link(string $portal, string $kind, ?string $id): ?string
    {
        $e = $id !== null ? rawurlencode($id) : null;
        return match ($portal) {
            'super_admin' => match ($kind) {
                'order' => '/orders', 'student' => $e ? "/students/{$e}" : '/students', 'enrollment', 'certificate' => '/enrollments',
                'commission' => '/commissions', 'payout' => '/payouts', 'wallet' => '/wallets', 'affiliate', 'referral', 'system_affiliate' => '/affiliates',
                'redemption' => '/loyalty/redemptions', 'loyalty' => '/loyalty/points', 'lead', 'target' => '/sales-agents', 'security' => '/settings',
                'support_inbox', 'support_request' => $e ? "/help?request={$e}" : '/help', 'system'=>'/audit-logs',
                'enquiry' => $e ? "/enquiries?enquiry={$e}" : '/enquiries', default => '/dashboard',
            },
            'admin' => match ($kind) {
                'order' => $e ? "/admin/orders/{$e}" : '/admin/orders', 'enrollment', 'certificate' => $e ? "/admin/enrollments/{$e}" : '/admin/enrollments',
                'commission' => $e ? "/admin/commissions/{$e}" : '/admin/commissions', 'payout' => $e ? "/admin/payouts/{$e}" : '/admin/payouts',
                'wallet' => $e ? "/admin/wallets/{$e}" : '/admin/wallets', 'affiliate', 'referral' => $e && $kind === 'affiliate' ? "/admin/affiliates/{$e}" : '/admin/affiliates',
                'student' => $e ? "/admin/students/{$e}" : '/admin/students', 'redemption' => $e ? "/admin/loyalty/redemptions?rdm={$e}" : '/admin/loyalty/redemptions',
                'loyalty' => '/admin/loyalty', 'lead', 'target' => '/admin/sales-agents', 'security' => '/admin/profile',
                'support_inbox' => $e ? "/admin/support?request={$e}" : '/admin/support', 'support_request' => $e ? "/admin/help?request={$e}" : '/admin/help',
                'system'=>'/admin/dashboard/activity', default => '/admin/dashboard',
            },
            'affiliate' => match ($kind) {
                'order', 'referral', 'enrollment' => '/affiliate/referrals', 'commission' => '/affiliate/commissions', 'payout' => '/affiliate/payouts',
                'wallet' => '/affiliate/wallet', 'security' => '/affiliate/profile', 'support_request' => $e ? "/affiliate/help?view=contact&request={$e}" : '/affiliate/help?view=contact', default => '/affiliate/dashboard',
            },
            'sales_agent' => match ($kind) {
                'lead' => '/sales-agent/leads', 'enquiry_lead' => $e ? "/sales-agent/leads?lead={$e}" : '/sales-agent/leads', 'order', 'enrollment' => '/sales-agent/orders', 'commission' => '/sales-agent/commissions', 'payout' => '/sales-agent/payouts',
                'wallet' => '/sales-agent/wallet', 'target' => '/sales-agent/targets', 'security' => '/sales-agent/profile',
                'support_request' => $e ? "/sales-agent/help?view=contact&request={$e}" : '/sales-agent/help?view=contact', default => '/sales-agent/dashboard',
            },
            default => match ($kind) {
                'order' => '/student/orders', 'enrollment' => '/student/enrollments', 'certificate' => '/student/certificates', 'loyalty', 'redemption' => '/student/loyalty',
                'security' => '/student/profile', 'support_request' => $e ? "/student/help?request={$e}" : '/student/help', default => '/student/dashboard',
            },
        };
    }

    /** Stored preferences merged over the portal defaults. */
    public static function preferencesFor(int $userId, string $portal): array
    {
        $defaults = self::DEFAULTS[$portal === 'super_admin' ? 'admin' : $portal];
        $raw = DB::value('SELECT preferences FROM notification_preferences WHERE user_id = ?', [$userId]);
        $saved = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
        $out=array_replace_recursive($defaults, array_intersect_key($saved, $defaults));
        // Old daily values belonged to a disabled control; only a new explicit save opts in.
        $out['schedulingVersion']=($saved['schedulingVersion'] ?? null)===1 ? 1 : 0;
        $out['emailSuppression']=is_array($saved['emailSuppression'] ?? null) ? $saved['emailSuppression'] : [];
        if (($portal==='admin' || $portal==='super_admin') && $out['schedulingVersion']!==1) {
            $out['digest']='off'; $out['quietHours']=false;
        }
        if ($portal==='admin' || $portal==='super_admin') {
            $out['escalationVersion']=($saved['escalationVersion'] ?? null)===1 ? 1 : 0;
            $out['escalations']=$portal==='super_admin' || ($out['escalationVersion']===1 && $out['escalations']);
            // Sound was a disabled control before its consumer existed; only a new explicit save turns it on.
            $out['soundVersion']=($saved['soundVersion'] ?? null)===1 ? 1 : 0;
            $out['sound']=$out['soundVersion']===1 && $out['sound']===true;
        }
        return $out;
    }

    // ================================================================== recipient endpoints

    /** GET /api/notifications — own notifications, newest first, filtered and paginated on the server. */
    public static function list(Request $request): array
    {
        $uid = $request->userId();
        $portal = self::portalOf($request);
        $tab = (string) ($request->query('tab') ?? 'all');
        if ($tab !== 'all' && $tab !== 'unread' && !in_array($tab, self::TABS[$portal], true)) {
            throw HttpException::validation(['tab' => 'Choose a valid tab.']);
        }
        $size = (int) ($request->query('pageSize') ?? 20);
        $size = in_array($size, self::PAGE_SIZES, true) ? $size : 20;
        $page = max(1, (int) ($request->query('page') ?? 1));
        $b = new SqlParams();
        $base = self::filters($request, $b, $uid);
        $where = $base;
        if ($tab === 'unread') {
            $where[] = 'n.read_at IS NULL';
        } elseif ($tab !== 'all') {
            $where[] = 'n.category = ' . $b->add($tab);
        }
        $sql = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM notifications n WHERE {$sql}", $b->all());
        $pages = max(1, (int) ceil($total / $size));
        $page = min($page, $pages);
        $rows = DB::all(self::SELECT . " WHERE {$sql} ORDER BY n.created_at DESC, n.id DESC LIMIT {$size} OFFSET " . (($page - 1) * $size), $b->all());

        // Per-tab totals for the same search / date / priority filters.
        $cb = new SqlParams();
        $cw = implode(' AND ', self::filters($request, $cb, $uid));
        $counts = ['all' => ['total' => 0, 'unread' => 0], 'unread' => ['total' => 0, 'unread' => 0]];
        foreach (self::TABS[$portal] as $t) {
            $counts[$t] = ['total' => 0, 'unread' => 0];
        }
        foreach (DB::all("SELECT n.category, COUNT(*) AS n, SUM(n.read_at IS NULL) AS u FROM notifications n WHERE {$cw} GROUP BY n.category", $cb->all()) as $r) {
            if (isset($counts[$r['category']])) {
                $counts[$r['category']] = ['total' => (int) $r['n'], 'unread' => (int) $r['u']];
            }
            $counts['all']['total'] += (int) $r['n'];
            $counts['all']['unread'] += (int) $r['u'];
        }
        $counts['unread'] = ['total' => $counts['all']['unread'], 'unread' => $counts['all']['unread']];
        return [
            'items' => array_map(self::present(...), $rows), 'page' => $page, 'pageSize' => $size, 'total' => $total, 'totalPages' => $pages,
            'unreadCount' => self::unread($uid), 'counts' => $counts, 'tabs' => self::TABS[$portal],
        ];
    }

    /** GET /api/notifications/unread-count (+ the latest few for the bell). */
    public static function summary(Request $request): array
    {
        $uid = $request->userId();
        $limit = min(10, max(0, (int) ($request->query('latest') ?? 0)));
        // Server-time cursor for the staff sound alert: a new unread delivery is newer than anything stored
        // when the tab started watching; re-marking or restoring an older row is not.
        $newest = DB::first('SELECT MAX(created_at) AS stored, MAX(CASE WHEN read_at IS NULL THEN created_at END) AS unread
                             FROM notifications WHERE user_id = ? AND deleted_at IS NULL', [$uid]);
        return [
            'newestAt' => $newest['stored'] ? AuthService::iso($newest['stored']) : null,
            'newestUnreadAt' => $newest['unread'] ? AuthService::iso($newest['unread']) : null,
            'unreadCount' => self::unread($uid),
            'latest' => $limit > 0 ? array_map(self::present(...), DB::all(self::SELECT . " WHERE n.user_id = ? AND n.deleted_at IS NULL ORDER BY n.created_at DESC, n.id DESC LIMIT {$limit}", [$uid])) : [],
        ];
    }

    public static function show(Request $request, string $id): array
    {
        return self::present(self::own($request, $id));
    }

    /** POST /api/notifications/{id}/read {read?} — idempotent. */
    public static function markRead(Request $request, string $id): array
    {
        $n = self::own($request, $id);
        $read = $request->input('read', true) !== false;
        DB::query('UPDATE notifications SET read_at = ' . ($read ? 'COALESCE(read_at, ?)' : 'NULL') . ' WHERE id = ?', $read ? [DB::now(), (int) $n['id']] : [(int) $n['id']]);
        return ['notification' => self::present(self::own($request, $id)), 'unreadCount' => self::unread($request->userId())];
    }

    /** POST /api/notifications/read {ids, read} — several of your own at once (others' ids are ignored). */
    public static function markMany(Request $request): array
    {
        $ids = self::ids($request);
        $read = $request->input('read', true) !== false;
        $changed = 0;
        if ($ids) {
            $b = new SqlParams();
            $set = $read ? 'read_at = ' . $b->add(DB::now()) : 'read_at = NULL';
            $changed = DB::query("UPDATE notifications SET {$set} WHERE user_id = " . $b->add($request->userId()) . ' AND deleted_at IS NULL AND read_at IS ' . ($read ? 'NULL' : 'NOT NULL') . ' AND uuid IN ' . $b->in($ids), $b->all())->rowCount();
        }
        return ['changed' => $changed, 'unreadCount' => self::unread($request->userId())];
    }

    /** POST /api/notifications/read-all {tab?, search?, date?, priority?} */
    public static function markAll(Request $request): array
    {
        $portal = self::portalOf($request);
        $b = new SqlParams();
        $where = self::filters($request, $b, $request->userId(), true);
        $tab = $request->text('tab', 'all');
        if ($tab !== 'all' && $tab !== 'unread') {
            if (!in_array($tab, self::TABS[$portal], true)) {
                throw HttpException::validation(['tab' => 'Choose a valid tab.']);
            }
            $where[] = 'n.category = ' . $b->add($tab);
        }
        $where[] = 'n.read_at IS NULL';
        $changed = DB::query('UPDATE notifications n SET n.read_at = ' . $b->add(DB::now()) . ' WHERE ' . implode(' AND ', $where), $b->all())->rowCount();
        return ['changed' => $changed, 'unreadCount' => self::unread($request->userId())];
    }

    /** DELETE /api/notifications/{id} and POST /api/notifications/delete {ids} — hidden, restorable. */
    public static function remove(Request $request, ?string $id = null): array
    {
        $ids = $id !== null ? [(string) self::own($request, $id)['uuid']] : self::ids($request);
        $changed = 0;
        if ($ids) {
            $b = new SqlParams();
            $changed = DB::query('UPDATE notifications SET deleted_at = ' . $b->add(DB::now()) . ' WHERE user_id = ' . $b->add($request->userId()) . ' AND deleted_at IS NULL AND uuid IN ' . $b->in($ids), $b->all())->rowCount();
        }
        return ['changed' => $changed, 'unreadCount' => self::unread($request->userId())];
    }

    /** POST /api/notifications/restore {ids} — undo a delete. */
    public static function restore(Request $request): array
    {
        $ids = self::ids($request);
        $changed = 0;
        if ($ids) {
            $b = new SqlParams();
            $changed = DB::query('UPDATE notifications SET deleted_at = NULL WHERE user_id = ' . $b->add($request->userId()) . ' AND deleted_at IS NOT NULL AND uuid IN ' . $b->in($ids), $b->all())->rowCount();
        }
        return ['changed' => $changed, 'unreadCount' => self::unread($request->userId())];
    }

    /** GET /api/notifications/preferences */
    public static function preferences(Request $request): array
    {
        $portal = self::portalOf($request);
        $key = $portal === 'super_admin' ? 'admin' : $portal;
        $defaults=self::DEFAULTS[$key]; if ($portal==='super_admin') $defaults['escalations']=true;
        return ['portal' => $key, 'preferences' => self::preferencesFor($request->userId(), $portal), 'defaults' => $defaults,
            // True once the Super Admin has switched email on with notification emails.
            'emailDelivery' => MailSettingsService::notificationEmails()];
    }

    /** PUT /api/notifications/preferences {preferences} — validated against the user's own portal shape. */
    public static function savePreferences(Request $request): array
    {
        $portal = self::portalOf($request);
        $key = $portal === 'super_admin' ? 'admin' : $portal;
        $in = $request->input('preferences');
        if (!is_array($in)) {
            throw HttpException::validation(['preferences' => 'Send the notification preferences.']);
        }
        $clean = self::validatePreferences($key, $in);
        if ($portal==='super_admin') $clean['escalations']=true;
        DB::transaction(static function() use($request,$portal,$key,$clean): void {
            $uid=$request->userId();
            DB::first('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
            $old=self::preferencesFor($uid,$portal);
            $clean['emailSuppression']=$old['emailSuppression']; // never accept client suppression metadata
            $off=$key==='admin' ? array_keys(array_filter($clean['channels'],static fn(array $channel): bool => !$channel['email'])) : (empty($clean['email']) ? ['*'] : []);
            if ($key==='admin' && !$clean['escalations']) $off[]='personalEscalation';
            foreach($off as $category) $clean['emailSuppression'][$category]=[
                'eventId'=>(int)DB::value('SELECT COALESCE(MAX(id),0) FROM notification_email_events WHERE user_id=?',[$uid]),
                'mailId'=>(int)DB::value('SELECT COALESCE(MAX(id),0) FROM mail_outbox WHERE recipient_user_id=?',[$uid]),
            ];
            DB::query('INSERT INTO notification_preferences (user_id, preferences) VALUES (?, ?) ON DUPLICATE KEY UPDATE preferences = VALUES(preferences)',
                [$uid, json_encode($clean, JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)]);
            // Reevaluate existing scheduled events after a policy change; future work cannot starve other users.
            DB::query("UPDATE notification_email_events SET next_attempt_at=? WHERE user_id=? AND status='pending'",[DB::now(),$uid]);
            ActivityLogger::log($request,'notifications.preferences_changed','Updated notification delivery preferences');
        });
        return self::preferences($request);
    }

    // ------------------------------------------------------------------ internals

    private const SELECT = 'SELECT n.id, n.uuid, n.category, n.type, n.severity, n.priority, n.title, n.body, n.link_url, n.entity_type, n.entity_id,
                                   n.details, n.read_at, n.created_at, a.full_name AS actor_name
                              FROM notifications n LEFT JOIN users a ON a.id = n.actor_user_id';

    private static function present(array $n): array
    {
        return [
            'id' => $n['uuid'], 'category' => $n['category'], 'type' => $n['type'], 'severity' => $n['severity'], 'priority' => $n['priority'],
            'title' => $n['title'], 'message' => (string) ($n['body'] ?? ''), 'actionUrl' => $n['link_url'],
            'entity' => $n['entity_type'] ? ['type' => $n['entity_type'], 'id' => $n['entity_id']] : null,
            'actor' => $n['actor_name'] ?? 'System', 'details' => $n['details'] ? (json_decode((string) $n['details'], true) ?: []) : [],
            'isRead' => $n['read_at'] !== null, 'readAt' => $n['read_at'] ? AuthService::iso($n['read_at']) : null, 'createdAt' => AuthService::iso($n['created_at']),
        ];
    }

    /** Ownership + search / date / priority filters. @return list<string> */
    private static function filters(Request $request, SqlParams $b, int $uid, bool $fromBody = false): array
    {
        $get = static fn (string $k) => $fromBody ? (is_scalar($v = $request->input($k)) ? (string) $v : null) : $request->query($k);
        $w = ['n.user_id = ' . $b->add($uid), 'n.deleted_at IS NULL'];
        $search = trim((string) ($get('search') ?? ''));
        if ($search !== '') {
            $like = '%' . addcslashes(mb_substr($search, 0, 100), '%_\\') . '%';
            $w[] = '(n.title LIKE ' . $b->add($like) . ' OR n.body LIKE ' . $b->add($like) . ' OR n.entity_id LIKE ' . $b->add($like) . ')';
        }
        $priority = (string) ($get('priority') ?? 'all');
        if (in_array($priority, ['high', 'normal'], true)) {
            $w[] = 'n.priority = ' . $b->add($priority);
        }
        $date = (string) ($get('date') ?? 'all');
        $days = ['today' => 0, '7d' => 6, '30d' => 29][$date] ?? null;
        if ($days !== null) {
            $w[] = 'n.created_at >= ' . $b->add(Dates::dayBoundUtc(Dates::addDays(Dates::today(), -$days)));
        }
        return $w;
    }

    private static function unread(int $uid): int
    {
        return (int) DB::value('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL AND deleted_at IS NULL', [$uid]);
    }

    /** Your own notification by its public id — anyone else's is a 404. */
    private static function own(Request $request, string $id): array
    {
        $n = preg_match('/^[0-9a-f-]{36}$/', $id) ? DB::first(self::SELECT . ' WHERE n.uuid = ? AND n.user_id = ? AND n.deleted_at IS NULL', [$id, $request->userId()]) : null;
        if (!$n) {
            throw HttpException::notFound('Notification not found.');
        }
        return $n;
    }

    /** @return list<string> */
    private static function ids(Request $request): array
    {
        $ids = $request->input('ids');
        if (!is_array($ids) || count($ids) > 200) {
            throw HttpException::validation(['ids' => 'Send up to 200 notification ids.']);
        }
        return array_values(array_unique(array_filter($ids, static fn ($v) => is_string($v) && preg_match('/^[0-9a-f-]{36}$/', $v))));
    }

    private static function portalOf(Request $request): string
    {
        return self::user($request->userId())['portal'] ?? 'student';
    }

    private static function validatePreferences(string $portal, array $in): array
    {
        $defaults = self::DEFAULTS[$portal];
        $bool = static function (array $src, array $keys, string $prefix = '') {
            $out = [];
            foreach ($keys as $k) {
                if (!array_key_exists($k, $src) || !is_bool($src[$k])) {
                    throw HttpException::validation([$prefix . $k => 'Choose on or off.']);
                }
                $out[$k] = $src[$k];
            }
            return $out;
        };
        if ($portal !== 'admin') {
            return $bool($in, array_keys($defaults));
        }
        $channels = [];
        foreach (array_keys($defaults['channels']) as $cat) {
            $channels[$cat] = $bool(is_array($in['channels'][$cat] ?? null) ? $in['channels'][$cat] : [], ['inApp', 'email'], "channels.{$cat}.");
        }
        $channels['system']['inApp'] = true; // security alerts always reach you in-app
        $time = static fn ($v, $f) => is_string($v) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $v) ? $v : throw HttpException::validation([$f => 'Pick a time.']);
        if (!in_array($in['digest'] ?? null, ['off', 'daily', 'weekly'], true)) {
            throw HttpException::validation(['digest' => 'Choose a digest frequency.']);
        }
        $out = ['channels' => $channels, 'digest' => $in['digest'], 'schedulingVersion'=>1, 'digestTime' => $time($in['digestTime'] ?? null, 'digestTime'),
            'quietFrom' => $time($in['quietFrom'] ?? null, 'quietFrom'), 'quietTo' => $time($in['quietTo'] ?? null, 'quietTo')]
            + $bool($in, ['quietHours', 'escalations', 'showBadge', 'sound']);
        if ($out['quietHours'] && $out['quietFrom']===$out['quietTo']) throw HttpException::validation(['quietTo'=>'Quiet-hour start and end must differ.']);
        $out['escalationVersion']=1;
        $out['soundVersion']=1;
        return $out;
    }
}
