<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * The Moodle capabilities the platform can switch on, each independently (Stage L1). Every switch starts OFF
 * (migration 033). A capability can be enabled only after its connection test passed: the token works, Moodle lists
 * every function the capability needs, and the token cannot call account-changing functions it does not need.
 *
 * In Stage L1 nothing in the platform uses an enabled capability yet: enrolment, KPI and WeSafety reporting are
 * later stages. Contact subscription can't be tested without sending a contact, so it can't be enabled until the
 * TST LMS administrator has specified the subscribe plugin (TST_CENTRAL_LMS_INTEGRATION_PLAN.md §12, X1).
 *
 * Stage L2: each testable capability also has a read-only permission probe — one call that needs the capability's
 * Moodle permission but returns no learner data (see PROBES). Moodle has no web-service function that lists an
 * account's permissions, so what a probe cannot prove is stated in `limits` and shown to the Super Admin.
 *
 * Stage L4: Course enrolment is used READ-ONLY — Moodle course catalogue, course mapping checks and enrolment
 * inspection (MoodleCourseService). Those also call core_course_get_courses_by_field, which is deliberately NOT added
 * to `required` (that would change the L1/L2 capability test); MoodleCourseService checks for it in the token's tested
 * functions before use and says so. The capability still lists enrol_manual_enrol_users for the later enrolment
 * stage, but MoodleClient refuses to send it in this build.
 *
 * Stage L7 (decision D9): learner progress has its own capability, Progress tracking, which must use its OWN token:
 * read-only, with no enrolment or account function (`ownToken`). Decision D7: enrolment sending stays blocked until
 * an atomic TST LMS enrol function is verified (MoodleClient::enrolOne()).
 */
final class MoodleCapabilities
{
    public const SITE_INFO = 'core_webservice_get_site_info';

    /** Functions that create, change or remove Moodle accounts or enrolments: a token may hold one only if its capability needs it. */
    public const WRITE_FUNCTIONS = [
        'core_user_create_users', 'core_user_update_users', 'core_user_delete_users',
        'enrol_manual_enrol_users', 'enrol_manual_unenrol_users',
    ];

    /** @var array<string, array{label: string, description: string, required: list<string>, writes: list<string>, testable: bool, blocked: ?string, ownToken: bool}> */
    private const ALL = [
        'contact_subscription' => [
            'label' => 'Contact subscription',
            'description' => 'Send consenting website contacts to the TST LMS subscribe endpoint.',
            'required' => [],
            'writes' => [],
            'testable' => false,
            'blocked' => "The subscribe plugin's behaviour is not documented yet (request X1 to the TST LMS administrator), and it can't be tested without sending a contact, so it can't be enabled.",
            'ownToken' => false,
        ],
        'learner_lookup' => [
            'label' => 'Learner lookup',
            'description' => 'Find an existing Moodle account by email address. Read-only: never creates or changes accounts.',
            'required' => [self::SITE_INFO, 'core_user_get_users_by_field'],
            'writes' => [],
            'testable' => true,
            'blocked' => null,
            'ownToken' => false,
        ],
        'course_enrolment' => [
            'label' => 'Course enrolment',
            'description' => 'Moodle course catalogue, course mapping checks and read-only enrolment inspection (Stage L4), and controlled enrolment of eligible learners who already exist in Moodle (Stage L5): sent only while the separate server enrolment execution switch is on (off by default) and after every pre-enrolment check passes. Existing Moodle enrolments are never changed. Stage L7: sending stays blocked until an atomic TST LMS enrol function is verified (decision D7).',
            'required' => [self::SITE_INFO, 'core_enrol_get_course_enrolment_methods', 'core_enrol_get_users_courses', 'core_enrol_get_enrolled_users', 'enrol_manual_enrol_users'],
            'writes' => ['enrol_manual_enrol_users'],
            'testable' => true,
            'blocked' => null,
            'ownToken' => false,
        ],
        'progress_tracking' => [
            'label' => 'Progress tracking',
            'description' => 'Read-only learner progress (course completion state) for Analytics → Moodle Progress (Super Admin, manual sync), through core_user_get_users_by_field and core_enrol_get_users_courses. Needs its own read-only token: no enrolment or account function.',
            'required' => [self::SITE_INFO, 'core_user_get_users_by_field', 'core_enrol_get_users_courses'],
            'writes' => [],
            'testable' => true,
            'blocked' => null,
            'ownToken' => true,
        ],
        'kpi_reporting' => [
            'label' => 'KPI reporting',
            'description' => 'Aggregated Moodle totals for Moodle Analytics (Super Admin, manual sync), from report builder reports. Read-only; no learner records.',
            'required' => [self::SITE_INFO, 'core_reportbuilder_list_reports', 'core_reportbuilder_retrieve_report'],
            'writes' => [],
            'testable' => true,
            'blocked' => null,
            'ownToken' => false,
        ],
        'wesafety_reporting' => [
            'label' => 'WeSafety reporting',
            'description' => 'Aggregated Moodle statistics for WeSafety (a later stage), from report builder reports.',
            'required' => [self::SITE_INFO, 'core_reportbuilder_list_reports', 'core_reportbuilder_retrieve_report'],
            'writes' => [],
            'testable' => true,
            'blocked' => null,
            'ownToken' => false,
        ],
    ];

