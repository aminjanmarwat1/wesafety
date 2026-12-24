<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * Turns one connection test into named checks a Super Admin can read (Stage L2). Pure logic: the Moodle calls are
 * made by the caller (MoodleIntegrationService) and passed in, so every branch is testable without a network.
 *
 * Connection checks, in the order Moodle itself applies them (webservice/rest/server.php, webservice/lib.php):
 *   reachable    the site answered over HTTPS with a verified certificate, without a redirect
 *   webservices  the REST server answered (HTTP 403 with no content = web services or REST disabled)
 *   token        Moodle accepted the token (invalidtoken = unknown, revoked or deleted after expiry;
 *                accessexception = expired, IP-restricted, service disabled or site info not in the service)
 *   account      the service account may use web services (not suspended, deleted, unconfirmed, no-login, and the
 *                site is not in maintenance mode)
 *   identity     which account the token belongs to; a site administrator is a warning here and blocks capabilities
 *   version      the release is readable, supported (MoodleVersionPolicy) and matches the expected version if set
 *   site_url     Moodle's own address matches the configured one (warning only)
 *   functions    the token's external service lists functions
 * A check after the one that failed is "skip". The result is never "enable": capabilities have their own checks.
 *
 * Capability checks: required functions in the token's service, least privilege (no unneeded write functions, not a
 * site administrator), one read-only permission probe, and what the probe cannot prove (info).
 *
 * Messages may name the service account (they are shown to the Super Admin and stored in the settings row); log
 * messages come from logMessage(), which never does.
 */
final class MoodleConnectionVerifier
{
    public const PASS = 'pass';
    public const WARN = 'warn';
    public const FAIL = 'fail';
    public const SKIP = 'skip';
    public const INFO = 'info';

    private const CONNECTION = [
        'reachable' => 'Site reachable (verified HTTPS, no redirect)',
        'webservices' => 'REST web services enabled',
        'token' => 'Token accepted',
        'account' => 'Service account allowed to use web services',
        'identity' => 'Service account identified',
        'version' => 'Moodle version supported',
        'site_url' => "Address matches Moodle's own",
        'functions' => 'Functions available to this token',
    ];

    /** Token states shown in the interface (never the token itself). */
    public const TOKEN_STATES = ['valid', 'invalid', 'refused', 'account_blocked', 'unverified'];

