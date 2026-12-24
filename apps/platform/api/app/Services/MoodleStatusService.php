<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Services\Lms\Moodle\MoodleCapabilities as Caps;
use App\Services\Lms\Moodle\MoodleReportMetrics as Metrics;
use App\Services\Lms\Moodle\MoodleVersionPolicy;
use App\Services\MoodleIntegrationService as Moodle;

/**
 * Moodle integration status and operational readiness (Stage L7, docs/architecture/PHASE_L7_IMPLEMENTATION_REPORT.md
 * and MOODLE_INTEGRATION_OPERATIONS.md). Super Admin only (GET /api/lms/moodle/status). Read-only: it reads the
 * platform's own records of the L1–L6 work and never contacts Moodle, never returns a token, a Moodle user ID or
 * learner data.
 *
 * Every area gets one status:
 *   blocked       something prevents use now (a switch off, no passing test, a missing function, decision D7...);
 *   warning       usable, but something needs attention (a stale test, an unsupported Moodle release, failures);
 *   not_verified  nothing blocks it here, but its staging validation has not been signed off;
 *   ready         nothing blocks it AND the owner signed off its staging validation (LMS_STAGING_VERIFIED).
 * READY is therefore impossible before staging validation. Production activation is BLOCKED while any blocker remains.
 */
final class MoodleStatusService
{
    public const READY = 'ready';
    public const WARNING = 'warning';
    public const BLOCKED = 'blocked';
    public const NOT_VERIFIED = 'not_verified';

    /** Areas that need staging validation, in screen order. */
    public const AREAS = ['connection', 'reporting', 'mapping', 'enrolment', 'progress'];
    private const LABELS = ['connection' => 'Connection', 'reporting' => 'Reporting (KPI totals)', 'mapping' => 'Course mapping',
        'enrolment' => 'Enrolment', 'progress' => 'Progress tracking'];

    /** @return list<string> areas listed in LMS_STAGING_VERIFIED */
    public static function stagingVerified(): array
    {
        $v = (array) Config::get('app.lms.staging_verified', []);
        return array_values(array_intersect(self::AREAS, array_map('strval', $v)));
    }

    private static function iso(?string $at): ?string
    {
        return $at ? AuthService::iso($at) : null;
    }

    /** Hours since a database (UTC) time. */
    private static function hoursOld(?string $at): ?float
    {
        return $at ? (time() - (int) strtotime($at . ' UTC')) / 3600 : null;
    }

    /** Hours since an ISO 8601 time from a view. */
    private static function hoursSince(?string $iso): ?float
    {
        return $iso ? (time() - (int) strtotime($iso)) / 3600 : null;
    }

    private static function check(string $label, string $status, string $message): array
    {
        return ['label' => $label, 'status' => $status, 'message' => $message];
    }

    /** Area status from its checks (ok | warning | blocked) and the staging sign-off. */
    private static function area(string $key, array $checks, ?string $lastSuccessIso, array $staging, string $summary): array
    {
        $statuses = array_column($checks, 'status');
        $verified = in_array($key, $staging, true);
        $status = match (true) {
            in_array(self::BLOCKED, $statuses, true) => self::BLOCKED,
            in_array(self::WARNING, $statuses, true) => self::WARNING,
            !$verified => self::NOT_VERIFIED,
            default => self::READY,
        };
        if (!$verified) {
            $checks[] = self::check('Staging validation', self::NOT_VERIFIED, 'Not signed off. This area is never shown READY until its staging checks pass and the owner lists it in LMS_STAGING_VERIFIED.');
        } else {
            $checks[] = self::check('Staging validation', 'ok', 'Signed off (listed in LMS_STAGING_VERIFIED).');
        }
        return ['key' => $key, 'label' => self::LABELS[$key], 'status' => $status, 'summary' => $summary, 'stagingVerified' => $verified,
            'lastSuccessAt' => $lastSuccessIso, 'checks' => $checks];
    }

