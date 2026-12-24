<?php

declare(strict_types=1);

namespace App\Helpers;

use App\Core\Config;

/** Session + CSRF cookies. The session cookie is HttpOnly; the CSRF cookie is readable by the app. */
final class Cookie
{
    public static function setSession(string $token, string $csrf, ?int $expiresAt): void
    {
        self::set((string) Config::get('app.session.cookie'), $token, $expiresAt, true);
        self::set((string) Config::get('app.session.csrf_cookie'), $csrf, $expiresAt, false);
    }

    public static function clearSession(): void
    {
        self::set((string) Config::get('app.session.cookie'), '', time() - 3600, true);
        self::set((string) Config::get('app.session.csrf_cookie'), '', time() - 3600, false);
    }

    /** The anonymous referral visitor id (random; only its hash is stored). HttpOnly. */
    public static function setVisitor(string $id, int $expiresAt): void
    {
        self::set((string) Config::get('app.referrals.visitor_cookie', 'tst_vid'), $id, $expiresAt, true);
    }

    /** @param int|null $expiresAt null = browser-session cookie */
    private static function set(string $name, string $value, ?int $expiresAt, bool $httpOnly): void
    {
        $s = Config::get('app.session');
        $options = [
            'expires' => $expiresAt ?? 0,
            'path' => '/',
            'secure' => (bool) $s['secure'],
            'httponly' => $httpOnly,
            'samesite' => in_array($s['same_site'], ['Lax', 'Strict', 'None'], true) ? $s['same_site'] : 'Lax',
        ];
        if (!empty($s['domain'])) {
            $options['domain'] = $s['domain'];
        }
        setcookie($name, $value, $options);
    }
}
