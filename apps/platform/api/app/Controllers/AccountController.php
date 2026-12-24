<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\AccountService;
use App\Services\PlatformSettingsService;

/**
 * The signed-in user's own account settings (every portal): security and sessions, preferences,
 * and — for staff — their profile. Plus the platform values for staff Settings pages (the
 * Super Admin edits some of them — PlatformSettingsService).
 * The account always comes from the session.
 */
final class AccountController
{
    public function security(Request $request): void
    {
        ApiResponse::success(AccountService::security($request), 'Security settings retrieved successfully.');
    }

    public function revokeSessions(Request $request): void
    {
        $r = AccountService::revokeSessions($request);
        ApiResponse::success($r + ['security' => AccountService::security($request)], $r['revoked'] === 1 ? 'Session signed out.' : "{$r['revoked']} sessions signed out.");
    }

    public function preferences(Request $request): void
    {
        ApiResponse::success(AccountService::preferences($request), 'Preferences retrieved successfully.');
    }

    public function savePreferences(Request $request): void
    {
        ApiResponse::success(AccountService::savePreferences($request), 'Preferences saved.');
    }

    public function profile(Request $request): void
    {
        ApiResponse::success(AccountService::profile($request), 'Profile retrieved successfully.');
    }

    public function updateProfile(Request $request): void
    {
        ApiResponse::success(AccountService::updateProfile($request), 'Profile updated.');
    }

    public function photo(Request $request): void
    {
        ApiResponse::success(AccountService::photo($request), 'Photo updated.');
    }

    public function programme(Request $request): void
    {
        ApiResponse::success(AccountService::programme($request), 'Programme rules retrieved successfully.');
    }

    public function platform(Request $request): void
    {
        ApiResponse::success(AccountService::platform($request), 'Platform settings retrieved successfully.');
    }

    /** PUT /api/settings/platform {section, value} — Super Admin only. */
    public function savePlatform(Request $request): void
    {
        $result = PlatformSettingsService::save($request);
        ApiResponse::success(AccountService::platform($request) + ['changed' => $result['changed']], 'Platform settings saved.');
    }

    /** GET /api/settings/public — sign-in / sign-up pages (no account needed, nothing private). */
    public function publicSettings(Request $request): void
    {
        ApiResponse::success(PlatformSettingsService::publicView());
    }
}
