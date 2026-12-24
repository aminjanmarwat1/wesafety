<?php
declare(strict_types=1);

// Stage L4 — pure checks of the Moodle course catalogue validation and the read-only enrolment inspection: course
// fields kept, inactive/unavailable courses refused, participant lists read page by page with gaps and changes
// detected, and the EXISTING / NOT_FOUND / UNKNOWN decision. No bootstrap, no .env, no database, no network.
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\Services\\Lms\\')) {
            $path = dirname(__DIR__) . '/api/app/Services/Lms/' . str_replace('\\', '/', substr($class, 17)) . '.php';
            if (is_file($path)) require $path;
        }
    });

    use App\Services\Lms\Moodle\MoodleClient;
    use App\Services\Lms\Moodle\MoodleCourseCatalogue as Cat;
    use App\Services\Lms\Moodle\MoodleEnrolmentInspection as I;
    use App\Services\Lms\Moodle\MoodleException as E;
    use App\Services\Lms\Moodle\MoodleRawResponse;
    use App\Services\Lms\Moodle\MoodleTransport;

    final class NoTransport implements MoodleTransport
    {
        public int $sent = 0;
        public function post(string $url, string $formBody, int $timeoutSeconds): MoodleRawResponse
        {
            $this->sent++;
            return new MoodleRawResponse(200, '[]', true);
        }
    }

    $n = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok) use (&$n, &$fails): void {
        $n++;
        $fails += $ok ? 0 : 1;
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . "\n";
    };
    $now = 1_800_000_000;

    // ------------------------------------------------------------------ catalogue
    // Shape of core_course_get_courses_by_field in Moodle 5.0 (full information + public information).
    $full = static fn (int $id, array $o = []): array => $o + [
        'id' => $id, 'fullname' => "Course {$id}", 'displayname' => "Course {$id}", 'shortname' => "C{$id}", 'categoryid' => 3, 'categoryname' => 'Safety',
        'summary' => '<p>Long description</p>', 'summaryformat' => 1, 'summaryfiles' => [], 'overviewfiles' => [],
        'contacts' => [['id' => 77, 'fullname' => 'Teacher Person', 'roles' => []]], 'enrollmentmethods' => ['manual'],
        'format' => 'topics', 'startdate' => 1_700_000_000, 'enddate' => 0, 'visible' => 1, 'groupmode' => 0, 'groupmodeforce' => 0,
    ];
    $check('catalogue: no field = every course; one course by id', Cat::params() === [] && Cat::params(42) === ['field' => 'id', 'value' => '42']);
    $p = Cat::parse(['courses' => [$full(1, ['format' => 'site', 'fullname' => 'TST LMS']), $full(10), $full(11, ['visible' => 0])], 'warnings' => []]);
    $check('catalogue: a valid answer is accepted; the site front page is dropped', $p['ok'] && count($p['courses']) === 2 && $p['siteCourses'] === 1);
    $keys = array_keys($p['courses'][0] ?? []);
    sort($keys);
    $check('catalogue: only the mapping fields are kept (no summary, files or teachers\' names)', $keys === ['categoryId', 'categoryName', 'detailsVerified', 'endDate', 'fullname', 'groupMode', 'id', 'shortname', 'site', 'startDate', 'visible']
        && !str_contains(json_encode($p), 'Teacher Person') && !str_contains(json_encode($p), 'Long description'));
    $c = Cat::course($full(12, ['fullname' => '<span lang="en" class="multilang">NEBOSH &amp; IOSH</span>', 'shortname' => "A\x01B"]));
    $check('catalogue: names are plain text (tags, entities and control characters removed)', $c !== null && $c['fullname'] === 'NEBOSH & IOSH' && $c['shortname'] === 'A B');
    $pub = $full(13);
    unset($pub['visible'], $pub['startdate'], $pub['enddate'], $pub['format'], $pub['groupmode']);
    $c13 = Cat::course($pub);
    $check('catalogue: public information only (no visibility or dates) is "unverified" and cannot be mapped', $c13 !== null && $c13['detailsVerified'] === false && Cat::assess($c13, $now)['state'] === 'unverified' && !Cat::assess($c13, $now)['mappable']);
    $check('catalogue: a hidden course cannot be mapped', Cat::assess(Cat::course($full(14, ['visible' => 0])), $now)['state'] === 'hidden' && !Cat::assess(Cat::course($full(14, ['visible' => 0])), $now)['mappable']);
    $check('catalogue: an ended course cannot be mapped', Cat::assess(Cat::course($full(15, ['enddate' => $now - 86400])), $now)['state'] === 'ended');
    $check('catalogue: visible, no end date or a future end date = available', Cat::assess(Cat::course($full(16)), $now)['mappable'] && Cat::assess(Cat::course($full(17, ['enddate' => $now + 86400])), $now)['mappable']);
    $check('catalogue: a course missing from the latest catalogue cannot be mapped', Cat::assess(['visible' => true, 'endDate' => null, 'detailsVerified' => true, 'present' => false], $now)['state'] === 'missing');
    $check('catalogue: the site front page cannot be mapped', Cat::assess(Cat::course($full(1)), $now)['state'] === 'site');
    $check('catalogue: not a course list = malformed', Cat::parse([['id' => 1]])['problem'] === 'malformed' && Cat::parse(['courses' => 'x'])['problem'] === 'malformed' && Cat::parse(null)['problem'] === 'malformed');
    $bad = $full(20);
    unset($bad['id']);
    $check('catalogue: one entry without an id rejects the whole answer (all or nothing)', Cat::parse(['courses' => [$full(19), $bad]])['ok'] === false && Cat::parse(['courses' => [$full(19), $bad]])['courses'] === []);
    $check('catalogue: a wrongly typed kept field rejects the answer', Cat::parse(['courses' => [$full(21, ['visible' => 'yes'])]])['problem'] === 'malformed' && Cat::parse(['courses' => [$full(22, ['startdate' => -5])]])['problem'] === 'malformed');
    $check('catalogue: the same course twice rejects the answer', Cat::parse(['courses' => [$full(23), $full(23)]])['problem'] === 'duplicate');
    $check('catalogue: an empty catalogue is a valid answer (zero, not "unavailable")', Cat::parse(['courses' => [], 'warnings' => []])['ok'] === true && Cat::parse(['courses' => []])['courses'] === []);
    $check('one course: not returned = not_found (never assumed to exist)', Cat::one(['courses' => [], 'warnings' => []], 30)['problem'] === 'not_found');
    $check('one course: a different course in the answer is rejected', Cat::one(['courses' => [$full(31)]], 30)['problem'] === 'wrong_course');
    $check('one course: exactly the course asked for', Cat::one(['courses' => [$full(30)]], 30)['ok'] && Cat::one(['courses' => [$full(30)]], 30)['course']['id'] === 30);
    $check('one course: id 1 is the site front page', Cat::one(['courses' => [$full(1)]], 1)['problem'] === 'site');
    $check('catalogue: group mode is read (separate groups = 2)', Cat::course($full(32, ['groupmode' => 2]))['groupMode'] === Cat::SEPARATE_GROUPS);

    // ------------------------------------------------------------------ inspection: requests and pages
    $form = [];
    parse_str(MoodleClient::encode(I::params(40, true, 6, 3)), $form);
    $opts = array_column($form['options'] ?? [], 'value', 'name');
    $check('inspection request: ids only, sorted by id ascending, paged, onlyactive only when asked', ($form['courseid'] ?? '') === '40' && $opts === ['userfields' => 'id', 'sortby' => 'id', 'sortdirection' => 'ASC', 'limitfrom' => '6', 'limitnumber' => '3', 'onlyactive' => '1']
        && !in_array('onlyactive', array_column(I::params(40, false, 0, 3)['options'], 'name'), true));
    $check('page: user ids read, names ignored', I::pageIds([['id' => 3, 'fullname' => 'A'], ['id' => '5', 'fullname' => 'B']]) === [3, 5]);
    $check('page: not a list / no id / falling ids / repeated id = malformed', I::pageIds(['users' => []]) === null && I::pageIds([['fullname' => 'A']]) === null && I::pageIds([['id' => 5], ['id' => 3]]) === null && I::pageIds([['id' => 5], ['id' => 5]]) === null);

    // A fake Moodle participant list with Moodle's semantics: sort by id, LIMIT applied first, then hidden users dropped.
    $roster = static function (array $ids, array $hidden = [], ?callable $mutate = null): callable {
        $calls = 0;
        return static function (int $from, int $num) use (&$ids, $hidden, $mutate, &$calls): array {
            $calls++;
            if ($mutate) { $ids = $mutate($ids, $calls); }
            sort($ids);
            $slice = array_slice($ids, $from, $num);
            return array_values(array_map(static fn ($id) => ['id' => $id, 'fullname' => "User {$id}"], array_filter($slice, static fn ($id) => !in_array($id, $hidden, true))));
        };
    };
    $R = [3, 5, 8, 13, 21, 34, 55];
    $s = I::scan($roster($R), 99, 3, false);
    $check('scan: a full list is read completely across overlapping pages', $s['complete'] && $s['ids'] === $R && !$s['found'] && $s['requests'] === 5);
    $s = I::scan($roster($R), 21, 3, true);
    $check('scan: stops once the user is found', $s['found'] && !$s['complete'] && $s['requests'] < 5);
    $s = I::scan($roster([1, 2, 3, 4, 5]), 99, 3, false);
    $check('scan: a list ending exactly on a page boundary is complete', $s['complete'] && $s['ids'] === [1, 2, 3, 4, 5]);
    $s = I::scan($roster([]), 99, 3, false);
    $check('scan: an empty course reads as complete with no participants (empty list read twice)', $s['complete'] && $s['ids'] === [] && $s['requests'] === 2);
    $s = I::scan($roster(range(1, 10), [4]), 99, 3, false);
    $check('scan: a participant hidden mid-list (short page before the end) is detected as a gap', !$s['complete'] && $s['problem'] === 'gap');
    $s = I::scan($roster(range(1, 10), array_values(array_diff(range(1, 10), [2]))), 99, 3, false);
    $check('scan: a list showing only course contacts is detected as a gap', !$s['complete'] && $s['problem'] === 'gap');
    $s = I::scan($roster(range(1, 10), range(1, 10)), 99, 3, false);
    $check('scan: a list where EVERY participant is hidden looks empty (only the visibility confirmation guards this)', $s['complete'] && $s['ids'] === []);
    $s = I::scan($roster(range(1, 9), [], static fn (array $ids, int $call) => $call === 2 ? array_values(array_diff($ids, [2])) : $ids), 99, 3, false);
    $check('scan: a participant removed while reading is detected (overlap mismatch)', !$s['complete'] && $s['problem'] === 'changed');
    $s = I::scan($roster(range(10, 19), [], static fn (array $ids, int $call) => $call === 2 ? [...$ids, 1] : $ids), 99, 3, false);
    $check('scan: a participant added while reading is detected', !$s['complete'] && $s['problem'] === 'changed');
    $s = I::scan(static fn (int $f, int $n) => $f === 0 ? [['id' => 1], ['id' => 2], ['id' => 3]] : [['id' => 3], ['id' => 2]], 99, 3, false);
    $check('scan: rows out of order across pages are rejected', !$s['complete'] && in_array($s['problem'], ['malformed', 'order'], true));
    $s = I::scan(static fn (int $f, int $n) => ['users' => []], 99, 3, false);
    $check('scan: a malformed answer stops the scan', !$s['complete'] && $s['problem'] === 'malformed');
    $s = I::scan(static function (int $f, int $n) { throw new E('No answer from Moodle: timed out.', E::TRANSPORT, false, null, null, 'timeout'); }, 99, 3, false);
    $check('scan: a timeout stops the scan and keeps the error', !$s['complete'] && $s['problem'] === 'request_failed' && $s['error'] instanceof E && I::explain($s['error'])['problem'] === 'timeout');
    $s = I::scan($roster(range(1, 40)), 99, 3, false, 5);
    $check('scan: a list longer than the page limit is not complete', !$s['complete'] && $s['problem'] === 'too_many');
    $check('explain: nopermissions / accessexception = missing permission', I::explain(new E('x', E::CONFIG, false, 'nopermissions'))['problem'] === 'missing_permission' && I::explain(new E('x', E::AUTH, false, 'accessexception'))['problem'] === 'missing_permission');

    // ------------------------------------------------------------------ inspection: decision
    $ok = ['ok' => true, 'message' => 'Found.', 'groupMode' => 0];
    $full3 = static fn (array $ids, bool $found = false) => ['found' => $found, 'complete' => true, 'ids' => $ids, 'requests' => 2, 'problem' => null, 'message' => 'read', 'error' => null];
    $stopped = static fn () => ['found' => true, 'complete' => false, 'ids' => [7], 'requests' => 1, 'problem' => null, 'message' => 'listed', 'error' => null];
    $failed = static fn (string $p = 'gap') => ['found' => false, 'complete' => false, 'ids' => [], 'requests' => 1, 'problem' => $p, 'message' => 'Moodle returned fewer participants than requested.', 'error' => null];
    $d = I::decide($ok, $stopped(), $stopped(), false);
    $check('decide: listed + active = EXISTING (active), enrolment blocked', $d['status'] === I::EXISTING && $d['state'] === 'active' && !I::mayEnrol($d));
    $d = I::decide($ok, $stopped(), $full3([3, 9]), false);
    $check('decide: listed but not in the full active list = EXISTING (not active: suspended / expired)', $d['status'] === I::EXISTING && $d['state'] === 'not_active' && !I::mayEnrol($d) && str_contains($d['message'], 'suspended, expired'));
    $d = I::decide($ok, $stopped(), ['found' => false, 'complete' => false, 'ids' => [], 'requests' => 1, 'problem' => 'request_failed', 'message' => 'x', 'error' => new E('Moodle refused the request (nopermissions).', E::CONFIG, false, 'nopermissions')], false);
    $check('decide: listed, active list unreadable = EXISTING (unclear), still blocked', $d['status'] === I::EXISTING && $d['state'] === 'unclear' && !I::mayEnrol($d));
    $d = I::decide($ok, $full3([1, 2]), ['found' => true, 'complete' => false, 'ids' => [7], 'requests' => 1, 'problem' => null, 'message' => 'x', 'error' => null], true);
    $check('decide: only in the active list (changed while reading) = EXISTING, never NOT_FOUND', $d['status'] === I::EXISTING && !I::mayEnrol($d));
    $d = I::decide($ok, $full3([1, 2, 3]), $full3([1, 3]), true);
    $check('decide: both lists complete and consistent, confirmed, not listed = NOT_FOUND (the only enrollable status)', $d['status'] === I::NOT_FOUND && I::mayEnrol($d));
    $d = I::decide($ok, $full3([1, 2, 3]), $full3([1, 3]), false);
    $check('decide: same, but participant visibility not confirmed = UNKNOWN', $d['status'] === I::UNKNOWN && !I::mayEnrol($d) && $d['warning'] !== null);
    $d = I::decide($ok, $failed(), null, true);
    $check('decide: incomplete participant list = UNKNOWN with a warning (a missing result never means "not enrolled")', $d['status'] === I::UNKNOWN && !I::mayEnrol($d) && str_contains((string) $d['warning'], 'could not be fully verified'));
    $d = I::decide($ok, $full3([1, 2]), $full3([1, 5]), true);
    $check('decide: an active participant missing from the full list = UNKNOWN', $d['status'] === I::UNKNOWN);
    $d = I::decide(['ok' => false, 'message' => 'Moodle did not return course 30.'], null, null, true);
    $check('decide: course not verified = UNKNOWN', $d['status'] === I::UNKNOWN && !I::mayEnrol($d));
    $d = I::decide(['ok' => true, 'message' => 'Found.', 'groupMode' => 2], $full3([]), $full3([]), true);
    $check('decide: separate groups and an empty list = UNKNOWN even when confirmed', $d['status'] === I::UNKNOWN);
    $d = I::decide(['ok' => true, 'message' => 'Found.', 'groupMode' => 2], $full3([4]), $full3([4]), true);
    $check('decide: separate groups with participants listed and confirmed = NOT_FOUND', $d['status'] === I::NOT_FOUND);
    $d = I::decide($ok, $full3([]), $full3([]), true);
    $check('decide: an empty course, confirmed = NOT_FOUND', $d['status'] === I::NOT_FOUND);
    $check('mayEnrol: false for EXISTING, UNKNOWN and a forged NOT_FOUND without verification', !I::mayEnrol(['status' => I::EXISTING, 'verified' => true, 'mayEnrol' => true]) && !I::mayEnrol(['status' => I::UNKNOWN]) && !I::mayEnrol(['status' => I::NOT_FOUND, 'verified' => false, 'mayEnrol' => true]) && !I::mayEnrol([]));
    $ids = json_encode(I::decide($ok, $full3([101, 202, 303]), $full3([101]), true));
    $check('decide: the answer never carries the participant ids it read', !str_contains($ids, '202') && !str_contains($ids, '303'));

    // ------------------------------------------------------------------ the client still never enrols
    $t = new NoTransport();
    $refused = [];
    foreach (['enrol_manual_enrol_users', 'enrol_manual_unenrol_users', 'core_user_create_users', 'core_user_update_users'] as $fn) {
        try { (new MoodleClient('https://lms.example.test', 'abcdefghijklmnop1234', 5, $t, [Cat::FUNCTION, I::FUNCTION, $fn]))->call($fn, []); } catch (E $e) { $refused[] = $e->kind; }
    }
    $check('client: enrol, unenrol and account functions are refused even on an allow-list (nothing sent)', $refused === [E::REFUSED, E::REFUSED, E::REFUSED, E::REFUSED] && $t->sent === 0);

    echo $fails === 0 ? "{$n} Moodle course checks passed.\n" : "{$fails} of {$n} Moodle course checks FAILED.\n";
    exit($fails === 0 ? 0 : 1);
}
