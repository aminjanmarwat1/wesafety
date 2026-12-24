<?php
declare(strict_types=1);

// Stage 1.3.8 unit checks: client IP resolution behind trusted proxies (Request::clientIp), enquiry validation
// and cleaning (EnquiryValidator), the Turnstile siteverify URL rule and the enquiry configuration check.
// Runs the real classes with a stub Config; no bootstrap, .env, database or network.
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
    use App\Core\Request;
    use App\Services\Enquiries\EnquirySettings;
    use App\Services\Enquiries\EnquiryValidator;
    use App\Services\Enquiries\TurnstileVerifier;

    $pass = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok, string $detail = '') use (&$pass, &$fails): void {
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . ($ok || $detail === '' ? '' : "  -> {$detail}") . "\n";
        $ok ? $pass++ : $fails++;
    };

    // ------------------------------------------------------------ client IP (TRUSTED_PROXY)
    $ip = static fn (string $remote, ?string $xff, string $trusted) => Request::clientIp($remote, $xff, $trusted);
    $cases = [
        ['no TRUSTED_PROXY: X-Forwarded-For ignored', '198.51.100.7', '203.0.113.9', '', '198.51.100.7'],
        ['peer not trusted: X-Forwarded-For ignored', '198.51.100.7', '203.0.113.9', '127.0.0.1', '198.51.100.7'],
        ['single trusted proxy, one hop (unchanged behaviour)', '127.0.0.1', '203.0.113.9', '127.0.0.1', '203.0.113.9'],
        ['forged left-most entry is NOT used (right-most untrusted wins)', '127.0.0.1', '6.6.6.6, 203.0.113.9', '127.0.0.1', '203.0.113.9'],
        ['CIDR chain: skips trusted proxies from the right', '10.1.2.3', '6.6.6.6, 203.0.113.5, 10.0.0.7', '10.0.0.0/8', '203.0.113.5'],
        ['list of IPs and CIDRs', '172.16.5.5', '203.0.113.5, 192.0.2.10', '192.0.2.10, 172.16.0.0/12', '203.0.113.5'],
        ['IPv6 CIDR (Cloudflare-style range)', '2400:cb00::1', '2001:db8::9', '2400:cb00::/32', '2001:db8::9'],
        ['every hop trusted: left-most used', '10.0.0.1', '10.0.0.2, 10.0.0.3', '10.0.0.0/8', '10.0.0.2'],
        ['invalid entry: stops at the last trusted hop', '127.0.0.1', 'not-an-ip', '127.0.0.1', '127.0.0.1'],
        ['invalid entry inside chain: never jumps past it', '10.0.0.9', '1.2.3.4, garbage, 10.0.0.5', '10.0.0.0/8', '10.0.0.5'],
        ['empty header: peer address', '127.0.0.1', '', '127.0.0.1', '127.0.0.1'],
        ['missing header: peer address', '127.0.0.1', null, '127.0.0.1', '127.0.0.1'],
        ['/20 boundary: inside', '192.168.31.255', '203.0.113.1', '192.168.16.0/20', '203.0.113.1'],
        ['/20 boundary: outside is not trusted', '192.168.32.1', '203.0.113.1', '192.168.16.0/20', '192.168.32.1'],
        ['invalid prefix length ignored (/33)', '10.0.0.1', '203.0.113.1', '10.0.0.0/33', '10.0.0.1'],
        ['IPv4 range never matches an IPv6 peer', '::1', '203.0.113.1', '0.0.0.0/0', '::1'],
    ];
    foreach ($cases as [$label, $remote, $xff, $trusted, $want]) {
        $got = $ip($remote, $xff, $trusted);
        $check("client IP: {$label}", $got === $want, "got {$got}, want {$want}");
    }

    // ------------------------------------------------------------ validation
    $markets = [
        'vn' => ['label' => 'Vietnam', 'currencies' => ['VND', 'USD'], 'default_currency' => 'VND', 'default_language' => 'vi'],
        'pk' => ['label' => 'Pakistan', 'currencies' => ['PKR'], 'default_currency' => 'PKR', 'default_language' => 'en'],
    ];
    $base = ['enquiry_type' => 'contact', 'market' => 'vn', 'full_name' => 'Nguyễn Văn An', 'email' => 'An@Example.com',
        'message' => 'Please call me about training.', 'consent' => true];
    $v = static fn (array $over, array $drop = []) => EnquiryValidator::validate(array_diff_key(array_merge($base, $over), array_flip($drop)), $markets);

    [$o, $e] = $v([]);
    $check('valid Vietnam enquiry: no errors, VND and Vietnamese by default, email lower-cased',
        $e === [] && $o['currency'] === 'VND' && $o['language'] === 'vi' && $o['email'] === 'an@example.com' && $o['marketing_consent'] === false, json_encode($e));
    [$o, $e] = $v(['market' => 'pk']);
    $check('Pakistan enquiry: PKR and English by default', $e === [] && $o['currency'] === 'PKR' && $o['language'] === 'en', json_encode($e));
    [$o, $e] = $v(['currency' => 'usd']);
    $check('Vietnam may ask for USD', $e === [] && $o['currency'] === 'USD', json_encode($e));
    [, $e] = $v(['currency' => 'PKR']);
    $check('Vietnam cannot ask for PKR', isset($e['currency']));
    [, $e] = $v(['market' => 'pk', 'currency' => 'USD']);
    $check('Pakistan cannot ask for USD', isset($e['currency']));
    [, $e] = $v([], ['market']);
    $check('market is required (no Pakistan default)', isset($e['market']));
    [, $e] = $v(['market' => 'us']);
    $check('unknown market refused', isset($e['market']));
    [, $e] = $v(['enquiry_type' => 'admin']);
    $check('unknown enquiry type refused', isset($e['enquiry_type']));
    foreach (['missing' => null, 'string "true"' => 'true', 'number 1' => 1, 'false' => false] as $label => $value) {
        [, $e] = $value === null ? $v([], ['consent']) : $v(['consent' => $value]);
        $check("consent {$label} refused (must be exactly true)", isset($e['consent']));
    }
    [$o, $e] = $v(['marketing_consent' => true]);
    $check('marketing consent true is kept separately', $e === [] && $o['marketing_consent'] === true);
    [, $e] = $v(['marketing_consent' => 'yes']);
    $check('marketing consent must be a boolean', isset($e['marketing_consent']));
    foreach (['markup' => '<b>An</b>', 'link' => 'An http://spam.example', 'www link' => 'www.spam.example', 'one letter' => 'A', 'digits only' => '12345', 'too long' => str_repeat('a', 121)] as $label => $name) {
        [, $e] = $v(['full_name' => $name]);
        $check("name refused: {$label}", isset($e['full_name']));
    }
    [$o, $e] = $v(['full_name' => ['$ne' => '']]);
    $check('an object instead of a name is refused, not an error', isset($e['full_name']) && $o['full_name'] === '');
    [, $e] = $v(['email' => 'not-an-email']);
    $check('invalid email refused', isset($e['email']));
    [, $e] = $v([], ['email']);
    $check('email or phone required', isset($e['email']));
    [$o, $e] = $v(['phone' => '+84 (28) 3812-3456'], ['email']);
    $check('phone alone is enough', $e === [] && $o['phone'] === '+84 (28) 3812-3456', json_encode($e));
    [, $e] = $v(['phone' => '0300-CALLME'], ['email']);
    $check('phone with letters refused', isset($e['phone']));
    [, $e] = $v(['enquiry_type' => 'callback']);
    $check('callback needs a phone number', isset($e['phone']));
    [, $e] = $v(['message' => str_repeat('x', 2001)]);
    $check('message over 2000 characters refused', isset($e['message']));
    [, $e] = $v([], ['message']);
    $check('contact form needs a message', isset($e['message']));
    [, $e] = $v(['enquiry_type' => 'quotation']);
    $check('quotation needs the course', isset($e['course_interest']));
    [$o, $e] = $v(['full_name' => "Nguy\u{202E}ễn\u{200B} \x00Văn\tAn", 'message' => "Line one\x07\r\n\r\n\r\n\r\nLine two\u{2066}"]);
    $check('control and invisible characters removed; one line for names, line breaks kept in messages',
        $e === [] && $o['full_name'] === 'Nguyễn Văn An' && $o['message'] === "Line one\n\nLine two", json_encode([$o['full_name'], $o['message'], $e], JSON_UNESCAPED_UNICODE));
    [$o, $e] = $v(['password' => 'x', 'role' => 'super_admin', 'is_admin' => true, 'ip' => '1.2.3.4']);
    $check('unknown fields are dropped (never stored)', $e === [] && !array_intersect(array_keys($o), ['password', 'role', 'is_admin', 'ip']));
    [$o, $e] = $v(['enquiry_type' => 'quotation', 'course_interest' => 'NEBOSH IGC', 'details' => ['seats' => '12', 'format' => 'Online', 'cv_url' => 'https://x', 'month' => 'May']]);
    $check('details: only the form\'s whitelisted keys are kept', $e === [] && $o['details'] === ['format' => 'Online', 'seats' => 12], json_encode([$o['details'], $e]));
    foreach (['seats 0' => ['seats' => 0], 'list instead of object' => ['a', 'b'], 'over 120 characters' => ['format' => str_repeat('y', 121)]] as $label => $details) {
        [, $e] = $v(['enquiry_type' => 'quotation', 'course_interest' => 'NEBOSH IGC', 'details' => $details]);
        $check("details refused: {$label}", isset($e['details']));
    }
    [$o, $e] = $v(['source_page' => '/en/contact/?utm_source=x&email=a@b.c']);
    $check('page reference kept as a same-site path without query string', $e === [] && $o['source_page'] === '/en/contact/', (string) $o['source_page']);
    foreach (['https://evil.example/', '//evil.example/x', 'javascript:alert(1)'] as $page) {
        [, $e] = $v(['source_page' => $page]);
        $check("off-site page reference refused: {$page}", isset($e['source_page']));
    }
    [$o, $e] = $v(['submission_id' => 'A3F1C2D4-5B6E-4F70-8A9B-0C1D2E3F4A5B']);
    $check('submission id: a UUID v4 is accepted and lower-cased', $e === [] && $o['submission_id'] === 'a3f1c2d4-5b6e-4f70-8a9b-0c1d2e3f4a5b');
    [, $e] = $v(['submission_id' => "1' OR '1'='1"]);
    $check('submission id: anything else refused', isset($e['submission_id']));
    [, $e] = $v(['country' => 'Vietnam']);
    $check('country must be a 2-letter code', isset($e['country']));
    [, $e] = $v(['full_name' => '', 'email' => 'bad']);
    $check('error messages never repeat the submitted value', !str_contains(json_encode($e), 'bad'));

    // ------------------------------------------------------------ Turnstile URL rule and verification guard
    foreach (['testing' => true, 'local' => true, 'development' => false, 'staging' => false, 'production' => false, '' => false] as $env => $override) {
        Config::$values = ['app' => ['env' => $env === '' ? null : $env, 'enquiries' => ['turnstile' => ['verify_url' => 'http://127.0.0.1:9/siteverify']]]];
        if ($env === '') unset(Config::$values['app']['env']);
        $url = TurnstileVerifier::verifyUrl();
        $label = $env === '' ? 'unset (production default)' : $env;
        $check("siteverify URL override " . ($override ? 'honoured' : 'ignored') . " for APP_ENV={$label}",
            $url === ($override ? 'http://127.0.0.1:9/siteverify' : TurnstileVerifier::OFFICIAL_URL), $url);
    }
    Config::$values = ['app' => ['env' => 'testing', 'enquiries' => ['turnstile' => ['verify_url' => '']]]];
    $check('no override: the official Cloudflare URL', TurnstileVerifier::verifyUrl() === 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    // Port 9 (discard) on loopback: if these reached the network they would come back "unavailable", not "failed".
    Config::$values = ['app' => ['env' => 'testing', 'enquiries' => ['turnstile' => ['verify_url' => 'http://127.0.0.1:9/', 'secret' => 's', 'timeout_seconds' => 2]]]];
    $r1 = TurnstileVerifier::verify('', '203.0.113.1', null);
    $r2 = TurnstileVerifier::verify(str_repeat('t', 2049), '203.0.113.1', null);
    $check('missing token fails without calling Cloudflare', $r1['result'] === TurnstileVerifier::FAILED && $r1['reason'] === 'missing-or-oversized-token');
    $check('token over 2048 characters fails without calling Cloudflare', $r2['result'] === TurnstileVerifier::FAILED && $r2['reason'] === 'missing-or-oversized-token');

    // ------------------------------------------------------------ configuration check
    $full = ['hash_key' => str_repeat('k', 32), 'privacy_notice_version' => '2026-12', 'markets' => $markets,
        'turnstile' => ['secret' => 'secret-value-xyz', 'allowed_hostnames' => ['tst.edu.vn']]];
    Config::$values = ['app' => ['enquiries' => $full]];
    $check('fully configured: no problems', EnquirySettings::problems() === []);
    $expect = ['hash_key' => 'ENQUIRY_HASH_KEY', 'privacy_notice_version' => 'ENQUIRY_PRIVACY_NOTICE_VERSION'];
    Config::$values = ['app' => ['enquiries' => array_merge($full, ['hash_key' => str_repeat('k', 31), 'privacy_notice_version' => 'bad version!'])]];
    $check('short hash key and invalid notice version are reported', EnquirySettings::problems() === array_values($expect), json_encode(EnquirySettings::problems()));
    Config::$values = ['app' => ['enquiries' => array_merge($full, ['turnstile' => ['secret' => '', 'allowed_hostnames' => []]])]];
    $p = EnquirySettings::problems();
    $check('missing Turnstile secret and hostnames are reported by NAME only', $p === ['TURNSTILE_SECRET_KEY', 'TURNSTILE_ALLOWED_HOSTNAMES'] && !str_contains(json_encode($p), 'secret-value'), json_encode($p));
    Config::$values = [];
    $check('disabled by default', EnquirySettings::enabled() === false);

    echo $fails === 0 ? "{$pass} enquiry foundation checks passed.\n" : "{$fails} of " . ($pass + $fails) . " enquiry foundation checks FAILED.\n";
    exit($fails === 0 ? 0 : 1);
}
