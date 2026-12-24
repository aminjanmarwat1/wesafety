<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * Pre-enrolment decisions (Stage L5, docs/architecture/PHASE_L5_IMPLEMENTATION_REPORT.md). Pure: no database, no
 * Moodle requests. MoodleEnrolmentService gathers the facts and these functions decide; every check is
 * pass / fail / skip / info, and anything that is not a pass on a mandatory check blocks the enrolment.
 *
 * Moodle 5.0 facts used here (verified in the Moodle 5.0 source):
 *  - core_user_get_users_by_field (field "id") returns [] for an id that does not exist; `email` only when the
 *    service account may see it; `suspended` unless hidden by the site's hidden user fields; never `deleted`.
 *  - enrol_manual_enrol_users runs inside a delegated transaction: a Moodle exception means nothing was applied.
 *    It enrols through the course's first ENABLED manual instance (wsnoinstance if none), needs enrol/manual:enrol
 *    and a role the account may assign (wsusercannotassign), and refuses a suspended or deleted account. On a user
 *    who is already enrolled it would rewrite the enrolment's status and dates: that is why the full inspection
 *    must prove "no enrolment at all" first.
 *  - core_enrol_get_course_enrolment_methods does NOT list manual instances (the manual plugin has no enrolment
 *    info), so whether a course has an enabled manual method cannot be read: Moodle's own refusal covers it.
 */
final class MoodleEnrolmentChecks
{
    public const IDENTITY_FUNCTION = 'core_user_get_users_by_field';

    /** Every function an enrolment attempt needs the Course enrolment token to have passed its test with. */
    public const REQUIRED_FUNCTIONS = [
        MoodleCourseCatalogue::FUNCTION,      // live course check
        MoodleEnrolmentInspection::FUNCTION,  // full enrolment inspection + read-back
        self::IDENTITY_FUNCTION,              // Moodle account identity
        MoodleClient::ENROL_FUNCTION,         // the one write
    ];

    /** Moodle refusals of the enrol request that are worth a plain explanation (all mean: nothing was applied). */
    private const ENROL_REFUSALS = [
        'wsnoinstance' => 'The Moodle course has no enabled manual enrolment method. The TST LMS administrator must add or enable one.',
        'wsusercannotassign' => 'The service account may not assign the configured role in this course. Check the role ID and the account\'s role assignment permissions.',
        'wscannotenrol' => 'Moodle does not allow manual enrolment in this course.',
        'manualpluginnotinstalled' => 'The manual enrolment plugin is not installed or enabled in Moodle.',
        'nopermissions' => 'The service account lacks the enrol/manual:enrol permission in this course.',
        'usernotexists' => 'Moodle says the Moodle user does not exist.',
        'invaliduser' => 'Moodle says the Moodle account is not usable (deleted or invalid).',
        'suspended' => 'Moodle says the Moodle account is suspended.',
        'invalidrecord' => 'Moodle could not find the course or user.',
    ];

    /** @return array{id: string, label: string, status: string, message: string} */
    public static function check(string $id, string $label, string $status, string $message): array
    {
        return ['id' => $id, 'label' => $label, 'status' => $status, 'message' => $message];
    }

    /**
     * Whether the platform learner, enrolment and (if bought) order allow a Moodle enrolment.
     * @param array{status: string, email: ?string} $student
     * @param array{status: string, student_id: int|string, source?: ?string, order_item_id?: int|string|null} $enrollment
     * @param array{student_id: int|string|null, status: string, payment_status: string, order_number?: ?string}|null $order
     * @return array{ok: bool, message: string}
     */
    public static function eligibility(array $student, array $enrollment, ?array $order): array
    {
        if ((string) $student['status'] !== 'active') {
            return ['ok' => false, 'message' => "The platform learner is not active (status: {$student['status']})."];
        }
        if (trim((string) ($student['email'] ?? '')) === '') {
            return ['ok' => false, 'message' => 'The platform learner has no email address, so their Moodle account cannot be matched.'];
        }
        if ((string) $enrollment['status'] !== 'active') {
            return ['ok' => false, 'message' => "The platform enrolment is not active (status: {$enrollment['status']})."];
        }
        $hasItem = ($enrollment['order_item_id'] ?? null) !== null;
        if (!$hasItem) {
            if ((string) ($enrollment['source'] ?? '') === 'order') {
                return ['ok' => false, 'message' => 'The platform enrolment came from an order, but its order line is missing: payment cannot be confirmed.'];
            }
            return ['ok' => true, 'message' => 'Active platform enrolment (no order: added by ' . ((string) ($enrollment['source'] ?? '') ?: 'staff') . ').'];
        }
        if ($order === null) {
            return ['ok' => false, 'message' => 'The order of this platform enrolment could not be found: payment cannot be confirmed.'];
        }
        if ((int) ($order['student_id'] ?? 0) !== (int) $enrollment['student_id']) {
            return ['ok' => false, 'message' => 'The order does not belong to the learner of this platform enrolment.'];
        }
        if (!in_array((string) $order['status'], ['confirmed', 'completed'], true)) {
            return ['ok' => false, 'message' => "The order is not confirmed (status: {$order['status']})."];
        }
        if ((string) $order['payment_status'] !== 'paid') {
            return ['ok' => false, 'message' => "The order is not fully paid (payment: {$order['payment_status']})."];
        }
        return ['ok' => true, 'message' => 'Active platform enrolment with a confirmed, fully paid order' . (!empty($order['order_number']) ? " ({$order['order_number']})" : '') . '.'];
    }

