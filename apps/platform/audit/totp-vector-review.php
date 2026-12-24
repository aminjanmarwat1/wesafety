<?php
declare(strict_types=1);
// Offline upstream-library review. No application bootstrap, environment, database or network.
$root = __DIR__.'/reviewed-dependencies/TwoFactorAuth-3.0.3/lib';
spl_autoload_register(static function (string $class) use ($root): void {
    if (str_starts_with($class,'RobThree\\Auth\\')) require $root.'/'.str_replace('\\','/',substr($class,14)).'.php';
});
$qr = new class implements RobThree\Auth\Providers\Qr\IQRCodeProvider {
    public function getQRCodeImage(string $text, int $size): string { throw new RuntimeException('Remote QR services are prohibited.'); }
    public function getMimeType(): string { throw new RuntimeException('QR rendering is not used.'); }
};
$totp = new RobThree\Auth\TwoFactorAuth($qr,'TST Education',8,30,RobThree\Auth\Algorithm::Sha1);
$secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
$vectors = [59=>'94287082',1111111109=>'07081804',1111111111=>'14050471',1234567890=>'89005924',2000000000=>'69279037',20000000000=>'65353130'];
foreach ($vectors as $time=>$expected) {
    if ($totp->getCode($secret,$time)!==$expected) throw new RuntimeException('RFC 6238 vector mismatch.');
    $slice = 0;
    if (!$totp->verifyCode($secret,$expected,0,$time,$slice) || $slice!==(int)floor($time/30)) throw new RuntimeException('Verified slice mismatch.');
}
if ($totp->verifyCode($secret,'00000000',0,59)) throw new RuntimeException('Invalid code accepted.');
echo "6 RFC 6238 vectors and invalid-code rejection passed\n";