    /**
     * @param array<string, mixed>|null $d siteDetails() result, or null when the call failed with $e
     * @return array{ok: bool, tokenState: string, checks: list<array{id: string, scope: string, label: string, status: string, message: string}>, message: string, failedCheck: ?string, versionStatus: ?string}
     */
    public static function connection(?array $d, ?MoodleException $e, string $configuredUrl, ?string $expectedVersion, ?string $today = null): array
    {
        $results = [];
        $https = str_starts_with(strtolower($configuredUrl), 'https://');
        $versionStatus = null;
        if ($d === null) {
            $e ??= new MoodleException('The connection test did not complete.', MoodleException::REMOTE);
            $stage = self::stageOf($e);
            $explain = self::explain($e);
            $hit = false;
            foreach (array_keys(self::CONNECTION) as $id) {
                if ($id === $stage) {
                    $results[$id] = [self::FAIL, $explain];
                    $hit = true;
                } elseif (!$hit) {
                    $results[$id] = [self::PASS, self::passText($id, $https)];
                } else {
                    $results[$id] = [self::SKIP, 'Not checked: an earlier check failed.'];
                }
            }
            $tokenState = match ($stage) {
                'reachable', 'webservices' => 'unverified',
                'token' => $e->errorcode === 'invalidtoken' ? 'invalid' : 'refused',
                'account' => $e->errorcode === 'sitemaintenance' ? 'valid' : 'account_blocked',
                default => 'valid',
            };
        } else {
            foreach (['reachable', 'webservices', 'token', 'account'] as $id) {
                $results[$id] = [self::PASS, self::passText($id, $https)];
            }
            $tokenState = 'valid';
            // identity
            if ($d['username'] === '' || $d['userId'] === null) {
                $results['identity'] = [self::FAIL, "Moodle didn't say which account the token belongs to."];
            } elseif ($d['isSiteAdmin']) {
                $results['identity'] = [self::WARN, "Signed in as {$d['username']} (Moodle user id {$d['userId']}), a Moodle site administrator. Use a dedicated service account without administrator rights; capabilities can't be switched on with this one."];
            } else {
                $results['identity'] = [self::PASS, "Signed in as {$d['username']} (Moodle user id {$d['userId']}), not a site administrator."];
            }
            // version
            $v = MoodleVersionPolicy::assess((string) $d['release'], $today);
            $versionStatus = $v['status'];
            $status = match ($v['status']) {
                'too_old', 'unknown' => self::FAIL,
                'security_ended', 'newer' => self::WARN,
                default => self::PASS,
            };
            $text = ($d['release'] !== '' ? "Moodle reports {$d['release']}. " : '') . $v['message'];
            $expected = trim((string) $expectedVersion);
            if ($expected !== '' && $d['release'] !== '') {
                if (self::versionMatches($expected, (string) $d['release'])) {
                    $text .= " Matches the expected version {$expected}.";
                } else {
                    $status = self::FAIL;
                    $text .= " It does not match the expected version {$expected}: confirm the version with the TST LMS administrator, then update the expected version.";
                }
            }
            $results['version'] = [$status, $text];
            // site_url
            $reported = (string) $d['siteUrl'];
            if ($reported === '') {
                $results['site_url'] = [self::WARN, 'Moodle did not report its own address.'];
            } elseif (self::sameSite($reported, $configuredUrl)) {
                $results['site_url'] = [self::PASS, "Moodle's own address is {$reported}."];
            } else {
                $results['site_url'] = [self::WARN, "Moodle reports its address as {$reported}, but {$configuredUrl} is configured. Use Moodle's own address."];
            }
            // functions
            $n = count($d['functions']);
            $results['functions'] = $n > 0
                ? [self::PASS, "{$n} function" . ($n === 1 ? '' : 's') . " in this token's external service."]
                : [self::FAIL, "The token's external service lists no functions."];
        }
        $checks = [];
        foreach (self::CONNECTION as $id => $label) {
            $checks[] = ['id' => $id, 'scope' => 'connection', 'label' => $label, 'status' => $results[$id][0], 'message' => $results[$id][1]];
        }
        $failed = self::firstFailed($checks);
        $warnings = count(array_filter($checks, static fn ($c) => $c['status'] === self::WARN));
        $message = $failed !== null
            ? $failed['message']
            : 'Connected to ' . ($d['siteName'] !== '' ? $d['siteName'] : 'Moodle') . ($d['release'] !== '' ? " (Moodle {$d['release']})" : '') . '.'
              . ($warnings ? " {$warnings} warning" . ($warnings === 1 ? '' : 's') . '.' : '');
        return ['ok' => $failed === null, 'tokenState' => $tokenState, 'checks' => $checks, 'message' => $message,
            'failedCheck' => $failed['id'] ?? null, 'versionStatus' => $versionStatus];
    }

