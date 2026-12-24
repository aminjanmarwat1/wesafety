<?php
/**
 * Test fixtures for scripts/test-security.cjs.
 *
 *   php scripts/security-fixtures.php setup     -> prints JSON {name: {token, ...}}
 *   php scripts/security-fixtures.php teardown  -> removes everything setup created
 *
 * Everything created is marked: users have an e-mail at @sec-test.invalid, sessions have
 * user_agent = 'sec-test'. Nothing else in the database is touched, and teardown is idempotent.
 * Sessions are inserted exactly as App\Models\Session::create() would (hashed token + csrf).
 */
// CLI only (Phase 1.1). This script creates sign-in-capable accounts, including a temporary Super
// Admin, and prints their credentials and session tokens. It sits under the web server's document
// root, so any non-CLI run (e.g. Apache with register_argc_argv enabled) is refused before it
// touches the database.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once __DIR__ . '/../apps/platform/api/bootstrap.php';

use App\Core\Database as DB;
use App\Helpers\Str;

const DOMAIN = '@sec-test.invalid';
const UA = 'sec-test';

function teardown(): void
{
    DB::query("DELETE FROM user_sessions WHERE user_agent = ?", [UA]);
    $ids = array_map('intval', array_column(DB::all("SELECT id FROM users WHERE email LIKE ? AND (deleted_at IS NULL OR status <> 'inactive')", ['%' . DOMAIN]), 'id'));
    if (!$ids) {
        return;
    }
    $in = implode(',', $ids);
    // Rows other code created for these users (e.g. a sales-agent profile and target) are removed first:
    // every foreign key into users(id) that would RESTRICT the delete, discovered from the schema.
    foreach ($ids as $id) {
        try {
            purge('users', 'id', [$id], 0);
        } catch (Throwable $e) {
            // e.g. the database refuses to delete wallets ("wallets are never deleted"): do NOT bypass that guard.
            // Use the application's own soft delete instead: the account is disabled, signed out and hidden.
            DB::query("UPDATE users SET status = 'inactive', deleted_at = UTC_TIMESTAMP() WHERE id = ?", [$id]);
            DB::query('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [$id]);
        }
    }
}

/**
 * Deletes rows of `$table` whose `$col` is in `$ids`, first deleting (recursively) every row in other tables that
 * references them through a RESTRICT / NO ACTION foreign key. Discovered from the schema; touches only rows reachable
 * from the fixture users.
 */
function purge(string $table, string $col, array $ids, int $depth): void
{
    if (!$ids || $depth > 5) {
        return;
    }
    $in = implode(',', array_map('intval', $ids));
    $fks = DB::all(
        "SELECT k.TABLE_NAME AS t, k.COLUMN_NAME AS c, k.REFERENCED_COLUMN_NAME AS rc
           FROM information_schema.KEY_COLUMN_USAGE k
           JOIN information_schema.REFERENTIAL_CONSTRAINTS r
             ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
          WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME = ?
            AND r.DELETE_RULE IN ('RESTRICT','NO ACTION')",
        [$table],
    );
    foreach ($fks as $fk) {
        $child = $fk['t'];
        $hasId = (int) DB::value("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'id'", [$child]);
        if ($hasId && $child !== $table) {
            $childIds = array_map('intval', array_column(DB::all("SELECT id FROM `{$child}` WHERE `{$fk['c']}` IN ({$in})"), 'id'));
            purge($child, 'id', $childIds, $depth + 1);
        }
        DB::query("DELETE FROM `{$child}` WHERE `{$fk['c']}` IN ({$in})");
    }
    DB::query("DELETE FROM `{$table}` WHERE `{$col}` IN ({$in})");
}

function tempUser(string $key, string $roleSlug, string $status = 'active'): int
{
    DB::query(
        "INSERT INTO users (uuid, full_name, email, username, password_hash, role_id, status)
         VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = ?), ?)",
        [Str::uuid(), "Sec Test {$key}", "{$key}" . DOMAIN, 'sectest_' . substr($key, 0, 20), password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT), $roleSlug, $status],
    );
    return DB::lastId();
}

