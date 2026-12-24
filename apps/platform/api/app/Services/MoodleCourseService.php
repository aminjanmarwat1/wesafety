<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Services\Lms\Moodle\MoodleCapabilities as Caps;
use App\Services\Lms\Moodle\MoodleClient;
use App\Services\Lms\Moodle\MoodleCourseCatalogue as Catalogue;
use App\Services\Lms\Moodle\MoodleEnrolmentInspection as Inspect;
use App\Services\Lms\Moodle\MoodleException;
use App\Services\Lms\Moodle\MoodleReportMetrics as Metrics;
use App\Services\Lms\MoodleEnrolmentOwnership as Ownership;
use App\Services\MoodleIntegrationService as Moodle;

/**
 * Moodle courses and enrolment safety (Stage L4, docs/architecture/PHASE_L4_IMPLEMENTATION_REPORT.md). Super Admin
 * only (routes /api/lms/moodle/courses*). Read-only towards Moodle: it never creates accounts, never enrols, unenrols,
 * reactivates or changes an enrolment, and nothing here is connected to payments or order processing.
 *
 *  - Course catalogue: a manual refresh reads every course the service account may see (core_course_get_courses_by_field)
 *    and keeps id, names, category, visibility and dates (MoodleCourseCatalogue). All or nothing: a failed or
 *    malformed refresh keeps the previous catalogue. One refresh at a time (a named database lock; 409 otherwise).
 *    A single course can also be looked up by its Moodle ID — the answer comes from Moodle, never typed in as fact.
 *  - Course mapping: TST Platform course -> Moodle course. The Moodle course must come from Moodle (catalogue or
 *    lookup) and be checked live at the moment of mapping: visible, full details seen, not ended. One mapping per
 *    platform course, one active mapping per Moodle course. Deactivation never contacts Moodle. Every change records
 *    who and when (row columns + append-only events). Platform course IDs are never changed.
 *  - Enrolment inspection: EXISTING / NOT_FOUND / UNKNOWN for one Moodle user and course (MoodleEnrolmentInspection).
 *    Nothing from Moodle's participant lists is stored, logged or returned; logs name only the Moodle course and the
 *    status. NOT_FOUND also needs the Super Admin's confirmation that the service account sees every participant,
 *    tied to the site address and token it was given for.
 *  - Ownership: counts only (lms_moodle_enrolment_ownership is written by MoodleEnrolmentOwnership after a confirmed
 *    platform enrolment — never in this stage). An existing Moodle enrolment is never treated as platform-created.
 *
 * Gate for every Moodle request: MoodleIntegrationService::canUse('course_enrolment') — LMS traffic allowed, the
 * capability switched on after its own passing test (< 24 hours), the last connection test passing — and the token's
 * tested functions must include what the request calls. Reads time out after LMS_TIMEOUT_SECONDS; a read with no
 * answer or an HTTP 5xx is retried (LMS_REPORT_ATTEMPTS); a Moodle refusal is not.
 */
final class MoodleCourseService
{
    public const CAPABILITY = 'course_enrolment';
    private const LOCK = 'tst_moodle_catalogue_refresh';
    private const INSPECT_BUDGET_SECONDS = 180;

    // ================================================================== settings

    private static function attempts(): int
    {
        return max(1, min(3, (int) Config::get('app.lms.report_attempts', 2)));
    }

    private static function retryDelayMs(): int
    {
        return max(0, min(5000, (int) Config::get('app.lms.report_retry_delay_ms', 500)));
    }

    private static function timeoutSeconds(): int
    {
        return max(2, (int) Config::get('app.lms.timeout_seconds', 10));
    }

    public static function pageSize(): int
    {
        return max(2, min(1000, (int) Config::get('app.lms.inspect_page_size', 500)));
    }

    private static function iso(?string $at): ?string
    {
        return $at ? AuthService::iso($at) : null;
    }

    private static function ts(?int $unix): ?string
    {
        return $unix ? gmdate('Y-m-d H:i:s', $unix) : null;
    }

    private static function unix(?string $dt): ?int
    {
        return $dt ? (int) strtotime($dt . ' UTC') : null;
    }

    private static function id(mixed $v): ?int
    {
        $n = is_int($v) ? $v : (is_string($v) && preg_match('/^\d{1,18}$/', trim($v)) ? (int) trim($v) : null);
        return $n !== null && $n >= 1 ? $n : null;
    }

    /** @return array<string, mixed> */
    private static function settings(): array
    {
        return DB::first('SELECT * FROM lms_moodle_course_settings WHERE id = 1') ?? [];
    }

    /**
     * The participant-visibility confirmation counts only for the site address and token it was given for.
     * @return array{confirmed: bool, lapsed: bool, at: ?string, by: ?string}
     */
    private static function visibility(): array
    {
        $s = self::settings();
        if (($s['visibility_confirmed_at'] ?? null) === null) {
            return ['confirmed' => false, 'lapsed' => false, 'at' => null, 'by' => null];
        }
        $current = (string) (Moodle::reportingContext(self::CAPABILITY)['baseUrl'] ?? '');
        $valid = $current !== '' && $current === (string) $s['visibility_site_url'] && Moodle::tokenRef(self::CAPABILITY) === $s['visibility_token_ref'];
        $by = $s['visibility_confirmed_by'] ? DB::value('SELECT full_name FROM users WHERE id = ?', [(int) $s['visibility_confirmed_by']]) : null;
        return ['confirmed' => $valid, 'lapsed' => !$valid, 'at' => self::iso($s['visibility_confirmed_at']), 'by' => $by !== null ? (string) $by : null];
    }

    // ================================================================== gate and requests

