<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Validator;
use App\Responses\ApiResponse;
use App\Services\AuthService;
use App\Services\PasswordResetService;
use App\Services\PortalAccess;

final class AuthController
{
    /**
     * POST /api/auth/login — the one sign-in request for every portal (Phase 1.3.1).
     * {email, password, rememberMe, secondFactor, entry}: `entry` names the sign-in page
     * ('common' = /login, 'admin' = the private Super Admin page); the server decides the portal
     * from the account's role. Without `entry` (older clients) it behaves exactly as before:
     * every role except the Super Admin.
     */
    public function login(Request $request): void
    {
        $entry = $request->text('entry');
        if ($entry !== '' && !in_array($entry, PortalAccess::ENTRIES, true)) {
            throw HttpException::validation(['entry' => 'Unknown sign-in page.'], 'Unknown sign-in page.');
        }
        $result = AuthService::login($request, $entry === '' ? 'legacy' : $entry);
        ApiResponse::success($result, 'Signed in.');
    }

    /** POST /api/auth/admin-login — Super Admin only (kept for older clients; same as login with entry=admin). */
    public function adminLogin(Request $request): void
    {
        $result = AuthService::login($request, 'super_admin');
        ApiResponse::success($result, 'Signed in.');
    }

    /** POST /api/auth/register — learner self-registration; signs the new learner in. */
    public function register(Request $request): void
    {
        ApiResponse::success(AuthService::registerStudent($request), 'Account created.', 201);
    }

    /** POST /api/auth/forgot-password {email} — same answer whether or not the account exists. */
    public function forgotPassword(Request $request): void
    {
        $r = PasswordResetService::request($request);
        ApiResponse::success($r, $r['message']);
    }

    /** POST /api/auth/reset-password {token, password, confirmPassword} — single-use emailed link. */
    public function resetPassword(Request $request): void
    {
        ApiResponse::success(PasswordResetService::reset($request), 'Your password has been changed. Sign in with your new password.');
    }

    /** POST /api/auth/change-password */
    public function changePassword(Request $request): void
    {
        $user = AuthService::changePassword($request);
        ApiResponse::success(['user' => $user], 'Password changed successfully.');
    }

    /** POST /api/auth/verify-password — re-confirm the password before a sensitive action. */
    public function verifyPassword(Request $request): void
    {
        AuthService::verifyPassword($request);
        ApiResponse::success(['verified' => true], 'Password confirmed.');
    }

    /** GET /api/auth/password-policy — the rules every new password must meet. */
    public function passwordPolicy(Request $request): void
    {
        ApiResponse::success(Validator::passwordPolicy());
    }

    /** POST /api/auth/logout */
    public function logout(Request $request): void
    {
        AuthService::logout($request);
        ApiResponse::success(null, 'Signed out.');
    }

    /** GET /api/auth/me */
    public function me(Request $request): void
    {
        ApiResponse::success(['user' => AuthService::present($request->user, $request->session)]);
    }
}
