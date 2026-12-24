<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * Moodle REST web-service client (Stage L1). Server-side only; separate from the JSON connector (LmsHttp), which is
 * unchanged.
 *
 * Request: POST {site}/webservice/rest/server.php, application/x-www-form-urlencoded, with wstoken, wsfunction and
 * moodlewsrestformat=json in the BODY. Moodle's REST server also reads these from the query string, so the token
 * is never put in a URL. Array parameters use PHP form notation (enrolments[0][userid]=…).
 *
 * Response: Moodle reports errors as HTTP 200 with JSON {exception, errorcode, message[, debuginfo]}; every answer is
 * checked for that before it counts as a success. `debuginfo` and response bodies are never kept. A literal JSON
 * null is a success only for functions that return nothing.
 *
 * Safety: functions that create, change or delete Moodle accounts, or change enrolments, are refused outright in
 * this build; any other function must be on the caller's allow-list.
 *
 * Stage L2: requests larger than MAX_REQUEST_BYTES are refused before sending; redirects are never followed and a
 * 3xx answer is a failure; HTTP 403 with an empty body is Moodle's "web services / REST protocol disabled" answer
 * (webservice/rest/server.php); transport failures carry a reason (tls, timeout, dns, connect, too_large).
 * siteDetails() also returns the service account's identity (user name, id, site-administrator flag) and the
 * address Moodle reports for itself, for the connection checks (MoodleConnectionVerifier).
 *
 * Stage L5 (PHASE_L5_IMPLEMENTATION_REPORT.md): call() still refuses every FORBIDDEN function. enrolOne() is the ONLY
 * path that sends enrol_manual_enrol_users: one enrolment per request, roleid + userid + courseid only — never
 * timestart, timeend or suspend (on an existing enrolment Moodle would overwrite its status and dates) — refused unless
 * the server's enrolment execution switch is on and the client was built for enrolment. It is sent once: nothing here
 * retries, and an answer that isn't Moodle's confirmation (JSON null) after sending is "ambiguous" (may have applied).
 *
 * Stage L7 (PHASE_L7_IMPLEMENTATION_REPORT.md):
 *  - decision D7: enrol_manual_enrol_users overwrites an enrolment that appears between the last check and the write
 *    (a race window), and core Moodle has no function that enrols only when no enrolment exists. enrolOne() therefore
 *    refuses every request until an atomic TST LMS function is provided and verified (ATOMIC_ENROL_FUNCTION).
 *  - decision D11: last-access and login dates are never kept: call() removes DISCARDED_FIELDS from every answer
 *    before anything else sees it (Moodle's functions have no option to leave them out).
 */
final class MoodleClient
{
    public const REST_PATH = '/webservice/rest/server.php';

    /** Largest form body this client sends (Stage L2). The platform's own calls are a few hundred bytes. */
    public const MAX_REQUEST_BYTES = 65_536;

    /** Never sent by call(): no account creation or changes, no unenrolment (Stage L1). Enrolment only via enrolOne() (L5). */
    public const FORBIDDEN = [
        'core_user_create_users', 'core_user_update_users', 'core_user_delete_users',
        'enrol_manual_enrol_users', 'enrol_manual_unenrol_users',
    ];

    /** Read-only functions (verified in the Moodle 5.0 source; see TST_CENTRAL_LMS_INTEGRATION_PLAN.md §1.5). */
    public const READ_FUNCTIONS = [
        'core_webservice_get_site_info', 'core_user_get_users_by_field', 'core_course_get_courses_by_field',
        'core_course_get_courses', 'core_enrol_get_course_enrolment_methods', 'core_enrol_get_users_courses',
        'core_enrol_get_enrolled_users', 'core_completion_get_course_completion_status',
        'core_completion_get_activities_completion_status', 'core_reportbuilder_list_reports',
        'core_reportbuilder_retrieve_report',
    ];

    /** Stage L5: sent only by enrolOne(), never by call(). */
    public const ENROL_FUNCTION = 'enrol_manual_enrol_users';

    /**
     * Stage L7 (D7): the atomic enrol function ("enrol only if the user has no enrolment in the course") enrolment
     * requires. null: none is available (core Moodle has none; a TST LMS plugin function is not yet provided or
     * verified), so enrolOne() refuses everything and nothing can be enrolled.
     */
    public const ATOMIC_ENROL_FUNCTION = null;

    /** Stage L7 (D11): fields removed from every Moodle answer — last-access and login dates, last IP. */
    public const DISCARDED_FIELDS = ['firstaccess', 'lastaccess', 'lastlogin', 'currentlogin', 'lastcourseaccess', 'lastip'];

    /** Functions whose successful answer is JSON null. */
    private const VOID_FUNCTIONS = ['enrol_manual_enrol_users', 'enrol_manual_unenrol_users'];

    /** Moodle error codes meaning "the token or its account is refused". */
    private const AUTH_CODES = [
        'invalidtoken', 'accessexception', 'invalidlogin',
        'wsaccessuserdeleted', 'wsaccessusersuspended', 'wsaccessusernologin', 'wsaccessuserexpired',
        'wsaccessuserunconfirmed',
    ];
    /** Moodle error codes meaning "the site or the token's account is not set up for this". */
    private const CONFIG_CODES = ['nopermissions', 'wsnoinstance', 'wscannotenrol', 'wsusercannotassign', 'requireloginerror'];

    /** @var array{httpStatus: ?int, durationMs: int, errorcode: ?string} */
    private array $meta = ['httpStatus' => null, 'durationMs' => 0, 'errorcode' => null];

    /** @param list<string> $allowedFunctions */
    public function __construct(
        private readonly string $siteUrl,
        private readonly string $token,
        private readonly int $timeoutSeconds,
        private readonly MoodleTransport $transport,
        private readonly array $allowedFunctions = self::READ_FUNCTIONS,
    ) {
    }

    /**
     * Normalises a Moodle site address. Returns [url, null] or [null, error message]. Production requires https and a
     * public host name; a pasted REST endpoint address is reduced to the site address.
     * @return array{0: ?string, 1: ?string}
     */
    public static function normaliseSiteUrl(string $input, bool $production): array
    {
        $url = rtrim(trim($input), '/');
        if (str_ends_with(strtolower($url), self::REST_PATH)) {
            $url = rtrim(substr($url, 0, -strlen(self::REST_PATH)), '/');
        }
        $parts = parse_url($url);
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        $host = strtolower((string) ($parts['host'] ?? ''));
        if ($url === '' || !filter_var($url, FILTER_VALIDATE_URL) || $host === '') {
            return [null, 'Enter the Moodle site address, e.g. https://tst.edu.vn.'];
        }
        if (mb_strlen($url) > 255) {
            return [null, 'Keep the address under 255 characters.'];
        }
        if (isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) {
            return [null, 'Enter the plain site address, without a user name, password, "?" or "#".'];
        }
        if (!in_array($scheme, $production ? ['https'] : ['https', 'http'], true)) {
            return [null, $production ? 'The Moodle address must start with https://.' : 'The Moodle address must start with https:// or http://.'];
        }
        if ($production && self::privateHost($host)) {
            return [null, 'The Moodle address must be a public host name.'];
        }
        return [$url, null];
    }

    private static function privateHost(string $host): bool
    {
        $h = trim($host, '[]');
        if ($h === 'localhost' || str_ends_with($h, '.localhost') || str_ends_with($h, '.internal') || str_ends_with($h, '.local')) {
            return true;
        }
        if (filter_var($h, FILTER_VALIDATE_IP)) {
            return !filter_var($h, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
        }
        return false;
    }

    /** PHP form notation, application/x-www-form-urlencoded (booleans become 1/0; nulls are left out). */
    public static function encode(array $params): string
    {
        return http_build_query($params, '', '&', PHP_QUERY_RFC1738);
    }

    /** @return array{httpStatus: ?int, durationMs: int, errorcode: ?string} details of the last call, for logs */
    public function lastMeta(): array
    {
        return $this->meta;
    }

    /**
     * Calls one Moodle web-service function and returns its decoded answer (array, or null for void functions).
     * @param array<string, mixed> $params
     */
    public function call(string $function, array $params = []): mixed
    {
        $this->meta = ['httpStatus' => null, 'durationMs' => 0, 'errorcode' => null];
        if (!preg_match('/^[a-z][a-z0-9_]{2,99}$/', $function)) {
            throw new MoodleException('That is not a Moodle function name.', MoodleException::REFUSED);
        }
        if (in_array($function, self::FORBIDDEN, true)) {
            throw new MoodleException("This build never calls {$function}.", MoodleException::REFUSED);
        }
        if (!in_array($function, $this->allowedFunctions, true)) {
            throw new MoodleException("{$function} is not allowed for this capability.", MoodleException::REFUSED);
        }
        return self::scrub($this->send($function, $params));
    }

    /** Stage L7 (D11): the answer without DISCARDED_FIELDS, at any depth. */
    public static function scrub(mixed $answer): mixed
    {
        if (!is_array($answer)) {
            return $answer;
        }
        foreach ($answer as $k => $v) {
            if (is_string($k) && in_array($k, self::DISCARDED_FIELDS, true)) {
                unset($answer[$k]);
            } elseif (is_array($v)) {
                $answer[$k] = self::scrub($v);
            }
        }
        return $answer;
    }

    /**
     * Stage L5: enrols ONE existing Moodle user in ONE course with the given role, through the course's manual
     * enrolment method. Returns only when Moodle confirmed (JSON null). Throws MoodleException: `ambiguous` when the
     * request may have been applied without a confirmation (timeout after sending, HTTP 5xx, an unexpected answer);
     * not ambiguous when it was not sent or Moodle refused it (Moodle runs it in a transaction that is rolled back).
     * Never sends timestart, timeend or suspend. Never retried here.
     */
    public function enrolOne(int $moodleUserId, int $moodleCourseId, int $roleId, bool $executionAllowed): void
    {
        $this->meta = ['httpStatus' => null, 'durationMs' => 0, 'errorcode' => null];
        if (self::ATOMIC_ENROL_FUNCTION === null) {
            throw new MoodleException('Enrolment is blocked (decision D7): no atomic Moodle enrol function is available, so an enrolment made in Moodle meanwhile could be overwritten. Nothing was sent to Moodle.', MoodleException::REFUSED, false, null, null, 'atomic_function_required');
        }
        if (!$executionAllowed) {
            throw new MoodleException('Enrolment execution is switched off on this server (LMS_ENROLMENT_EXECUTION_ALLOWED), so nothing was sent to Moodle.', MoodleException::REFUSED, false, null, null, 'execution_off');
        }
        if (!in_array(self::ENROL_FUNCTION, $this->allowedFunctions, true)) {
            throw new MoodleException('This Moodle client was not built for enrolment, so nothing was sent.', MoodleException::REFUSED);
        }
        if ($moodleUserId < 1 || $moodleCourseId < 2 || $roleId < 1) {
            throw new MoodleException('A Moodle user ID, a course ID other than the site front page and a role ID are needed; nothing was sent.', MoodleException::REFUSED);
        }
        $answer = $this->send(self::ENROL_FUNCTION, ['enrolments' => [0 => ['roleid' => $roleId, 'userid' => $moodleUserId, 'courseid' => $moodleCourseId]]]);
        if ($answer !== null) {
            throw new MoodleException("Moodle's answer to the enrolment was not its usual confirmation. The request may have been applied.", MoodleException::RESPONSE, true, null, $this->meta['httpStatus'], 'bad_shape');
        }
    }

    /** Sends one already-approved function call (call() and enrolOne() decide what may be sent). */
    private function send(string $function, array $params): mixed
    {
        if ($this->token === '' || $this->siteUrl === '') {
            throw new MoodleException('The Moodle address and token are needed first.', MoodleException::REFUSED);
        }
        $write = !in_array($function, self::READ_FUNCTIONS, true);
        $body = self::encode(['wstoken' => $this->token, 'wsfunction' => $function, 'moodlewsrestformat' => 'json'] + $params);
        if (strlen($body) > self::MAX_REQUEST_BYTES) {
            throw new MoodleException('The request is larger than ' . self::MAX_REQUEST_BYTES . ' bytes, so it was not sent.', MoodleException::REFUSED, false, null, null, 'request_too_large');
        }
        $raw = $this->transport->post($this->siteUrl . self::REST_PATH, $body, max(1, $this->timeoutSeconds));
        $this->meta['httpStatus'] = $raw->status > 0 ? $raw->status : null;
        $this->meta['durationMs'] = $raw->durationMs;
        return $this->normalise($function, $raw, $write);
    }

    /**
     * core_webservice_get_site_info, reduced to release, version, site name and the names of the functions this
     * token may call (the Stage L1 shape; see siteDetails() for the account identity).
     * @return array{release: string, version: string, siteName: string, functions: list<string>}
     */
    public function siteInfo(): array
    {
        $d = $this->siteDetails();
        return ['release' => $d['release'], 'version' => $d['version'], 'siteName' => $d['siteName'], 'functions' => $d['functions']];
    }

    /**
     * core_webservice_get_site_info, validated and reduced (Stage L2). `functions` are the functions of the token's
     * external service (Moodle reads them from external_services_functions), i.e. what this token may call — not
     * every function Moodle core has. The account's name, email address, picture and private keys are not kept;
     * its user name and id are, so a Super Admin can see which service account the token belongs to.
     * @return array{release: string, version: string, siteName: string, siteUrl: string, siteId: ?int, username: string, userId: ?int, isSiteAdmin: bool, functions: list<string>}
     */
    public function siteDetails(): array
    {
        $r = $this->call('core_webservice_get_site_info');
        if (!is_array($r) || array_is_list($r)) {
            throw new MoodleException('Moodle sent an unexpected answer to the site information request.', MoodleException::RESPONSE, false, null, null, 'bad_shape');
        }
        $functions = [];
        foreach ((array) ($r['functions'] ?? []) as $f) {
            $name = is_array($f) ? (string) ($f['name'] ?? '') : '';
            if (preg_match('/^[a-z][a-z0-9_]{2,99}$/', $name)) {
                $functions[] = $name;
            }
        }
        $clean = static fn (mixed $v, int $max): string => mb_substr(trim(preg_replace('/[\x00-\x1F\x7F]/u', '', is_scalar($v) ? (string) $v : '') ?? ''), 0, $max);
        $id = static fn (mixed $v): ?int => (is_int($v) || (is_string($v) && ctype_digit($v))) && (int) $v > 0 ? (int) $v : null;
        return [
            'release' => $clean($r['release'] ?? '', 100),
            'version' => $clean($r['version'] ?? '', 40),
            'siteName' => $clean($r['sitename'] ?? '', 120),
            'siteUrl' => $clean($r['siteurl'] ?? '', 255),
            'siteId' => $id($r['siteid'] ?? null),
            'username' => $clean($r['username'] ?? '', 100),
            'userId' => $id($r['userid'] ?? null),
            'isSiteAdmin' => ($r['userissiteadmin'] ?? false) === true || ($r['userissiteadmin'] ?? null) === 1,
            'functions' => array_values(array_unique($functions)),
        ];
    }

    /** What a cURL error number means for the connection checks. */
    private static function transportReason(int $errno): string
    {
        return match (true) {
            $errno === MoodleRawResponse::TOO_LARGE => 'too_large',
            $errno === 28 => 'timeout',
            $errno === 6 || $errno === 5 => 'dns',
            $errno === 7 => 'connect',
            in_array($errno, [35, 51, 53, 54, 58, 59, 60, 64, 66, 77, 80, 82, 83, 90, 91], true) => 'tls',
            default => 'network',
        };
    }

    private function normalise(string $function, MoodleRawResponse $raw, bool $write): mixed
    {
        $status = $raw->status;
        if ($raw->body === null) {
            $why = $raw->error !== '' ? ': ' . $raw->error : '.';
            $reason = self::transportReason($raw->errno);
            if ($reason === 'tls') {
                // Certificate or handshake failure: nothing was sent (the token never left the platform).
                throw new MoodleException($this->safe("The Moodle site's TLS certificate could not be verified, or the secure connection failed" . $why . ' Certificate checks are never skipped.'), MoodleException::TRANSPORT, false, null, null, 'tls');
            }
            if (!$raw->sent) {
                throw new MoodleException($this->safe('The Moodle site could not be reached' . $why), MoodleException::TRANSPORT, false, null, $status ?: null, $reason);
            }
            if ($write) {
                throw new MoodleException($this->safe('No answer from Moodle' . $why . ' The request may have been applied.'), MoodleException::TRANSPORT, true, null, $status ?: null, $reason);
            }
            throw new MoodleException($this->safe('No answer from Moodle' . $why), MoodleException::TRANSPORT, false, null, $status ?: null, $reason);
        }
        if ($status >= 300 && $status < 400) {
            // Redirects are never followed (the token must not be re-sent to another address).
            throw new MoodleException("The Moodle site answered with a redirect (HTTP {$status}). Redirects are never followed: enter the site's final https address.", MoodleException::CONFIG, false, null, $status, 'redirect');
        }
        if ($status === 403 && trim($raw->body) === '') {
            // webservice/rest/server.php answers exactly this when web services or the REST protocol are disabled.
            throw new MoodleException('Web services or the REST protocol are disabled on the Moodle site (HTTP 403 with no content).', MoodleException::CONFIG, false, null, $status, 'webservices_disabled');
        }
        if ($status === 401 || $status === 403) {
            throw new MoodleException("The Moodle site refused the request (HTTP {$status}).", MoodleException::AUTH, false, null, $status, 'http_refused');
        }
        if ($status >= 500) {
            throw new MoodleException("The Moodle site answered HTTP {$status}." . ($write ? ' The request may have been applied.' : ''), MoodleException::REMOTE, $write, null, $status, 'http_error');
        }
        if ($status === 404) {
            throw new MoodleException('The Moodle web-service address was not found (HTTP 404). Check the site address and that REST web services are enabled.', MoodleException::CONFIG, false, null, $status, 'not_found');
        }
        if ($status >= 400 || $status < 200) {
            throw new MoodleException("The Moodle site answered HTTP {$status}.", MoodleException::REMOTE, false, null, $status ?: null, 'http_error');
        }
        $decoded = json_decode($raw->body, true);
        $isJson = json_last_error() === JSON_ERROR_NONE;
        if (!$isJson) {
            throw new MoodleException("Moodle's answer isn't JSON (HTTP {$status}). Check the site address and that REST web services are enabled." . ($write ? ' The request may have been applied.' : ''), MoodleException::RESPONSE, $write, null, $status, 'not_json');
        }
        if (is_array($decoded) && (isset($decoded['exception']) || isset($decoded['errorcode']))) {
            $code = is_string($decoded['errorcode'] ?? null) ? mb_substr(preg_replace('/[^a-z0-9_]/i', '', $decoded['errorcode']) ?? '', 0, 60) : '';
            $this->meta['errorcode'] = $code !== '' ? $code : null;
            $kind = match (true) {
                in_array($code, self::AUTH_CODES, true) => MoodleException::AUTH,
                in_array($code, self::CONFIG_CODES, true) => MoodleException::CONFIG,
                $code === 'invalidparameter' => MoodleException::INVALID,
                default => MoodleException::REMOTE,
            };
            $text = is_string($decoded['message'] ?? null) ? $decoded['message'] : '';
            // Moodle processed and refused the call (writes run in a rolled-back transaction): a definite failure.
            throw new MoodleException($this->safe('Moodle refused the request' . ($code !== '' ? " ({$code})" : '') . ($text !== '' ? ': ' . $text : '.')), $kind, false, $code !== '' ? $code : null, $status);
        }
        if ($decoded === null) {
            if (in_array($function, self::VOID_FUNCTIONS, true)) {
                return null;
            }
            throw new MoodleException('Moodle sent an empty answer.' . ($write ? ' The request may have been applied.' : ''), MoodleException::RESPONSE, $write, null, $status);
        }
        if (!is_array($decoded)) {
            throw new MoodleException('Moodle sent an unexpected answer.' . ($write ? ' The request may have been applied.' : ''), MoodleException::RESPONSE, $write, null, $status);
        }
        return $decoded;
    }

    /** Never let the token (in any encoding), an email address or control characters into a stored message. */
    public function safe(string $message): string
    {
        $m = $message;
        if ($this->token !== '') {
            $m = str_replace([$this->token, rawurlencode($this->token), urlencode($this->token)], '[redacted]', $m);
        }
        $m = preg_replace('/[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i', '[email]', $m) ?? $m;
        $m = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $m) ?? $m;
        return mb_substr(trim($m), 0, 250);
    }
}
