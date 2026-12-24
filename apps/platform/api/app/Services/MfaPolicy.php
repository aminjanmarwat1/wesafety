<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;

/** Restricted enrollment sessions are enforced on every protected request. */
final class MfaPolicy
{
    private const ENROLLMENT_ENDPOINTS = [
        '/api/auth/me', '/api/auth/logout', '/api/auth/change-password',
        '/api/auth/mfa', '/api/auth/mfa/enroll', '/api/auth/mfa/confirm',
        '/api/auth/mfa/cancel', '/api/account/security',
    ];

    public static function staff(array $user): bool
    {
        return !in_array($user['role_slug'] ?? '', ['student', 'affiliate'], true);
    }

    public static function required(array $user): bool
    {
        return self::staff($user) && PlatformSettingsService::requiredStaffMfa();
    }

    public static function setupRequired(array $user): bool
    {
        return self::required($user) && DB::value('SELECT enabled_at FROM user_mfa WHERE user_id=?', [(int)$user['id']]) === null;
    }

    public static function enforce(Request $request): void
    {
        if (in_array($request->path, self::ENROLLMENT_ENDPOINTS, true) || !self::setupRequired($request->user)) return;
        throw new HttpException(403, 'Set up two-factor authentication before continuing with staff workflows.', null, 'mfa_enrollment_required');
    }

    // Called only inside factor-removal's user-first transaction. Policy save must
    // take the same persistent setting lock after its acting user/factor locks.
    public static function requiredLocked(array $user): bool
    {
        if (!self::staff($user)) return false;
        $row = DB::first('SELECT settings FROM platform_settings WHERE id=1 FOR UPDATE');
        if (!$row) return (bool)Config::get('app.mfa.required_for_staff', false);
        $doc = json_decode((string)$row['settings'], true, 512, JSON_THROW_ON_ERROR);
        return ($doc['sections']['mfa']['requiredForStaff'] ?? false) === true;
    }
}