    /**
     * A client for the course enrolment capability limited to $functions, or the reason there is none. Nothing is
     * sent when it is refused.
     * @param list<string> $functions
     * @return array{0: ?MoodleClient, 1: ?string}
     */
    private static function gate(array $functions): array
    {
        [$ok, $why] = Moodle::canUse(self::CAPABILITY);
        if (!$ok) {
            return [null, $why];
        }
        $missing = array_values(array_diff($functions, Moodle::testedFunctions(self::CAPABILITY)));
        if ($missing !== []) {
            return [null, 'The Course enrolment token cannot call ' . implode(', ', $missing) . " (according to its last test). Ask the TST LMS administrator to add it to the token's web service, then test the capability again."];
        }
        [$client, $why] = Moodle::clientFor(self::CAPABILITY, $functions);
        return [$client, $why];
    }

    /** One read with the retry rules; throws MoodleException (reason 'budget' once the deadline passed). */
    private static function call(MoodleClient $client, string $fn, array $params, int $deadline, array &$stats): mixed
    {
        $attempt = 0;
        while (true) {
            $attempt++;
            if (hrtime(true) > $deadline) {
                throw new MoodleException('The check ran out of time before Moodle answered every request.', MoodleException::TRANSPORT, false, null, null, 'budget');
            }
            try {
                $stats['requests']++;
                $r = $client->call($fn, $params);
                $stats['httpStatus'] = $client->lastMeta()['httpStatus'];
                return $r;
            } catch (MoodleException $e) {
                $stats['httpStatus'] = $client->lastMeta()['httpStatus'];
                $stats['errorcode'] ??= $e->errorcode;
                if ($attempt < self::attempts() && Metrics::retryable($e)) {
                    $stats['retries']++;
                    usleep(self::retryDelayMs() * 1000);
                    continue;
                }
                throw $e;
            }
        }
    }

    /**
     * Stage L5: one read of $fn through the same gate and retry rules as every Stage L4 read (the enrolment checks
     * read the learner's Moodle account with it). Never throws for a Moodle problem: the reason comes back instead.
     * @return array{ok: bool, answer: mixed, message: string, httpStatus: ?int, errorcode: ?string}
     */
    public static function readOne(string $fn, array $params): array
    {
        [$client, $why] = self::gate([$fn]);
        if ($client === null) {
            return ['ok' => false, 'answer' => null, 'message' => (string) $why, 'httpStatus' => null, 'errorcode' => null];
        }
        $stats = self::stats();
        try {
            $answer = self::call($client, $fn, $params, self::deadline(self::attempts() * (self::timeoutSeconds() + 2)), $stats);
            return ['ok' => true, 'answer' => $answer, 'message' => '', 'httpStatus' => $stats['httpStatus'], 'errorcode' => null];
        } catch (MoodleException $e) {
            return ['ok' => false, 'answer' => null, 'message' => Inspect::explain($e)['message'], 'httpStatus' => $stats['httpStatus'], 'errorcode' => $stats['errorcode']];
        }
    }

    private static function deadline(int $seconds): int
    {
        return hrtime(true) + $seconds * 1_000_000_000;
    }

    /** @return array{requests: int, retries: int, httpStatus: ?int, errorcode: ?string} */
    private static function stats(): array
    {
        return ['requests' => 0, 'retries' => 0, 'httpStatus' => null, 'errorcode' => null];
    }

    // ================================================================== catalogue rows

    /** Stores one course Moodle returned (insert or update; present again). */
    private static function upsert(array $c, string $now): void
    {
        DB::query('INSERT INTO lms_moodle_courses (moodle_course_id, fullname, shortname, category_id, category_name, visible, start_date, end_date, details_verified, present, first_seen_at, last_seen_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                   ON DUPLICATE KEY UPDATE fullname = VALUES(fullname), shortname = VALUES(shortname), category_id = VALUES(category_id), category_name = VALUES(category_name),
                     visible = VALUES(visible), start_date = VALUES(start_date), end_date = VALUES(end_date), details_verified = VALUES(details_verified), present = 1, last_seen_at = VALUES(last_seen_at)',
            [$c['id'], $c['fullname'], $c['shortname'], $c['categoryId'], $c['categoryName'], $c['visible'] === null ? null : ($c['visible'] ? 1 : 0),
             self::ts($c['startDate']), self::ts($c['endDate']), $c['detailsVerified'] ? 1 : 0, $now, $now]);
    }

    /** A catalogue row as the API shows it, with its mapping state. */
    private static function courseView(array $r): array
    {
        $c = [
            'visible' => $r['visible'] === null ? null : (int) $r['visible'] === 1,
            'endDate' => self::unix($r['end_date']),
            'detailsVerified' => (int) $r['details_verified'] === 1,
            'present' => (int) $r['present'] === 1,
        ];
        $a = Catalogue::assess($c, time());
        return [
            'id' => (int) $r['moodle_course_id'],
            'fullname' => $r['fullname'], 'shortname' => $r['shortname'],
            'categoryId' => $r['category_id'] !== null ? (int) $r['category_id'] : null, 'categoryName' => $r['category_name'],
            'visible' => $c['visible'],
            'startDate' => self::iso($r['start_date']), 'endDate' => self::iso($r['end_date']),
            'detailsVerified' => $c['detailsVerified'], 'present' => $c['present'],
            'state' => $a['state'], 'mappable' => $a['mappable'], 'stateMessage' => $a['message'],
            'lastSeenAt' => self::iso($r['last_seen_at']),
            'mappedBy' => isset($r['mapped_platform_course_id']) && $r['mapped_platform_course_id'] !== null
                ? ['platformCourseId' => (int) $r['mapped_platform_course_id'], 'code' => $r['mapped_code'], 'title' => $r['mapped_title']] : null,
        ];
    }