    /** The checks every capability-based area shares: switched on, own test passing and fresh. */
    private static function capabilityChecks(array $cap): array
    {
        $out = [];
        if (!$cap['testable']) {
            return [self::check($cap['label'] . ' capability', self::BLOCKED, (string) $cap['blockedReason'])];
        }
        if (!empty($cap['ownTokenRequired']) && !$cap['hasOwnToken']) {
            $out[] = self::check('Own read-only token', self::BLOCKED, $cap['label'] . ' must have its own read-only token (no enrolment or account function). None is stored.');
        }
        $t = $cap['lastTest'];
        $age = $t ? self::hoursSince((string) $t['at']) : null;
        $out[] = match (true) {
            $t === null => self::check('Capability test', self::BLOCKED, 'Never tested. Test it on LMS → Moodle.'),
            !$t['ok'] => self::check('Capability test', self::BLOCKED, 'The last test failed: ' . ($t['message'] ?? '')),
            $age !== null && $age > Moodle::TEST_VALID_HOURS => self::check('Capability test', self::WARNING, 'Passed, but more than ' . Moodle::TEST_VALID_HOURS . ' hours ago: test again before use.'),
            default => self::check('Capability test', 'ok', 'Passed ' . (string) $t['at'] . '.'),
        };
        $out[] = $cap['enabled']
            ? self::check('Capability switch', 'ok', 'Switched on ' . (string) $cap['enabledAt'] . '.')
            : self::check('Capability switch', self::BLOCKED, 'Switched off. It can be switched on only after its own test passes.');
        if ($cap['missingFunctions']) {
            $out[] = self::check('Moodle functions', self::BLOCKED, 'Missing from the token: ' . implode(', ', $cap['missingFunctions']) . '.');
        }
        return $out;
    }

