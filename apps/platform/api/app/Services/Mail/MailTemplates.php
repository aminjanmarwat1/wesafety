<?php

declare(strict_types=1);

namespace App\Services\Mail;

use App\Core\Config;

/**
 * The platform's email templates: one layout (HTML + plain text) and a handful of messages. Every
 * value that came from a person or the database is HTML-escaped. Links are only ever built from the
 * trusted frontend URL (app.mail.frontend_url) plus a path the platform chose — never from the
 * request's Host header or from user input. Nothing secret goes into an email except, for a password
 * reset, the single-use reset link itself.
 */
final class MailTemplates
{
    /**
     * @param array<string, mixed> $p template parameters
     * @return array{subject: string, html: string, text: string}
     */
    public static function render(string $template, array $p): array
    {
        // Stage 1.3.11: website-enquiry emails take their wording from config/enquiry_mail.php, in the market's
        // language; they use the same frame (escaping, links from the trusted frontend URL) as every other email.
        if (in_array($template, EnquiryMailTemplates::TEMPLATES, true)) {
            $c = EnquiryMailTemplates::compose($template, $p);
            return [
                'subject' => self::oneLine($c['subject']),
                'html' => self::html($c['heading'], $c['lines'], $c['button'], $c['note'], $c['lang'], $c['frame']),
                'text' => self::text($c['heading'], $c['lines'], $c['button'], $c['note'], $c['frame']),
            ];
        }
        $name = self::platformName();
        $hello = 'Hello' . (trim((string) ($p['firstName'] ?? '')) !== '' ? ' ' . trim((string) $p['firstName']) : '') . ',';
        [$subject, $heading, $lines, $button, $note] = match ($template) {
            'password_reset' => [
                "Reset your {$name} password",
                'Reset your password',
                [$hello, "We received a request to reset the password for your {$name} account. Use the button below to choose a new one. The link works once and expires in " . (int) ($p['minutes'] ?? 30) . ' minutes.'],
                ['Choose a new password', (string) ($p['link'] ?? '')],
                "If you didn't ask for this, you can ignore this email — your password stays the same.",
            ],
            'welcome' => [
                "Welcome to {$name}",
                'Your learner account is ready',
                [$hello, "Thanks for creating your {$name} account. You can sign in any time to see your courses, orders and certificates."],
                ['Sign in', self::url('/login')],
                null,
            ],
            'invitation' => [
                "Your {$name} account",
                'An account has been created for you',
                [$hello, "A {$name} account has been created for you as " . (string) ($p['role'] ?? 'a team member') . '. Sign in with the temporary password your administrator gives you — you\'ll choose your own password the first time you sign in. You can also set one yourself with "Forgot password" on the sign-in page.'],
                ['Sign in', self::url((string) ($p['loginPath'] ?? '/login'))],
                'We never send passwords by email.',
            ],
            'support_confirmation' => [
                'We received your request ' . (string) ($p['number'] ?? ''),
                'We received your support request',
                [$hello, 'Thanks for getting in touch. Your request ' . (string) ($p['number'] ?? '') . ' — "' . (string) ($p['subject'] ?? '') . '" — is with our team. We\'ll reply in the portal, and you can add details there at any time.'],
                ['View your request', self::url((string) ($p['path'] ?? '/login'))],
                null,
            ],
            'notification_digest' => [
                'Your '.count($p['items'] ?? [])." notifications — {$name}",
                'Notification summary',
                array_merge([$hello],array_map(static fn(array $item): string => (string)$item['title'].(!empty($item['body']) ? ': '.(string)$item['body'] : ''),$p['items'] ?? [])),
                ['Open notifications',self::url('/'.(($p['items'][0]['preference']['portal'] ?? '')==='super_admin' ? 'notifications' : 'admin/notifications'))],
                'This summary includes pending optional notifications. You can change delivery frequency and quiet hours in Settings.',
            ],
            'notification' => [
                (string) ($p['title'] ?? 'Notification') . " — {$name}",
                (string) ($p['title'] ?? 'Notification'),
                array_values(array_filter([$hello, (string) ($p['body'] ?? '')])),
                !empty($p['path']) ? ['Open in the portal', self::url((string) $p['path'])] : null,
                ($p['category'] ?? '') === 'security'
                    ? 'This is a security notice about your account, so it is sent whatever your email preferences are.'
                    : 'You can change which emails you get in Settings → Notifications.',
            ],
            'test' => [
                "Test email from {$name}",
                'Your email settings work',
                [$hello, "This test email was sent from {$name} to check the mail configuration. If you're reading it, the mail server accepted and delivered it."],
                null,
                'Sent at ' . gmdate('j M Y, H:i') . ' UTC.',
            ],
            default => throw new \InvalidArgumentException("Unknown email template {$template}."),
        };
        return [
            'subject' => self::oneLine($subject),
            'html' => self::html($heading, $lines, $button, $note),
            'text' => self::text($heading, $lines, $button, $note),
        ];
    }