    private static function catalogueRow(int $id): ?array
    {
        return DB::first('SELECT * FROM lms_moodle_courses WHERE moodle_course_id = ?', [$id]);
    }

    // ================================================================== GET

    /** GET /api/lms/moodle/courses — Super Admin: gate, catalogue state, mappings, platform courses, inspection settings. */
    public static function view(): array
    {
        $caps = Caps::get(self::CAPABILITY);
        [$canUse, $why] = Moodle::canUse(self::CAPABILITY);
        $ctx = Moodle::reportingContext(self::CAPABILITY);
        $needed = [Catalogue::FUNCTION, Inspect::FUNCTION];
        $s = self::settings();
        $platform = DB::all('SELECT c.id, c.code, c.title, c.status, m.id AS mapping_id FROM courses c LEFT JOIN lms_moodle_course_map m ON m.platform_course_id = c.id ORDER BY c.title, c.id');
        return [
            'integrationAllowed' => Moodle::integrationAllowed(),
            'capability' => [
                'key' => self::CAPABILITY, 'label' => $caps['label'], 'enabled' => $ctx['enabled'], 'lastTest' => $ctx['lastTest'],
                'canUse' => $canUse, 'cannotUseReason' => $why,
                'missingFunctions' => $canUse ? array_values(array_diff($needed, Moodle::testedFunctions(self::CAPABILITY))) : [],
                'functions' => $needed,
            ],
            'site' => ['url' => $ctx['baseUrl'], 'name' => $ctx['siteName']],
            'catalogue' => [
                'refreshedAt' => self::iso($s['catalogue_refreshed_at'] ?? null),
                'ok' => isset($s['catalogue_refresh_ok']) ? (int) $s['catalogue_refresh_ok'] === 1 : null,
                'message' => $s['catalogue_message'] ?? null,
                'successAt' => self::iso($s['catalogue_success_at'] ?? null),
                'courses' => (int) DB::value('SELECT COUNT(*) FROM lms_moodle_courses WHERE present = 1'),
                'missing' => (int) DB::value('SELECT COUNT(*) FROM lms_moodle_courses WHERE present = 0'),
            ],
            'mappings' => self::mappings(),
            'platformCourses' => array_map(static fn ($r) => ['id' => (int) $r['id'], 'code' => $r['code'], 'title' => $r['title'], 'status' => $r['status'], 'mappingId' => $r['mapping_id'] !== null ? (int) $r['mapping_id'] : null], $platform),
            'inspection' => ['visibility' => self::visibility(), 'pageSize' => self::pageSize(), 'maxPages' => Inspect::MAX_PAGES],
            'ownership' => Ownership::counts(),
        ];
    }

    /** @return list<array<string, mixed>> */
    private static function mappings(?int $id = null): array
    {
        $rows = DB::all('SELECT m.*, c.code, c.title, c.status AS course_status, mc.moodle_course_id AS cat_id, mc.fullname AS cat_fullname, mc.shortname AS cat_shortname,
                                mc.visible, mc.end_date, mc.details_verified, mc.present, mc.last_seen_at,
                                cu.full_name AS created_name, uu.full_name AS updated_name, du.full_name AS deactivated_name
                           FROM lms_moodle_course_map m
                           JOIN courses c ON c.id = m.platform_course_id
                           LEFT JOIN lms_moodle_courses mc ON mc.moodle_course_id = m.moodle_course_id
                           LEFT JOIN users cu ON cu.id = m.created_by
                           LEFT JOIN users uu ON uu.id = m.updated_by
                           LEFT JOIN users du ON du.id = m.deactivated_by'
            . ($id !== null ? ' WHERE m.id = ?' : '') . ' ORDER BY c.title, m.id', $id !== null ? [$id] : []);
        $events = [];
        $ids = array_map(static fn ($r) => (int) $r['id'], $rows);
        if ($ids !== []) {
            $in = implode(',', array_fill(0, count($ids), '?'));
            foreach (DB::all("SELECT e.*, u.full_name FROM lms_moodle_course_map_events e LEFT JOIN users u ON u.id = e.actor_user_id WHERE e.mapping_id IN ({$in}) ORDER BY e.id DESC", $ids) as $e) {
                $events[(int) $e['mapping_id']][] = ['action' => $e['action'], 'from' => $e['from_moodle_course_id'] !== null ? (int) $e['from_moodle_course_id'] : null,
                    'to' => $e['to_moodle_course_id'] !== null ? (int) $e['to_moodle_course_id'] : null, 'note' => $e['note'], 'by' => $e['full_name'], 'at' => self::iso($e['created_at'])];
            }
        }
        return array_map(static function (array $r) use ($events): array {
            $moodle = $r['cat_id'] !== null
                ? Catalogue::assess(['visible' => $r['visible'] === null ? null : (int) $r['visible'] === 1, 'endDate' => self::unix($r['end_date']), 'detailsVerified' => (int) $r['details_verified'] === 1, 'present' => (int) $r['present'] === 1], time())
                : ['state' => 'not_in_catalogue', 'mappable' => false, 'message' => 'The Moodle course is not in the catalogue copy.'];
            return [
                'id' => (int) $r['id'],
                'platformCourse' => ['id' => (int) $r['platform_course_id'], 'code' => $r['code'], 'title' => $r['title'], 'status' => $r['course_status']],
                'moodleCourse' => ['id' => (int) $r['moodle_course_id'], 'fullname' => $r['cat_fullname'] ?? $r['moodle_fullname'], 'shortname' => $r['cat_shortname'] ?? $r['moodle_shortname'],
                    'state' => $moodle['state'], 'stateMessage' => $moodle['message'], 'lastSeenAt' => self::iso($r['last_seen_at'])],
                'status' => $r['status'],
                'needsAttention' => $r['status'] === 'active' && $moodle['state'] !== 'available',
                'verifiedAt' => self::iso($r['verified_at']),
                'note' => $r['note'],
                'createdBy' => $r['created_name'], 'createdAt' => self::iso($r['created_at']),
                'updatedBy' => $r['updated_name'], 'updatedAt' => self::iso($r['updated_at']),
                'deactivatedBy' => $r['deactivated_name'], 'deactivatedAt' => self::iso($r['deactivated_at']),
                'history' => $events[(int) $r['id']] ?? [],
            ];
        }, $rows);
    }