    /** Lower-case, trimmed: the only normalisation applied before comparing two email addresses. */
    public static function normaliseEmail(?string $email): string
    {
        return mb_strtolower(trim((string) $email));
    }

    /**
     * Identity of the existing Moodle account, from core_user_get_users_by_field (field id). The Moodle email
     * address is compared in memory with the platform learner's and is never stored, logged or returned; neither is
     * any other account detail. Missing information is "not verified", never a pass.
     * Stage L6: $requireActive = false (progress reading) checks identity only — the account exists, is the one asked
     * for, is not deleted and its email address matches — and skips the rules about an account that may be ENROLLED
     * (suspended, nologin, unconfirmed). Enrolment (Stage L5) keeps the default, true.
     * @return array{ok: bool, message: string}
     */
    public static function identity(mixed $answer, int $moodleUserId, ?string $platformEmail, bool $requireActive = true): array
    {
        if (!is_array($answer) || !array_is_list($answer)) {
            return ['ok' => false, 'message' => "Moodle's answer was not a list of users, so the account could not be verified."];
        }
        if ($answer === []) {
            return ['ok' => false, 'message' => "Moodle has no user with ID {$moodleUserId} that the service account can see. The TST Platform never creates Moodle accounts: the learner must already exist in Moodle."];
        }
        if (count($answer) !== 1 || !is_array($answer[0])) {
            return ['ok' => false, 'message' => 'Moodle returned an unexpected answer for one user ID, so the account could not be verified.'];
        }
        $u = $answer[0];
        if (!isset($u['id']) || (int) $u['id'] !== $moodleUserId) {
            return ['ok' => false, 'message' => 'Moodle returned a different user than the one asked for, so the account could not be verified.'];
        }
        if (!empty($u['deleted'])) {
            return ['ok' => false, 'message' => 'The Moodle account is deleted.'];
        }
        if (!$requireActive) {
            $moodleEmail = isset($u['email']) && is_string($u['email']) ? self::normaliseEmail($u['email']) : '';
            if ($moodleEmail === '') {
                return ['ok' => false, 'message' => "Moodle did not show the account's email address to the service account, so the account could not be matched to the platform learner."];
            }
            if (!hash_equals(self::normaliseEmail($platformEmail), $moodleEmail)) {
                return ['ok' => false, 'message' => "The Moodle account's email address does not match the platform learner's. Check the Moodle user ID."];
            }
            return ['ok' => true, 'message' => "Moodle user {$moodleUserId} exists and its email address matches the platform learner's."];
        }
        if (!array_key_exists('suspended', $u) || !(is_bool($u['suspended']) || $u['suspended'] === 0 || $u['suspended'] === 1 || $u['suspended'] === '0' || $u['suspended'] === '1')) {
            return ['ok' => false, 'message' => 'Moodle did not say whether the account is suspended (hidden from the service account), so the account could not be verified.'];
        }
        if ((bool) (int) $u['suspended']) {
            return ['ok' => false, 'message' => 'The Moodle account is suspended. Suspended accounts are never enrolled or reactivated by the TST Platform.'];
        }
        if (isset($u['auth']) && (string) $u['auth'] === 'nologin') {
            return ['ok' => false, 'message' => 'The Moodle account cannot log in (authentication: nologin).'];
        }
        if (array_key_exists('confirmed', $u) && !$u['confirmed']) {
            return ['ok' => false, 'message' => 'The Moodle account is not confirmed.'];
        }
        $moodleEmail = isset($u['email']) && is_string($u['email']) ? self::normaliseEmail($u['email']) : '';
        if ($moodleEmail === '') {
            return ['ok' => false, 'message' => "Moodle did not show the account's email address to the service account, so the account could not be matched to the platform learner. The TST LMS administrator can make email addresses visible to the service account."];
        }
        if (!hash_equals(self::normaliseEmail($platformEmail), $moodleEmail)) {
            return ['ok' => false, 'message' => "The Moodle account's email address does not match the platform learner's. Check the Moodle user ID."];
        }
        return ['ok' => true, 'message' => "Moodle user {$moodleUserId} exists, is not suspended, and its email address matches the platform learner's."];
    }

    /**
     * Explains a failed enrol request. $ambiguous: Moodle may have applied it (no reliable answer).
     * @return array{ambiguous: bool, message: string}
     */
    public static function explainEnrolFailure(MoodleException $e): array
    {
        if ($e->ambiguous) {
            return ['ambiguous' => true, 'message' => 'No reliable answer from Moodle after the request was sent (' . ($e->reason ?: $e->kind) . '). It may or may not have been applied: it is never retried automatically and must be reconciled first.'];
        }
        $code = (string) ($e->errorcode ?? '');
        $known = self::ENROL_REFUSALS[$code] ?? null;
        return ['ambiguous' => false, 'message' => 'Moodle refused the enrolment, so nothing was applied: ' . ($known ?? rtrim($e->getMessage(), '.') . ($code !== '' ? " ({$code})" : '') . '.')];
    }

    /**
     * The overall decision: ready only when every check passed (skip, info and fail of a mandatory check block).
     * @param list<array{id: string, label: string, status: string, message: string, mandatory?: bool}> $checks
     * @return array{ready: bool, blocking: list<array{id: string, label: string, status: string, message: string}>}
     */
    public static function decide(array $checks): array
    {
        $blocking = [];
        foreach ($checks as $c) {
            if (($c['mandatory'] ?? true) && $c['status'] !== 'pass') {
                $blocking[] = ['id' => $c['id'], 'label' => $c['label'], 'status' => $c['status'], 'message' => $c['message']];
            }
        }
        return ['ready' => $checks !== [] && $blocking === [], 'blocking' => $blocking];
    }
}
