<?php

declare(strict_types=1);

// Read-only metadata/count audit. No application workflows, seeders, SMTP or jobs are invoked.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__) . '/bootstrap.php';

use App\Core\Config;
use App\Core\Database;
use App\Core\Env;
use App\Services\Mail\MailCrypto;
use App\Services\Mail\MailSettingsService;

try {
    $pdo = Database::connect(true);
    $pdo->exec('SET SESSION TRANSACTION READ ONLY');
    $pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    Database::useConnection($pdo);
    $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
    $report = [
        'inspectedAtUtc' => gmdate('c'),
        'environment' => Config::get('app.env'),
        'database' => Config::get('database.database'),
        'databaseServerVersion' => $pdo->query('SELECT VERSION()')->fetchColumn(),
        'phpVersion' => PHP_VERSION,
        'scope' => 'Configured local database; deployed production identity not verified',
        'readOnlyTransaction' => true,
        'tables' => [],
    ];
    if ($tables === []) {
        $report['schemaStatus'] = 'Empty database: no migrations or seed records present';
        $pdo->rollBack();
        echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . PHP_EOL;
        exit;
    }
    foreach ($tables as $table) {
        if (!preg_match('/^[a-zA-Z0-9_]+$/', $table)) {
            continue;
        }
        $columns = $pdo->query("SHOW COLUMNS FROM `{$table}`")->fetchAll(PDO::FETCH_COLUMN);
        $entry = ['count' => (int) $pdo->query("SELECT COUNT(*) FROM `{$table}`")->fetchColumn(), 'columns' => $columns];
        if (in_array('created_at', $columns, true)) {
            $entry['createdRange'] = $pdo->query("SELECT MIN(created_at) AS earliest, MAX(created_at) AS latest FROM `{$table}`")->fetch();
        }
        if (in_array('status', $columns, true)) {
            $entry['statuses'] = $pdo->query("SELECT status, COUNT(*) AS count FROM `{$table}` GROUP BY status")->fetchAll();
        }
        if (in_array('email', $columns, true)) {
            $entry['emailDomains'] = $pdo->query("SELECT LOWER(SUBSTRING_INDEX(email, '@', -1)) AS domain, COUNT(*) AS count FROM `{$table}` WHERE email IS NOT NULL GROUP BY domain")->fetchAll();
        }
        $report['tables'][$table] = $entry;
    }
    if (in_array('users', $tables, true)) {
        $report['accountRoles'] = $pdo->query('SELECT r.slug AS role, COUNT(*) AS count FROM users u JOIN roles r ON r.id = u.role_id GROUP BY r.slug')->fetchAll();
    }
    // Load seed definitions for comparison only. Never instantiate/run the seeder.
    require __DIR__ . '/seeds/DatabaseSeeder.php';
    $seed = (new ReflectionClass(DatabaseSeeder::class))->getConstants();
    $source = (string) file_get_contents(__DIR__ . '/seeds/DatabaseSeeder.php');
    preg_match_all('/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/', $source, $matches);
    $seedEmails = array_fill_keys(array_map('strtolower', $matches[0]), true);
    foreach ($seed['TEAM'] as $member) {
        $seedEmails[strtolower((string) preg_replace('/[^a-z]+/i', '.', $member[0])) . '@tstpartner.com'] = true;
    }
    $flags = [];
    $add = static function (string $table, int $id, string $kind, string $reason) use (&$flags): void {
        $flags[$table][$id] = ['id' => $id, 'classification' => $kind, 'evidence' => $reason];
    };
    $reserved = static fn (string $email): bool => (bool) preg_match('/@(example\.(com|net|org)|[^@]+\.(test|invalid|localhost))$/i', $email);
    $owner = strtolower(trim((string) Env::get('SEED_SUPER_ADMIN_EMAIL', 'admin@tstpartner.com')));
    foreach ($pdo->query('SELECT u.id, u.email, u.is_protected, r.slug AS role FROM users u JOIN roles r ON r.id = u.role_id')->fetchAll() as $u) {
        $email = strtolower($u['email']);
        if ($email === $owner && $u['role'] === 'super_admin' && (int) $u['is_protected'] === 1) {
            $add('users', (int) $u['id'], 'system_default', 'Protected Super Admin matches configured seed owner; account use/authenticity not established');
        } elseif (isset($seedEmails[$email]) || $reserved($email)) {
            $add('users', (int) $u['id'], 'suspected_demo', isset($seedEmails[$email]) ? 'Exact email matches development seed definition' : 'Reserved example/test email domain');
        }
    }
    foreach (['students', 'course_instructors'] as $table) {
        foreach ($pdo->query("SELECT id, email FROM `{$table}`")->fetchAll() as $r) {
            if (isset($seedEmails[strtolower($r['email'])]) || $reserved($r['email'])) {
                $add($table, (int) $r['id'], 'suspected_demo', 'Email matches development seed definition or reserved sample domain');
            }
        }
    }
    foreach ($pdo->query('SELECT id, code, title FROM courses')->fetchAll() as $r) {
        if (isset($seed['COURSES'][$r['code']]) && $seed['COURSES'][$r['code']][0] === $r['title']) {
            $add('courses', (int) $r['id'], 'suspected_demo', 'Course code and title match development catalogue');
        }
    }
    foreach ($pdo->query('SELECT id, slug FROM course_categories')->fetchAll() as $r) {
        if (isset($seed['COURSE_CATEGORIES'][$r['slug']])) {
            $add('course_categories', (int) $r['id'], 'suspected_demo', 'Category slug matches development catalogue');
        }
    }
    // Ownership/dependency evidence only: never infer demo status merely from created_by staff.
    $relations = [
        ['students', 'user_id', 'users'], ['affiliates', 'user_id', 'users'],
        ['sales_agent_profiles', 'user_id', 'users'], ['orders', 'student_id', 'students'],
        ['payments', 'order_id', 'orders'], ['enrollments', 'student_id', 'students'],
        ['commissions', 'order_id', 'orders'], ['wallets', 'user_id', 'users'],
        ['wallet_transactions', 'wallet_id', 'wallets'], ['payout_requests', 'wallet_id', 'wallets'],
        ['loyalty_accounts', 'user_id', 'users'], ['loyalty_transactions', 'user_id', 'users'],
        ['notifications', 'user_id', 'users'], ['support_requests', 'requester_user_id', 'users'],
        ['affiliate_links', 'affiliate_id', 'affiliates'], ['referrals', 'affiliate_id', 'affiliates'],
    ];
    foreach ($relations as [$table, $column, $parent]) {
        if (!isset($report['tables'][$table]) || !in_array($column, $report['tables'][$table]['columns'], true)) {
            continue;
        }
        $idColumn = in_array('id', $report['tables'][$table]['columns'], true) ? 'id' : 'user_id';
        foreach ($pdo->query("SELECT `{$idColumn}` AS audit_id, `{$column}` AS owner_id FROM `{$table}`")->fetchAll() as $r) {
            if (($flags[$parent][(int) $r['owner_id']]['classification'] ?? '') === 'suspected_demo') {
                $add($table, (int) $r['audit_id'], 'suspected_demo', "Owned by/related to suspected demo {$parent} #{$r['owner_id']}; relationship alone does not prove fabrication");
            }
        }
    }
    // Identity of reference rows, not sensitive contents or mutable policy values.
    foreach (['roles' => array_keys($seed['ROLES']), 'departments' => array_keys($seed['DEPARTMENTS'])] as $table => $slugs) {
        foreach ($pdo->query("SELECT id, slug FROM `{$table}`")->fetchAll() as $r) {
            if (in_array($r['slug'], $slugs, true)) {
                $add($table, (int) $r['id'], 'system_default', 'System reference identifier matches seeder definition');
            }
        }
    }
    $permissionNames = array_keys($seed['EXTRA_PERMISSIONS']);
    foreach (array_keys($seed['MODULES']) as $module) {
        foreach ($module === 'roles' ? ['view', 'edit'] : $seed['ACTIONS'] as $action) {
            $permissionNames[] = "{$module}.{$action}";
        }
    }
    foreach ($pdo->query('SELECT id, name FROM permissions')->fetchAll() as $r) {
        if (in_array($r['name'], $permissionNames, true)) {
            $add('permissions', (int) $r['id'], 'system_default', 'Permission identifier matches system definition');
        }
    }
    foreach ($pdo->query('SELECT rp.role_id, rp.permission_id, r.slug, p.name FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id')->fetchAll() as $r) {
        [$module, $action] = explode('.', $r['name'], 2);
        $letter = ['view' => 'v', 'create' => 'c', 'edit' => 'e', 'delete' => 'd'][$action] ?? '!';
        $default = $r['slug'] === 'super_admin' && in_array($r['name'], $permissionNames, true)
            || str_contains($seed['DEFAULTS'][$r['slug']][$module] ?? '', $letter)
            || in_array($r['slug'], $seed['EXTRA_PERMISSIONS'][$r['name']][1] ?? [], true);
        if ($default) {
            $key = "{$r['role_id']}:{$r['permission_id']}";
            $flags['role_permissions'][$key] = ['id' => $key, 'classification' => 'system_default', 'evidence' => 'Role/permission grant matches default definition; provenance not proved'];
        }
    }
    foreach ($pdo->query('SELECT id, rule_key, value, active, note FROM loyalty_earning_rules')->fetchAll() as $r) {
        $defaults = ['purchase' => 1.0, 'completion' => 100.0, 'welcome' => 50.0];
        if (isset($defaults[$r['rule_key']]) && (float) $r['value'] === $defaults[$r['rule_key']] && (int) $r['active'] === 1 && $r['note'] === 'Programme launch') {
            $add('loyalty_earning_rules', (int) $r['id'], 'system_default', 'Rule and launch values match migration 011');
        }
    }
    foreach ($pdo->query('SELECT id FROM loyalty_settings WHERE id = 1 AND min_balance = 300 AND auto_approve_up_to = 500 AND max_per_month = 3 AND physical_needs_approval = 1')->fetchAll() as $r) {
        $add('loyalty_settings', (int) $r['id'], 'system_default', 'Singleton policy matches launch values in migration 011');
    }
    foreach ($pdo->query('SELECT id, migration FROM schema_migrations')->fetchAll() as $r) {
        if (is_file(__DIR__ . '/migrations/' . basename($r['migration']))) {
            $add('schema_migrations', (int) $r['id'], 'system_default', 'Migration bookkeeping matches repository filename; no checksum verification');
        }
    }
    $report['softDeletedUsers'] = (int) $pdo->query('SELECT COUNT(*) FROM users WHERE deleted_at IS NOT NULL')->fetchColumn();
    $report['loyaltyTransactionTypes'] = $pdo->query('SELECT type, source, COUNT(*) AS count FROM loyalty_transactions GROUP BY type, source')->fetchAll();
    $report['notificationTypes'] = $pdo->query('SELECT type, COUNT(*) AS count FROM notifications GROUP BY type')->fetchAll();
    foreach ($report['tables'] as $table => &$entry) {
        $items = array_values($flags[$table] ?? []);
        $system = count(array_filter($items, static fn ($r) => $r['classification'] === 'system_default'));
        $demo = count(array_filter($items, static fn ($r) => $r['classification'] === 'suspected_demo'));
        $entry['classification'] = ['systemDefaults' => $system, 'suspectedDemo' => $demo, 'legitimateOrUnknown' => $entry['count'] - $system - $demo];
        $entry['flaggedRecords'] = $items;
        if (in_array($table, ['users', 'students', 'courses', 'course_instructors', 'affiliates', 'sales_agent_profiles', 'sales_leads', 'orders', 'payments', 'enrollments', 'commissions', 'wallets', 'wallet_transactions', 'payout_requests', 'loyalty_accounts', 'loyalty_transactions', 'notifications', 'support_requests'], true)) {
            $idColumn = in_array('id', $entry['columns'], true) ? 'id' : 'user_id';
            $entry['legitimateOrUnknownIds'] = array_values(array_filter(
                array_map('intval', $pdo->query("SELECT `{$idColumn}` FROM `{$table}`")->fetchAll(PDO::FETCH_COLUMN)),
                static fn ($id) => !isset($flags[$table][$id]),
            ));
        }
    }
    unset($entry);
    $report['classificationLimitations'] = 'Source matches and ownership are evidence, not proof of record origin. Unflagged records remain legitimate/unknown. No names, full emails, credentials, national IDs, message bodies or financial balances are exported.';
    if (in_array('schema_migrations', $tables, true)) {
        $report['migrations'] = $pdo->query('SELECT migration, applied_at FROM schema_migrations ORDER BY migration')->fetchAll();
    }
    $report['mail'] = [
        'settingsTableExists' => in_array('mail_settings', $tables, true),
        'outboxTableExists' => in_array('mail_outbox', $tables, true),
        'encryptionKeyReady' => MailCrypto::ready(),
    ];
    if ($report['mail']['settingsTableExists']) {
        $report['mail']['settings'] = $pdo->query('SELECT enabled, transport, port, encryption, auth,
            (host IS NOT NULL AND host <> "") AS hostPresent,
            (username IS NOT NULL AND username <> "") AS usernamePresent,
            (password_encrypted IS NOT NULL AND password_encrypted <> "") AS encryptedPasswordPresent,
            (from_email IS NOT NULL AND from_email <> "") AS senderPresent,
            notification_mode, last_test_at, last_test_ok, last_success_at FROM mail_settings WHERE id = 1')->fetch() ?: null;
        $report['mail']['configured'] = MailSettingsService::configured();
        $report['mail']['deliveryEnabled'] = MailSettingsService::deliveryEnabled();
    }
    $pdo->rollBack();
    echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . PHP_EOL;
} catch (Throwable) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    // PDO errors can disclose connection details: don't echo them into an audit artifact.
    fwrite(STDERR, "Read-only audit failed. Verify local database availability and configured credentials; no record mutations were attempted.\n");
    exit(1);
}
