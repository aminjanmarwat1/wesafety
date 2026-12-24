<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * Moodle reporting metrics (Stage L3, docs/architecture/PHASE_L3_IMPLEMENTATION_REPORT.md). Read-only and aggregate
 * only. Pure: no database, no network.
 *
 * Every metric is read from ONE Moodle Report Builder custom report, built by the TST LMS administrator (request X7),
 * through core_reportbuilder_retrieve_report. A metric report has exactly one column, a count (Moodle's "Count" or
 * "Count distinct" aggregation), and no other column. Moodle then answers with exactly one row holding one whole
 * number, 0 when nothing matches. This was verified in the Moodle 5.0 source: an aggregate-only report has no GROUP BY,
 * and count / countdistinct format their value as an int.
 *
 * Anything else is rejected and nothing from it is kept: more columns, more or fewer rows, a value that is not a
 * whole number, a different report, or a report built on another source. The platform never asks for learner
 * records and never stores report rows, headers or the report's editor: only the validated count.
 */
final class MoodleReportMetrics
{
    public const RETRIEVE = 'core_reportbuilder_retrieve_report';
    public const MAX_VALUE = 999_999_999_999;

    public const SOURCE_USERS = 'core_user\\reportbuilder\\datasource\\users';
    public const SOURCE_COURSES = 'core_course\\reportbuilder\\datasource\\courses';
    public const SOURCE_PARTICIPANTS = 'core_course\\reportbuilder\\datasource\\participants';

    /** Report sources (Moodle 5.0 class names) and their names in Moodle's report builder. */
    public const SOURCE_NAMES = [
        self::SOURCE_USERS => 'Users',
        self::SOURCE_COURSES => 'Courses',
        self::SOURCE_PARTICIPANTS => 'Course participants',
    ];

    /**
     * family: learners | courses | enrolments | completions. confirm: the metric is read only after the Super Admin
     * confirmed its data can be trusted (completion tracking switched on in the TST LMS, request X6).
     * @var array<string, array{label: string, family: string, sources: list<string>, definition: string, confirm: bool}>
     */
    private const ALL = [
        'learners_total' => [
            'label' => 'Registered learners', 'family' => 'learners', 'sources' => [self::SOURCE_USERS], 'confirm' => false,
            'definition' => 'Users source, one column: user ID with "Count distinct". Conditions: the accounts the TST LMS counts as learners (for example not deleted, not guest, not staff or service accounts).',
        ],
        'learners_active' => [
            'label' => 'Active learners', 'family' => 'learners', 'sources' => [self::SOURCE_USERS], 'confirm' => false,
            'definition' => 'The same report as registered learners, plus the condition "Suspended: No".',
        ],
        'learners_suspended' => [
            'label' => 'Suspended learners', 'family' => 'learners', 'sources' => [self::SOURCE_USERS], 'confirm' => false,
            'definition' => 'The same report as registered learners, plus the condition "Suspended: Yes".',
        ],
        'courses_total' => [
            'label' => 'Courses', 'family' => 'courses', 'sources' => [self::SOURCE_COURSES], 'confirm' => false,
            'definition' => 'Courses source, one column: course ID with "Count distinct". Conditions: the courses the TST LMS counts.',
        ],
        'courses_active' => [
            'label' => 'Active courses', 'family' => 'courses', 'sources' => [self::SOURCE_COURSES], 'confirm' => false,
            'definition' => 'The same report as courses, plus the condition "Course visibility: Shown".',
        ],
        'courses_inactive' => [
            'label' => 'Inactive courses', 'family' => 'courses', 'sources' => [self::SOURCE_COURSES], 'confirm' => false,
            'definition' => 'The same report as courses, plus the condition "Course visibility: Hidden".',
        ],
        'enrolments_total' => [
            'label' => 'Course enrolments', 'family' => 'enrolments', 'sources' => [self::SOURCE_PARTICIPANTS], 'confirm' => false,
            'definition' => 'Course participants source, one column with "Count": one per learner enrolment in a course. Conditions as agreed (for example active enrolments only).',
        ],
        'completions_total' => [
            'label' => 'Course completions', 'family' => 'completions', 'sources' => [self::SOURCE_PARTICIPANTS], 'confirm' => true,
            'definition' => 'Course participants source, one column with "Count", condition "Course completion: Completed: Yes". Read only after the Super Admin confirms completion tracking is on in the TST LMS (X6).',
        ],
    ];

    /** @return list<string> */
    public static function keys(): array
    {
        return array_keys(self::ALL);
    }

    public static function exists(string $key): bool
    {
        return isset(self::ALL[$key]);
    }

