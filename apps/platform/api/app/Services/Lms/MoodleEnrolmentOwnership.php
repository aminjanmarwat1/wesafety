<?php

declare(strict_types=1);

namespace App\Services\Lms;

use App\Core\Database as DB;
use App\Services\MoodleIntegrationService as Moodle;

/**
 * Ownership of Moodle enrolments the TST Platform itself created (Stage L4, table lms_moodle_enrolment_ownership;
 * docs/architecture/PHASE_L4_IMPLEMENTATION_REPORT.md).
 *
 * Prepared for a later stage; Stage L4 never enrols, so nothing calls record() outside the automated tests and the
 * table stays empty. There is no HTTP route that writes it.
 *
 * record() writes an ownership row ONLY for a confirmed successful platform enrolment operation:
 *   - the lms_operations row exists, is capability course_enrolment, operation moodle_enrol, status 'succeeded'
 *     (never processing, failed or unknown — an unconfirmed outcome is not ownership);
 *   - its key is the deterministic key of exactly this Moodle user, Moodle course and platform enrolment/order
 *     (operationKey()), so an operation can't be credited to another enrolment;
 *   - the platform learner exists, and the platform enrolment / order belongs to that learner; a platform enrolment's
 *     course must be actively mapped to that Moodle course;
 *   - one ownership per operation (UNIQUE) and one owned record per Moodle user + course (UNIQUE owned_pair).
 * An existing Moodle enrolment (found by the inspection) is never recorded: ownership comes only from the
 * platform's own confirmed operation.
 */
final class MoodleEnrolmentOwnership
{
    public const CAPABILITY = 'course_enrolment';
    public const OPERATION = 'moodle_enrol';

    /** The deterministic lms_operations key a later stage must use for "enrol this Moodle user in this course for this platform record". */
    public static function operationKey(int $moodleUserId, int $moodleCourseId, ?int $enrollmentId, ?int $orderId): string
    {
        $ref = $enrollmentId !== null ? "enrollment:{$enrollmentId}" : "order:{$orderId}";
        return LmsOperationLedger::key(self::CAPABILITY, self::OPERATION, "moodle-user:{$moodleUserId}|moodle-course:{$moodleCourseId}|{$ref}");
    }

    /**
     * @return array{ok: bool, recorded: bool, id: ?int, reason: ?string, message: string}
     */
    public static function record(string $operationKey, int $moodleUserId, int $moodleCourseId, int $studentId, ?int $enrollmentId, ?int $orderId): array
    {
        $no = static fn (string $reason, string $message): array => ['ok' => false, 'recorded' => false, 'id' => null, 'reason' => $reason, 'message' => $message];
        if ($moodleUserId < 1 || $moodleCourseId < 1 || $studentId < 1 || ($enrollmentId === null && $orderId === null)) {
            return $no('invalid', 'A Moodle user, Moodle course, platform learner and platform enrolment or order are all required.');
        }
        if (!hash_equals(self::operationKey($moodleUserId, $moodleCourseId, $enrollmentId, $orderId), $operationKey)) {
            return $no('operation_mismatch', 'The operation is not the enrolment of this Moodle user in this course for this platform record.');
        }
        $op = DB::first('SELECT capability, operation, status, completed_at FROM lms_operations WHERE operation_key = ?', [$operationKey]);
        if ($op === null) {
            return $no('no_operation', 'No platform enrolment operation exists for this enrolment.');
        }
        if ($op['capability'] !== self::CAPABILITY || $op['operation'] !== self::OPERATION) {
            return $no('wrong_operation', 'The operation is not a platform enrolment.');
        }
        if ($op['status'] !== 'succeeded' || $op['completed_at'] === null) {
            return $no('not_confirmed', "The platform enrolment is not confirmed as successful (status: {$op['status']}), so no ownership is recorded.");
        }
        if ((int) DB::value('SELECT COUNT(*) FROM students WHERE id = ?', [$studentId]) === 0) {
            return $no('no_learner', 'The platform learner does not exist.');
        }
        if ($enrollmentId !== null) {
            $e = DB::first('SELECT student_id, course_id FROM enrollments WHERE id = ?', [$enrollmentId]);
            if ($e === null || (int) $e['student_id'] !== $studentId) {
                return $no('reference_mismatch', 'The platform enrolment does not belong to this learner.');
            }
            $mapped = DB::value("SELECT moodle_course_id FROM lms_moodle_course_map WHERE platform_course_id = ? AND status = 'active'", [(int) $e['course_id']]);
            if ($mapped === null || (int) $mapped !== $moodleCourseId) {
                return $no('not_mapped', "The platform enrolment's course is not actively mapped to this Moodle course.");
            }
        }
        if ($orderId !== null && (int) DB::value('SELECT COUNT(*) FROM orders WHERE id = ? AND student_id = ?', [$orderId, $studentId]) === 0) {
            return $no('reference_mismatch', 'The platform order does not belong to this learner.');
        }
        $existing = DB::first('SELECT id, moodle_user_id, moodle_course_id FROM lms_moodle_enrolment_ownership WHERE operation_key = ?', [$operationKey]);
        if ($existing !== null) {
            return ['ok' => true, 'recorded' => false, 'id' => (int) $existing['id'], 'reason' => 'already_recorded', 'message' => 'Ownership of this enrolment was already recorded.'];
        }
        $now = DB::now();
        try {
            DB::query("INSERT INTO lms_moodle_enrolment_ownership (moodle_user_id, moodle_course_id, student_id, enrollment_id, order_id, operation_key, status, owned_pair, enrolled_at, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, 'owned', ?, ?, ?)",
                [$moodleUserId, $moodleCourseId, $studentId, $enrollmentId, $orderId, $operationKey, "{$moodleUserId}:{$moodleCourseId}", (string) $op['completed_at'], $now]);
        } catch (\PDOException $e) {
            if ((string) $e->getCode() !== '23000') {
                throw $e;
            }
            return $no('already_owned', 'An ownership record for this Moodle user and course already exists.');
        }
        $id = DB::lastId();
        // Log: no Moodle user id or learner reference, only the record id and the Moodle course.
        Moodle::logSync('ownership_recorded', self::CAPABILITY, 'ok', "Recorded platform ownership #{$id} of an enrolment in Moodle course {$moodleCourseId}.", null);
        return ['ok' => true, 'recorded' => true, 'id' => $id, 'reason' => null, 'message' => 'Ownership recorded.'];
    }

    /** Whether the platform holds an ownership record for this Moodle user + course. */
    public static function owned(int $moodleUserId, int $moodleCourseId): ?int
    {
        $id = DB::value("SELECT id FROM lms_moodle_enrolment_ownership WHERE owned_pair = ? AND status = 'owned'", ["{$moodleUserId}:{$moodleCourseId}"]);
        return $id !== null ? (int) $id : null;
    }

    /** @return array{owned: int, released: int} */
    public static function counts(): array
    {
        $r = DB::first("SELECT SUM(status = 'owned') AS owned, SUM(status = 'released') AS released FROM lms_moodle_enrolment_ownership") ?? [];
        return ['owned' => (int) ($r['owned'] ?? 0), 'released' => (int) ($r['released'] ?? 0)];
    }
}