function session(int $userId, string $portal, string $expires, ?string $revoked = null): array
{
    $token = bin2hex(random_bytes(32));
    DB::query(
        'INSERT INTO user_sessions (user_id, token_hash, csrf_hash, portal, remember, expires_at, ip_address, user_agent, last_activity_at, revoked_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)',
        [$userId, hash('sha256', $token), hash('sha256', 'unused'), $portal, $expires, '127.0.0.1', UA, gmdate('Y-m-d H:i:s'), $revoked],
    );
    return ['token' => $token];
}

$cmd = $argv[1] ?? '';
const PW = 'SecTest#2026-pw';
if ($cmd === 'sa') {
    // Only a temporary Super Admin (no teardown first), for suites that must not use the real account.
    $tag = bin2hex(random_bytes(3));
    DB::query("INSERT INTO users (uuid, full_name, email, username, password_hash, role_id, status) VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = 'super_admin'), 'active')", [Str::uuid(), "Sec Test sa_{$tag}", "sa_{$tag}" . DOMAIN, "sectest_sa_{$tag}", password_hash(PW, PASSWORD_DEFAULT)]);
    echo json_encode(['email' => "sa_{$tag}" . DOMAIN, 'password' => PW]);
    exit(0);
}
if ($cmd === 'logins') {
    // Real, signable-in temporary accounts (known password) for browser role-routing tests.
    teardown();
    $out = [];
    $tag = bin2hex(random_bytes(3));
    $mk = static function (string $key, string $role): int {
        DB::query(
            "INSERT INTO users (uuid, full_name, email, username, password_hash, role_id, status)
             VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = ?), 'active')",
            [Str::uuid(), "Sec Test {$key}", "{$key}" . DOMAIN, 'sectest_' . $key, password_hash(PW, PASSWORD_DEFAULT), $role],
        );
        return DB::lastId();
    };
    $sa = $mk('sa_' . $tag, 'super_admin'); // temporary Super Admin: the real account's password is never touched
    $aff = $mk('aff_' . $tag, 'affiliate');
    DB::query("INSERT INTO affiliates (user_id, partner_code, partner_type, status, created_by, updated_by) VALUES (?, ?, 'individual', 'active', ?, ?)", [$aff, 'SECT' . $aff, $aff, $aff]);
    $ag = $mk('agent_' . $tag, 'sales_agent');
    if (!DB::value('SELECT 1 FROM sales_agent_profiles WHERE user_id = ?', [$ag])) {
        DB::query("INSERT INTO sales_agent_profiles (user_id, agent_code, region, commission_rate, availability, created_by, updated_by) VALUES (?, CONCAT('AGT-', LPAD(?, 4, '0')), 'Test', 5, 'active', ?, ?)", [$ag, $ag, $ag, $ag]);
    }
    echo json_encode(['password' => PW, 'superAdmin' => 'sa_' . $tag . DOMAIN, 'affiliate' => 'aff_' . $tag . DOMAIN, 'salesAgent' => 'agent_' . $tag . DOMAIN]);
    exit(0);
}
if ($cmd === 'portals') {
    // Phase 1.3.1 (scripts/test-auth-phase131.cjs): a signable-in account for every portal role, with the
    // known test password; a suspended account; a 2FA-enrolled account (stored exactly as MfaService
    // stores it); and a session inserted directly, as one issued before this change would be.
    teardown();
    $tag = bin2hex(random_bytes(3));
    $mk = static function (string $key, string $role, string $status = 'active') use ($tag): array {
        $email = "{$key}_{$tag}" . DOMAIN;
        DB::query(
            "INSERT INTO users (uuid, full_name, email, username, password_hash, role_id, status)
             VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = ?), ?)",
            [Str::uuid(), "Sec Test {$key}", $email, 'sectest_' . substr("{$key}_{$tag}", 0, 30), password_hash(PW, PASSWORD_DEFAULT), $role, $status],
        );
        return ['id' => DB::lastId(), 'email' => $email];
    };
    $accounts = [];
    foreach (['sa' => 'super_admin', 'admin' => 'admin', 'support' => 'support', 'finance' => 'finance', 'marketing' => 'marketing',
        'affiliate' => 'affiliate', 'agent' => 'sales_agent'] as $key => $role) {
        $accounts[$key] = $mk($key, $role);
    }
    $aff = $accounts['affiliate']['id'];
    DB::query("INSERT INTO affiliates (user_id, partner_code, partner_type, status, created_by, updated_by) VALUES (?, ?, 'individual', 'active', ?, ?)", [$aff, 'SECT' . $aff, $aff, $aff]);
    $ag = $accounts['agent']['id'];
    DB::query("INSERT INTO sales_agent_profiles (user_id, agent_code, region, commission_rate, availability, created_by, updated_by) VALUES (?, CONCAT('AGT-', LPAD(?, 4, '0')), 'Test', 5, 'active', ?, ?)", [$ag, $ag, $ag, $ag]);
    $accounts['suspended'] = $mk('suspended', 'support', 'suspended');
    // 2FA-enrolled Finance account: same secret format, encryption and recovery-hash format as MfaService.
    $accounts['mfa'] = $mk('mfa', 'finance');
    $secret = \App\Services\MfaService::totp()->createSecret();
    $recovery = bin2hex(random_bytes(16));
    DB::query(
        'INSERT INTO user_mfa (user_id, secret_cipher, enabled_at, last_time_slice, recovery_hashes, updated_at) VALUES (?, ?, ?, NULL, ?, ?)',
        [$accounts['mfa']['id'], \App\Services\MfaCrypto::encrypt($secret), gmdate('Y-m-d H:i:s'), json_encode([hash('sha256', $recovery)]), gmdate('Y-m-d H:i:s')],
    );
    // A live session row created directly in the database (not by this release's sign-in code).
    $preexisting = session((int) $accounts['admin']['id'], 'common', gmdate('Y-m-d H:i:s', time() + 3600));
    $suspendedSession = session((int) $accounts['suspended']['id'], 'common', gmdate('Y-m-d H:i:s', time() + 3600));
    echo json_encode([
        'password' => PW,
        'accounts' => array_map(static fn (array $a) => $a['email'], $accounts),
        'mfa' => ['secret' => $secret, 'recovery' => implode('-', str_split($recovery, 8))],
        'sessions' => ['adminPreexisting' => $preexisting['token'], 'suspended' => $suspendedSession['token']],
    ]);
    exit(0);
}
if ($cmd === 'teardown') {
    teardown();
    echo json_encode(['ok' => true]);
    exit(0);
}
if ($cmd !== 'setup') {
    fwrite(STDERR, "usage: security-fixtures.php setup|teardown\n");
    exit(2);
}

