<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * Read-only enrolment inspection (Stage L4, docs/architecture/PHASE_L4_IMPLEMENTATION_REPORT.md). Pure: it builds
 * request parameters, reads Moodle's participant lists through a fetch callback and decides. No database, no writes.
 *
 * Answers whether a Moodle user already has ANY enrolment in a Moodle course:
 *   EXISTING   Moodle lists the user among the course's participants (in any state). Enrolment must never be added.
 *   NOT_FOUND  every check passed and the user is not among them. The only status that would let a later stage enrol.
 *   UNKNOWN    anything could not be verified. Blocks enrolment, exactly like EXISTING.
 * A missing result never means "not enrolled".
 *
 * Source: core_enrol_get_enrolled_users (Moodle 5.0 enrol/externallib.php and lib/enrollib.php, verified):
 *  - with no state option it lists every user with an enrolment in the course whatever its state: active, suspended,
 *    expired, not yet started, or through a disabled enrolment method (deleted users excluded);
 *  - with onlyactive=1 only users with at least one active, current enrolment (needs moodle/course:enrolreview);
 *  - one row per user (DISTINCT), so several enrolment records of one user count once; Moodle's standard functions
 *    give no enrolment status, start or end date per user, so "not active" cannot be split into suspended vs expired;
 *  - Moodle applies limitfrom/limitnumber BEFORE it drops users the account may not see (no moodle/user:viewdetails,
 *    or outside its groups in a separate-groups course), so a short page is not proof of the end of the list.
 * Requests: userfields=id, sortby=id ASC. Moodle still adds each user's full name; only the numeric id is read, and
 * nothing from the lists is stored or returned.
 *
 * How a list is read so that a gap shows up:
 *  - pages overlap by one row: each page after the first must start with the previous page's last id, and ids must
 *    rise strictly — a participant added or removed while reading, or reordering, breaks this and makes it UNKNOWN;
 *  - a page shorter than requested is the end only if the next offset then returns nothing;
 *  - at most MAX_PAGES requests per list; a longer list is UNKNOWN.
 * NOT_FOUND additionally needs: the full list of all states AND the full list of active participants read, every
 * active participant present in the full list, and the Super Admin's confirmation that the service account can see
 * every participant (it holds moodle/user:viewdetails and moodle/site:accessallgroups) — something Moodle cannot
 * report through a web service. In a separate-groups course an empty list is never accepted as proof.
 */
final class MoodleEnrolmentInspection
{
    public const FUNCTION = 'core_enrol_get_enrolled_users';
    public const EXISTING = 'EXISTING';
    public const NOT_FOUND = 'NOT_FOUND';
    public const UNKNOWN = 'UNKNOWN';
    public const MAX_PAGES = 50;

    /** Moodle error codes meaning "the account may not see this course's participants". */
    private const PERMISSION_CODES = ['nopermissions', 'requireloginerror', 'accessexception', 'errorcoursecontextnotvalid', 'coursehidden', 'notenrolled'];

    /** @return array{courseid: int, options: list<array{name: string, value: string|int}>} */
    public static function params(int $courseId, bool $onlyActive, int $from, int $number): array
    {
        $options = [
            ['name' => 'userfields', 'value' => 'id'],
            ['name' => 'sortby', 'value' => 'id'],
            ['name' => 'sortdirection', 'value' => 'ASC'],
            ['name' => 'limitfrom', 'value' => $from],
            ['name' => 'limitnumber', 'value' => $number],
        ];
        if ($onlyActive) {
            $options[] = ['name' => 'onlyactive', 'value' => 1];
        }
        return ['courseid' => $courseId, 'options' => $options];
    }

    /**
     * The user ids of one page, in Moodle's order. null = malformed: not a list, an entry without a positive numeric
     * id, or ids not strictly rising (sortby=id ASC was asked for).
     * @return list<int>|null
     */
    public static function pageIds(mixed $answer): ?array
    {
        if (!is_array($answer) || !array_is_list($answer)) {
            return null;
        }
        $ids = [];
        $last = 0;
        foreach ($answer as $u) {
            $id = is_array($u) ? ($u['id'] ?? null) : null;
            $id = is_int($id) ? $id : (is_string($id) && preg_match('/^\d{1,18}$/', $id) ? (int) $id : null);
            if ($id === null || $id < 1 || $id <= $last) {
                return null;
            }
            $ids[] = $id;
            $last = $id;
        }
        return $ids;
    }