    /** GET /api/lms/moodle/courses/catalogue?q=&available=1&limit= — Super Admin: search the catalogue copy. */
    public static function catalogue(Request $request): array
    {
        $q = mb_substr(trim((string) $request->query('q', '')), 0, 100);
        $limit = max(1, min(200, (int) ($request->query('limit', '50') ?? '50')));
        $where = ['1 = 1'];
        $params = [];
        if ($q !== '') {
            $like = '%' . addcslashes($q, '%_\\') . '%';
            $where[] = '(mc.fullname LIKE ? OR mc.shortname LIKE ? OR mc.category_name LIKE ?' . (preg_match('/^\d{1,18}$/', $q) ? ' OR mc.moodle_course_id = ?' : '') . ')';
            array_push($params, $like, $like, $like);
            if (preg_match('/^\d{1,18}$/', $q)) {
                $params[] = (int) $q;
            }
        }
        if ($request->query('available') === '1') {
            $where[] = "mc.present = 1 AND mc.details_verified = 1 AND mc.visible = 1 AND (mc.end_date IS NULL OR mc.end_date > ?)";
            $params[] = DB::now();
        }
        $sqlWhere = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM lms_moodle_courses mc WHERE {$sqlWhere}", $params);
        $rows = DB::all("SELECT mc.*, m.platform_course_id AS mapped_platform_course_id, c.code AS mapped_code, c.title AS mapped_title
                           FROM lms_moodle_courses mc
                           LEFT JOIN lms_moodle_course_map m ON m.active_moodle_course_id = mc.moodle_course_id
                           LEFT JOIN courses c ON c.id = m.platform_course_id
                          WHERE {$sqlWhere} ORDER BY mc.present DESC, mc.fullname, mc.moodle_course_id LIMIT {$limit}", $params);
        return ['items' => array_map(static fn (array $r): array => self::courseView($r), $rows), 'total' => $total, 'limit' => $limit];
    }

    // ================================================================== catalogue refresh and lookup

    /**
     * POST /api/lms/moodle/courses/catalogue/refresh — Super Admin. Reads the whole catalogue (one read-only request).
     * @return array{ok: bool, started: bool, message: string, courses?: int}
     */
    public static function refreshCatalogue(Request $request): array
    {
        $actor = $request->userId() ?: null;
        [$client, $why] = self::gate([Catalogue::FUNCTION]);
        if ($client === null) {
            $msg = (string) $why . ' Nothing was sent to Moodle.';
            Moodle::logSync('course_catalogue_refresh', self::CAPABILITY, 'skipped', $msg, $actor);
            return ['ok' => false, 'started' => false, 'message' => $msg];
        }
        if ((int) DB::value('SELECT GET_LOCK(?, 0)', [self::LOCK]) !== 1) {
            Moodle::logSync('course_catalogue_refresh', self::CAPABILITY, 'skipped', 'Not started: another catalogue refresh is running.', $actor);
            throw new HttpException(409, 'A Moodle catalogue refresh is already running. Wait for it to finish, then try again.', null, 'refresh_running');
        }
        $t0 = hrtime(true);
        $stats = self::stats();
        try {
            @set_time_limit(self::attempts() * (self::timeoutSeconds() + 2) + 60);
            $answer = null;
            $error = null;
            try {
                $answer = self::call($client, Catalogue::FUNCTION, Catalogue::params(), self::deadline(self::attempts() * (self::timeoutSeconds() + 2)), $stats);
            } catch (MoodleException $e) {
                $error = $e;
            }
            $now = DB::now();
            $keep = ' The previous catalogue is kept.';
            if ($error !== null) {
                $ok = false;
                $message = Inspect::explain($error)['message'] . $keep;
                $count = null;
            } else {
                $p = Catalogue::parse($answer);
                unset($answer);
                $present = (int) DB::value('SELECT COUNT(*) FROM lms_moodle_courses WHERE present = 1');
                $count = count($p['courses']);
                if (!$p['ok']) {
                    $ok = false;
                    $message = $p['message'] . $keep;
                } elseif ($count === 0 && $present > 0) {
                    $ok = false;
                    $message = 'Moodle returned no courses for the service account, which would empty the catalogue.' . $keep . ' Check the account can see the courses.';
                } else {
                    $ok = true;
                    $message = $p['message'] . ($p['warnings'] ? " Moodle added {$p['warnings']} warning(s)." : '');
                    DB::transaction(static function () use ($p, $now): void {
                        DB::query('UPDATE lms_moodle_courses SET present = 0');
                        foreach ($p['courses'] as $c) {
                            self::upsert($c, $now);
                        }
                    });
                }
            }
            DB::query('UPDATE lms_moodle_course_settings SET catalogue_refreshed_at = ?, catalogue_refresh_ok = ?, catalogue_message = ?' . ($ok ? ', catalogue_success_at = ?, catalogue_courses = ?' : '') . ' WHERE id = 1',
                $ok ? [$now, 1, mb_substr($message, 0, 255), $now, $count] : [$now, 0, mb_substr($message, 0, 255)]);
        } finally {
            DB::value('SELECT RELEASE_LOCK(?)', [self::LOCK]);
        }
        $ms = (int) round((hrtime(true) - $t0) / 1e6);
        Moodle::logSync('course_catalogue_refresh', self::CAPABILITY, $ok ? 'ok' : 'failed', $message, $actor, null, $stats['httpStatus'], $stats['errorcode'], $ms);
        ActivityLogger::log($request, 'lms.moodle_catalogue_refreshed', 'Refreshed the Moodle course catalogue — ' . ($ok ? 'succeeded' : 'failed'), null, ['ok' => $ok, 'courses' => $ok ? $count : null]);
        return ['ok' => $ok, 'started' => true, 'message' => mb_substr($message, 0, 255)] + ($ok ? ['courses' => (int) $count] : []);
    }

    /**
     * Checks one course live in Moodle and stores what Moodle said. Throws 409/422 when it can't be checked.
     * Public since Stage L5 (the enrolment checks re-check the mapped course right before enrolling).
     * @return array{course: array<string, mixed>, assessment: array{state: string, mappable: bool, message: string}}
     */
    public static function verifyLive(int $courseId): array
    {
        [$client, $why] = self::gate([Catalogue::FUNCTION]);
        if ($client === null) {
            throw new HttpException(409, (string) $why . ' The Moodle course could not be checked, so nothing was changed.', ['moodleCourseId' => 'The Moodle course could not be checked live.'], 'moodle_unavailable');
        }
        $stats = self::stats();
        try {
            $answer = self::call($client, Catalogue::FUNCTION, Catalogue::params($courseId), self::deadline(self::attempts() * (self::timeoutSeconds() + 2)), $stats);
        } catch (MoodleException $e) {
            $msg = Inspect::explain($e)['message'];
            Moodle::logSync('course_check', self::CAPABILITY, 'failed', "Moodle course {$courseId}: {$msg}", null, null, $stats['httpStatus'], $stats['errorcode']);
            throw new HttpException(409, "Moodle course {$courseId} could not be checked: {$msg} Nothing was changed.", ['moodleCourseId' => 'The Moodle course could not be checked live.'], 'moodle_unavailable');
        }
        $one = Catalogue::one($answer, $courseId);
        if (!$one['ok']) {
            if ($one['problem'] === 'not_found') {
                DB::query('UPDATE lms_moodle_courses SET present = 0 WHERE moodle_course_id = ?', [$courseId]);
            }
            throw new HttpException(422, $one['message'], ['moodleCourseId' => $one['message']], 'moodle_course_unavailable');
        }
        self::upsert($one['course'], DB::now());
        return ['course' => $one['course'], 'assessment' => Catalogue::assess($one['course'], time())];
    }

    /** POST /api/lms/moodle/courses/catalogue/lookup {moodleCourseId} — Super Admin: one course, read live from Moodle. */
    public static function lookup(Request $request): array
    {
        $id = self::id($request->input('moodleCourseId'));
        if ($id === null) {
            throw HttpException::validation(['moodleCourseId' => 'Enter a Moodle course ID (a whole number from 1).'], 'Enter a Moodle course ID (a whole number from 1).');
        }
        $v = self::verifyLive($id);
        Moodle::logSync('course_check', self::CAPABILITY, 'ok', "Looked up Moodle course {$id}: {$v['assessment']['state']}.", $request->userId() ?: null);
        $row = DB::first('SELECT mc.*, m.platform_course_id AS mapped_platform_course_id, c.code AS mapped_code, c.title AS mapped_title FROM lms_moodle_courses mc
                          LEFT JOIN lms_moodle_course_map m ON m.active_moodle_course_id = mc.moodle_course_id LEFT JOIN courses c ON c.id = m.platform_course_id WHERE mc.moodle_course_id = ?', [$id]);
        return ['course' => self::courseView((array) $row)];
    }

    // ================================================================== mappings

    private static function note(Request $request): array
    {
        $raw = $request->input('note');
        if ($raw === null) {
            return [false, null];
        }
        if (!is_string($raw) || mb_strlen(trim($raw)) > 255) {
            throw HttpException::validation(['note' => 'Keep the note under 255 characters.'], 'Keep the note under 255 characters.');
        }
        $t = trim(preg_replace('/[\x00-\x1F\x7F]/u', ' ', $raw) ?? '');
        return [true, $t !== '' ? $t : null];
    }

    /** Refuses a Moodle course already in an active mapping of another platform course. */
    private static function assertFree(int $moodleCourseId, ?int $exceptMappingId): void
    {
        $other = DB::first("SELECT m.id, c.code, c.title FROM lms_moodle_course_map m JOIN courses c ON c.id = m.platform_course_id WHERE m.active_moodle_course_id = ?" . ($exceptMappingId !== null ? ' AND m.id <> ?' : ''),
            $exceptMappingId !== null ? [$moodleCourseId, $exceptMappingId] : [$moodleCourseId]);
        if ($other !== null) {
            $msg = "Moodle course {$moodleCourseId} is already mapped to {$other['code']} — {$other['title']}. A Moodle course can have one active mapping.";
            throw new HttpException(409, $msg, ['moodleCourseId' => $msg], 'moodle_course_taken');
        }
    }

    /** The Moodle course must have come from Moodle (catalogue or lookup) and be available right now. */
    private static function assertMappable(int $moodleCourseId, ?int $exceptMappingId): array
    {
        if (self::catalogueRow($moodleCourseId) === null) {
            $msg = "Moodle course {$moodleCourseId} is not in the catalogue copy. Refresh the catalogue or look the course up first: course IDs are only accepted from Moodle.";
            throw new HttpException(422, $msg, ['moodleCourseId' => $msg], 'moodle_course_unknown');
        }
        self::assertFree($moodleCourseId, $exceptMappingId);
        $v = self::verifyLive($moodleCourseId);
        if (!$v['assessment']['mappable']) {
            $msg = "Moodle course {$moodleCourseId} can't be mapped: " . $v['assessment']['message'];
            throw new HttpException(422, $msg, ['moodleCourseId' => $msg], 'moodle_course_inactive');
        }
        return $v['course'];
    }

    private static function event(int $mappingId, string $action, ?int $from, ?int $to, ?string $note, ?int $actor): void
    {
        DB::query('INSERT INTO lms_moodle_course_map_events (mapping_id, action, from_moodle_course_id, to_moodle_course_id, note, actor_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$mappingId, $action, $from, $to, $note, $actor, DB::now()]);
    }

    private static function duplicate(\PDOException $e): HttpException
    {
        if ((string) $e->getCode() !== '23000') {
            throw $e;
        }
        return new HttpException(409, 'This mapping would duplicate an existing one (one mapping per platform course, one active mapping per Moodle course).', null, 'duplicate_mapping');
    }

    /** POST /api/lms/moodle/courses/mappings {platformCourseId, moodleCourseId, note?} — Super Admin. */
    public static function createMapping(Request $request): array
    {
        $pid = self::id($request->input('platformCourseId'));
        $mid = self::id($request->input('moodleCourseId'));
        $errors = [];
        if ($pid === null) {
            $errors['platformCourseId'] = 'Choose a TST Platform course.';
        }
        if ($mid === null) {
            $errors['moodleCourseId'] = 'Choose a Moodle course.';
        }
        [, $note] = self::note($request);
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $course = DB::first('SELECT id, code, title FROM courses WHERE id = ?', [$pid]);
        if ($course === null) {
            throw HttpException::validation(['platformCourseId' => 'That TST Platform course does not exist.'], 'That TST Platform course does not exist.');
        }
        $existing = DB::first('SELECT id, status, moodle_course_id FROM lms_moodle_course_map WHERE platform_course_id = ?', [$pid]);
        if ($existing !== null) {
            $msg = $existing['status'] === 'active'
                ? "{$course['code']} is already mapped to Moodle course {$existing['moodle_course_id']}. Change that mapping instead."
                : "{$course['code']} already has an inactive mapping (Moodle course {$existing['moodle_course_id']}). Reactivate or change it instead.";
            throw new HttpException(409, $msg, ['platformCourseId' => $msg], 'already_mapped');
        }
        $m = self::assertMappable($mid, null);
        $actor = $request->userId() ?: null;
        $now = DB::now();
        try {
            $id = DB::transaction(static function () use ($pid, $mid, $m, $note, $actor, $now): int {
                DB::query("INSERT INTO lms_moodle_course_map (platform_course_id, moodle_course_id, status, active_moodle_course_id, moodle_fullname, moodle_shortname, verified_at, note, created_by, created_at)
                           VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)", [$pid, $mid, $mid, $m['fullname'], $m['shortname'], $now, $note, $actor, $now]);
                $id = DB::lastId();
                self::event($id, 'created', null, $mid, $note, $actor);
                return $id;
            });
        } catch (\PDOException $e) {
            throw self::duplicate($e);
        }
        ActivityLogger::log($request, 'lms.moodle_course_mapped', "Mapped {$course['code']} to Moodle course {$mid}", null, ['mappingId' => $id, 'platformCourseId' => $pid, 'moodleCourseId' => $mid]);
        Moodle::logSync('course_mapping', self::CAPABILITY, 'ok', "Mapped platform course {$course['code']} to Moodle course {$mid}.", $actor);
        return ['mapping' => self::mappings($id)[0]];
    }

    /** PUT /api/lms/moodle/courses/mappings/{id} {moodleCourseId?, active?: bool, note?} — Super Admin. */
    public static function updateMapping(Request $request, string $idParam): array
    {
        $id = self::id($idParam);
        $row = $id !== null ? DB::first('SELECT m.*, c.code FROM lms_moodle_course_map m JOIN courses c ON c.id = m.platform_course_id WHERE m.id = ?', [$id]) : null;
        if ($row === null) {
            throw HttpException::notFound('That mapping does not exist.');
        }
        $active = $request->input('active');
        $rawMid = $request->input('moodleCourseId');
        $mid = $rawMid === null ? null : self::id($rawMid);
        [$noteGiven, $note] = self::note($request);
        $errors = [];
        if ($active !== null && !is_bool($active)) {
            $errors['active'] = 'Use true or false.';
        }
        if ($rawMid !== null && $mid === null) {
            $errors['moodleCourseId'] = 'Choose a Moodle course.';
        }
        if ($active === false && $mid !== null && $mid !== (int) $row['moodle_course_id']) {
            $errors['moodleCourseId'] = 'Deactivate the mapping or change its Moodle course, not both.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $actor = $request->userId() ?: null;
        $now = DB::now();
        $from = (int) $row['moodle_course_id'];
        $wasActive = $row['status'] === 'active';
        $code = (string) $row['code'];

        if ($active === false) {
            if ($wasActive) {
                DB::transaction(static function () use ($id, $note, $noteGiven, $actor, $now, $from): void {
                    DB::query("UPDATE lms_moodle_course_map SET status = 'inactive', active_moodle_course_id = NULL, deactivated_by = ?, deactivated_at = ?, updated_by = ?, updated_at = ?"
                        . ($noteGiven ? ', note = ?' : '') . ' WHERE id = ?', $noteGiven ? [$actor, $now, $actor, $now, $note, $id] : [$actor, $now, $actor, $now, $id]);
                    self::event($id, 'deactivated', $from, null, $note, $actor);
                });
                ActivityLogger::log($request, 'lms.moodle_course_mapping_deactivated', "Deactivated the Moodle mapping of {$code}", null, ['mappingId' => $id, 'moodleCourseId' => $from]);
                Moodle::logSync('course_mapping', self::CAPABILITY, 'ok', "Deactivated the mapping of platform course {$code} (Moodle course {$from}).", $actor);
            }
            return ['mapping' => self::mappings($id)[0]];
        }

        $target = $mid ?? $from;
        $courseChange = $target !== $from;
        $reactivate = $active === true && !$wasActive;
        if (!$courseChange && !$reactivate) {
            if ($noteGiven && $note !== $row['note']) {
                DB::transaction(static function () use ($id, $note, $actor, $now, $from): void {
                    DB::query('UPDATE lms_moodle_course_map SET note = ?, updated_by = ?, updated_at = ? WHERE id = ?', [$note, $actor, $now, $id]);
                    self::event($id, 'changed', $from, $from, $note, $actor);
                });
                ActivityLogger::log($request, 'lms.moodle_course_mapping_updated', "Updated the note of the Moodle mapping of {$code}", null, ['mappingId' => $id]);
            }
            return ['mapping' => self::mappings($id)[0]];
        }
        $m = self::assertMappable($target, $id);
        $status = ($wasActive || $reactivate) ? 'active' : 'inactive';
        try {
            DB::transaction(static function () use ($id, $target, $m, $status, $note, $noteGiven, $actor, $now, $from, $courseChange, $reactivate): void {
                DB::query('UPDATE lms_moodle_course_map SET moodle_course_id = ?, status = ?, active_moodle_course_id = ?, moodle_fullname = ?, moodle_shortname = ?, verified_at = ?, updated_by = ?, updated_at = ?'
                    . ($status === 'active' ? ', deactivated_by = NULL, deactivated_at = NULL' : '') . ($noteGiven ? ', note = ?' : '') . ' WHERE id = ?',
                    array_merge([$target, $status, $status === 'active' ? $target : null, $m['fullname'], $m['shortname'], $now, $actor, $now], $noteGiven ? [$note] : [], [$id]));
                if ($courseChange) {
                    self::event($id, 'changed', $from, $target, $note, $actor);
                }
                if ($reactivate) {
                    self::event($id, 'reactivated', $courseChange ? $target : $from, $target, $courseChange ? null : $note, $actor);
                }
            });
        } catch (\PDOException $e) {
            throw self::duplicate($e);
        }
        $what = trim(($courseChange ? "changed to Moodle course {$target}" : '') . ($courseChange && $reactivate ? ' and ' : '') . ($reactivate ? 'reactivated' : ''));
        ActivityLogger::log($request, 'lms.moodle_course_mapping_updated', "Moodle mapping of {$code} {$what}", null, ['mappingId' => $id, 'from' => $from, 'to' => $target, 'reactivated' => $reactivate]);
        Moodle::logSync('course_mapping', self::CAPABILITY, 'ok', "Mapping of platform course {$code} {$what}.", $actor);
        return ['mapping' => self::mappings($id)[0]];
    }

    // ================================================================== inspection

    /** PUT /api/lms/moodle/courses/inspection {participantVisibilityConfirmed: bool} — Super Admin. */
    public static function saveInspection(Request $request): array
    {
        $v = $request->input('participantVisibilityConfirmed');
        if (!is_bool($v)) {
            throw HttpException::validation(['participantVisibilityConfirmed' => 'Use true or false.'], 'Use true or false.');
        }
        $actor = $request->userId() ?: null;
        if ($v) {
            $url = Moodle::reportingContext(self::CAPABILITY)['baseUrl'];
            $ref = Moodle::tokenRef(self::CAPABILITY);
            if ($url === null || $ref === null) {
                $msg = 'Save the Moodle site address and the token the Course enrolment capability uses first: the confirmation applies to that account.';
                throw HttpException::validation(['participantVisibilityConfirmed' => $msg], $msg);
            }
            DB::query('UPDATE lms_moodle_course_settings SET visibility_confirmed_at = ?, visibility_confirmed_by = ?, visibility_site_url = ?, visibility_token_ref = ? WHERE id = 1',
                [DB::now(), $actor, $url, $ref]);
        } else {
            DB::query('UPDATE lms_moodle_course_settings SET visibility_confirmed_at = NULL, visibility_confirmed_by = NULL, visibility_site_url = NULL, visibility_token_ref = NULL WHERE id = 1');
        }
        ActivityLogger::log($request, 'lms.moodle_inspection_updated', ($v ? 'Confirmed' : 'Withdrew the confirmation') . ' that the Moodle enrolment service account sees every participant', null, ['participantVisibilityConfirmed' => $v]);
        Moodle::logSync('inspection_settings', self::CAPABILITY, 'ok', $v ? 'Participant visibility confirmed by the Super Admin.' : 'Participant visibility confirmation withdrawn.', $actor);
        return self::view();
    }

    /**
     * POST /api/lms/moodle/courses/inspect {moodleUserId, moodleCourseId} — Super Admin. Read-only.
     * @return array<string, mixed>
     */
    public static function inspect(Request $request): array
    {
        $uid = self::id($request->input('moodleUserId'));
        $cid = self::id($request->input('moodleCourseId'));
        $errors = [];
        if ($uid === null) {
            $errors['moodleUserId'] = 'Enter the Moodle user ID (a whole number from 1).';
        }
        if ($cid === null) {
            $errors['moodleCourseId'] = 'Enter or choose a Moodle course ID.';
        } elseif ($cid === Catalogue::SITE_COURSE_ID) {
            $errors['moodleCourseId'] = 'Course 1 is the Moodle site front page, not a course.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $r = self::inspectEnrolment($uid, $cid, $request->userId() ?: null);
        if ($r['started']) {
            ActivityLogger::log($request, 'lms.moodle_enrolment_inspected', "Inspected an enrolment in Moodle course {$cid} — {$r['status']}", null, ['moodleCourseId' => $cid, 'status' => $r['status']]);
        }
        return $r;
    }

    /**
     * The full read-only inspection for one Moodle user and course (Stage L4; public since Stage L5, which runs it
     * before every enrolment attempt and to reconcile an uncertain one). Logs the Moodle course and the outcome only.
     * @return array<string, mixed>
     */
    public static function inspectEnrolment(int $uid, int $cid, ?int $actor): array
    {
        $at = AuthService::iso(DB::now());
        $owned = Ownership::owned($uid, $cid);
        [$client, $why] = self::gate([Catalogue::FUNCTION, Inspect::FUNCTION]);
        if ($client === null) {
            $msg = (string) $why . ' Nothing was sent to Moodle.';
            Moodle::logSync('enrolment_inspection', self::CAPABILITY, 'skipped', "Moodle course {$cid}: UNKNOWN (not started).", $actor);
            return ['started' => false, 'status' => Inspect::UNKNOWN, 'state' => null, 'mayEnrol' => false, 'verified' => false,
                'message' => $msg . ' Enrolment through the TST Platform stays blocked.',
                'warning' => 'The enrolment information could not be verified. Treat this learner as possibly already enrolled: do not enrol them.',
                'checks' => [['id' => 'gate', 'label' => 'Course enrolment capability', 'status' => 'fail', 'message' => (string) $why]],
                'course' => null, 'platformOwned' => $owned !== null, 'ownershipId' => $owned, 'requests' => 0, 'retries' => 0, 'durationMs' => 0, 'at' => $at];
        }
        @set_time_limit(self::INSPECT_BUDGET_SECONDS + 60);
        $t0 = hrtime(true);
        $deadline = self::deadline(self::INSPECT_BUDGET_SECONDS);
        $stats = self::stats();
        $course = ['ok' => false, 'message' => '', 'groupMode' => null];
        $courseOut = null;
        try {
            $one = Catalogue::one(self::call($client, Catalogue::FUNCTION, Catalogue::params($cid), $deadline, $stats), $cid);
            if ($one['ok']) {
                $c = $one['course'];
                $courseOut = ['id' => $c['id'], 'fullname' => $c['fullname'], 'shortname' => $c['shortname'], 'separateGroups' => $c['groupMode'] === Catalogue::SEPARATE_GROUPS];
                $course = ['ok' => true, 'message' => "Moodle course {$cid} found" . ($c['groupMode'] === Catalogue::SEPARATE_GROUPS ? ' (separate groups).' : '.'), 'groupMode' => $c['groupMode']];
            } else {
                $course['message'] = $one['message'];
            }
        } catch (MoodleException $e) {
            $course['message'] = 'The course could not be checked: ' . Inspect::explain($e)['message'];
        }
        $all = null;
        $active = null;
        if ($course['ok']) {
            $size = self::pageSize();
            // Closures by reference: every request is counted in $stats.
            $fetch = static function (bool $onlyActive) use ($client, $cid, $deadline, &$stats): \Closure {
                return static function (int $from, int $n) use ($client, $cid, $onlyActive, $deadline, &$stats): mixed {
                    return self::call($client, Inspect::FUNCTION, Inspect::params($cid, $onlyActive, $from, $n), $deadline, $stats);
                };
            };
            $all = Inspect::scan($fetch(false), $uid, $size, true);
            if ($all['found'] || $all['complete']) {
                // Found: is it active? Not found in a complete list: read the active list in full to cross-check.
                $active = Inspect::scan($fetch(true), $uid, $size, $all['found']);
            }
        }
        $d = Inspect::decide($course, $all, $active, self::visibility()['confirmed']);
        if ($owned !== null) {
            $d['checks'][] = ['id' => 'ownership', 'label' => 'Platform ownership', 'status' => 'info', 'message' => "The TST Platform recorded creating this enrolment (ownership #{$owned})."];
        } else {
            $d['checks'][] = ['id' => 'ownership', 'label' => 'Platform ownership', 'status' => 'info', 'message' => 'No platform ownership record: any enrolment Moodle lists was not created by the TST Platform.'];
        }
        unset($all, $active); // participant ids are never kept
        $ms = (int) round((hrtime(true) - $t0) / 1e6);
        // Log: the Moodle course and the outcome only — never the Moodle user.
        Moodle::logSync('enrolment_inspection', self::CAPABILITY, $d['verified'] ? 'ok' : 'failed',
            "Moodle course {$cid}: {$d['status']}" . ($d['state'] ? " ({$d['state']})" : '') . '.', $actor, null, $stats['httpStatus'], $stats['errorcode'], $ms);
        return ['started' => true] + $d + ['course' => $courseOut, 'platformOwned' => $owned !== null, 'ownershipId' => $owned,
            'requests' => $stats['requests'], 'retries' => $stats['retries'], 'durationMs' => $ms, 'at' => $at];
    }
}
