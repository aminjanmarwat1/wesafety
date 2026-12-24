<?php
declare(strict_types=1);

// Pure decision tests for `migrate.php --fresh`. Loads only the guard class: no bootstrap, no .env,
// no database connection, and migrate.php itself is never executed.
require dirname(__DIR__) . '/api/app/Helpers/FreshResetGuard.php';

use App\Helpers\FreshResetGuard as G;

const TEST_DB = 'tst_partner_platform_test';
$failures = 0;
$checks = 0;
function expect(bool $allowed, string $label, string $resolved, string|false $explicit, string|false $confirm, string $host = '127.0.0.1', string $env = 'local'): void
{
    global $failures, $checks;
    $checks++;
    $refusal = G::refusal($resolved, $explicit, $confirm, $host, $env);
    $ok = $allowed ? $refusal === null : $refusal !== null;
    echo ($ok ? 'PASS ' : 'FAIL ') . ($allowed ? 'accept ' : 'reject ') . $label . ($refusal !== null ? " ({$refusal})" : '') . "\n";
    if (!$ok) {
        $failures++;
    }
}

// The one accepted shape: the test database, named explicitly and confirmed, on this machine.
expect(true, 'test database, explicit + confirmed, 127.0.0.1', TEST_DB, TEST_DB, TEST_DB);
expect(true, 'test database on localhost', TEST_DB, TEST_DB, TEST_DB, 'localhost');
expect(true, 'test database on ::1', TEST_DB, TEST_DB, TEST_DB, '::1');

// Working database — even when someone names and confirms it.
expect(false, 'working database, explicit + confirmed', 'tst_partner_platform', 'tst_partner_platform', 'tst_partner_platform');
expect(false, 'working database from .env / default (no DB_DATABASE in env)', 'tst_partner_platform', false, TEST_DB);
expect(false, 'working database, confirmation names the test database', 'tst_partner_platform', 'tst_partner_platform', TEST_DB);

// Production: by environment and by name.
expect(false, 'APP_ENV=production with the test database', TEST_DB, TEST_DB, TEST_DB, '127.0.0.1', 'production');
expect(false, 'production-style name', 'tst_partner_platform_prod', 'tst_partner_platform_prod', 'tst_partner_platform_prod');
expect(false, 'production name under APP_ENV=production', 'tst_partner_production', 'tst_partner_production', 'tst_partner_production', '127.0.0.1', 'production');

// Missing or unverifiable targets.
expect(false, 'DB_DATABASE not in process environment (from .env)', TEST_DB, false, TEST_DB);
expect(false, 'DB_DATABASE empty', TEST_DB, '', TEST_DB);
expect(false, 'resolved name differs from DB_DATABASE', 'tst_partner_platform', TEST_DB, TEST_DB);
expect(false, 'empty resolved name', '', '', '');

// Missing or wrong confirmation.
expect(false, 'no confirmation', TEST_DB, TEST_DB, false);
expect(false, 'empty confirmation', TEST_DB, TEST_DB, '');
expect(false, 'confirmation "yes"', TEST_DB, TEST_DB, 'yes');
expect(false, 'confirmation with trailing space', TEST_DB, TEST_DB, TEST_DB . ' ');
expect(false, 'confirmation names another database', TEST_DB, TEST_DB, 'tst_partner_platform');

// Near-miss names: exact match only.
foreach (['tst_partner_platform_test2', 'TST_PARTNER_PLATFORM_TEST', 'tst_partner_platform_test ', ' tst_partner_platform_test', 'other_test', 'tst_partner_platform_maildry', 'tst_partner_platform_psdry'] as $name) {
    expect(false, "near-miss name '{$name}'", $name, $name, $name);
}

// Remote servers.
expect(false, 'remote host by IP', TEST_DB, TEST_DB, TEST_DB, '10.0.0.5');
expect(false, 'remote host by name', TEST_DB, TEST_DB, TEST_DB, 'db.example.com');
expect(false, 'empty host', TEST_DB, TEST_DB, TEST_DB, '');

echo $failures === 0 ? "{$checks} reset-guard checks passed.\n" : "{$failures} of {$checks} reset-guard checks FAILED.\n";
exit($failures === 0 ? 0 : 1);
