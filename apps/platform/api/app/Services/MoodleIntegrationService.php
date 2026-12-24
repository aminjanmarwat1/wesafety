<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Services\Lms\LmsCrypto;
use App\Services\Lms\LmsOperationLedger;
use App\Services\Lms\Moodle\CurlMoodleTransport;
use App\Services\Lms\Moodle\MoodleCapabilities as Caps;
use App\Services\Lms\Moodle\MoodleClient;
use App\Services\Lms\Moodle\MoodleConnectionVerifier as Verifier;
use App\Services\Lms\Moodle\MoodleException;
use App\Services\Lms\Moodle\MoodleTransport;
use App\Services\Lms\Moodle\MoodleVersionPolicy;

/**
 * Moodle integration foundation (Stage L1; TST_CENTRAL_LMS_INTEGRATION_PLAN.md, PHASE_L1_IMPLEMENTATION_REPORT.md).
 * Super Admin only (routes /api/lms/moodle*). Separate from the existing JSON LMS connector, which is unchanged.
 *
 * Two locks before anything can be switched on:
 *   1. the server allows LMS traffic at all: LMS_INTEGRATION_ALLOWED=true (default false). While it is off, no
 *      request is sent to Moodle — not even a connection test — and no capability can be enabled;
 *   2. per capability: a passing connection test (token works, every needed function allowed, no account-changing
 *      functions it doesn't need) in the last 24 hours, then an explicit "enable" by the Super Admin.
 * Changing the site address or a token clears the affected tests and switches the affected capabilities off.
 *
 * Tokens are stored encrypted (LmsCrypto, AES-256-GCM, LMS_ENCRYPTION_KEY) and are never returned (only whether one
 * is stored and its last 4 characters), never logged and never put in a URL. In this stage nothing in the platform
 * uses an enabled capability, and the only Moodle function ever called is core_webservice_get_site_info.
 *
 * Stage L2 (PHASE_L2_IMPLEMENTATION_REPORT.md): a test now produces named checks (MoodleConnectionVerifier) — site
 * reachable over verified HTTPS, REST web services enabled, token accepted, service account allowed and identified,
 * version supported, Moodle's own address, functions in the token's service — and records the token state and the
 * service account (user name, id, site-administrator flag). A capability test adds its own checks: required
 * functions, least privilege and one read-only permission probe (MoodleCapabilities::probe), so Moodle functions
 * called are core_webservice_get_site_info plus those read-only probes; no account or enrolment is ever changed.
 * The general connection test never passes a capability: a capability can be switched on only after its OWN test
 * passed. A failing connection test (or a token that lost a required function) switches off the capabilities that
 * use the connection token.
 *
 * Stage L3 (PHASE_L3_IMPLEMENTATION_REPORT.md): KPI reporting is the first capability the platform USES — Moodle
 * Analytics (MoodleReportingService) reads aggregate counts with core_reportbuilder_retrieve_report. canUse() is the
 * gate: switched on, its own test passed in the last 24 hours, and the last connection test did not fail since.
 * clientFor() builds the client for it (the token is decrypted here and stays inside the client).
 *
 * Stage L4 (PHASE_L4_IMPLEMENTATION_REPORT.md): the Course enrolment capability is used READ-ONLY by the Moodle course
 * catalogue, course mapping checks and enrolment inspection (MoodleCourseService). testedFunctions() tells it which
 * functions the capability's token was seen to allow; tokenRef() identifies the token in use without revealing it, so
 * a confirmation given for one token lapses when the token changes. Nothing enrols: MoodleClient still refuses
 * enrol_manual_enrol_users. purgeOld() keeps operations that an enrolment ownership record points to.
 *
 * Stage L5 (PHASE_L5_IMPLEMENTATION_REPORT.md): clientFor(..., enrol: true) builds the one client that may send an
 * enrolment (MoodleClient::enrolOne, itself refused unless LMS_ENROLMENT_EXECUTION_ALLOWED is on); only
 * MoodleEnrolmentService asks for it, after every mandatory check. connectionTest() exposes the last connection test
 * (pass and time) so enrolment can require one inside the TEST_VALID_HOURS window.
 */
final class MoodleIntegrationService
{
    public const TEST_VALID_HOURS = 24;
    private const MASK = '••••••••';

    private static ?MoodleTransport $transport = null;

    /** Test seam: a fake transport for automated tests (never set in normal operation). */
    public static function useTransport(?MoodleTransport $transport): void
    {
        self::$transport = $transport;
    }

    public static function integrationAllowed(): bool
    {
        return (bool) Config::get('app.lms.integration_allowed', false);
    }

    private static function production(): bool
    {
        return Config::get('app.env', 'production') === 'production';
    }

    // ================================================================== state

    /** @return array<string, mixed> */
    private static function settings(): array
    {
        return DB::first('SELECT * FROM lms_moodle_settings WHERE id = 1') ?? [
            'base_url' => null, 'token_encrypted' => null, 'token_last4' => null, 'token_updated_at' => null,
            'expected_version' => null, 'site_release' => null, 'site_version' => null, 'site_functions' => null,
            'last_test_at' => null, 'last_test_ok' => null, 'last_test_message' => null, 'last_success_at' => null,
            'updated_at' => null, 'token_state' => null, 'account_username' => null, 'account_userid' => null,
            'account_is_admin' => null, 'site_name' => null, 'site_url_reported' => null, 'last_test_errorcode' => null,
            'last_checks' => null,
        ];
    }

