<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Services\Lms\LmsCrypto;
use App\Services\Lms\Moodle\MoodleClient;
use App\Services\Lms\Moodle\MoodleException;
use App\Services\Lms\Moodle\MoodleProgress as Progress;
use App\Services\MoodleIntegrationService as Moodle;

/**
 * Moodle completion tracking & learner progress (Stage L6, docs/architecture/PHASE_L6_IMPLEMENTATION_REPORT.md).
 * Super Admin only (routes /api/lms/moodle/progress*). Read-only towards Moodle.
 *
 * What is read: for each platform learner LINKED to an existing Moodle user ID (entered by the Super Admin, never matched
 * by name), core_user_get_users_by_field confirms the account (exists, not deleted, email address matches the platform
 * learner's), then core_enrol_get_users_courses gives the learner's course completion state for every Moodle course
 * mapped to one of the learner's platform courses (Stage L4 mapping). Kept per learner and course: the state
 * (complete / incomplete / unavailable / unknown), Moodle's progress percentage when it supplied a usable one, and when
 * Moodle reported it. Never stored or returned: a token, a Moodle answer, the Moodle email address or name, grades,
 * answers, messages, last access or activity data. No completion date: Moodle's web services do not provide one.
 *
 * Gate: the Course enrolment capability (the read-only part of its token; nothing here enrols, and the client refuses
 * every write function) — switched on after a passing test under 24 hours old, the last connection test passing and
 * under 24 hours old, and the token's last test listing both functions. Otherwise 409 and nothing is sent.
 * Sync: manual only (no cron). One at a time (UNIQUE running slot, 409 otherwise). Idempotent: one row per learner and
 * course, updated in place. A failed read keeps the previous result and records the error. A failure of the whole
 * connection stops the sync; the learners not reached keep their previous results. Kept apart from platform progress
 * (enrollments.progress) and every KPI: own tables, always labelled "Moodle LMS". Nothing is sent to WeSafety.
 *
 * Stage L7 (docs/architecture/PHASE_L7_IMPLEMENTATION_REPORT.md):
 *  - D9: the gate is the Progress tracking capability, with its OWN read-only token (no enrolment or account
 *    function); Course enrolment's token is no longer used here.
 *  - D10: Moodle user IDs are stored encrypted (LmsCrypto, AES-256-GCM) with a keyed lookup hash for uniqueness;
 *    they are decrypted only in memory. A link that can't be decrypted (server key changed) is unknown (link_unreadable).
 *  - D11: last-access dates are removed from every Moodle answer by MoodleClient::call() before this code sees it.
 *  - D13: hard limits: at most 200 learners and 240 seconds per sync. A request is started only if it (with its
 *    retries) can finish inside the limit; both limits may be lowered (LMS_PROGRESS_MAX_LEARNERS,
 *    LMS_PROGRESS_TIME_LIMIT_SECONDS), never raised.
 */
final class MoodleProgressService
{
    public const CAPABILITY = 'progress_tracking';
    /** Stage L7 (D13): hard limits per sync; configuration may only lower them. */
    public const HARD_MAX_LEARNERS = 200;
    public const HARD_MAX_SECONDS = 240;
    /** Stage L7 (D10): purpose label of the Moodle user ID lookup hash. */
    private const LINK_HASH = 'moodle-user-id';
    public const SOURCE_LABEL = Progress::SOURCE_LABEL;
    /** Moodle answers that could not be used: treated as a failed read (the previous result is kept). */
    private const UNUSABLE = ['invalid_answer', 'incomplete_answer'];

