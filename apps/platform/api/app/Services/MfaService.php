<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Models\LoginAttempt;
use App\Models\User;
use RobThree\Auth\TwoFactorAuth;
use RobThree\Auth\Providers\Qr\IQRCodeProvider;

/** User-first locking is shared with login, enrollment and factor/recovery consumption. */
final class MfaService
{
    public static function state(Request $request): array
    {
        $row = DB::first('SELECT enabled_at,pending_expires_at,recovery_hashes FROM user_mfa WHERE user_id=?',[$request->userId()]);
        return ['available'=>MfaCrypto::ready(),'enabled'=>($row['enabled_at'] ?? null)!==null,
            'requiredForStaff'=>MfaPolicy::required($request->user),
            'enrollmentRequired'=>MfaPolicy::required($request->user) && ($row['enabled_at'] ?? null)===null,
            'pendingExpiresAt'=>AuthService::iso(($row['pending_expires_at'] ?? '') > DB::now() ? $row['pending_expires_at'] : null),
            'recoveryRemaining'=>$row && $row['enabled_at'] !== null ? count(self::hashes($row['recovery_hashes'])) : 0];
    }

    public static function begin(Request $request): array
    {
        self::requireReady();
        return self::withPassword($request,static function (array $user,array $row) use ($request): array {
            if ($row['enabled_at'] !== null) throw new HttpException(409,'Two-factor authentication is already enabled.',null,'mfa_already_enabled');
            $secret = self::totp()->createSecret();
            $expires = gmdate('Y-m-d H:i:s',time()+600);
            DB::query('UPDATE user_mfa SET pending_cipher=?,pending_expires_at=?,updated_at=? WHERE user_id=?',[MfaCrypto::encrypt($secret),$expires,DB::now(),(int)$user['id']]);
            ActivityLogger::log($request,'auth.mfa_enrollment_started','Started authenticator enrollment');
            return ['secret'=>$secret,'uri'=>self::totp()->getQRText($user['email'],$secret),'expiresAt'=>AuthService::iso($expires)];
        });
    }

    public static function confirm(Request $request): array
    {
        self::requireReady();
        return self::withPassword($request,static function (array $user,array $row) use ($request): array {
            if ($row['enabled_at'] !== null) throw new HttpException(409,'Two-factor authentication is already enabled.',null,'mfa_already_enabled');
            if (!$row['pending_expires_at'] || $row['pending_expires_at'] <= DB::now()) throw HttpException::validation(['code'=>'Enrollment expired. Start again.']);
            $secret = MfaCrypto::decrypt($row['pending_cipher']);
            if ($secret === null) throw self::unavailable();
            $code = trim($request->str('code'));
            $slice = 0;
            if (!preg_match('/^\d{6}$/',$code) || !self::totp()->verifyCode($secret,$code,1,null,$slice)) return ['rejected'=>'code'];
            [$codes,$hashes] = self::recoveryCodes();
            DB::query('UPDATE user_mfa SET secret_cipher=pending_cipher,pending_cipher=NULL,pending_expires_at=NULL,enabled_at=?,last_time_slice=?,recovery_hashes=?,updated_at=? WHERE user_id=?',
                [DB::now(),$slice,json_encode($hashes,JSON_THROW_ON_ERROR),DB::now(),(int)$user['id']]);
            self::revokeOthers($request);
            ActivityLogger::log($request,'auth.mfa_enabled','Enabled authenticator sign-in; other sessions revoked');
            return ['enabled'=>true,'recoveryCodes'=>$codes];
        });
    }

    public static function cancel(Request $request): array
    {
        return self::withPassword($request,static function (array $user,array $row) use ($request): array {
            DB::query('UPDATE user_mfa SET pending_cipher=NULL,pending_expires_at=NULL,updated_at=? WHERE user_id=?',[DB::now(),(int)$user['id']]);
            ActivityLogger::log($request,'auth.mfa_enrollment_cancelled','Cancelled pending authenticator enrollment');
            return ['cancelled'=>true];
        });
    }

