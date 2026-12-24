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
$uid=(int)App\Core\Database::value("SELECT id FROM users WHERE email='admin@tstpartner.com'");
if (($input['mode'] ?? '')==='holder') {
    $pdo->beginTransaction();
    App\Core\Database::first('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
    fwrite(STDOUT,"LOCKED\n"); fflush(STDOUT);
    if (trim(fgets(STDIN))!=='RELEASE') throw new RuntimeException('Explicit release required.');
    $pdo->commit(); exit;
}
$_SERVER['REQUEST_URI']=($input['mode'] ?? '')==='remove' ? '/api/auth/mfa/disable' : '/api/settings/platform';
$_SERVER['REQUEST_METHOD']='POST'; $_SERVER['REMOTE_ADDR']='127.0.0.1';
$request=App\Core\Request::capture();
$request->user=App\Models\User::findById($uid);
$sid=(int)($input['sessionId'] ?? App\Core\Database::value("SELECT MAX(id) FROM user_sessions WHERE user_id=? AND portal='super_admin' AND revoked_at IS NULL",[$uid]));
$request->session=App\Core\Database::first("SELECT * FROM user_sessions WHERE id=? AND user_id=? AND portal='super_admin' AND revoked_at IS NULL",[$sid,$uid]);
if (!$request->session) throw new RuntimeException('Private fixture session required.');
$property=new ReflectionProperty(App\Core\Request::class,'json');
if (($input['mode'] ?? '')==='prepare') {
    // Reset only these disposable fixture fields between independent race scenarios.
    App\Core\Database::transaction(static function() use($uid): void {
        App\Core\Database::first('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
        App\Core\Database::query("UPDATE user_mfa SET secret_cipher=NULL,pending_cipher=NULL,pending_expires_at=NULL,enabled_at=NULL,last_time_slice=NULL,recovery_hashes='[]' WHERE user_id=?",[$uid]);
        $doc=json_decode((string)App\Core\Database::value('SELECT settings FROM platform_settings WHERE id=1 FOR UPDATE'),true,512,JSON_THROW_ON_ERROR);
        $doc['sections']['mfa']['requiredForStaff']=false;
        App\Core\Database::query('UPDATE platform_settings SET settings=? WHERE id=1',[json_encode($doc,JSON_THROW_ON_ERROR)]);
    });
    $property->setValue($request,['password'=>'Admin@123']);
    $pending=App\Services\MfaService::begin($request);
    $factory=new ReflectionMethod(App\Services\MfaService::class,'totp');
    $otp=$factory->invoke(null)->getCode($pending['secret']);
    $property->setValue($request,['password'=>'Admin@123','code'=>$otp]);
    $active=App\Services\MfaService::confirm($request);
    echo json_encode(['uid'=>$uid,'sessionId'=>$sid,'codes'=>array_slice($active['recoveryCodes'],0,2)],JSON_THROW_ON_ERROR)."\n"; exit;
}
if (!in_array($input['mode'] ?? '',['enable','remove'],true)) throw new RuntimeException('Unknown race mode.');
$directory=realpath(dirname($input['readyFile'] ?? ''));
if (!$directory || !str_starts_with($normalize($directory),$normalize(__DIR__).'/staff-policy-race-') || !preg_match('/^worker-[ab]\.ready$/',basename($input['readyFile']))) throw new RuntimeException('Unexpected evidence path.');
$property->setValue($request,['password'=>'Admin@123','code'=>$input['code'],'section'=>'mfa','value'=>['requiredForStaff'=>true]]);
file_put_contents($input['readyFile'],(string)getmypid());
try {
    if ($input['mode']==='remove') App\Services\MfaService::disable($request);
    else App\Services\PlatformSettingsService::save($request);
    echo json_encode(['mode'=>$input['mode'],'status'=>200],JSON_THROW_ON_ERROR)."\n";
} catch(App\Core\HttpException $error) {
    echo json_encode(['mode'=>$input['mode'],'status'=>$error->status,'code'=>$error->errorCode],JSON_THROW_ON_ERROR)."\n";
}
