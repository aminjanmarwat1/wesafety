<?php

declare(strict_types=1);

namespace App\Services\Mail;

use App\Core\Database as DB;
use App\Services\NotificationService;

/**
 * Which business events become emails, and for whom — a deliberate list, not "every notification".
 *
 * Security (always sent, whatever the preferences): password changed, password reset by an
 * administrator, password-reset links.
 * Account (always sent): learner welcome, account invitations (team members, sales agents,
 * staff-created affiliates and learners — never with a password), affiliate application decisions.
 * Notifications (only when the Super Admin's mail mode is "follow preferences" AND the person's own
 * email preference is on — the same switches as Settings → Notifications):
 *   learners        payment confirmed / failed, refund, enrollment active / completed / cancelled,
 *                   support reply, support request confirmation
 *   partners/agents payout approved / paid / rejected / failed, support reply, request confirmation
 *   staff           work that needs them: new support requests and follow-ups, payouts to review,
 *                   affiliate applications, payments to verify, reconciliation alerts
 *                   (per category: Settings → Notifications → Email column)
 *   enquiries       (Stage 1.3.11) new / closed / reopened website enquiries to the Super Admins who handle them,
 *                   and an assigned enquiry to its sales agent — own templates (config/enquiry_mail.php), platform
 *                   data only, recipient re-checked before sending (Enquiries\EnquiryNotifications)
 *
 * Optional event emails are queued after business commit. A unique event key deduplicates queue
 * rows, not SMTP delivery. A process crash between commit and callback can lose an email copy.
 */
final class EmailNotifier
{
    private const MEMBER_TYPES = [
        'student' => ['order.paid', 'order.refunded', 'payment.failed', 'enrollment.activated', 'enrollment.completed', 'enrollment.cancelled', 'support.replied'],
        'affiliate' => ['payout.approved', 'payout.paid', 'payout.rejected', 'payout.failed', 'support.replied'],
        'sales_agent' => ['payout.approved', 'payout.paid', 'payout.rejected', 'payout.failed', 'support.replied'],
    ];
    private const STAFF_TYPES = ['support.requested', 'support.follow_up', 'payout.review', 'affiliate.applied', 'payment.awaiting_verification'];
    private const ACCOUNT_TYPES = ['affiliate.approved', 'affiliate.rejected', 'affiliate.suspended', 'affiliate.activated', 'affiliate.deactivated'];
    private const SECURITY_TYPES = ['security.password_changed', 'security.password_reset'];

    /**
     * Called after business commit, independently of the recipient's in-app switch.
     * @param array<string, mixed> $n the notification (to, group, type, title, body, key…)
     */
    public static function fromNotification(array $n, string $portal, string $adminCategory, ?string $link): void
    {
        if (!MailSettingsService::deliveryEnabled()) {
            return;
        }
        $type = (string) $n['type'];
        $to = (int) $n['to'];
        // Stage 1.3.11: website enquiries (Super Admins and the assigned sales agent) use their own templates
        // (config/enquiry_mail.php) and carry a recipient rule that is checked again before sending.
        if (str_starts_with($type, 'enquiry.')) {
            self::enquiry($n, $portal, $adminCategory, $to);
            return;
        }
        $staff = in_array($portal, ['admin', 'super_admin'], true);
        $category = match (true) {
            in_array($type, self::SECURITY_TYPES, true) => 'security',
            in_array($type, self::ACCOUNT_TYPES, true) && $portal === 'affiliate' => 'account',
            $staff && (in_array($type, self::STAFF_TYPES, true) || str_starts_with($type, 'system.')) => 'notification',
            !$staff && in_array($type, self::MEMBER_TYPES[$portal] ?? [], true) => 'notification',
            default => null,
        };
        if ($category === null || ($category === 'notification' && !self::wantsEmail($to, $portal, $adminCategory))) {
            return;
        }
        $u = DB::first('SELECT email, full_name FROM users WHERE id = ?', [$to]);
        if (!$u) {
            return;
        }
        MailOutbox::queue("n:{$to}:{$n['key']}", 'notification', $category, $to, (string) $u['email'], [
            'firstName' => self::first((string) $u['full_name']), 'title' => (string) $n['title'], 'body' => (string) ($n['body'] ?? ''),
            'path' => $link, 'category' => $category,
            '_emailPreference' => ['portal' => $portal, 'category' => $adminCategory]
                + (NotificationService::personalEscalationType($type) ? ['personalEscalation'=>true] : []),
        ]);
    }

