<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Services\Lms\LmsOperationLedger as Ledger;
use App\Services\Lms\Moodle\MoodleClient;
use App\Services\Lms\Moodle\MoodleEnrolmentChecks as Checks;
use App\Services\Lms\Moodle\MoodleEnrolmentInspection as Inspect;
use App\Services\Lms\Moodle\MoodleException;
use App\Services\Lms\MoodleEnrolmentOwnership as Ownership;
use App\Services\MoodleCourseService as Courses;
use App\Services\MoodleIntegrationService as Moodle;

/**
 * Controlled Moodle enrolment execution (Stage L5, docs/architecture/PHASE_L5_IMPLEMENTATION_REPORT.md). Super Admin
 * only (routes /api/lms/moodle/enrolments*). Development implementation: the server switch
 * LMS_ENROLMENT_EXECUTION_ALLOWED is OFF by default and nothing here is connected to payments, orders, cron or the
 * learner registration system. It never creates a Moodle account, never unenrols, reactivates or changes an existing
 * enrolment, never touches enrolment dates, and never changes, refunds or cancels a platform order or enrolment.
 *
 * One request = one platform enrolment (learner + course, and its order if it was bought) -> one EXISTING Moodle user
 * + the mapped Moodle course, under one deterministic operation ID (MoodleEnrolmentOwnership::operationKey), shared
 * with lms_operations and the ownership table. Preparing the same inputs again returns the same request.
 *
 * Workflow: prepare (no Moodle traffic) -> validate (every mandatory check, below) -> execute (switch on; validated
 * again under a lock right before the single write) -> succeeded / failed / uncertain -> reconcile (uncertain only).
 *  - Checks: LMS traffic allowed; Course enrolment capability usable (switched on, passing capability test < 24 h,
 *    passing connection test); the general connection test passed < 24 h ago; the token's tested functions include
 *    every function used; the Moodle role ID is configured; learner, enrolment and order eligible; mapping active and
 *    still the request's Moodle course; no duplicate (other live request for the same Moodle user and course or the
 *    same platform enrolment, platform ownership, an earlier operation that succeeded or is unresolved); the Moodle
 *    course checked live; the Moodle account verified (exists, not suspended, email matches); the full enrolment
 *    inspection verified NOT_FOUND. Anything unavailable blocks; UNKNOWN is never NOT_FOUND. Moodle is read only
 *    when every local check passed.
 *  - Execute: one request, never retried. The claim (state submitting + live_pair UNIQUE + lms_operations row) is
 *    committed in a transaction BEFORE anything is sent. Moodle's confirmation + a read-back that sees an active
 *    enrolment -> succeeded, then ownership is recorded. A Moodle refusal (nothing applied) -> failed, retry allowed
 *    after a full re-validation. No reliable answer after sending (timeout, HTTP 5xx, unreadable answer, read-back not
 *    conclusive) -> uncertain: nothing more is sent until it is reconciled.
 *  - Reconcile (LMS_TIMEOUT_SECONDS + LMS_RECONCILE_DELAY_SECONDS after the attempt started, so a late write is
 *    seen): the full inspection again. EXISTING -> reconciled_enrolled (no
 *    ownership: not confirmed as created by the platform; never changed), unless Moodle had confirmed the request and
 *    the enrolment is active -> succeeded + ownership. Verified NOT_FOUND -> failed (may be validated and sent again).
 *    UNKNOWN -> stays uncertain.
 * Stage L7 (decision D7): sending is BLOCKED in this build, whatever the execution switch says. enrol_manual_enrol_users
 * would overwrite an enrolment made in Moodle between the last check and the write, and core Moodle has no "enrol only
 * if not enrolled" function; until an atomic TST LMS function is provided and verified (MoodleClient::
 * ATOMIC_ENROL_FUNCTION), execute() refuses with 409 atomic_function_required and nothing is sent. Prepare, validate
 * (read-only) and reconcile still work.
 * Logs and responses never carry a token, a Moodle answer body, or the learner's email address; lms_sync_log rows
 * name the request and Moodle course, never the Moodle user.
 */
final class MoodleEnrolmentService
{
    public const CAPABILITY = 'course_enrolment';
    public const STATES = ['pending', 'blocked', 'ready', 'submitting', 'succeeded', 'failed', 'uncertain', 'reconciled_enrolled'];
    public const LIVE = ['submitting', 'uncertain', 'succeeded', 'reconciled_enrolled'];
    /** States from which a request may be validated or sent (live_pair is NULL in all of them). */
    private const OPEN = ['pending', 'blocked', 'ready', 'failed'];
    private const LOCK = 'tst_moodle_enrolment_execution';

    // ================================================================== settings

    public static function executionAllowed(): bool
    {
        return Config::get('app.lms.enrolment_execution_allowed', false) === true;
    }

    /** Stage L7 (D7): whether a verified atomic enrol function exists. false in this build: sending is blocked. */
    public static function atomicAvailable(): bool
    {
        return MoodleClient::ATOMIC_ENROL_FUNCTION !== null;
    }

    public const ATOMIC_BLOCKED = "Sending is blocked (decision D7): core Moodle's enrol function would overwrite an enrolment made in Moodle meanwhile, and no atomic \"enrol only if not enrolled\" TST LMS function is available yet. Nothing is sent to Moodle until one is provided and verified on staging.";

    private static function reconcileDelay(): int
    {
        return max(0, min(3600, (int) Config::get('app.lms.reconcile_delay_seconds', 120)));
    }