    public static function disable(Request $request): array
    {
        return self::withPassword($request,static function (array $user,array $row) use ($request): array {
            if ($row['enabled_at'] === null) throw HttpException::validation(['code'=>'Two-factor authentication is not enabled.']);
            if (MfaPolicy::requiredLocked($user)) throw new HttpException(409,'Staff two-factor authentication is required. A verified Super Admin must remove the platform policy before you can remove your factor.',null,'mfa_required_for_staff');
            if (!self::verifyLocked((int)$user['id'],$request->str('code'))) return ['rejected'=>'code'];
            DB::query("UPDATE user_mfa SET secret_cipher=NULL,pending_cipher=NULL,pending_expires_at=NULL,enabled_at=NULL,last_time_slice=NULL,recovery_hashes='[]',updated_at=? WHERE user_id=?",[DB::now(),(int)$user['id']]);
            self::revokeOthers($request);
            ActivityLogger::log($request,'auth.mfa_disabled','Disabled authenticator sign-in; other sessions revoked');
            return ['enabled'=>false];
        });
    }

    /** Sensitive platform policy changes require a fresh password and one-time factor. */
    public static function withVerifiedFactor(Request $request,callable $operation): array
    {
        return self::withPassword($request,static function(array $user,array $row) use($request,$operation): array {
            if ($user['role_slug']!=='super_admin' || $request->session['portal']!=='super_admin') throw HttpException::forbidden();
            if ($row['enabled_at']===null) throw HttpException::validation(['code'=>'Set up your authenticator before changing the staff policy.']);
            if (!self::verifyLocked((int)$user['id'],$request->str('code'))) return ['rejected'=>'code'];
            return $operation();
        });
    }

    public static function rotateRecovery(Request $request): array
    {
        return self::withPassword($request,static function (array $user,array $row) use ($request): array {
            if ($row['enabled_at'] === null) throw HttpException::validation(['code'=>'Two-factor authentication is not enabled.']);
            if (!self::verifyLocked((int)$user['id'],$request->str('code'))) return ['rejected'=>'code'];
            [$codes,$hashes] = self::recoveryCodes();
            DB::query('UPDATE user_mfa SET recovery_hashes=?,updated_at=? WHERE user_id=?',[json_encode($hashes,JSON_THROW_ON_ERROR),DB::now(),(int)$user['id']]);
            self::revokeOthers($request);
            ActivityLogger::log($request,'auth.mfa_recovery_rotated','Replaced recovery codes; other sessions revoked');
            return ['recoveryCodes'=>$codes];
        });
    }

    /** Caller holds the user row lock through final session creation. Missing factor never authenticates. */
    public static function verifyLocked(int $userId,string $code,bool &$usedRecovery = false): bool
    {
        $usedRecovery = false;
        if (!DB::connection()->inTransaction()) throw new \RuntimeException('MFA verification requires a transaction.');
        $row = DB::first('SELECT * FROM user_mfa WHERE user_id=? FOR UPDATE',[$userId]);
        if (!$row || $row['enabled_at'] === null) return true;
        $code = trim($code);
        if ($code === '') throw new HttpException(428,'Enter your authenticator code or an unused recovery code.',null,'mfa_required');
        $normalized = strtolower(str_replace('-','',$code));
        // High-entropy recovery codes can still recover an account when the encryption key is unavailable.
        if (strlen($normalized) === 32 && ctype_xdigit($normalized)) {
            $hashes = self::hashes($row['recovery_hashes']);
            $wanted = hash('sha256',$normalized);
            $found = null;
            foreach ($hashes as $index=>$hash) if (hash_equals($hash,$wanted)) $found = $index;
            if ($found === null) return false;
            unset($hashes[$found]);
            DB::query('UPDATE user_mfa SET recovery_hashes=?,updated_at=? WHERE user_id=?',[json_encode(array_values($hashes),JSON_THROW_ON_ERROR),DB::now(),$userId]);
            $usedRecovery = true;
            return true;
        }
        if (!preg_match('/^\d{6}$/',$code)) return false;
        self::requireReady();
        $secret = MfaCrypto::decrypt($row['secret_cipher']);
        if ($secret === null) throw self::unavailable();
        $slice = 0;
        if (!self::totp()->verifyCode($secret,$code,1,null,$slice) || ($row['last_time_slice'] !== null && $slice <= (int)$row['last_time_slice'])) return false;
        return DB::query('UPDATE user_mfa SET last_time_slice=?,updated_at=? WHERE user_id=? AND (last_time_slice IS NULL OR last_time_slice<?)',[$slice,DB::now(),$userId,$slice])->rowCount() === 1;
    }

