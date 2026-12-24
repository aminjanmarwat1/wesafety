<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Services\Lms\Moodle\MoodleCapabilities as Caps;
use App\Services\Lms\Moodle\MoodleClient;
use App\Services\Lms\Moodle\MoodleException;
use App\Services\Lms\Moodle\MoodleReportMetrics as Metrics;
use App\Services\MoodleIntegrationService as Moodle;

/**
 * Moodle read-only reporting: Moodle Analytics (Stage L3, docs/architecture/PHASE_L3_IMPLEMENTATION_REPORT.md).
 * Super Admin only (routes /api/lms/moodle/reporting*).
 *
 * Aggregate totals only: registered, active and suspended learners; total, active and inactive courses; course
 * enrolments; course completions (only once confirmed). Each comes from one Moodle Report Builder custom report built
 * by the TST LMS administrator and validated by MoodleReportMetrics. No learner record is ever requested, returned or
 * stored. Moodle figures are kept apart from platform figures: own tables, always labelled "Moodle LMS".
 *
 * Synchronisation is manual ("Sync Now") and only through the KPI reporting capability, which is OFF by default.
 * A sync runs only when MoodleIntegrationService::canUse('kpi_reporting') says so: LMS traffic allowed, the capability
 * switched on after its own passing test (under 24 hours old), and the last connection test passing. The only Moodle
 * function it may call is core_reportbuilder_retrieve_report.
 *  - One sync at a time: a UNIQUE running slot (a second request answers 409); a crashed sync is released after its
 *    lock expires.
 *  - Safe timeouts and retries: each request times out after LMS_TIMEOUT_SECONDS. A read with no answer, or an HTTP
 *    5xx, is tried again (LMS_REPORT_ATTEMPTS, default 2; LMS_REPORT_RETRY_DELAY_MS apart). A Moodle refusal is never
 *    retried. The whole sync has a time budget.
 *  - All or nothing: a sync succeeds only if every configured report was read and validated and the totals are
 *    consistent. It then becomes the snapshot. A failed sync keeps no values, and the previous successful snapshot
 *    stays on show.
 * No cron job runs this; nothing is scheduled.
 */
final class MoodleReportingService
{
    public const CAPABILITY = 'kpi_reporting';
    public const SOURCE_LABEL = 'Moodle LMS';

    private static function attempts(): int
    {
        return max(1, min(3, (int) Config::get('app.lms.report_attempts', 2)));
    }

    private static function retryDelayMs(): int
    {
        return max(0, min(5000, (int) Config::get('app.lms.report_retry_delay_ms', 500)));
    }

    private static function timeoutSeconds(): int
    {
        return max(2, (int) Config::get('app.lms.timeout_seconds', 10));
    }

    /** The longest a sync may take: every report timing out on every attempt, capped at 4 minutes. */
    private static function budgetSeconds(): int
    {
        return min(240, count(Metrics::keys()) * self::attempts() * (self::timeoutSeconds() + 1));
    }

    private static function lockSeconds(): int
    {
        return self::budgetSeconds() + 60;
    }

    private static function iso(?string $at): ?string
    {
        return $at ? AuthService::iso($at) : null;
    }

    /** @return array<string, array{reportId: ?int, confirmedAt: ?string}> */
    private static function config(): array
    {
        $rows = [];
        foreach (DB::all('SELECT metric, report_id, confirmed_at FROM lms_moodle_report_metrics') as $r) {
            $rows[(string) $r['metric']] = $r;
        }
        $out = [];
        foreach (Metrics::keys() as $k) {
            $r = $rows[$k] ?? null;
            $out[$k] = ['reportId' => $r !== null && $r['report_id'] !== null ? (int) $r['report_id'] : null, 'confirmedAt' => $r['confirmed_at'] ?? null];
        }
        return $out;
    }

    /** Metrics a sync would read: a report is set and, for completions, confirmed. */
    private static function readable(array $cfg): array
    {
        return array_keys(array_filter($cfg, static fn ($c, $k) => $c['reportId'] !== null && (!Metrics::get($k)['confirm'] || $c['confirmedAt'] !== null), ARRAY_FILTER_USE_BOTH));
    }