    /**
     * Capability checks for one token whose site details are known. $probe(function, params) makes the read-only
     * Moodle call (and throws MoodleException on failure).
     * @param array<string, mixed> $d
     * @param callable(string, array<string, mixed>): mixed $probe
     * @return array{ok: bool, checks: list<array{id: string, scope: string, label: string, status: string, message: string}>, missing: list<string>, excess: list<string>, problem: ?string, message: string}
     */
    public static function capability(string $key, array $d, callable $probe): array
    {
        $c = MoodleCapabilities::get($key);
        $check = static fn (string $id, string $label, string $status, string $message): array => ['id' => $id, 'scope' => 'capability', 'label' => $label, 'status' => $status, 'message' => $message];
        if (!$c['testable']) {
            $checks = [$check('blocked', 'Can be tested safely', self::FAIL, (string) $c['blocked'])];
            return ['ok' => false, 'checks' => $checks, 'missing' => [], 'excess' => [], 'problem' => 'blocked', 'message' => (string) $c['blocked']];
        }
        $e = MoodleCapabilities::evaluate($key, $d['functions']);
        $checks = [];
        $problem = null;
        $checks[] = $e['missing'] === []
            ? $check('functions', 'Required functions in the token\'s service', self::PASS, 'All ' . count($c['required']) . ' required functions are available: ' . implode(', ', $c['required']) . '.')
            : $check('functions', 'Required functions in the token\'s service', self::FAIL, 'Missing from this token\'s external service: ' . implode(', ', $e['missing']) . '. Ask the TST LMS administrator to add them to the service.');
        if ($e['missing'] !== []) {
            $problem = 'missing_functions';
        }
        if ($e['excess'] !== []) {
            $checks[] = $check('least_privilege', 'Least privilege', self::FAIL, 'This token can also call ' . implode(', ', $e['excess']) . ', which this capability must not have. Ask the TST LMS administrator for a service without them.');
            $problem ??= 'too_privileged';
        } elseif ($d['isSiteAdmin']) {
            $checks[] = $check('least_privilege', 'Least privilege', self::FAIL, 'The token belongs to a Moodle site administrator. Use a dedicated service account with only the permissions this capability needs.');
            $problem ??= 'too_privileged';
        } else {
            $checks[] = $check('least_privilege', 'Least privilege', self::PASS, "No account-changing or enrolment functions beyond what this capability needs, and the account isn't a site administrator.");
        }
        $p = MoodleCapabilities::probe($key);
        if ($p !== null) {
            $label = 'Permission check (' . $p['function'] . ', read-only)';
            $params = $p['params'];
            array_walk_recursive($params, static function (&$v) use ($d): void {
                if ($v === '{self}') {
                    $v = $d['userId'];
                }
            });
            if ($e['missing'] !== []) {
                $checks[] = $check('permission', $label, self::SKIP, 'Not run: required functions are missing.');
            } elseif ($d['userId'] === null && str_contains(json_encode($p['params']) ?: '', '{self}')) {
                $checks[] = $check('permission', $label, self::SKIP, "Not run: Moodle didn't report the service account's id.");
            } else {
                try {
                    $answer = $probe($p['function'], $params);
                    $shapeOk = match ($p['shape']) {
                        'list' => is_array($answer) && array_is_list($answer),
                        'reports' => is_array($answer) && is_array($answer['reports'] ?? null) && array_is_list($answer['reports']),
                        default => is_array($answer),
                    };
                    $checks[] = $shapeOk
                        ? $check('permission', $label, self::PASS, $p['proves'])
                        : $check('permission', $label, self::FAIL, "Moodle's answer to {$p['function']} had an unexpected shape.");
                    if (!$shapeOk) {
                        $problem ??= 'probe_failed';
                    }
                } catch (MoodleException $x) {
                    $permission = in_array($x->errorcode, ['nopermissions', 'accessexception', 'requireloginerror'], true);
                    $checks[] = $check('permission', $label, self::FAIL, self::explain($x));
                    $problem ??= $permission ? 'missing_permission' : 'probe_failed';
                }
            }
            $checks[] = $check('limits', 'Not provable with a read-only check', self::INFO, $p['limits']);
        }
        $failed = self::firstFailed($checks);
        return [
            'ok' => $failed === null,
            'checks' => $checks,
            'missing' => $e['missing'],
            'excess' => $e['excess'],
            'problem' => $problem,
            'message' => $failed !== null ? $failed['message'] : 'Ready: every required function is available, the token is not over-privileged and the permission check passed.',
        ];
    }