    /** @return array{label: string, family: string, sources: list<string>, definition: string, confirm: bool} */
    public static function get(string $key): array
    {
        return self::ALL[$key] ?? throw new \InvalidArgumentException('Unknown metric.');
    }

    /** The request for one metric: the report's first page, one row (a metric report has only one). */
    public static function params(int $reportId): array
    {
        return ['reportid' => $reportId, 'page' => 0, 'perpage' => 1];
    }

    private static function sourceName(string $class): string
    {
        return self::SOURCE_NAMES[$class] ?? $class;
    }

    /**
     * Validates one core_reportbuilder_retrieve_report answer for a metric. Messages never quote report content
     * (a wrongly built report could hold names or email addresses), only its shape.
     * problem: malformed | wrong_report | wrong_source | not_aggregate | bad_value.
     * @return array{ok: bool, value: ?int, problem: ?string, message: string}
     */
    public static function validate(string $metric, int $reportId, mixed $answer): array
    {
        $m = self::get($metric);
        $bad = static fn (string $problem, string $message): array => ['ok' => false, 'value' => null, 'problem' => $problem, 'message' => $message];
        $obj = static fn (mixed $v): bool => is_array($v) && ($v === [] || !array_is_list($v));
        if (!$obj($answer) || !$obj($answer['details'] ?? null) || !$obj($answer['data'] ?? null)) {
            return $bad('malformed', "Moodle's answer for report {$reportId} is not a report (details and data are missing).");
        }
        $details = $answer['details'];
        $data = $answer['data'];
        $id = $details['id'] ?? null;
        if (!(is_int($id) || (is_string($id) && ctype_digit($id))) || (int) $id !== $reportId) {
            return $bad('wrong_report', "Moodle answered for a different report than {$reportId}.");
        }
        $source = $details['source'] ?? null;
        if (!is_string($source) || !preg_match('/^[a-z0-9_\\\\]{3,200}$/i', $source)) {
            return $bad('malformed', "Moodle's answer for report {$reportId} does not say which report source it uses.");
        }
        if (!in_array($source, $m['sources'], true)) {
            $want = implode(' or ', array_map(static fn ($s) => '"' . self::sourceName($s) . '"', $m['sources']));
            return $bad('wrong_source', "Report {$reportId} is built on the \"" . self::sourceName($source) . "\" source; {$m['label']} needs a report built on {$want}.");
        }
        $headers = $data['headers'] ?? null;
        $rows = $data['rows'] ?? null;
        $total = $data['totalrowcount'] ?? null;
        if (!is_array($headers) || !array_is_list($headers) || !is_array($rows) || !array_is_list($rows) || !is_int($total)) {
            return $bad('malformed', "Moodle's answer for report {$reportId} is incomplete (headers, rows or row count missing).");
        }
        if (count($headers) !== 1) {
            return $bad('not_aggregate', "Report {$reportId} has " . count($headers) . ' columns. A metric report must have exactly one column: a count.');
        }
        if ($total !== 1 || count($rows) !== 1) {
            $n = max($total, count($rows));
            return $bad('not_aggregate', $n === 0
                ? "Report {$reportId} returned no rows. A count-only report always returns one row (0 when nothing matches): check that its only column is a count."
                : "Report {$reportId} returned {$n} rows. A metric report must return one row: a count, with no other columns.");
        }
        $row = $rows[0];
        $cols = is_array($row) ? ($row['columns'] ?? null) : null;
        if (!is_array($cols) || !array_is_list($cols) || count($cols) !== 1) {
            return $bad('malformed', "Moodle's answer for report {$reportId} has a row without exactly one value.");
        }
        $v = $cols[0];
        $value = match (true) {
            is_int($v) => $v,
            is_string($v) && preg_match('/^\d{1,12}$/', trim($v)) === 1 => (int) trim($v),
            default => null,
        };
        if ($value === null || $value < 0 || $value > self::MAX_VALUE) {
            return $bad('bad_value', "Report {$reportId}'s value is not a whole number of 0 or more, so it is not a count.");
        }
        return ['ok' => true, 'value' => $value, 'problem' => null, 'message' => 'Read ' . number_format($value) . " from report {$reportId}."];
    }