    /** A stored progress row (alias g) whose learner still has an active or completed platform enrolment in a Moodle-mapped course. */
    private const IN_SCOPE = "EXISTS (SELECT 1 FROM enrollments se JOIN lms_moodle_course_map sm ON sm.platform_course_id = se.course_id
                               WHERE se.student_id = g.student_id AND se.course_id = g.platform_course_id AND se.status IN ('active', 'completed'))";

    /** Every learner and platform course a sync covers, least recently checked first. */
    private const SCOPE = "SELECT p.student_id, p.platform_course_id, p.enrollment_id, s.email,
            m.id AS mapping_id, m.moodle_course_id, m.status AS mapping_status, mc.present AS catalogue_present,
            l.id AS link_id, l.moodle_user_enc,
            g.id AS progress_id, g.link_id AS prev_link_id, g.moodle_course_id AS prev_moodle_course_id, g.checked_at
       FROM (SELECT e.student_id, e.course_id AS platform_course_id, MAX(e.id) AS enrollment_id
               FROM enrollments e JOIN lms_moodle_course_map m0 ON m0.platform_course_id = e.course_id
              WHERE e.status IN ('active', 'completed') GROUP BY e.student_id, e.course_id) p
       JOIN students s ON s.id = p.student_id
       JOIN lms_moodle_course_map m ON m.platform_course_id = p.platform_course_id
       LEFT JOIN lms_moodle_courses mc ON mc.moodle_course_id = m.moodle_course_id
       LEFT JOIN lms_moodle_learner_links l ON l.student_id = p.student_id
       LEFT JOIN lms_moodle_progress g ON g.student_id = p.student_id AND g.platform_course_id = p.platform_course_id
      ORDER BY g.checked_at IS NOT NULL, g.checked_at, p.student_id, p.platform_course_id";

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

    /** Most learners one sync requests (LMS_PROGRESS_MAX_LEARNERS, at most 200); the rest wait for the next sync. */
    public static function maxLearners(): int
    {
        return max(1, min(self::HARD_MAX_LEARNERS, (int) Config::get('app.lms.progress_max_learners', self::HARD_MAX_LEARNERS)));
    }

    /** Longest a sync may run (LMS_PROGRESS_TIME_LIMIT_SECONDS, at most 240). */
    public static function timeLimitSeconds(): int
    {
        return max(5, min(self::HARD_MAX_SECONDS, (int) Config::get('app.lms.progress_time_limit_seconds', self::HARD_MAX_SECONDS)));
    }

    /** The longest one read can take with its retries; a read starts only if this much time is left. */
    private static function worstReadNs(): int
    {
        return (self::attempts() * (self::timeoutSeconds() + 1) * 1000 + (self::attempts() - 1) * self::retryDelayMs()) * 1_000_000;
    }

    private static function lockSeconds(): int
    {
        return self::timeLimitSeconds() + 60;
    }

    /** Stage L7 (D10): the Moodle user ID of a link, decrypted in memory; null if it can't be decrypted. */
    private static function moodleUser(?string $enc): ?int
    {
        $plain = $enc !== null ? LmsCrypto::decrypt($enc) : null;
        return $plain !== null && preg_match('/^\d{1,10}$/', $plain) === 1 && (int) $plain >= 1 ? (int) $plain : null;
    }

    private static function retentionDays(): int
    {
        return max(30, min(1825, (int) (DB::value('SELECT retention_days FROM lms_moodle_progress_settings WHERE id = 1') ?? 365)));
    }

    private static function iso(?string $at): ?string
    {
        return $at ? AuthService::iso($at) : null;
    }

    private static function id(mixed $v): ?int
    {
        $n = is_int($v) ? $v : (is_string($v) && preg_match('/^\d{1,18}$/', trim($v)) ? (int) trim($v) : null);
        return $n !== null && $n >= 1 ? $n : null;
    }

    /**
     * Whether a sync may run now: Course enrolment capability usable, connection test passing and fresh, and the
     * token's last test listing every function a sync calls.
     * @return array{0: bool, 1: ?string, 2: ?string} [ok, reason, code]
     */
    private static function gate(): array
    {
        [$ok, $why] = Moodle::canUse(self::CAPABILITY);
        if (!$ok) {
            return [false, (string) $why, 'capability_unusable'];
        }
        $ct = Moodle::connectionTest();
        if (!$ct['ok'] || !$ct['fresh']) {
            return [false, $ct['ok'] ? 'The last passing Moodle connection test is more than ' . Moodle::TEST_VALID_HOURS . ' hours old. Test the connection again first.' : 'The last Moodle connection test did not pass. Run a successful connection test first.', 'connection_test'];
        }
        $missing = array_values(array_diff(Progress::REQUIRED_FUNCTIONS, Moodle::testedFunctions(self::CAPABILITY)));
        if ($missing !== []) {
            return [false, 'The Progress tracking token cannot call ' . implode(', ', $missing) . " (according to its last test). Ask the TST LMS administrator to add it to the token's web service, then test the capability again.", 'functions_missing'];
        }
        return [true, null, null];
    }

    // ================================================================== GET

    /**
     * GET /api/lms/moodle/progress?state= — Super Admin. The stored Moodle progress, the learner links, the last syncs
     * and the access history. Every call is recorded (who viewed; counts only, no learner data).
     */
    public static function view(Request $request, bool $audit = true): array
    {
        $filter = $request->query('state');
        $filter = is_string($filter) && $filter !== '' ? $filter : null;
        if ($filter !== null && !in_array($filter, Progress::STATES, true)) {
            throw HttpException::validation(['state' => 'Unknown state.'], 'Unknown state.');
        }
        [$canSync, $why, $code] = self::gate();
        $running = DB::first('SELECT id, started_at, lock_expires_at FROM lms_moodle_progress_syncs WHERE running_slot = 1');
        $runningNow = $running !== null && strtotime((string) $running['lock_expires_at'] . ' UTC') >= time();
        $counts = array_fill_keys(Progress::STATES, 0);
        foreach (DB::all('SELECT g.state, COUNT(*) AS n FROM lms_moodle_progress g WHERE ' . self::IN_SCOPE . ' GROUP BY g.state') as $c) {
            $counts[$c['state']] = (int) $c['n'];
        }
        $scopeTotal = (int) DB::value("SELECT COUNT(*) FROM (SELECT DISTINCT e.student_id, e.course_id FROM enrollments e
                                        JOIN lms_moodle_course_map m ON m.platform_course_id = e.course_id WHERE e.status IN ('active', 'completed')) x");
        $rows = DB::all('SELECT g.*, s.student_code, s.full_name AS student_name, c.code AS course_code, c.title AS course_title,
                                e.enrollment_code, l.moodle_user_enc, m.status AS mapping_status, mc.fullname AS moodle_course_name
                           FROM lms_moodle_progress g
                           JOIN students s ON s.id = g.student_id
                           JOIN courses c ON c.id = g.platform_course_id
                           LEFT JOIN enrollments e ON e.id = g.enrollment_id
                           LEFT JOIN lms_moodle_learner_links l ON l.id = g.link_id
                           LEFT JOIN lms_moodle_course_map m ON m.id = g.mapping_id
                           LEFT JOIN lms_moodle_courses mc ON mc.moodle_course_id = g.moodle_course_id
                          WHERE ' . self::IN_SCOPE . ($filter !== null ? ' AND g.state = ?' : '') . '
                          ORDER BY s.student_code, c.code LIMIT 500', $filter !== null ? [$filter] : []);
        if ($audit) {
            // Who looked, and how much: counts and the filter only, never learner data.
            ActivityLogger::log($request, 'lms.moodle_progress_viewed', 'Viewed Moodle learner progress (' . count($rows) . ' rows' . ($filter !== null ? ", state {$filter}" : '') . ')', null, ['rows' => count($rows), 'filter' => $filter]);
        }
        $last = DB::first("SELECT * FROM lms_moodle_progress_syncs WHERE status <> 'running' ORDER BY id DESC LIMIT 1");
        $success = DB::first("SELECT * FROM lms_moodle_progress_syncs WHERE status = 'succeeded' ORDER BY id DESC LIMIT 1");
        $settings = DB::first('SELECT p.retention_days, p.set_at, u.full_name AS set_by FROM lms_moodle_progress_settings p LEFT JOIN users u ON u.id = p.set_by WHERE p.id = 1') ?? [];
        $ctx = Moodle::reportingContext(self::CAPABILITY);
        return [
            'source' => ['label' => self::SOURCE_LABEL, 'siteUrl' => $ctx['baseUrl'], 'siteName' => $ctx['siteName'], 'siteRelease' => $ctx['siteRelease']],
            'integrationAllowed' => Moodle::integrationAllowed(),
            'capability' => ['key' => self::CAPABILITY, 'enabled' => $ctx['enabled'], 'lastTest' => $ctx['lastTest'], 'functions' => Progress::REQUIRED_FUNCTIONS],
            'connectionTest' => Moodle::connectionTest(),
            'canSync' => $canSync && !$runningNow,
            'cannotSyncReason' => $runningNow ? 'A Moodle progress sync is running. Wait for it to finish.' : $why,
            'cannotSyncCode' => $runningNow ? 'sync_running' : $code,
            'running' => $runningNow ? ['id' => (int) $running['id'], 'startedAt' => self::iso($running['started_at'])] : null,
            'maxLearners' => self::maxLearners(),
            'limits' => ['maxLearners' => self::maxLearners(), 'timeLimitSeconds' => self::timeLimitSeconds(), 'hardMaxLearners' => self::HARD_MAX_LEARNERS, 'hardMaxSeconds' => self::HARD_MAX_SECONDS],
            'counts' => $counts,
            'scope' => ['total' => $scopeTotal, 'stored' => array_sum($counts)],
            'filter' => $filter,
            'rows' => array_map(static fn (array $r): array => self::rowView($r), $rows),
            'lastSync' => $last !== null ? self::syncView($last) : null,
            'lastSuccessfulSync' => $success !== null ? self::syncView($success) : null,
            'history' => array_map(static fn (array $r): array => self::syncView($r), DB::all("SELECT * FROM lms_moodle_progress_syncs WHERE status <> 'running' ORDER BY id DESC LIMIT 10")),
            'links' => array_map(static fn (array $l): array => [
                'id' => (int) $l['id'],
                'learner' => ['id' => (int) $l['student_id'], 'code' => $l['student_code'], 'name' => $l['full_name']],
                // Stage L7 (D10): stored encrypted; decrypted for the Super Admin only. null = can't be decrypted.
                'moodleUserId' => self::moodleUser($l['moodle_user_enc']),
                'verifyState' => $l['verify_state'], 'verifyMessage' => $l['verify_message'],
                'verifiedAt' => self::iso($l['verified_at']), 'checkedAt' => self::iso($l['checked_at']),
                'createdBy' => $l['created_by_name'], 'createdAt' => self::iso($l['created_at']),
            ], DB::all('SELECT l.*, s.student_code, s.full_name, u.full_name AS created_by_name FROM lms_moodle_learner_links l
                          JOIN students s ON s.id = l.student_id LEFT JOIN users u ON u.id = l.created_by ORDER BY s.student_code LIMIT 500')),
            // Learners with an in-scope platform enrolment and no link yet (for the link form).
            'unlinkedLearners' => array_map(static fn (array $s): array => ['id' => (int) $s['id'], 'code' => $s['student_code'], 'name' => $s['full_name']],
                DB::all("SELECT DISTINCT s.id, s.student_code, s.full_name FROM students s
                           JOIN enrollments e ON e.student_id = s.id AND e.status IN ('active', 'completed')
                           JOIN lms_moodle_course_map m ON m.platform_course_id = e.course_id
                          WHERE NOT EXISTS (SELECT 1 FROM lms_moodle_learner_links l WHERE l.student_id = s.id)
                          ORDER BY s.student_code LIMIT 300")),
            'retention' => ['days' => (int) ($settings['retention_days'] ?? 365), 'setAt' => self::iso($settings['set_at'] ?? null), 'setBy' => $settings['set_by'] ?? null, 'min' => 30, 'max' => 1825],
            'access' => array_map(static fn (array $a): array => ['action' => $a['action'], 'description' => $a['description'], 'actor' => $a['actor_name'], 'at' => self::iso($a['created_at'])],
                DB::all("SELECT a.action, a.description, a.created_at, u.full_name AS actor_name FROM user_activity_logs a LEFT JOIN users u ON u.id = a.user_id
                          WHERE a.action LIKE 'lms.moodle\\_progress%' ORDER BY a.id DESC LIMIT 10")),
        ];
    }

    private static function rowView(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'learner' => ['id' => (int) $r['student_id'], 'code' => $r['student_code'], 'name' => $r['student_name']],
            'enrollment' => $r['enrollment_id'] !== null ? ['id' => (int) $r['enrollment_id'], 'code' => $r['enrollment_code']] : null,
            'course' => ['id' => (int) $r['platform_course_id'], 'code' => $r['course_code'], 'title' => $r['course_title']],
            'moodleCourse' => $r['moodle_course_id'] !== null ? ['id' => (int) $r['moodle_course_id'], 'name' => $r['moodle_course_name']] : null,
            'mappingStatus' => $r['mapping_status'],
            'moodleUserId' => self::moodleUser($r['moodle_user_enc'] ?? null),
            'state' => $r['state'],
            'confirmed' => in_array($r['state'], ['complete', 'incomplete'], true),
            'reason' => $r['reason'],
            'message' => $r['message'],
            'percentage' => $r['percentage'] !== null ? (float) $r['percentage'] : null,
            // Moodle's web services provide no course completion date.
            'completionDate' => null,
            'stateAt' => self::iso($r['state_at']),
            'lastError' => $r['last_error'],
            'lastErrorAt' => self::iso($r['last_error_at']),
            'checkedAt' => self::iso($r['checked_at']),
        ];
    }

    private static function syncView(array $r): array
    {
        return [
            'id' => (int) $r['id'], 'status' => $r['status'], 'source' => $r['source'],
            'startedAt' => self::iso($r['started_at']), 'finishedAt' => self::iso($r['finished_at']),
            'durationMs' => $r['duration_ms'] !== null ? (int) $r['duration_ms'] : null,
            'siteRelease' => $r['site_release'],
            'rows' => ['total' => (int) $r['rows_total'], 'read' => (int) $r['rows_read'], 'failed' => (int) $r['rows_failed'], 'remaining' => (int) $r['rows_remaining']],
            'learnersRead' => (int) $r['learners_read'],
            'counts' => ['complete' => (int) $r['count_complete'], 'incomplete' => (int) $r['count_incomplete'], 'unavailable' => (int) $r['count_unavailable'], 'unknown' => (int) $r['count_unknown']],
            'requests' => (int) $r['requests'], 'retries' => (int) $r['retries'],
            'message' => $r['message'], 'errorcode' => $r['lms_errorcode'],
        ];
    }

    // ================================================================== settings & links (no Moodle traffic)

    /** PUT /api/lms/moodle/progress/settings {retentionDays} — Super Admin. How long progress rows and syncs are kept. */
    public static function saveSettings(Request $request): array
    {
        $v = $request->input('retentionDays');
        $days = is_int($v) ? $v : (is_string($v) && ctype_digit(trim($v)) ? (int) trim($v) : null);
        if ($days === null || $days < 30 || $days > 1825) {
            throw HttpException::validation(['retentionDays' => 'Enter a number of days from 30 to 1825.'], 'Enter a number of days from 30 to 1825.');
        }
        $actor = $request->userId() ?: null;
        DB::query('UPDATE lms_moodle_progress_settings SET retention_days = ?, set_by = ?, set_at = ? WHERE id = 1', [$days, $actor, DB::now()]);
        ActivityLogger::log($request, 'lms.moodle_progress_settings_updated', "Set Moodle progress retention to {$days} days", null, ['retentionDays' => $days]);
        Moodle::logSync('progress_settings', self::CAPABILITY, 'ok', "Progress retention set to {$days} days.", $actor);
        return self::view($request, false);
    }

    /**
     * POST /api/lms/moodle/progress/links {studentId, moodleUserId} — Super Admin. Links a platform learner to an EXISTING
     * Moodle user ID. Nothing is sent to Moodle now: the next sync verifies the account before any progress is read.
     */
    public static function createLink(Request $request): array
    {
        $sid = self::id($request->input('studentId'));
        $uid = self::id($request->input('moodleUserId'));
        $errors = [];
        if ($sid === null) {
            $errors['studentId'] = 'Choose the platform learner.';
        }
        if ($uid === null || $uid > 4294967295) {
            $errors['moodleUserId'] = "Enter the learner's existing Moodle user ID (a whole number from 1), as shown in Moodle.";
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $hash = LmsCrypto::lookupHash(self::LINK_HASH, (string) $uid);
        if ($hash === null) {
            throw HttpException::validation(['moodleUserId' => "The server has no LMS_ENCRYPTION_KEY yet, so a Moodle user ID can't be stored safely."], "The server has no LMS_ENCRYPTION_KEY yet, so a Moodle user ID can't be stored safely.");
        }
        if (DB::value('SELECT id FROM students WHERE id = ?', [$sid]) === null) {
            throw HttpException::validation(['studentId' => 'That platform learner does not exist.'], 'That platform learner does not exist.');
        }
        $actor = $request->userId() ?: null;
        $now = DB::now();
        try {
            DB::query("INSERT INTO lms_moodle_learner_links (student_id, moodle_user_enc, moodle_user_hash, verify_state, created_by, created_at, updated_at) VALUES (?, ?, ?, 'unverified', ?, ?, ?)",
                [$sid, LmsCrypto::encrypt((string) $uid), $hash, $actor, $now, $now]);
        } catch (\PDOException $e) {
            if ((string) $e->getCode() !== '23000') {
                throw $e;
            }
            $msg = DB::value('SELECT id FROM lms_moodle_learner_links WHERE student_id = ?', [$sid]) !== null
                ? 'This learner is already linked to a Moodle user. Remove that link first.'
                : 'That Moodle user ID is already linked to another platform learner.';
            throw new HttpException(409, $msg, null, 'link_exists');
        }
        $id = DB::lastId();
        ActivityLogger::log($request, 'lms.moodle_progress_link_created', "Linked a platform learner to a Moodle user ID (link #{$id})", null, ['linkId' => $id]);
        Moodle::logSync('progress_link', self::CAPABILITY, 'ok', "Learner link #{$id} created (unverified until the next sync).", $actor);
        return self::view($request, false);
    }

    /** DELETE /api/lms/moodle/progress/links/{id} — Super Admin. Removes the link and that learner's Moodle progress rows. */
    public static function deleteLink(Request $request, string $idParam): array
    {
        $id = self::id($idParam);
        $link = $id !== null ? DB::first('SELECT id, student_id FROM lms_moodle_learner_links WHERE id = ?', [$id]) : null;
        if ($link === null) {
            throw HttpException::notFound('That learner link does not exist.');
        }
        DB::transaction(static function () use ($link): void {
            DB::query('DELETE FROM lms_moodle_progress WHERE student_id = ?', [(int) $link['student_id']]);
            DB::query('DELETE FROM lms_moodle_learner_links WHERE id = ?', [(int) $link['id']]);
        });
        $actor = $request->userId() ?: null;
        ActivityLogger::log($request, 'lms.moodle_progress_link_deleted', "Removed Moodle learner link #{$id} and its progress rows", null, ['linkId' => $id]);
        Moodle::logSync('progress_link', self::CAPABILITY, 'ok', "Learner link #{$id} removed with its progress rows.", $actor);
        return self::view($request, false);
    }

    // ================================================================== POST sync

    /**
     * POST /api/lms/moodle/progress/sync — Super Admin. Reads Moodle progress (read-only) for linked learners in mapped
     * courses. 409 when the gate refuses (nothing sent) or while another sync runs.
     */
    public static function sync(Request $request): array
    {
        $actor = $request->userId() ?: null;
        [$ok, $why, $code] = self::gate();
        $client = null;
        $url = null;
        if ($ok) {
            [$client, $why, $url] = Moodle::clientFor(self::CAPABILITY, Progress::REQUIRED_FUNCTIONS);
            $code = $client === null ? 'capability_unusable' : null;
        }
        if ($client === null) {
            $msg = (string) $why . ' Nothing was sent to Moodle.';
            Moodle::logSync('progress_sync', self::CAPABILITY, 'skipped', $msg, $actor);
            ActivityLogger::log($request, 'lms.moodle_progress_sync', 'Moodle progress sync refused (' . $code . '): nothing was sent to Moodle', null, ['started' => false, 'code' => $code]);
            throw new HttpException(409, $msg, null, $code);
        }
        $syncId = self::acquire($actor, (string) $url);
        @set_time_limit(self::lockSeconds() + 30);
        ignore_user_abort(true);
        $t0 = hrtime(true);
        $result = null;
        try {
            $result = self::collect($client, $syncId, $t0);
        } catch (\Throwable $e) {
            error_log('Moodle progress sync ' . $syncId . ' stopped: ' . get_class($e));
            $result = self::stopped('The sync stopped on an unexpected error. Rows it had already read are saved; every other row keeps its previous result.');
        } finally {
            $ms = (int) round((hrtime(true) - $t0) / 1e6);
            self::finish($syncId, $result ?? self::stopped('The sync did not finish. Every row it did not reach keeps its previous result.'), $ms, Moodle::reportingContext(self::CAPABILITY)['siteRelease']);
        }
        Moodle::logSync('progress_sync', self::CAPABILITY, $result['status'] === 'succeeded' ? 'ok' : 'failed', $result['message'], $actor, 'moodle-progress-sync:' . $syncId, $result['httpStatus'], $result['errorcode'], $ms);
        ActivityLogger::log($request, 'lms.moodle_progress_sync', 'Synchronised Moodle learner progress — ' . $result['status'], null, ['syncId' => $syncId, 'status' => $result['status'], 'learnersRead' => $result['learnersRead'], 'rowsFailed' => $result['failed']]);
        self::purgeOld();
        return ['ok' => $result['status'] === 'succeeded', 'started' => true, 'status' => $result['status'], 'syncId' => $syncId, 'message' => $result['message'], 'progress' => self::view($request, false)];
    }

    private static function stopped(string $message): array
    {
        return ['status' => 'failed', 'read' => 0, 'failed' => 0, 'remaining' => 0, 'total' => 0, 'learnersRead' => 0, 'requests' => 0, 'retries' => 0, 'errorcode' => null, 'httpStatus' => null, 'message' => $message];
    }

    /** Takes the one running slot or answers 409. A sync whose lock expired (crashed) is closed as failed first. */
    private static function acquire(?int $actor, string $url): int
    {
        $now = DB::now();
        DB::query("UPDATE lms_moodle_progress_syncs SET status = 'failed', running_slot = NULL, finished_at = ?, message = ? WHERE running_slot = 1 AND lock_expires_at < ?",
            [$now, 'Abandoned: the sync did not finish before its lock expired. Rows it did not reach keep their previous results.', $now]);
        try {
            DB::query("INSERT INTO lms_moodle_progress_syncs (status, running_slot, started_at, lock_expires_at, actor_user_id, source, site_url) VALUES ('running', 1, ?, ?, ?, ?, ?)",
                [$now, gmdate('Y-m-d H:i:s', time() + self::lockSeconds()), $actor, self::SOURCE_LABEL, mb_substr($url, 0, 255)]);
        } catch (\PDOException $e) {
            if ((string) $e->getCode() !== '23000') {
                throw $e;
            }
            $r = DB::first('SELECT started_at FROM lms_moodle_progress_syncs WHERE running_slot = 1');
            Moodle::logSync('progress_sync', self::CAPABILITY, 'skipped', 'Not started: another Moodle progress sync is running.', $actor);
            throw new HttpException(409, 'A Moodle progress sync is already running (started ' . ($r ? (string) self::iso($r['started_at']) : 'just now') . '). Wait for it to finish, then try again.', null, 'sync_running');
        }
        return DB::lastId();
    }

    /**
     * One read with retries (a read with no answer, or HTTP 5xx, is tried again; a Moodle refusal never is).
     * @return array{ok: bool, answer: mixed, error: ?MoodleException}
     */
    private static function read(MoodleClient $client, string $fn, array $params, array &$stats): array
    {
        $attempt = 0;
        while (true) {
            $attempt++;
            try {
                $stats['requests']++;
                $answer = $client->call($fn, $params);
                $stats['httpStatus'] = $client->lastMeta()['httpStatus'] ?? $stats['httpStatus'];
                return ['ok' => true, 'answer' => $answer, 'error' => null];
            } catch (MoodleException $e) {
                $stats['httpStatus'] = $client->lastMeta()['httpStatus'] ?? $stats['httpStatus'];
                if ($attempt < self::attempts() && Progress::retryable($e)) {
                    $stats['retries']++;
                    usleep(self::retryDelayMs() * 1000);
                    continue;
                }
                $stats['errorcode'] ??= $e->errorcode;
                return ['ok' => false, 'answer' => null, 'error' => $e];
            }
        }
    }

    /** Reads and saves progress for every learner and course in scope (see the class comment). */
    private static function collect(MoodleClient $client, int $syncId, int $t0): array
    {
        // Stage L7 (D13): nothing is started that could end after the deadline.
        $deadline = $t0 + self::timeLimitSeconds() * 1_000_000_000 - self::worstReadNs();
        $now = DB::now();
        // Rows whose platform enrolment ended or whose course lost its mapping are no longer tracked.
        DB::query('DELETE g FROM lms_moodle_progress g WHERE NOT ' . self::IN_SCOPE);
        $rows = DB::all(self::SCOPE);
        $stats = ['requests' => 0, 'retries' => 0, 'errorcode' => null, 'httpStatus' => null];
        $read = 0;
        $failed = 0;
        $learnersRead = 0;
        $moodleAnswers = 0;
        $firstError = null;
        $byUser = [];
        foreach ($rows as $r) {
            $uid = $r['link_id'] !== null ? self::moodleUser($r['moodle_user_enc']) : null;
            $local = match (true) {
                $r['link_id'] === null => ['no_link', 'No Moodle user ID is linked to this learner, so progress cannot be matched. Link the learner first.'],
                $uid === null => ['link_unreadable', "The linked Moodle user ID can't be decrypted with the server's LMS_ENCRYPTION_KEY (was the key changed?). Remove the link and enter it again."],
                $r['mapping_status'] !== 'active' => ['not_mapped', 'The course mapping to Moodle is inactive, so progress is not read.'],
                $r['catalogue_present'] === null || (int) $r['catalogue_present'] !== 1 => ['mapping_unverified', 'The mapped Moodle course was not found at the last Moodle course refresh, so the mapping cannot be verified.'],
                default => null,
            };
            if ($local !== null) {
                self::saveState($r, $syncId, ['state' => 'unknown', 'reason' => $local[0], 'message' => $local[1], 'percentage' => null], $now);
                $read++;
                continue;
            }
            $byUser[$uid] ??= ['email' => $r['email'], 'linkId' => (int) $r['link_id'], 'rows' => []];
            $byUser[$uid]['rows'][] = $r;
        }
        $done = [];
        $stop = null;
        $learners = array_slice($byUser, 0, self::maxLearners(), true);
        foreach (array_chunk(array_keys($learners), Progress::IDENTITY_BATCH) as $ids) {
            if ($stop !== null) {
                break;
            }
            if (hrtime(true) > $deadline) {
                $stop = 'The sync reached its time limit (' . self::timeLimitSeconds() . ' s); the remaining learners were not requested.';
                break;
            }
            $emails = [];
            foreach ($ids as $uid) {
                $emails[$uid] = $learners[$uid]['email'];
            }
            $res = self::read($client, Progress::IDENTITY_FUNCTION, Progress::identityParams($ids), $stats);
            if (!$res['ok']) {
                $msg = 'The Moodle account could not be checked: ' . Progress::explain($res['error']);
                $firstError ??= $msg;
                foreach ($ids as $uid) {
                    foreach ($learners[$uid]['rows'] as $r) {
                        self::saveFailure($r, $syncId, 'request_failed', $msg, $now);
                        $failed++;
                    }
                    $done[$uid] = true;
                }
                if (Progress::stopsSync($res['error'])) {
                    $stop = $msg;
                }
                continue;
            }
            $moodleAnswers++;
            $identity = Progress::identities($res['answer'], $emails);
            unset($res); // the Moodle account details are never kept
            foreach ($ids as $uid) {
                if ($stop !== null) {
                    break;
                }
                $i = $identity[$uid];
                $msg = mb_substr($i['message'], 0, 255);
                DB::query('UPDATE lms_moodle_learner_links SET verify_state = ?, verify_message = ?, verified_at = ?, checked_at = ?, updated_at = ? WHERE id = ?',
                    [$i['ok'] ? 'verified' : 'failed', $msg, $i['ok'] ? $now : null, $now, $now, $learners[$uid]['linkId']]);
                $done[$uid] = true;
                if (!$i['ok']) {
                    foreach ($learners[$uid]['rows'] as $r) {
                        self::saveState($r, $syncId, ['state' => 'unknown', 'reason' => 'identity_unverified', 'message' => 'The Moodle account could not be verified: ' . $i['message'], 'percentage' => null], $now);
                        $read++;
                    }
                    continue;
                }
                if (hrtime(true) > $deadline) {
                    unset($done[$uid]);
                    $stop = 'The sync reached its time limit (' . self::timeLimitSeconds() . ' s); the remaining learners were not requested.';
                    break;
                }
                $res = self::read($client, Progress::FUNCTION, Progress::params($uid), $stats);
                if (!$res['ok']) {
                    $msg = 'Progress could not be read: ' . Progress::explain($res['error']);
                    $firstError ??= $msg;
                    foreach ($learners[$uid]['rows'] as $r) {
                        self::saveFailure($r, $syncId, 'request_failed', $msg, $now);
                        $failed++;
                    }
                    if (Progress::stopsSync($res['error'])) {
                        $stop = $msg;
                    }
                    continue;
                }
                $moodleAnswers++;
                $learnersRead++;
                foreach ($learners[$uid]['rows'] as $r) {
                    $a = Progress::assess($res['answer'], (int) $r['moodle_course_id']);
                    if (in_array($a['reason'], self::UNUSABLE, true)) {
                        $firstError ??= $a['message'];
                        self::saveFailure($r, $syncId, $a['reason'], $a['message'], $now);
                        $failed++;
                    } else {
                        self::saveState($r, $syncId, $a, $now);
                        $read++;
                    }
                }
                unset($res); // the course list itself is never kept
            }
        }
        $remaining = 0;
        foreach ($byUser as $uid => $u) {
            if (!isset($done[$uid])) {
                $remaining += count($u['rows']);
            }
        }
        $status = match (true) {
            $failed === 0 && $remaining === 0 => 'succeeded',
            $byUser !== [] && $moodleAnswers === 0 => 'failed',
            default => 'partial',
        };
        $keep = ' Rows that could not be read keep their previous result.';
        $message = match ($status) {
            'succeeded' => "Read Moodle progress for {$learnersRead} " . ($learnersRead === 1 ? 'learner' : 'learners') . " ({$read} " . ($read === 1 ? 'row' : 'rows') . ' updated).',
            'failed' => 'Moodle progress could not be read. ' . ($stop ?? $firstError ?? '') . $keep,
            default => "Read Moodle progress for {$learnersRead} " . ($learnersRead === 1 ? 'learner' : 'learners') . ". {$failed} " . ($failed === 1 ? 'row' : 'rows') . " could not be read, {$remaining} not reached"
                . ($stop === null && $remaining > 0 ? ' (at most ' . self::maxLearners() . ' learners per sync; run it again)' : '') . '.'
                . ($stop !== null ? " Stopped: {$stop}" : ($firstError !== null ? " {$firstError}" : '')) . $keep,
        };
        return ['status' => $status, 'read' => $read, 'failed' => $failed, 'remaining' => $remaining, 'total' => count($rows), 'learnersRead' => $learnersRead,
            'requests' => $stats['requests'], 'retries' => $stats['retries'], 'errorcode' => $stats['errorcode'], 'httpStatus' => $stats['httpStatus'], 'message' => mb_substr($message, 0, 255)];
    }

    /** Saves a state Moodle (or a local check) gave for one learner and course. Idempotent: one row per pair. */
    private static function saveState(array $r, int $syncId, array $a, string $now): void
    {
        DB::query('INSERT INTO lms_moodle_progress (student_id, platform_course_id, enrollment_id, link_id, mapping_id, moodle_course_id, state, reason, message, percentage, state_at, state_sync_id, last_error, last_error_at, checked_at, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
                   ON DUPLICATE KEY UPDATE enrollment_id = VALUES(enrollment_id), link_id = VALUES(link_id), mapping_id = VALUES(mapping_id), moodle_course_id = VALUES(moodle_course_id),
                       state = VALUES(state), reason = VALUES(reason), message = VALUES(message), percentage = VALUES(percentage), state_at = VALUES(state_at),
                       state_sync_id = VALUES(state_sync_id), last_error = NULL, last_error_at = NULL, checked_at = VALUES(checked_at)',
            [(int) $r['student_id'], (int) $r['platform_course_id'], (int) $r['enrollment_id'], $r['link_id'] !== null ? (int) $r['link_id'] : null, (int) $r['mapping_id'], (int) $r['moodle_course_id'],
             $a['state'], $a['reason'], mb_substr((string) $a['message'], 0, 255), $a['percentage'], $now, $syncId, $now, $now]);
    }

    /**
     * Records a failed read. The previous result stays (state, percentage, when Moodle reported it) when it belongs to
     * the same link and Moodle course; otherwise there is nothing valid to keep and the row becomes unknown.
     */
    private static function saveFailure(array $r, int $syncId, string $reason, string $message, string $now): void
    {
        $message = mb_substr($message, 0, 255);
        $same = $r['progress_id'] !== null && $r['prev_link_id'] !== null && (int) $r['prev_link_id'] === (int) $r['link_id']
            && $r['prev_moodle_course_id'] !== null && (int) $r['prev_moodle_course_id'] === (int) $r['moodle_course_id'];
        if ($same) {
            DB::query('UPDATE lms_moodle_progress SET enrollment_id = ?, mapping_id = ?, last_error = ?, last_error_at = ?, checked_at = ? WHERE id = ?',
                [(int) $r['enrollment_id'], (int) $r['mapping_id'], $message, $now, $now, (int) $r['progress_id']]);
            return;
        }
        self::saveState($r, $syncId, ['state' => 'unknown', 'reason' => $reason, 'message' => $message, 'percentage' => null], $now);
        DB::query('UPDATE lms_moodle_progress SET last_error = ?, last_error_at = ? WHERE student_id = ? AND platform_course_id = ?', [$message, $now, (int) $r['student_id'], (int) $r['platform_course_id']]);
    }

    private static function finish(int $syncId, array $result, int $ms, ?string $release): void
    {
        $counts = array_fill_keys(Progress::STATES, 0);
        foreach (DB::all('SELECT g.state, COUNT(*) AS n FROM lms_moodle_progress g WHERE ' . self::IN_SCOPE . ' GROUP BY g.state') as $c) {
            $counts[$c['state']] = (int) $c['n'];
        }
        DB::query("UPDATE lms_moodle_progress_syncs SET status = ?, running_slot = NULL, finished_at = ?, duration_ms = ?, site_release = ?, rows_total = ?, rows_read = ?, rows_failed = ?,
                   rows_remaining = ?, learners_read = ?, count_complete = ?, count_incomplete = ?, count_unavailable = ?, count_unknown = ?, requests = ?, retries = ?, message = ?, lms_errorcode = ?
                   WHERE id = ? AND status = 'running'",
            [$result['status'], DB::now(), $ms, $release ? mb_substr($release, 0, 100) : null, (int) $result['total'], (int) $result['read'], (int) $result['failed'],
             (int) $result['remaining'], (int) $result['learnersRead'], $counts['complete'], $counts['incomplete'], $counts['unavailable'], $counts['unknown'],
             min(65535, (int) $result['requests']), min(65535, (int) $result['retries']), mb_substr((string) $result['message'], 0, 255),
             $result['errorcode'] !== null ? mb_substr((string) $result['errorcode'], 0, 60) : null, $syncId]);
    }

    // ================================================================== retention (after each sync and database/lms-retention.php)

    /**
     * Retention chosen by the Super Admin (30–1825 days, default 365): progress rows not checked for that long, and
     * syncs older than that except the newest successful one. Learner links stay until the Super Admin removes them.
     * @return array{progress: int, syncs: int}
     */
    public static function purgeOld(): array
    {
        $before = gmdate('Y-m-d H:i:s', time() - self::retentionDays() * 86400);
        $keep = (int) (DB::value("SELECT MAX(id) FROM lms_moodle_progress_syncs WHERE status = 'succeeded'") ?? 0);
        return [
            'progress' => DB::query('DELETE FROM lms_moodle_progress WHERE checked_at < ?', [$before])->rowCount(),
            'syncs' => DB::query("DELETE FROM lms_moodle_progress_syncs WHERE status <> 'running' AND finished_at < ? AND id <> ?", [$before, $keep])->rowCount(),
        ];
    }
}