    /** Absolute link into the web app from a path the platform chose (only "/…" paths are accepted). */
    public static function url(string $path): string
    {
        $base = (string) Config::get('app.mail.frontend_url', '');
        if (!str_starts_with($path, '/') || str_starts_with($path, '//')) {
            $path = '/';
        }
        return $base . $path;
    }

    private static function platformName(): string
    {
        return (string) (Config::get('app.identity.platform_name') ?: 'TST Partner Education Platform');
    }

    private static function oneLine(string $s): string
    {
        return mb_substr(trim((string) preg_replace('/[\r\n\t]+/', ' ', $s)), 0, 190);
    }

    private static function e(string $s): string
    {
        return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    /**
     * @param array<string, string> $frame translated frame labels (Stage 1.3.11); English when empty
     * @return list<string>
     */
    private static function contacts(array $frame = []): array
    {
        $c = static fn (string $k) => trim((string) Config::get("app.support.{$k}", ''));
        return array_values(array_filter([
            $c('email') !== '' ? ($frame['email'] ?? 'Email') . ': ' . $c('email') : null,
            $c('phone') !== '' ? ($frame['phone'] ?? 'Phone') . ': ' . $c('phone') : null,
            $c('whatsapp') !== '' ? ($frame['whatsapp'] ?? 'WhatsApp') . ': ' . $c('whatsapp') : null,
            $c('hours') !== '' ? ($frame['hours'] ?? 'Hours') . ': ' . $c('hours') : null,
        ]));
    }

    /**
     * @param list<string> $lines @param array{0: string, 1: string}|null $button
     * @param array<string, string> $frame Stage 1.3.11: translated frame labels; empty = the original English frame
     */
    private static function html(string $heading, array $lines, ?array $button, ?string $note, string $lang = 'en', array $frame = []): string
    {
        $e = self::e(...);
        $name = $e(self::platformName());
        $org = $e((string) (Config::get('app.identity.organization_name') ?: 'TST Education'));
        $body = '';
        foreach ($lines as $line) {
            $body .= '<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#334155;">' . nl2br($e($line)) . '</p>';
        }
        if ($button && $button[1] !== '') {
            $body .= '<p style="margin:22px 0;"><a href="' . $e($button[1]) . '" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">'
                . $e($button[0]) . '</a></p>'
                . '<p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:#64748b;">'
                . (isset($frame['button_fallback']) ? $e($frame['button_fallback']) : 'If the button doesn\'t work, copy this address into your browser:')
                . '<br><span style="word-break:break-all;color:#1d4ed8;">' . $e($button[1]) . '</span></p>';
        }
        if ($note) {
            $body .= '<p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#64748b;">' . $e($note) . '</p>';
        }
        $contacts = self::contacts($frame);
        $support = $contacts ? '<p style="margin:0 0 6px;">' . (isset($frame['help']) ? $e($frame['help']) : 'Need help?') . ' ' . $e(implode(' · ', $contacts)) . '</p>' : '';
        return '<!doctype html><html lang="' . (in_array($lang, ['en', 'vi'], true) ? $lang : 'en') . '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . $e($heading) . '</title></head>'
            . '<body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Helvetica,Arial,sans-serif;">'
            . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px;"><tr><td align="center">'
            . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;">'
            . '<tr><td style="padding:22px 28px;border-bottom:1px solid #e2e8f0;"><span style="font-size:16px;font-weight:700;color:#0f172a;">' . $name . '</span></td></tr>'
            . '<tr><td style="padding:26px 28px;"><h1 style="margin:0 0 18px;font-size:20px;line-height:1.3;color:#0f172a;">' . $e($heading) . '</h1>' . $body . '</td></tr>'
            . '<tr><td style="padding:18px 28px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#64748b;">' . $support
            . '<p style="margin:0;">' . $org . ' · ' . $name . '</p></td></tr>'
            . '</table></td></tr></table></body></html>';
    }

    /** @param list<string> $lines @param array{0: string, 1: string}|null $button @param array<string, string> $frame */
    private static function text(string $heading, array $lines, ?array $button, ?string $note, array $frame = []): string
    {
        $out = [$heading, str_repeat('=', min(60, mb_strlen($heading))), ''];
        foreach ($lines as $line) {
            $out[] = $line;
            $out[] = '';
        }
        if ($button && $button[1] !== '') {
            $out[] = $button[0] . ': ' . $button[1];
            $out[] = '';
        }
        if ($note) {
            $out[] = $note;
            $out[] = '';
        }
        $contacts = self::contacts($frame);
        if ($contacts) {
            $out[] = ($frame['help'] ?? 'Need help?') . ' ' . implode(' · ', $contacts);
        }
        $out[] = '-- ';
        $out[] = (string) (Config::get('app.identity.organization_name') ?: 'TST Education') . ' · ' . self::platformName();
        return implode("\n", $out);
    }
}