    /** Clear guidance for a failed call: what Moodle's answer means and who can fix it. Never contains the token. */
    public static function explain(MoodleException $e): string
    {
        $code = $e->errorcode;
        $byCode = match ($code) {
            'invalidtoken' => "Moodle doesn't recognise this token: it is mistyped, was revoked, or was deleted after it expired. Ask the TST LMS administrator for a new token for the service account.",
            'accessexception' => "Moodle refused this token or function. Moodle doesn't say why; the usual causes are: the token has expired, it is limited to other IP addresses, its external service is disabled, or the function is not in the token's service.",
            'invalidlogin' => 'Moodle refused the sign-in for this token.',
            'sitemaintenance' => 'The Moodle site is in maintenance mode, so web services are refused. Test again after maintenance.',
            'wsaccessusersuspended' => 'The service account is suspended in Moodle.',
            'wsaccessuserdeleted' => 'The service account has been deleted in Moodle.',
            'wsaccessuserunconfirmed' => 'The service account has not been confirmed in Moodle.',
            'wsaccessuserexpired' => "The service account's password has expired in Moodle.",
            'wsaccessusernologin' => "The service account's authentication method is \"No login\" in Moodle.",
            'nopermissions' => 'The service account lacks a Moodle permission this needs. Moodle said: ' . self::moodleText($e),
            'requireloginerror' => 'Moodle requires the service account to have access to this site or course.',
            default => null,
        };
        if ($byCode !== null) {
            return $byCode . " [{$code}]";
        }
        $base = $e->getMessage();
        return match ($e->reason) {
            'webservices_disabled' => $base . ' A Moodle administrator must enable web services and the REST protocol.',
            'dns' => "The Moodle site's host name could not be found. " . $base,
            'connect' => 'The connection to the Moodle site was refused or could not be opened. ' . $base,
            'timeout' => 'Moodle did not answer in time. ' . $base,
            default => $base,
        };
    }

    /** Log text for a test result: no service-account name, no site-provided free text beyond safe messages. */
    public static function logMessage(bool $ok, ?string $failedCheck, ?string $errorcode, ?string $reason, int $warnings): string
    {
        if ($ok) {
            return 'Connection test passed' . ($warnings ? " with {$warnings} warning" . ($warnings === 1 ? '' : 's') : '') . '.';
        }
        return 'Connection test failed at "' . ($failedCheck ?? 'unknown') . '"' . ($errorcode ? " ({$errorcode})" : ($reason ? " ({$reason})" : '')) . '.';
    }

    private static function moodleText(MoodleException $e): string
    {
        // MoodleClient messages read "Moodle refused the request (code): text" — keep the text part.
        $m = $e->getMessage();
        $pos = strpos($m, '): ');
        return $pos !== false ? substr($m, $pos + 3) : $m;
    }

    private static function stageOf(MoodleException $e): string
    {
        $code = $e->errorcode;
        if ($code !== null) {
            return $code === 'sitemaintenance' || str_starts_with($code, 'wsaccessuser') ? 'account' : 'token';
        }
        return match ($e->reason) {
            'webservices_disabled', 'not_found', 'not_json' => 'webservices',
            'bad_shape' => 'identity',
            default => 'reachable',
        };
    }

    private static function passText(string $id, bool $https): string
    {
        return match ($id) {
            'reachable' => $https ? 'The site answered over HTTPS with a verified certificate.' : 'The site answered over plain HTTP (allowed only outside production).',
            'webservices' => "Moodle's REST web-service server answered.",
            'token' => 'Moodle accepted the token.',
            'account' => 'The service account is active.',
            default => 'Passed.',
        };
    }

    private static function firstFailed(array $checks): ?array
    {
        foreach ($checks as $c) {
            if ($c['status'] === self::FAIL) {
                return $c;
            }
        }
        return null;
    }

    public static function versionMatches(string $expected, string $release): bool
    {
        return (bool) preg_match('/^' . preg_quote(trim($expected), '/') . '(?![0-9])/', trim($release));
    }

    private static function sameSite(string $a, string $b): bool
    {
        $n = static function (string $u): string {
            $p = parse_url(trim($u));
            $port = isset($p['port']) ? ':' . $p['port'] : '';
            return strtolower(($p['scheme'] ?? '') . '://' . ($p['host'] ?? '') . $port) . rtrim((string) ($p['path'] ?? ''), '/');
        };
        return $n($a) === $n($b);
    }
}