    /** @return array<string, array<string, mixed>> every capability (a missing row reads as OFF, never tested) */
    private static function capabilityRows(): array
    {
        $rows = [];
        foreach (DB::all('SELECT * FROM lms_moodle_capabilities') as $r) {
            $rows[(string) $r['capability']] = $r;
        }
        $out = [];
        foreach (Caps::keys() as $k) {
            $out[$k] = $rows[$k] ?? [
                'capability' => $k, 'enabled' => 0, 'token_encrypted' => null, 'token_last4' => null, 'token_updated_at' => null,
                'last_test_at' => null, 'last_test_ok' => null, 'last_test_message' => null, 'missing_functions' => null,
                'excess_functions' => null, 'enabled_at' => null, 'token_state' => null, 'account_username' => null,
                'account_userid' => null, 'account_is_admin' => null, 'site_release' => null, 'site_functions' => null,
                'last_test_errorcode' => null, 'last_checks' => null,
            ];
        }
        return $out;
    }

    private static function capabilityRow(string $key): array
    {
        return self::capabilityRows()[$key];
    }

    /** @return list<string> */
    private static function csv(?string $v): array
    {
        return $v === null || $v === '' ? [] : array_values(array_filter(explode(',', $v)));
    }

    /**
     * Whether a capability may be switched on now, and why not.
     * @return array{0: bool, 1: ?string}
     */
    private static function canEnable(string $key, array $row, array $s): array
    {
        $c = Caps::get($key);
        $token = $row['token_encrypted'] ?? $s['token_encrypted'];
        return match (true) {
            !self::integrationAllowed() => [false, 'The server does not allow LMS traffic (LMS_INTEGRATION_ALLOWED is off).'],
            !$c['testable'] => [false, (string) $c['blocked']],
            $c['ownToken'] && $row['token_encrypted'] === null => [false, "{$c['label']} needs its own read-only token (no enrolment or account function): it never uses the connection token. Add its token first."],
            !$s['base_url'] => [false, 'Save the Moodle site address first.'],
            $token === null => [false, 'Add a Moodle token first.'],
            LmsCrypto::decrypt($token) === null => [false, "The stored token can't be decrypted with the server's LMS_ENCRYPTION_KEY. Enter it again."],
            (int) ($row['last_test_ok'] ?? 0) !== 1 => [false, 'Run a successful connection test for this capability first.'],
            strtotime((string) $row['last_test_at'] . ' UTC') < time() - self::TEST_VALID_HOURS * 3600 => [false, 'The last successful test is older than 24 hours. Test again.'],
            default => [true, null],
        };
    }

    private static function versionMatches(string $expected, string $release): bool
    {
        return Verifier::versionMatches($expected, $release);
    }

    /** @return array<string, mixed> the stored JSON of the last test's checks ({} when none) */
    private static function decodeChecks(?string $json): array
    {
        $v = $json ? json_decode($json, true) : null;
        return is_array($v) ? $v : [];
    }

    /** @return array{username: string, userId: ?int, isSiteAdmin: bool}|null */
    private static function account(array $row): ?array
    {
        if (($row['account_username'] ?? null) === null) {
            return null;
        }
        return ['username' => (string) $row['account_username'], 'userId' => $row['account_userid'] !== null ? (int) $row['account_userid'] : null, 'isSiteAdmin' => (int) $row['account_is_admin'] === 1];
    }

    /** none | unreadable | untested | valid | invalid | refused | account_blocked | unverified — never the token. */
    private static function tokenState(?string $encrypted, ?string $stored): string
    {
        return match (true) {
            $encrypted === null => 'none',
            LmsCrypto::decrypt($encrypted) === null => 'unreadable',
            $stored === null || $stored === '' => 'untested',
            default => $stored,
        };
    }

    private static function iso(?string $at): ?string
    {
        return $at ? AuthService::iso($at) : null;
    }

    // ================================================================== GET