    /**
     * Cross-checks between metrics, to catch learners or courses counted twice or reports with different conditions.
     * A "fail" rejects the whole sync (the previous snapshot stays); a "warn" is shown.
     * @param array<string, ?int> $v metric => validated value (null = not read)
     * @return list<array{id: string, label: string, status: string, message: string}>
     */
    public static function consistency(array $v): array
    {
        $checks = [];
        $parts = static function (string $id, string $what, ?int $total, array $named) use (&$checks): void {
            $label = ucfirst($what) . ' add up';
            $known = array_filter($named, static fn ($x) => $x !== null);
            if ($total === null || $known === []) {
                $checks[] = ['id' => $id, 'label' => $label, 'status' => 'skip', 'message' => "Not checked: the {$what} total and at least one part are needed."];
                return;
            }
            foreach ($known as $name => $x) {
                if ($x > $total) {
                    $checks[] = ['id' => $id, 'label' => $label, 'status' => 'fail', 'message' => "{$name} (" . number_format($x) . ") is more than the total (" . number_format($total) . "): a report counts some {$what} twice or uses other conditions."];
                    return;
                }
            }
            if (count($known) === count($named)) {
                $sum = array_sum($known);
                $names = implode(' + ', array_keys($named));
                $checks[] = $sum === $total
                    ? ['id' => $id, 'label' => $label, 'status' => 'pass', 'message' => "{$names} = total (" . number_format($total) . ').']
                    : ['id' => $id, 'label' => $label, 'status' => 'fail', 'message' => "{$names} = " . number_format($sum) . ', but the total is ' . number_format($total) . ": a report counts some {$what} twice, misses some, or uses other conditions."];
                return;
            }
            $checks[] = ['id' => $id, 'label' => $label, 'status' => 'pass', 'message' => 'No part is more than the total (not every part is configured, so the sum is not checked).'];
        };
        $parts('learners_add_up', 'learners', $v['learners_total'] ?? null, ['Active' => $v['learners_active'] ?? null, 'Suspended' => $v['learners_suspended'] ?? null]);
        $parts('courses_add_up', 'courses', $v['courses_total'] ?? null, ['Active' => $v['courses_active'] ?? null, 'Inactive' => $v['courses_inactive'] ?? null]);
        $e = $v['enrolments_total'] ?? null;
        $c = $v['completions_total'] ?? null;
        $checks[] = match (true) {
            $e === null || $c === null => ['id' => 'completions_within_enrolments', 'label' => 'Completions within enrolments', 'status' => 'skip', 'message' => 'Not checked: enrolments and completions are both needed.'],
            $c <= $e => ['id' => 'completions_within_enrolments', 'label' => 'Completions within enrolments', 'status' => 'pass', 'message' => 'Completions (' . number_format($c) . ') are not more than enrolments (' . number_format($e) . ').'],
            default => ['id' => 'completions_within_enrolments', 'label' => 'Completions within enrolments', 'status' => 'warn', 'message' => 'Completions (' . number_format($c) . ') are more than enrolments (' . number_format($e) . '). Moodle keeps completions after unenrolment, so the reports may use different conditions.'],
        };
        return $checks;
    }

    /** A read that may be tried again: no answer (timeout, connection, DNS) or an HTTP 5xx. Never a Moodle refusal. */
    public static function retryable(MoodleException $e): bool
    {
        return ($e->kind === MoodleException::TRANSPORT && in_array($e->reason, ['timeout', 'connect', 'network', 'dns'], true))
            || ($e->reason === 'http_error' && ($e->httpStatus ?? 0) >= 500);
    }

    /** A failure that concerns the whole connection or token, so the remaining reports are not requested. */
    public static function stopsSync(MoodleException $e): bool
    {
        return $e->kind === MoodleException::AUTH || $e->kind === MoodleException::REFUSED
            || in_array($e->reason, ['tls', 'redirect', 'webservices_disabled', 'not_found', 'not_json', 'http_refused', 'too_large'], true)
            || in_array($e->errorcode, ['sitemaintenance', 'servicerequireslogin'], true);
    }

    /**
     * What a failed retrieve means for one report (Moodle error codes from the 5.0 source and the REST server).
     * problem: missing_permission | report_missing | request_failed.
     * @return array{problem: string, message: string}
     */
    public static function explain(MoodleException $e, int $reportId): array
    {
        $code = $e->errorcode ?? '';
        return match (true) {
            in_array($code, ['nopermissions', 'errorreportview', 'errorreportaccess', 'requireloginerror'], true) => ['problem' => 'missing_permission',
                'message' => "The Moodle service account may not view report {$reportId} ({$code}). Add the account to the report's audience and check it holds moodle/reportbuilder:view (X7)."],
            in_array($code, ['invalidrecord', 'invalidreport', 'reportnotfound'], true) => ['problem' => 'report_missing',
                'message' => "Moodle has no report {$reportId} ({$code}): check the report ID in the reporting set-up."],
            $code === 'accessexception' => ['problem' => 'missing_permission',
                'message' => "Moodle refused the report request (accessexception): {$e->getMessage()} The token's service may lack core_reportbuilder_retrieve_report, or the token expired or is restricted."],
            default => ['problem' => 'request_failed', 'message' => $e->getMessage()],
        };
    }
}