    /** GET /api/lms/moodle/status — Super Admin. */
    public static function view(): array
    {
        $m = Moodle::publicView();
        $c = $m['connection'];
        $caps = [];
        foreach ($m['capabilities'] as $cap) {
            $caps[$cap['key']] = $cap;
        }
        $staging = self::stagingVerified();
        $rotation = (int) Config::get('app.lms.token_rotation_days', 180);
        $settings = DB::first('SELECT token_updated_at FROM lms_moodle_settings WHERE id = 1');

        // ---------------------------------------------------------------- connection
        $conn = [];
        $conn[] = $m['integrationAllowed']
            ? self::check('LMS traffic', 'ok', 'LMS_INTEGRATION_ALLOWED is on: the server may contact Moodle.')
            : self::check('LMS traffic', self::BLOCKED, 'LMS_INTEGRATION_ALLOWED is off on this server: nothing is sent to Moodle (the default).');
        $conn[] = $m['encryptionReady']
            ? self::check('Encryption key', 'ok', 'LMS_ENCRYPTION_KEY is set: tokens and Moodle user IDs are stored encrypted.')
            : self::check('Encryption key', self::BLOCKED, 'LMS_ENCRYPTION_KEY is not set: no token can be stored.');
        $conn[] = match (true) {
            !$c['baseUrl'] || !$c['hasToken'] => self::check('Site and token', self::BLOCKED, 'Save the Moodle site address and connection token first.'),
            $c['tokenReadable'] === false => self::check('Site and token', self::BLOCKED, "The stored token can't be decrypted with the server key. Enter it again."),
            default => self::check('Site and token', 'ok', 'Site ' . $c['baseUrl'] . ', token ' . (string) $c['maskedToken'] . '.'),
        };
        $t = $c['lastTest'];
        $age = $t ? self::hoursSince((string) $t['at']) : null;
        $conn[] = match (true) {
            $t === null => self::check('Connection test', self::BLOCKED, 'Never tested.'),
            !$t['ok'] => self::check('Connection test', self::BLOCKED, 'The last test failed: ' . ($t['message'] ?? '')),
            $age !== null && $age > Moodle::TEST_VALID_HOURS => self::check('Connection test', self::WARNING, 'Passed, but more than ' . Moodle::TEST_VALID_HOURS . ' hours ago.'),
            default => self::check('Connection test', 'ok', 'Passed ' . (string) $t['at'] . '.'),
        };
        $tokenAgeDays = $settings && $settings['token_updated_at'] ? (int) floor((self::hoursOld((string) $settings['token_updated_at']) ?? 0) / 24) : null;
        if ($tokenAgeDays !== null) {
            $conn[] = $tokenAgeDays > $rotation
                ? self::check('Token age', self::WARNING, "The connection token was saved {$tokenAgeDays} days ago: rotation is due (every {$rotation} days, LMS_TOKEN_ROTATION_DAYS).")
                : self::check('Token age', 'ok', "Saved {$tokenAgeDays} days ago (rotation every {$rotation} days).");
        }
        $areas = [self::area('connection', $conn, $c['lastSuccessAt'], $staging,
            'The server-side connection to the TST LMS (L1–L2).')];

        // ---------------------------------------------------------------- version
        $vs = $c['versionSupport'];
        $version = [
            'release' => $c['siteRelease'],
            'expected' => $c['expectedVersion'],
            'matchesExpected' => $c['versionMatches'],
            'support' => $vs,
            'status' => match ($vs['status'] ?? null) {
                'too_old' => self::BLOCKED,
                'security_ended', 'newer' => self::WARNING,
                'supported' => $c['versionMatches'] === false ? self::WARNING : (in_array('connection', $staging, true) ? self::READY : self::NOT_VERIFIED),
                default => self::NOT_VERIFIED, // no release known yet
            },
        ];

        // ---------------------------------------------------------------- reporting (L3)
        $rep = self::capabilityChecks($caps['kpi_reporting']);
        $total = count(Metrics::keys());
        $configured = (int) DB::value('SELECT COUNT(*) FROM lms_moodle_report_metrics WHERE report_id IS NOT NULL AND confirmed_at IS NOT NULL');
        $rep[] = $configured >= $total
            ? self::check('Reports', 'ok', "All {$total} count-only reports are set and confirmed.")
            : self::check('Reports', self::BLOCKED, "{$configured} of {$total} count-only Moodle reports are set and confirmed (X7: the TST LMS administrator creates them).");
        $lastRep = DB::first("SELECT status, finished_at, message FROM lms_moodle_report_syncs WHERE status <> 'running' ORDER BY id DESC LIMIT 1");
        $okRep = DB::value("SELECT MAX(finished_at) FROM lms_moodle_report_syncs WHERE status = 'succeeded'");
        if ($lastRep !== null && $lastRep['status'] === 'failed') {
            $rep[] = self::check('Last sync', self::WARNING, 'The last reporting sync failed: ' . (string) $lastRep['message']);
        } elseif ($lastRep !== null) {
            $rep[] = self::check('Last sync', 'ok', 'The last reporting sync succeeded.');
        }
        $areas[] = self::area('reporting', $rep, self::iso($okRep !== null ? (string) $okRep : null), $staging, 'Count-only Moodle totals for Analytics → Moodle LMS (L3).');

        // ---------------------------------------------------------------- course mapping (L4)
        $map = self::capabilityChecks($caps['course_enrolment']);
        $cs = DB::first('SELECT * FROM lms_moodle_course_settings WHERE id = 1') ?? [];
        $map[] = match (true) {
            empty($cs['catalogue_success_at']) => self::check('Course catalogue', self::BLOCKED, 'The Moodle course catalogue has never been refreshed.'),
            isset($cs['catalogue_refresh_ok']) && (int) $cs['catalogue_refresh_ok'] !== 1 => self::check('Course catalogue', self::WARNING, 'The last catalogue refresh failed: ' . (string) ($cs['catalogue_message'] ?? '')),
            default => self::check('Course catalogue', 'ok', (int) ($cs['catalogue_courses'] ?? 0) . ' Moodle courses at the last refresh.'),
        };
        $active = (int) DB::value("SELECT COUNT(*) FROM lms_moodle_course_map WHERE status = 'active'");
        $map[] = $active > 0
            ? self::check('Course mappings', 'ok', "{$active} active " . ($active === 1 ? 'mapping' : 'mappings') . '.')
            : self::check('Course mappings', self::BLOCKED, 'No platform course is mapped to a Moodle course yet.');
        $visOk = !empty($cs['visibility_confirmed_at']) && ($cs['visibility_site_url'] ?? null) === $c['baseUrl']
            && ($cs['visibility_token_ref'] ?? null) === Moodle::tokenRef('course_enrolment');
        $map[] = $visOk
            ? self::check('Participant visibility', 'ok', 'Confirmed for this site and token (decision D3).')
            : self::check('Participant visibility', self::WARNING, 'Not confirmed for this site and token: enrolment inspection answers UNKNOWN, never "not enrolled", until it is.');
        $areas[] = self::area('mapping', $map, self::iso($cs['catalogue_success_at'] ?? null), $staging, 'Moodle course catalogue, course mapping and read-only enrolment inspection (L4).');

        // ---------------------------------------------------------------- enrolment (L5, D7)
        $enr = self::capabilityChecks($caps['course_enrolment']);
        $enr[] = MoodleEnrolmentService::atomicAvailable()
            ? self::check('Atomic enrol function', 'ok', 'A verified atomic enrol function is available.')
            : self::check('Atomic enrol function', self::BLOCKED, MoodleEnrolmentService::ATOMIC_BLOCKED);
        $enr[] = MoodleEnrolmentService::executionAllowed()
            ? self::check('Execution switch', self::WARNING, 'LMS_ENROLMENT_EXECUTION_ALLOWED is on, but nothing can be sent while the atomic function is missing.')
            : self::check('Execution switch', self::BLOCKED, 'LMS_ENROLMENT_EXECUTION_ALLOWED is off (the default).');
        $role = DB::value('SELECT role_id FROM lms_moodle_enrolment_settings WHERE id = 1');
        $enr[] = $role !== null
            ? self::check('Moodle role', 'ok', 'Role ID ' . (int) $role . ' is set.')
            : self::check('Moodle role', self::BLOCKED, 'The Moodle role ID to assign is not set (it must come from the TST LMS administrator in writing).');
        $okEnr = DB::value("SELECT MAX(completed_at) FROM lms_moodle_enrolment_requests WHERE state = 'succeeded'");
        $areas[] = self::area('enrolment', $enr, self::iso($okEnr !== null ? (string) $okEnr : null), $staging, 'Controlled enrolment of existing Moodle users (L5). Sending is blocked by decision D7.');

        // ---------------------------------------------------------------- progress (L6, D9)
        $pro = self::capabilityChecks($caps['progress_tracking']);
        $links = (int) DB::value('SELECT COUNT(*) FROM lms_moodle_learner_links');
        $verifiedLinks = (int) DB::value("SELECT COUNT(*) FROM lms_moodle_learner_links WHERE verify_state = 'verified'");
        $pro[] = $links > 0
            ? self::check('Learner links', 'ok', "{$links} " . ($links === 1 ? 'learner is' : 'learners are') . " linked, {$verifiedLinks} verified by Moodle.")
            : self::check('Learner links', self::BLOCKED, 'No learner is linked to a Moodle user ID yet.');
        $lastPro = DB::first("SELECT status, message FROM lms_moodle_progress_syncs WHERE status <> 'running' ORDER BY id DESC LIMIT 1");
        $okPro = DB::value("SELECT MAX(finished_at) FROM lms_moodle_progress_syncs WHERE status = 'succeeded'");
        if ($lastPro !== null && $lastPro['status'] !== 'succeeded') {
            $pro[] = self::check('Last sync', self::WARNING, 'The last progress sync was ' . $lastPro['status'] . ': ' . (string) $lastPro['message']);
        } elseif ($lastPro !== null) {
            $pro[] = self::check('Last sync', 'ok', 'The last progress sync succeeded.');
        }
        $areas[] = self::area('progress', $pro, self::iso($okPro !== null ? (string) $okPro : null), $staging, 'Read-only learner progress for Analytics → Moodle Progress (L6), with its own read-only token.');

        // ---------------------------------------------------------------- capabilities
        $capRows = array_map(static fn (array $cap): array => [
            'key' => $cap['key'], 'label' => $cap['label'], 'enabled' => $cap['enabled'], 'testable' => $cap['testable'],
            'inUse' => $cap['inUse'], 'hasOwnToken' => $cap['hasOwnToken'], 'ownTokenRequired' => $cap['ownTokenRequired'] ?? false,
            'lastTest' => $cap['lastTest'], 'blockedReason' => $cap['blockedReason'],
            'status' => !$cap['testable'] ? self::BLOCKED : (!$cap['inUse'] ? 'unused' : ($cap['enabled'] && $cap['lastTest'] && $cap['lastTest']['ok'] ? 'on' : 'off')),
        ], array_values($caps));

        // ---------------------------------------------------------------- monitoring
        $stalledBefore = gmdate('Y-m-d H:i:s', time() - 300);
        $monitoring = [
            'failedLast24h' => $m['errors']['last24h'],
            'failedLast7d' => $m['errors']['last7d'],
            'recentFailures' => $m['errors']['recent'],
            'uncertainEnrolments' => (int) DB::value("SELECT COUNT(*) FROM lms_moodle_enrolment_requests WHERE state = 'uncertain'"),
            'stalledEnrolments' => (int) DB::value("SELECT COUNT(*) FROM lms_moodle_enrolment_requests WHERE state = 'submitting' AND last_attempt_at < ?", [$stalledBefore]),
            'unresolvedOperations' => (int) DB::value("SELECT COUNT(*) FROM lms_operations WHERE status IN ('processing', 'unknown') AND last_attempt_at < ?", [$stalledBefore]),
            'progressRowsWithErrors' => (int) DB::value('SELECT COUNT(*) FROM lms_moodle_progress WHERE last_error IS NOT NULL'),
            'runningSyncs' => (int) DB::value('SELECT COUNT(*) FROM lms_moodle_report_syncs WHERE running_slot = 1') + (int) DB::value('SELECT COUNT(*) FROM lms_moodle_progress_syncs WHERE running_slot = 1'),
            'health' => $m['health'],
        ];
        $monitoring['attention'] = $monitoring['uncertainEnrolments'] + $monitoring['stalledEnrolments'] + $monitoring['unresolvedOperations'] > 0;

        // ---------------------------------------------------------------- audit
        $audit = array_map(static fn (array $a): array => ['action' => $a['action'], 'description' => $a['description'], 'actor' => $a['actor_name'], 'at' => self::iso($a['created_at'])],
            DB::all("SELECT a.action, a.description, a.created_at, u.full_name AS actor_name FROM user_activity_logs a LEFT JOIN users u ON u.id = a.user_id
                      WHERE a.action LIKE 'lms.%' ORDER BY a.id DESC LIMIT 20"));

        // ---------------------------------------------------------------- administrator requirements
        $req = [
            ['id' => 'X3', 'text' => 'A staging LMS with test courses and test learners (completed, not completed, already enrolled, suspended), for the staging checks of every area.', 'met' => in_array('connection', $staging, true)],
            ['id' => 'X2', 'text' => 'A dedicated, non-administrator service account and token for each capability in use; Progress tracking needs its own read-only token (no enrolment or account function).', 'met' => false],
            ['id' => 'D7', 'text' => 'An atomic TST LMS web-service function that enrols an existing user only if the user has no enrolment of any kind in the course, verified on staging. Until then enrolment stays blocked.', 'met' => MoodleEnrolmentService::atomicAvailable()],
            ['id' => 'X7', 'text' => "Count-only report builder reports for the {$total} KPI totals, shared with the reporting account.", 'met' => $configured >= $total],
            ['id' => 'PERM', 'text' => "Permissions: report/completion:view and moodle/course:viewparticipants in mapped courses, learners' email addresses visible to the progress and enrolment accounts, completion enabled for the site, enrol/manual:enrol and the Student role assignment (only once D7 is met).", 'met' => false],
            ['id' => 'ROLE', 'text' => 'The Student role ID to assign, in writing.', 'met' => $role !== null],
            ['id' => 'X1', 'text' => 'The contact subscription plugin specification (contact subscription stays blocked until then).', 'met' => false],
        ];
        foreach ($caps as $cap) {
            if ($cap['testable'] && $cap['inUse'] && $cap['missingFunctions']) {
                $req[] = ['id' => 'FN-' . $cap['key'], 'text' => 'Add ' . implode(', ', $cap['missingFunctions']) . " to the {$cap['label']} token's web service.", 'met' => false];
            }
        }
        if (in_array($version['support']['status'] ?? null, ['security_ended', 'too_old'], true)) {
            $req[] = ['id' => 'UPGRADE', 'text' => (string) $version['support']['message'], 'met' => false];
        }

        // ---------------------------------------------------------------- blockers
        $blockers = [];
        foreach ($areas as $a) {
            foreach ($a['checks'] as $k) {
                if ($k['status'] === self::BLOCKED) {
                    $blockers[] = ['area' => $a['label'], 'label' => $k['label'], 'message' => $k['message']];
                }
            }
        }
        if ($version['status'] === self::BLOCKED) {
            $blockers[] = ['area' => 'Moodle version', 'label' => 'Release', 'message' => (string) ($version['support']['message'] ?? '')];
        }
        $unverified = array_values(array_diff(self::AREAS, $staging));
        if ($unverified !== []) {
            $blockers[] = ['area' => 'Staging', 'label' => 'Staging validation', 'message' => 'Not signed off for: ' . implode(', ', array_map(static fn ($k) => self::LABELS[$k], $unverified)) . '.'];
        }

        $production = match (true) {
            $blockers !== [] => self::BLOCKED,
            in_array(self::WARNING, array_column($areas, 'status'), true) => self::WARNING,
            default => self::READY,
        };
        return [
            'generatedAt' => AuthService::iso(DB::now()),
            'production' => ['status' => $production, 'message' => $production === self::BLOCKED
                ? count($blockers) . ' ' . (count($blockers) === 1 ? 'blocker prevents' : 'blockers prevent') . ' production activation.'
                : ($production === self::WARNING ? 'No blocker, but some areas need attention.' : 'Every area passed its staging validation and nothing blocks activation.')],
            'staging' => ['verified' => $staging, 'setting' => 'LMS_STAGING_VERIFIED', 'areas' => self::AREAS],
            'site' => ['baseUrl' => $c['baseUrl'], 'siteName' => $c['siteName'], 'lastSuccessAt' => $c['lastSuccessAt'], 'tokenAgeDays' => $tokenAgeDays, 'rotationDays' => $rotation],
            'version' => $version,
            'areas' => $areas,
            'capabilities' => $capRows,
            'monitoring' => $monitoring,
            'audit' => $audit,
            'requirements' => $req,
            'blockers' => $blockers,
            'retention' => $m['retention'] + ['progressDays' => (int) (DB::value('SELECT retention_days FROM lms_moodle_progress_settings WHERE id = 1') ?? 365)],
        ];
    }
}
