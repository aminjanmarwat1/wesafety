<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

use App\Core\Database as DB;
use App\Models\ActivityLog;
use App\Services\AuthService;
use App\Services\SalesService;

/**
 * Stage 1.3.11: who hears about website enquiries, and what they are told. It plugs into the platform's existing
 * notification pipeline — no separate email service:
 *
 *   business event → audit row (ActivityLog) → NotificationService::route() → forActivity() here
 *     → one in-app notification per recipient (NotificationService::deliver, idempotent per recipient + event key)
 *     → after commit, EmailNotifier → MailOutbox::queue (unique event key) → api/database/send-mail.php sends it,
 *       with retries, backoff and failure logging (MailOutbox::dispatch).
 *
 * Events and recipients:
 *   received  (new enquiry stored by the public intake)  → the market's enquiry team: active Super Admins
 *   assigned  (enquiry assigned or linked to a lead)      → the sales agent who owns that lead
 *   closed / reopened (status change of an unassigned enquiry) → the market's enquiry team except the person who did it
 *   spam      → nobody (marking spam is housekeeping, not work for anyone)
 * Enquiries can only be closed or reopened while unassigned (EnquiryService::setStatus), so no sales agent is
 * involved in those two events.
 *
 * Privacy: notifications and emails carry platform data only (enquiry and lead numbers, type, office, currency, time,
 * staff names), never the visitor's name, contact details, organisation, message or course. Recipients open the
 * enquiry or lead in the platform, where permissions are checked again. Every email is re-checked just before it
 * is sent (entitled()): a Super Admin who lost the role, or an agent whose lead was reassigned, is skipped.
 */
final class EnquiryNotifications
{
    /** Events that may also send an email (config enquiries.notifications.email_events). */
    public const EVENTS = ['received', 'assigned', 'closed', 'reopened'];

    /**
     * Called by the public intake after a NEW enquiry is stored (never for duplicates, repeats or honeypot hits). Writes
     * the audit event — without the visitor's IP or user agent — which notifies the enquiry team. Never throws: the
     * enquiry is already stored and the visitor's answer must not change.
     */
    public static function received(int $id): void
    {
        try {
            $row = DB::first('SELECT id, enquiry_type, market FROM website_enquiries WHERE id = ?', [$id]);
            if (!$row) {
                return;
            }
            $number = EnquirySettings::number($id);
            ActivityLog::insert(null, 'enquiries.received', 'enquiries',
                "Website enquiry {$number} received (" . (EnquirySettings::TYPES[$row['enquiry_type']] ?? $row['enquiry_type']) . ', ' . EnquirySettings::marketLabel((string) $row['market']) . ')',
                'website_enquiry', $id, ['enquiry' => $number, 'type' => $row['enquiry_type'], 'market' => $row['market']], null, null);
        } catch (\Throwable) {
            // No details: the message could contain SQL parameters.
            error_log('Website enquiry stored, but its staff notification could not be created.');
        }
    }

    /**
     * The notifications for one enquiry audit event (NotificationService::route()).
     * @return list<array<string, mixed>>
     */
    public static function forActivity(int $logId, ?int $actorId, string $action, ?string $targetType, ?int $targetId, array $meta): array
    {
        return match (true) {
            $action === 'enquiries.received' && $targetType === 'website_enquiry' && $targetId !== null => self::forReceived($targetId),
            $action === 'enquiries.assigned' && $targetType === 'sales_agent' && $targetId !== null => self::forAssigned($targetId, $actorId, $meta),
            $action === 'enquiries.status' && $targetType === 'website_enquiry' && $targetId !== null => self::forStatus($logId, $targetId, $actorId, $meta),
            default => [],
        };
    }