teardown(); // start clean
$future = gmdate('Y-m-d H:i:s', time() + 3600);
$past = gmdate('Y-m-d H:i:s', time() - 3600);
$now = gmdate('Y-m-d H:i:s');

$out = [];
// Legitimate sessions of every non-Super-Admin role (portal "common", as the real login issues).
foreach (['affiliate' => 'affiliate', 'sales_agent' => 'sales_agent', 'student' => 'student', 'staff_admin' => 'admin'] as $key => $role) {
    $uid = tempUser($key, $role);
    $out[$key] = session($uid, 'common', $future);
}
// Tampered: a lower role whose session row claims the Super Admin portal.
$out['affiliate_forged_portal'] = session(tempUser('aff_forged', 'affiliate'), 'super_admin', $future);
$out['staff_admin_forged_portal'] = session(tempUser('adm_forged', 'admin'), 'super_admin', $future);
// Deactivated account that still has an unexpired super_admin-portal session row.
$out['inactive_user'] = session(tempUser('inactive', 'admin', 'inactive'), 'super_admin', $future);

// Expired / revoked sessions belonging to the REAL Super Admin account (fabricated tokens only).
$sa = DB::value("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.deleted_at IS NULL ORDER BY u.id LIMIT 1");
if ($sa) {
    $out['superadmin_expired'] = session((int) $sa, 'super_admin', $past);
    $out['superadmin_revoked'] = session((int) $sa, 'super_admin', $future, $now);
}
echo json_encode($out);
