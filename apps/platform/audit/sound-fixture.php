<?php
declare(strict_types=1);
// Browser-suite fixture: real NotificationService delivery / read-state changes for the manager account
// in the verified disposable database only. Usage: sound-fixture.php deliver <key> | remark-oldest
if (getenv('APP_ENV')!=='testing' || getenv('DB_DATABASE')!=='tst_partner_platform_test' || getenv('DB_HOST')!=='127.0.0.1' || getenv('DB_PORT')!=='3306' || !getenv('DB_PASSWORD')) throw new RuntimeException('Explicit disposable environment required.');
$proof=json_decode(preg_replace('/^\xEF\xBB\xBF/','',file_get_contents(__DIR__.'/isolated-mariadb-proof.json')),true,512,JSON_THROW_ON_ERROR);
if (($proof['Database'] ?? '')!=='tst_partner_platform_test' || ($proof['Host'] ?? '')!=='127.0.0.1' || ($proof['Port'] ?? 0)!==3306 || !preg_match('/^[a-f0-9]{32}$/',$proof['RunId'] ?? '')) throw new RuntimeException('Guard proof required.');
require dirname(__DIR__).'/api/bootstrap.php';
use App\Core\Database as DB;
use App\Services\NotificationService as Notifications;
$pdo=DB::connect(false);
$identity=$pdo->query('SELECT @@datadir AS directory,@@port AS port')->fetch();
$normalize=static fn(string $path): string => strtolower(rtrim(preg_replace('#/+#','/',str_replace('\\','/',$path)),'/'));
if ((int)$identity['port']!==3306 || $normalize($identity['directory'])!==$normalize($proof['DataDirectory']) || !str_ends_with($normalize($identity['directory']),'/tst-audit-mariadb-'.$proof['RunId'].'/data')) throw new RuntimeException('Refused unknown server.');
$pdo->exec('USE tst_partner_platform_test'); DB::useConnection($pdo);
$uid=(int)DB::value("SELECT id FROM users WHERE email='manager@tstpartner.com'");
$mode=$argv[1] ?? '';
if ($mode==='deliver' && preg_match('/^[a-z0-9:-]{1,60}$/',$argv[2] ?? '')) {
    Notifications::deliver(['to'=>$uid,'group'=>'payout','type'=>'payout.review','title'=>'Sound browser fixture','body'=>'Disposable delivery','key'=>'sound-browser:'.$argv[2]]);
} elseif ($mode==='remark-oldest') {
    DB::query('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL',[DB::now(),$uid]);
    DB::query('UPDATE notifications SET read_at=NULL WHERE id=(SELECT id FROM (SELECT MIN(id) AS id FROM notifications WHERE user_id=? AND deleted_at IS NULL) oldest)',[$uid]);
} else {
    throw new InvalidArgumentException('Unknown fixture mode.');
}
echo "OK\n";