    /** GET /api/lms/moodle — Super Admin. Status, capabilities, last sync, errors and health; never a token. */
    public static function publicView(): array
    {
        $s = self::settings();
        $hasToken = $s['token_encrypted'] !== null;
        $readable = $hasToken ? LmsCrypto::decrypt($s['token_encrypted']) !== null : null;
        $connChecks = self::decodeChecks($s['last_checks']);
        $status = match (true) {
            !$s['base_url'] || !$hasToken => 'not_configured',
            $readable === false => 'token_unreadable',
            $s['last_test_at'] === null => 'not_tested',
            (int) $s['last_test_ok'] === 1 => 'connected',
            in_array($s['token_state'], ['invalid', 'refused', 'account_blocked'], true) => 'auth_failed',
            default => 'failed',
        };
        $caps = [];
        foreach (self::capabilityRows() as $key => $row) {
            $c = Caps::get($key);
            $own = $row['token_encrypted'] !== null;
            [$can, $why] = self::canEnable($key, $row, $s);
            $capChecks = self::decodeChecks($row['last_checks']);
            $caps[] = [
                'key' => $key, 'label' => $c['label'], 'description' => $c['description'],
                'enabled' => (int) $row['enabled'] === 1,
                'testable' => $c['testable'], 'blockedReason' => $c['blocked'],
                'hasOwnToken' => $own,
                // Stage L7 (D9): a capability that must use its own token (never the connection token).
                'ownTokenRequired' => $c['ownToken'],
                'maskedToken' => $own ? self::MASK . ($row['token_last4'] ?? '') : null,
                'ownTokenReadable' => $own ? LmsCrypto::decrypt($row['token_encrypted']) !== null : null,
                'requiredFunctions' => $c['required'],
                'missingFunctions' => self::csv($row['missing_functions']),
                'excessFunctions' => self::csv($row['excess_functions']),
                'lastTest' => $row['last_test_at'] ? ['at' => self::iso($row['last_test_at']), 'ok' => (int) $row['last_test_ok'] === 1, 'message' => $row['last_test_message']] : null,
                'enabledAt' => self::iso($row['enabled_at']),
                'canEnable' => $can, 'cannotEnableReason' => $why,
                // Stage L2: what the capability's own test found.
                'checks' => array_values((array) ($capChecks['checks'] ?? [])),
                'problem' => $capChecks['problem'] ?? null,
                'lastErrorcode' => $row['last_test_errorcode'],
                'tokenState' => $own ? self::tokenState($row['token_encrypted'], $row['token_state']) : null,
                'account' => $own ? self::account($row) : null,
                'siteRelease' => $own ? $row['site_release'] : null,
                'functionsAvailable' => $own ? count(self::csv($row['site_functions'])) : null,
                'probe' => ($p = Caps::probe($key)) ? ['function' => $p['function'], 'proves' => $p['proves'], 'limits' => $p['limits']] : null,
                // Stage L3: KPI reporting feeds Moodle Analytics (manual sync). Stage L4: course enrolment is used
                // read-only (course catalogue, mapping checks, enrolment inspection). Stage L7: Progress tracking feeds
                // Analytics → Moodle Progress. Nothing else uses a capability yet.
                'inUse' => in_array($key, ['kpi_reporting', 'course_enrolment', 'progress_tracking'], true),
            ];
        }
        $last = DB::first('SELECT operation, capability, status, message, created_at FROM lms_sync_log WHERE capability IS NOT NULL ORDER BY id DESC LIMIT 1');
        $since = static fn (int $hours): string => gmdate('Y-m-d H:i:s', time() - $hours * 3600);
        $recent = DB::all("SELECT capability, operation, lms_errorcode, message, created_at FROM lms_sync_log WHERE capability IS NOT NULL AND status = 'failed' ORDER BY id DESC LIMIT 5");
        $health = DB::all('SELECT capability, checked_at, ok, latency_ms, message FROM lms_health_checks ORDER BY id DESC LIMIT 10');
        return [
            'integrationAllowed' => self::integrationAllowed(),
            'encryptionReady' => LmsCrypto::ready(),
            'connection' => [
                'status' => $status,
                'baseUrl' => $s['base_url'],
                'hasToken' => $hasToken,
                'maskedToken' => $hasToken ? self::MASK . ($s['token_last4'] ?? '') : null,
                'tokenReadable' => $readable,
                'expectedVersion' => $s['expected_version'],
                'siteRelease' => $s['site_release'],
                'siteVersion' => $s['site_version'],
                'versionMatches' => $s['expected_version'] && $s['site_release'] ? self::versionMatches((string) $s['expected_version'], (string) $s['site_release']) : null,
                'functionsAvailable' => count(self::csv($s['site_functions'])),
                'lastTest' => $s['last_test_at'] ? ['at' => self::iso($s['last_test_at']), 'ok' => (int) $s['last_test_ok'] === 1, 'message' => $s['last_test_message']] : null,
                // Stage L2: authentication and verification details (never the token).
                'tokenState' => self::tokenState($s['token_encrypted'], $s['token_state']),
                'account' => self::account($s),
                'siteName' => $s['site_name'],
                'siteUrlReported' => $s['site_url_reported'],
                'versionSupport' => $s['site_release'] ? MoodleVersionPolicy::assess((string) $s['site_release']) : null,
                'functions' => self::csv($s['site_functions']),
                'checks' => array_values((array) ($connChecks['checks'] ?? [])),
                'failedCheck' => $connChecks['failedCheck'] ?? null,
                'lastErrorcode' => $s['last_test_errorcode'],
                'lastSuccessAt' => self::iso($s['last_success_at']),
                'updatedAt' => self::iso($s['updated_at'] ?? null),
            ],
            'capabilities' => $caps,
            'lastSync' => $last ? ['operation' => $last['operation'], 'capability' => $last['capability'], 'status' => $last['status'], 'message' => $last['message'], 'at' => self::iso($last['created_at'])] : null,
            'errors' => [
                'last24h' => (int) DB::value("SELECT COUNT(*) FROM lms_sync_log WHERE capability IS NOT NULL AND status = 'failed' AND created_at >= ?", [$since(24)]),
                'last7d' => (int) DB::value("SELECT COUNT(*) FROM lms_sync_log WHERE capability IS NOT NULL AND status = 'failed' AND created_at >= ?", [$since(24 * 7)]),
                'recent' => array_map(static fn ($r) => ['at' => self::iso($r['created_at']), 'capability' => $r['capability'], 'operation' => $r['operation'], 'errorcode' => $r['lms_errorcode'], 'message' => $r['message']], $recent),
            ],
            'health' => array_map(static fn ($r) => ['at' => self::iso($r['checked_at']), 'capability' => $r['capability'], 'ok' => (int) $r['ok'] === 1, 'latencyMs' => $r['latency_ms'] !== null ? (int) $r['latency_ms'] : null, 'message' => $r['message']], $health),
            'retention' => ['syncLogDays' => self::logDays(), 'healthDays' => self::healthDays()],
        ];
    }

    // ================================================================== PUT connection

