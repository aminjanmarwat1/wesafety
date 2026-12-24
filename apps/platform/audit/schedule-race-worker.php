<?php
declare(strict_types=1);
// Real independent PDO/service worker; refuses application SQL before server identity readback.
if (getenv('APP_ENV') !== 'testing' || getenv('DB_DATABASE') !== 'tst_partner_platform_test' || getenv('DB_HOST') !== '127.0.0.1' || getenv('DB_PORT') !== '3306' || !getenv('DB_PASSWORD')) throw new RuntimeException('Explicit disposable worker environment required.');
$proof = json_decode(preg_replace('/^\xEF\xBB\xBF/','',file_get_contents(__DIR__.'/isolated-mariadb-proof.json')),true,512,JSON_THROW_ON_ERROR);
if (($proof['Database'] ?? '') !== 'tst_partner_platform_test' || ($proof['Host'] ?? '') !== '127.0.0.1' || ($proof['Port'] ?? 0) !== 3306 || !preg_match('/^[a-f0-9]{32}$/',$proof['RunId'] ?? '')) throw new RuntimeException('Isolated identity proof required.');
require dirname(__DIR__).'/api/bootstrap.php';
$pdo = App\Core\Database::connect(false);
$identity = $pdo->query('SELECT @@datadir AS directory,@@port AS port')->fetch();
$normalize = static fn (string $path): string => strtolower(rtrim(preg_replace('#/+#','/',str_replace('\\','/',$path)),'/'));
if ((int)$identity['port'] !== 3306 || $normalize($identity['directory']) !== $normalize($proof['DataDirectory']) || !str_ends_with($normalize($identity['directory']),'/tst-audit-mariadb-'.$proof['RunId'].'/data')) throw new RuntimeException('Worker refused unknown data directory.');
$pdo->exec('USE tst_partner_platform_test');
App\Core\Database::useConnection($pdo);
$input=json_decode(trim(fgets(STDIN)),true,512,JSON_THROW_ON_ERROR);
$uid=(int)App\Core\Database::value("SELECT id FROM users WHERE email='manager@tstpartner.com'");
if (($input['mode'] ?? '')==='prepare') {
    App\Core\Database::query("UPDATE mail_settings SET enabled=1,notification_mode='preferences' WHERE id=1");
    $p=App\Services\NotificationService::DEFAULTS['admin'];
    $p['digest']='daily'; $p['schedulingVersion']=1; $p['channels']['financial']['email']=true;
    App\Core\Database::query('UPDATE notification_preferences SET preferences=? WHERE user_id=?',[json_encode($p,JSON_THROW_ON_ERROR),$uid]);
    App\Services\NotificationService::deliver(['to'=>$uid,'group'=>'payout','type'=>'payout.review','title'=>'Independent producer fixture','body'=>'Disposable only','key'=>$input['key']]);
    $clock=App\Core\Database::value("SELECT MAX(next_attempt_at) FROM notification_email_events WHERE user_id=? AND status='pending'",[$uid]);
    echo json_encode(['uid'=>$uid,'clock'=>$clock],JSON_THROW_ON_ERROR)."\n"; exit;
}
if (($input['mode'] ?? '')==='holder') {
    $pdo->beginTransaction();
    App\Core\Database::first('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
    fwrite(STDOUT,"LOCKED\n"); fflush(STDOUT);
    if (trim(fgets(STDIN))!=='RELEASE') throw new RuntimeException('Explicit release required.');
    $pdo->commit(); exit;
}
$directory=realpath(dirname($input['readyFile'] ?? ''));
if (!$directory || !str_starts_with($normalize($directory),$normalize(__DIR__).'/schedule-race-') || !preg_match('/^worker-[ab]\.ready$/',basename($input['readyFile']))) throw new RuntimeException('Unexpected evidence path.');
file_put_contents($input['readyFile'],(string)getmypid());
$result=App\Services\Mail\NotificationEmailSchedule::produce(50,false,new DateTimeImmutable($input['clock'],new DateTimeZone('UTC')));
echo json_encode($result,JSON_THROW_ON_ERROR)."\n";
