<?php

declare(strict_types=1);

/*
 * Read-only staging / production readiness check for email (and the configuration it depends on).
 * Prints PASS / WARN / FAIL per check with booleans, counts and timestamps only — never a key,
 * password, SMTP username, reset link, ciphertext or recipient address. It sends nothing, runs no
 * worker and writes nothing (one READ ONLY transaction, rolled back).
 *
 *   php api/database/mail-readiness.php
 *
 * Exit codes: 0 no FAIL (WARNs may need review), 1 at least one FAIL, 2 could not run.
 * Run it in the environment being checked (the same process environment as the web server and
 * scheduler), never against a development database you don't intend to inspect.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\Env;
use App\Services\Mail\MailCrypto;
use App\Services\Mail\MailSettingsService;

$fails = 0;
$line = static function (string $status, string $check, string $detail = '') use (&$fails): void {
    if ($status === 'FAIL') {
        $fails++;
    }
    echo str_pad($status, 5) . ' ' . $check . ($detail !== '' ? " - {$detail}" : '') . "\n";
};
$origin = static function (string $url): string {
    $p = parse_url($url);
    return isset($p['scheme'], $p['host']) ? strtolower($p['scheme'] . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '')) : '';
};

// ---------------------------------------------------------------- environment (no values printed)
$env = (string) Config::get('app.env', '');
$line($env === 'production' ? 'PASS' : 'WARN', 'APP_ENV', "effective value '{$env}'" . ($env === 'production' ? '' : ' (staging should run in production mode)'));
$line(Config::get('app.session.secure', true) ? 'PASS' : 'FAIL', 'Secure session cookies (COOKIE_SECURE)');
$origins = (array) Config::get('app.frontend_origins', []);
$httpsOrigins = $origins !== [] && array_reduce($origins, static fn (bool $c, $o) => $c && str_starts_with(strtolower((string) $o), 'https://'), true);
$line($httpsOrigins ? 'PASS' : 'FAIL', 'FRONTEND_ORIGINS', count($origins) . ' origin(s), ' . ($httpsOrigins ? 'all https' : 'missing or not all https'));
$explicitUrl = trim((string) Env::get('APP_FRONTEND_URL', ''));
$frontend = (string) Config::get('app.mail.frontend_url', '');
$line($explicitUrl !== '' ? 'PASS' : 'WARN', 'APP_FRONTEND_URL set explicitly', $explicitUrl !== '' ? 'yes' : 'no - falls back to the first FRONTEND_ORIGINS entry');
$line(str_starts_with(strtolower($frontend), 'https://') ? 'PASS' : 'FAIL', 'Email link base uses https');
$line(in_array($origin($frontend), array_map($origin, array_map('strval', $origins)), true) ? 'PASS' : 'FAIL', 'Email link base is an allowed frontend origin');

$rawMailKey = (string) Config::get('app.mail.encryption_key', '');
$decoded = base64_decode($rawMailKey, true);
$line($decoded !== false && strlen($decoded) === 32 ? 'PASS' : 'FAIL', 'MAIL_ENCRYPTION_KEY', $rawMailKey === '' ? 'not set' : ($decoded !== false && strlen($decoded) === 32 ? 'valid base64, 32 bytes' : 'set but not base64 of 32 bytes'));
$line(MailCrypto::ready() ? 'PASS' : 'FAIL', 'Mail encryption usable (MailCrypto::ready)');
$lmsKey = (string) Config::get('app.lms.encryption_key', '');
if ($rawMailKey === '') {
    $line('INFO', 'Mail key differs from LMS_ENCRYPTION_KEY', 'not checked - no mail key');
} else {
    $line(hash_equals(hash('sha256', $rawMailKey), hash('sha256', $lmsKey)) ? 'FAIL' : 'PASS', 'Mail key differs from LMS_ENCRYPTION_KEY');
}
$line('INFO', 'MAIL_TIMEOUT_SECONDS', 'effective ' . (int) Config::get('app.mail.timeout_seconds', 15) . ' s');
$ca = trim((string) Config::get('app.mail.ca_file', ''));
if ($ca !== '') {
    $line(is_file($ca) && is_readable($ca) ? 'PASS' : 'FAIL', 'MAIL_CA_FILE', is_file($ca) && is_readable($ca) ? 'readable' : 'set but not readable');
}

// ---------------------------------------------------------------- database (read-only)
try {
    $pdo = DB::connection();
    $pdo->exec('START TRANSACTION READ ONLY');
} catch (\Throwable) {
    fwrite(STDERR, "Could not open a read-only database session; check DB_* configuration.\n");
    exit(2);
}
try {
    $line('INFO', 'Database', "'" . (string) DB::value('SELECT DATABASE()') . "'");
    $files = array_map('basename', glob(__DIR__ . '/migrations/*.sql') ?: []);
    sort($files);
    $applied = array_column(DB::all('SELECT migration FROM schema_migrations'), 'migration');
    $pending = array_values(array_diff($files, $applied));
    $line($pending === [] ? 'PASS' : 'FAIL', 'Migrations applied', count($applied) . ' applied' . ($pending ? ', pending: ' . implode(', ', $pending) : ', none pending'));
    $unknown = array_values(array_diff($applied, $files));
    if ($unknown) {
        $line('WARN', 'Applied migrations without a file', implode(', ', $unknown));
    }

    $s = MailSettingsService::row(true);
    $configured = MailSettingsService::configured($s);
    $hasPassword = !empty($s['password_encrypted']);
    $line($configured ? 'PASS' : 'WARN', 'SMTP configuration complete', $configured ? 'yes' : 'no - save it in Super Admin -> Settings -> Mail');
    if ($hasPassword) {
        $line(MailCrypto::decrypt((string) $s['password_encrypted']) !== null ? 'PASS' : 'FAIL', 'Stored SMTP password readable with the current key');
    }
    $enc = (string) $s['encryption'];
    $line(in_array($enc, ['starttls', 'ssl'], true) ? 'PASS' : 'WARN', 'SMTP encryption', $enc . ($enc === 'none' ? ' (allowed only for a relay on this machine)' : ''));
    $line('INFO', 'Delivery', ((int) $s['enabled'] === 1 ? 'on' : 'off') . ', notification mode ' . $s['notification_mode']);
    $line($s['last_test_at'] === null ? 'WARN' : ((int) $s['last_test_ok'] === 1 ? 'PASS' : 'FAIL'), 'Last connection test (connection only, not delivery)',
        $s['last_test_at'] === null ? 'never run with the current settings' : ((int) $s['last_test_ok'] === 1 ? 'passed ' : 'failed ') . $s['last_test_at'] . ' UTC');
    $line('INFO', 'Last message accepted by the SMTP server', $s['last_success_at'] ? $s['last_success_at'] . ' UTC (acceptance, not inbox delivery)' : 'never');

    $now = time();
    $q = static fn (string $sql, array $p = []): int => (int) DB::value($sql, $p);
    $stale = $q("SELECT COUNT(*) FROM mail_outbox WHERE status = 'sending' AND updated_at < ?", [gmdate('Y-m-d H:i:s', $now - 1200)]);
    $line($stale === 0 ? 'PASS' : 'WARN', 'Claims older than 20 minutes', "{$stale} (recovered as delivery_unknown on the next worker run)");
    // There is no "reviewed" marker: the total never goes down, so the recent count is shown too.
    $unknownCount = $q("SELECT COUNT(*) FROM mail_outbox WHERE last_error_category = 'delivery_unknown'");
    $unknownRecent = $q("SELECT COUNT(*) FROM mail_outbox WHERE last_error_category = 'delivery_unknown' AND updated_at >= ?", [gmdate('Y-m-d H:i:s', $now - 7 * 86400)]);
    $line($unknownCount === 0 ? 'PASS' : 'WARN', 'delivery_unknown messages (review each by outbox UUID)', "{$unknownCount} total, {$unknownRecent} in the last 7 days");
    $overdue = $q("SELECT COUNT(*) FROM mail_outbox WHERE status = 'pending' AND COALESCE(next_attempt_at, created_at) < ?", [gmdate('Y-m-d H:i:s', $now - 600)]);
    $line($overdue === 0 || (int) $s['enabled'] !== 1 ? 'PASS' : 'WARN', 'Due messages waiting over 10 minutes', $overdue . ((int) $s['enabled'] === 1 && $overdue ? ' - is the worker running?' : ''));
    $retained = $q('SELECT COUNT(*) FROM mail_outbox WHERE params IS NOT NULL AND created_at < ?', [gmdate('Y-m-d H:i:s', $now - 7 * 86400 - 3600)]);
    $line($retained === 0 ? 'PASS' : 'WARN', 'Payloads past 7-day retention', $retained . ($retained ? ' - retention runs only when the worker runs' : ''));
    $line('INFO', 'Failed in the last 24 h', (string) $q("SELECT COUNT(*) FROM mail_outbox WHERE status = 'failed' AND updated_at >= ?", [gmdate('Y-m-d H:i:s', $now - 86400)]));
} catch (\Throwable) {
    $line('FAIL', 'Database checks', 'a query failed - check that migrations (including schema_migrations and 021) are applied');
} finally {
    try {
        $pdo->rollBack();
    } catch (\Throwable) {
    }
}

// ---------------------------------------------------------------- scheduler evidence
$log = dirname(__DIR__) . '/storage/logs/scheduler.log';
if (!is_file($log)) {
    $line('WARN', 'Scheduler log', 'api/storage/logs/scheduler.log not found - scheduled jobs have not written output here');
} else {
    $age = time() - (int) filemtime($log);
    $line($age <= 180 ? 'PASS' : 'WARN', 'Scheduler log freshness', "last write {$age} s ago (the mail worker appends every minute)");
    // Any job updates the file; look for the mail worker's own summary line near the end. Its lines
    // carry no timestamp, so this shows the worker ran recently, not exactly when.
    $fh = fopen($log, 'rb');
    $tail = '';
    if ($fh !== false) {
        fseek($fh, max(0, (int) filesize($log) - 8192));
        $tail = (string) stream_get_contents($fh);
        fclose($fh);
    }
    $worker = preg_match('/^(Sent \d+, retrying \d+|Email delivery is off|Mail worker failed)/m', $tail) === 1;
    $line($worker ? 'PASS' : 'WARN', 'Mail worker output in the recent scheduler log', $worker ? 'present in the last 8 KB' : 'not found in the last 8 KB - is the Send email job installed?');
}

echo $fails ? "\n{$fails} check(s) failed.\n" : "\nNo failed checks. Review WARN lines; delivery itself still needs the manual staging tests.\n";
exit($fails ? 1 : 0);
