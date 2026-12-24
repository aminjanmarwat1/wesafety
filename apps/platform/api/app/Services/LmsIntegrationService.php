<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\SqlParams;
use App\Services\Lms\LmsCrypto;
use App\Services\Lms\LmsException;
use App\Services\Lms\LmsProvider;
use App\Services\Lms\LmsProviders;

/**
 * The bridge to the external LMS (which owns course content, learning progress and completion).
 * TST stays authoritative for the commercial enrollment; this keeps the LMS counterpart in step:
 *
 *   TST enrollment becomes active (payment confirmed / staff activation)
 *     → after the transaction commits → find or create the learner's LMS user → enroll them
 *   TST enrollment suspended / cancelled → unenroll (when the adapter supports it)
 *
 * The LMS is never called inside a TST transaction, and an LMS failure never changes the payment
 * or the enrollment: the counterpart is marked "failed" with a safe error, staff see it, and Retry
 * runs the same idempotent reconcile again (one lms_enrollments row per enrollment, claimed
 * atomically, external reference tst-enrollment-{id}). The API key is decrypted only to make a
 * call and is never returned, logged or put in an error message.
 */
final class LmsIntegrationService
{
    private const SYNC_ACTIONS = ['enrollments.created', 'enrollments.activated', 'enrollments.status_changed', 'enrollments.suspended',
        'enrollments.cancelled', 'enrollments.completed'];
    private const STALE_PROCESSING_MINUTES = 5;
    /** 'unknown': an enroll request may have reached the LMS unconfirmed — staff verify before any resend. */
    private const PROBLEM_STATUSES = ['failed', 'not_mapped', 'pending', 'processing', 'unknown'];
    /** LMS enrollment states that confirm the learner is enrolled. Anything else is not proof. */
    private const CONFIRMED_LMS_STATUSES = ['active', 'enrolled'];

    private static ?array $settingsCache = null;

    // ================================================================== settings

    private static function settings(): array
    {
        if (self::$settingsCache === null) {
            self::$settingsCache = DB::first('SELECT * FROM lms_settings WHERE id = 1') ?? [
                'provider' => 'custom', 'base_url' => null, 'api_key_encrypted' => null, 'api_key_last4' => null, 'enabled' => 0,
                'last_test_at' => null, 'last_test_ok' => null, 'last_test_message' => null, 'updated_at' => null,
            ];
        }
        return self::$settingsCache;
    }

    private static function forgetSettings(): void
    {
        self::$settingsCache = null;
    }

    /** The adapter for the stored settings (null: no adapter, no URL or no usable key). */
    private static function provider(): ?LmsProvider
    {
        $s = self::settings();
        $key = LmsCrypto::decrypt($s['api_key_encrypted']);
        if (!$s['base_url'] || $key === null) {
            return null;
        }
        return LmsProviders::make((string) $s['provider'], (string) $s['base_url'], $key);
    }

    /** The adapter when the integration is switched on. */
    private static function active(): ?LmsProvider
    {
        return (int) self::settings()['enabled'] === 1 ? self::provider() : null;
    }

    public static function enabled(): bool
    {
        return (int) self::settings()['enabled'] === 1 && LmsProviders::hasAdapter((string) self::settings()['provider']);
    }

    /** GET /api/lms/settings — Super Admin. Never the key: whether one is stored, and its last 4 characters. */
    public static function publicSettings(): array
    {
        $s = self::settings();
        $providers = [];
        foreach (LmsProviders::all() as $k => $p) {
            $providers[] = ['key' => $k, 'label' => $p['label'], 'adapter' => $p['adapter']];
        }
        $hasKey = $s['api_key_encrypted'] !== null;
        return [
            'provider' => $s['provider'],
            'providers' => $providers,
            'adapterAvailable' => LmsProviders::hasAdapter((string) $s['provider']),
            'baseUrl' => $s['base_url'],
            'hasApiKey' => $hasKey,
            'maskedApiKey' => $hasKey ? '••••••••' . ($s['api_key_last4'] ?? '') : null,
            'keyReadable' => $hasKey ? LmsCrypto::decrypt($s['api_key_encrypted']) !== null : null,
            'encryptionReady' => LmsCrypto::ready(),
            'enabled' => (int) $s['enabled'] === 1,
            'configured' => $s['base_url'] !== null && $hasKey,
            'lastTest' => $s['last_test_at'] ? ['at' => AuthService::iso($s['last_test_at']), 'ok' => (bool) $s['last_test_ok'], 'message' => $s['last_test_message']] : null,
            'updatedAt' => AuthService::iso($s['updated_at']),
        ];
    }

