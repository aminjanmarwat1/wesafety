<?php

declare(strict_types=1);

namespace App\Services\Mail;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\SqlParams;
use App\Helpers\Str;
use App\Services\ActivityLogger;
use App\Services\AuthService;

/**
 * The email outbox, which is also the delivery log (mail_outbox, migration 021).
 *
 * - queue(): adds a message inside the caller's transaction — a rolled-back business operation
 *   leaves no email behind, and event_key is UNIQUE, so a repeated event or a retried request never
 *   queues a second copy. Nothing is queued while email is off.
 * - dispatch(): run by api/database/send-mail.php (every minute). It claims each message
 *   (pending → sending) to exclude concurrent claims, sends it, and records "sent" (= accepted by
 *   the SMTP server) or the failure. Temporary failures are retried with backoff up to max_attempts;
 *   permanent ones (e.g. a refused recipient) are not retried. SMTP is never contacted inside a
 *   business transaction, so a mail problem can't undo a payment, enrollment or support reply.
 * - Password-reset links are stored only encrypted (MAIL_ENCRYPTION_KEY), refused once expired, and
 *   wiped as soon as the message is sent or given up. Ordinary message text may contain personal data.
 */
final class MailOutbox
{
    /** Minutes to wait before attempt n+1 (index = attempts made so far). */
    private const BACKOFF = [1 => 1, 2 => 5, 3 => 15, 4 => 60];

    /**
     * Queues one email. $category: security | account | notification. Returns true when a row was
     * added (false when email is off, notification emails are switched off, or it was already queued).
     * @param array<string, mixed> $params template parameters (no secrets — see queuePasswordReset)
     */
    public static function queue(string $eventKey, string $template, string $category, ?int $userId, string $email, array $params): bool
    {
        if (!MailSettingsService::deliveryEnabled() || ($category === 'notification' && !MailSettingsService::notificationEmails())) return false;
        $preference=$params['_emailPreference'] ?? null;
        if ($category==='notification' && $userId!==null && is_array($preference) && empty($params['_scheduleProduced'])) {
            return DB::transaction(static function() use($eventKey,$template,$category,$userId,$email,$params,$preference): bool {
                DB::first('SELECT id FROM users WHERE id=? FOR UPDATE',[$userId]);
                if (!NotificationEmailSchedule::eligible($userId,$preference)) return false;
                if (DB::value('SELECT id FROM mail_outbox WHERE event_key=?',[$eventKey])!==null
                    || DB::value('SELECT id FROM notification_email_events WHERE event_key=?',[$eventKey])!==null) return false;
                $captured=NotificationEmailSchedule::capture($eventKey,$template,$userId,$params);
                return $captured ?? self::insert($eventKey,$template,$category,$userId,$email,$params);
            });
        }
        return self::insert($eventKey,$template,$category,$userId,$email,$params);
    }

