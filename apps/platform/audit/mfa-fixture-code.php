<?php
declare(strict_types=1);
// Offline code generation for disposable fixture secrets. No app bootstrap, DB or environment.
spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class,'RobThree\\Auth\\')) require dirname(__DIR__).'/api/lib/TwoFactorAuth/lib/'.str_replace('\\','/',substr($class,14)).'.php';
});
require dirname(__DIR__).'/api/app/Services/MfaService.php';
$secret = trim(stream_get_contents(STDIN));
if (!preg_match('/^[A-Z2-7]{32}$/',$secret)) throw new RuntimeException('Expected disposable authenticator secret.');
$totp = App\Services\MfaService::totp();
if (($argv[1] ?? '') === 'invalid') {
    for ($n=0;$n<10;$n++) {
        $candidate = str_pad((string)$n,6,'0',STR_PAD_LEFT);
        if (!$totp->verifyCode($secret,$candidate)) { echo $candidate; exit; }
    }
    throw new RuntimeException('Unable to select invalid fixture code.');
}
echo $totp->getCode($secret);