    /**
     * Reads one participant list page by page. $fetch(int $limitfrom, int $limitnumber) returns Moodle's decoded
     * answer or throws a MoodleException.
     * @param callable(int, int): mixed $fetch
     * @return array{found: bool, complete: bool, ids: list<int>, requests: int, problem: ?string, message: string, error: ?MoodleException}
     */
    public static function scan(callable $fetch, int $target, int $pageSize, bool $stopAtTarget, int $maxPages = self::MAX_PAGES): array
    {
        $p = max(2, $pageSize);
        $ids = [];
        $last = 0;
        $offset = 0;
        $prevLast = null;
        $requests = 0;
        $found = false;
        $stop = static function (string $problem, string $message, ?MoodleException $e = null) use (&$found, &$ids, &$requests): array {
            return ['found' => $found, 'complete' => false, 'ids' => $ids, 'requests' => $requests, 'problem' => $problem, 'message' => $message, 'error' => $e];
        };
        $read = static function (int $from) use ($fetch, $p, &$requests, $maxPages): array {
            if ($requests >= $maxPages) {
                return [null, 'too_many'];
            }
            $requests++;
            try {
                $page = self::pageIds($fetch($from, $p));
            } catch (MoodleException $e) {
                return [null, $e];
            }
            return $page === null ? [null, 'malformed'] : [$page, null];
        };
        $why = static fn (string|MoodleException $err) => $err instanceof MoodleException
            ? ['request_failed', 'A request for the participant list failed: ' . $err->getMessage(), $err]
            : ($err === 'too_many'
                ? ['too_many', 'The course has more participants than this check reads (' . $maxPages . ' pages of ' . $p . ').', null]
                : ['malformed', "Moodle's participant list was malformed (expected a list of users with rising numeric ids).", null]);
        while (true) {
            [$page, $err] = $read($offset);
            if ($page === null) {
                return $stop(...$why($err));
            }
            $returned = count($page);
            if ($prevLast !== null) {
                if ($returned === 0 || $page[0] !== $prevLast) {
                    return $stop('changed', 'The participant list changed while it was being read (the overlapping row did not match).');
                }
                array_shift($page);
            }
            if ($page !== [] && $page[0] <= $last) {
                return $stop('order', "Moodle's participant list was not in rising id order across pages.");
            }
            foreach ($page as $id) {
                $ids[] = $id;
            }
            $last = $ids === [] ? 0 : $ids[count($ids) - 1];
            if (in_array($target, $page, true)) {
                $found = true;
                if ($stopAtTarget) {
                    return ['found' => true, 'complete' => false, 'ids' => $ids, 'requests' => $requests, 'problem' => null, 'message' => 'The user is listed.', 'error' => null];
                }
            }
            if ($returned < $p) {
                // A short page ends the list only if nothing follows it.
                [$tail, $err] = $read($offset + $returned);
                if ($tail === null) {
                    return $stop(...$why($err));
                }
                if ($tail !== []) {
                    return $stop('gap', 'Moodle returned fewer participants than requested before the end of the list: some participants are hidden from the service account.');
                }
                return ['found' => $found, 'complete' => true, 'ids' => $ids, 'requests' => $requests, 'problem' => null,
                    'message' => count($ids) . ' ' . (count($ids) === 1 ? 'participant' : 'participants') . ' read.', 'error' => null];
            }
            $prevLast = $last;
            $offset += $p - 1;
        }
    }

    /**
     * What a failed request means for the inspection.
     * @return array{problem: string, message: string}
     */
    public static function explain(MoodleException $e): array
    {
        $code = (string) ($e->errorcode ?? '');
        return match (true) {
            in_array($code, self::PERMISSION_CODES, true) || $e->kind === MoodleException::AUTH => ['problem' => 'missing_permission',
                'message' => 'Moodle refused for lack of permission' . ($code !== '' ? " ({$code})" : '') . '. The enrolment service account must be able to view this course, its participants and their enrolments.'],
            $e->kind === MoodleException::TRANSPORT && $e->reason === 'timeout' => ['problem' => 'timeout', 'message' => 'Moodle did not answer in time.'],
            $e->kind === MoodleException::TRANSPORT => ['problem' => 'unreachable', 'message' => $e->getMessage()],
            default => ['problem' => 'request_failed', 'message' => $e->getMessage()],
        };
    }

