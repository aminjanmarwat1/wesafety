<?php
declare(strict_types=1);

// Stage L6 — pure checks of Moodle learner progress: the state of one mapped course from a core_enrol_get_users_courses
// answer (complete / incomplete / unavailable / unknown, never a fabricated percentage), the batched identity check
// (exists, not deleted, email matches; never by name), the percentage rules, and which failures retry or stop a sync.
// No bootstrap, no .env, no database, no network.
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\Services\\Lms\\')) {
            $path = dirname(__DIR__) . '/api/app/Services/Lms/' . str_replace('\\', '/', substr($class, 17)) . '.php';
            if (is_file($path)) require $path;
        }
    });

    use App\Services\Lms\Moodle\MoodleException as E;
    use App\Services\Lms\Moodle\MoodleProgress as P;

    $n = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok) use (&$n, &$fails): void {
        $n++;
        $fails += $ok ? 0 : 1;
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . "\n";
    };

    // A course as Moodle 5.0 returns it, with fields the platform must ignore (names, last access, other data).
    $course = static fn (array $over = []): array => $over + [
        'id' => 7, 'shortname' => 'SECRET-SHORT', 'fullname' => 'SECRET-COURSE-NAME', 'enrolledusercount' => 0,
        'enablecompletion' => true, 'completed' => false, 'completionhascriteria' => true, 'completionusertracked' => true,
        'progress' => 40, 'lastaccess' => 1767225600, 'startdate' => 1, 'enddate' => 0, 'hidden' => false,
    ];
    $assess = static fn (array $courses, int $id = 7): array => P::assess($courses, $id);
    $keys = static fn (array $r): bool => array_keys($r) === ['state', 'reason', 'message', 'percentage'];

    // ---- complete / incomplete
    $r = $assess([$course(['completed' => true, 'progress' => 100])]);
    $check('complete learner: complete, Moodle percentage 100', $r['state'] === 'complete' && $r['reason'] === null && $r['percentage'] === 100.0);
    $r = $assess([$course(['progress' => 42.5])]);
    $check('incomplete learner: incomplete, Moodle percentage 42.5', $r['state'] === 'incomplete' && $r['percentage'] === 42.5);
    $r = $assess([$course(['progress' => null])]);
    $check('incomplete without a progress figure: percentage null (never invented) and explained', $r['state'] === 'incomplete' && $r['percentage'] === null && str_contains($r['message'], 'no progress figure'));
    $r = $assess([$course(['completed' => true, 'progress' => null])]);
    $check('complete without a progress figure: still complete, percentage null', $r['state'] === 'complete' && $r['percentage'] === null);
    $r = $assess([$course()]);
    unset($r);
    $c = $course();
    unset($c['progress']);
    $r = $assess([$c]);
    $check('progress field missing: percentage null', $r['state'] === 'incomplete' && $r['percentage'] === null);
    $r = $assess([$course(['completed' => 1, 'completionusertracked' => '1', 'completionhascriteria' => 1, 'enablecompletion' => 1, 'progress' => '55.555'])]);
    $check('0/1 flags accepted; numeric-string progress rounded to 2 places', $r['state'] === 'complete' && $r['percentage'] === 55.56);
    $r = $assess([$course(['id' => '7', 'completed' => true])]);
    $check('course id given as a string still matches', $r['state'] === 'complete');
    $r = $assess([$course(['id' => 9, 'completed' => true]), $course(['progress' => 10])]);
    $check("other courses in the learner's answer are ignored (matched by id only)", $r['state'] === 'incomplete' && $r['percentage'] === 10.0);

    // ---- percentage out of range or malformed: not shown, state kept
    foreach ([[150, '150'], [-1, '-1'], ['abc', 'text'], [true, 'boolean'], [[50], 'array'], [INF, 'infinite'], [NAN, 'NaN']] as [$v, $label]) {
        $r = $assess([$course(['progress' => $v])]);
        $check("progress {$label}: percentage not shown, state still incomplete", $r['state'] === 'incomplete' && $r['percentage'] === null);
    }
    $check('percentage(): 0 is a real value', P::percentage(0) === 0.0 && P::percentage('0') === 0.0);
    $check('percentage(): null / empty string / bool are "not provided"', P::percentage(null) === null && P::percentage('') === null && P::percentage(false) === null);

    // ---- unavailable: Moodle answered, but there is no completion data
    $r = $assess([$course(['enablecompletion' => false, 'completed' => null, 'progress' => 50])]);
    $check('completion tracking off for the course: unavailable completion_disabled, no percentage even if one is sent', $r['state'] === 'unavailable' && $r['reason'] === 'completion_disabled' && $r['percentage'] === null);
    $r = $assess([$course(['enablecompletion' => 0])]);
    $check('enablecompletion 0: unavailable', $r['state'] === 'unavailable' && $r['reason'] === 'completion_disabled');
    $r = $assess([$course(['completionusertracked' => false, 'progress' => 30])]);
    $check('learner not tracked: unavailable not_tracked, no percentage', $r['state'] === 'unavailable' && $r['reason'] === 'not_tracked' && $r['percentage'] === null);
    $r = $assess([$course(['completionhascriteria' => false, 'progress' => 30])]);
    $check('no completion criteria: unavailable no_criteria, no percentage', $r['state'] === 'unavailable' && $r['reason'] === 'no_criteria' && $r['percentage'] === null);

    // ---- unknown: missing completion data, not listed, malformed
    $r = $assess([$course(['completed' => null, 'completionhascriteria' => false, 'completionusertracked' => false, 'progress' => null])]);
    $check('missing completion data (Moodle withheld it: no report/completion:view): unknown withheld', $r['state'] === 'unknown' && $r['reason'] === 'withheld' && $r['percentage'] === null);
    $c = $course();
    unset($c['completed']);
    $r = $assess([$c]);
    $check('completed field missing: unknown withheld', $r['state'] === 'unknown' && $r['reason'] === 'withheld');
    $r = $assess([$course(['id' => 8])]);
    $check('course not listed for the learner: unknown not_listed (never "not enrolled")', $r['state'] === 'unknown' && $r['reason'] === 'not_listed');
    $r = $assess([]);
    $check('empty course list: unknown not_listed', $r['state'] === 'unknown' && $r['reason'] === 'not_listed');
    $r = $assess([$course(), $course(['completed' => true])]);
    $check('course listed twice: unknown invalid_answer', $r['state'] === 'unknown' && $r['reason'] === 'invalid_answer');
    $check('answer not a list (object): unknown invalid_answer', P::assess(['id' => 7, 'completed' => true], 7)['reason'] === 'invalid_answer');
    $check('answer not a list (string / null): unknown invalid_answer', P::assess('oops', 7)['reason'] === 'invalid_answer' && P::assess(null, 7)['reason'] === 'invalid_answer');
    $c = $course();
    unset($c['enablecompletion']);
    $check('enablecompletion missing: unknown incomplete_answer', $assess([$c])['reason'] === 'incomplete_answer');
    $check('completed malformed ("yes"): unknown incomplete_answer', $assess([$course(['completed' => 'yes'])])['reason'] === 'incomplete_answer');
    $c = $course();
    unset($c['completionusertracked']);
    $check('tracking flag missing: unknown incomplete_answer', $assess([$c])['reason'] === 'incomplete_answer');
    $check('enablecompletion malformed ("maybe"): unknown incomplete_answer', $assess([$course(['enablecompletion' => 'maybe'])])['reason'] === 'incomplete_answer');

    // ---- minimum data: nothing else from the answer survives
    $all = [];
    foreach ([[$course(['completed' => true])], [$course()], [$course(['enablecompletion' => false])], [$course(['completed' => null])], [$course(['id' => 8])], 'x'] as $a) {
        $all[] = P::assess($a, 7);
    }
    $check('every result holds only state, reason, message and percentage', count(array_filter($all, $keys)) === count($all));
    $text = json_encode($all);
    $check('no course name, short name or last access is carried into a result', !str_contains($text, 'SECRET') && !str_contains($text, '1767225600'));
    $check('every state is one of the four', count(array_filter($all, static fn ($r) => in_array($r['state'], P::STATES, true))) === count($all) && P::STATES === ['complete', 'incomplete', 'unavailable', 'unknown']);

    // ---- identity (batched core_user_get_users_by_field answer)
    $u = static fn (int $id, string $email, array $over = []): array => $over + ['id' => $id, 'username' => 'u' . $id, 'firstname' => 'Same', 'lastname' => 'Name', 'fullname' => 'Same Name', 'email' => $email, 'suspended' => false];
    $answer = [$u(41, 'Ana@Example.test '), $u(42, 'someone-else@example.test'), $u(44, ''), $u(45, 'del@example.test', ['deleted' => 1]), $u(46, 'sus@example.test', ['suspended' => true])];
    $res = P::identities($answer, [41 => 'ana@example.test', 42 => 'ben@example.test', 43 => 'cara@example.test', 44 => 'dan@example.test', 45 => 'del@example.test', 46 => 'sus@example.test', 47 => null]);
    $check('identity: same email (case and spaces ignored) = verified', $res[41]['ok'] === true);
    $check('identity: same name but different email = NOT verified (never matched by name)', $res[42]['ok'] === false && str_contains($res[42]['message'], 'does not match'));
    $check('identity: user missing from the answer = not verified ("never creates Moodle accounts")', $res[43]['ok'] === false && str_contains($res[43]['message'], 'Moodle has no user with ID 43'));
    $check('identity: email hidden from the service account = not verified', $res[44]['ok'] === false && str_contains($res[44]['message'], 'did not show'));
    $check('identity: deleted account = not verified', $res[45]['ok'] === false && str_contains($res[45]['message'], 'deleted'));
    $check('identity: suspended account is still identified (progress only; nothing is changed in Moodle)', $res[46]['ok'] === true);
    $check('identity: platform learner without email = not verified', $res[47]['ok'] === false);
    $check('identity: the Moodle email address never appears in a message', !str_contains(json_encode($res), 'someone-else') && !str_contains(strtolower(json_encode($res)), 'ana@'));
    $res = P::identities([$u(41, 'ana@example.test'), $u(41, 'ana@example.test')], [41 => 'ana@example.test']);
    $check('identity: the same user listed twice = not verified', $res[41]['ok'] === false);
    $res = P::identities(['id' => 41, 'email' => 'ana@example.test'], [41 => 'ana@example.test', 42 => 'b@example.test']);
    $check('identity: answer not a list = nobody verified', $res[41]['ok'] === false && $res[42]['ok'] === false);
    $check('identity request: field=id, values as strings', P::identityParams([41, 42]) === ['field' => 'id', 'values' => ['41', '42']]);
    $check('progress request: userid and returnusercount=0 only', P::params(41) === ['userid' => 41, 'returnusercount' => 0]);
    $check('functions used: core_user_get_users_by_field and core_enrol_get_users_courses only', P::REQUIRED_FUNCTIONS === ['core_user_get_users_by_field', 'core_enrol_get_users_courses']);

    // ---- failures: retry, stop, explain
    $timeout = new E('t', E::TRANSPORT, false, null, null, 'timeout');
    $http500 = new E('h', E::RESPONSE, false, null, 503, 'http_error');
    $access = new E('a', E::REMOTE, false, 'accessexception');
    $perm = new E('p', E::REMOTE, false, 'nopermissions');
    $token = new E('k', E::AUTH, false, 'invalidtoken');
    $bad = new E('b', E::RESPONSE, false, null, 200, 'not_json');
    $raw = new E('Invalid parameter value detected (userid 41 SECRET-RAW)', E::REMOTE, false, 'invalidparameter');
    $check('timeout and HTTP 5xx are retried; refusals are not', P::retryable($timeout) && P::retryable($http500) && !P::retryable($access) && !P::retryable($perm) && !P::retryable($token));
    $check('timeout, invalid token, accessexception and unreadable answers stop the sync', P::stopsSync($timeout) && P::stopsSync($token) && P::stopsSync($access) && P::stopsSync($bad));
    $check('a per-learner permission refusal does not stop the sync', !P::stopsSync($perm) && !P::stopsSync($raw));
    $check('explain: timeout / permission / token', str_contains(P::explain($timeout), 'did not answer in time') && str_contains(P::explain($perm), 'lack of permission') && str_contains(P::explain($token), 'refused the token'));
    $check("explain: Moodle's own error text is never repeated (it can echo request values)", !str_contains(P::explain($raw), 'SECRET-RAW') && !str_contains(P::explain($raw), '41') && str_contains(P::explain($raw), 'invalidparameter'));

    echo "\n" . ($fails === 0 ? "{$n} Moodle progress checks passed." : "{$fails} of {$n} Moodle progress checks FAILED.") . "\n";
    exit($fails === 0 ? 0 : 1);
}