    /** @return array{0: bool, 1: ?string} */
    private static function canSync(array $cfg): array
    {
        [$ok, $why] = Moodle::canUse(self::CAPABILITY);
        if (!$ok) {
            return [false, $why];
        }
        if (self::readable($cfg) === []) {
            return [false, 'Enter the Moodle report ID of at least one metric first (LMS → Moodle → Reporting reports).'];
        }
        return [true, null];
    }

    private static function json(array $v): string
    {
        return (string) json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    /** @return array<string, mixed> */
    private static function decode(?string $json): array
    {
        $v = $json ? json_decode($json, true) : null;
        return is_array($v) ? $v : [];
    }

    // ================================================================== GET

    /** GET /api/lms/moodle/reporting — Super Admin. The last successful snapshot, the last sync and the set-up. */
    public static function view(): array
    {
        $cfg = self::config();
        [$canSync, $why] = self::canSync($cfg);
        $running = DB::first('SELECT id, started_at, lock_expires_at FROM lms_moodle_report_syncs WHERE running_slot = 1');
        $runningNow = $running !== null && strtotime((string) $running['lock_expires_at'] . ' UTC') >= time();
        $snap = DB::first("SELECT * FROM lms_moodle_report_syncs WHERE status = 'succeeded' ORDER BY id DESC LIMIT 1");
        $last = DB::first("SELECT * FROM lms_moodle_report_syncs WHERE status <> 'running' ORDER BY id DESC LIMIT 1");
        $history = DB::all("SELECT * FROM lms_moodle_report_syncs WHERE status <> 'running' ORDER BY id DESC LIMIT 10");
        $ctx = Moodle::reportingContext(self::CAPABILITY);
        $cap = Caps::get(self::CAPABILITY);
        return [
            'source' => ['label' => self::SOURCE_LABEL, 'siteUrl' => $ctx['baseUrl'], 'siteName' => $ctx['siteName']],
            'integrationAllowed' => Moodle::integrationAllowed(),
            'capability' => ['key' => self::CAPABILITY, 'label' => $cap['label'], 'enabled' => $ctx['enabled'], 'lastTest' => $ctx['lastTest']],
            'canSync' => $canSync && !$runningNow,
            'cannotSyncReason' => $runningNow ? 'A Moodle sync is running. Wait for it to finish.' : $why,
            'running' => $runningNow ? ['id' => (int) $running['id'], 'startedAt' => self::iso($running['started_at'])] : null,
            'snapshot' => $snap !== null ? self::snapshot($snap) : null,
            'lastSync' => $last !== null ? self::run($last, true) : null,
            'history' => array_map(static fn ($r) => self::run($r, false), $history),
            'reports' => array_map(static function (string $k) use ($cfg): array {
                $m = Metrics::get($k);
                return [
                    'key' => $k, 'label' => $m['label'], 'family' => $m['family'], 'definition' => $m['definition'],
                    'sources' => array_map(static fn ($s) => ['class' => $s, 'name' => Metrics::SOURCE_NAMES[$s] ?? $s], $m['sources']),
                    'reportId' => $cfg[$k]['reportId'],
                    'requiresConfirmation' => $m['confirm'],
                    'confirmed' => $cfg[$k]['confirmedAt'] !== null,
                    'confirmedAt' => self::iso($cfg[$k]['confirmedAt']),
                ];
            }, Metrics::keys()),
            'limits' => ['attempts' => self::attempts(), 'timeoutSeconds' => self::timeoutSeconds(), 'retryDelayMs' => self::retryDelayMs(), 'budgetSeconds' => self::budgetSeconds()],
        ];
    }

    /** A succeeded sync as a snapshot: every metric, with its value (or null when unavailable) and status. */
    private static function snapshot(array $r): array
    {
        $stored = self::decode($r['metrics']);
        $metrics = [];
        foreach (Metrics::keys() as $k) {
            $m = Metrics::get($k);
            $s = is_array($stored[$k] ?? null) ? $stored[$k] : ['status' => 'not_configured'];
            $status = in_array($s['status'] ?? null, ['ok', 'not_configured', 'not_verified'], true) ? $s['status'] : 'not_configured';
            $metrics[] = [
                'key' => $k, 'label' => $m['label'], 'family' => $m['family'], 'status' => $status,
                'value' => $status === 'ok' && is_int($s['value'] ?? null) ? $s['value'] : null,
                'reportId' => is_int($s['reportId'] ?? null) ? $s['reportId'] : null,
                'message' => is_string($s['message'] ?? null) ? $s['message'] : null,
            ];
        }
        return [
            'syncId' => (int) $r['id'],
            'capturedAt' => self::iso($r['period_end'] ?? $r['finished_at']),
            // Point-in-time totals: everything the reports count, as at the moment they were read.
            'period' => ['type' => 'as_at', 'start' => self::iso($r['period_start']), 'end' => self::iso($r['period_end'] ?? $r['finished_at'])],
            'siteUrl' => $r['site_url'],
            'siteRelease' => $r['site_release'],
            'metrics' => $metrics,
            'checks' => array_values((array) (self::decode($r['checks'])['checks'] ?? [])),
        ];
    }

    /** A sync run for the history (failed runs carry statuses and messages only; they never kept values). */
    private static function run(array $r, bool $detail): array
    {
        $out = [
            'id' => (int) $r['id'], 'status' => $r['status'], 'trigger' => $r['trigger_type'],
            'startedAt' => self::iso($r['started_at']), 'finishedAt' => self::iso($r['finished_at']),
            'durationMs' => $r['duration_ms'] !== null ? (int) $r['duration_ms'] : null,
            'requests' => (int) $r['requests'], 'retries' => (int) $r['retries'],
            'message' => $r['message'], 'errorcode' => $r['lms_errorcode'],
        ];
        if ($detail) {
            $stored = self::decode($r['metrics']);
            $out['metrics'] = array_map(static function (string $k) use ($stored): array {
                $s = is_array($stored[$k] ?? null) ? $stored[$k] : [];
                return ['key' => $k, 'label' => Metrics::get($k)['label'], 'status' => is_string($s['status'] ?? null) ? $s['status'] : null,
                    'reportId' => is_int($s['reportId'] ?? null) ? $s['reportId'] : null, 'problem' => $s['problem'] ?? null,
                    'message' => is_string($s['message'] ?? null) ? $s['message'] : null];
            }, Metrics::keys());
            $out['checks'] = array_values((array) (self::decode($r['checks'])['checks'] ?? []));
        }
        return $out;
    }

    // ================================================================== PUT set-up

    /**
     * PUT /api/lms/moodle/reporting/reports {reports: {metric: reportId|null}, completionsConfirmed?: bool} — Super
     * Admin. Platform set-up only: nothing is sent to Moodle. One report per metric, so nothing is counted twice.
     */
    public static function saveReports(Request $request): array
    {
        $in = $request->input('reports', []);
        $confirm = $request->input('completionsConfirmed');
        $errors = [];
        if (!is_array($in) || ($in !== [] && array_is_list($in))) {
            throw HttpException::validation(['reports' => 'Send the report IDs as {metric: ID or null}.'], 'Send the report IDs as {metric: ID or null}.');
        }
        if ($confirm !== null && !is_bool($confirm)) {
            $errors['completionsConfirmed'] = 'Use true or false.';
        }
        $current = self::config();
        $next = array_map(static fn ($c) => $c['reportId'], $current);
        foreach ($in as $k => $v) {
            $k = (string) $k;
            if (!Metrics::exists($k)) {
                $errors["reports.{$k}"] = 'Unknown metric.';
                continue;
            }
            if (is_string($v) && trim($v) !== '' && ctype_digit(trim($v))) {
                $v = (int) trim($v);
            }
            if ($v === null || $v === '') {
                $next[$k] = null;
            } elseif (!is_int($v) || $v < 1 || $v > 2_147_483_647) {
                $errors["reports.{$k}"] = "Enter the report's ID, a whole number (in Moodle, the id=… in the report's address), or leave it empty.";
            } else {
                $next[$k] = $v;
            }
        }
        $used = [];
        foreach ($next as $k => $v) {
            if ($v === null) {
                continue;
            }
            if (isset($used[$v])) {
                $errors["reports.{$k}"] = "Report {$v} is already used for " . Metrics::get($used[$v])['label'] . ': each metric needs its own report, so nothing is counted twice.';
                continue;
            }
            $used[$v] = $k;
        }
        if ($confirm === true && $next['completions_total'] === null) {
            $errors['completionsConfirmed'] = 'Enter the course completions report ID before confirming its data.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $changed = array_keys(array_filter($next, static fn ($v, $k) => $v !== $current[$k]['reportId'], ARRAY_FILTER_USE_BOTH));
        $actor = $request->userId() ?: null;
        $confirmWas = $current['completions_total']['confirmedAt'] !== null;
        // A confirmation is for one report: changing the completions report withdraws it.
        $confirmNow = in_array('completions_total', $changed, true) ? ($confirm === true) : ($confirm ?? $confirmWas);
        $now = DB::now();
        DB::transaction(function () use ($next, $changed, $actor, $confirmNow, $confirmWas, $now): void {
            foreach (Metrics::keys() as $k) {
                DB::query('INSERT IGNORE INTO lms_moodle_report_metrics (metric) VALUES (?)', [$k]);
            }
            // Clear first, then set, so swapping two IDs never trips the one-report-per-metric key.
            foreach ($changed as $k) {
                DB::query('UPDATE lms_moodle_report_metrics SET report_id = NULL, updated_by = ? WHERE metric = ?', [$actor, $k]);
            }
            foreach ($changed as $k) {
                if ($next[$k] !== null) {
                    DB::query('UPDATE lms_moodle_report_metrics SET report_id = ? WHERE metric = ?', [$next[$k], $k]);
                }
            }
            if ($confirmNow && !$confirmWas) {
                DB::query("UPDATE lms_moodle_report_metrics SET confirmed_at = ?, confirmed_by = ?, updated_by = ? WHERE metric = 'completions_total'", [$now, $actor, $actor]);
            } elseif (!$confirmNow && $confirmWas) {
                DB::query("UPDATE lms_moodle_report_metrics SET confirmed_at = NULL, confirmed_by = NULL, updated_by = ? WHERE metric = 'completions_total'", [$actor]);
            }
        });
        $what = array_map(static fn ($k) => $k . '=' . ($next[$k] ?? 'none'), $changed);
        if ($confirmNow !== $confirmWas) {
            $what[] = $confirmNow ? 'completions confirmed' : 'completions confirmation withdrawn';
        }
        if ($what) {
            // Metric keys and report IDs only: neither is personal data.
            ActivityLogger::log($request, 'lms.moodle_reporting_updated', 'Updated the Moodle reporting reports (' . implode(', ', $what) . ')', null, ['metrics' => $changed, 'completionsConfirmed' => $confirmNow]);
            Moodle::logSync('report_settings_updated', self::CAPABILITY, 'ok', 'Changed: ' . implode(', ', $what), $actor);
        }
        return self::view();
    }

    // ================================================================== POST sync

    /**
     * POST /api/lms/moodle/reporting/sync — Super Admin. Reads every configured report once (read-only), validates
     * the answers and, if all is well, stores them as the new snapshot. 409 while another sync runs.
     * @return array{ok: bool, started: bool, syncId?: int, message: string, reporting: array}
     */
    public static function sync(Request $request): array
    {
        $actor = $request->userId() ?: null;
        $cfg = self::config();
        [$can, $why] = self::canSync($cfg);
        $client = null;
        $url = null;
        if ($can) {
            [$client, $why, $url] = Moodle::clientFor(self::CAPABILITY, [Metrics::RETRIEVE]);
        }
        if ($client === null) {
            $msg = (string) $why . ' Nothing was sent to Moodle.';
            Moodle::logSync('report_sync', self::CAPABILITY, 'skipped', $msg, $actor);
            return ['ok' => false, 'started' => false, 'message' => $msg, 'reporting' => self::view()];
        }
        $syncId = self::acquire($actor, (string) $url);
        @set_time_limit(self::lockSeconds());
        ignore_user_abort(true);
        $t0 = hrtime(true);
        $result = null;
        try {
            $result = self::collect($client, $cfg, $t0);
        } catch (\Throwable $e) {
            error_log('Moodle report sync ' . $syncId . ' stopped: ' . get_class($e));
            $result = ['ok' => false, 'metrics' => [], 'checks' => [], 'requests' => 0, 'retries' => 0, 'errorcode' => null, 'httpStatus' => null,
                'message' => 'The sync stopped on an unexpected error, so nothing was saved. The previous snapshot is still shown.'];
        } finally {
            $ms = (int) round((hrtime(true) - $t0) / 1e6);
            self::finish($syncId, $result ?? ['ok' => false, 'metrics' => [], 'checks' => [], 'requests' => 0, 'retries' => 0, 'errorcode' => null, 'httpStatus' => null, 'message' => 'The sync did not finish.'], $ms, Moodle::reportingContext(self::CAPABILITY)['siteRelease']);
        }
        Moodle::logSync('report_sync', self::CAPABILITY, $result['ok'] ? 'ok' : 'failed', $result['message'], $actor, 'moodle-report-sync:' . $syncId, $result['httpStatus'], $result['errorcode'], $ms);
        ActivityLogger::log($request, 'lms.moodle_report_sync', 'Synchronised Moodle reporting — ' . ($result['ok'] ? 'succeeded' : 'failed'), null, ['syncId' => $syncId, 'ok' => $result['ok']]);
        return ['ok' => $result['ok'], 'started' => true, 'syncId' => $syncId, 'message' => $result['message'], 'reporting' => self::view()];
    }

    /** Takes the one running slot or answers 409. A sync whose lock expired (crashed) is closed as failed first. */
    private static function acquire(?int $actor, string $url): int
    {
        $now = DB::now();
        DB::query("UPDATE lms_moodle_report_syncs SET status = 'failed', running_slot = NULL, finished_at = ?, message = ? WHERE running_slot = 1 AND lock_expires_at < ?",
            [$now, 'Abandoned: the sync did not finish before its lock expired, so nothing was saved.', $now]);
        try {
            DB::query("INSERT INTO lms_moodle_report_syncs (status, running_slot, trigger_type, started_at, lock_expires_at, site_url, actor_user_id) VALUES ('running', 1, 'manual', ?, ?, ?, ?)",
                [$now, gmdate('Y-m-d H:i:s', time() + self::lockSeconds()), mb_substr($url, 0, 255), $actor]);
        } catch (\PDOException $e) {
            if ((string) $e->getCode() !== '23000') {
                throw $e;
            }
            $r = DB::first('SELECT started_at FROM lms_moodle_report_syncs WHERE running_slot = 1');
            Moodle::logSync('report_sync', self::CAPABILITY, 'skipped', 'Not started: another Moodle sync is running.', $actor);
            throw new HttpException(409, 'A Moodle sync is already running (started ' . ($r ? (string) self::iso($r['started_at']) : 'just now') . '). Wait for it to finish, then try again.', null, 'sync_running');
        }
        return DB::lastId();
    }

    /**
     * Reads and validates every configured report. All or nothing: ok only if every configured report was read and
     * passed validation, at least one value was read, and no consistency check failed.
     */
    private static function collect(MoodleClient $client, array $cfg, int $t0): array
    {
        $deadline = $t0 + self::budgetSeconds() * 1_000_000_000;
        $metrics = [];
        $values = [];
        $requests = 0;
        $retries = 0;
        $errorcode = null;
        $httpStatus = null;
        $stop = null;
        $failed = [];
        foreach (Metrics::keys() as $k) {
            $m = Metrics::get($k);
            $rid = $cfg[$k]['reportId'];
            $values[$k] = null;
            if ($rid === null) {
                $metrics[$k] = ['status' => 'not_configured', 'value' => null, 'reportId' => null, 'message' => 'No Moodle report is set for this metric.'];
                continue;
            }
            if ($m['confirm'] && $cfg[$k]['confirmedAt'] === null) {
                $metrics[$k] = ['status' => 'not_verified', 'value' => null, 'reportId' => $rid, 'message' => 'Not read: the Super Admin has not confirmed that completion tracking is on in the TST LMS (X6).'];
                continue;
            }
            if ($stop !== null) {
                $metrics[$k] = ['status' => 'skipped', 'value' => null, 'reportId' => $rid, 'problem' => 'not_requested', 'message' => 'Not requested: ' . $stop];
                $failed[] = $k;
                continue;
            }
            $attempt = 0;
            $answer = null;
            $err = null;
            while (true) {
                $attempt++;
                if (hrtime(true) > $deadline) {
                    $err = new MoodleException('The sync ran out of time before this report was read.', MoodleException::TRANSPORT, false, null, null, 'budget');
                    break;
                }
                try {
                    $requests++;
                    $answer = $client->call(Metrics::RETRIEVE, Metrics::params($rid));
                    $err = null;
                    break;
                } catch (MoodleException $e) {
                    $err = $e;
                    if ($attempt < self::attempts() && Metrics::retryable($e)) {
                        $retries++;
                        usleep(self::retryDelayMs() * 1000);
                        continue;
                    }
                    break;
                }
            }
            $httpStatus = $client->lastMeta()['httpStatus'] ?? $httpStatus;
            if ($err !== null) {
                $x = Metrics::explain($err, $rid);
                $metrics[$k] = ['status' => 'failed', 'value' => null, 'reportId' => $rid, 'problem' => $x['problem'],
                    'message' => mb_substr($x['message'] . ($attempt > 1 ? " (tried {$attempt} times)" : ''), 0, 300)];
                $errorcode ??= $err->errorcode;
                $failed[] = $k;
                if (Metrics::stopsSync($err)) {
                    $stop = 'an earlier report request failed for the whole connection (' . ($err->errorcode ?? $err->reason ?? $err->kind) . ').';
                }
                continue;
            }
            $v = Metrics::validate($k, $rid, $answer);
            unset($answer); // the answer itself is never kept
            if (!$v['ok']) {
                $metrics[$k] = ['status' => 'failed', 'value' => null, 'reportId' => $rid, 'problem' => $v['problem'], 'message' => $v['message']];
                $failed[] = $k;
                continue;
            }
            $metrics[$k] = ['status' => 'ok', 'value' => $v['value'], 'reportId' => $rid, 'message' => $v['message']];
            $values[$k] = $v['value'];
        }
        $checks = Metrics::consistency($values);
        $read = count(array_filter($metrics, static fn ($x) => $x['status'] === 'ok'));
        $unavailable = count(array_filter($metrics, static fn ($x) => in_array($x['status'], ['not_configured', 'not_verified'], true)));
        $badCheck = array_values(array_filter($checks, static fn ($c) => $c['status'] === 'fail'))[0] ?? null;
        $ok = $failed === [] && $read > 0 && $badCheck === null;
        $keep = ' The previous snapshot is still shown.';
        $message = match (true) {
            $ok => "Read {$read} Moodle " . ($read === 1 ? 'metric' : 'metrics') . ($unavailable ? ", {$unavailable} not available (no report set, or not confirmed)" : '') . '.',
            $failed !== [] => count($failed) . ' of ' . ($read + count($failed)) . ' reports could not be used. ' . Metrics::get($failed[0])['label'] . ': ' . $metrics[$failed[0]]['message'] . $keep,
            $badCheck !== null => "The totals don't add up, so they were not saved. {$badCheck['message']}{$keep}",
            default => 'No report was read.' . $keep,
        };
        if (!$ok) {
            // A failed sync keeps no values: only statuses and messages, for the Super Admin to fix the reports.
            foreach ($metrics as $k => $x) {
                $metrics[$k]['value'] = null;
            }
        }
        return ['ok' => $ok, 'metrics' => $metrics, 'checks' => $checks, 'requests' => $requests, 'retries' => $retries,
            'errorcode' => $errorcode, 'httpStatus' => $httpStatus, 'message' => mb_substr($message, 0, 255)];
    }

    private static function finish(int $syncId, array $result, int $ms, ?string $release): void
    {
        $now = DB::now();
        DB::query("UPDATE lms_moodle_report_syncs SET status = ?, running_slot = NULL, finished_at = ?, duration_ms = ?, requests = ?, retries = ?, site_release = ?,
                   period_end = ?, metrics = ?, checks = ?, message = ?, lms_errorcode = ? WHERE id = ? AND status = 'running'",
            [$result['ok'] ? 'succeeded' : 'failed', $now, $ms, min(65535, (int) $result['requests']), min(65535, (int) $result['retries']), $release ? mb_substr($release, 0, 100) : null,
             $result['ok'] ? $now : null, self::json($result['metrics']), self::json(['checks' => $result['checks']]), mb_substr((string) $result['message'], 0, 255),
             $result['errorcode'] !== null ? mb_substr((string) $result['errorcode'], 0, 60) : null, $syncId]);
    }

    // ================================================================== retention (CLI)

    /** database/lms-retention.php: syncs older than 365 days, except the newest successful one (the snapshot on show). */
    public static function purgeOld(): int
    {
        $keep = (int) (DB::value("SELECT MAX(id) FROM lms_moodle_report_syncs WHERE status = 'succeeded'") ?? 0);
        return DB::query("DELETE FROM lms_moodle_report_syncs WHERE status IN ('succeeded', 'failed') AND finished_at < ? AND id <> ?",
            [gmdate('Y-m-d H:i:s', time() - Moodle::logDays() * 86400), $keep])->rowCount();
    }
}