    private static function validToken(string $t): bool
    {
        return (bool) preg_match('/^[A-Za-z0-9_\-]{16,255}$/', $t);
    }

    /** PUT /api/lms/moodle/connection {baseUrl, token?, removeToken?, expectedVersion?} — Super Admin. */
    public static function saveConnection(Request $request): array
    {
        $current = self::settings();
        [$url, $urlError] = MoodleClient::normaliseSiteUrl($request->str('baseUrl'), self::production());
        $token = $request->text('token');
        $remove = $request->input('removeToken') === true;
        $expected = $request->str('expectedVersion');
        $errors = [];
        if ($urlError !== null) {
            $errors['baseUrl'] = $urlError;
        }
        if ($token !== '' && $remove) {
            $errors['token'] = 'Replace the token or remove it, not both.';
        } elseif ($token !== '' && !self::validToken($token)) {
            $errors['token'] = 'Paste the whole Moodle token (16–255 letters, digits, "-" or "_", no spaces).';
        } elseif ($token !== '' && !LmsCrypto::ready()) {
            $errors['token'] = "The server has no LMS_ENCRYPTION_KEY yet, so the token can't be stored safely. Ask whoever runs the server to set it.";
        }
        if ($expected !== '' && (mb_strlen($expected) > 40 || !preg_match('/^[0-9A-Za-z.+\- ()]+$/', $expected))) {
            $errors['expectedVersion'] = 'Enter a version such as 5.0 (up to 40 characters).';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $urlChanged = (string) ($current['base_url'] ?? '') !== (string) $url;
        $tokenChanged = $token !== '' || ($remove && $current['token_encrypted'] !== null);
        $changed = [];
        if ($urlChanged) {
            $changed[] = 'baseUrl';
        }
        if ($tokenChanged) {
            $changed[] = $remove ? 'token removed' : 'token';
        }
        if ((string) ($current['expected_version'] ?? '') !== $expected) {
            $changed[] = 'expectedVersion';
        }
        $actor = $request->userId() ?: null;
        DB::transaction(function () use ($url, $token, $remove, $expected, $urlChanged, $tokenChanged, $changed, $actor, $request): void {
            DB::query('INSERT IGNORE INTO lms_moodle_settings (id) VALUES (1)');
            DB::query('UPDATE lms_moodle_settings SET base_url = ?, expected_version = ?, updated_by = ? WHERE id = 1', [$url, $expected !== '' ? $expected : null, $actor]);
            if ($token !== '') {
                DB::query('UPDATE lms_moodle_settings SET token_encrypted = ?, token_last4 = ?, token_updated_at = ? WHERE id = 1',
                    [LmsCrypto::encrypt($token), mb_substr($token, -4), DB::now()]);
            } elseif ($remove) {
                DB::query('UPDATE lms_moodle_settings SET token_encrypted = NULL, token_last4 = NULL, token_updated_at = ? WHERE id = 1', [DB::now()]);
            }
            if ($urlChanged || $tokenChanged) {
                DB::query('UPDATE lms_moodle_settings SET last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, site_release = NULL, site_version = NULL, site_functions = NULL,
                           token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_name = NULL, site_url_reported = NULL,
                           last_test_errorcode = NULL, last_checks = NULL WHERE id = 1');
                // A new site invalidates every capability; a new connection token those that use it.
                self::resetCapabilities($urlChanged ? null : 'connection-token', $urlChanged ? 'The Moodle site address changed.' : 'The connection token changed.', $actor);
            }
            if ($changed) {
                // Field names only — never values.
                ActivityLogger::log($request, 'lms.moodle_settings_updated', 'Updated the Moodle connection (' . implode(', ', $changed) . ')', null, ['fields' => $changed]);
                self::logSync('settings_updated', 'connection', 'ok', 'Changed: ' . implode(', ', $changed), $actor);
            }
        });
        return self::publicView();
    }

    /**
     * Clears tests and switches off capabilities after a site or token change.
     * $scope: null = every capability; 'connection-token' = those without their own token; else one capability key.
     */
    private static function resetCapabilities(?string $scope, string $reason, ?int $actor): void
    {
        [$where, $params] = match (true) {
            $scope === null => ['1 = 1', []],
            $scope === 'connection-token' => ['token_encrypted IS NULL', []],
            default => ['capability = ?', [$scope]],
        };
        foreach (DB::all("SELECT capability FROM lms_moodle_capabilities WHERE enabled = 1 AND {$where}", $params) as $r) {
            self::logSync('capability_disabled', (string) $r['capability'], 'ok', "Switched off automatically: {$reason}", $actor);
        }
        DB::query("UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, last_test_at = NULL, last_test_ok = NULL,
                   last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL,
                   account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL,
                   last_checks = NULL WHERE {$where}", $params);
    }

    // ================================================================== tests

    /** POST /api/lms/moodle/test — Super Admin. Tests the connection token; re-evaluates capabilities that use it. */
    public static function testConnection(Request $request): array
    {
        return self::runTest('connection', $request->userId() ?: null, $request) + ['settings' => self::publicView()];
    }

    /** POST /api/lms/moodle/capabilities/{key}/test — Super Admin. */
    public static function testCapability(Request $request, string $key): array
    {
        if (!Caps::exists($key)) {
            throw HttpException::notFound('Unknown capability.');
        }
        return self::runTest($key, $request->userId() ?: null, $request) + ['settings' => self::publicView()];
    }

    /**
     * One connection or capability test (Stage L2). Read-only: core_webservice_get_site_info, plus for a capability
     * its permission probe. Nothing is sent while LMS traffic is not allowed. Never switches anything on.
     * @return array{ok: bool, message: string, sent: bool, checks?: list<array<string, string>>}
     */
    private static function runTest(string $target, ?int $actor, ?Request $request): array
    {
        $s = self::settings();
        $row = $target === 'connection' ? null : self::capabilityRow($target);
        if (!self::integrationAllowed()) {
            $msg = 'The server does not allow LMS traffic (LMS_INTEGRATION_ALLOWED is off), so nothing was sent to Moodle.';
            self::logSync('test_connection', $target, 'skipped', $msg, $actor);
            return ['ok' => false, 'message' => $msg, 'sent' => false];
        }
        if ($row !== null && !Caps::get($target)['testable']) {
            return ['ok' => false, 'message' => (string) Caps::get($target)['blocked'], 'sent' => false];
        }
        $ownToken = $row !== null && $row['token_encrypted'] !== null;
        if ($row !== null && Caps::get($target)['ownToken'] && !$ownToken) {
            // Stage L7 (D9): never tested — or used — with the connection token.
            return ['ok' => false, 'message' => Caps::get($target)['label'] . ' needs its own read-only token (no enrolment or account function). Add its token first; nothing was sent to Moodle.', 'sent' => false];
        }
        $stored = $ownToken ? $row['token_encrypted'] : $s['token_encrypted'];
        [$url] = MoodleClient::normaliseSiteUrl((string) ($s['base_url'] ?? ''), self::production());
        if ($url === null || $stored === null) {
            return ['ok' => false, 'message' => 'Save the Moodle site address and token first.', 'sent' => false];
        }
        $token = LmsCrypto::decrypt($stored);
        if ($token === null) {
            return ['ok' => false, 'message' => "The stored token can't be decrypted with the server's LMS_ENCRYPTION_KEY. Enter it again.", 'sent' => false];
        }
        $probe = $row !== null ? Caps::probe($target) : null;
        $allowed = array_values(array_filter([Caps::SITE_INFO, $probe['function'] ?? null]));
        $client = new MoodleClient($url, $token, (int) Config::get('app.lms.timeout_seconds', 10), self::$transport ?? new CurlMoodleTransport(), $allowed);
        unset($token);
        $opKey = LmsOperationLedger::key($target, 'test_connection', bin2hex(random_bytes(12)));
        $run = LmsOperationLedger::run($opKey, $target, 'test_connection', null, false, static fn () => $client->siteDetails(), static fn (array $i) => $i['release'] ?: null);
        $meta = $client->lastMeta();
        $details = $run['outcome'] === 'succeeded' ? $run['result'] : null;
        $error = $run['error'] instanceof MoodleException ? $run['error']
            : ($details === null ? new MoodleException('Unexpected error while testing the Moodle connection.', MoodleException::REMOTE) : null);
        $conn = Verifier::connection($details, $error, $url, $s['expected_version'] !== null ? (string) $s['expected_version'] : null);
        $checks = $conn['checks'];
        $ok = $conn['ok'];
        $message = $conn['message'];
        $problem = $conn['ok'] ? null : 'connection';
        $missing = [];
        $excess = [];
        $errorcode = $error?->errorcode;
        if ($row !== null) {
            if ($details !== null && $conn['ok']) {
                $cap = Verifier::capability($target, $details, static fn (string $fn, array $params) => $client->call($fn, $params));
                $checks = array_merge($checks, $cap['checks']);
                $ok = $cap['ok'];
                $message = $cap['message'];
                $problem = $cap['problem'];
                $missing = $cap['missing'];
                $excess = $cap['excess'];
                $errorcode ??= $client->lastMeta()['errorcode'];
            } else {
                $checks[] = ['id' => 'capability', 'scope' => 'capability', 'label' => 'Capability checks', 'status' => Verifier::SKIP, 'message' => 'Not run: the connection checks for this token failed.'];
            }
        }
        $warnings = count(array_filter($checks, static fn ($c) => $c['status'] === Verifier::WARN));
        // Log text: no service-account name (a failed check's message never contains one).
        $logText = $ok ? Verifier::logMessage(true, null, null, null, $warnings) : $message;
        $now = DB::now();
        DB::query('INSERT INTO lms_health_checks (capability, checked_at, ok, latency_ms, http_status, lms_errorcode, message) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$target, $now, $ok ? 1 : 0, $meta['durationMs'], $meta['httpStatus'], $errorcode, mb_substr($logText, 0, 255)]);
        self::logSync('test_connection', $target, $ok ? 'ok' : 'failed', $logText, $actor, $opKey, $meta['httpStatus'], $errorcode, $meta['durationMs']);
        $json = static fn (array $v): string => (string) json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        if ($target === 'connection') {
            DB::query('INSERT IGNORE INTO lms_moodle_settings (id) VALUES (1)');
            DB::query('UPDATE lms_moodle_settings SET last_test_at = ?, last_test_ok = ?, last_test_message = ?, last_test_errorcode = ?, last_checks = ?, token_state = ? WHERE id = 1',
                [$now, $ok ? 1 : 0, mb_substr($message, 0, 255), $errorcode, $json(['failedCheck' => $conn['failedCheck'], 'versionStatus' => $conn['versionStatus'], 'checks' => $checks]), $conn['tokenState']]);
            if ($details !== null) {
                DB::query('UPDATE lms_moodle_settings SET site_release = ?, site_version = ?, site_functions = ?, site_name = ?, site_url_reported = ?,
                           account_username = ?, account_userid = ?, account_is_admin = ? WHERE id = 1',
                    [$details['release'] ?: null, $details['version'] ?: null, implode(',', $details['functions']) ?: null, $details['siteName'] ?: null,
                     $details['siteUrl'] ?: null, $details['username'] ?: null, $details['userId'], $details['isSiteAdmin'] ? 1 : 0]);
            }
            if ($ok) {
                DB::query('UPDATE lms_moodle_settings SET last_success_at = ? WHERE id = 1', [$now]);
            }
            // The general test never passes a capability. It can only take one away: a failed connection test, or a
            // token that lost a required function or is a site administrator, switches off capabilities using it.
            foreach (self::capabilityRows() as $key => $r) {
                if ($r['token_encrypted'] !== null || !Caps::get($key)['testable'] || Caps::get($key)['ownToken']) {
                    continue;
                }
                DB::query('INSERT IGNORE INTO lms_moodle_capabilities (capability) VALUES (?)', [$key]);
                $e = $details !== null ? Caps::evaluate($key, $details['functions']) : null;
                if ($e !== null) {
                    DB::query('UPDATE lms_moodle_capabilities SET missing_functions = ?, excess_functions = ? WHERE capability = ?',
                        [mb_substr(implode(',', $e['missing']), 0, 1000) ?: null, mb_substr(implode(',', $e['excess']), 0, 1000) ?: null, $key]);
                }
                $lost = !$ok ? 'the connection test failed: ' . $message
                    : ($e !== null && !$e['ok'] ? $e['message'] : ($details['isSiteAdmin'] ? 'the token belongs to a Moodle site administrator.' : null));
                if ($lost !== null) {
                    DB::query('UPDATE lms_moodle_capabilities SET last_test_at = ?, last_test_ok = 0, last_test_message = ?, last_test_errorcode = ?, last_checks = ? WHERE capability = ?',
                        [$now, mb_substr('Failed because ' . $lost, 0, 255), $errorcode, $json(['problem' => $ok ? ($e !== null && $e['missing'] ? 'missing_functions' : 'too_privileged') : 'connection', 'checks' => $checks]), $key]);
                    if ((int) $r['enabled'] === 1) {
                        DB::query('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL WHERE capability = ?', [$key]);
                        self::logSync('capability_disabled', $key, 'ok', 'Switched off automatically: ' . mb_substr($lost, 0, 200), $actor);
                    }
                }
            }
        } else {
            DB::query('INSERT IGNORE INTO lms_moodle_capabilities (capability) VALUES (?)', [$target]);
            DB::query('UPDATE lms_moodle_capabilities SET last_test_at = ?, last_test_ok = ?, last_test_message = ?, last_test_errorcode = ?, last_checks = ?,
                       missing_functions = ?, excess_functions = ? WHERE capability = ?',
                [$now, $ok ? 1 : 0, mb_substr($message, 0, 255), $errorcode, $json(['problem' => $problem, 'checks' => $checks]),
                 mb_substr(implode(',', $missing), 0, 1000) ?: null, mb_substr(implode(',', $excess), 0, 1000) ?: null, $target]);
            if ($ownToken) {
                DB::query('UPDATE lms_moodle_capabilities SET token_state = ? WHERE capability = ?', [$conn['tokenState'], $target]);
                if ($details !== null) {
                    DB::query('UPDATE lms_moodle_capabilities SET account_username = ?, account_userid = ?, account_is_admin = ?, site_release = ?, site_functions = ? WHERE capability = ?',
                        [$details['username'] ?: null, $details['userId'], $details['isSiteAdmin'] ? 1 : 0, $details['release'] ?: null, implode(',', $details['functions']) ?: null, $target]);
                }
            }
            if (!$ok && (int) $row['enabled'] === 1) {
                // A capability that no longer passes its test is switched off.
                DB::query('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL WHERE capability = ?', [$target]);
                self::logSync('capability_disabled', $target, 'ok', 'Switched off automatically: its connection test failed.', $actor);
            }
        }
        if ($request !== null) {
            ActivityLogger::log($request, 'lms.moodle_tested', 'Tested the Moodle connection (' . $target . ') — ' . ($ok ? 'passed' : 'failed'), null, ['target' => $target, 'ok' => $ok]);
        }
        return ['ok' => $ok, 'message' => $message, 'sent' => true, 'checks' => $checks];
    }

    // ================================================================== capabilities

    /** PUT /api/lms/moodle/capabilities/{key} {enabled?: bool, token?: string, removeToken?: bool} — Super Admin. */
    public static function saveCapability(Request $request, string $key): array
    {
        if (!Caps::exists($key)) {
            throw HttpException::notFound('Unknown capability.');
        }
        $enabled = $request->input('enabled');
        $token = $request->text('token');
        $remove = $request->input('removeToken') === true;
        $errors = [];
        if ($enabled !== null && !is_bool($enabled)) {
            $errors['enabled'] = 'Use true or false.';
        }
        if ($token !== '' && $remove) {
            $errors['token'] = 'Replace the token or remove it, not both.';
        } elseif ($token !== '' && !self::validToken($token)) {
            $errors['token'] = 'Paste the whole Moodle token (16–255 letters, digits, "-" or "_", no spaces).';
        } elseif ($token !== '' && !LmsCrypto::ready()) {
            $errors['token'] = "The server has no LMS_ENCRYPTION_KEY yet, so the token can't be stored safely.";
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $actor = $request->userId() ?: null;
        $label = Caps::get($key)['label'];
        DB::query('INSERT IGNORE INTO lms_moodle_capabilities (capability) VALUES (?)', [$key]);
        if ($token !== '' || ($remove && self::capabilityRow($key)['token_encrypted'] !== null)) {
            DB::transaction(function () use ($key, $token, $actor, $request, $label): void {
                DB::query('UPDATE lms_moodle_capabilities SET token_encrypted = ?, token_last4 = ?, token_updated_at = ?, updated_by = ? WHERE capability = ?',
                    [$token !== '' ? LmsCrypto::encrypt($token) : null, $token !== '' ? mb_substr($token, -4) : null, DB::now(), $actor, $key]);
                self::resetCapabilities($key, 'its token changed.', $actor);
                $what = $token !== '' ? 'token' : 'token removed';
                ActivityLogger::log($request, 'lms.moodle_capability_updated', "Updated the Moodle capability {$label} ({$what})", null, ['capability' => $key, 'fields' => [$what]]);
                self::logSync('capability_updated', $key, 'ok', "Changed: {$what}", $actor);
            });
        }
        $row = self::capabilityRow($key);
        if ($enabled === true && (int) $row['enabled'] !== 1) {
            [$can, $why] = self::canEnable($key, $row, self::settings());
            if (!$can) {
                throw HttpException::validation(['enabled' => (string) $why], (string) $why);
            }
            DB::query('UPDATE lms_moodle_capabilities SET enabled = 1, enabled_at = ?, enabled_by = ?, updated_by = ? WHERE capability = ? AND enabled = 0',
                [DB::now(), $actor, $actor, $key]);
            ActivityLogger::log($request, 'lms.moodle_capability_enabled', "Switched on the Moodle capability {$label}", null, ['capability' => $key]);
            self::logSync('capability_enabled', $key, 'ok', "Switched on by the Super Admin ({$label}).", $actor);
        } elseif ($enabled === false && (int) $row['enabled'] === 1) {
            DB::query('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, updated_by = ? WHERE capability = ?', [$actor, $key]);
            ActivityLogger::log($request, 'lms.moodle_capability_disabled', "Switched off the Moodle capability {$label}", null, ['capability' => $key]);
            self::logSync('capability_disabled', $key, 'ok', "Switched off by the Super Admin ({$label}).", $actor);
        }
        return self::publicView();
    }

    // ================================================================== Stage L3: using a capability

    /**
     * Whether a capability may be USED now (Stage L3), and why not. Stricter than canEnable(): it must be switched
     * on, its own test must have passed in the last 24 hours, and the last connection test must not have failed.
     * @return array{0: bool, 1: ?string}
     */
    public static function canUse(string $key): array
    {
        $s = self::settings();
        $row = self::capabilityRow($key);
        $c = Caps::get($key);
        $token = $row['token_encrypted'] ?? $s['token_encrypted'];
        return match (true) {
            !self::integrationAllowed() => [false, 'The server does not allow LMS traffic (LMS_INTEGRATION_ALLOWED is off), so nothing is sent to Moodle.'],
            !$c['testable'] => [false, (string) $c['blocked']],
            $c['ownToken'] && $row['token_encrypted'] === null => [false, "{$c['label']} needs its own read-only token (no enrolment or account function): it never uses the connection token. Add its token first."],
            (int) $row['enabled'] !== 1 => [false, "Switch on the {$c['label']} capability first (LMS → Moodle). It can be switched on only after its own test passes."],
            !$s['base_url'] || $token === null => [false, 'Save the Moodle site address and token first.'],
            LmsCrypto::decrypt($token) === null => [false, "The stored token can't be decrypted with the server's LMS_ENCRYPTION_KEY. Enter it again."],
            (int) ($s['last_test_ok'] ?? 0) !== 1 => [false, 'The last Moodle connection test did not pass. Run a successful connection test first.'],
            (int) ($row['last_test_ok'] ?? 0) !== 1 => [false, "The last {$c['label']} test did not pass. Test the capability again first."],
            strtotime((string) $row['last_test_at'] . ' UTC') < time() - self::TEST_VALID_HOURS * 3600 => [false, "The last successful {$c['label']} test is older than 24 hours. Test the capability again first."],
            default => [true, null],
        };
    }

    /**
     * A Moodle client for a capability that may be used now (Stage L3), limited to $functions (read-only ones; the
     * client refuses account and enrolment functions regardless). Returns [client, null, site URL] or [null, reason, null].
     * Stage L5: $enrol adds MoodleClient::ENROL_FUNCTION, which only MoodleClient::enrolOne() can send.
     * @param list<string> $functions
     * @return array{0: ?MoodleClient, 1: ?string, 2: ?string}
     */
    public static function clientFor(string $key, array $functions, bool $enrol = false): array
    {
        [$ok, $why] = self::canUse($key);
        if (!$ok) {
            return [null, $why, null];
        }
        $s = self::settings();
        $row = self::capabilityRow($key);
        [$url] = MoodleClient::normaliseSiteUrl((string) $s['base_url'], self::production());
        $token = LmsCrypto::decrypt((string) ($row['token_encrypted'] ?? $s['token_encrypted']));
        if ($url === null || $token === null) {
            return [null, 'Save the Moodle site address and token first.', null];
        }
        $allowed = array_values(array_intersect($functions, MoodleClient::READ_FUNCTIONS));
        if ($enrol && $key === 'course_enrolment') {
            $allowed[] = MoodleClient::ENROL_FUNCTION;
        }
        $client = new MoodleClient($url, $token, (int) Config::get('app.lms.timeout_seconds', 10), self::$transport ?? new CurlMoodleTransport(), $allowed);
        unset($token);
        return [$client, null, $url];
    }

    /**
     * The last general connection test (Stage L5): whether it passed, when it ran, and whether that is inside the
     * TEST_VALID_HOURS window. Never the token.
     * @return array{ok: bool, at: ?string, fresh: bool}
     */
    public static function connectionTest(): array
    {
        $s = self::settings();
        $at = $s['last_test_at'] ?? null;
        $fresh = $at !== null && strtotime((string) $at . ' UTC') >= time() - self::TEST_VALID_HOURS * 3600;
        return ['ok' => (int) ($s['last_test_ok'] ?? 0) === 1, 'at' => self::iso($at), 'fresh' => $fresh];
    }

    /**
     * What Moodle Analytics shows about the site and a capability (Stage L3): the site address and name, the
     * release seen through the capability's token, and the capability's switch and last test. No token, no account.
     * @return array{baseUrl: ?string, siteName: ?string, siteRelease: ?string, enabled: bool, lastTest: ?array{at: ?string, ok: bool}}
     */
    public static function reportingContext(string $key): array
    {
        $s = self::settings();
        $row = self::capabilityRow($key);
        $own = $row['token_encrypted'] !== null;
        return [
            'baseUrl' => $s['base_url'],
            'siteName' => $s['site_name'],
            'siteRelease' => $own ? ($row['site_release'] ?? $s['site_release']) : $s['site_release'],
            'enabled' => (int) $row['enabled'] === 1,
            'lastTest' => $row['last_test_at'] ? ['at' => self::iso($row['last_test_at']), 'ok' => (int) $row['last_test_ok'] === 1] : null,
        ];
    }

    /**
     * The functions Moodle listed for the token a capability uses, as seen by its last test (Stage L4): the
     * capability's own token test, or the connection test when it uses the connection token. Never the token.
     * @return list<string>
     */
    public static function testedFunctions(string $key): array
    {
        $row = self::capabilityRow($key);
        return $row['token_encrypted'] !== null ? self::csv($row['site_functions']) : self::csv(self::settings()['site_functions']);
    }

    /**
     * Identifies the stored token a capability uses without revealing it (Stage L4): a hash of the ENCRYPTED value,
     * which changes whenever a token is saved again. null when no token is stored.
     */
    public static function tokenRef(string $key): ?string
    {
        $row = self::capabilityRow($key);
        $enc = $row['token_encrypted'] ?? self::settings()['token_encrypted'];
        return $enc !== null ? substr(hash('sha256', (string) $enc), 0, 16) : null;
    }

    // ================================================================== health & retention (CLI)

    /** database/lms-health.php: re-tests every enabled capability. Does nothing while LMS traffic is not allowed. */
    public static function healthCheck(): array
    {
        if (!self::integrationAllowed()) {
            return ['ran' => false, 'reason' => 'LMS traffic is not allowed on this server (LMS_INTEGRATION_ALLOWED is off).', 'results' => []];
        }
        $results = [];
        foreach (self::capabilityRows() as $key => $row) {
            if ((int) $row['enabled'] === 1) {
                $results[$key] = self::runTest($key, null, null);
            }
        }
        return ['ran' => $results !== [], 'reason' => $results === [] ? 'No capability is switched on.' : null, 'results' => $results];
    }

    public static function logDays(): int
    {
        return max(1, (int) Config::get('app.lms.log_retention_days', 365));
    }

    public static function healthDays(): int
    {
        return max(1, (int) Config::get('app.lms.health_retention_days', 90));
    }

    /** database/lms-retention.php: sync log older than 365 days, health checks older than 90 days, finished operations older than 365 days. */
    public static function purgeOld(): array
    {
        $before = static fn (int $days): string => gmdate('Y-m-d H:i:s', time() - $days * 86400);
        return [
            'syncLog' => DB::query('DELETE FROM lms_sync_log WHERE created_at < ?', [$before(self::logDays())])->rowCount(),
            'healthChecks' => DB::query('DELETE FROM lms_health_checks WHERE checked_at < ?', [$before(self::healthDays())])->rowCount(),
            // Unfinished (processing / unknown) operations stay until someone has looked at them. Stage L4: so do
            // operations an enrolment ownership record points to (the proof that the platform created it).
            'operations' => DB::query("DELETE FROM lms_operations WHERE status IN ('succeeded','failed') AND last_attempt_at < ?
                                       AND operation_key NOT IN (SELECT operation_key FROM lms_moodle_enrolment_ownership)", [$before(self::logDays())])->rowCount(),
        ];
    }

    // ================================================================== log

    /**
     * One lms_sync_log row. Callers pass operation names, capability keys and MoodleException messages (no secrets, no
     * personal data). Public since Stage L3 (MoodleReportingService logs its syncs here too).
     */
    public static function logSync(string $operation, string $capability, string $status, string $message, ?int $actor, ?string $opKey = null, ?int $httpStatus = null, ?string $errorcode = null, ?int $durationMs = null): void
    {
        DB::query(
            'INSERT INTO lms_sync_log (operation, capability, operation_key, entity_type, entity_id, status, message, http_status, lms_errorcode, duration_ms, actor_user_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$operation, $capability, $opKey, 'moodle', $capability, $status, mb_substr($message, 0, 255), $httpStatus, $errorcode, $durationMs, $actor, DB::now()],
        );
    }
}
