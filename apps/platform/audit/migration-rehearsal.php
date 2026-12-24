<?php
declare(strict_types=1);
// Forward-only migration rehearsal on the verified disposable server: rebuild the approved test schema at
// migration 020, populate it, then apply 021-027 with the ordinary (non-fresh) migrate.php and read back.
// Never targets anything but tst_partner_platform_test inside the temporary data directory proven below.
if (getenv('APP_ENV')!=='testing' || getenv('DB_DATABASE')!=='tst_partner_platform_test' || getenv('DB_HOST')!=='127.0.0.1' || getenv('DB_PORT')!=='3306' || !getenv('DB_PASSWORD')) throw new RuntimeException('Explicit disposable environment required.');
$proof=json_decode(preg_replace('/^\xEF\xBB\xBF/','',file_get_contents(__DIR__.'/isolated-mariadb-proof.json')),true,512,JSON_THROW_ON_ERROR);
if (($proof['Database'] ?? '')!=='tst_partner_platform_test' || ($proof['Host'] ?? '')!=='127.0.0.1' || ($proof['Port'] ?? 0)!==3306 || !preg_match('/^[a-f0-9]{32}$/',$proof['RunId'] ?? '')) throw new RuntimeException('Guard proof required.');
require dirname(__DIR__).'/api/bootstrap.php';
use App\Core\Database as DB;
$server=DB::connect(false);
$identity=$server->query('SELECT @@datadir AS directory,@@port AS port')->fetch();
$normalize=static fn(string $path): string => strtolower(rtrim(preg_replace('#/+#','/',str_replace('\\','/',$path)),'/'));
if ((int)$identity['port']!==3306 || $normalize($identity['directory'])!==$normalize($proof['DataDirectory']) || !str_ends_with($normalize($identity['directory']),'/tst-audit-mariadb-'.$proof['RunId'].'/data')) throw new RuntimeException('Refused unknown server.');
$passed=0;
$check=static function(bool $condition,string $label) use(&$passed): void { if (!$condition) throw new RuntimeException($label); $passed++; echo 'PASS '.$label."\n"; };
$db='tst_partner_platform_test';

// 1. Schema at 020, applied exactly as migrate.php applies files.
$server->exec("DROP DATABASE IF EXISTS `{$db}`");
$server->exec("CREATE DATABASE `{$db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo=DB::connect(false); $pdo->exec("USE `{$db}`"); DB::useConnection($pdo);
$pdo->exec('CREATE TABLE schema_migrations (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, migration VARCHAR(190) NOT NULL UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
$files=glob(dirname(__DIR__).'/api/database/migrations/*.sql') ?: []; sort($files);
$old=array_values(array_filter($files,static fn(string $f): bool => (int)basename($f)<=20));
$new=array_values(array_filter($files,static fn(string $f): bool => (int)basename($f)>20));
foreach ($old as $file) {
    $sql=(string)preg_replace('/^\s*--.*$/m','',(string)file_get_contents($file));
    foreach (preg_split('/;\s*(?:\r?\n|$)/',$sql) ?: [] as $statement) if (trim($statement)!=='') $pdo->exec($statement);
    $pdo->prepare('INSERT INTO schema_migrations (migration) VALUES (?)')->execute([basename($file)]);
}
$check(count($old)===20 && count($new)===7,'rehearsal starts from the 020 schema with seven forward migrations pending');
$check(!DB::value("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=? AND table_name IN ('announcements','marketing_materials','notification_email_events','mail_outbox')",[$db]),'no 021-027 objects exist before the upgrade');

// 2. Business data in the 020-era tables (the ordinary seeder: users, students, orders, commissions, wallets...).
require_once dirname(__DIR__).'/api/database/seeds/DatabaseSeeder.php';
ob_start(); (new DatabaseSeeder())->run(); ob_end_clean();
$tables=['users','roles','students','courses','enrollments','orders','order_items','payments','affiliates','affiliate_links','referrals','commissions','wallets','wallet_transactions','payout_requests','loyalty_accounts','notifications','notification_preferences','user_activity_logs','campaigns'];
$present=array_column(DB::all('SELECT table_name AS t FROM information_schema.tables WHERE table_schema=?',[$db]),'t');
$snapshot=static function() use($tables,$present): array {
    $out=[];
    foreach ($tables as $t) if (in_array($t,$present,true)) $out[$t]=(int)DB::value("SELECT COUNT(*) FROM `{$t}`");
    $out['sum:orders.total']=(string)DB::value('SELECT COALESCE(SUM(total),0) FROM orders');
    $out['sum:commissions.amount']=(string)DB::value('SELECT COALESCE(SUM(amount),0) FROM commissions');
    $out['sum:wallets.available']=(string)DB::value('SELECT COALESCE(SUM(available_balance),0) FROM wallets');
    $out['hash:users']=(string)DB::value("SELECT MD5(GROUP_CONCAT(CONCAT_WS('|',id,email,password_hash,status,role_id) ORDER BY id)) FROM users");
    return $out;
};
$before=$snapshot();
$beforePermissions=(int)DB::value('SELECT COUNT(*) FROM permissions');
$check($before['users']>10 && ($before['students'] ?? 0)>10 && ($before['commissions'] ?? 0)>0,'020 schema holds populated business data before the upgrade');

// 3. The ordinary upgrade path: migrate.php without --fresh or --seed, as a deployment would run it.
$php=PHP_BINARY; $migrate=dirname(__DIR__).'/api/database/migrate.php';
$run=static function() use($php,$migrate): array { exec(escapeshellarg($php).' '.escapeshellarg($migrate).' 2>&1',$lines,$code); return [$code,implode("\n",$lines)]; };
[$code,$output]=$run();
echo "--- migrate.php output ---\n{$output}\n---\n";
$check($code===0 && str_contains($output,'7 migration(s) applied') && !str_contains($output,'Dropped database'),'non-fresh migrate applies exactly the seven pending migrations without dropping anything');
foreach ($new as $file) $check((int)DB::value('SELECT COUNT(*) FROM schema_migrations WHERE migration=?',[basename($file)])===1,'recorded '.basename($file));

// 4. Existing data preserved; new structures usable.
$after=$snapshot();
$changed=array_keys(array_filter($before,static fn($v,$k) => ($after[$k] ?? null)!==$v,ARRAY_FILTER_USE_BOTH));
$check($changed===[],'every pre-existing table count, financial total and user credential hash is unchanged'.($changed?' (changed: '.implode(',',$changed).')':''));
$check((int)DB::value('SELECT COUNT(*) FROM permissions')===$beforePermissions+6,'forward migrations add exactly the six announcement/material permissions');
foreach (['announcements','marketing_materials','notification_email_events','mail_outbox'] as $t)
    $check((int)DB::value('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=? AND table_name=?',[$db,$t])===1,"new table {$t} exists");
$check(str_contains((string)DB::value("SELECT COLUMN_TYPE FROM information_schema.columns WHERE table_schema=? AND table_name='lms_enrollments' AND column_name='status'",[$db]),"'unknown'"),'022 adds the unknown LMS enrollment status');
[$code,$output]=$run();
$check($code===0 && str_contains($output,'Nothing to migrate'),'a second run is a no-op');
echo "$passed passed, 0 failed\n";
