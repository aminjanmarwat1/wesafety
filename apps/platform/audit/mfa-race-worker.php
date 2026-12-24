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
$input = json_decode(trim(fgets(STDIN)),true,512,JSON_THROW_ON_ERROR);
$uid = (int)($input['uid'] ?? 0);
if ($uid < 1) throw new RuntimeException('Fixture user required.');
if (($input['mode'] ?? '') === 'holder') {
    $pdo->beginTransaction();
    App\Core\Database::first('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
    fwrite(STDOUT,"LOCKED\n"); fflush(STDOUT);
    if (trim(fgets(STDIN)) !== 'RELEASE') throw new RuntimeException('Lock release required.');
    $pdo->commit();
    exit;
}
$directory = realpath(dirname($input['readyFile'] ?? ''));
$auditRoot = $normalize(__DIR__);
if (!$directory || !str_starts_with($normalize($directory),$auditRoot.'/mfa-race-') || !preg_match('/^worker-[ab]\.ready$/',basename($input['readyFile']))) throw new RuntimeException('Unexpected worker evidence path.');
$_SERVER['REQUEST_URI'] = ($input['mode'] ?? '') === 'confirm' ? '/api/auth/mfa/confirm' : '/api/auth/login';
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
$_SERVER['HTTP_USER_AGENT'] = 'Disposable independent-PDO MFA acceptance';
$request = App\Core\Request::capture();
$body = ['email'=>$input['email'],'password'=>$input['password'],'secondFactor'=>$input['factor'] ?? '', 'code'=>$input['factor'] ?? ''];
$property = new ReflectionProperty(App\Core\Request::class,'json');
$property->setValue($request,$body);
if (($input['mode'] ?? '') === 'confirm') {
    $request->user = App\Models\User::findById($uid);
    $request->session = App\Core\Database::first('SELECT * FROM user_sessions WHERE id=? AND user_id=?',[(int)$input['sessionId'],$uid]);
    if (!$request->session) throw new RuntimeException('Fixture enrollment session missing.');
}
file_put_contents($input['readyFile'],json_encode(['pid'=>getmypid(),'readyAt'=>microtime(true)],JSON_THROW_ON_ERROR));
try {
    if (($input['mode'] ?? '') === 'confirm') App\Services\MfaService::confirm($request);
    else App\Services\AuthService::login($request,'common');
    fwrite(STDOUT,json_encode(['status'=>200],JSON_THROW_ON_ERROR)."\n");
} catch (App\Core\HttpException $error) {
    fwrite(STDOUT,json_encode(['status'=>$error->status,'code'=>$error->errorCode],JSON_THROW_ON_ERROR)."\n");
}