    /** PUT /api/lms/settings {provider, baseUrl, apiKey?, enabled} — Super Admin. A blank apiKey keeps the stored one. */
    public static function saveSettings(Request $request): array
    {
        $current = self::settings();
        $provider = $request->str('provider') ?: (string) $current['provider'];
        $baseUrl = rtrim(trim($request->str('baseUrl')), '/');
        $apiKey = $request->text('apiKey');
        $enabled = $request->input('enabled') === true;
        $errors = [];
        if (!LmsProviders::exists($provider)) {
            $errors['provider'] = 'Choose an LMS provider from the list.';
        }
        $scheme = strtolower((string) parse_url($baseUrl, PHP_URL_SCHEME));
        $production = \App\Core\Config::get('app.env', 'production') === 'production';
        if ($baseUrl === '' || !filter_var($baseUrl, FILTER_VALIDATE_URL) || !in_array($scheme, $production ? ['https'] : ['https', 'http'], true)) {
            $errors['baseUrl'] = $production ? 'Enter the LMS API address, starting with https://.' : 'Enter the LMS API address, e.g. https://lms.example.com/api.';
        } elseif (mb_strlen($baseUrl) > 255) {
            $errors['baseUrl'] = 'Keep the address under 255 characters.';
        }
        if ($apiKey !== '' && (mb_strlen($apiKey) < 8 || mb_strlen($apiKey) > 2000 || preg_match('/\s/', $apiKey))) {
            $errors['apiKey'] = 'Paste the whole API key (at least 8 characters, no spaces).';
        }
        if ($apiKey !== '' && !LmsCrypto::ready()) {
            $errors['apiKey'] = 'The server has no LMS_ENCRYPTION_KEY yet, so the API key can\'t be stored safely. Ask whoever runs the server to set it.';
        }
        $willHaveKey = $apiKey !== '' || $current['api_key_encrypted'] !== null;
        if ($enabled && !$errors) {
            if (!LmsProviders::hasAdapter($provider)) {
                $errors['enabled'] = "This provider has no adapter yet (it's waiting for the LMS API documentation), so the integration can't be switched on.";
            } elseif (!$willHaveKey) {
                $errors['enabled'] = 'Add the API key before switching the integration on.';
            }
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $changed = [];
        foreach (['provider' => $provider, 'base_url' => $baseUrl] as $col => $v) {
            if ((string) ($current[$col] ?? '') !== $v) {
                $changed[] = $col === 'base_url' ? 'baseUrl' : $col;
            }
        }
        if ($apiKey !== '') {
            $changed[] = 'apiKey';
        }
        if ((int) $current['enabled'] !== (int) $enabled) {
            $changed[] = 'enabled';
        }
        DB::transaction(function () use ($request, $provider, $baseUrl, $apiKey, $enabled, $changed): void {
            DB::query(
                'INSERT INTO lms_settings (id, provider, base_url, enabled, updated_by) VALUES (1, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE provider = VALUES(provider), base_url = VALUES(base_url), enabled = VALUES(enabled), updated_by = VALUES(updated_by)',
                [$provider, $baseUrl, $enabled ? 1 : 0, $request->userId()],
            );
            if ($apiKey !== '') {
                DB::query('UPDATE lms_settings SET api_key_encrypted = ?, api_key_last4 = ?, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL WHERE id = 1',
                    [LmsCrypto::encrypt($apiKey), mb_substr($apiKey, -4)]);
            }
            if ($changed) {
                // Field names only — never values (the key in particular).
                ActivityLogger::log($request, 'lms.settings_updated', 'Updated the LMS integration settings (' . implode(', ', $changed) . ')', null, ['fields' => $changed]);
                self::log('settings_updated', 'settings', null, 'ok', 'Changed: ' . implode(', ', $changed), $request->userId());
            }
        });
        self::forgetSettings();
        return self::publicSettings();
    }

    /** POST /api/lms/test-connection — Super Admin. Tests the stored settings (enabled or not). */
    public static function testConnection(Request $request): array
    {
        $s = self::settings();
        $result = ['ok' => false, 'message' => ''];
        if (!$s['base_url'] || $s['api_key_encrypted'] === null) {
            $result['message'] = 'Save the LMS address and API key first.';
        } elseif (!LmsProviders::hasAdapter((string) $s['provider'])) {
            $result['message'] = 'There is no adapter for this LMS yet — it will be added once the LMS API documentation is available.';
        } elseif (LmsCrypto::decrypt($s['api_key_encrypted']) === null) {
            $result['message'] = "The stored API key can't be decrypted with the server's LMS_ENCRYPTION_KEY. Enter the key again.";
        } else {
            try {
                $result = self::provider()->testConnection();
            } catch (LmsException $e) {
                $result = ['ok' => false, 'message' => $e->getMessage()];
            }
        }
        DB::query('UPDATE lms_settings SET last_test_at = ?, last_test_ok = ?, last_test_message = ? WHERE id = 1',
            [DB::now(), $result['ok'] ? 1 : 0, mb_substr($result['message'], 0, 255)]);
        self::log('test_connection', 'settings', null, $result['ok'] ? 'ok' : 'failed', $result['message'], $request->userId());
        ActivityLogger::log($request, 'lms.connection_tested', 'Tested the LMS connection — ' . ($result['ok'] ? 'connected' : 'failed'), null, ['ok' => $result['ok']]);
        self::forgetSettings();
        return $result + ['settings' => self::publicSettings()];
    }

    /** An adapter for staff tools (mapping / sync), whether or not the integration is switched on. */
    private static function requireProvider(): LmsProvider
    {
        $p = self::provider();
        if ($p === null) {
            throw new HttpException(409, LmsProviders::hasAdapter((string) self::settings()['provider'])
                ? 'Set up the LMS connection (address and API key) first.'
                : 'There is no adapter for this LMS yet, so its courses can\'t be read.', null, 'lms_not_configured');
        }
        return $p;
    }

    // ================================================================== courses

    /** GET /api/lms/courses?search= — the LMS's courses (live), with the TST course each is mapped to. */
    public static function lmsCourses(Request $request): array
    {
        $p = self::requireProvider();
        $search = mb_substr(trim((string) ($request->query('search') ?? '')), 0, 100);
        try {
            $courses = $p->listCourses($search);
        } catch (LmsException $e) {
            self::log('list_courses', 'course', null, 'failed', $e->getMessage(), $request->userId());
            throw new HttpException(502, $e->getMessage(), null, 'lms_error');
        }
        $mapped = [];
        foreach (DB::all('SELECT m.lms_course_id, c.code, c.title FROM lms_course_map m JOIN courses c ON c.id = m.course_id WHERE m.lms_provider = ?', [$p->key()]) as $m) {
            $mapped[(string) $m['lms_course_id']] = ['code' => $m['code'], 'title' => $m['title']];
        }
        return ['items' => array_map(static fn ($c) => $c + ['mappedTo' => $mapped[$c['id']] ?? null], $courses)];
    }

    /** GET /api/lms/mappings — every TST course with its LMS mapping (if any). */
    public static function mappings(): array
    {
        $provider = (string) self::settings()['provider'];
        $rows = DB::all(
            "SELECT c.id, c.code, c.title, c.status, m.lms_course_id, m.lms_title, m.lms_status, m.lms_url, m.last_synced_at, m.sync_status, m.sync_error,
                    (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'active') AS active_enrollments,
                    (SELECT COUNT(*) FROM lms_enrollments le JOIN enrollments e ON e.id = le.enrollment_id WHERE e.course_id = c.id AND le.status = 'enrolled') AS lms_enrolled
               FROM courses c LEFT JOIN lms_course_map m ON m.course_id = c.id AND m.lms_provider = ?
              ORDER BY c.title",
            [$provider],
        );
        return ['items' => array_map(static fn ($r) => [
            'courseId' => (int) $r['id'], 'code' => $r['code'], 'title' => $r['title'], 'status' => $r['status'],
            'activeEnrollments' => (int) $r['active_enrollments'], 'lmsEnrolled' => (int) $r['lms_enrolled'],
            'mapping' => $r['lms_course_id'] === null ? null : [
                'lmsCourseId' => $r['lms_course_id'], 'title' => $r['lms_title'], 'status' => $r['lms_status'], 'url' => $r['lms_url'],
                'lastSyncedAt' => AuthService::iso($r['last_synced_at']), 'syncStatus' => $r['sync_status'], 'syncError' => $r['sync_error'],
            ],
        ], $rows)];
    }

    private static function tstCourse(string $ref): array
    {
        $c = ctype_digit($ref) ? DB::first('SELECT id, code, title FROM courses WHERE id = ?', [(int) $ref]) : DB::first('SELECT id, code, title FROM courses WHERE code = ?', [$ref]);
        if (!$c) {
            throw HttpException::notFound('Course not found.');
        }
        return $c;
    }

    /** Learners already enrolled in the LMS through this course's current mapping. */
    private static function enrolledThrough(int $courseId): int
    {
        return (int) DB::value("SELECT COUNT(*) FROM lms_enrollments le JOIN enrollments e ON e.id = le.enrollment_id WHERE e.course_id = ? AND le.status = 'enrolled'", [$courseId]);
    }

    /** PUT /api/lms/courses/{course}/mapping {lmsCourseId, confirm?} — map a TST course to an LMS course. */
    public static function map(Request $request, string $courseRef): array
    {
        $c = self::tstCourse($courseRef);
        $p = self::requireProvider();
        $lmsId = trim($request->str('lmsCourseId'));
        if ($lmsId === '' || mb_strlen($lmsId) > 100) {
            throw HttpException::validation(['lmsCourseId' => 'Choose an LMS course.'], 'Choose an LMS course.');
        }
        try {
            $lms = $p->getCourse($lmsId);
            $url = $lms ? ($lms['url'] ?? ($p->supports('getCourseUrl') ? $p->getCourseUrl($lmsId) : null)) : null;
        } catch (LmsException $e) {
            throw new HttpException(502, $e->getMessage(), null, 'lms_error');
        }
        if ($lms === null) {
            throw HttpException::validation(['lmsCourseId' => "The LMS has no course {$lmsId}."], "The LMS has no course {$lmsId}.");
        }
        $other = DB::first('SELECT c.code, c.title FROM lms_course_map m JOIN courses c ON c.id = m.course_id WHERE m.lms_provider = ? AND m.lms_course_id = ? AND m.course_id <> ?',
            [$p->key(), $lmsId, (int) $c['id']]);
        if ($other) {
            throw new HttpException(409, "That LMS course is already mapped to {$other['title']} ({$other['code']}).", null, 'lms_course_mapped');
        }
        $existing = DB::first('SELECT lms_course_id FROM lms_course_map WHERE course_id = ? AND lms_provider = ?', [(int) $c['id'], $p->key()]);
        if ($existing && $existing['lms_course_id'] !== $lmsId) {
            $n = self::enrolledThrough((int) $c['id']);
            if ($n > 0 && $request->input('confirm') !== true) {
                throw new HttpException(409, "{$n} learner(s) are enrolled in the LMS through the current mapping. They stay in that LMS course; only new enrollments use the new one. Confirm to change it.", null, 'lms_mapping_in_use');
            }
        }
        DB::transaction(function () use ($request, $c, $p, $lmsId, $lms, $url, $existing): void {
            DB::query(
                "INSERT INTO lms_course_map (course_id, lms_provider, lms_course_id, lms_title, lms_status, lms_url, last_synced_at, sync_status, sync_error, mapped_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'ok', NULL, ?)
                 ON DUPLICATE KEY UPDATE lms_provider = VALUES(lms_provider), lms_course_id = VALUES(lms_course_id), lms_title = VALUES(lms_title), lms_status = VALUES(lms_status),
                    lms_url = VALUES(lms_url), last_synced_at = VALUES(last_synced_at), sync_status = 'ok', sync_error = NULL, mapped_by = VALUES(mapped_by)",
                [(int) $c['id'], $p->key(), $lmsId, mb_substr((string) $lms['title'], 0, 255), $lms['status'], $url !== null ? mb_substr($url, 0, 500) : null, DB::now(), $request->userId()],
            );
            $verb = $existing ? ($existing['lms_course_id'] === $lmsId ? 'Refreshed' : 'Changed') : 'Mapped';
            ActivityLogger::log($request, 'lms.course_mapped', "{$verb} the LMS mapping of {$c['title']} ({$c['code']}) → LMS course {$lmsId}", (int) $c['id'],
                ['lmsCourseId' => $lmsId, 'previous' => $existing['lms_course_id'] ?? null], null, 'course');
            self::log('map_course', 'course', $c['code'], 'ok', "{$verb} → {$lmsId}", $request->userId());
        });
        return self::mappingOf((int) $c['id']);
    }

    /** DELETE /api/lms/courses/{course}/mapping {confirm?} */
    public static function unmap(Request $request, string $courseRef): array
    {
        $c = self::tstCourse($courseRef);
        $provider = (string) self::settings()['provider'];
        $existing = DB::first('SELECT lms_course_id FROM lms_course_map WHERE course_id = ? AND lms_provider = ?', [(int) $c['id'], $provider]);
        if (!$existing) {
            throw HttpException::notFound("{$c['title']} isn't mapped to an LMS course.");
        }
        $n = self::enrolledThrough((int) $c['id']);
        $confirmed = $request->input('confirm') === true || $request->query('confirm') === '1';
        if ($n > 0 && !$confirmed) {
            throw new HttpException(409, "{$n} learner(s) are enrolled in the LMS through this mapping. They keep their LMS access; new enrollments won't reach the LMS. Confirm to remove it.", null, 'lms_mapping_in_use');
        }
        DB::transaction(function () use ($request, $c, $provider, $existing): void {
            DB::query('DELETE FROM lms_course_map WHERE course_id = ? AND lms_provider = ?', [(int) $c['id'], $provider]);
            ActivityLogger::log($request, 'lms.course_unmapped', "Removed the LMS mapping of {$c['title']} ({$c['code']})", (int) $c['id'], ['lmsCourseId' => $existing['lms_course_id']], null, 'course');
            self::log('unmap_course', 'course', $c['code'], 'ok', "Removed mapping → {$existing['lms_course_id']}", $request->userId());
        });
        return ['courseId' => (int) $c['id'], 'mapping' => null];
    }

    private static function mappingOf(int $courseId): array
    {
        foreach (self::mappings()['items'] as $m) {
            if ($m['courseId'] === $courseId) {
                return $m;
            }
        }
        throw HttpException::notFound('Course not found.');
    }

    /** POST /api/lms/courses/sync — refresh every mapping's metadata (title, status, URL) from the LMS. */
    public static function syncCourses(Request $request): array
    {
        $p = self::requireProvider();
        $counts = ['ok' => 0, 'missing' => 0, 'failed' => 0];
        foreach (DB::all('SELECT m.id, m.lms_course_id, c.code FROM lms_course_map m JOIN courses c ON c.id = m.course_id WHERE m.lms_provider = ?', [$p->key()]) as $m) {
            try {
                $lms = $p->getCourse((string) $m['lms_course_id']);
                if ($lms === null) {
                    DB::query("UPDATE lms_course_map SET sync_status = 'missing', sync_error = 'The LMS no longer has this course.', last_synced_at = ? WHERE id = ?", [DB::now(), (int) $m['id']]);
                    $counts['missing']++;
                    self::log('sync_course', 'course', $m['code'], 'failed', "LMS course {$m['lms_course_id']} not found", $request->userId());
                    continue;
                }
                $url = $lms['url'] ?? ($p->supports('getCourseUrl') ? $p->getCourseUrl((string) $m['lms_course_id']) : null);
                DB::query("UPDATE lms_course_map SET lms_title = ?, lms_status = ?, lms_url = ?, sync_status = 'ok', sync_error = NULL, last_synced_at = ? WHERE id = ?",
                    [mb_substr((string) $lms['title'], 0, 255), $lms['status'], $url !== null ? mb_substr($url, 0, 500) : null, DB::now(), (int) $m['id']]);
                $counts['ok']++;
            } catch (LmsException $e) {
                DB::query("UPDATE lms_course_map SET sync_status = 'failed', sync_error = ?, last_synced_at = ? WHERE id = ?", [mb_substr($e->getMessage(), 0, 255), DB::now(), (int) $m['id']]);
                $counts['failed']++;
                self::log('sync_course', 'course', $m['code'], 'failed', $e->getMessage(), $request->userId());
            }
        }
        self::log('sync_courses', 'course', null, $counts['failed'] || $counts['missing'] ? 'failed' : 'ok',
            "{$counts['ok']} synced, {$counts['missing']} missing, {$counts['failed']} failed", $request->userId());
        return $counts + self::mappings();
    }

    // ================================================================== enrollments

    /**
     * Called for every audit row (ActivityLog::insert). Enrollment lifecycle events queue a
     * reconcile of that enrollment's LMS counterpart, run after the transaction commits.
     */
    public static function fromActivity(string $action, ?string $targetType, ?int $targetId, ?int $actorId): void
    {
        if ($targetType !== 'enrollment' || $targetId === null || !in_array($action, self::SYNC_ACTIONS, true)) {
            return;
        }
        try {
            if (!self::enabled()) {
                return;
            }
        } catch (\Throwable) {
            return; // e.g. before migration 016 — the integration simply isn't there yet
        }
        DB::afterCommit(static fn () => self::reconcile($targetId, $actorId, 'auto'));
    }

    /**
     * Brings an enrollment's LMS counterpart in line with the TST enrollment. Idempotent and safe to
     * repeat (payment confirmation, staff activation, retries): the row is claimed atomically, an
     * existing LMS enrollment is detected before enrolling, and nothing here throws to the caller.
     *
     * "enrolled" is recorded only when the LMS confirms it (CONFIRMED_LMS_STATUSES). When an enroll
     * request may have been applied without confirmation and the adapter has no reliable lookup, the
     * counterpart becomes "unknown" and is never re-sent automatically; staff verify in the LMS first
     * ($verifiedNotEnrolled, via Retry with confirmation).
     *
     * @param LmsProvider|null $provider test seam; normally the configured, switched-on adapter
     * @return array<string, mixed>|null the counterpart's status (null when nothing applies)
     */
    public static function reconcile(int $enrollmentId, ?int $actorId, string $trigger, ?LmsProvider $provider = null, bool $verifiedNotEnrolled = false): ?array
    {
        $p = $provider ?? self::active();
        if ($p === null) {
            return null;
        }
        $e = DB::first(
            'SELECT e.id, e.enrollment_code, e.status, e.course_id, s.id AS student_id, s.student_code, s.full_name, COALESCE(NULLIF(s.email, \'\'), u.email) AS email
               FROM enrollments e JOIN students s ON s.id = e.student_id LEFT JOIN users u ON u.id = s.user_id WHERE e.id = ?',
            [$enrollmentId],
        );
        if (!$e) {
            return null;
        }
        $want = match ((string) $e['status']) {
            'active' => 'enrolled',
            'suspended', 'cancelled' => 'unenrolled',
            default => null, // pending (not paid yet) and completed (the LMS keeps its record) change nothing
        };
        $row = DB::first('SELECT * FROM lms_enrollments WHERE enrollment_id = ?', [$enrollmentId]);
        if ($want === null || ($want === 'unenrolled' && (!$row || $row['status'] !== 'enrolled'))) {
            return $row ? self::presentRow($row) : null;
        }
        if ($want === 'enrolled' && $row && $row['status'] === 'enrolled') {
            return self::presentRow($row); // already there — never enroll twice
        }
        if (!$row) {
            DB::query('INSERT IGNORE INTO lms_enrollments (enrollment_id, external_ref, lms_provider, status) VALUES (?, ?, ?, ?)',
                [$enrollmentId, self::ref($enrollmentId), $p->key(), 'pending']);
            $row = DB::first('SELECT * FROM lms_enrollments WHERE enrollment_id = ?', [$enrollmentId]);
        }
        $staleBefore = gmdate('Y-m-d H:i:s', time() - self::STALE_PROCESSING_MINUTES * 60);
        $canLookUp = $p->supports('getEnrollment');
        // A crashed enroll attempt may already have reached the LMS. Without a reliable lookup it must
        // not be re-sent: park it for staff verification instead of reclaiming it.
        if ($want === 'enrolled' && !$canLookUp && $row['status'] === 'processing') {
            $parked = DB::query("UPDATE lms_enrollments SET status = 'unknown', last_error = ? WHERE id = ? AND status = 'processing' AND last_attempt_at < ?",
                ['A previous attempt stopped before the LMS answered. Check the LMS, then retry with confirmation.', (int) $row['id'], $staleBefore])->rowCount();
            if ($parked === 1) {
                self::log('enroll', 'enrollment', (string) $e['enrollment_code'], 'failed', 'Interrupted attempt: outcome unknown, verification required', $actorId);
            }
            return self::presentRow(DB::first('SELECT * FROM lms_enrollments WHERE id = ?', [(int) $row['id']]));
        }
        // Claim: only one request at a time works on a counterpart (a crashed attempt is reclaimable after a few minutes).
        $from = $want === 'enrolled'
            ? "'pending', 'failed', 'not_mapped', 'unenrolled'" . ($verifiedNotEnrolled ? ", 'unknown'" : '')
            : "'enrolled'";
        $claimed = DB::query(
            "UPDATE lms_enrollments SET status = 'processing', attempts = attempts + 1, last_attempt_at = ?, lms_provider = ?
              WHERE id = ? AND (status IN ({$from}) OR (status = 'processing' AND last_attempt_at < ?))",
            [DB::now(), $p->key(), (int) $row['id'], $staleBefore],
        )->rowCount();
        if ($claimed === 0) {
            return self::presentRow(DB::first('SELECT * FROM lms_enrollments WHERE id = ?', [(int) $row['id']]));
        }
        $ref = (string) $row['external_ref'];
        $code = (string) $e['enrollment_code'];
        try {
            $map = DB::first('SELECT lms_course_id FROM lms_course_map WHERE course_id = ? AND lms_provider = ?', [(int) $e['course_id'], $p->key()]);
            if ($want === 'enrolled' && !$map) {
                self::finish((int) $row['id'], 'not_mapped', "This course isn't mapped to an LMS course yet.");
                self::log('enroll', 'enrollment', $code, 'skipped', 'Course not mapped to an LMS course', $actorId);
                return self::presentRow(DB::first('SELECT * FROM lms_enrollments WHERE id = ?', [(int) $row['id']]));
            }
            if ($want === 'enrolled') {
                $lmsCourse = (string) $map['lms_course_id'];
                $user = self::ensureUser($p, $e, $actorId);
                // Only a confirmed LMS enrollment counts — a removed / cancelled one found by lookup does not.
                $found = $canLookUp ? $p->getEnrollment($user, $lmsCourse, $ref) : null;
                $existing = self::confirmed($found) ? $found : null;
                $result = $existing ?? $p->enrollUser($user, $lmsCourse, $ref);
                if (!self::confirmed($result)) {
                    // The LMS answered but didn't confirm: the request may or may not have been applied.
                    throw LmsException::ambiguous('The LMS did not confirm the enrollment.');
                }
                DB::query("UPDATE lms_enrollments SET status = 'enrolled', lms_course_id = ?, lms_user_id = ?, lms_enrollment_id = ?, last_error = NULL, synced_at = ? WHERE id = ?",
                    [$lmsCourse, $user, isset($result['id']) && $result['id'] !== '' ? mb_substr((string) $result['id'], 0, 100) : null, DB::now(), (int) $row['id']]);
                self::log('enroll', 'enrollment', $code, 'ok', ($existing ? 'Already enrolled in' : 'Enrolled in') . " LMS course {$lmsCourse} ({$trigger})", $actorId);
            } else {
                if ($p->supports('unenrollUser') && $row['lms_user_id'] && $row['lms_course_id']) {
                    $p->unenrollUser((string) $row['lms_user_id'], (string) $row['lms_course_id'], $ref);
                    self::log('unenroll', 'enrollment', $code, 'ok', "Unenrolled from LMS course {$row['lms_course_id']} ({$trigger})", $actorId);
                } else {
                    self::log('unenroll', 'enrollment', $code, 'skipped', 'The LMS adapter cannot unenroll — remove access in the LMS by hand', $actorId);
                }
                DB::query("UPDATE lms_enrollments SET status = 'unenrolled', last_error = NULL, synced_at = ? WHERE id = ?", [DB::now(), (int) $row['id']]);
            }
        } catch (LmsException $ex) {
            // The TST payment and enrollment stay exactly as they are; staff see this and can retry.
            if ($want === 'enrolled' && $ex->ambiguous && !$canLookUp) {
                // No reliable lookup: an automatic resend could create a duplicate LMS enrollment.
                self::finish((int) $row['id'], 'unknown', $ex->getMessage() . ' Check the LMS before retrying.');
            } else {
                // Definite failure, or a lookup will run first on retry — safe to retry.
                self::finish((int) $row['id'], 'failed', $ex->getMessage());
            }
            self::log($want === 'enrolled' ? 'enroll' : 'unenroll', 'enrollment', $code, 'failed', $ex->getMessage(), $actorId);
        } catch (\Throwable $ex) {
            self::finish((int) $row['id'], 'failed', 'Unexpected error while syncing with the LMS.');
            self::log($want === 'enrolled' ? 'enroll' : 'unenroll', 'enrollment', $code, 'failed', 'Unexpected error: ' . mb_substr($ex->getMessage(), 0, 150), $actorId);
        }
        return self::presentRow(DB::first('SELECT * FROM lms_enrollments WHERE id = ?', [(int) $row['id']]));
    }

    private static function finish(int $rowId, string $status, string $error): void
    {
        DB::query('UPDATE lms_enrollments SET status = ?, last_error = ? WHERE id = ?', [$status, mb_substr($error, 0, 255), $rowId]);
    }

    /** True only for an adapter answer that confirms an enrollment exists in the LMS. */
    private static function confirmed(mixed $r): bool
    {
        return is_array($r) && is_string($r['status'] ?? null) && in_array(strtolower($r['status']), self::CONFIRMED_LMS_STATUSES, true);
    }

    /** The learner's LMS user id: the mapping, else a match by email, else a new LMS user (no duplicates). */
    private static function ensureUser(LmsProvider $p, array $e, ?int $actorId): string
    {
        $mapped = DB::value('SELECT lms_user_id FROM lms_user_map WHERE student_id = ? AND lms_provider = ?', [(int) $e['student_id'], $p->key()]);
        if ($mapped) {
            return (string) $mapped;
        }
        $email = trim((string) $e['email']);
        if ($email === '') {
            throw new LmsException("{$e['student_code']} has no email address, so no LMS account can be found or created.");
        }
        $status = 'linked';
        $user = $p->supports('findUser') ? $p->findUserByEmail($email) : null;
        if ($user === null) {
            if (!$p->supports('createUser')) {
                throw new LmsException("No LMS account uses {$email}, and the LMS adapter can't create accounts. Create it in the LMS, then retry.");
            }
            [$first, $last] = array_pad(explode(' ', trim((string) $e['full_name']), 2), 2, '');
            $user = $p->createUser(['email' => $email, 'firstName' => $first, 'lastName' => $last !== '' ? $last : $first, 'externalRef' => 'tst-student-' . $e['student_id']]);
            $status = 'created';
        }
        $lmsUserId = trim((string) ($user['id'] ?? ''));
        if ($lmsUserId === '' || mb_strlen($lmsUserId) > 100) {
            throw new LmsException('The LMS returned an account without a usable id.');
        }
        // A concurrent request may have linked the same learner meanwhile — the unique keys keep one row.
        DB::query('INSERT IGNORE INTO lms_user_map (student_id, lms_provider, lms_user_id, lms_username, lms_status, last_synced_at) VALUES (?, ?, ?, ?, ?, ?)',
            [(int) $e['student_id'], $p->key(), $lmsUserId, $user['username'] ?? $user['email'] ?? null, $status, DB::now()]);
        $linked = DB::value('SELECT lms_user_id FROM lms_user_map WHERE student_id = ? AND lms_provider = ?', [(int) $e['student_id'], $p->key()]);
        if ($linked === null || $linked === false || (string) $linked === '') {
            // The insert was ignored because this LMS account already belongs to another TST learner
            // (e.g. an email address that moved between learners). Never enroll under someone else's account.
            $other = DB::value('SELECT s.student_code FROM lms_user_map m JOIN students s ON s.id = m.student_id WHERE m.lms_provider = ? AND m.lms_user_id = ?',
                [$p->key(), $lmsUserId]);
            self::log('link_user', 'student', (string) $e['student_code'], 'failed', "LMS user {$lmsUserId} is already linked to " . ($other ?: 'another learner'), $actorId);
            throw new LmsException("The LMS account for this email is already linked to another learner (" . ($other ?: 'unknown') . '). Resolve the duplicate accounts, then retry.');
        }
        self::log($status === 'created' ? 'create_user' : 'link_user', 'student', (string) $e['student_code'], 'ok',
            ($status === 'created' ? 'Created' : 'Linked existing') . " LMS user {$lmsUserId}", $actorId);
        return (string) $linked;
    }

    public static function ref(int $enrollmentId): string
    {
        return "tst-enrollment-{$enrollmentId}";
    }

    /** @param array<string, mixed> $r */
    private static function presentRow(array $r): array
    {
        return [
            'status' => $r['status'], 'externalRef' => $r['external_ref'], 'lmsCourseId' => $r['lms_course_id'], 'lmsUserId' => $r['lms_user_id'],
            'attempts' => (int) $r['attempts'], 'lastError' => $r['last_error'],
            'lastAttemptAt' => AuthService::iso($r['last_attempt_at']), 'syncedAt' => AuthService::iso($r['synced_at']),
        ];
    }

    /** For the staff enrollment page: the LMS counterpart (null when there is none). */
    public static function statusFor(int $enrollmentId): array
    {
        $row = DB::first('SELECT * FROM lms_enrollments WHERE enrollment_id = ?', [$enrollmentId]);
        return ['enabled' => self::enabled(), 'sync' => $row ? self::presentRow($row) : null];
    }

    /** POST /api/lms/enrollments/{code}/retry — re-checks everything and tries again; never duplicates. */
    public static function retry(Request $request, string $code): array
    {
        $e = DB::first('SELECT id, enrollment_code, status FROM enrollments WHERE enrollment_code = ?', [$code]);
        if (!$e) {
            throw HttpException::notFound('Enrollment not found.');
        }
        if (self::active() === null) {
            throw new HttpException(409, "The LMS integration isn't switched on.", null, 'lms_disabled');
        }
        if (!in_array($e['status'], ['active', 'suspended', 'cancelled'], true)) {
            throw HttpException::validation(['status' => "{$code} is {$e['status']} — only active enrollments go to the LMS."], "{$code} is {$e['status']} — only active enrollments go to the LMS.");
        }
        // An unconfirmed earlier attempt may already have enrolled the learner: resend only after staff
        // checked the LMS and confirm the learner is NOT enrolled there.
        $current = DB::value('SELECT status FROM lms_enrollments WHERE enrollment_id = ?', [(int) $e['id']]);
        $verified = $current === 'unknown' && $request->input('confirm') === true;
        if ($current === 'unknown' && !$verified) {
            throw new HttpException(409, "An earlier attempt for {$code} may already have reached the LMS. Check the LMS first; retry with confirmation only if the learner is not enrolled there.", null, 'lms_verification_required');
        }
        $result = self::reconcile((int) $e['id'], $request->userId(), 'retry', null, $verified);
        ActivityLogger::log($request, 'lms.enrollment_retried', "Retried the LMS sync of {$code} — " . ($result['status'] ?? 'nothing to do')
            . ($verified ? ' (staff confirmed the learner was not enrolled in the LMS)' : ''), (int) $e['id'],
            ['status' => $result['status'] ?? null, 'verifiedNotEnrolled' => $verified], null, 'enrollment');
        return ['enrollment' => $code, 'sync' => $result];
    }

    /** POST /api/lms/enrollments/sync — every active enrollment not yet in the LMS (e.g. after switching the integration on). */
    public static function syncPending(Request $request): array
    {
        if (self::active() === null) {
            throw new HttpException(409, "The LMS integration isn't switched on.", null, 'lms_disabled');
        }
        $ids = array_map('intval', array_column(DB::all(
            "SELECT e.id FROM enrollments e LEFT JOIN lms_enrollments le ON le.enrollment_id = e.id
              WHERE e.status = 'active' AND (le.id IS NULL OR le.status IN ('pending', 'failed', 'not_mapped', 'unenrolled'))
              ORDER BY e.id LIMIT 200",
        ), 'id'));
        $counts = ['enrolled' => 0, 'failed' => 0, 'not_mapped' => 0, 'other' => 0];
        foreach ($ids as $id) {
            $s = self::reconcile($id, $request->userId(), 'bulk')['status'] ?? 'other';
            $counts[isset($counts[$s]) ? $s : 'other']++;
        }
        self::log('sync_enrollments', 'enrollment', null, $counts['failed'] ? 'failed' : 'ok',
            count($ids) . " checked: {$counts['enrolled']} enrolled, {$counts['not_mapped']} not mapped, {$counts['failed']} failed", $request->userId());
        return ['checked' => count($ids)] + $counts;
    }

    /** GET /api/lms/enrollments?status=&search=&page= — LMS counterparts that need attention (or all). */
    public static function enrollments(Request $request): array
    {
        $status = (string) ($request->query('status') ?? 'problems');
        $b = new SqlParams();
        $where = [];
        if ($status === 'problems') {
            $where[] = 'le.status IN ' . $b->in(self::PROBLEM_STATUSES);
        } elseif (in_array($status, ['pending', 'processing', 'enrolled', 'unenrolled', 'failed', 'not_mapped', 'unknown'], true)) {
            $where[] = 'le.status = ' . $b->add($status);
        }
        $search = trim((string) ($request->query('search') ?? ''));
        if ($search !== '') {
            $like = '%' . addcslashes(mb_substr($search, 0, 60), '%_\\') . '%';
            $where[] = '(e.enrollment_code LIKE ' . $b->add($like) . ' OR s.student_code LIKE ' . $b->add($like) . ' OR s.full_name LIKE ' . $b->add($like) . ' OR c.title LIKE ' . $b->add($like) . ')';
        }
        $sql = 'FROM lms_enrollments le JOIN enrollments e ON e.id = le.enrollment_id JOIN students s ON s.id = e.student_id JOIN courses c ON c.id = e.course_id'
            . ($where ? ' WHERE ' . implode(' AND ', $where) : '');
        $size = 25;
        $total = (int) DB::value("SELECT COUNT(*) {$sql}", $b->all());
        $page = max(1, min((int) ($request->query('page') ?? 1), max(1, (int) ceil($total / $size))));
        $rows = DB::all("SELECT le.*, e.enrollment_code, e.status AS tst_status, s.student_code, s.full_name, c.code AS course_code, c.title {$sql}
                          ORDER BY le.updated_at DESC, le.id DESC LIMIT {$size} OFFSET " . (($page - 1) * $size), $b->all());
        $counts = self::counts();
        return [
            'items' => array_map(static fn ($r) => [
                'enrollment' => $r['enrollment_code'], 'enrollmentStatus' => $r['tst_status'],
                'student' => ['id' => $r['student_code'], 'name' => $r['full_name']], 'course' => ['code' => $r['course_code'], 'title' => $r['title']],
            ] + self::presentRow($r), $rows),
            'page' => $page, 'pageSize' => $size, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $size)), 'counts' => $counts,
        ];
    }

