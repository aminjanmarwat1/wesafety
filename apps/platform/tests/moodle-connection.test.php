<?php
declare(strict_types=1);

// Stage L2 — pure checks of Moodle connection & authentication: version policy, error classification (fake
// transport), site details, connection checks and capability permission checks. No bootstrap, no .env, no
// database, no network, no real Moodle.
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\Services\\Lms\\')) {
            $path = dirname(__DIR__) . '/api/app/Services/Lms/' . str_replace('\\', '/', substr($class, 17)) . '.php';
            if (is_file($path)) require $path;
        }
    });

    use App\Services\Lms\Moodle\MoodleCapabilities as Caps;
    use App\Services\Lms\Moodle\MoodleClient;
    use App\Services\Lms\Moodle\MoodleConnectionVerifier as V;
    use App\Services\Lms\Moodle\MoodleException;
    use App\Services\Lms\Moodle\MoodleRawResponse;
    use App\Services\Lms\Moodle\MoodleTransport;
    use App\Services\Lms\Moodle\MoodleVersionPolicy as P;

    final class FakeTransport implements MoodleTransport
    {
        public int $calls = 0;
        public array $bodies = [];
        /** @param list<MoodleRawResponse> $answers */
        public function __construct(private array $answers) {}
        public function post(string $url, string $formBody, int $timeoutSeconds): MoodleRawResponse
        {
            $this->calls++;
            $this->bodies[] = $formBody;
            return array_shift($this->answers) ?? new MoodleRawResponse(200, '[]', true);
        }
    }

    $n = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok) use (&$n, &$fails): void {
        $n++;
        $fails += $ok ? 0 : 1;
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . "\n";
    };
    $TOKEN = 'l2UnitToken0123456789abcdefABCDEF';
    $client = static fn (array $answers, ?FakeTransport &$t = null, array $allowed = MoodleClient::READ_FUNCTIONS): MoodleClient
        => new MoodleClient('https://lms.example.test', $TOKEN, 5, $t = new FakeTransport($answers), $allowed);
    $fail = static function (callable $fn): ?MoodleException {
        try { $fn(); } catch (MoodleException $e) { return $e; }
        return null;
    };
    $SITE = static fn (array $over = []): array => array_merge([
        'sitename' => 'Fake TST LMS', 'siteurl' => 'https://lms.example.test', 'siteid' => 1,
        'username' => 'ws_lookup', 'userid' => 77, 'userissiteadmin' => false,
        'firstname' => 'Service', 'lastname' => 'Account', 'fullname' => 'Service Account',
        'release' => '4.5.3 (Build: 20250303)', 'version' => '2024100703',
        'functions' => [['name' => 'core_webservice_get_site_info', 'version' => '1'], ['name' => 'core_user_get_users_by_field', 'version' => '1']],
    ], $over);
    $details = static function (array $site) use ($client): array {
        return $client([new MoodleRawResponse(200, json_encode($site), true)])->siteDetails();
    };
    $TODAY = '2026-12-23';

    // ---- version policy
    $check('version: "5.0.2+ (Build: …)" is branch 5.0', P::branch('5.0.2+ (Build: 20250811)') === '5.0' && P::branch('') === null);
    $check('version: 5.0 is out of security support on 23 Dec 2026 (warning status)', P::assess('5.0.2', $TODAY)['status'] === 'security_ended');
    $check('version: 5.0 was supported before 5 Oct 2026', P::assess('5.0.2', '2026-06-01')['status'] === 'supported');
    $check('version: 4.5 LTS is supported (until 2027-10-04)', P::assess('4.5.3', $TODAY)['status'] === 'supported' && P::assess('4.5.3', $TODAY)['securityEnds'] === '2027-10-04');
    $check('version: 4.4, 4.1 and 3.11 are unsupported (too old)', P::assess('4.4.1', $TODAY)['status'] === 'too_old' && P::assess('4.1.9', $TODAY)['status'] === 'too_old' && P::assess('3.11.18', $TODAY)['status'] === 'too_old');
    $check('version: no release reported = unknown; a newer branch = newer', P::assess('', $TODAY)['status'] === 'unknown' && P::assess('5.4', $TODAY)['status'] === 'newer');

    // ---- error classification (fake transport)
    $e = $fail(fn () => $client([new MoodleRawResponse(403, '', true)])->siteDetails());
    $check('HTTP 403 with no content = web services / REST disabled (config)', $e?->reason === 'webservices_disabled' && $e->kind === MoodleException::CONFIG);
    $e = $fail(fn () => $client([new MoodleRawResponse(403, '<html>Forbidden by firewall</html>', true)])->siteDetails());
    $check('HTTP 403 with content = refused by the site (auth, http_refused)', $e?->reason === 'http_refused' && $e->kind === MoodleException::AUTH);
    $e = $fail(fn () => $client([new MoodleRawResponse(302, json_encode($SITE()), true)])->siteDetails());
    $check('a redirect is a failure even with a valid-looking JSON body (never followed)', $e?->reason === 'redirect' && $e->httpStatus === 302);
    $e = $fail(fn () => $client([new MoodleRawResponse(0, null, false, 'SSL certificate problem: self-signed certificate', 3, 60)])->siteDetails());
    $check('TLS failure (cURL 60) = reason tls, definite, nothing sent', $e?->reason === 'tls' && $e->kind === MoodleException::TRANSPORT && !$e->ambiguous && str_contains($e->getMessage(), 'never skipped'));
    $e = $fail(fn () => $client([new MoodleRawResponse(0, null, true, 'Operation timed out after 5001 milliseconds', 5001, 28)])->siteDetails());
    $check('timeout (cURL 28) = reason timeout, read is retryable', $e?->reason === 'timeout' && $e->retryable());
    $dns = $fail(fn () => $client([new MoodleRawResponse(0, null, false, 'Could not resolve host', 1, 6)])->siteDetails());
    $conn = $fail(fn () => $client([new MoodleRawResponse(0, null, false, 'Connection refused', 1, 7)])->siteDetails());
    $check('DNS (cURL 6) and connection refused (cURL 7) are told apart', $dns?->reason === 'dns' && $conn?->reason === 'connect');
    $t = null;
    $e = $fail(function () use ($client, &$t) { $client([], $t)->call('core_user_get_users_by_field', ['field' => 'email', 'values' => [str_repeat('a', 70000)]]); });
    $check('a request over 64 KB is refused before sending', $e?->reason === 'request_too_large' && $e->kind === MoodleException::REFUSED && $t->calls === 0);
    $e = $fail(fn () => $client([new MoodleRawResponse(200, json_encode(['exception' => 'moodle_exception', 'errorcode' => 'invalidtoken', 'message' => "Invalid token {$TOKEN}"]), true)])->siteDetails());
    $check('Moodle error in an HTTP 200 answer: invalidtoken, token redacted from the message', $e?->errorcode === 'invalidtoken' && $e->httpStatus === 200 && !str_contains($e->getMessage(), $TOKEN));
    $e = $fail(fn () => $client([new MoodleRawResponse(200, json_encode(['exception' => 'moodle_exception', 'errorcode' => 'wsaccessuserunconfirmed', 'message' => 'x']), true)])->siteDetails());
    $check('wsaccessuserunconfirmed is an auth failure', $e?->kind === MoodleException::AUTH);

    // ---- site details
    $d = $details($SITE(['userissiteadmin' => true]));
    $check('site details: service account user name, id, admin flag and Moodle\'s own address', $d['username'] === 'ws_lookup' && $d['userId'] === 77 && $d['isSiteAdmin'] === true && $d['siteUrl'] === 'https://lms.example.test' && $d['siteId'] === 1);
    $check('site details: name parts and email are not kept', !isset($d['fullname']) && !isset($d['firstname']) && !isset($d['email']));
    $info = $client([new MoodleRawResponse(200, json_encode($SITE()), true)])->siteInfo();
    $check('siteInfo() keeps the Stage L1 shape (release, version, site name, functions)', array_keys($info) === ['release', 'version', 'siteName', 'functions']);
    $e = $fail(fn () => $client([new MoodleRawResponse(200, '[1,2,3]', true)])->siteDetails());
    $check('a list instead of site info is rejected (bad_shape)', $e?->reason === 'bad_shape');

    // ---- connection checks
    $status = static fn (array $r, string $id): ?string => array_column($r['checks'], 'status', 'id')[$id] ?? null;
    $msg = static fn (array $r, string $id): string => (string) (array_column($r['checks'], 'message', 'id')[$id] ?? '');
    $ok = V::connection($details($SITE()), null, 'https://lms.example.test', null, $TODAY);
    $check('valid token, dedicated account: connected, token valid, identity named, 2 functions', $ok['ok'] && $ok['tokenState'] === 'valid' && $status($ok, 'identity') === 'pass' && str_contains($msg($ok, 'identity'), 'ws_lookup') && str_contains($msg($ok, 'functions'), '2 functions'));
    $check('eight connection checks in Moodle\'s own order', array_column($ok['checks'], 'id') === ['reachable', 'webservices', 'token', 'account', 'identity', 'version', 'site_url', 'functions']);
    $adm = V::connection($details($SITE(['userissiteadmin' => true])), null, 'https://lms.example.test', null, $TODAY);
    $check('site administrator account: connection passes with an identity warning', $adm['ok'] && $status($adm, 'identity') === 'warn');
    $err = static fn (string $code): MoodleException => new MoodleException("Moodle refused the request ({$code}): text", MoodleException::AUTH, false, $code, 200);
    $inv = V::connection(null, $err('invalidtoken'), 'https://lms.example.test', null, $TODAY);
    $check('invalid / revoked token: token check fails, earlier pass, later skipped, state invalid',
        !$inv['ok'] && $inv['tokenState'] === 'invalid' && $status($inv, 'reachable') === 'pass' && $status($inv, 'token') === 'fail' && $status($inv, 'version') === 'skip' && str_contains($msg($inv, 'token'), 'revoked'));
    $exp = V::connection(null, $err('accessexception'), 'https://lms.example.test', null, $TODAY);
    $check('expired / restricted token (accessexception): state refused, message names expiry and IP limits', $exp['tokenState'] === 'refused' && str_contains($msg($exp, 'token'), 'expired') && str_contains($msg($exp, 'token'), 'IP'));
    $sus = V::connection(null, $err('wsaccessusersuspended'), 'https://lms.example.test', null, $TODAY);
    $check('suspended service account: account check fails, state account_blocked', $status($sus, 'account') === 'fail' && $sus['tokenState'] === 'account_blocked' && $status($sus, 'token') === 'pass');
    $mnt = V::connection(null, new MoodleException('m', MoodleException::REMOTE, false, 'sitemaintenance', 200), 'https://lms.example.test', null, $TODAY);
    $check('maintenance mode: account check fails with a maintenance message', $status($mnt, 'account') === 'fail' && str_contains($msg($mnt, 'account'), 'maintenance'));
    $off = V::connection(null, new MoodleException('Web services or the REST protocol are disabled on the Moodle site (HTTP 403 with no content).', MoodleException::CONFIG, false, null, 403, 'webservices_disabled'), 'https://lms.example.test', null, $TODAY);
    $check('web services disabled: webservices check fails, token unverified', $status($off, 'webservices') === 'fail' && $status($off, 'reachable') === 'pass' && $off['tokenState'] === 'unverified' && str_contains($msg($off, 'webservices'), 'enable'));
    $tls = V::connection(null, new MoodleException("The Moodle site's TLS certificate could not be verified: x. Certificate checks are never skipped.", MoodleException::TRANSPORT, false, null, null, 'tls'), 'https://lms.example.test', null, $TODAY);
    $check('TLS failure: reachable check fails, everything after skipped', $status($tls, 'reachable') === 'fail' && $status($tls, 'webservices') === 'skip' && str_contains($msg($tls, 'reachable'), 'certificate'));
    $old = V::connection($details($SITE(['release' => '4.3.2 (Build: 20231222)'])), null, 'https://lms.example.test', null, $TODAY);
    $check('unsupported version (4.3): version check fails, connection fails', !$old['ok'] && $status($old, 'version') === 'fail' && $old['failedCheck'] === 'version');
    $eol = V::connection($details($SITE(['release' => '5.0.2 (Build: 20250811)'])), null, 'https://lms.example.test', null, $TODAY);
    $check('Moodle 5.0 (security support ended): warning, connection still passes', $eol['ok'] && $status($eol, 'version') === 'warn' && $eol['versionStatus'] === 'security_ended');
    $mis = V::connection($details($SITE()), null, 'https://lms.example.test', '5.0', $TODAY);
    $check('expected version 5.0 but site reports 4.5: version check fails', !$mis['ok'] && $status($mis, 'version') === 'fail' && str_contains($msg($mis, 'version'), 'expected version 5.0'));
    $match = V::connection($details($SITE()), null, 'https://lms.example.test', '4.5', $TODAY);
    $check('expected version matches', $match['ok'] && str_contains($msg($match, 'version'), 'Matches the expected version 4.5'));
    $url = V::connection($details($SITE(['siteurl' => 'https://other.example.test'])), null, 'https://lms.example.test', null, $TODAY);
    $check("Moodle's own address differs: warning only", $url['ok'] && $status($url, 'site_url') === 'warn');
    $none = V::connection($details($SITE(['functions' => []])), null, 'https://lms.example.test', null, $TODAY);
    $check('no functions in the token\'s service: functions check fails', !$none['ok'] && $status($none, 'functions') === 'fail');

    // ---- capability permission checks
    $calls = [];
    $probe = static function ($answer) use (&$calls): callable {
        return static function (string $fn, array $params) use ($answer, &$calls) {
            $calls[] = [$fn, $params];
            if ($answer instanceof MoodleException) throw $answer;
            return $answer;
        };
    };
    $fns = static fn (array $names): array => array_map(static fn ($n) => ['name' => $n, 'version' => '1'], $names);
    $lookup = V::capability('learner_lookup', $details($SITE()), $probe([]));
    $check('learner lookup: functions, least privilege and probe pass; probe asks for user id 0 (no learner data)',
        $lookup['ok'] && $calls[0][0] === 'core_user_get_users_by_field' && $calls[0][1] === ['field' => 'id', 'values' => ['0']]);
    $check('a "not provable" note is shown and does not fail the test', $status($lookup, 'limits') === 'info' && $lookup['ok']);
    $calls = [];
    $kpiSite = $details($SITE(['functions' => $fns(['core_webservice_get_site_info', 'core_reportbuilder_list_reports', 'core_reportbuilder_retrieve_report'])]));
    $noperm = V::capability('kpi_reporting', $kpiSite, $probe(new MoodleException('Moodle refused the request (nopermissions): Sorry, but you do not currently have permissions to do that (View custom reports).', MoodleException::CONFIG, false, 'nopermissions', 200)));
    $check('missing permission (nopermissions on the report probe): fails as missing_permission and names the permission',
        !$noperm['ok'] && $noperm['problem'] === 'missing_permission' && str_contains($msg($noperm, 'permission'), 'View custom reports'));
    $kpiOk = V::capability('kpi_reporting', $kpiSite, $probe(['reports' => [], 'warnings' => []]));
    $check('report probe passes with {reports: [], warnings: []}', $kpiOk['ok'] && $calls[1][1] === ['page' => 0, 'perpage' => 1]);
    $calls = [];
    $miss = V::capability('kpi_reporting', $details($SITE()), $probe([]));
    $check('missing API functions: functions check fails, probe not run (skip), nothing called',
        !$miss['ok'] && $miss['problem'] === 'missing_functions' && $status($miss, 'permission') === 'skip' && $calls === [] && in_array('core_reportbuilder_retrieve_report', $miss['missing'], true));
    $admin = V::capability('learner_lookup', $details($SITE(['userissiteadmin' => true])), $probe([]));
    $check('site administrator token: least privilege fails (too_privileged)', !$admin['ok'] && $admin['problem'] === 'too_privileged');
    $excess = V::capability('learner_lookup', $details($SITE(['functions' => $fns(['core_webservice_get_site_info', 'core_user_get_users_by_field', 'core_user_create_users'])])), $probe([]));
    $check('token that can create accounts: least privilege fails', !$excess['ok'] && $excess['excess'] === ['core_user_create_users']);
    $shape = V::capability('learner_lookup', $details($SITE()), $probe(['unexpected' => true]));
    $check('probe answer with the wrong shape fails (probe_failed)', !$shape['ok'] && $shape['problem'] === 'probe_failed');
    $calls = [];
    $enrolSite = $details($SITE(['functions' => $fns(['core_webservice_get_site_info', 'core_enrol_get_course_enrolment_methods', 'core_enrol_get_users_courses', 'core_enrol_get_enrolled_users', 'enrol_manual_enrol_users'])]));
    $enrol = V::capability('course_enrolment', $enrolSite, $probe([]));
    $check("course enrolment: probe reads the service account's own courses (user id 77), never enrols",
        $enrol['ok'] && $calls[0] === ['core_enrol_get_users_courses', ['userid' => 77]] && str_contains($msg($enrol, 'limits'), 'never called'));
    $sub = V::capability('contact_subscription', $details($SITE()), $probe([]));
    $check('contact subscription stays blocked', !$sub['ok'] && $sub['problem'] === 'blocked');
    $readOnly = true;
    foreach (Caps::keys() as $k) {
        $p = Caps::probe($k);
        if ($p && (!in_array($p['function'], MoodleClient::READ_FUNCTIONS, true) || in_array($p['function'], MoodleClient::FORBIDDEN, true))) $readOnly = false;
    }
    $check('every probe is a read-only function and none is forbidden', $readOnly);
    $all = json_encode([$ok, $inv, $exp, $sus, $off, $tls, $old, $lookup, $noperm, $miss]);
    $check('no check message contains the token', !str_contains((string) $all, $TOKEN));

    echo $fails === 0 ? "{$n} Moodle connection checks passed.\n" : "{$fails} of {$n} Moodle connection checks FAILED.\n";
    exit($fails === 0 ? 0 : 1);
}
