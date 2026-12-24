<?php

declare(strict_types=1);

namespace App\Middleware;

use App\Core\Config;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Cookie;
use App\Models\Session;
use App\Models\User;
use App\Services\ApplicationAccess;
use App\Services\PortalAccess;
use App\Services\RoleResolver;

/**
 * Resolves the session cookie to a user and checks, on every protected request, that the
 * session is live and the account is still active. `auth:super_admin` additionally needs
 * the super_admin role *and* a session created by the Super Admin login.
 */
final class AuthMiddleware
{
    /** Endpoints a signed-in user may call while a password change is required. */
    private const ALLOWED_WHILE_CHANGE_REQUIRED = [
        '/api/auth/me',
        '/api/auth/logout',
        '/api/auth/change-password',
    ];

    public function handle(Request $request, ?string $arg): void
    {
        $token = $request->cookie((string) Config::get('app.session.cookie'));
        if (!$token || !preg_match('/^[a-f0-9]{64}$/', $token)) {
            throw HttpException::unauthorized();
        }

        $session = Session::findActive(hash('sha256', $token));
        if (!$session) {
            Cookie::clearSession();
            throw new HttpException(401, 'Your session has ended. Please sign in again.', null, 'session_expired');
        }

        $idle = (int) Config::get('app.session.idle_minutes');
        $last = strtotime((string) ($session['last_activity_at'] ?? $session['created_at']) . ' UTC');
        if (!$session['remember'] && $idle > 0 && $last < time() - $idle * 60) {
            Session::revoke((int) $session['id']);
            Cookie::clearSession();
            throw new HttpException(401, 'You were signed out after a period of inactivity.', null, 'session_expired');
        }

        $user = User::findById((int) $session['user_id']);
        if (!$user || $user['status'] !== 'active') {
            Session::revokeAllFor((int) $session['user_id']);
            Cookie::clearSession();
            throw new HttpException(401, 'Your account is no longer active.', null, 'account_inactive');
        }

        // Deny by default (Phase 1.3.1): an account whose role has no portal (roles.portal unmapped, or a
        // portal switched off in config, e.g. STAFF_PORTAL_ENABLED=false) can't use any session it holds.
        // Signing out stays possible so the browser can clear its cookie.
        if (PortalAccess::forUser($user) === null && $request->path !== '/api/auth/logout') {
            throw new HttpException(403, "There's no portal for this account's role. Contact your administrator.", null, 'no_portal');
        }
        // Stage 1.3.3: the application behind the user's portal must be open to them (granted, not revoked,
        // active). Deny by default. /api/auth/me stays reachable so the portal can explain it, and sign-out works.
        $applications = ApplicationAccess::resolve($user);
        if (!$applications['portalAllowed'] && !in_array($request->path, ['/api/auth/me', '/api/auth/logout'], true)) {
            throw new HttpException(403, ApplicationAccess::deniedMessage($applications), null, 'application_access_denied');
        }
        // After an administrator reset, nothing but these works until a new password is set.
        if ($user['must_change_password'] && !in_array($request->path, self::ALLOWED_WHILE_CHANGE_REQUIRED, true)) {
            throw new HttpException(
                403,
                'For security reasons, you must create a new password before continuing.',
                null,
                'password_change_required',
            );
        }

        if ($arg === 'super_admin' &&($user['role_slug'] !== 'super_admin' || $session['portal'] !== 'super_admin')) {
            throw HttpException::forbidden('This area is for the Super Admin only.');
        }

        // Stage 1.3.2: permissions are the union of the user's effective roles (primary + allowed, active
        // additional roles), resolved here on every request — never taken from the browser.
        $resolved = RoleResolver::resolve($user);
        $user['permissions'] = $resolved['permissions'];
        $user['effective_roles'] = $resolved['effective'];
        $request->user = $user;
        $request->session = $session;
        \App\Services\MfaPolicy::enforce($request);
        \App\Services\MaintenanceMode::enforce($request);

        // Sliding activity, written at most once a minute.
        if ($last < time() - 60) {
            Session::touch((int) $session['id']);
            User::touch((int) $user['id']);
        }
    }
}