    /** @return array<string, int> LMS counterparts by status, plus all / problems */
    private static function counts(): array
    {
        $counts = ['all' => 0];
        foreach (DB::all('SELECT status, COUNT(*) AS n FROM lms_enrollments GROUP BY status') as $r) {
            $counts[$r['status']] = (int) $r['n'];
            $counts['all'] += (int) $r['n'];
        }
        $counts['problems'] = array_sum(array_map(static fn ($k) => $counts[$k] ?? 0, self::PROBLEM_STATUSES));
        return $counts;
    }

    // ================================================================== learner access

    /**
     * Whether a learner can open a course in the LMS, from the enrollment and its LMS counterpart.
     * Learner-facing wording only — staff see the real error on the enrollment page.
     * @return array{state: string, note: ?string, url: ?string}
     */
    public static function learnerAccess(int $enrollmentId, string $tstStatus, int $courseId): array
    {
        if (!in_array($tstStatus, ['active', 'completed'], true)) {
            return ['state' => 'locked', 'note' => null, 'url' => null];
        }
        try {
            $enabled = self::enabled();
        } catch (\Throwable) {
            $enabled = false;
        }
        if (!$enabled) {
            return ['state' => 'unavailable', 'note' => "Online access to this course isn't set up yet. TST will tell you how to start.", 'url' => null];
        }
        $provider = (string) self::settings()['provider'];
        $map = DB::first('SELECT lms_url FROM lms_course_map WHERE course_id = ? AND lms_provider = ?', [$courseId, $provider]);
        $row = DB::first('SELECT status FROM lms_enrollments WHERE enrollment_id = ?', [$enrollmentId]);
        if (!$map) {
            return ['state' => 'unavailable', 'note' => "This course isn't available in the online learning system yet. TST will tell you how to start.", 'url' => null];
        }
        $status = $row['status'] ?? null;
        if ($status !== 'enrolled') {
            $note = match ($status) {
                'unknown' => 'Your LMS access needs verification. Contact TST support before another enrollment is attempted.',
                'failed' => 'Your LMS access could not be confirmed. Contact TST support for help.',
                'not_mapped', 'unenrolled' => 'Your LMS access is unavailable. Contact TST support for help.',
                default => 'Your LMS access is awaiting confirmation. Check back or contact TST support.',
            };
            return ['state' => in_array($status, ['failed', 'unknown', 'not_mapped', 'unenrolled'], true) ? 'unavailable' : 'setting_up',
                'note' => $note, 'url' => null];
        }
        if (!$map['lms_url']) {
            return ['state' => 'no_url', 'note' => 'Your access is ready. Sign in to the TST online learning system to start this course.', 'url' => null];
        }
        return ['state' => 'ready', 'note' => null, 'url' => (string) $map['lms_url']];
    }

