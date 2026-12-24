<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\Config;
use App\Core\HttpException;
use App\Core\Request;

/** API business lockout. Public authentication/recovery and committed background work remain available. */
final class MaintenanceMode
{
    public static function publicBusiness(): void
    {
        if (Config::get('app.maintenance.enabled', false)) self::deny();
    }

    public static function enforce(Request $request): void
    {
        if ($request->user === null) throw HttpException::unauthorized();
        if (!Config::get('app.maintenance.enabled', false)) return;
        // A real privileged session retains the operational recovery path, including settings.
        if (($request->user['role_slug'] ?? '') === 'super_admin'
            && ($request->session['portal'] ?? '') === 'super_admin') return;
        if (in_array($request->path, ['/api/auth/me', '/api/auth/logout', '/api/auth/change-password',
            '/api/auth/mfa', '/api/auth/mfa/enroll', '/api/auth/mfa/confirm', '/api/auth/mfa/cancel',
            '/api/auth/mfa/disable', '/api/auth/mfa/recovery-codes', '/api/account/security'], true)) return;
        self::deny();
    }

    private static function deny(): never
    {
        throw new HttpException(503, 'TST is undergoing maintenance. Please try again later.', null, 'maintenance_mode',
            ['Retry-After' => '300', 'Cache-Control' => 'no-store']);
    }
}
