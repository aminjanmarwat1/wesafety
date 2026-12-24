<?php
declare(strict_types=1);

// Stage 1.3.11 unit checks: the configurable website-enquiry email templates (config/enquiry_mail.php, rendered by
// EnquiryMailTemplates through MailTemplates). Runs the real classes and the real template file with a stub Config;
// no bootstrap, .env, database, network or email.
namespace App\Core {
    final class Config {
        /** @var array<string, mixed> */
        public static array $values = [];
        public static function get(string $key, mixed $default = null): mixed {
            $v = self::$values;
            foreach (explode('.', $key) as $part) {
                if (!is_array($v) || !array_key_exists($part, $v)) return $default;
                $v = $v[$part];
            }
            return $v;
        }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            $path = dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
            if (is_file($path)) require $path;
        }
    });
    use App\Core\Config;
    use App\Services\Mail\EnquiryMailTemplates;
    use App\Services\Mail\MailTemplates;

    $pass = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok, string $detail = '') use (&$pass, &$fails): void {
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . ($ok || $detail === '' ? '' : "  -> {$detail}") . "\n";
        $ok ? $pass++ : $fails++;
    };

    $shipped = require dirname(__DIR__) . '/api/config/enquiry_mail.php';
    $reset = static function (array $mail = null, array $markets = []) use ($shipped): void {
        Config::$values = [
            'app' => [
                'mail' => ['frontend_url' => 'https://portal.example.invalid'],
                'identity' => ['platform_name' => 'TST Partner Education Platform', 'organization_name' => 'TST Education'],
                'support' => ['email' => 'help@example.invalid', 'phone' => '+84 28 0000 0000'],
                'enquiries' => ['markets' => array_replace_recursive([
                    'vn' => ['label' => 'Vietnam', 'currencies' => ['VND', 'USD'], 'default_currency' => 'VND', 'default_language' => 'vi', 'timezone' => 'Asia/Ho_Chi_Minh', 'email_language' => 'en', 'notify' => []],
                    'pk' => ['label' => 'Pakistan', 'currencies' => ['PKR'], 'default_currency' => 'PKR', 'default_language' => 'en', 'timezone' => 'Asia/Karachi', 'email_language' => 'en', 'notify' => []],
                ], $markets)],
            ],
            'enquiry_mail' => $mail ?? $shipped,
        ];
    };
    $params = static fn (string $market, array $extra = []) => $extra + [
        'name' => 'Lan', 'number' => 'ENQ-000042', 'type' => 'quotation', 'market' => $market, 'currency' => $market === 'pk' ? 'PKR' : 'VND',
        'receivedAt' => '2026-12-21 07:05:00', 'lead' => 'LD-00012', 'actor' => 'Minh Tran',
        'path' => in_array('lead', array_keys($extra), true) ? '/sales-agent/leads?lead=LD-00012' : '/enquiries?enquiry=0b0e8c3e-1111-4222-8333-444455556666',
    ];

    // 1. The shipped wording is complete and valid.
    $reset();
    $check('config/enquiry_mail.php: every template, label, type and market is present in English and Vietnamese, with known placeholders only',
        EnquiryMailTemplates::problems() === [], json_encode(EnquiryMailTemplates::problems()));
    $check('five enquiry templates are routed through MailTemplates', EnquiryMailTemplates::TEMPLATES === ['enquiry_received', 'enquiry_assigned', 'enquiry_linked', 'enquiry_closed', 'enquiry_reopened']);

    // 2. Every template renders in both languages for both markets, with nothing left unreplaced.
    $all = true;
    $bad = [];
    foreach (['en', 'vi'] as $lang) {
        foreach (['vn', 'pk'] as $market) {
            $reset(null, [$market => ['email_language' => $lang]]);
            foreach (EnquiryMailTemplates::TEMPLATES as $t) {
                $r = MailTemplates::render($t, $params($market));
                $text = $r['subject'] . $r['html'] . $r['text'];
                $ok = $r['subject'] !== '' && str_contains($r['subject'], 'ENQ-000042') && !preg_match('/\{[a-z_]+\}/', $text)
                    && str_contains($r['html'], '<html lang="' . $lang . '">') && str_contains($r['text'], 'https://portal.example.invalid/');
                if (!$ok) { $all = false; $bad[] = "{$t}/{$lang}/{$market}"; }
            }
        }
    }
    $check('all 5 templates x 2 languages x 2 markets render: subject with the number, no placeholder left, html lang, absolute platform link', $all, implode(', ', $bad));

    // 3. Language follows the market's setting; the visitor-facing default language does not matter.
    $reset(null, ['vn' => ['email_language' => 'vi']]);
    $vi = MailTemplates::render('enquiry_received', $params('vn'));
    $en = MailTemplates::render('enquiry_received', $params('pk'));
    $check('Vietnam market set to vi: Vietnamese subject, labels, type and frame', str_starts_with($vi['subject'], 'Yêu cầu mới từ website ENQ-000042')
        && str_contains($vi['text'], 'Loại: Đăng ký khóa học / báo giá') && str_contains($vi['text'], 'Văn phòng TST: Việt Nam') && str_contains($vi['text'], 'Xin chào Lan,')
        && str_contains($vi['html'], 'Nếu nút không hoạt động') && str_contains($vi['html'], 'Cần hỗ trợ? Email: help@example.invalid'), $vi['subject']);
    $check('Pakistan market (en): English subject and labels', $en['subject'] === 'New website enquiry ENQ-000042: Course registration / quotation (Pakistan)'
        && str_contains($en['text'], 'TST office: Pakistan') && str_contains($en['text'], 'Currency: PKR'), $en['subject']);

    // 4. Local time per office.
    $check('received time is shown in the office\'s own time zone (07:05 UTC = 14:05 Vietnam, 12:05 Pakistan)',
        str_contains($vi['text'], '14:05, 21/12/2026 (giờ Việt Nam)') && str_contains($en['text'], '21 Dec 2026, 12:05 (Pakistan time)'));

    // 5. Links: Super Admins open the enquiry, agents open their lead; both from the trusted frontend URL.
    $reset();
    $sa = MailTemplates::render('enquiry_closed', $params('vn'));
    $ag = MailTemplates::render('enquiry_assigned', $params('vn', ['lead' => 'LD-00012']));
    $check('Super Admin emails link to /enquiries?enquiry=<id>; agent emails link to /sales-agent/leads?lead=<lead>',
        str_contains($sa['text'], 'https://portal.example.invalid/enquiries?enquiry=0b0e8c3e-1111-4222-8333-444455556666')
        && str_contains($ag['text'], 'https://portal.example.invalid/sales-agent/leads?lead=LD-00012'));
    $evil = MailTemplates::render('enquiry_received', $params('vn', ['path' => '//evil.example/x']));
    $check('a path that is not platform-relative never becomes an outside link', !str_contains($evil['text'], 'evil.example') && str_contains($evil['text'], 'https://portal.example.invalid/'));

    // 6. Escaping and header safety.
    $x = MailTemplates::render('enquiry_closed', $params('vn', ['actor' => '<script>alert(1)</script> & "Eve"']));
    $check('staff names are HTML-escaped in the HTML part', str_contains($x['html'], '&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Eve&quot;') && !str_contains($x['html'], '<script>alert'));
    $y = MailTemplates::render('enquiry_received', $params('vn', ['number' => "ENQ-1\r\nBcc: someone@example.invalid"]));
    $check('line breaks in a value can never reach the subject (no header injection)', !preg_match('/[\r\n]/', $y['subject']), json_encode($y['subject']));

    // 7. Only platform data: visitor fields passed by mistake are ignored.
    $z = MailTemplates::render('enquiry_received', $params('vn', ['full_name' => 'Visitor Secret Name', 'email' => 'visitor@example.invalid',
        'phone' => '+84 900 000 001', 'message' => 'Click http://phish.example', 'course_interest' => 'NEBOSH secret', 'organisation' => 'Org Secret']));
    $leak = array_filter(['Visitor Secret Name', 'visitor@example.invalid', '+84 900 000 001', 'phish.example', 'NEBOSH secret', 'Org Secret'], static fn ($s) => str_contains($z['subject'] . $z['html'] . $z['text'], $s));
    $check('the visitor\'s name, email, phone, message, course and organisation never appear, even if passed', $leak === [], implode(', ', $leak));

    // 8. Configurable: a market override changes only that market.
    $mail = $shipped;
    $mail['overrides']['pk'] = ['templates' => ['enquiry_received' => ['subject' => 'Pakistan desk: {number} ({type})']]];
    $reset($mail);
    $check('a per-market override in config changes that market only', MailTemplates::render('enquiry_received', $params('pk'))['subject'] === 'Pakistan desk: ENQ-000042 (Course registration / quotation)'
        && str_starts_with(MailTemplates::render('enquiry_received', $params('vn'))['subject'], 'New website enquiry ENQ-000042'));
    $mail = $shipped;
    $mail['languages']['en']['templates']['enquiry_closed']['lines'] = ['Edited wording: {actor} closed {number}.'];
    $reset($mail);
    $check('editing the wording in config changes the email without a code change', str_contains(MailTemplates::render('enquiry_closed', $params('vn'))['text'], 'Edited wording: Minh Tran closed ENQ-000042.'));

    // 9. Broken configuration is reported and never stops sending.
    $mail = $shipped;
    unset($mail['languages']['vi']['templates']['enquiry_reopened']);
    $mail['languages']['en']['templates']['enquiry_received']['subject'] = 'Hello {secret_token} {number}';
    $reset($mail, ['vn' => ['email_language' => 'vi'], 'pk' => ['email_language' => 'fr', 'timezone' => 'Mars/Olympus']]);
    $p = EnquiryMailTemplates::problems();
    $check('problems() reports a missing template, an unknown placeholder, an unsupported language and a bad time zone',
        in_array('vi: template enquiry_reopened missing', $p, true) && in_array('en: unknown placeholder {secret_token}', $p, true)
        && in_array('market pk: email language must be one of en, vi', $p, true) && in_array('market pk: time zone missing or invalid', $p, true), json_encode($p));
    $fallback = MailTemplates::render('enquiry_reopened', $params('vn'));
    $check('a missing template falls back to built-in English wording instead of failing', $fallback['subject'] === 'Website enquiry ENQ-000042 was reopened' && str_contains($fallback['text'], 'Minh Tran reopened website enquiry ENQ-000042'));
    $fr = MailTemplates::render('enquiry_received', $params('pk'));
    $check('an unsupported language falls back to English; a bad time zone falls back to UTC', str_contains($fr['text'], 'TST office: Pakistan') && str_contains($fr['text'], '21 Dec 2026, 07:05'), $fr['text']);
    $reset(['languages' => []]);
    $empty = MailTemplates::render('enquiry_assigned', $params('vn', ['lead' => 'LD-00012']));
    $check('even with an empty template file, every enquiry email still renders (built-in English)', $empty['subject'] === 'Website enquiry ENQ-000042 assigned to you' && str_contains($empty['text'], 'LD-00012'));

    // 10. The original English frame of the other emails is unchanged.
    $reset();
    $n = MailTemplates::render('notification', ['firstName' => 'Ann', 'title' => 'Payout approved', 'body' => 'Body', 'path' => '/payouts', 'category' => 'notification']);
    $check('other emails keep the original English frame (lang="en", button fallback text, "Need help?" contacts)',
        str_contains($n['html'], '<html lang="en">') && str_contains($n['html'], 'If the button doesn\'t work, copy this address into your browser:<br>')
        && str_contains($n['html'], '>Need help? Email: help@example.invalid · Phone: +84 28 0000 0000</p>') && str_contains($n['text'], 'Need help? Email: help@example.invalid'));

    echo "{$pass} enquiry email template checks passed." . ($fails ? " {$fails} FAILED." : '') . "\n";
    exit($fails ? 1 : 0);
}
