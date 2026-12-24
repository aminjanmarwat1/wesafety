<?php
declare(strict_types=1);

// Stage L1 — pure checks of the Moodle foundation: site-address rules, form encoding, capability evaluation, token
// encryption at rest. No bootstrap, no .env, no database, no network.
namespace App\Core {
    final class Config {
        public static array $values = [];
        public static function get(string $key, mixed $default = null): mixed { return self::$values[$key] ?? $default; }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\Services\\Lms\\')) {
            $path = dirname(__DIR__) . '/api/app/Services/Lms/' . str_replace('\\', '/', substr($class, 17)) . '.php';
            if (is_file($path)) require $path;
        }
    });
    use App\Core\Config;
    use App\Services\Lms\LmsCrypto;
    use App\Services\Lms\Moodle\MoodleCapabilities as Caps;
    use App\Services\Lms\Moodle\MoodleClient;

    $n = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok) use (&$n, &$fails): void {
        $n++;
        $fails += $ok ? 0 : 1;
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . "\n";
    };

    // Site address
    $check('production: https site address accepted', MoodleClient::normaliseSiteUrl('https://tst.edu.vn/', true) === ['https://tst.edu.vn', null]);
    $check('a pasted REST endpoint is reduced to the site address', MoodleClient::normaliseSiteUrl('https://tst.edu.vn/webservice/rest/server.php', true)[0] === 'https://tst.edu.vn');
    $check('production: http refused', MoodleClient::normaliseSiteUrl('http://tst.edu.vn', true)[0] === null);
    $check('production: localhost / private / loopback refused', MoodleClient::normaliseSiteUrl('https://localhost', true)[0] === null
        && MoodleClient::normaliseSiteUrl('https://10.0.0.5', true)[0] === null && MoodleClient::normaliseSiteUrl('https://127.0.0.1', true)[0] === null);
    $check('query, fragment and credentials refused', MoodleClient::normaliseSiteUrl('https://tst.edu.vn/?wstoken=x', false)[0] === null
        && MoodleClient::normaliseSiteUrl('https://tst.edu.vn/#x', false)[0] === null && MoodleClient::normaliseSiteUrl('https://u:p@tst.edu.vn', false)[0] === null);
    $check('testing: loopback http allowed (fake Moodle only)', MoodleClient::normaliseSiteUrl('http://127.0.0.1:8123', false)[0] === 'http://127.0.0.1:8123');

    // Form encoding
    $enc = MoodleClient::encode(['wstoken' => 'a b&c', 'enrolments' => [['userid' => 5, 'courseid' => 9]], 'flag' => true, 'skip' => null]);
    parse_str($enc, $back);
    $check('form encoding: PHP array notation, booleans as 1, nulls left out, values escaped',
        $back === ['wstoken' => 'a b&c', 'enrolments' => [['userid' => '5', 'courseid' => '9']], 'flag' => '1'] && !str_contains($enc, ' '));

    // Capabilities
    $site = ['core_webservice_get_site_info', 'core_user_get_users_by_field'];
    // Stage L7 (D9): a sixth capability, Progress tracking, with its own read-only token.
    $check('capabilities: exactly six, all known', Caps::keys() === ['contact_subscription', 'learner_lookup', 'course_enrolment', 'progress_tracking', 'kpi_reporting', 'wesafety_reporting']);
    $progressSite = ['core_webservice_get_site_info', 'core_user_get_users_by_field', 'core_enrol_get_users_courses'];
    $check('progress tracking: needs its own token and exactly the two read functions (no write function)',
        Caps::get('progress_tracking')['ownToken'] === true && Caps::get('progress_tracking')['writes'] === [] && Caps::evaluate('progress_tracking', $progressSite)['ok'] === true
        && count(array_filter(Caps::keys(), static fn ($k) => Caps::get($k)['ownToken'])) === 1);
    $check('progress tracking: a token that can enrol is refused (no enrolment permission)', Caps::evaluate('progress_tracking', [...$progressSite, 'enrol_manual_enrol_users'])['excess'] === ['enrol_manual_enrol_users']);
    $check('learner lookup passes with its functions', Caps::evaluate('learner_lookup', $site)['ok'] === true);
    $e = Caps::evaluate('kpi_reporting', $site);
    $check('KPI reporting fails and lists the missing report-builder functions', !$e['ok'] && $e['missing'] === ['core_reportbuilder_list_reports', 'core_reportbuilder_retrieve_report']);
    $x = Caps::evaluate('learner_lookup', [...$site, 'core_user_create_users']);
    $check('a lookup token that can create accounts is refused (least privilege)', !$x['ok'] && $x['excess'] === ['core_user_create_users']);
    $enrolSite = ['core_webservice_get_site_info', 'core_enrol_get_course_enrolment_methods', 'core_enrol_get_users_courses', 'core_enrol_get_enrolled_users', 'enrol_manual_enrol_users'];
    $check('the enrolment token may hold enrol_manual_enrol_users', Caps::evaluate('course_enrolment', $enrolSite)['ok'] === true);
    $check('the enrolment token must not hold unenrol', Caps::evaluate('course_enrolment', [...$enrolSite, 'enrol_manual_unenrol_users'])['excess'] === ['enrol_manual_unenrol_users']);
    $sub = Caps::evaluate('contact_subscription', [...$site]);
    $check('contact subscription can never pass a test in this stage', $sub['ok'] === false && Caps::get('contact_subscription')['testable'] === false);

    // Token encryption at rest (existing LmsCrypto architecture)
    Config::$values['app.lms.encryption_key'] = base64_encode(random_bytes(32));
    $token = 'fixtureMoodleToken0123456789abcdef';
    $stored = LmsCrypto::encrypt($token);
    $check('token stored encrypted (v1: AES-256-GCM), never in clear text', str_starts_with($stored, 'v1:') && !str_contains($stored, $token) && !str_contains(base64_decode(substr($stored, 3)), $token));
    $check('token decrypts with the server key', LmsCrypto::decrypt($stored) === $token);
    Config::$values['app.lms.encryption_key'] = base64_encode(random_bytes(32));
    $check('token unreadable with a different server key', LmsCrypto::decrypt($stored) === null);

    // Redaction
    $c = new MoodleClient('https://tst.edu.vn', 'tok+en/with=chars0123', 5, new class implements \App\Services\Lms\Moodle\MoodleTransport {
        public function post(string $url, string $formBody, int $timeoutSeconds): \App\Services\Lms\Moodle\MoodleRawResponse { throw new \LogicException('no network in this test'); }
    });
    $m = $c->safe('raw tok+en/with=chars0123 url ' . rawurlencode('tok+en/with=chars0123') . ' form ' . urlencode('tok+en/with=chars0123') . ' mail a.b@example.test');
    $check('redaction removes the token in raw, URL and form encodings, and emails', !str_contains($m, 'chars0123') && substr_count($m, '[redacted]') === 3 && str_contains($m, '[email]'));

    echo $fails === 0 ? "{$n} Moodle foundation checks passed.\n" : "{$fails} of {$n} Moodle foundation checks FAILED.\n";
    exit($fails === 0 ? 0 : 1);
}
