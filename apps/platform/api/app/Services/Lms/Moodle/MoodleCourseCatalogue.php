<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * The Moodle course catalogue, read-only (Stage L4, docs/architecture/PHASE_L4_IMPLEMENTATION_REPORT.md). Pure: no
 * database, no network — it builds request parameters and validates answers.
 *
 * Source: core_course_get_courses_by_field (Moodle 5.0 course/externallib.php, verified). With no field it returns
 * every course the account may see; with field=id one course. Hidden courses are returned only to an account holding
 * moodle/course:viewhiddencourses or moodle/course:update. For a course whose context the account can't enter,
 * Moodle returns only the public information — without `visible`, `startdate` and `enddate` — so such a course is
 * "unverified" and can't be mapped. The site front page (id 1, format "site") is included by Moodle and dropped here.
 *
 * Kept: id, full name, short name, category id and name, visibility, start and end dates (and group mode, which the
 * enrolment inspection reads but nothing stores). Everything else Moodle sends — summary, files, custom fields and
 * the course contacts (teachers' user IDs and names) — is discarded as soon as the answer is read.
 */
final class MoodleCourseCatalogue
{
    public const FUNCTION = 'core_course_get_courses_by_field';
    public const SITE_COURSE_ID = 1;
    public const MAX_COURSES = 20_000;
    public const SEPARATE_GROUPS = 2;

    /** @return array<string, string> every course (no field), or one course by id */
    public static function params(?int $courseId = null): array
    {
        return $courseId === null ? [] : ['field' => 'id', 'value' => (string) $courseId];
    }

    private static function int(mixed $v): ?int
    {
        if (is_int($v)) {
            return $v;
        }
        return is_string($v) && preg_match('/^\d{1,18}$/', $v) ? (int) $v : null;
    }

    /** Plain text: tags removed (Moodle names may hold multilang spans), entities decoded, control characters dropped. */
    public static function text(mixed $v, int $max = 255): ?string
    {
        if (!is_string($v)) {
            return null;
        }
        $t = html_entity_decode(strip_tags($v), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $t = trim((string) preg_replace('/\s+/u', ' ', (string) preg_replace('/[\x00-\x1F\x7F]/u', ' ', $t)));
        return mb_substr($t, 0, $max);
    }

    /**
     * One course from Moodle's answer, reduced to the fields kept. null = malformed (no usable id or names, or a kept
     * field of the wrong type).
     * @return array{id: int, fullname: string, shortname: string, categoryId: ?int, categoryName: ?string, visible: ?bool, startDate: ?int, endDate: ?int, detailsVerified: bool, groupMode: ?int, site: bool}|null
     */
    public static function course(mixed $c): ?array
    {
        if (!is_array($c) || array_is_list($c)) {
            return null;
        }
        $id = self::int($c['id'] ?? null);
        $full = self::text($c['fullname'] ?? null);
        $short = self::text($c['shortname'] ?? null);
        if ($id === null || $id < 1 || $full === null || $full === '' || $short === null) {
            return null;
        }
        $optInt = static function (array $c, string $k, int $min, int $max): array {
            if (!array_key_exists($k, $c) || $c[$k] === null) {
                return [true, null];
            }
            $v = self::int($c[$k]);
            return $v === null || $v < $min || $v > $max ? [false, null] : [true, $v];
        };
        [$okCat, $cat] = $optInt($c, 'categoryid', 0, PHP_INT_MAX);
        [$okStart, $start] = $optInt($c, 'startdate', 0, PHP_INT_MAX);
        [$okEnd, $end] = $optInt($c, 'enddate', 0, PHP_INT_MAX);
        [$okGroup, $group] = $optInt($c, 'groupmode', 0, 2);
        $visible = null;
        $okVisible = true;
        if (array_key_exists('visible', $c)) {
            $v = $c['visible'];
            $okVisible = in_array($v, [0, 1, '0', '1', true, false], true);
            $visible = $okVisible ? ($v === true || $v === 1 || $v === '1') : null;
        }
        $catName = array_key_exists('categoryname', $c) ? self::text($c['categoryname']) : null;
        if (!$okCat || !$okStart || !$okEnd || !$okGroup || !$okVisible || (array_key_exists('categoryname', $c) && $c['categoryname'] !== null && $catName === null)) {
            return null;
        }
        $format = is_string($c['format'] ?? null) ? $c['format'] : null;
        return [
            'id' => $id, 'fullname' => $full, 'shortname' => $short,
            'categoryId' => $cat, 'categoryName' => $catName !== '' ? $catName : null,
            'visible' => $visible,
            'startDate' => $start ?: null, 'endDate' => $end ?: null,
            // Full course information (visibility and dates) is sent only when the account can enter the course.
            'detailsVerified' => $visible !== null && array_key_exists('startdate', $c),
            'groupMode' => $group,
            'site' => $id === self::SITE_COURSE_ID || $format === 'site',
        ];
    }

    /**
     * Validates a whole answer. All or nothing: one malformed course or a repeated id rejects the answer.
     * @return array{ok: bool, courses: list<array<string, mixed>>, siteCourses: int, warnings: int, problem: ?string, message: string}
     */
    public static function parse(mixed $answer): array
    {
        $fail = static fn (string $problem, string $message): array => ['ok' => false, 'courses' => [], 'siteCourses' => 0, 'warnings' => 0, 'problem' => $problem, 'message' => $message];
        if (!is_array($answer) || array_is_list($answer) || !array_key_exists('courses', $answer) || !is_array($answer['courses']) || !array_is_list($answer['courses'])) {
            return $fail('malformed', "Moodle's answer is not a course list (expected an object with a \"courses\" list).");
        }
        if (count($answer['courses']) > self::MAX_COURSES) {
            return $fail('too_many', 'Moodle returned more than ' . self::MAX_COURSES . ' courses; the catalogue was not read.');
        }
        $out = [];
        $seen = [];
        $site = 0;
        foreach ($answer['courses'] as $i => $raw) {
            $c = self::course($raw);
            if ($c === null) {
                return $fail('malformed', 'Course entry ' . ($i + 1) . " in Moodle's answer is incomplete or malformed, so the answer was rejected.");
            }
            if (isset($seen[$c['id']])) {
                return $fail('duplicate', "Moodle's answer lists course {$c['id']} twice, so it was rejected.");
            }
            $seen[$c['id']] = true;
            if ($c['site']) {
                $site++;
                continue;
            }
            $out[] = $c;
        }
        $warnings = is_array($answer['warnings'] ?? null) ? count($answer['warnings']) : 0;
        $n = count($out);
        return ['ok' => true, 'courses' => $out, 'siteCourses' => $site, 'warnings' => $warnings, 'problem' => null,
            'message' => "Moodle returned {$n} " . ($n === 1 ? 'course' : 'courses') . '.'];
    }

    /**
     * One course looked up by id: Moodle must return exactly that course.
     * @return array{ok: bool, course: ?array<string, mixed>, problem: ?string, message: string}
     */
    public static function one(mixed $answer, int $courseId): array
    {
        if (is_array($answer) && !array_is_list($answer) && is_array($answer['courses'] ?? null) && array_is_list($answer['courses']) && $answer['courses'] === []) {
            return ['ok' => false, 'course' => null, 'problem' => 'not_found', 'message' => "Moodle did not return course {$courseId}: it doesn't exist, or the service account can't see it."];
        }
        $p = self::parse($answer);
        if (!$p['ok']) {
            return ['ok' => false, 'course' => null, 'problem' => $p['problem'], 'message' => $p['message']];
        }
        if ($p['siteCourses'] > 0 && $courseId === self::SITE_COURSE_ID) {
            return ['ok' => false, 'course' => null, 'problem' => 'site', 'message' => 'Course 1 is the Moodle site front page, not a course.'];
        }
        if (count($p['courses']) !== 1 || $p['courses'][0]['id'] !== $courseId) {
            return ['ok' => false, 'course' => null, 'problem' => 'wrong_course', 'message' => "Moodle's answer did not contain exactly course {$courseId}, so it was rejected."];
        }
        return ['ok' => true, 'course' => $p['courses'][0], 'problem' => null, 'message' => 'Found.'];
    }

    /**
     * Whether a course may be mapped. available = visible, full details seen, not ended. Hidden, ended, unverified,
     * missing (not in the latest catalogue) and the site front page are refused.
     * @param array{visible: ?bool, endDate: ?int, detailsVerified: bool, site?: bool, present?: bool} $c
     * @return array{state: string, mappable: bool, message: string}
     */
    public static function assess(array $c, int $now): array
    {
        [$state, $message] = match (true) {
            ($c['site'] ?? false) === true => ['site', 'This is the Moodle site front page, not a course.'],
            ($c['present'] ?? true) === false => ['missing', 'The course was not in the latest Moodle catalogue: it was deleted, or the service account can no longer see it.'],
            !$c['detailsVerified'] => ['unverified', "Moodle sent only the course's public information (no visibility or dates), so it can't be confirmed as active. The service account needs access to the course."],
            $c['visible'] === false => ['hidden', 'The course is hidden in Moodle.'],
            $c['endDate'] !== null && $c['endDate'] <= $now => ['ended', 'The course ended in Moodle on ' . gmdate('j M Y', $c['endDate']) . ' (UTC).'],
            default => ['available', 'Visible in Moodle and not ended.'],
        };
        return ['state' => $state, 'mappable' => $state === 'available', 'message' => $message];
    }
}
