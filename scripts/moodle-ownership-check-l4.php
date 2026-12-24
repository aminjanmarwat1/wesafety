<?php
/**
 * Stage L4 — enrolment ownership checks for scripts/test-moodle-courses-l4.cjs. THROWAWAY test databases only.
 *
 *   php scripts/moodle-ownership-check-l4.php   -> JSON list of {name, ok, detail}
 *
 * Everything runs inside ONE database transaction that is rolled back at the end: the fixture learner, course,
 * enrolment, order, mapping, operations and any ownership row disappear again. Nothing is sent to Moodle (there is
 * no Moodle call in MoodleEnrolmentOwnership). Refuses to run unless DB_DATABASE is a tst_* test database other
 * than the shared tst_partner_platform databases.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$db = (string) getenv('DB_DATABASE');
if (!preg_match('/^tst_[a-z0-9_]+$/', $db) || str_starts_with($db, 'tst_partner_platform')) {
    fwrite(STDERR, "refusing: DB_DATABASE must be a throwaway tst_* test database\n");
    exit(2);
}
require_once __DIR__ . '/../apps/platform/api/bootstrap.php';

use App\Core\Database as DB;
use App\Services\Lms\MoodleEnrolmentOwnership as Own;
use App\Services\MoodleIntegrationService as Moodle;

$out = [];
$check = static function (string $name, bool $ok, string $detail = '') use (&$out): void {
    $out[] = ['name' => $name, 'ok' => $ok, 'detail' => $detail];
};
$pdo = DB::connection();
$pdo->beginTransaction();
try {
    $now = DB::now();
    $old = gmdate('Y-m-d H:i:s', time() - 400 * 86400);
    $tag = 'L4OWN' . bin2hex(random_bytes(3));
    // Platform fixtures: two learners, one course, an enrolment and an order of learner A.
    DB::query("INSERT INTO students (student_code, full_name, status) VALUES (?, 'Ownership Fixture A', 'active')", [$tag . 'A']);
    $stuA = DB::lastId();
    DB::query("INSERT INTO students (student_code, full_name, status) VALUES (?, 'Ownership Fixture B', 'active')", [$tag . 'B']);
    $stuB = DB::lastId();
    DB::query("INSERT INTO courses (uuid, code, title, slug, status) VALUES (UUID(), ?, 'Ownership fixture course', ?, 'draft')", [$tag, strtolower($tag)]);
    $course = DB::lastId();
    DB::query("INSERT INTO enrollments (enrollment_code, student_id, course_id, status, enrolled_at) VALUES (?, ?, ?, 'pending', ?)", [$tag . 'E', $stuA, $course, $now]);
    $enr = DB::lastId();
    DB::query("INSERT INTO orders (uuid, order_number, student_id, status, placed_at) VALUES (UUID(), ?, ?, 'paid', ?)", [$tag . 'O', $stuA, $now]);
    $order = DB::lastId();
    $mUser = 70501;
    $mCourse = 9101;
    $op = static function (string $key, string $status, string $operation = Own::OPERATION, string $cap = Own::CAPABILITY, ?string $at = null) use ($now): void {
        DB::query("INSERT INTO lms_operations (operation_key, capability, operation, status, attempts, first_attempt_at, last_attempt_at, completed_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)",
            [$key, $cap, $operation, $status, $at ?? $now, $at ?? $now, $status === 'succeeded' ? ($at ?? $now) : null]);
    };
    $count = static fn (): int => (int) DB::value('SELECT COUNT(*) FROM lms_moodle_enrolment_ownership');
    $key = Own::operationKey($mUser, $mCourse, $enr, null);

    // 1. No operation at all.
    $r = Own::record($key, $mUser, $mCourse, $stuA, $enr, null);
    $check('no platform operation: no ownership recorded', !$r['ok'] && $r['reason'] === 'no_operation' && $count() === 0, (string) $r['reason']);
    // 2. Unconfirmed outcomes: processing, failed, unknown.
    foreach (['processing', 'failed', 'unknown'] as $status) {
        DB::query('DELETE FROM lms_operations WHERE operation_key = ?', [$key]);
        $op($key, $status);
        $r = Own::record($key, $mUser, $mCourse, $stuA, $enr, null);
        $check("operation {$status}: not confirmed, no ownership recorded", !$r['ok'] && $r['reason'] === 'not_confirmed' && $count() === 0, (string) $r['reason']);
    }
    DB::query('DELETE FROM lms_operations WHERE operation_key = ?', [$key]);
    // 3. A succeeded operation of another kind under this key.
    $op($key, 'succeeded', 'test_connection');
    $r = Own::record($key, $mUser, $mCourse, $stuA, $enr, null);
    $check('a succeeded operation that is not a platform enrolment: refused', !$r['ok'] && $r['reason'] === 'wrong_operation' && $count() === 0, (string) $r['reason']);
    DB::query('DELETE FROM lms_operations WHERE operation_key = ?', [$key]);
    $op($key, 'succeeded');
    // 4. The operation of ANOTHER Moodle user / course cannot be credited to this enrolment.
    $r = Own::record($key, $mUser + 1, $mCourse, $stuA, $enr, null);
    $r2 = Own::record($key, $mUser, $mCourse + 1, $stuA, $enr, null);
    $check('an operation is never credited to another Moodle user or course', !$r['ok'] && $r['reason'] === 'operation_mismatch' && !$r2['ok'] && $r2['reason'] === 'operation_mismatch' && $count() === 0);
    // 5. The platform enrolment must belong to the learner.
    $r = Own::record($key, $mUser, $mCourse, $stuB, $enr, null);
    $check("another learner's enrolment: refused", !$r['ok'] && $r['reason'] === 'reference_mismatch' && $count() === 0, (string) $r['reason']);
    // 6. The platform course must be actively mapped to that Moodle course.
    $r = Own::record($key, $mUser, $mCourse, $stuA, $enr, null);
    $check('course not mapped to that Moodle course: refused', !$r['ok'] && $r['reason'] === 'not_mapped' && $count() === 0, (string) $r['reason']);
    DB::query("INSERT INTO lms_moodle_course_map (platform_course_id, moodle_course_id, status, active_moodle_course_id, verified_at, created_at) VALUES (?, ?, 'active', ?, ?, ?)", [$course, $mCourse, $mCourse, $now, $now]);
    // 7. Confirmed success: recorded once.
    $r = Own::record($key, $mUser, $mCourse, $stuA, $enr, null);
    $row = DB::first('SELECT * FROM lms_moodle_enrolment_ownership WHERE operation_key = ?', [$key]) ?? [];
    $check('confirmed successful platform enrolment: ownership recorded with every reference', $r['ok'] && $r['recorded'] && $count() === 1
        && (int) $row['moodle_user_id'] === $mUser && (int) $row['moodle_course_id'] === $mCourse && (int) $row['student_id'] === $stuA && (int) $row['enrollment_id'] === $enr
        && $row['status'] === 'owned' && $row['enrolled_at'] === $now && $row['created_at'] !== null, json_encode($r));
    // 8. Repeat: idempotent.
    $r = Own::record($key, $mUser, $mCourse, $stuA, $enr, null);
    $check('recording the same operation again does not duplicate it', $r['ok'] && !$r['recorded'] && $r['reason'] === 'already_recorded' && $count() === 1);
    // 9. A second, different succeeded operation for the same Moodle user + course: refused (one owner record).
    $key2 = Own::operationKey($mUser, $mCourse, null, $order);
    $op($key2, 'succeeded');
    $r = Own::record($key2, $mUser, $mCourse, $stuA, null, $order);
    $check('a second ownership for the same Moodle user and course is refused', !$r['ok'] && $r['reason'] === 'already_owned' && $count() === 1, (string) $r['reason']);
    // 10. An order of another learner.
    $key3 = Own::operationKey($mUser + 5, $mCourse, null, $order);
    $op($key3, 'succeeded');
    $r = Own::record($key3, $mUser + 5, $mCourse, $stuB, null, $order);
    $check("another learner's order: refused", !$r['ok'] && $r['reason'] === 'reference_mismatch' && $count() === 1, (string) $r['reason']);
    // 11. Database constraints hold even without the service.
    $dbRefused = false;
    try {
        DB::query("INSERT INTO lms_moodle_enrolment_ownership (moodle_user_id, moodle_course_id, student_id, enrollment_id, operation_key, status, owned_pair, enrolled_at, created_at) VALUES (?, ?, ?, ?, ?, 'owned', ?, ?, ?)",
            [$mUser, $mCourse, $stuA, $enr, $key2, "{$mUser}:{$mCourse}", $now, $now]);
    } catch (\PDOException $e) {
        $dbRefused = (string) $e->getCode() === '23000';
    }
    $check('the database refuses a second owned record for the same Moodle user and course', $dbRefused);
    $fkRefused = false;
    try {
        DB::query("INSERT INTO lms_moodle_enrolment_ownership (moodle_user_id, moodle_course_id, student_id, enrollment_id, operation_key, status, owned_pair, enrolled_at, created_at) VALUES (1, 2, ?, ?, 'l4-no-such-operation', 'owned', '1:2', ?, ?)",
            [$stuA, $enr, $now, $now]);
    } catch (\PDOException $e) {
        $fkRefused = (string) $e->getCode() === '23000';
    }
    $check('the database refuses ownership without an existing platform operation', $fkRefused);
    // CHECK constraints: an 'owned' record must carry its pair key, a 'released' one must not (a NULL must not slip through).
    $chk = static function (string $status, ?string $pair) use ($mUser, $mCourse, $stuA, $enr, $key2, $now): bool {
        try {
            DB::query("INSERT INTO lms_moodle_enrolment_ownership (moodle_user_id, moodle_course_id, student_id, enrollment_id, operation_key, status, owned_pair, enrolled_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                [$mUser + 7, $mCourse, $stuA, $enr, $key2, $status, $pair, $now, $now]);
        } catch (\PDOException $e) {
            return (string) $e->getCode() === '23000';
        }
        return false;
    };
    $check("the database refuses an 'owned' record without its pair key and a 'released' record that keeps one, or a pair key of another enrolment",
        $chk('owned', null) && $chk('released', ($mUser + 7) . ":{$mCourse}") && $chk('owned', ($mUser + 8) . ":{$mCourse}"));
    $check('owned() finds the record; counts() report it', Own::owned($mUser, $mCourse) === (int) $row['id'] && Own::owned($mUser, $mCourse + 1) === null && Own::counts()['owned'] === 1);
    // 12. Retention keeps the operation behind an ownership record.
    DB::query('UPDATE lms_operations SET last_attempt_at = ? WHERE operation_key IN (?, ?)', [$old, $key, $key2]);
    $purged = Moodle::purgeOld();
    $check('log retention never deletes the operation an ownership record points to', (int) DB::value('SELECT COUNT(*) FROM lms_operations WHERE operation_key = ?', [$key]) === 1
        && (int) DB::value('SELECT COUNT(*) FROM lms_operations WHERE operation_key = ?', [$key2]) === 0, json_encode($purged));
    $log = (string) DB::value("SELECT GROUP_CONCAT(message SEPARATOR '|') FROM lms_sync_log WHERE operation = 'ownership_recorded'");
    $check('the ownership log names neither the Moodle user nor the learner', $log !== '' && !str_contains($log, (string) $mUser) && !str_contains($log, 'Ownership Fixture'), $log);
} catch (\Throwable $e) {
    $check('ownership checks ran to completion', false, get_class($e) . ': ' . $e->getMessage());
} finally {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
}
echo json_encode($out, JSON_UNESCAPED_SLASHES), "\n";