    /**
     * Read-only permission probes (Stage L2). `params` values of '{self}' are replaced by the service account's own
     * Moodle user id. `shape`: list = the answer must be a JSON list; reports = an object with a `reports` list.
     * @var array<string, array{function: string, params: array<string, mixed>, shape: string, proves: string, limits: string}>
     */
    private const PROBES = [
        'learner_lookup' => [
            'function' => 'core_user_get_users_by_field',
            'params' => ['field' => 'id', 'values' => ['0']],
            'shape' => 'list',
            'proves' => 'The lookup function runs for this token (it asks for a user id that cannot exist, so no learner data is returned).',
            'limits' => "Whether the account may see other users' email addresses (moodle/user:viewdetails) can only be confirmed with a test learner on a staging LMS (X3).",
        ],
        'course_enrolment' => [
            'function' => 'core_enrol_get_users_courses',
            'params' => ['userid' => '{self}'],
            'shape' => 'list',
            'proves' => "The enrolment read functions run for this token (it asks for the service account's own courses, not a learner's).",
            'limits' => 'Enrolling (enrol_manual_enrol_users, enrol/manual:enrol and the student role) is never called by this test; it can only be confirmed on a staging LMS with a test learner and course (X3, X5). Stage L5 sends it only while the server enrolment execution switch is on.',
        ],
        'progress_tracking' => [
            'function' => 'core_enrol_get_users_courses',
            'params' => ['userid' => '{self}'],
            'shape' => 'list',
            'proves' => "The progress read function runs for this token (it asks for the service account's own courses, not a learner's).",
            'limits' => "Whether the account may see learners' completion data (report/completion:view), their courses and their email addresses can only be confirmed with test learners on a staging LMS (X3).",
        ],
        'kpi_reporting' => [
            'function' => 'core_reportbuilder_list_reports',
            'params' => ['page' => 0, 'perpage' => 1],
            'shape' => 'reports',
            'proves' => 'The account holds moodle/reportbuilder:view (Moodle checks it before listing reports; report names only, no learner data).',
            'limits' => 'Access to each custom report depends on its audience, set by the TST LMS administrator (X7).',
        ],
        'wesafety_reporting' => [
            'function' => 'core_reportbuilder_list_reports',
            'params' => ['page' => 0, 'perpage' => 1],
            'shape' => 'reports',
            'proves' => 'The account holds moodle/reportbuilder:view (Moodle checks it before listing reports; report names only, no learner data).',
            'limits' => 'Access to each custom report depends on its audience, set by the TST LMS administrator (X7).',
        ],
    ];

    /** @return array{function: string, params: array<string, mixed>, shape: string, proves: string, limits: string}|null */
    public static function probe(string $key): ?array
    {
        return self::PROBES[$key] ?? null;
    }

    /** @return list<string> */
    public static function keys(): array
    {
        return array_keys(self::ALL);
    }

    public static function exists(string $key): bool
    {
        return isset(self::ALL[$key]);
    }

    /** @return array{label: string, description: string, required: list<string>, writes: list<string>, testable: bool, blocked: ?string, ownToken: bool} */
    public static function get(string $key): array
    {
        return self::ALL[$key] ?? throw new \InvalidArgumentException('Unknown capability.');
    }

    /**
     * What a test result means for a capability, given the functions the site lists for its token.
     * @param list<string> $siteFunctions
     * @return array{ok: bool, missing: list<string>, excess: list<string>, message: string}
     */
    public static function evaluate(string $key, array $siteFunctions): array
    {
        $c = self::get($key);
        if (!$c['testable']) {
            return ['ok' => false, 'missing' => [], 'excess' => [], 'message' => (string) $c['blocked']];
        }
        $missing = array_values(array_diff($c['required'], $siteFunctions));
        $excess = array_values(array_diff(array_intersect(self::WRITE_FUNCTIONS, $siteFunctions), $c['writes']));
        $message = match (true) {
            $missing !== [] => 'Moodle does not allow this token to call: ' . implode(', ', $missing) . '.',
            $excess !== [] => 'This token can also call ' . implode(', ', $excess) . ', which this capability must not have. Ask the TST LMS administrator for a token without them.',
            default => 'Ready: the token works and allows every function this capability needs.',
        };
        return ['ok' => $missing === [] && $excess === [], 'missing' => $missing, 'excess' => $excess, 'message' => $message];
    }
}
