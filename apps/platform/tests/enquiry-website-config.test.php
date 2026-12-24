<?php
declare(strict_types=1);

// Stage 1.3.10 unit checks: the public website form settings (EnquirySettings::publicConfig, served by
// GET /api/public/enquiries/config). Runs the real class with a stub Config; no bootstrap, .env, database or network.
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
    use App\Services\Enquiries\EnquirySettings;

    $pass = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok, string $detail = '') use (&$pass, &$fails): void {
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . ($ok || $detail === '' ? '' : "  -> {$detail}") . "\n";
        $ok ? $pass++ : $fails++;
    };

    $secret = 'unit-secret-' . bin2hex(random_bytes(8));
    $hashKey = str_repeat('k', 40) . bin2hex(random_bytes(4));
    $siteKey = '1x00000000000000000000AA';
    $base = [
        'enabled' => true,
        'hash_key' => $hashKey,
        'privacy_notice_version' => '2026-12-draft',
        'markets' => [
            'vn' => ['label' => 'Vietnam', 'currencies' => ['VND', 'USD'], 'default_currency' => 'VND', 'default_language' => 'vi'],
            'pk' => ['label' => 'Pakistan', 'currencies' => ['PKR'], 'default_currency' => 'PKR', 'default_language' => 'en'],
        ],
        'turnstile' => ['secret' => $secret, 'site_key' => $siteKey, 'allowed_hostnames' => ['tst.test'], 'expected_action' => 'enquiry'],
    ];
    // Patch values replace the base (an empty list replaces a list, unlike array_replace_recursive).
    $merge = static function (array $a, array $b) use (&$merge): array {
        foreach ($b as $k => $v) {
            $a[$k] = is_array($v) && $v !== [] && !array_is_list($v) && is_array($a[$k] ?? null) ? $merge($a[$k], $v) : $v;
        }
        return $a;
    };
    $with = static function (array $patch) use ($base, $merge): array {
        return ['app' => ['enquiries' => $merge($base, $patch)]];
    };
    $json = static fn (array $c): string => json_encode($c, JSON_THROW_ON_ERROR);

    // Fully configured: accepting, with the public values only.
    Config::$values = $with([]);
    $c = EnquirySettings::publicConfig();
    $check('fully configured with a site key: accepting', $c['accepting'] === true, $json($c));
    $check('site key and widget action are given while accepting', ($c['turnstile']['siteKey'] ?? null) === $siteKey && ($c['turnstile']['action'] ?? null) === 'enquiry');
    $check('the privacy-notice version recorded with consent is given', ($c['privacyNoticeVersion'] ?? null) === '2026-12-draft');
    $check('the message limit matches the validator (2000)', ($c['maxMessage'] ?? null) === 2000);
    $check('markets: Vietnam VND/USD (default VND, vi) and Pakistan PKR (default PKR, en)',
        $c['markets']['vn']['currencies'] === ['VND', 'USD'] && $c['markets']['vn']['defaultCurrency'] === 'VND' && $c['markets']['vn']['defaultLanguage'] === 'vi'
        && $c['markets']['pk']['currencies'] === ['PKR'] && $c['markets']['pk']['defaultCurrency'] === 'PKR' && $c['markets']['pk']['defaultLanguage'] === 'en', $json($c['markets']));
    $out = $json($c);
    $check('never contains the Turnstile secret or the hash key', !str_contains($out, $secret) && !str_contains($out, $hashKey));
    $check('never names settings or hostnames', !preg_match('/TURNSTILE_|ENQUIRY_|secret|hash|tst\.test|allowed/i', $out), $out);
    $check('only the expected keys', array_keys($c) === ['accepting', 'markets', 'turnstile', 'privacyNoticeVersion', 'maxMessage'], implode(',', array_keys($c)));

    // Anything missing: not accepting, and then nothing but the markets.
    $closed = [
        'switched off (PUBLIC_ENQUIRIES_ENABLED false)' => ['enabled' => false],
        'no Turnstile secret' => ['turnstile' => ['secret' => '']],
        'no allowed hostnames' => ['turnstile' => ['allowed_hostnames' => []]],
        'hash key too short' => ['hash_key' => 'short'],
        'no privacy-notice version' => ['privacy_notice_version' => ''],
        'no site key' => ['turnstile' => ['site_key' => '']],
        'malformed site key' => ['turnstile' => ['site_key' => '<script>bad</script>']],
    ];
    foreach ($closed as $name => $patch) {
        Config::$values = $with($patch);
        $c = EnquirySettings::publicConfig();
        $check("{$name}: not accepting, no site key, version or secret given",
            $c['accepting'] === false && array_keys($c) === ['accepting', 'markets'] && !str_contains($json($c), $secret), $json($c));
    }

    // The POST endpoint's own rule is unchanged: a missing site key does not make the intake refuse (it never needs it).
    Config::$values = $with(['turnstile' => ['site_key' => '']]);
    $check('a missing site key is not one of the intake\'s configuration problems (POST behaviour unchanged)', EnquirySettings::problems() === []);

    echo "{$pass} website config checks passed." . ($fails ? " {$fails} FAILED." : '') . "\n";
    exit($fails ? 1 : 0);
}
