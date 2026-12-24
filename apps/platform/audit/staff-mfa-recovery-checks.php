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
if (ob_get_level()===0) ob_start();
$input=json_decode(trim(fgets(STDIN)),true,512,JSON_THROW_ON_ERROR);
$codes=$input['codes'] ?? [];
if (!is_array($codes) || count($codes)!==8) throw new RuntimeException('Disposable recovery fixture required.');
$uid=(int)App\Core\Database::value("SELECT id FROM users WHERE email='admin@tstpartner.com'");
$_SERVER['REQUEST_URI']='/api/settings/platform'; $_SERVER['REQUEST_METHOD']='PUT'; $_SERVER['REMOTE_ADDR']='127.0.0.1';
$request=App\Core\Request::capture();
$request->user=App\Models\User::findById($uid);
$request->session=App\Core\Database::first("SELECT * FROM user_sessions WHERE user_id=? AND portal='super_admin' AND revoked_at IS NULL ORDER BY id DESC LIMIT 1",[$uid]);
if (!$request->session) throw new RuntimeException('Private fixture session required.');
$property=new ReflectionProperty(App\Core\Request::class,'json');
$save=static function(bool $required,string $code) use($property,$request): array {
    $property->setValue($request,['section'=>'mfa','value'=>['requiredForStaff'=>$required],'password'=>'Admin@123','code'=>$code]);
    return App\Services\PlatformSettingsService::save($request);
};
$passed=0;
$check=static function(bool $condition,string $name) use(&$passed): void { if (!$condition) throw new RuntimeException($name); $passed++; echo 'PASS '.$name."\n"; };
$save(true,$codes[2]);
App\Core\Config::set('app.mfa.encryption_key','');
$save(false,$codes[3]);
$doc=json_decode((string)App\Core\Database::value('SELECT settings FROM platform_settings WHERE id=1'),true,512,JSON_THROW_ON_ERROR);
$check($doc['sections']['mfa']['requiredForStaff']===false,'unused recovery code removes policy with encryption key unavailable in this child');
$before=(string)App\Core\Database::value('SELECT recovery_hashes FROM user_mfa WHERE user_id=?',[$uid]);
try { $save(true,$codes[4]); throw new RuntimeException('Unavailable key enabled enforcement'); }
catch(App\Core\HttpException $error) { $check($error->status===503 && $error->errorCode==='mfa_unavailable','unavailable encryption key refuses policy enable'); }
$check(App\Core\Database::value('SELECT recovery_hashes FROM user_mfa WHERE user_id=?',[$uid])===$before,'failed policy enable rolls back recovery consumption');
$property->setValue($request,['email'=>'admin@tstpartner.com','password'=>'Admin@123','secondFactor'=>$codes[4]]);
$beforeSessions=(int)App\Core\Database::value('SELECT COUNT(*) FROM user_sessions WHERE user_id=?',[$uid]);
App\Services\AuthService::login($request,'super_admin');
$check((int)App\Core\Database::value('SELECT COUNT(*) FROM user_sessions WHERE user_id=?',[$uid])===$beforeSessions+1,'private Super Admin recovery login works without secret decryption');
$managerId=(int)App\Core\Database::value("SELECT id FROM users WHERE email='manager@tstpartner.com'");
$manager=App\Models\User::findById($managerId);
$fault=new class($pdo) extends PDO {
    public function __construct(private PDO $real) {}
    public function prepare(string $query,array $options=[]): PDOStatement|false {
        if (str_contains($query,'FROM platform_settings p')) throw new PDOException('Injected disposable policy-read failure');
        return $this->real->prepare($query,$options);
    }
};
App\Core\Database::useConnection($fault);
$applied=new ReflectionProperty(App\Services\PlatformSettingsService::class,'applied'); $applied->setValue(null,false);
$_SERVER['REQUEST_URI']='/api/students'; $restricted=App\Core\Request::capture();
$restricted->user=$manager;
try { App\Services\MfaPolicy::enforce($restricted); throw new RuntimeException('Unreadable policy opened staff workflow'); }
catch(App\Core\HttpException $error) { $check($error->status===503 && $error->errorCode==='security_policy_unavailable','failed policy read fails closed rather than disabling mandatory enrollment'); }
$_SERVER['REQUEST_URI']='/api/auth/logout'; $restricted=App\Core\Request::capture(); $restricted->user=$manager;
App\Services\MfaPolicy::enforce($restricted);
$check(true,'logout recovery remains allowed during injected policy-read failure');
App\Core\Database::useConnection($pdo);
if (ob_get_level()===0) ob_start();
echo "$passed additional staff recovery checks passed, 0 failed\n";