    private static function withPassword(Request $request,callable $operation): array
    {
        AuthService::throttleVerification($request);
        AuthService::verifyPassword($request);
        $result = DB::transaction(static function () use ($request,$operation): array {
            DB::first('SELECT id FROM users WHERE id=? FOR UPDATE',[$request->userId()]);
            AuthService::throttleVerification($request);
            $user = User::findForVerification($request->userId());
            if (!$user || $user['status'] !== 'active' || $user['role_slug'] !== $request->user['role_slug']) throw HttpException::unauthorized();
            if (!password_verify($request->str('password'),$user['password_hash'])) $result = ['rejected'=>'password'];
            else {
                $live = DB::value('SELECT id FROM user_sessions WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>?',[(int)$request->session['id'],$request->userId(),DB::now()]);
                if (!$live) throw HttpException::unauthorized();
            DB::query("INSERT IGNORE INTO user_mfa (user_id,recovery_hashes,updated_at) VALUES (?,'[]',?)",[$request->userId(),DB::now()]);
            $row = DB::first('SELECT * FROM user_mfa WHERE user_id=? FOR UPDATE',[$request->userId()]);
                $result = $operation($user,$row);
            }
            if (isset($result['rejected'])) {
                LoginAttempt::record($request->user['email'],$request->ip(),$request->session['portal'],false);
                ActivityLogger::log($request,'auth.mfa_verification_failed','Failed sensitive authenticator verification');
            }
            return $result;
        });
        if (isset($result['rejected'])) {
            // The returned rejection committed its accounting; throw only after the transaction.
            throw HttpException::validation([$result['rejected']==='password' ? 'password' : 'code'=>'The verification was not accepted. Use a current code or an unused recovery code.']);
        }
        return $result;
    }

    private static function revokeOthers(Request $request): void
    {
        DB::query('UPDATE user_sessions SET revoked_at=? WHERE user_id=? AND id<>? AND revoked_at IS NULL',[DB::now(),$request->userId(),(int)$request->session['id']]);
    }

    private static function hashes(string $stored): array
    {
        $hashes = json_decode($stored,true,512,JSON_THROW_ON_ERROR);
        if (!is_array($hashes) || !array_is_list($hashes) || count($hashes)>8) throw self::unavailable();
        foreach ($hashes as $hash) if (!is_string($hash) || !preg_match('/^[a-f0-9]{64}$/',$hash)) throw self::unavailable();
        return $hashes;
    }

    private static function recoveryCodes(): array
    {
        $codes = $hashes = [];
        for ($i=0;$i<8;$i++) {
            $raw = bin2hex(random_bytes(16));
            $codes[] = implode('-',str_split($raw,8));
            $hashes[] = hash('sha256',$raw);
        }
        return [$codes,$hashes];
    }

    public static function totp(): TwoFactorAuth
    {
        $qr = new class implements IQRCodeProvider {
            public function getQRCodeImage(string $text,int $size): string { throw new \LogicException('Remote QR rendering is not used.'); }
            public function getMimeType(): string { throw new \LogicException('QR rendering is not used.'); }
        };
        return new TwoFactorAuth($qr,'TST Education');
    }
    private static function requireReady(): void { if (!MfaCrypto::ready()) throw self::unavailable(); }
    private static function unavailable(): HttpException { return new HttpException(503,'Authenticator verification is unavailable. Use an unused recovery code to sign in, or contact TST support.',null,'mfa_unavailable'); }
}