    /**
     * The enquiry team for a market: active Super Admins. When the market lists its own team (ENQUIRY_NOTIFY_VN /
     * ENQUIRY_NOTIFY_PK, account emails), only the listed active Super Admins; any other address is ignored, and if
     * none of the listed addresses is an active Super Admin, every active Super Admin is notified (none is lost).
     * @return list<int>
     */
    public static function team(string $market): array
    {
        $all = DB::all("SELECT u.id, LOWER(u.email) AS email FROM users u JOIN roles r ON r.id = u.role_id
                         WHERE r.slug = 'super_admin' AND u.status = 'active' AND u.deleted_at IS NULL ORDER BY u.id");
        $listed = array_map(static fn ($e) => mb_strtolower(trim((string) $e)), (array) (EnquirySettings::markets()[$market]['notify'] ?? []));
        $listed = array_values(array_filter($listed, static fn (string $e) => $e !== ''));
        $regional = $listed ? array_values(array_filter($all, static fn (array $u) => in_array($u['email'], $listed, true))) : [];
        return array_map(static fn (array $u) => (int) $u['id'], $regional ?: $all);
    }

    /**
     * Whether this event may also be emailed to this recipient now (EmailNotifier, before queueing). The recipient's
     * own email switch and the platform's email setting are checked by EmailNotifier / MailOutbox as for every email.
     */
    public static function emailAllowed(array $n, int $to): bool
    {
        $event = (string) ($n['mail']['event'] ?? '');
        if (!in_array($event, (array) EnquirySettings::get('notifications.email_events', self::EVENTS), true)) {
            return false;
        }
        if ($event !== 'received') {
            return true;
        }
        // A burst of new enquiries: at most N "new enquiry" emails per Super Admin per hour; the in-app notifications
        // are all still created. Logged once per recipient per hour, without addresses.
        $max = max(1, (int) EnquirySettings::get('notifications.max_received_emails_per_hour', 30));
        $since = gmdate('Y-m-d H:i:s', time() - 3600);
        $recent = (int) DB::value("SELECT COUNT(*) FROM mail_outbox WHERE recipient_user_id = ? AND template = 'enquiry_received' AND created_at > ?", [$to, $since])
            + (int) DB::value("SELECT COUNT(*) FROM notification_email_events WHERE user_id = ? AND template = 'enquiry_received' AND created_at > ?", [$to, $since]);
        if ($recent < $max) {
            return true;
        }
        try {
            if (EnquiryRateLimiter::hit('mailcap', (string) $to, 1, 3600) === null) {
                error_log("Website enquiries: the hourly limit of {$max} new-enquiry emails per recipient was reached; further ones this hour are in-app only.");
            }
        } catch (\Throwable) {
            // The cap still applies; only the log line is skipped.
        }
        return false;
    }

    /**
     * Whether the recipient may still receive an enquiry email (checked again when it is scheduled and just before
     * it is sent). $preference['enquiry'] = ['role' => 'super_admin'] or ['lead' => <lead id>].
     */
    public static function entitled(int $userId, array $preference): bool
    {
        $rule = $preference['enquiry'] ?? null;
        if (!is_array($rule)) {
            return true;
        }
        if (isset($rule['lead'])) {
            return DB::value("SELECT 1 FROM sales_leads l JOIN users u ON u.id = l.sales_agent_id JOIN roles r ON r.id = u.role_id
                               WHERE l.id = ? AND l.sales_agent_id = ? AND l.deleted_at IS NULL AND r.slug = 'sales_agent'
                                 AND u.status = 'active' AND u.deleted_at IS NULL", [(int) $rule['lead'], $userId]) !== null;
        }
        if (($rule['role'] ?? null) === 'super_admin') {
            return DB::value("SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.slug = 'super_admin'
                                AND u.status = 'active' AND u.deleted_at IS NULL", [$userId]) !== null;
        }
        return false;
    }

    /**
     * Stage 1.3.11: who was told about this enquiry, how, and what happened to each email (GET /api/enquiries/{id},
     * Super Admin only). Names only, never email addresses.
     * @return list<array<string, mixed>>
     */
    public static function statusFor(array $row): array
    {
        $key = 'enquiry:' . (int) $row['id'] . ':';
        $items = [];
        $slot = static function (int $uid, string $eventKey, ?string $name, ?string $role) use (&$items): string {
            $k = $uid . '|' . $eventKey;
            if (!isset($items[$k])) {
                $parts = explode(':', $eventKey);
                $items[$k] = [
                    'event' => in_array($parts[2] ?? '', self::EVENTS, true) ? $parts[2] : 'other',
                    'recipient' => ['name' => $name, 'role' => match ($role) { 'super_admin' => 'Super Admin', 'sales_agent' => 'Sales agent', null => null, default => 'Staff' }],
                    'inApp' => ['status' => 'none', 'at' => null, 'readAt' => null],
                    'email' => ['status' => 'none', 'attempts' => 0, 'maxAttempts' => 0, 'queuedAt' => null, 'nextAttemptAt' => null, 'sentAt' => null, 'reason' => null],
                    'at' => null,
                ];
            }
            return $k;
        };
        $people = "LEFT JOIN users u ON u.id = %s LEFT JOIN roles r ON r.id = u.role_id";
        foreach (DB::all('SELECT n.user_id, n.event_key, n.created_at, n.read_at, u.full_name, r.slug FROM notifications n ' . sprintf($people, 'n.user_id')
            . ' WHERE n.event_key LIKE ? ORDER BY n.id LIMIT 200', [$key . '%']) as $n) {
            $k = $slot((int) $n['user_id'], (string) $n['event_key'], $n['full_name'], $n['slug']);
            $items[$k]['inApp'] = ['status' => $n['read_at'] ? 'read' : 'delivered', 'at' => AuthService::iso($n['created_at']), 'readAt' => AuthService::iso($n['read_at'])];
            $items[$k]['at'] = AuthService::iso($n['created_at']);
        }
        // Emails waiting for a digest or for the end of quiet hours (notification_email_events).
        foreach (DB::all('SELECT e.user_id, e.event_key, e.status, e.reason, e.next_attempt_at, e.created_at, e.processed_at, u.full_name, r.slug FROM notification_email_events e '
            . sprintf($people, 'e.user_id') . ' WHERE e.event_key LIKE ? ORDER BY e.id LIMIT 200', ['n:%:' . $key . '%']) as $e) {
            $k = $slot((int) $e['user_id'], (string) preg_replace('/^n:\d+:/', '', (string) $e['event_key']), $e['full_name'], $e['slug']);
            $items[$k]['email'] = match ($e['status']) {
                'pending' => ['status' => 'scheduled', 'nextAttemptAt' => AuthService::iso($e['next_attempt_at'])],
                'suppressed' => ['status' => 'skipped', 'reason' => (string) ($e['reason'] ?? 'preferences')],
                default => ['status' => 'digest'],
            } + ['queuedAt' => AuthService::iso($e['created_at'])] + $items[$k]['email'];
            $items[$k]['at'] ??= AuthService::iso($e['created_at']);
        }
        foreach (DB::all('SELECT m.recipient_user_id, m.event_key, m.status, m.attempts, m.max_attempts, m.next_attempt_at, m.last_error_category, m.sent_at, m.created_at, u.full_name, r.slug
                            FROM mail_outbox m ' . sprintf($people, 'm.recipient_user_id') . ' WHERE m.event_key LIKE ? ORDER BY m.id LIMIT 200', ['n:%:' . $key . '%']) as $m) {
            $uid = (int) preg_replace('/^n:(\d+):.*$/', '$1', (string) $m['event_key']);
            $k = $slot($uid, (string) preg_replace('/^n:\d+:/', '', (string) $m['event_key']), $m['full_name'], $m['slug']);
            $status = match ($m['status']) {
                'pending' => (int) $m['attempts'] > 0 ? 'retrying' : 'queued',
                default => (string) $m['status'],
            };
            $items[$k]['email'] = [
                'status' => $status, 'attempts' => (int) $m['attempts'], 'maxAttempts' => (int) $m['max_attempts'],
                'queuedAt' => AuthService::iso($m['created_at']),
                'nextAttemptAt' => $m['status'] === 'pending' ? AuthService::iso($m['next_attempt_at']) : null,
                'sentAt' => AuthService::iso($m['sent_at']),
                'reason' => in_array($m['status'], ['pending', 'failed', 'skipped'], true) ? $m['last_error_category'] : null,
            ];
            $items[$k]['at'] ??= AuthService::iso($m['created_at']);
        }
        $out = array_values($items);
        usort($out, static fn (array $a, array $b) => [(string) $a['at'], $a['event']] <=> [(string) $b['at'], $b['event']]);
        return $out;
    }

    // ------------------------------------------------------------------ events

    /** @return list<array<string, mixed>> */
    private static function forReceived(int $id): array
    {
        $e = self::enquiry($id);
        if ($e === null || $e['status'] !== 'new' || $e['anonymised_at'] !== null) {
            return [];
        }
        $out = [];
        foreach (self::team((string) $e['market']) as $uid) {
            $out[] = self::notification($e, $uid, 'received', null) + [
                'severity' => 'info', 'priority' => 'high',
                'title' => 'New website enquiry',
                'body' => "{$e['_number']} · {$e['_type']} · {$e['_market']}. Waiting to be assigned.",
                'key' => "enquiry:{$id}:received",
            ];
        }
        return $out;
    }

    /** @return list<array<string, mixed>> */
    private static function forAssigned(int $agentId, ?int $actorId, array $meta): array
    {
        $id = preg_match('/^ENQ-0*(\d{1,9})$/', (string) ($meta['enquiry'] ?? ''), $m) ? (int) $m[1] : 0;
        $leadId = SalesService::leadIdFrom((string) ($meta['lead'] ?? '')) ?? 0;
        $e = $id > 0 ? self::enquiry($id) : null;
        // Only the agent who owns the lead now (an active sales agent) is told.
        if ($e === null || $leadId === 0 || !self::entitled($agentId, ['enquiry' => ['lead' => $leadId]])) {
            return [];
        }
        $lead = SalesService::leadNumber($leadId);
        $linked = !empty($meta['linked']);
        return [self::notification($e, $agentId, 'assigned', $actorId, ['lead' => $lead, 'leadId' => $leadId, 'linked' => $linked]) + [
            'severity' => 'info', 'priority' => 'high',
            'title' => $linked ? 'Website enquiry added to your lead' : 'Website enquiry assigned to you',
            'body' => $linked ? "{$e['_number']} ({$e['_type']}, {$e['_market']}) was linked to your lead {$lead}."
                : "{$e['_number']} ({$e['_type']}, {$e['_market']}) is now your lead {$lead}.",
            'key' => "enquiry:{$id}:assigned:{$agentId}",
        ]];
    }

    /** @return list<array<string, mixed>> */
    private static function forStatus(int $logId, int $id, ?int $actorId, array $meta): array
    {
        $event = match ((string) ($meta['to'] ?? '')) {
            'closed' => 'closed',
            'new' => 'reopened',
            default => null, // spam: nobody is notified
        };
        $e = $event !== null ? self::enquiry($id) : null;
        if ($e === null || $e['anonymised_at'] !== null) {
            return [];
        }
        $by = $actorId !== null ? (string) (DB::value('SELECT full_name FROM users WHERE id = ?', [$actorId]) ?? '') : '';
        $out = [];
        foreach (self::team((string) $e['market']) as $uid) {
            if ($uid === $actorId) {
                continue; // the person who did it is not told about it
            }
            $out[] = self::notification($e, $uid, $event, $actorId) + [
                'severity' => $event === 'reopened' ? 'warning' : 'info', 'priority' => $event === 'reopened' ? 'high' : 'normal',
                'title' => $event === 'reopened' ? 'Website enquiry reopened' : 'Website enquiry closed',
                'body' => $event === 'reopened'
                    ? "{$e['_number']} was reopened" . ($by !== '' ? " by {$by}" : '') . ' and is waiting to be assigned.'
                    : "{$e['_number']} was closed" . ($by !== '' ? " by {$by}" : '') . '.',
                // One notification per status change (each audit row), so a later close or reopen is reported too.
                'key' => "enquiry:{$id}:{$event}:{$logId}",
            ];
        }
        return $out;
    }

    /** The shared part of a notification and its email (template, platform-data-only parameters, entitlement rule). */
    private static function notification(array $e, int $to, string $event, ?int $actorId, array $lead = []): array
    {
        $agent = $event === 'assigned';
        $actor = $actorId !== null ? (string) (DB::value('SELECT full_name FROM users WHERE id = ?', [$actorId]) ?? '') : '';
        return [
            'to' => $to,
            'group' => 'enquiry',
            'type' => "enquiry.{$event}",
            // The Super Admin opens the enquiry; the agent opens the lead (the enquiry page is Super Admin only).
            'kind' => $agent ? 'enquiry_lead' : 'enquiry',
            'entity' => $agent ? ['lead', (string) $lead['lead']] : ['website_enquiry', (string) $e['uuid']],
            'details' => array_values(array_filter([
                ['label' => 'Enquiry', 'value' => $e['_number']],
                ['label' => 'Type', 'value' => $e['_type']],
                ['label' => 'Office', 'value' => $e['_market']],
                $agent ? ['label' => 'Lead', 'value' => (string) $lead['lead']] : null,
            ])),
            'mail' => [
                'event' => $event,
                'template' => $agent ? (!empty($lead['linked']) ? 'enquiry_linked' : 'enquiry_assigned') : "enquiry_{$event}",
                'params' => [
                    'number' => $e['_number'], 'type' => $e['enquiry_type'], 'market' => $e['market'], 'currency' => $e['currency'],
                    'receivedAt' => (string) $e['created_at'], 'lead' => $lead['lead'] ?? '', 'actor' => $actor,
                    'path' => $agent ? '/sales-agent/leads?lead=' . rawurlencode((string) $lead['lead']) : '/enquiries?enquiry=' . rawurlencode((string) $e['uuid']),
                ],
                'entitlement' => $agent ? ['lead' => (int) $lead['leadId']] : ['role' => 'super_admin'],
            ],
        ];
    }

    /** @return array<string, mixed>|null the enquiry's platform data (no visitor text) */
    private static function enquiry(int $id): ?array
    {
        $e = DB::first('SELECT id, uuid, enquiry_type, market, currency, status, anonymised_at, created_at FROM website_enquiries WHERE id = ?', [$id]);
        if (!$e) {
            return null;
        }
        return $e + [
            '_number' => EnquirySettings::number($id),
            '_type' => EnquirySettings::TYPES[$e['enquiry_type']] ?? (string) $e['enquiry_type'],
            '_market' => EnquirySettings::marketLabel((string) $e['market']),
        ];
    }
}
