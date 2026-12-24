<?php
declare(strict_types=1);

// Stage L3 — pure checks of Moodle read-only reporting: the report-answer validation (aggregate counts only), zero
// versus unavailable, the consistency checks that catch double counting, retry and stop rules, and the error
// explanations. No bootstrap, no .env, no database, no network, no real Moodle.
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\Services\\Lms\\')) {
            $path = dirname(__DIR__) . '/api/app/Services/Lms/' . str_replace('\\', '/', substr($class, 17)) . '.php';
            if (is_file($path)) require $path;
        }
    });

    use App\Services\Lms\Moodle\MoodleClient;
    use App\Services\Lms\Moodle\MoodleException as E;
    use App\Services\Lms\Moodle\MoodleRawResponse;
    use App\Services\Lms\Moodle\MoodleReportMetrics as M;
    use App\Services\Lms\Moodle\MoodleTransport;

    final class FakeTransport implements MoodleTransport
    {
        public array $bodies = [];
        /** @param list<MoodleRawResponse> $answers */
        public function __construct(private array $answers) {}
        public function post(string $url, string $formBody, int $timeoutSeconds): MoodleRawResponse
        {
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
    // A Moodle 5.0 core_reportbuilder_retrieve_report answer (structure from the MOODLE_500_STABLE source).
    $answer = static fn (int $id, string $source, array $headers, array $rows, ?int $total = null): array => [
        'details' => ['id' => $id, 'name' => 'TST KPI', 'source' => $source, 'type' => 0, 'sourcename' => 'x',
            'modifiedby' => ['id' => 2, 'fullname' => 'LMS Administrator', 'email' => 'lms.admin@lms.invalid']],
        'data' => ['headers' => $headers, 'rows' => array_map(static fn ($r) => ['columns' => $r], $rows), 'totalrowcount' => $total ?? count($rows)],
        'warnings' => [],
    ];
    $U = M::SOURCE_USERS;
    $C = M::SOURCE_COURSES;
    $P = M::SOURCE_PARTICIPANTS;

    // ------------------------------------------------------------ definitions
    $check('eight metrics: learners (3), courses (3), enrolments, completions', M::keys() === ['learners_total', 'learners_active', 'learners_suspended', 'courses_total', 'courses_active', 'courses_inactive', 'enrolments_total', 'completions_total']);
    $check('only course completions need a confirmation', array_keys(array_filter(array_combine(M::keys(), array_map(static fn ($k) => M::get($k)['confirm'], M::keys())))) === ['completions_total']);
    $check('the request asks for one row of the report (page 0, perpage 1), nothing else', M::params(12) === ['reportid' => 12, 'page' => 0, 'perpage' => 1]);
    $check('core_reportbuilder_retrieve_report is a read-only function, not a forbidden one', in_array(M::RETRIEVE, MoodleClient::READ_FUNCTIONS, true) && !in_array(M::RETRIEVE, MoodleClient::FORBIDDEN, true));

    // ------------------------------------------------------------ valid aggregate reports
    $v = M::validate('learners_total', 101, $answer(101, $U, ['User ID (Count distinct)'], [[1250]]));
    $check('valid count report: value 1250', $v['ok'] && $v['value'] === 1250 && $v['problem'] === null);
    $v = M::validate('courses_total', 104, $answer(104, $C, ['Course ID (Count distinct)'], [['32']]));
    $check('a count sent as a digit string is accepted', $v['ok'] && $v['value'] === 32);
    $z = M::validate('completions_total', 108, $answer(108, $P, ['Count'], [[0]]));
    $check('zero is a real value: ok with value 0 (not unavailable)', $z['ok'] === true && $z['value'] === 0);

    // ------------------------------------------------------------ invalid formats
    $bad = static fn (array $r, string $problem): bool => $r['ok'] === false && $r['value'] === null && $r['problem'] === $problem;
    $check('not an object (a JSON list): malformed', $bad(M::validate('learners_total', 101, [1, 2]), 'malformed'));
    $check('missing data: malformed', $bad(M::validate('learners_total', 101, ['details' => ['id' => 101, 'source' => $U]]), 'malformed'));
    $check('null answer: malformed', $bad(M::validate('learners_total', 101, null), 'malformed'));
    $noTotal = $answer(101, $U, ['n'], [[5]]);
    unset($noTotal['data']['totalrowcount']);
    $check('missing row count: malformed (incomplete)', $bad(M::validate('learners_total', 101, $noTotal), 'malformed'));
    $check('answer for another report: wrong_report', $bad(M::validate('learners_total', 101, $answer(999, $U, ['n'], [[5]])), 'wrong_report'));
    $ws = M::validate('courses_total', 104, $answer(104, $U, ['n'], [[5]]));
    $check('report built on the Users source used for courses: wrong_source, names both sources', $bad($ws, 'wrong_source') && str_contains($ws['message'], '"Users"') && str_contains($ws['message'], '"Courses"'));
    $check('missing source: malformed', $bad(M::validate('learners_total', 101, ['details' => ['id' => 101], 'data' => ['headers' => ['n'], 'rows' => [], 'totalrowcount' => 0]]), 'malformed'));

    // A wrongly built report that lists learners: rejected, and nothing of it reaches the message.
    $list = $answer(101, $U, ['Full name', 'Email address'], [['Nguyen Van A', 'a.learner@example.invalid'], ['Tran Thi B', 'b.learner@example.invalid']], 2);
    $lv = M::validate('learners_total', 101, $list);
    $check('a report that lists learners (2 columns): not_aggregate', $bad($lv, 'not_aggregate'));
    $check('the rejection message quotes no name or email from the report', !preg_match('/Nguyen|Tran|@/', $lv['message']));
    $oneCol = $answer(101, $U, ['Full name'], [['Nguyen Van A'], ['Tran Thi B']], 2);
    $check('one column but several rows (a list, not a count): not_aggregate', $bad(M::validate('learners_total', 101, $oneCol), 'not_aggregate'));
    $paged = $answer(101, $U, ['User ID'], [[7]], 1250);
    $check('one row returned but totalrowcount 1250 (a paged list): not_aggregate', $bad(M::validate('learners_total', 101, $paged), 'not_aggregate'));
    $none = M::validate('learners_total', 101, $answer(101, $U, ['n'], [], 0));
    $check('no rows: not_aggregate (a count-only report always returns one row)', $bad($none, 'not_aggregate') && str_contains($none['message'], 'no rows'));
    $name = M::validate('learners_total', 101, $answer(101, $U, ['Full name'], [['Nguyen Van A']]));
    $check('a single learner name instead of a count: bad_value, name not quoted', $bad($name, 'bad_value') && !str_contains($name['message'], 'Nguyen'));
    foreach (['negative' => [-5], 'decimal' => [12.5], 'decimal string' => ['12.5'], 'thousands separator' => ['1,250'], 'html' => ['<b>12</b>'], 'empty' => [''], 'null' => [null], 'boolean' => [true], 'too large' => ['9999999999999']] as $label => $row) {
        $check("value {$label}: bad_value", $bad(M::validate('learners_total', 101, $answer(101, $U, ['n'], [$row])), 'bad_value'));
    }
    $check('a row without exactly one value: malformed', $bad(M::validate('learners_total', 101, ['details' => ['id' => 101, 'source' => $U], 'data' => ['headers' => ['n'], 'rows' => [['columns' => [1, 2]]], 'totalrowcount' => 1]]), 'malformed'));
    $check("the report editor's name and email (details.modifiedby) never reach a message", !preg_match('/Administrator|lms\.admin/', json_encode(M::validate('learners_total', 101, $answer(101, $U, ['n'], [[3]])))));

    // ------------------------------------------------------------ consistency (duplicate counting)
    $st = static fn (array $checks, string $id): ?string => array_values(array_filter($checks, static fn ($c) => $c['id'] === $id))[0]['status'] ?? null;
    $c = M::consistency(['learners_total' => 1250, 'learners_active' => 1200, 'learners_suspended' => 50, 'courses_total' => 32, 'courses_active' => 30, 'courses_inactive' => 2, 'enrolments_total' => 4800, 'completions_total' => 0]);
    $check('consistent totals: learners and courses add up, completions within enrolments', $st($c, 'learners_add_up') === 'pass' && $st($c, 'courses_add_up') === 'pass' && $st($c, 'completions_within_enrolments') === 'pass');
    $d = M::consistency(['learners_total' => 1250, 'learners_active' => 1200, 'learners_suspended' => 60]);
    $check('active + suspended ≠ total (double counting): fail', $st($d, 'learners_add_up') === 'fail');
    $e = M::consistency(['courses_total' => 32, 'courses_active' => 40]);
    $check('a part larger than its total: fail, even with the other part not configured', $st($e, 'courses_add_up') === 'fail');
    $f = M::consistency(['courses_total' => 32, 'courses_active' => 30]);
    $check('one part configured and within the total: pass (sum not checked)', $st($f, 'courses_add_up') === 'pass');
    $g = M::consistency(['learners_total' => null, 'learners_active' => 5]);
    $check('no total: skipped, never guessed', $st($g, 'learners_add_up') === 'skip');
    $h = M::consistency(['enrolments_total' => 10, 'completions_total' => 12]);
    $check('completions more than enrolments: warning (Moodle keeps completions after unenrolment)', $st($h, 'completions_within_enrolments') === 'warn');
    $check('zero parts add up: 0 + 0 = 0 passes', $st(M::consistency(['learners_total' => 0, 'learners_active' => 0, 'learners_suspended' => 0]), 'learners_add_up') === 'pass');

    // ------------------------------------------------------------ retry and stop rules
    $check('timeout is retried', M::retryable(new E('x', E::TRANSPORT, false, null, null, 'timeout')));
    $check('connection refused is retried', M::retryable(new E('x', E::TRANSPORT, false, null, null, 'connect')));
    $check('HTTP 502 is retried', M::retryable(new E('x', E::REMOTE, false, null, 502, 'http_error')));
    $check('a TLS failure is never retried', !M::retryable(new E('x', E::TRANSPORT, false, null, null, 'tls')));
    $check('a Moodle refusal (HTTP 200 error) is never retried', !M::retryable(new E('x', E::REMOTE, false, 'errorreportview', 200)) && !M::retryable(new E('x', E::AUTH, false, 'invalidtoken', 200)));
    $check('a malformed answer is never retried', !M::retryable(new E('x', E::RESPONSE, false, null, 200, 'not_json')));
    $check('an invalid or revoked token stops the sync (remaining reports not requested)', M::stopsSync(new E('x', E::AUTH, false, 'invalidtoken', 200)));
    $check('web services disabled stops the sync', M::stopsSync(new E('x', E::CONFIG, false, null, 403, 'webservices_disabled')));
    $check("one report's permission error does not stop the others", !M::stopsSync(new E('x', E::CONFIG, false, 'nopermissions', 200)) && !M::stopsSync(new E('x', E::REMOTE, false, 'errorreportview', 200)));
    $x = M::explain(new E('Moodle refused the request (errorreportview).', E::REMOTE, false, 'errorreportview', 200), 201);
    $check("errorreportview: missing_permission, tells the admin to add the account to the report's audience", $x['problem'] === 'missing_permission' && str_contains($x['message'], 'audience'));
    $check('invalidrecord: report_missing', M::explain(new E('x', E::REMOTE, false, 'invalidrecord', 200), 299)['problem'] === 'report_missing');

    // ------------------------------------------------------------ client: HTTP 200 errors, allow-list
    $TOKEN = 'l3UnitToken0123456789abcdefABCDEF';
    $t = new FakeTransport([new MoodleRawResponse(200, json_encode(['exception' => 'core_reportbuilder\\exception\\report_access_exception', 'errorcode' => 'errorreportview', 'message' => 'You cannot view this report', 'debuginfo' => 'token ' . $TOKEN]), true)]);
    $cl = new MoodleClient('https://lms.example.test', $TOKEN, 5, $t, [M::RETRIEVE]);
    $err = null;
    try { $cl->call(M::RETRIEVE, M::params(201)); } catch (E $e) { $err = $e; }
    $check('HTTP 200 Moodle error is a failure with its errorcode; debuginfo and token not in the message', $err !== null && $err->errorcode === 'errorreportview' && !str_contains($err->getMessage(), $TOKEN) && !str_contains($err->getMessage(), 'debug'));
    $form = [];
    parse_str($t->bodies[0] ?? '', $form);
    $check('request: form-encoded body with reportid, page 0, perpage 1', ($form['wsfunction'] ?? '') === M::RETRIEVE && ($form['reportid'] ?? '') === '201' && ($form['page'] ?? '') === '0' && ($form['perpage'] ?? '') === '1');
    $refused = null;
    try { $cl->call('core_user_get_users_by_field', ['field' => 'email', 'values' => ['x']]); } catch (E $e) { $refused = $e; }
    $check('the reporting client refuses any function but retrieve (learner lookup refused, nothing sent)', $refused !== null && $refused->kind === E::REFUSED && count($t->bodies) === 1);
    $forbidden = null;
    try { (new MoodleClient('https://lms.example.test', $TOKEN, 5, $t, [M::RETRIEVE, 'enrol_manual_enrol_users']))->call('enrol_manual_enrol_users', []); } catch (E $e) { $forbidden = $e; }
    $check('enrolment stays forbidden even if put on an allow-list', $forbidden !== null && $forbidden->kind === E::REFUSED && count($t->bodies) === 1);

    echo $fails === 0 ? "{$n} Moodle reporting checks passed.\n" : "{$fails} of {$n} Moodle reporting checks FAILED.\n";
    exit($fails === 0 ? 0 : 1);
}
