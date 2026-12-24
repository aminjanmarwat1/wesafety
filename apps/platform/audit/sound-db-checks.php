<?php
declare(strict_types=1);
// Disposable service readback for the staff sound preference and summary cursor; no audio, mail or network.
if (getenv('APP_ENV')!=='testing' || getenv('DB_DATABASE')!=='tst_partner_platform_test' || getenv('DB_HOST')!=='127.0.0.1' || getenv('DB_PORT')!=='3306' || !getenv('DB_PASSWORD')) throw new RuntimeException('Explicit disposable environment required.');
$proof=json_decode(preg_replace('/^\xEF\xBB\xBF/','',file_get_contents(__DIR__.'/isolated-mariadb-proof.json')),true,512,JSON_THROW_ON_ERROR);
if (($proof['Database'] ?? '')!=='tst_partner_platform_test' || ($proof['Host'] ?? '')!=='127.0.0.1' || ($proof['Port'] ?? 0)!==3306 || !preg_match('/^[a-f0-9]{32}$/',$proof['RunId'] ?? '')) throw new RuntimeException('Guard proof required.');
require dirname(__DIR__).'/api/bootstrap.php';
use App\Core\Database as DB;
use App\Core\Request;
use App\Models\User;
use App\Services\NotificationService as Notifications;
$pdo=DB::connect(false);
$identity=$pdo->query('SELECT @@datadir AS directory,@@port AS port')->fetch();
$normalize=static fn(string $path): string => strtolower(rtrim(preg_replace('#/+#','/',str_replace('\\','/',$path)),'/'));
if ((int)$identity['port']!==3306 || $normalize($identity['directory'])!==$normalize($proof['DataDirectory']) || !str_ends_with($normalize($identity['directory']),'/tst-audit-mariadb-'.$proof['RunId'].'/data')) throw new RuntimeException('Refused unknown server.');
$pdo->exec('USE tst_partner_platform_test'); DB::useConnection($pdo);
$passed=0;
$check=static function(bool $condition,string $label) use(&$passed): void { if (!$condition) throw new RuntimeException($label); $passed++; echo 'PASS '.$label."\n"; };
$uid=(int)DB::value("SELECT id FROM users WHERE email='manager@tstpartner.com'");
$other=(int)DB::value("SELECT id FROM users WHERE email='admin@tstpartner.com'");
$_SERVER['REQUEST_URI']='/api/notifications/unread-count'; $_SERVER['REQUEST_METHOD']='GET'; $_SERVER['REMOTE_ADDR']='127.0.0.1';
$request=Request::capture(); $request->user=User::findById($uid);
$summary=static fn(): array => Notifications::summary($request);
$emit=static fn(int $to,string $key) => Notifications::deliver(['to'=>$to,'group'=>'payout','type'=>'payout.review','title'=>'Sound fixture','body'=>'Disposable sound cursor event','key'=>$key]);

// The API suite saved sound on with the new marker; a historical true without it stays off.
$check(Notifications::preferencesFor($uid,'admin')['sound']===true,'explicitly saved sound preference is effective');
$stored=json_decode((string)DB::value('SELECT preferences FROM notification_preferences WHERE user_id=?',[$uid]),true,512,JSON_THROW_ON_ERROR);
$legacy=$stored; unset($legacy['soundVersion']); $legacy['sound']=true;
DB::query('UPDATE notification_preferences SET preferences=? WHERE user_id=?',[json_encode($legacy,JSON_THROW_ON_ERROR),$uid]);
$check(Notifications::preferencesFor($uid,'admin')['sound']===false,'historical unsupported sound value cannot turn audio on');
DB::query('UPDATE notification_preferences SET preferences=? WHERE user_id=?',[json_encode($stored,JSON_THROW_ON_ERROR),$uid]);

DB::query('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL',[DB::now(),$uid]);
$base=$summary();
$check($base['newestUnreadAt']===null && $base['unreadCount']===0,'all read: no unread cursor');
sleep(1); // server timestamps have one-second resolution
$emit($other,'sound:other:1');
$check($summary()['newestAt']===$base['newestAt'],'another account\'s delivery does not move this owner\'s cursor');
$emit($uid,'sound:new:1');
$after=$summary();
$check($after['newestUnreadAt']!==null && strtotime($after['newestUnreadAt'])>strtotime((string)$base['newestAt']),'new unread delivery is newer than the watched baseline');
$newestId=(int)DB::value('SELECT MAX(id) FROM notifications WHERE user_id=?',[$uid]);
DB::query('UPDATE notifications SET read_at=? WHERE id=?',[DB::now(),$newestId]);
DB::query('UPDATE notifications SET read_at=NULL WHERE id=(SELECT id FROM (SELECT MIN(id) AS id FROM notifications WHERE user_id=?) oldest)',[$uid]);
$remarked=$summary();
$check($remarked['newestUnreadAt']!==null && strtotime($remarked['newestUnreadAt'])<=strtotime((string)$after['newestAt']),'re-marking an older row unread is not newer than the baseline');
DB::query('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL',[DB::now(),$uid]);
DB::query('UPDATE notifications SET deleted_at=?,read_at=NULL WHERE id=?',[DB::now(),$newestId]);
$check($summary()['newestUnreadAt']===null,'a deleted unread row is excluded from the cursor');
echo "$passed passed, 0 failed\n";
