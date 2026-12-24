<?php
declare(strict_types=1);

// Stage L7 — pure checks of the final corrections: the encrypted Moodle user ID lookup hash (D10), last-access dates
// removed from every Moodle answer (D11), the read-only Progress tracking capability (D9) and the enrolment block (D7).
// No bootstrap, no .env, no database, no network.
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
    use App\Services\Lms\Moodle\MoodleRawResponse;
    use App\Services\Lms\Moodle\MoodleTransport;

    final class FixedTransport implements MoodleTransport
    {
        public int $sent = 0;
        public function __construct(private string $body) {}
        public function post(string $url, string $formBody, int $timeoutSeconds): MoodleRawResponse
        {
            $this->sent++;
            return new MoodleRawResponse(200, $this->body, true);
        }
    }

    $n = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok) use (&$n, &$fails): void {
        $n++;
        $fails += $ok ? 0 : 1;
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . "\n";
    };

    // ---------------------------------------------------------------- D10: encrypted Moodle user IDs
    Config::$values = [];
    $check('lookup hash: none without the server key (nothing can be stored)', LmsCrypto::lookupHash('moodle-user-id', '91001') === null);
    Config::$values['app.lms.encryption_key'] = base64_encode(random_bytes(32));
    $h1 = LmsCrypto::lookupHash('moodle-user-id', '91001');
    $check('lookup hash: 64 hex characters, the same for the same ID (uniqueness and lookups work)', is_string($h1) && preg_match('/^[0-9a-f]{64}$/', $h1) === 1 && $h1 === LmsCrypto::lookupHash('moodle-user-id', '91001'));
    $check('lookup hash: differs for another ID and another purpose', $h1 !== LmsCrypto::lookupHash('moodle-user-id', '91002') && $h1 !== LmsCrypto::lookupHash('other', '91001'));
    $check('lookup hash: not a plain hash of the ID (keyed: needs the server key)', $h1 !== hash('sha256', '91001') && $h1 !== hash('sha256', "moodle-user-id\x0091001"));
    $enc = LmsCrypto::encrypt('91001');
    $check('Moodle user ID stored encrypted (v1:, at least 40 characters, the ID not visible) and decrypts in memory',
        str_starts_with($enc, 'v1:') && strlen($enc) >= 40 && !str_contains($enc, '91001') && LmsCrypto::decrypt($enc) === '91001' && $enc !== LmsCrypto::encrypt('91001'));
    Config::$values['app.lms.encryption_key'] = base64_encode(random_bytes(32));
    $check('another server key: the stored ID cannot be read and the hash no longer matches', LmsCrypto::decrypt($enc) === null && LmsCrypto::lookupHash('moodle-user-id', '91001') !== $h1);

    // ---------------------------------------------------------------- D11: last-access dates never kept
    $answer = [['id' => 301, 'lastaccess' => 1767225611, 'completed' => true, 'progress' => 100, 'nested' => ['lastcourseaccess' => 5, 'firstaccess' => 4, 'keep' => 1]],
        ['id' => 302, 'lastlogin' => 3, 'currentlogin' => 2, 'lastip' => '10.0.0.1']];
    $s = MoodleClient::scrub($answer);
    $flat = json_encode($s);
    $check('scrub: every last-access, login and IP field removed at any depth; everything else kept',
        !preg_match('/lastaccess|firstaccess|lastlogin|currentlogin|lastcourseaccess|lastip/', (string) $flat)
        && $s[0]['completed'] === true && $s[0]['progress'] === 100 && $s[0]['nested'] === ['keep' => 1] && $s[1] === ['id' => 302]);
    $check('scrub: non-array answers and list keys untouched', MoodleClient::scrub(null) === null && MoodleClient::scrub([1, 2]) === [1, 2]);
    $t = new FixedTransport(json_encode([['id' => 301, 'enablecompletion' => true, 'completed' => false, 'lastaccess' => 1767225611]]));
    $c = new MoodleClient('https://lms.example.test', 'tok-SECRET-123', 5, $t, ['core_enrol_get_users_courses']);
    $got = $c->call('core_enrol_get_users_courses', ['userid' => 91001]);
    $check('call(): the answer reaches the caller without lastaccess (one request sent)', $t->sent === 1 && is_array($got) && !array_key_exists('lastaccess', $got[0]) && $got[0]['completed'] === false);
    $t = new FixedTransport(json_encode([['id' => 91001, 'email' => 'x@example.invalid', 'firstaccess' => 1, 'lastaccess' => 2, 'suspended' => false]]));
    $c = new MoodleClient('https://lms.example.test', 'tok-SECRET-123', 5, $t, ['core_user_get_users_by_field']);
    $u = $c->call('core_user_get_users_by_field', ['field' => 'id', 'values' => [91001]]);
    $check('call(): account answers lose first and last access too', !array_key_exists('lastaccess', $u[0]) && !array_key_exists('firstaccess', $u[0]) && $u[0]['suspended'] === false);

    // ---------------------------------------------------------------- D9: read-only Progress tracking capability
    $p = Caps::get('progress_tracking');
    $check('progress tracking: own token required, no write function, testable', $p['ownToken'] === true && $p['writes'] === [] && $p['testable'] === true);
    $check('progress tracking: needs only site info and the two progress read functions', $p['required'] === ['core_webservice_get_site_info', 'core_user_get_users_by_field', 'core_enrol_get_users_courses']);
    $probe = Caps::probe('progress_tracking');
    $check("progress tracking: its probe reads the service account's own courses (read-only)", $probe !== null && $probe['function'] === 'core_enrol_get_users_courses' && $probe['params'] === ['userid' => '{self}'] && in_array($probe['function'], MoodleClient::READ_FUNCTIONS, true));
    $site = ['core_webservice_get_site_info', 'core_user_get_users_by_field', 'core_enrol_get_users_courses'];
    $refused = true;
    foreach (Caps::WRITE_FUNCTIONS as $w) {
        $refused = $refused && Caps::evaluate('progress_tracking', [...$site, $w])['ok'] === false;
    }
    $check('progress tracking: a token holding any enrolment or account function is refused', $refused);
    $check('course enrolment no longer describes learner progress (separate capability)', !str_contains(Caps::get('course_enrolment')['description'], 'Moodle Progress') && str_contains(Caps::get('course_enrolment')['description'], 'D7'));

    // ---------------------------------------------------------------- D7: no atomic enrol function
    $check('D7: no atomic enrol function configured; the enrol function stays forbidden in call()', MoodleClient::ATOMIC_ENROL_FUNCTION === null && in_array('enrol_manual_enrol_users', MoodleClient::FORBIDDEN, true));

    echo "\n" . ($fails === 0 ? "{$n} Moodle final checks passed." : "{$fails} of {$n} Moodle final checks FAILED.") . "\n";
    exit($fails === 0 ? 0 : 1);
}
