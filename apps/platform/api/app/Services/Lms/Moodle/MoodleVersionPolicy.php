<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * Which Moodle releases the integration accepts (Stage L2).
 *
 *   too_old         older than MINIMUM: the connection test fails (functions and behaviour were verified against the
 *                   Moodle 5.0 source; branches before 4.5 are also out of security support).
 *   security_ended  a known branch whose security support has ended (e.g. 5.0 on 5 Oct 2026): a warning, not a
 *                   failure. Going live on it needs the owner to accept the risk (plan L-02).
 *   newer           a branch newer than this table: a warning ("not checked against this build").
 *   supported       a known branch still in security support.
 *   unknown         Moodle reported no release: the connection test fails (for token calls Moodle returns the
 *                   release only when the token's external service was found).
 *
 * Dates from https://moodledev.io/general/releases, read 23 December 2026.
 */
final class MoodleVersionPolicy
{
    public const MINIMUM = '4.5';

    /** Branch => last day of security support (YYYY-MM-DD). */
    public const SECURITY_ENDS = [
        '4.1' => '2025-12-08',
        '4.4' => '2025-12-08',
        '4.5' => '2027-10-04',
        '5.0' => '2026-10-05',
        '5.1' => '2027-04-19',
        '5.2' => '2027-10-04',
        '5.3' => '2029-10-01',
    ];

    /** "5.0.2+ (Build: 20250811)" → "5.0"; null when no major.minor can be read. */
    public static function branch(string $release): ?string
    {
        return preg_match('/^\s*(\d{1,2})\.(\d{1,2})(?![0-9])/', $release, $m) ? ((int) $m[1]) . '.' . ((int) $m[2]) : null;
    }

    /**
     * @return array{status: 'supported'|'security_ended'|'too_old'|'newer'|'unknown', branch: ?string, securityEnds: ?string, message: string}
     */
    public static function assess(string $release, ?string $today = null): array
    {
        $today ??= gmdate('Y-m-d');
        $branch = self::branch($release);
        if ($branch === null) {
            return ['status' => 'unknown', 'branch' => null, 'securityEnds' => null,
                'message' => "Moodle did not report a version this build can read, so it can't be checked. The token's external service may be set up incorrectly."];
        }
        if (version_compare($branch, self::MINIMUM, '<')) {
            return ['status' => 'too_old', 'branch' => $branch, 'securityEnds' => self::SECURITY_ENDS[$branch] ?? null,
                'message' => "Moodle {$branch} is not supported by this integration (needs " . self::MINIMUM . ' or newer). Ask the TST LMS administrator about upgrading.'];
        }
        $ends = self::SECURITY_ENDS[$branch] ?? null;
        $latest = array_key_last(self::SECURITY_ENDS);
        if ($ends === null) {
            return version_compare($branch, (string) $latest, '>')
                ? ['status' => 'newer', 'branch' => $branch, 'securityEnds' => null,
                    'message' => "Moodle {$branch} is newer than the releases this build was checked against (up to {$latest}). Test each capability before switching it on."]
                // A branch Moodle never released as a separate line (e.g. 4.6): treated like a newer one.
                : ['status' => 'newer', 'branch' => $branch, 'securityEnds' => null,
                    'message' => "Moodle {$branch} is not in this build's release table. Test each capability before switching it on."];
        }
        if ($ends < $today) {
            return ['status' => 'security_ended', 'branch' => $branch, 'securityEnds' => $ends,
                'message' => "Moodle {$branch} no longer receives security fixes (support ended {$ends}). The owner must accept that risk before going live, or the LMS should be upgraded."];
        }
        return ['status' => 'supported', 'branch' => $branch, 'securityEnds' => $ends,
            'message' => "Moodle {$branch} is supported (security fixes until {$ends})."];
    }
}