    /**
     * The decision. $course: the live course check; $all / $active: scan results (null = not run).
     * @param array{ok: bool, message: string, groupMode?: ?int} $course
     * @param array{found: bool, complete: bool, ids: list<int>, problem: ?string, message: string, error?: ?MoodleException}|null $all
     * @param array{found: bool, complete: bool, ids: list<int>, problem: ?string, message: string, error?: ?MoodleException}|null $active
     * @return array{status: string, state: ?string, mayEnrol: bool, verified: bool, message: string, warning: ?string, checks: list<array{id: string, label: string, status: string, message: string}>}
     */
    public static function decide(array $course, ?array $all, ?array $active, bool $visibilityConfirmed): array
    {
        $checks = [];
        $add = static function (string $id, string $label, string $status, string $message) use (&$checks): void {
            $checks[] = ['id' => $id, 'label' => $label, 'status' => $status, 'message' => $message];
        };
        $scanMsg = static function (?array $s, string $none): array {
            if ($s === null) {
                return ['skip', $none];
            }
            if (($s['error'] ?? null) instanceof MoodleException) {
                return ['fail', self::explain($s['error'])['message']];
            }
            return [$s['complete'] ? 'pass' : ($s['found'] ? 'info' : 'fail'), $s['found'] && !$s['complete'] ? 'The user is listed (reading stopped there).' : $s['message']];
        };
        $add('course', 'Moodle course', $course['ok'] ? 'pass' : 'fail', $course['message']);
        [$st, $msg] = $scanMsg($all, 'Not read: the course check failed.');
        $add('all_states', 'Participants in any enrolment state', $st, $msg);
        [$st, $msg] = $scanMsg($active, 'Not read.');
        $add('active', 'Participants with an active enrolment', $st, $msg);

        $foundAll = $all !== null && $all['found'];
        $foundActive = $active !== null && $active['found'];
        $separate = ($course['groupMode'] ?? null) === MoodleCourseCatalogue::SEPARATE_GROUPS;
        $block = ' Enrolment through the TST Platform stays blocked.';

        if ($foundAll || $foundActive) {
            $state = match (true) {
                $foundActive => 'active',
                $active !== null && $active['complete'] => 'not_active',
                default => 'unclear',
            };
            $add('consistency', 'Consistency', $foundActive && !$foundAll ? 'warn' : 'pass',
                $foundActive && !$foundAll ? 'Listed as active but missing from the full list (it changed while reading); treated as existing.' : 'Not needed: an enrolment was found.');
            $add('visibility', 'Participant visibility', 'skip', 'Not needed: an enrolment was found.');
            $what = match ($state) {
                'active' => 'an ACTIVE enrolment',
                'not_active' => 'an enrolment that is NOT active (suspended, expired, not yet started, or through a disabled enrolment method — Moodle does not say which)',
                default => 'an enrolment (whether it is active could not be read)',
            };
            return ['status' => self::EXISTING, 'state' => $state, 'mayEnrol' => false, 'verified' => true,
                'message' => "Moodle lists this user with {$what} in this course. It must never be changed, reactivated or duplicated." . $block,
                'warning' => null, 'checks' => $checks];
        }

        $unknown = static function (string $why) use (&$checks, $block): array {
            return ['status' => self::UNKNOWN, 'state' => null, 'mayEnrol' => false, 'verified' => false,
                'message' => $why . $block,
                'warning' => 'The enrolment information could not be fully verified. Treat this learner as possibly already enrolled: do not enrol them.',
                'checks' => $checks];
        };
        if (!$course['ok'] || $all === null || !$all['complete'] || $active === null || !$active['complete']) {
            $add('consistency', 'Consistency', 'skip', 'Not checked: a participant list was not read completely.');
            $add('visibility', 'Participant visibility', $visibilityConfirmed ? 'pass' : 'fail', $visibilityConfirmed ? 'Confirmed by the Super Admin.' : 'Not confirmed.');
            $first = array_values(array_filter($checks, static fn ($c) => $c['status'] === 'fail'))[0] ?? null;
            return $unknown('The enrolment could not be verified: ' . ($first !== null ? lcfirst(rtrim($first['message'], '.')) : 'a check did not complete') . '.');
        }
        $inAll = array_flip($all['ids']);
        $stray = array_values(array_filter($active['ids'], static fn (int $id) => !isset($inAll[$id])));
        if ($stray !== []) {
            $add('consistency', 'Consistency', 'fail', count($stray) . ' active participant(s) were missing from the full list: the lists changed between reads, or Moodle answered inconsistently.');
            $add('visibility', 'Participant visibility', $visibilityConfirmed ? 'pass' : 'fail', $visibilityConfirmed ? 'Confirmed by the Super Admin.' : 'Not confirmed.');
            return $unknown('The two participant lists did not agree.');
        }
        $add('consistency', 'Consistency', 'pass', 'Every active participant is in the full list (' . count($active['ids']) . ' of ' . count($all['ids']) . ').');
        if (!$visibilityConfirmed) {
            $add('visibility', 'Participant visibility', 'fail', 'Not confirmed: Moodle hides participants the service account may not see, and no web service reports that permission. Confirm it in “Enrolment inspection” once the TST LMS administrator has checked the account (moodle/user:viewdetails, moodle/site:accessallgroups).');
            return $unknown('The user is not in the participant lists, but the service account is not confirmed to see every participant.');
        }
        if ($separate && $all['ids'] === []) {
            $add('visibility', 'Participant visibility', 'fail', 'The course uses separate groups and Moodle listed no participants at all; an empty list is not accepted as proof.');
            return $unknown('Moodle listed no participants in a separate-groups course.');
        }
        $add('visibility', 'Participant visibility', 'pass', 'Confirmed by the Super Admin for this site address and token.' . ($separate ? ' The course uses separate groups.' : ''));
        return ['status' => self::NOT_FOUND, 'state' => null, 'mayEnrol' => true, 'verified' => true,
            'message' => 'No enrolment of this user in this course: every participant list was read completely and consistently. (Stage L4 never enrols; this only shows that a later, approved stage could.)',
            'warning' => null, 'checks' => $checks];
    }

    /** The single gate for any future enrolment operation: only a verified NOT_FOUND may proceed. */
    public static function mayEnrol(array $decision): bool
    {
        return ($decision['status'] ?? null) === self::NOT_FOUND && ($decision['verified'] ?? false) === true && ($decision['mayEnrol'] ?? false) === true;
    }
}