    /**
     * Seconds after the claim before an uncertain attempt may be checked: a late Moodle write can still arrive until the
     * request's own timeout (LMS_TIMEOUT_SECONDS) has passed, and LMS_RECONCILE_DELAY_SECONDS counts from then.
     */
    private static function settleSeconds(): int
    {
        return max(2, (int) Config::get('app.lms.timeout_seconds', 10)) + self::reconcileDelay();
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

    private static function roleId(): ?int
    {
        $v = DB::value('SELECT role_id FROM lms_moodle_enrolment_settings WHERE id = 1');
        return $v !== null ? (int) $v : null;
    }

    private static function pairOf(array $r): string
    {
        return (int) $r['moodle_user_id'] . ':' . (int) $r['moodle_course_id'];
    }

    private static function stale(array $r): bool
    {
        return $r['state'] === 'submitting' && $r['last_attempt_at'] !== null
            && strtotime($r['last_attempt_at'] . ' UTC') < time() - Ledger::STALE_MINUTES * 60;
    }

    // ================================================================== views

    private const SELECT = 'SELECT r.*, s.student_code, s.full_name AS student_name, e.enrollment_code, e.status AS enrollment_status,
            o.order_number, c.code AS course_code, c.title AS course_title, m.status AS mapping_status,
            pu.full_name AS prepared_by_name, au.full_name AS attempt_by_name, ru.full_name AS reconciled_by_name
       FROM lms_moodle_enrolment_requests r
       JOIN students s ON s.id = r.student_id
       JOIN enrollments e ON e.id = r.enrollment_id
       JOIN courses c ON c.id = r.platform_course_id
       LEFT JOIN orders o ON o.id = r.order_id
       LEFT JOIN lms_moodle_course_map m ON m.id = r.mapping_id
       LEFT JOIN users pu ON pu.id = r.prepared_by
       LEFT JOIN users au ON au.id = r.last_attempt_by
       LEFT JOIN users ru ON ru.id = r.reconciled_by';

    private static function row(int $id): array
    {
        $r = DB::first(self::SELECT . ' WHERE r.id = ?', [$id]);
        if ($r === null) {
            throw HttpException::notFound('That enrolment request does not exist.');
        }
        return $r;
    }

    /** @return array<string, mixed> */
    private static function requestView(array $r, bool $withEvents = true): array
    {
        $stale = self::stale($r);
        $reconcilable = $r['state'] === 'uncertain' || $stale;
        $after = $r['last_attempt_at'] !== null ? strtotime($r['last_attempt_at'] . ' UTC') + self::settleSeconds() : null;
        $checks = $r['last_checks'] !== null ? json_decode((string) $r['last_checks'], true) : null;
        $events = $withEvents ? array_map(static fn (array $e): array => [
            'action' => $e['action'], 'stateAfter' => $e['state_after'], 'message' => $e['message'],
            'actor' => $e['actor_name'], 'at' => self::iso($e['created_at']),
        ], DB::all('SELECT ev.*, u.full_name AS actor_name FROM lms_moodle_enrolment_request_events ev LEFT JOIN users u ON u.id = ev.actor_user_id
                    WHERE ev.request_id = ? ORDER BY ev.id', [(int) $r['id']])) : null;
        return [
            'id' => (int) $r['id'],
            'operationId' => $r['operation_key'],
            'state' => $r['state'],
            'stale' => $stale,
            'learner' => ['id' => (int) $r['student_id'], 'code' => $r['student_code'], 'name' => $r['student_name']],
            'enrollment' => ['id' => (int) $r['enrollment_id'], 'code' => $r['enrollment_code'], 'status' => $r['enrollment_status']],
            'order' => $r['order_id'] !== null ? ['id' => (int) $r['order_id'], 'number' => $r['order_number']] : null,
            'course' => ['id' => (int) $r['platform_course_id'], 'code' => $r['course_code'], 'title' => $r['course_title']],
            'mapping' => $r['mapping_id'] !== null ? ['id' => (int) $r['mapping_id'], 'status' => $r['mapping_status']] : null,
            'moodleUserId' => (int) $r['moodle_user_id'],
            'moodleCourseId' => (int) $r['moodle_course_id'],
            'attempts' => (int) $r['attempts'],
            'checks' => is_array($checks) ? $checks : [],
            'message' => $r['last_message'],
            'ownershipId' => $r['ownership_id'] !== null ? (int) $r['ownership_id'] : null,
            'preparedAt' => self::iso($r['prepared_at']), 'preparedBy' => $r['prepared_by_name'],
            'validatedAt' => self::iso($r['validated_at']),
            'lastAttemptAt' => self::iso($r['last_attempt_at']), 'lastAttemptBy' => $r['attempt_by_name'],
            'moodleConfirmedAt' => self::iso($r['moodle_confirmed_at']),
            'completedAt' => self::iso($r['completed_at']),
            'reconciledAt' => self::iso($r['reconciled_at']), 'reconciledBy' => $r['reconciled_by_name'],
            'updatedAt' => self::iso($r['updated_at']),
            'canValidate' => in_array($r['state'], self::OPEN, true),
            'canExecute' => in_array($r['state'], self::OPEN, true) && self::executionAllowed() && self::atomicAvailable(),
            'canReconcile' => $reconcilable,
            'reconcileAfter' => $reconcilable && $after !== null ? AuthService::iso(gmdate('Y-m-d H:i:s', $after)) : null,
            'events' => $events,
        ];
    }

    /** GET /api/lms/moodle/enrolments?state= — Super Admin. Status, settings, platform enrolments to prepare, requests. */
    public static function view(Request $request): array
    {
        $filter = $request->query('state');
        if ($filter !== null && $filter !== '' && $filter !== 'attention' && !in_array($filter, self::STATES, true)) {
            throw HttpException::validation(['state' => 'Unknown state.'], 'Unknown state.');
        }
        [$usable, $why] = Moodle::canUse(self::CAPABILITY);
        $settings = DB::first('SELECT s.role_id, s.role_set_at, u.full_name AS set_by FROM lms_moodle_enrolment_settings s LEFT JOIN users u ON u.id = s.role_set_by WHERE s.id = 1') ?? [];
        $counts = array_fill_keys(self::STATES, 0);
        foreach (DB::all('SELECT state, COUNT(*) AS n FROM lms_moodle_enrolment_requests GROUP BY state') as $c) {
            $counts[$c['state']] = (int) $c['n'];
        }
        $where = '';
        $params = [];
        if ($filter === 'attention') {
            $where = " WHERE r.state IN ('uncertain', 'submitting')";
        } elseif ($filter !== null && $filter !== '') {
            $where = ' WHERE r.state = ?';
            $params[] = $filter;
        }
        $rows = DB::all(self::SELECT . $where . ' ORDER BY r.updated_at DESC, r.id DESC LIMIT 200', $params);
        // Active platform enrolments whose course is actively mapped to a Moodle course (candidates to prepare).
        $candidates = array_map(static fn (array $e): array => [
            'enrollmentId' => (int) $e['id'], 'enrollmentCode' => $e['enrollment_code'],
            'learner' => ['id' => (int) $e['student_id'], 'code' => $e['student_code'], 'name' => $e['full_name']],
            'course' => ['id' => (int) $e['course_id'], 'code' => $e['code'], 'title' => $e['title']],
            'moodleCourseId' => (int) $e['moodle_course_id'],
            'order' => $e['order_id'] !== null ? ['id' => (int) $e['order_id'], 'number' => $e['order_number'], 'status' => $e['order_status'], 'paymentStatus' => $e['payment_status']] : null,
            'liveRequestId' => $e['live_request_id'] !== null ? (int) $e['live_request_id'] : null,
        ], DB::all("SELECT e.id, e.enrollment_code, e.student_id, e.course_id, s.student_code, s.full_name, c.code, c.title, m.moodle_course_id,
                           o.id AS order_id, o.order_number, o.status AS order_status, o.payment_status,
                           (SELECT MAX(r.id) FROM lms_moodle_enrolment_requests r WHERE r.enrollment_id = e.id AND r.state IN ('submitting', 'uncertain', 'succeeded', 'reconciled_enrolled')) AS live_request_id
                      FROM enrollments e
                      JOIN students s ON s.id = e.student_id
                      JOIN courses c ON c.id = e.course_id
                      JOIN lms_moodle_course_map m ON m.platform_course_id = e.course_id AND m.status = 'active'
                      LEFT JOIN order_items oi ON oi.id = e.order_item_id
                      LEFT JOIN orders o ON o.id = oi.order_id
                     WHERE e.status = 'active'
                     ORDER BY e.enrolled_at DESC, e.id DESC LIMIT 300"));
        return [
            'execution' => ['allowed' => self::executionAllowed(), 'setting' => 'LMS_ENROLMENT_EXECUTION_ALLOWED',
                // Stage L7 (D7): sending also needs a verified atomic enrol function; none is available.
                'atomicAvailable' => self::atomicAvailable(), 'atomicMessage' => self::atomicAvailable() ? null : self::ATOMIC_BLOCKED,
                'canSend' => self::executionAllowed() && self::atomicAvailable()],
            'integrationAllowed' => Moodle::integrationAllowed(),
            'capability' => ['usable' => $usable, 'message' => $usable ? null : $why],
            'connectionTest' => Moodle::connectionTest(),
            'role' => ['id' => isset($settings['role_id']) ? (int) $settings['role_id'] : null, 'setAt' => self::iso($settings['role_set_at'] ?? null), 'setBy' => $settings['set_by'] ?? null],
            'reconcileDelaySeconds' => self::reconcileDelay(),
            'counts' => $counts,
            'filter' => $filter !== '' ? $filter : null,
            'requests' => array_map(static fn (array $r): array => self::requestView($r), $rows),
            'candidates' => $candidates,
        ];
    }

    // ================================================================== settings

    /** PUT /api/lms/moodle/enrolments/settings {roleId: int|null} — Super Admin. The Moodle role to assign (never assumed). */
    public static function saveSettings(Request $request): array
    {
        $raw = $request->input('roleId');
        $role = $raw === null ? null : self::id($raw);
        if ($raw !== null && ($role === null || $role > 4294967295)) {
            throw HttpException::validation(['roleId' => 'Enter the Moodle role ID (a whole number from 1), as given by the TST LMS administrator.'], 'Enter the Moodle role ID (a whole number from 1).');
        }
        $actor = $request->userId() ?: null;
        DB::query('UPDATE lms_moodle_enrolment_settings SET role_id = ?, role_set_by = ?, role_set_at = ? WHERE id = 1', [$role, $role !== null ? $actor : null, $role !== null ? DB::now() : null]);
        ActivityLogger::log($request, 'lms.moodle_enrolment_settings_updated', $role !== null ? "Set the Moodle enrolment role ID to {$role}" : 'Cleared the Moodle enrolment role ID', null, ['roleId' => $role]);
        Moodle::logSync('enrolment_settings', self::CAPABILITY, 'ok', $role !== null ? "Enrolment role ID set to {$role}." : 'Enrolment role ID cleared.', $actor);
        return self::view($request);
    }

    // ================================================================== prepare

    /** POST /api/lms/moodle/enrolments {enrollmentId, moodleUserId} — Super Admin. Records the request; no Moodle traffic. */
    public static function prepare(Request $request): array
    {
        $eid = self::id($request->input('enrollmentId'));
        $uid = self::id($request->input('moodleUserId'));
        $errors = [];
        if ($eid === null) {
            $errors['enrollmentId'] = 'Choose a platform enrolment.';
        }
        if ($uid === null) {
            $errors['moodleUserId'] = "Enter the learner's existing Moodle user ID (a whole number from 1).";
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $e = DB::first('SELECT e.id, e.student_id, e.course_id, e.order_item_id, oi.order_id FROM enrollments e LEFT JOIN order_items oi ON oi.id = e.order_item_id WHERE e.id = ?', [$eid]);
        if ($e === null) {
            throw HttpException::validation(['enrollmentId' => 'That platform enrolment does not exist.'], 'That platform enrolment does not exist.');
        }
        $map = DB::first("SELECT id, moodle_course_id FROM lms_moodle_course_map WHERE platform_course_id = ? AND status = 'active'", [(int) $e['course_id']]);
        if ($map === null) {
            $msg = "This enrolment's course has no active Moodle course mapping. Map it under LMS -> Moodle courses first.";
            throw new HttpException(422, $msg, ['enrollmentId' => $msg], 'not_mapped');
        }
        $cid = (int) $map['moodle_course_id'];
        $orderId = $e['order_id'] !== null ? (int) $e['order_id'] : null;
        $key = Ownership::operationKey($uid, $cid, $eid, $orderId);
        $existing = DB::value('SELECT id FROM lms_moodle_enrolment_requests WHERE operation_key = ?', [$key]);
        if ($existing !== null) {
            return ['created' => false, 'request' => self::requestView(self::row((int) $existing))];
        }
        $actor = $request->userId() ?: null;
        $now = DB::now();
        try {
            $id = DB::transaction(static function () use ($key, $e, $eid, $orderId, $map, $uid, $cid, $actor, $now): int {
                DB::query("INSERT INTO lms_moodle_enrolment_requests (operation_key, student_id, enrollment_id, order_id, platform_course_id, mapping_id, moodle_user_id, moodle_course_id, state, prepared_by, prepared_at, updated_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)",
                    [$key, (int) $e['student_id'], $eid, $orderId, (int) $e['course_id'], (int) $map['id'], $uid, $cid, $actor, $now, $now]);
                $id = DB::lastId();
                self::event($id, 'prepared', 'pending', 'Prepared. Nothing was sent to Moodle.', $actor);
                return $id;
            });
        } catch (\PDOException $ex) {
            if ((string) $ex->getCode() !== '23000') {
                throw $ex;
            }
            $id = (int) DB::value('SELECT id FROM lms_moodle_enrolment_requests WHERE operation_key = ?', [$key]);
            return ['created' => false, 'request' => self::requestView(self::row($id))];
        }
        ActivityLogger::log($request, 'lms.moodle_enrolment_prepared', "Prepared Moodle enrolment request #{$id} (Moodle course {$cid})", null, ['requestId' => $id, 'moodleCourseId' => $cid]);
        return ['created' => true, 'request' => self::requestView(self::row($id))];
    }

    // ================================================================== checks

    private static function event(int $requestId, string $action, string $stateAfter, ?string $message, ?int $actor): void
    {
        DB::query('INSERT INTO lms_moodle_enrolment_request_events (request_id, action, state_after, message, actor_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [$requestId, $action, $stateAfter, $message !== null ? mb_substr($message, 0, 255) : null, $actor, DB::now()]);
    }

    /**
     * Every mandatory pre-enrolment check for one request. Moodle is read only once every local check passed.
     * @return array{ready: bool, checks: list<array<string, mixed>>, blocking: list<array<string, mixed>>, message: string}
     */
    private static function evaluate(array $r, ?int $actor): array
    {
        $uid = (int) $r['moodle_user_id'];
        $cid = (int) $r['moodle_course_id'];
        $checks = [];
        $add = static function (string $id, string $label, bool $ok, string $message) use (&$checks): void {
            $checks[] = Checks::check($id, $label, $ok ? 'pass' : 'fail', $message);
        };

        $add('global', 'LMS integration (server switch)', Moodle::integrationAllowed(), Moodle::integrationAllowed() ? 'LMS_INTEGRATION_ALLOWED is on.' : 'LMS_INTEGRATION_ALLOWED is off: nothing can be sent to Moodle.');
        [$usable, $why] = Moodle::canUse(self::CAPABILITY);
        $add('capability', 'Course enrolment capability', $usable, $usable ? 'Switched on, with a passing capability test less than ' . Moodle::TEST_VALID_HOURS . ' hours old.' : (string) $why);
        $ct = Moodle::connectionTest();
        $add('connection_test', 'Moodle connection test', $ct['ok'] && $ct['fresh'], $ct['ok'] && $ct['fresh'] ? 'Passed less than ' . Moodle::TEST_VALID_HOURS . ' hours ago.'
            : ($ct['at'] === null ? 'The connection has not been tested.' : ($ct['ok'] ? 'The last passing test is more than ' . Moodle::TEST_VALID_HOURS . ' hours old: test the connection again.' : 'The last connection test did not pass.')));
        $missing = array_values(array_diff(Checks::REQUIRED_FUNCTIONS, Moodle::testedFunctions(self::CAPABILITY)));
        $add('functions', 'Moodle functions', $missing === [], $missing === [] ? 'The token passed its test with every function used.'
            : 'The Course enrolment token cannot call ' . implode(', ', $missing) . " (according to its last test). Ask the TST LMS administrator to add it to the token's web service, then test the capability again.");
        $role = self::roleId();
        $add('role', 'Moodle role', $role !== null, $role !== null ? "Role ID {$role} (set by the Super Admin)." : 'The Moodle role ID to assign is not set. Ask the TST LMS administrator for the Student role ID.');

        $student = DB::first('SELECT status, email FROM students WHERE id = ?', [(int) $r['student_id']]);
        $enrollment = DB::first('SELECT student_id, course_id, status, source, order_item_id FROM enrollments WHERE id = ?', [(int) $r['enrollment_id']]);
        $order = $r['order_id'] !== null ? DB::first('SELECT student_id, status, payment_status, order_number FROM orders WHERE id = ?', [(int) $r['order_id']]) : null;
        $itemOrder = $enrollment !== null && $enrollment['order_item_id'] !== null ? DB::value('SELECT order_id FROM order_items WHERE id = ?', [(int) $enrollment['order_item_id']]) : null;
        if ($student === null || $enrollment === null || (int) $enrollment['student_id'] !== (int) $r['student_id'] || (int) $enrollment['course_id'] !== (int) $r['platform_course_id']
            || ($itemOrder !== null ? (int) $itemOrder : null) !== ($r['order_id'] !== null ? (int) $r['order_id'] : null)) {
            $add('eligibility', 'Platform learner, enrolment and order', false, 'The platform learner, enrolment or order changed since this request was prepared. Prepare a new request.');
        } else {
            $el = Checks::eligibility($student, $enrollment, $order);
            $add('eligibility', 'Platform learner, enrolment and order', $el['ok'], $el['message']);
        }
        $map = DB::first("SELECT id, moodle_course_id FROM lms_moodle_course_map WHERE platform_course_id = ? AND status = 'active'", [(int) $r['platform_course_id']]);
        $add('mapping', 'Course mapping', $map !== null && (int) $map['moodle_course_id'] === $cid,
            $map === null ? 'The platform course has no active Moodle course mapping.'
            : ((int) $map['moodle_course_id'] === $cid ? "Active mapping to Moodle course {$cid}." : "The platform course is now mapped to Moodle course {$map['moodle_course_id']}, not {$cid}. Prepare a new request."));

        $dup = [];
        $owned = Ownership::owned($uid, $cid);
        if ($owned !== null) {
            $dup[] = "the TST Platform already recorded enrolling this Moodle user in this course (ownership #{$owned})";
        }
        $otherPair = DB::value('SELECT id FROM lms_moodle_enrolment_requests WHERE live_pair = ? AND id <> ?', [self::pairOf($r), (int) $r['id']]);
        if ($otherPair !== null) {
            $dup[] = "request #{$otherPair} already enrolled or is enrolling this Moodle user in this course";
        }
        $otherEnrollment = DB::value("SELECT id FROM lms_moodle_enrolment_requests WHERE enrollment_id = ? AND id <> ? AND state IN ('submitting', 'uncertain', 'succeeded', 'reconciled_enrolled')", [(int) $r['enrollment_id'], (int) $r['id']]);
        if ($otherEnrollment !== null) {
            $dup[] = "request #{$otherEnrollment} already handles this platform enrolment";
        }
        $op = DB::first('SELECT status FROM lms_operations WHERE operation_key = ?', [(string) $r['operation_key']]);
        if ($op !== null && $op['status'] === 'succeeded') {
            $dup[] = 'this operation already succeeded';
        } elseif ($op !== null && in_array($op['status'], ['processing', 'unknown'], true)) {
            $dup[] = 'an earlier attempt of this operation has no confirmed outcome (reconcile it first)';
        }
        if (in_array($r['state'], self::LIVE, true)) {
            $dup[] = "this request is {$r['state']}";
        }
        $add('duplicates', 'Duplicates', $dup === [], $dup === [] ? 'No other request, ownership record or earlier operation for this enrolment.' : 'Blocked: ' . implode('; ', $dup) . '.');

        $localOk = Checks::decide($checks)['ready'];
        $skip = 'Not checked: a check above failed, so nothing was sent to Moodle.';
        if (!$localOk) {
            foreach ([['course_live', 'Moodle course (live)'], ['identity', 'Moodle account'], ['inspection', 'Existing Moodle enrolment']] as [$id, $label]) {
                $checks[] = Checks::check($id, $label, 'skip', $skip);
            }
        } else {
            try {
                $live = Courses::verifyLive($cid);
                $add('course_live', 'Moodle course (live)', $live['assessment']['mappable'], $live['assessment']['message']);
            } catch (HttpException $e) {
                $add('course_live', 'Moodle course (live)', false, $e->getMessage());
            }
            $read = Courses::readOne(Checks::IDENTITY_FUNCTION, ['field' => 'id', 'values' => [0 => $uid]]);
            $idn = $read['ok'] ? Checks::identity($read['answer'], $uid, (string) ($student['email'] ?? '')) : ['ok' => false, 'message' => 'The Moodle account could not be read: ' . $read['message']];
            unset($read); // the Moodle account details are never kept
            $add('identity', 'Moodle account', $idn['ok'], $idn['message']);
            $ins = Courses::inspectEnrolment($uid, $cid, $actor);
            $notFound = $ins['status'] === Inspect::NOT_FOUND && $ins['mayEnrol'] === true && $ins['verified'] === true;
            $add('inspection', 'Existing Moodle enrolment', $notFound, $notFound ? 'Verified: the Moodle user has no enrolment of any kind in this course.'
                : "{$ins['status']}" . (!empty($ins['state']) ? " ({$ins['state']})" : '') . ': ' . $ins['message']);
        }
        $checks[] = Checks::check('manual_method', 'Manual enrolment method', 'info', "Can't be read through Moodle's web services (Moodle does not list manual enrolment methods). Without an enabled manual method Moodle refuses the enrolment and nothing is applied.") + ['mandatory' => false];
        $checks[] = Checks::check('execution', 'Enrolment execution switch', 'info', self::executionAllowed() ? 'LMS_ENROLMENT_EXECUTION_ALLOWED is on.' : 'LMS_ENROLMENT_EXECUTION_ALLOWED is off: the enrolment can be validated but not sent.') + ['mandatory' => false];
        $checks[] = Checks::check('atomic', 'Atomic enrol function', 'info', self::atomicAvailable() ? 'A verified atomic enrol function is available.' : self::ATOMIC_BLOCKED) + ['mandatory' => false];

        $d = Checks::decide($checks);
        $message = $d['ready'] ? 'Every mandatory check passed.' : "{$d['blocking'][0]['label']}: {$d['blocking'][0]['message']}";
        return ['ready' => $d['ready'], 'checks' => $checks, 'blocking' => $d['blocking'], 'message' => $message];
    }

    // ================================================================== lock

    private static function lock(): void
    {
        if ((int) DB::value('SELECT GET_LOCK(?, 0)', [self::LOCK]) !== 1) {
            throw new HttpException(409, 'Another enrolment request is being validated, sent or reconciled. Try again in a moment.', null, 'enrolment_busy');
        }
    }

    private static function unlock(): void
    {
        DB::value('SELECT RELEASE_LOCK(?)', [self::LOCK]);
    }

    /** Saves a validation outcome on an open request (never on one that is submitting or later). */
    private static function saveOutcome(int $id, array $v, ?int $actor): string
    {
        $state = $v['ready'] ? 'ready' : 'blocked';
        $now = DB::now();
        DB::transaction(static function () use ($id, $v, $state, $actor, $now): void {
            $n = DB::query("UPDATE lms_moodle_enrolment_requests SET state = ?, last_checks = ?, last_message = ?, validated_at = ?, updated_at = ? WHERE id = ? AND state IN ('pending', 'blocked', 'ready', 'failed')",
                [$state, json_encode($v['checks'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), mb_substr($v['message'], 0, 255), $now, $now, $id])->rowCount();
            if ($n === 1) {
                self::event($id, $v['ready'] ? 'validated' : 'blocked', $state, $v['message'], $actor);
            }
        });
        return $state;
    }

    // ================================================================== validate

    /** POST /api/lms/moodle/enrolments/{id}/validate — Super Admin. Every check; reads Moodle; never writes to Moodle. */
    public static function validate(Request $request, string $idParam): array
    {
        $id = self::id($idParam) ?? throw HttpException::notFound('That enrolment request does not exist.');
        $r = self::row($id);
        if (!in_array($r['state'], self::OPEN, true)) {
            throw new HttpException(409, "This request is {$r['state']}: it can't be validated again.", null, 'not_open');
        }
        $actor = $request->userId() ?: null;
        self::lock();
        try {
            $r = self::row($id);
            if (!in_array($r['state'], self::OPEN, true)) {
                throw new HttpException(409, "This request is {$r['state']}: it can't be validated again.", null, 'not_open');
            }
            $v = self::evaluate($r, $actor);
            $state = self::saveOutcome($id, $v, $actor);
        } finally {
            self::unlock();
        }
        Moodle::logSync('enrolment_validation', self::CAPABILITY, $v['ready'] ? 'ok' : 'skipped', "Enrolment request #{$id}, Moodle course {$r['moodle_course_id']}: {$state}.", $actor, (string) $r['operation_key']);
        ActivityLogger::log($request, 'lms.moodle_enrolment_validated', "Validated Moodle enrolment request #{$id} — {$state}", null, ['requestId' => $id, 'state' => $state]);
        return ['request' => self::requestView(self::row($id))];
    }

    // ================================================================== execute

    /**
     * POST /api/lms/moodle/enrolments/{id}/execute — Super Admin. Only while LMS_ENROLMENT_EXECUTION_ALLOWED is on.
     * Validates again, claims the operation (committed), sends ONE enrol request, and records the outcome.
     */
    public static function execute(Request $request, string $idParam): array
    {
        $id = self::id($idParam) ?? throw HttpException::notFound('That enrolment request does not exist.');
        $r = self::row($id);
        $actor = $request->userId() ?: null;
        if (!self::executionAllowed()) {
            self::event($id, 'refused', $r['state'], 'Execution refused: LMS_ENROLMENT_EXECUTION_ALLOWED is off. Nothing was sent.', $actor);
            Moodle::logSync('enrolment', self::CAPABILITY, 'skipped', "Enrolment request #{$id}: refused, execution switch off.", $actor, (string) $r['operation_key']);
            ActivityLogger::log($request, 'lms.moodle_enrolment_refused', "Moodle enrolment request #{$id} refused: execution switch off", null, ['requestId' => $id]);
            throw new HttpException(409, 'Enrolment execution is switched off on this server (LMS_ENROLMENT_EXECUTION_ALLOWED). Nothing was sent to Moodle.', null, 'execution_off');
        }
        if (!self::atomicAvailable()) {
            // Stage L7 (D7): refused before any check, lock, claim or Moodle request.
            self::event($id, 'refused', $r['state'], 'Execution refused: no atomic Moodle enrol function is available (decision D7). Nothing was sent.', $actor);
            Moodle::logSync('enrolment', self::CAPABILITY, 'skipped', "Enrolment request #{$id}: refused, no atomic enrol function (D7).", $actor, (string) $r['operation_key']);
            ActivityLogger::log($request, 'lms.moodle_enrolment_refused', "Moodle enrolment request #{$id} refused: no atomic enrol function (D7)", null, ['requestId' => $id, 'code' => 'atomic_function_required']);
            throw new HttpException(409, self::ATOMIC_BLOCKED, null, 'atomic_function_required');
        }
        self::assertSendable($r);
        self::lock();
        try {
            $r = self::row($id);
            self::assertSendable($r);
            $v = self::evaluate($r, $actor);
            if (!$v['ready']) {
                self::saveOutcome($id, $v, $actor);
                Moodle::logSync('enrolment', self::CAPABILITY, 'skipped', "Enrolment request #{$id}, Moodle course {$r['moodle_course_id']}: blocked before sending.", $actor, (string) $r['operation_key']);
                throw new HttpException(409, 'Nothing was sent to Moodle. ' . $v['message'], null, 'enrolment_blocked');
            }
            $outcome = self::send($r, $v, $actor);
        } finally {
            self::unlock();
        }
        ActivityLogger::log($request, 'lms.moodle_enrolment_executed', "Moodle enrolment request #{$id} — {$outcome}", null, ['requestId' => $id, 'moodleCourseId' => (int) $r['moodle_course_id'], 'outcome' => $outcome]);
        return ['outcome' => $outcome, 'request' => self::requestView(self::row($id))];
    }

    private static function assertSendable(array $r): void
    {
        if (in_array($r['state'], ['succeeded', 'reconciled_enrolled'], true)) {
            throw new HttpException(409, 'Moodle already shows this enrolment. It is never sent twice.', null, 'already_enrolled');
        }
        if ($r['state'] === 'uncertain' || self::stale($r)) {
            throw new HttpException(409, 'The last attempt has no confirmed outcome. Reconcile it before anything else; it is never retried automatically.', null, 'reconcile_first');
        }
        if ($r['state'] === 'submitting') {
            throw new HttpException(409, 'This enrolment is being sent right now.', null, 'in_progress');
        }
    }

    /** The claim, the single request and the outcome. Runs under the lock, after a passing validation. */
    private static function send(array $r, array $v, ?int $actor): string
    {
        $id = (int) $r['id'];
        $key = (string) $r['operation_key'];
        $uid = (int) $r['moodle_user_id'];
        $cid = (int) $r['moodle_course_id'];
        $role = (int) self::roleId();
        $now = DB::now();
        // 1. Claim, committed before anything is sent: state submitting + live_pair (UNIQUE) + the operation ledger.
        try {
            DB::transaction(static function () use ($id, $key, $r, $v, $actor, $now): void {
                $n = DB::query("UPDATE lms_moodle_enrolment_requests SET state = 'submitting', live_pair = ?, attempts = attempts + 1, last_attempt_at = ?, last_attempt_by = ?,
                                       validated_at = ?, last_checks = ?, last_message = ?, moodle_confirmed_at = NULL, updated_at = ?
                                 WHERE id = ? AND state IN ('pending', 'blocked', 'ready', 'failed')",
                    [self::pairOf($r), $now, $actor, $now, json_encode($v['checks'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 'Sending to Moodle.', $now, $id])->rowCount();
                if ($n !== 1) {
                    throw new HttpException(409, 'This request changed while it was being checked. Nothing was sent.', null, 'changed');
                }
                $claim = Ledger::begin($key, Ownership::CAPABILITY, Ownership::OPERATION, "enrolment-request:{$id}", true);
                if (!$claim['claimed']) {
                    throw new HttpException(409, "This operation can't be sent ({$claim['outcome']}). Nothing was sent.", null, 'operation_' . $claim['outcome']);
                }
                self::event($id, 'submitted', 'submitting', 'Claimed; sending one enrolment request to Moodle.', $actor);
            });
        } catch (\PDOException $e) {
            if ((string) $e->getCode() !== '23000') {
                throw $e;
            }
            self::saveOutcome($id, ['ready' => false, 'checks' => $v['checks'], 'message' => 'Duplicates: another request already holds this Moodle user and course.'], $actor);
            throw new HttpException(409, 'Another request already holds this Moodle user and course. Nothing was sent.', null, 'duplicate');
        }

        // 2. The single request. Never retried.
        [$client, $why] = Moodle::clientFor(self::CAPABILITY, Checks::REQUIRED_FUNCTIONS, true);
        $error = null;
        try {
            if ($client === null) {
                throw new MoodleException((string) $why . ' Nothing was sent.', MoodleException::REFUSED);
            }
            $client->enrolOne($uid, $cid, $role, self::executionAllowed());
        } catch (MoodleException $e) {
            $error = $e;
        } catch (\Throwable $e) {
            // Unknown whether the request left: treat it as sent without an answer.
            $error = new MoodleException('An unexpected error interrupted the enrolment request.', MoodleException::TRANSPORT, true, null, null, 'unexpected');
        }
        $meta = $client?->lastMeta() ?? ['httpStatus' => null, 'durationMs' => 0, 'errorcode' => null];

        // 3a. Refused or no reliable answer.
        if ($error !== null) {
            $x = Checks::explainEnrolFailure($error);
            Ledger::fail($key, $error, true);
            if ($x['ambiguous']) {
                self::finish($id, 'uncertain', $x['message'], $actor, 'uncertain', true);
                Moodle::logSync('enrolment', self::CAPABILITY, 'failed', "Enrolment request #{$id}, Moodle course {$cid}: uncertain, reconcile before retrying.", $actor, $key, $meta['httpStatus'], $error->errorcode, $meta['durationMs']);
                return 'uncertain';
            }
            self::finish($id, 'failed', $x['message'], $actor, 'failed', false);
            Moodle::logSync('enrolment', self::CAPABILITY, 'failed', "Enrolment request #{$id}, Moodle course {$cid}: refused by Moodle, nothing applied.", $actor, $key, $meta['httpStatus'], $error->errorcode, $meta['durationMs']);
            return 'failed';
        }

        // 3b. Moodle confirmed. Read back before calling it a success.
        DB::query('UPDATE lms_moodle_enrolment_requests SET moodle_confirmed_at = ?, updated_at = ? WHERE id = ?', [DB::now(), DB::now(), $id]);
        $back = Courses::inspectEnrolment($uid, $cid, $actor);
        if ($back['status'] === Inspect::EXISTING && $back['state'] === 'active') {
            self::succeed($id, $key, 'Moodle confirmed the enrolment and lists it as active.', $actor, false);
            Moodle::logSync('enrolment', self::CAPABILITY, 'ok', "Enrolment request #{$id}, Moodle course {$cid}: enrolled.", $actor, $key, $meta['httpStatus'], null, $meta['durationMs']);
            return 'succeeded';
        }
        Ledger::fail($key, new MoodleException('Moodle confirmed the request but the read-back could not confirm an active enrolment.', MoodleException::RESPONSE, true, null, null, 'readback'), true);
        self::finish($id, 'uncertain', 'Moodle confirmed the request, but the read-back could not confirm an active enrolment (' . $back['status'] . (!empty($back['state']) ? ", {$back['state']}" : '') . '). Reconcile it; it is never retried automatically.', $actor, 'uncertain', true);
        Moodle::logSync('enrolment', self::CAPABILITY, 'failed', "Enrolment request #{$id}, Moodle course {$cid}: confirmed, read-back inconclusive.", $actor, $key, $meta['httpStatus'], null, $meta['durationMs']);
        return 'uncertain';
    }

    /** Moves a submitting / uncertain request to its outcome (live_pair kept only for live states). */
    private static function finish(int $id, string $state, string $message, ?int $actor, string $action, bool $keepLive, bool $reconciled = false): void
    {
        $now = DB::now();
        DB::transaction(static function () use ($id, $state, $message, $actor, $action, $keepLive, $reconciled, $now): void {
            DB::query('UPDATE lms_moodle_enrolment_requests SET state = ?, live_pair = ' . ($keepLive ? 'live_pair' : 'NULL') . ', last_message = ?, updated_at = ?'
                . (in_array($state, ['succeeded', 'reconciled_enrolled'], true) ? ', completed_at = ?' : ', completed_at = completed_at')
                . ($reconciled ? ', reconciled_at = ?, reconciled_by = ?' : '') . " WHERE id = ? AND state IN ('submitting', 'uncertain')",
                array_merge([$state, mb_substr($message, 0, 255), $now], in_array($state, ['succeeded', 'reconciled_enrolled'], true) ? [$now] : [], $reconciled ? [$now, $actor] : [], [$id]));
            self::event($id, $action, $state, $message, $actor);
        });
    }

    /** Confirmed success: ledger succeeded + state succeeded (one transaction), then ownership (its own rules). */
    private static function succeed(int $id, string $key, string $message, ?int $actor, bool $reconciled): void
    {
        DB::transaction(static function () use ($id, $key, $message, $actor, $reconciled): void {
            DB::query("UPDATE lms_operations SET status = 'succeeded', completed_at = ?, result_ref = ?, last_error = NULL, last_errorcode = NULL WHERE operation_key = ? AND status IN ('processing', 'unknown')",
                [DB::now(), "enrolment-request:{$id}", $key]);
            self::finish($id, 'succeeded', $message, $actor, 'succeeded', true, $reconciled);
        });
        $r = self::row($id);
        $own = Ownership::record($key, (int) $r['moodle_user_id'], (int) $r['moodle_course_id'], (int) $r['student_id'], (int) $r['enrollment_id'], $r['order_id'] !== null ? (int) $r['order_id'] : null);
        if ($own['ok'] && $own['id'] !== null) {
            DB::query('UPDATE lms_moodle_enrolment_requests SET ownership_id = ?, updated_at = ? WHERE id = ?', [$own['id'], DB::now(), $id]);
            self::event($id, 'ownership_recorded', 'succeeded', "Recorded as created by the TST Platform (ownership #{$own['id']}).", $actor);
        } else {
            self::event($id, 'ownership_not_recorded', 'succeeded', 'Ownership was not recorded: ' . $own['message'], $actor);
        }
    }

    // ================================================================== reconcile

    /**
     * POST /api/lms/moodle/enrolments/{id}/reconcile — Super Admin. For an uncertain (or stalled) attempt only, once the
     * request's timeout plus LMS_RECONCILE_DELAY_SECONDS has passed: reads Moodle (full inspection) and records what it
     * shows. Never sends a write.
     */
    public static function reconcile(Request $request, string $idParam): array
    {
        $id = self::id($idParam) ?? throw HttpException::notFound('That enrolment request does not exist.');
        $actor = $request->userId() ?: null;
        self::lock();
        try {
            $r = self::row($id);
            if (!($r['state'] === 'uncertain' || self::stale($r))) {
                throw new HttpException(409, $r['state'] === 'submitting' ? 'This enrolment is being sent right now.' : "This request is {$r['state']}: only an uncertain outcome is reconciled.", null, 'not_uncertain');
            }
            $wait = ($r['last_attempt_at'] !== null ? strtotime($r['last_attempt_at'] . ' UTC') + self::settleSeconds() : 0) - time();
            if ($wait > 0) {
                throw new HttpException(409, "Wait {$wait} more second(s) before reconciling, so a late Moodle write is seen.", null, 'too_soon');
            }
            $key = (string) $r['operation_key'];
            $uid = (int) $r['moodle_user_id'];
            $cid = (int) $r['moodle_course_id'];
            if ($r['state'] === 'submitting') {
                // A stalled attempt: treat it as uncertain first (as the ledger does with a stale write).
                DB::query("UPDATE lms_operations SET status = 'unknown', last_error = ? WHERE operation_key = ? AND status = 'processing'",
                    ['A previous attempt stopped before Moodle answered.', $key]);
                self::finish($id, 'uncertain', 'The attempt stopped before an outcome was recorded.', $actor, 'uncertain', true);
            }
            $ins = Courses::inspectEnrolment($uid, $cid, $actor);
            $confirmed = $r['moodle_confirmed_at'] !== null;
            if ($ins['status'] === Inspect::EXISTING && $confirmed && $ins['state'] === 'active') {
                self::succeed($id, $key, 'Reconciled: Moodle had confirmed the request and now lists the enrolment as active.', $actor, true);
                $outcome = 'succeeded';
            } elseif ($ins['status'] === Inspect::EXISTING) {
                self::finish($id, 'reconciled_enrolled', 'Reconciled: Moodle now lists an enrolment (' . ($ins['state'] ?? 'unclear') . '). Its origin is not confirmed, so it is not recorded as created by the TST Platform. It will never be changed.', $actor, 'reconciled_enrolled', true, true);
                $outcome = 'reconciled_enrolled';
            } elseif ($ins['status'] === Inspect::NOT_FOUND && $ins['mayEnrol'] === true && !$confirmed) {
                DB::transaction(static function () use ($id, $key, $actor): void {
                    DB::query("UPDATE lms_operations SET status = 'failed', last_error = ?, completed_at = NULL WHERE operation_key = ? AND status IN ('processing', 'unknown')",
                        ['Reconciled: Moodle shows no enrolment, so the attempt was not applied.', $key]);
                    self::finish($id, 'failed', 'Reconciled: Moodle shows no enrolment, so the attempt was not applied. It may be validated and sent again.', $actor, 'reconciled_not_enrolled', false, true);
                });
                $outcome = 'reconciled_not_enrolled';
            } else {
                $why = $ins['status'] === Inspect::NOT_FOUND
                    ? 'Moodle had confirmed the request but now lists no enrolment: check with the TST LMS administrator.'
                    : 'Moodle could not be verified: ' . $ins['message'];
                $now = DB::now();
                DB::query('UPDATE lms_moodle_enrolment_requests SET last_message = ?, updated_at = ? WHERE id = ?', [mb_substr('Still uncertain. ' . $why, 0, 255), $now, $id]);
                self::event($id, 'reconcile_inconclusive', 'uncertain', 'Still uncertain. ' . $why, $actor);
                $outcome = 'inconclusive';
            }
        } finally {
            self::unlock();
        }
        Moodle::logSync('enrolment_reconcile', self::CAPABILITY, $outcome === 'inconclusive' ? 'failed' : 'ok', "Enrolment request #{$id}, Moodle course {$cid}: {$outcome}.", $actor, $key);
        ActivityLogger::log($request, 'lms.moodle_enrolment_reconciled', "Reconciled Moodle enrolment request #{$id} — {$outcome}", null, ['requestId' => $id, 'outcome' => $outcome]);
        return ['outcome' => $outcome, 'request' => self::requestView(self::row($id))];
    }
}
