<?php

declare(strict_types=1);

/*
 * Creates the database and its least-privilege app user, applies pending migrations and
 * (optionally) seeds it. Uses the DB_ROOT_* credentials from api/.env.
 *
 *   php api/database/migrate.php            apply new migrations
 *   php api/database/migrate.php --seed     … and seed (roles, permissions, departments, accounts)
 *
 * --fresh (DROP DATABASE, then rebuild) only resets the automated-test database, named explicitly
 * twice in the process environment (see App\Helpers\FreshResetGuard):
 *
 *   DB_DATABASE=tst_partner_platform_test MIGRATE_FRESH_CONFIRM=tst_partner_platform_test \
 *     php api/database/migrate.php --fresh --seed
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';
require __DIR__ . '/seeds/DatabaseSeeder.php';

use App\Core\Config;
use App\Core\Database;
use App\Core\Env;
use App\Helpers\FreshResetGuard;

$args = array_slice($argv, 1);
$fresh = in_array('--fresh', $args, true);
$seed = in_array('--seed', $args, true);

$c = Config::get('database');
$db = (string) $c['database'];
$appUser = (string) $c['username'];
$appPass = (string) $c['password'];
$root = [
    'username' => Env::get('DB_ROOT_USERNAME', 'root'),
    'password' => Env::get('DB_ROOT_PASSWORD', ''),
];

if (!preg_match('/^\w+$/', $db) || !preg_match('/^\w+$/', $appUser)) {
    fwrite(STDERR, "DB_DATABASE and DB_USERNAME may only contain letters, numbers and underscores.\n");
    exit(1);
}
// Checked before any connection: a refused reset never reaches the server.
if ($fresh) {
    $refusal = FreshResetGuard::refusal($db, getenv('DB_DATABASE'), getenv(FreshResetGuard::CONFIRM_VARIABLE),
        (string) $c['host'], (string) Config::get('app.env'));
    if ($refusal !== null) {
        fwrite(STDERR, $refusal . "\n");
        exit(1);
    }
}

try {
    $server = Database::connect(false, $root);

    if ($fresh) {
        $server->exec("DROP DATABASE IF EXISTS `{$db}`");
        echo "Dropped database {$db}\n";
    }
    $server->exec("CREATE DATABASE IF NOT EXISTS `{$db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    echo "Database {$db} ready\n";

    // The API connects as this user: data access only, no DDL, no other databases.
    if ($appUser !== $root['username']) {
        foreach (['localhost', '127.0.0.1'] as $host) {
            $server->exec("CREATE USER IF NOT EXISTS '{$appUser}'@'{$host}' IDENTIFIED BY " . $server->quote($appPass));
            $server->exec("ALTER USER '{$appUser}'@'{$host}' IDENTIFIED BY " . $server->quote($appPass));
            $server->exec("GRANT SELECT, INSERT, UPDATE, DELETE ON `{$db}`.* TO '{$appUser}'@'{$host}'");
        }
        $server->exec('FLUSH PRIVILEGES');
        echo "App user {$appUser} granted SELECT/INSERT/UPDATE/DELETE on {$db}\n";
    }

    $pdo = Database::connect(true, $root);
    Database::useConnection($pdo);

    $pdo->exec('CREATE TABLE IF NOT EXISTS schema_migrations (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        migration VARCHAR(190) NOT NULL UNIQUE,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');

    $applied = $pdo->query('SELECT migration FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN);
    $files = glob(__DIR__ . '/migrations/*.sql') ?: [];
    sort($files);
    $count = 0;
    foreach ($files as $file) {
        $name = basename($file);
        if (in_array($name, $applied, true)) {
            continue;
        }
        $sql = (string) file_get_contents($file);
        // Drop full-line comments, then split on statement-ending semicolons.
        $sql = (string) preg_replace('/^\s*--.*$/m', '', $sql);
        foreach (preg_split('/;\s*(?:\r?\n|$)/', $sql) ?: [] as $statement) {
            if (trim($statement) !== '') {
                $pdo->exec($statement);
            }
        }
        $pdo->prepare('INSERT INTO schema_migrations (migration) VALUES (?)')->execute([$name]);
        echo "Migrated {$name}\n";
        $count++;
    }
    echo $count ? "{$count} migration(s) applied\n" : "Nothing to migrate\n";

    if ($seed) {
        (new DatabaseSeeder())->run();
    }
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(1);
}