    private static function insert(string $eventKey, string $template, string $category, ?int $userId, string $email, array $params): bool
    {
        if (!MailSettingsService::deliveryEnabled()) {
            return false;
        }
        if ($category === 'notification' && !MailSettingsService::notificationEmails()) {
            return false;
        }
        $email = mb_strtolower(trim($email));
        if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return false;
        }
        $subject = MailTemplates::render($template, $params + ['link' => ''])['subject'];
        return DB::query(
            "INSERT IGNORE INTO mail_outbox (uuid, event_key, template, category, recipient_user_id, recipient_email, subject, params, status, next_attempt_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
            [Str::uuid(), mb_substr($eventKey, 0, 191), $template, $category, $userId, $email, $subject,
                json_encode($params, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), DB::now(), DB::now()],
        )->rowCount() > 0;
    }

    /** A password-reset email: the link is stored encrypted and never in plain text. */
    public static function queuePasswordReset(int $userId, string $email, string $firstName, string $link, int $minutes, string $eventKey): bool
    {
        if (!MailCrypto::ready()) {
            return false;
        }
        return self::queue($eventKey, 'password_reset', 'security', $userId, $email, [
            'firstName' => $firstName, 'minutes' => $minutes, 'linkEncrypted' => MailCrypto::encrypt($link), 'expiresAt' => gmdate('Y-m-d H:i:s', time() + $minutes * 60),
        ]);
    }

    /**
     * Sends straight away (the Super Admin's test email) and records the attempt in the log.
     * @return array{ok: bool, category?: string, message?: string}
     */
    public static function sendNow(string $template, string $category, ?int $userId, string $email, array $params, string $eventKey): array
    {
        $msg = MailTemplates::render($template, $params);
        $r = (new SmtpTransport(MailSettingsService::transportSettings()))->send(['to' => $email, 'subject' => $msg['subject'], 'html' => $msg['html'], 'text' => $msg['text']]);
        DB::query(
            'INSERT INTO mail_outbox (uuid, event_key, template, category, recipient_user_id, recipient_email, subject, params, status, attempts, max_attempts,
                    last_error_category, last_error, smtp_message_id, sent_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, 1, ?, ?, ?, ?, ?)',
            [Str::uuid(), $eventKey, $template, $category, $userId, mb_strtolower($email), $msg['subject'], $r['ok'] ? 'sent' : 'failed',
                $r['ok'] ? null : $r['category'], $r['ok'] ? null : $r['message'], $r['messageId'] ?? null, $r['ok'] ? DB::now() : null, DB::now()],
        );
        return $r;
    }

    /**
     * Sends due messages outside transactions; recovery/retention runs even while delivery is off.
     * @return array{sent: int, retrying: int, failed: int, skipped: int, unknown: int, disabled: bool}
     */
    public static function dispatch(?int $limit = null, ?MailTransport $transport = null): array
    {
        if (DB::connection()->inTransaction()) {
            throw new \LogicException('Mail dispatch must run outside business transactions.');
        }
        $out = ['sent' => 0, 'retrying' => 0, 'failed' => 0, 'skipped' => 0, 'unknown' => 0, 'deferred' => 0, 'disabled' => false];
        // A lost worker may have sent the message. Never automatically resend an ambiguous claim.
        $out['unknown'] = DB::query("UPDATE mail_outbox SET status = 'skipped', params = NULL, next_attempt_at = NULL,
            last_error_category = 'delivery_unknown', last_error = 'Worker stopped before persisting a result; review relay logs before any new send.'
            WHERE status = 'sending' AND updated_at < ?", [gmdate('Y-m-d H:i:s', time() - 1200)])->rowCount();
        $out['skipped'] += $out['unknown'];
        // Housekeeping still runs when delivery is disabled. Reset ciphertext never outlives expiry.
        // Only waiting resets become "expired"; a reset that already failed keeps its failure.
        DB::query("UPDATE mail_outbox SET status = 'skipped', params = NULL, next_attempt_at = NULL,
            last_error_category = 'expired', last_error = 'Queued reset link expired.'
            WHERE template = 'password_reset' AND status = 'pending' AND
            (params IS NULL OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(params, '$.expiresAt')), '1970-01-01') <= ?)", [DB::now()]);
        DB::query("UPDATE mail_outbox SET params = NULL WHERE template = 'password_reset' AND status NOT IN ('pending','sending') AND params IS NOT NULL");
        $cutoff = gmdate('Y-m-d H:i:s', time() - 7 * 86400);
        // A failed message keeps its failure reason; only a never-sent (pending) one is labelled.
        // MariaDB applies SET left to right, so the labels must be computed before status changes.
        DB::query("UPDATE mail_outbox SET
            last_error_category = CASE WHEN status = 'pending' THEN 'retention' ELSE last_error_category END,
            last_error = CASE WHEN status = 'pending' THEN 'Message payload retention period ended.' ELSE last_error END,
            status = CASE WHEN status = 'pending' THEN 'skipped' ELSE status END,
            params = NULL, next_attempt_at = NULL
            WHERE params IS NOT NULL AND status IN ('pending','failed','sent','skipped') AND created_at < ?", [$cutoff]);
        // Keep event keys for deduplication, but minimize personal delivery-log data after 90 days.
        DB::query("UPDATE mail_outbox SET recipient_email = 'redacted@retention.invalid', recipient_user_id = NULL,
            subject = '[retained delivery metadata]', params = NULL
            WHERE status IN ('sent','failed','skipped') AND created_at < ? AND recipient_email <> 'redacted@retention.invalid'",
            [gmdate('Y-m-d H:i:s', time() - 90 * 86400)]);
        if (!MailSettingsService::deliveryEnabled()) {
            $out['disabled'] = true;
            return $out;
        }
        $now = DB::now();
        $ids = array_map('intval', array_column(DB::all(
            "SELECT id FROM mail_outbox WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ORDER BY id LIMIT " . max(1, $limit ?? (int) Config::get('app.mail.batch_size', 50)),
            [$now],
        ), 'id'));
        foreach ($ids as $id) {
            // Claim it: only one run can move it from pending to sending.
            if (DB::query("UPDATE mail_outbox SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'pending'", [DB::now(), $id])->rowCount() !== 1) {
                continue;
            }
            $m = DB::first('SELECT * FROM mail_outbox WHERE id = ?', [$id]);
            $params = $m['params'] !== null ? (array) json_decode((string) $m['params'], true) : [];
            $preference = $params['_emailPreference'] ?? null;
            if ($m['category']==='notification' && $m['template']==='notification_digest') {
                $params['items']=array_values(array_filter($params['items'] ?? [],static fn(array $item): bool => NotificationEmailSchedule::eligible((int)$m['recipient_user_id'],$item['preference'],0,$id)));
                $preference=$params['items'][0]['preference'] ?? null;
            }
            // Stage 1.3.11: a website-enquiry email goes only to someone who still handles that enquiry or lead
            // (a Super Admin who lost the role, or an agent whose lead was reassigned, is skipped, not retried).
            if ($m['category'] === 'notification' && is_array($preference) && isset($preference['enquiry'])
                && !\App\Services\Enquiries\EnquiryNotifications::entitled((int) $m['recipient_user_id'], $preference)) {
                self::finish($id, false, ['category' => 'not_entitled', 'message' => 'The recipient no longer handles this enquiry, so the email was not sent.', 'permanent' => true], true, null, (int) $m['attempts']);
                $out['skipped']++;
                continue;
            }
            if ($m['category'] === 'notification' && (!MailSettingsService::notificationEmails()
                || ($m['template']==='notification_digest' && empty($params['items']))
                || (is_array($preference) && !NotificationEmailSchedule::eligible((int)$m['recipient_user_id'],$preference,0,$id)))) {
                self::finish($id, false, ['category' => 'preferences', 'message' => 'Notification email is disabled by current preferences.', 'permanent' => true], true, null, (int) $m['attempts']);
                $out['skipped']++;
                continue;
            }
            if ($m['category']==='notification' && is_array($preference)) {
                $p=\App\Services\NotificationService::preferencesFor((int)$m['recipient_user_id'],(string)$preference['portal']);
                $until=NotificationSchedulePolicy::quietEnd($p,new \DateTimeImmutable('now',new \DateTimeZone('UTC')));
                if ($until!==null) {
                    DB::query("UPDATE mail_outbox SET status='pending',attempts=attempts-1,next_attempt_at=?,updated_at=? WHERE id=? AND status='sending' AND attempts=?",[$until->format('Y-m-d H:i:s'),DB::now(),$id,(int)$m['attempts']]);
                    $out['deferred']++; continue;
                }
            }
            if ($m['template'] === 'password_reset') {
                if (strtotime(($params['expiresAt'] ?? '1970-01-01 00:00:00') . ' UTC') <= time()) {
                    self::finish($id, false, ['category' => 'expired', 'message' => 'The reset link expired before it could be sent.', 'permanent' => true], true, null, (int) $m['attempts']);
                    $out['skipped']++;
                    continue;
                }
                $link = MailCrypto::decrypt($params['linkEncrypted'] ?? null);
                if ($link === null) {
                    self::finish($id, false, ['category' => 'config', 'message' => 'The reset link could not be decrypted (MAIL_ENCRYPTION_KEY changed).', 'permanent' => true], true, null, (int) $m['attempts']);
                    $out['failed']++;
                    continue;
                }
                $params['link'] = $link;
            }
            $msg = MailTemplates::render((string) $m['template'], $params);
            if ($m['template']==='notification_digest') DB::query("UPDATE mail_outbox SET subject=? WHERE id=? AND status='sending'",[$msg['subject'],$id]);
            $transport ??= new SmtpTransport(MailSettingsService::transportSettings());
            $r = $transport->send(['id' => $m['uuid'], 'to' => (string) $m['recipient_email'], 'subject' => $msg['subject'], 'html' => $msg['html'], 'text' => $msg['text']]);
            unset($link, $params['link']);
            $final = $r['ok'] || ($r['permanent'] ?? false) || (int) $m['attempts'] >= (int) $m['max_attempts'];
            if (!self::finish($id, $r['ok'], $r, $r['ok'] || ($r['category'] ?? '') === 'delivery_unknown' || ($m['template'] === 'password_reset' && $final), $final ? null : (int) $m['attempts'], (int) $m['attempts'])) {
                $out['skipped']++;
                $out['unknown']++;
                continue; // Stale recovery won the race; do not claim a persisted success.
            }
            MailSettingsService::recordDelivery($r['ok'], $r['message'] ?? null);
            if (($r['category'] ?? '') === 'delivery_unknown') {
                $out['unknown']++;
            }
            $r['ok'] ? $out['sent']++ : (($r['category'] ?? '') === 'delivery_unknown' ? $out['skipped']++ : ($final ? $out['failed']++ : $out['retrying']++));
            if (!$r['ok']) {
                error_log(sprintf('[%s] mail %s to %s failed: %s', gmdate('c'), $m['uuid'], self::mask((string) $m['recipient_email']), $r['category']));
            }
        }
        return $out;
    }

    /** GET /api/settings/mail/deliveries?status=&page= — the delivery log (Super Admin), addresses masked. */
    public static function list(Request $request): array
    {
        $status = (string) ($request->query('status') ?? 'all');
        $b = new SqlParams();
        $where = ['1 = 1'];
        if (in_array($status, ['pending', 'sending', 'sent', 'failed', 'skipped'], true)) {
            $where[] = 'm.status = ' . $b->add($status);
        } elseif ($status === 'review') {
            $where[] = "m.status = 'skipped' AND m.last_error_category = 'delivery_unknown'";
        }
        $w = implode(' AND ', $where);
        $size = 20;
        $total = (int) DB::value("SELECT COUNT(*) FROM mail_outbox m WHERE {$w}", $b->all());
        $pages = max(1, (int) ceil($total / $size));
        $page = max(1, min($pages, (int) ($request->query('page') ?? 1)));
        $rows = DB::all("SELECT m.*, u.full_name FROM mail_outbox m LEFT JOIN users u ON u.id = m.recipient_user_id WHERE {$w} ORDER BY m.id DESC LIMIT {$size} OFFSET " . (($page - 1) * $size), $b->all());
        return [
            'items' => array_map(static fn ($r) => [
                'id' => (string) $r['uuid'],
                'messageId' => $r['smtp_message_id'] ?? null,
                'template' => $r['template'],
                'category' => $r['category'],
                'subject' => $r['subject'],
                'recipient' => self::mask((string) $r['recipient_email']),
                'recipientName' => $r['full_name'],
                'status' => $r['status'],
                'attempts' => (int) $r['attempts'],
                'maxAttempts' => (int) $r['max_attempts'],
                'errorCategory' => $r['last_error_category'],
                'error' => $r['last_error'],
                'nextAttemptAt' => $r['status'] === 'pending' ? AuthService::iso($r['next_attempt_at']) : null,
                'sentAt' => AuthService::iso($r['sent_at']),
                'createdAt' => AuthService::iso($r['created_at']),
                'canRetry' => $r['status'] === 'failed' && $r['params'] !== null && $r['template'] !== 'password_reset' && $r['category'] !== 'test',
            ], $rows),
            'page' => $page, 'pageSize' => $size, 'total' => $total, 'totalPages' => $pages,
        ];
    }

    /** POST /api/settings/mail/deliveries/{id}/retry — puts a failed message back in the queue (bounded: 3 more attempts). */
    public static function retry(Request $request, string $id): array
    {
        $m = preg_match('/^[0-9a-f-]{36}$/', $id) ? DB::first('SELECT * FROM mail_outbox WHERE uuid = ?', [$id]) : null;
        if (!$m) {
            throw HttpException::notFound('Delivery not found.');
        }
        if ($m['status'] !== 'failed' || $m['params'] === null || strtotime($m['created_at'] . ' UTC') < time() - 7 * 86400 || $m['template'] === 'password_reset' || $m['category'] === 'test') {
            throw HttpException::validation(['id' => 'Only failed messages can be retried (not test emails or password resets — ask for a new link instead).']);
        }
        if (!MailSettingsService::deliveryEnabled()) {
            throw new HttpException(409, 'Switch email delivery on before retrying.', null, 'mail_disabled');
        }
        if (DB::query("UPDATE mail_outbox SET status = 'pending', next_attempt_at = ?, max_attempts = LEAST(255, attempts + 3) WHERE id = ? AND status = 'failed' AND params IS NOT NULL", [DB::now(), (int) $m['id']])->rowCount() !== 1) {
            throw new HttpException(409, 'Delivery changed; refresh the log before retrying.', null, 'delivery_changed');
        }
        ActivityLogger::log($request, 'mail.delivery_retried', 'Retried email "' . $m['subject'] . '" to ' . self::mask((string) $m['recipient_email']), null, ['template' => $m['template']]);
        return ['retried' => true];
    }

    /** "ab•••@example.com" — enough to recognise, not enough to copy. */
    public static function mask(string $email): string
    {
        [$local, $domain] = array_pad(explode('@', $email, 2), 2, '');
        return mb_substr($local, 0, 2) . '•••' . ($domain !== '' ? '@' . $domain : '');
    }

    private static function finish(int $id, bool $ok, array $r, bool $wipeParams, ?int $attemptsMade, int $claimAttempt): bool
    {
        if ($ok) {
            return DB::query("UPDATE mail_outbox SET status = 'sent', sent_at = ?, smtp_message_id = ?, last_error_category = NULL, last_error = NULL, next_attempt_at = NULL"
                . ($wipeParams ? ', params = NULL' : '') . " WHERE id = ? AND status = 'sending' AND attempts = ?", [DB::now(), mb_substr((string) ($r['messageId'] ?? ''), 0, 190) ?: null, $id, $claimAttempt])->rowCount() === 1;
        }
        if ($attemptsMade !== null) {
            $wait = self::BACKOFF[$attemptsMade] ?? 240;
            return DB::query("UPDATE mail_outbox SET status = 'pending', next_attempt_at = ?, last_error_category = ?, last_error = ? WHERE id = ? AND status = 'sending' AND attempts = ?",
                [gmdate('Y-m-d H:i:s', time() + $wait * 60), $r['category'] ?? 'unknown', mb_substr((string) ($r['message'] ?? ''), 0, 255), $id, $claimAttempt])->rowCount() === 1;
        }
        // ('recipient' is the SMTP server refusing an address: a real failure, unlike Stage 1.3.11's 'not_entitled'.)
        $status = in_array($r['category'] ?? '', ['delivery_unknown', 'expired', 'preferences', 'not_entitled'], true) ? 'skipped' : 'failed';
        return DB::query("UPDATE mail_outbox SET status = '{$status}', next_attempt_at = NULL, last_error_category = ?, last_error = ?" . ($wipeParams ? ', params = NULL' : '') . " WHERE id = ? AND status = 'sending' AND attempts = ?",
            [$r['category'] ?? 'unknown', mb_substr((string) ($r['message'] ?? ''), 0, 255), $id, $claimAttempt])->rowCount() === 1;
    }
}