    // ================================================================== overview & log

    /** GET /api/lms/overview — staff with courses.view. No credentials, just whether it's set up. */
    public static function overview(Request $request): array
    {
        $s = self::publicSettings();
        $courses = DB::first('SELECT COUNT(*) AS total, (SELECT COUNT(*) FROM lms_course_map WHERE lms_provider = ?) AS mapped FROM courses', [$s['provider']]) ?? [];
        return [
            'enabled' => $s['enabled'], 'configured' => $s['configured'], 'provider' => $s['provider'],
            'providerLabel' => LmsProviders::all()[$s['provider']]['label'] ?? $s['provider'], 'adapterAvailable' => $s['adapterAvailable'],
            'lastTest' => $s['lastTest'], 'courses' => ['total' => (int) ($courses['total'] ?? 0), 'mapped' => (int) ($courses['mapped'] ?? 0)],
            'enrollments' => self::counts(),
        ];
    }

    /** GET /api/lms/log?page= */
    public static function syncLog(Request $request): array
    {
        $size = 30;
        $total = (int) DB::value('SELECT COUNT(*) FROM lms_sync_log');
        $page = max(1, min((int) ($request->query('page') ?? 1), max(1, (int) ceil($total / $size))));
        $rows = DB::all('SELECT l.*, u.full_name AS actor FROM lms_sync_log l LEFT JOIN users u ON u.id = l.actor_user_id ORDER BY l.id DESC LIMIT ' . $size . ' OFFSET ' . (($page - 1) * $size));
        return [
            'items' => array_map(static fn ($r) => [
                'id' => (int) $r['id'], 'operation' => $r['operation'], 'entityType' => $r['entity_type'], 'entityId' => $r['entity_id'],
                'status' => $r['status'], 'message' => $r['message'], 'actor' => $r['actor'] ?? 'System', 'at' => AuthService::iso($r['created_at']),
            ], $rows),
            'page' => $page, 'pageSize' => $size, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $size)),
        ];
    }

    /** Safe by construction: callers pass operation names, record numbers and LmsException messages (no secrets). */
    private static function log(string $operation, ?string $entityType, ?string $entityId, string $status, string $message, ?int $actorId): void
    {
        DB::query('INSERT INTO lms_sync_log (operation, entity_type, entity_id, status, message, actor_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$operation, $entityType, $entityId, $status, mb_substr($message, 0, 255), $actorId ?: null, DB::now()]);
    }
}