    /** Account emails for audit events that have no in-app notification for the person concerned. */
    public static function fromActivity(string $action, ?int $actorId, ?int $targetId, array $meta): void
    {
        if (!MailSettingsService::deliveryEnabled()) {
            return;
        }
        switch (true) {
            case $action === 'auth.registered' && $actorId !== null:
                if ($u = self::userRow($actorId)) {
                    MailOutbox::queue("welcome:{$actorId}", 'welcome', 'account', $actorId, $u['email'], ['firstName' => self::first($u['full_name'])]);
                }
                break;
            case $action === 'team.member_created' && $targetId !== null:
            case $action === 'sales_agents.created' && $targetId !== null:
                if ($u = self::userRow($targetId)) {
                    $sa = $u['role_slug'] === 'super_admin';
                    self::invite($targetId, $u, $sa ? 'a Super Admin' : 'a ' . $u['role_name'], $sa ? '/admin' : '/login');
                }
                break;
            case $action === 'affiliates.created' && $targetId !== null && ($meta['status'] ?? '') === 'active' && !empty($meta['hasPassword']):
                $uid = (int) DB::value('SELECT user_id FROM affiliates WHERE id = ?', [$targetId]);
                if ($uid && ($u = self::userRow($uid))) {
                    self::invite($uid, $u, 'an affiliate partner', '/login');
                }
                break;
            case $action === 'students.created' && $targetId !== null && !empty($meta['hasPassword']):
                $uid = (int) DB::value('SELECT user_id FROM students WHERE id = ?', [$targetId]);
                if ($uid && ($u = self::userRow($uid))) {
                    self::invite($uid, $u, 'a learner', '/login');
                }
                break;
            case $action === 'support.requested' && $targetId !== null:
                $s = DB::first('SELECT id, subject, requester_user_id, requester_portal FROM support_requests WHERE id = ?', [$targetId]);
                if ($s && ($u = self::userRow((int) $s['requester_user_id']))) {
                    $portal = (string) $s['requester_portal'];
                    if (!self::wantsEmail((int) $s['requester_user_id'], $portal === 'staff' ? 'admin' : $portal, 'system')) {
                        break;
                    }
                    $no = 'SUP-' . str_pad((string) $s['id'], 6, '0', STR_PAD_LEFT);
                    $path = match ($portal) {
                        'student' => "/student/help?request={$no}",
                        'affiliate' => "/affiliate/help?view=contact&request={$no}",
                        'sales_agent' => "/sales-agent/help?view=contact&request={$no}",
                        default => "/admin/help?request={$no}",
                    };
                    MailOutbox::queue("support-received:{$s['id']}", 'support_confirmation', 'notification', (int) $s['requester_user_id'], $u['email'],
                        ['firstName' => self::first($u['full_name']), 'number' => $no, 'subject' => mb_substr((string) $s['subject'], 0, 120), 'path' => $path,
                            '_emailPreference' => ['portal' => $portal === 'staff' ? 'admin' : $portal, 'category' => 'system']]);
                }
                break;
        }
    }

    /** The person's own email switch for this kind of notification (Settings → Notifications). */
    public static function wantsEmail(int $userId, string $portal, string $adminCategory): bool
    {
        $p = NotificationService::preferencesFor($userId, $portal);
        return match ($portal) {
            'admin', 'super_admin' => (bool) ($p['channels'][$adminCategory]['email'] ?? false),
            'affiliate', 'sales_agent', 'student' => (bool) ($p['email'] ?? false),
            default => false,
        };
    }

    /**
     * Stage 1.3.11: a website-enquiry email — only for the two portals that handle enquiries, only for events the
     * configuration emails, and only when the recipient's own email switch allows it (Super Admins: "Affiliates &
     * agents"; sales agents: "Transactional emails"). Parameters are platform data only (EnquiryNotifications).
     */
    private static function enquiry(array $n, string $portal, string $adminCategory, int $to): void
    {
        $mail = $n['mail'] ?? null;
        if (!is_array($mail) || !in_array($portal, ['super_admin', 'sales_agent'], true)
            || !\App\Services\Enquiries\EnquiryNotifications::emailAllowed($n, $to) || !self::wantsEmail($to, $portal, $adminCategory)) {
            return;
        }
        $u = DB::first('SELECT email, full_name FROM users WHERE id = ?', [$to]);
        if (!$u) {
            return;
        }
        MailOutbox::queue("n:{$to}:{$n['key']}", (string) $mail['template'], 'notification', $to, (string) $u['email'], (array) $mail['params'] + [
            'name' => self::first((string) $u['full_name']), 'title' => (string) $n['title'], 'body' => (string) ($n['body'] ?? ''),
            '_emailPreference' => ['portal' => $portal, 'category' => $adminCategory, 'enquiry' => (array) ($mail['entitlement'] ?? [])],
        ]);
    }

    private static function invite(int $uid, array $u, string $role, string $loginPath): void
    {
        MailOutbox::queue("invite:{$uid}", 'invitation', 'account', $uid, $u['email'], ['firstName' => self::first($u['full_name']), 'role' => $role, 'loginPath' => $loginPath]);
    }

    private static function userRow(int $id): ?array
    {
        return DB::first('SELECT u.email, u.full_name, r.slug AS role_slug, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [$id]) ?: null;
    }

    private static function first(string $name): string
    {
        return (string) explode(' ', trim($name))[0];
    }
}
