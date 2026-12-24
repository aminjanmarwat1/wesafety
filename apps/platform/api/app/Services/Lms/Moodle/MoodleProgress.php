<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * Pure logic of Moodle learner progress (Stage L6, docs/architecture/PHASE_L6_IMPLEMENTATION_REPORT.md): no database,
 * no network. Turns Moodle answers into one of four states and never invents a value.
 *
 * Source: core_enrol_get_users_courses(userid) — verified in the Moodle 5.0 source (enrol/externallib.php):
 *  - it lists the user's ACTIVE enrolments only; for another user a course is listed only when the service account
 *    can open the course, view its participants and view the user's profile;
 *  - `enablecompletion` is always returned; `completed`, `completionhascriteria`, `completionusertracked` and
 *    `progress` are filled in only when completion is enabled for the course AND completion_can_view_data() allows it
 *    (site and course completion on; report/completion:view or moodle/user:viewuseractivitiesreport). Otherwise
 *    Moodle returns completed = null, progress = null and both flags false;
 *  - `progress` is Moodle's own figure (\core_completion\progress::get_course_progress_percentage): 100 when the course
 *    is complete, otherwise the share of the learner's activities with completion that are complete; null when the
 *    learner isn't tracked or no activity has completion;
 *  - it returns no grade, and no course completion date (nor does core_completion_get_course_completion_status, whose
 *    per-criterion details are free text that may carry grades, so it is not used).
 * Everything else in the answer (course names, summaries, images, last access, other courses) is discarded at once.
 *
 * States: complete / incomplete (Moodle confirmed) — unavailable (Moodle answered: completion tracking is off for the
 * course, the course has no completion criteria, or the learner is not tracked) — unknown (anything that can't be
 * verified: the course isn't listed, Moodle withheld the data, or the answer is malformed). UNKNOWN is never shown as a
 * confirmed result.
 */
final class MoodleProgress
{
    public const FUNCTION = 'core_enrol_get_users_courses';
    public const IDENTITY_FUNCTION = 'core_user_get_users_by_field';
    /** Every function a progress sync calls; the token's last capability test must have listed both. */
    public const REQUIRED_FUNCTIONS = [self::IDENTITY_FUNCTION, self::FUNCTION];
    public const STATES = ['complete', 'incomplete', 'unavailable', 'unknown'];
    public const SOURCE_LABEL = 'Moodle LMS';
    /** Largest number of user ids sent in one identity request. */
    public const IDENTITY_BATCH = 50;

    /** @return array<string, mixed> */
    public static function params(int $moodleUserId): array
    {
        return ['userid' => $moodleUserId, 'returnusercount' => 0];
    }

    /** @param list<int> $ids @return array<string, mixed> */
    public static function identityParams(array $ids): array
    {
        return ['field' => 'id', 'values' => array_values(array_map('strval', $ids))];
    }

    /**
     * Identity of each requested Moodle user, from ONE core_user_get_users_by_field answer for several ids. Each id is
     * checked like Stage L5's identity check without the enrolment rules (MoodleEnrolmentChecks::identity,
     * requireActive false): the account exists, is the one asked for, is not deleted and its email address matches the
     * platform learner's. The Moodle email address is compared in memory and never kept.
     * @param array<int, ?string> $platformEmails Moodle user id => platform learner email
     * @return array<int, array{ok: bool, message: string}>
     */
    public static function identities(mixed $answer, array $platformEmails): array
    {
        $out = [];
        $list = is_array($answer) && array_is_list($answer) ? $answer : null;
        foreach ($platformEmails as $uid => $email) {
            if ($list === null) {
                $out[$uid] = ['ok' => false, 'message' => "Moodle's answer was not a list of users, so the account could not be verified."];
                continue;
            }
            if (trim((string) $email) === '') {
                $out[$uid] = ['ok' => false, 'message' => 'The platform learner has no email address, so the Moodle account cannot be matched.'];
                continue;
            }
            $mine = array_values(array_filter($list, static fn ($u) => is_array($u) && isset($u['id']) && is_numeric($u['id']) && (int) $u['id'] === (int) $uid));
            $r = MoodleEnrolmentChecks::identity($mine, (int) $uid, $email, false);
            if (!$r['ok'] && $mine === []) {
                $r['message'] = "Moodle has no user with ID {$uid} that the service account can see. The TST Platform never creates Moodle accounts: check the Moodle user ID.";
            }
            $out[$uid] = $r;
        }
        return $out;
    }

    /** Moodle's progress figure, only when it is a number from 0 to 100; anything else is "not provided". */
    public static function percentage(mixed $v): ?float
    {
        if (is_bool($v) || !(is_int($v) || is_float($v) || (is_string($v) && is_numeric($v)))) {
            return null;
        }
        $f = (float) $v;
        return is_finite($f) && $f >= 0.0 && $f <= 100.0 ? round($f, 2) : null;
    }

    private static function flag(array $c, string $k): ?bool
    {
        if (!array_key_exists($k, $c)) {
            return null;
        }
        $v = $c[$k];
        return match (true) {
            is_bool($v) => $v,
            $v === 0, $v === 1, $v === '0', $v === '1' => (bool) (int) $v,
            default => null,
        };
    }

    /**
     * The state of ONE mapped Moodle course for one learner, from that learner's core_enrol_get_users_courses answer.
     * @return array{state: string, reason: ?string, message: string, percentage: ?float}
     */
    public static function assess(mixed $answer, int $moodleCourseId): array
    {
        $unknown = static fn (string $reason, string $message): array => ['state' => 'unknown', 'reason' => $reason, 'message' => $message, 'percentage' => null];
        if (!is_array($answer) || !array_is_list($answer)) {
            return $unknown('invalid_answer', "Moodle's answer was not a list of courses, so progress could not be read.");
        }
        $mine = array_values(array_filter($answer, static fn ($c) => is_array($c) && isset($c['id']) && is_numeric($c['id']) && (int) $c['id'] === $moodleCourseId));
        if (count($mine) > 1) {
            return $unknown('invalid_answer', "Moodle listed course {$moodleCourseId} more than once, so progress could not be read.");
        }
        if ($mine === []) {
            return $unknown('not_listed', "Moodle does not list course {$moodleCourseId} for this learner: the learner has no active enrolment in it, or the service account may not view its participants or the learner's profile.");
        }
        $c = $mine[0];
        $enabled = self::flag($c, 'enablecompletion');
        if ($enabled === null) {
            return $unknown('incomplete_answer', "Moodle's answer did not say whether completion tracking is on for this course.");
        }
        if (!$enabled) {
            return ['state' => 'unavailable', 'reason' => 'completion_disabled', 'message' => 'Completion tracking is off for this course in Moodle, so there is no completion data.', 'percentage' => null];
        }
        if (!array_key_exists('completed', $c) || $c['completed'] === null) {
            return $unknown('withheld', 'Moodle withheld the completion data: the service account lacks report/completion:view for this course, or completion tracking is off for the whole site.');
        }
        $completed = self::flag($c, 'completed');
        $tracked = self::flag($c, 'completionusertracked');
        $criteria = self::flag($c, 'completionhascriteria');
        if ($completed === null || $tracked === null || $criteria === null) {
            return $unknown('incomplete_answer', "Moodle's completion answer for this course was incomplete or malformed, so it was not used.");
        }
        if (!$tracked) {
            return ['state' => 'unavailable', 'reason' => 'not_tracked', 'message' => "Moodle does not track completion for this learner in the course (the learner's role is not tracked).", 'percentage' => null];
        }
        if (!$criteria) {
            return ['state' => 'unavailable', 'reason' => 'no_criteria', 'message' => 'The course has no completion criteria in Moodle, so it cannot be completed or counted as incomplete.', 'percentage' => null];
        }
        $pct = array_key_exists('progress', $c) ? self::percentage($c['progress']) : null;
        $note = $pct === null
            ? (array_key_exists('progress', $c) && $c['progress'] !== null ? " Moodle's progress figure was not a number from 0 to 100, so none is shown." : ' Moodle gave no progress figure (no activity with completion tracking).')
            : '';
        return $completed
            ? ['state' => 'complete', 'reason' => null, 'message' => 'Moodle reports the course as complete.' . $note, 'percentage' => $pct]
            : ['state' => 'incomplete', 'reason' => null, 'message' => 'Moodle reports the course as not yet complete.' . $note, 'percentage' => $pct];
    }

    /**
     * Whether a failed request is worth one more try (no answer, or HTTP 5xx: reads are safe to repeat).
     */
    public static function retryable(MoodleException $e): bool
    {
        return MoodleReportMetrics::retryable($e);
    }

    /** A failure that concerns the whole connection, token or service, so no further learner is requested. */
    public static function stopsSync(MoodleException $e): bool
    {
        return MoodleReportMetrics::stopsSync($e) || in_array($e->errorcode, ['accessexception', 'invalidtoken', 'webservicenotavailable'], true)
            || ($e->kind === MoodleException::TRANSPORT);
    }

    /** A short, safe explanation of a failed read (no answer body, no token, no user data). */
    public static function explain(MoodleException $e): string
    {
        $code = (string) ($e->errorcode ?? '');
        return match (true) {
            $e->kind === MoodleException::TRANSPORT && $e->reason === 'timeout' => 'Moodle did not answer in time.',
            $e->kind === MoodleException::TRANSPORT => 'Moodle could not be reached (' . ($e->reason ?? 'network') . ').',
            $code === 'accessexception' => "Moodle refused the request (accessexception): the token's service may lack the function, or the token is restricted.",
            in_array($code, ['nopermissions', 'requireloginerror', 'cannotviewprofile', 'cannotviewreport'], true) => "Moodle refused for lack of permission ({$code}).",
            $e->kind === MoodleException::AUTH => 'Moodle refused the token' . ($code !== '' ? " ({$code})" : '') . '.',
            $e->kind === MoodleException::RESPONSE => "Moodle's answer could not be read" . ($e->reason ? " ({$e->reason})" : '') . '.',
            $e->kind === MoodleException::REFUSED => 'The request was not sent: ' . mb_substr($e->getMessage(), 0, 160),
            // Moodle's own error text is not repeated: it can echo request values (such as a user id).
            default => 'Moodle refused the request' . ($code !== '' ? " ({$code})" : '') . '.',
        };
    }
}
