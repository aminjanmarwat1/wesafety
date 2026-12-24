<?php
/**
 * Stage L1 test fixtures for scripts/test-moodle-foundation-l1.cjs — THROWAWAY test databases only.
 *
 *   php scripts/moodle-l1-fixtures.php setup     -> JSON {superAdmin, admin, agent}: session token + CSRF token each
 *   php scripts/moodle-l1-fixtures.php ledger    -> JSON list of LmsOperationLedger checks (retry / duplicate prevention)
 *   php scripts/moodle-l1-fixtures.php teardown  -> removes the fixture accounts, sessions and ledger rows
 *
 * Accounts use @l1-test.invalid addresses and random passwords nobody knows; sessions are inserted exactly as the
 * Session model stores them (hashed token + hashed CSRF token). Refuses to run unless DB_DATABASE is a tst_* test
 * database other than the shared tst_partner_platform databases. Output holds session tokens: callers keep it in
 * memory and never print it.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$db = (string) getenv('DB_DATABASE');
if (!preg_match('/^tst_[a-z0-9_]+$/', $db) || str_starts_with($db, 'tst_partner_platform')) {
    fwrite(STDERR, "refusing: DB_DATABASE must be a throwaway tst_* test database\n");
    exit(2);
}
require_once __DIR__ . '/../apps/platform/api/bootstrap.php';

use App\Core\Database as DB;
use App\Helpers\Str;
use App\Services\Lms\LmsOperationLedger as Ledger;
use App\Services\Lms\Moodle\MoodleException;

const L1_DOMAIN = '@l1-test.invalid';
const L1_UA = 'l1-moodle-test';

function l1_teardown(): void
{
    // Only accounts this script created (user name l1test_… AND the fixture domain) — never a seeded account.
    $ids = array_map('intval', array_column(DB::all("SELECT id FROM users WHERE username LIKE 'l1test\\_%' AND email LIKE ?", ['%' . L1_DOMAIN]), 'id'));
    DB::query('DELETE FROM user_sessions WHERE user_agent = ?', [L1_UA]);
    DB::query("DELETE FROM lms_operations WHERE operation_key LIKE 'l1test:%'");
    if ($ids) {
        $in = implode(',', $ids);
        DB::query("DELETE FROM sales_agent_profiles WHERE user_id IN ({$in})");
        DB::query("UPDATE lms_sync_log SET actor_user_id = NULL WHERE actor_user_id IN ({$in})");
        DB::query("UPDATE lms_moodle_settings SET updated_by = NULL WHERE updated_by IN ({$in})");
        DB::query("UPDATE lms_moodle_capabilities SET updated_by = NULL, enabled_by = NULL WHERE updated_by IN ({$in}) OR enabled_by IN ({$in})");
        DB::query("DELETE FROM user_activity_logs WHERE user_id IN ({$in})");
        DB::query("DELETE FROM users WHERE id IN ({$in})");
    }
}

function l1_user(string $key, string $role): int
{
    DB::query(
        "INSERT INTO users (uuid, full_name, email, username, password_hash, role_id, status)
         VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = ?), 'active')",
        [Str::uuid(), "L1 Test {$key}", $key . L1_DOMAIN, 'l1test_' . $key, password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT), $role],
    );
    return DB::lastId();
}

function l1_session(int $userId, string $portal): array
{
    $token = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(16));
    DB::query(
        'INSERT INTO user_sessions (user_id, token_hash, csrf_hash, portal, remember, expires_at, ip_address, user_agent, last_activity_at, revoked_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, NULL)',
        [$userId, hash('sha256', $token), hash('sha256', $csrf), $portal, gmdate('Y-m-d H:i:s', time() + 3600), '127.0.0.1', L1_UA, gmdate('Y-m-d H:i:s')],
    );
    return ['token' => $token, 'csrf' => $csrf];
}

$cmd = $argv[1] ?? '';
if ($cmd === 'teardown') {
    l1_teardown();
    echo json_encode(['ok' => true]);
    exit(0);
}
if ($cmd === 'setup') {
    l1_teardown();
    $tag = bin2hex(random_bytes(3));
    $sa = l1_user("sa_{$tag}", 'super_admin');
    $admin = l1_user("admin_{$tag}", 'admin');
    $agent = l1_user("agent_{$tag}", 'sales_agent');
    DB::query("INSERT INTO sales_agent_profiles (user_id, agent_code, region, commission_rate, availability, created_by, updated_by) VALUES (?, CONCAT('AGT-L1', LPAD(?, 4, '0')), 'Test', 5, 'active', ?, ?)", [$agent, $agent, $agent, $agent]);
    echo json_encode(['superAdmin' => l1_session($sa, 'super_admin'), 'admin' => l1_session($admin, 'admin'), 'agent' => l1_session($agent, 'sales_agent')]);
    exit(0);
}
if ($cmd === 'ledger') {
    DB::query("DELETE FROM lms_operations WHERE operation_key LIKE 'l1test:%'");
    $out = [];
    $check = static function (string $name, bool $ok, string $detail = '') use (&$out): void {
        $out[] = ['name' => $name, 'ok' => $ok, 'detail' => $detail];
    };
    $calls = 0;
    $okFn = static function () use (&$calls) { $calls++; return ['id' => 'R1']; };
    $ref = static fn (array $r) => $r['id'];

    // Same key twice: sent once.
    $k = 'l1test:' . Ledger::key('learner_lookup', 'lookup', 'enrolment-ENR-1');
    $a = Ledger::run($k, 'learner_lookup', 'lookup', 'ENR-1', false, $okFn, $ref);
    $b = Ledger::run($k, 'learner_lookup', 'lookup', 'ENR-1', false, $okFn, $ref);
    $check('a repeated operation key is not sent twice (duplicate prevented, stored result returned)', $a['outcome'] === 'succeeded' && $b['outcome'] === 'duplicate' && $b['result'] === 'R1' && $calls === 1, json_encode([$a['outcome'], $b['outcome'], $calls]));
    $check('the deterministic key is the same for the same subject and different for another', Ledger::key('c', 'o', 's1') === Ledger::key('c', 'o', 's1') && Ledger::key('c', 'o', 's1') !== Ledger::key('c', 'o', 's2'));

    // Definite failure, then a retry.
    $k2 = 'l1test:' . Ledger::key('learner_lookup', 'lookup', 'enrolment-ENR-2');
    $f = Ledger::run($k2, 'learner_lookup', 'lookup', 'ENR-2', false, static function () { throw new MoodleException('The Moodle site could not be reached.', MoodleException::TRANSPORT); });
    $r = Ledger::run($k2, 'learner_lookup', 'lookup', 'ENR-2', false, $okFn, $ref);
    $row = DB::first('SELECT status, attempts FROM lms_operations WHERE operation_key = ?', [$k2]);
    $check('a definite failure can be retried; attempts are counted', $f['outcome'] === 'failed' && $r['outcome'] === 'succeeded' && $row['status'] === 'succeeded' && (int) $row['attempts'] === 2, json_encode([$f['outcome'], $r['outcome'], $row]));

    // Ambiguous write: parked as unknown; retried only with confirmation.
    $k3 = 'l1test:' . Ledger::key('course_enrolment', 'enrol', 'enrolment-ENR-3');
    $u = Ledger::run($k3, 'course_enrolment', 'enrol', 'ENR-3', true, static function () { throw new MoodleException('No answer from Moodle. The request may have been applied.', MoodleException::TRANSPORT, true); });
    $before = $calls;
    $blocked = Ledger::run($k3, 'course_enrolment', 'enrol', 'ENR-3', true, $okFn, $ref);
    $check('an ambiguous write becomes "unknown" and is NOT resent without confirmation', $u['outcome'] === 'unknown' && $blocked['outcome'] === 'unknown' && $calls === $before, json_encode([$u['outcome'], $blocked['outcome']]));
    $confirmed = Ledger::run($k3, 'course_enrolment', 'enrol', 'ENR-3', true, $okFn, $ref, true);
    $check('after staff confirmation the unknown write may be retried', $confirmed['outcome'] === 'succeeded' && $calls === $before + 1, $confirmed['outcome']);

    // One worker at a time.
    $k4 = 'l1test:' . Ledger::key('learner_lookup', 'lookup', 'enrolment-ENR-4');
    $first = Ledger::begin($k4, 'learner_lookup', 'lookup', 'ENR-4', false);
    $second = Ledger::begin($k4, 'learner_lookup', 'lookup', 'ENR-4', false);
    $check('a second worker cannot claim an operation that is in progress', $first['claimed'] && !$second['claimed'] && $second['outcome'] === 'in_progress');

    // A write attempt that stopped mid-way is parked, a read one is reclaimed.
    $k5 = 'l1test:' . Ledger::key('course_enrolment', 'enrol', 'enrolment-ENR-5');
    Ledger::begin($k5, 'course_enrolment', 'enrol', 'ENR-5', true);
    $k6 = 'l1test:' . Ledger::key('learner_lookup', 'lookup', 'enrolment-ENR-6');
    Ledger::begin($k6, 'learner_lookup', 'lookup', 'ENR-6', false);
    DB::query("UPDATE lms_operations SET last_attempt_at = ? WHERE operation_key IN (?, ?)", [gmdate('Y-m-d H:i:s', time() - 3600), $k5, $k6]);
    $w = Ledger::begin($k5, 'course_enrolment', 'enrol', 'ENR-5', true);
    $rd = Ledger::begin($k6, 'learner_lookup', 'lookup', 'ENR-6', false);
    $check('a stale interrupted WRITE is parked as unknown (never resent); a stale READ is reclaimed', !$w['claimed'] && $w['outcome'] === 'unknown' && $rd['claimed'] && $rd['outcome'] === 'retry', json_encode([$w, $rd]));

    $keys = DB::all("SELECT operation_key, subject_ref, last_error FROM lms_operations WHERE operation_key LIKE 'l1test:%'");
    $check('ledger rows hold record codes and hashes only (no emails)', !preg_match('/@/', json_encode($keys)));
    DB::query("DELETE FROM lms_operations WHERE operation_key LIKE 'l1test:%'");
    echo json_encode($out);
    exit(0);
}
fwrite(STDERR, "usage: setup | ledger | teardown\n");
exit(2);
