<?php

declare(strict_types=1);

namespace App\Models;

use App\Core\Database as DB;

final class LoginAttempt
{
    public static function record(string $email, string $ip, string $portal, bool $success): void
    {
        DB::query(
            'INSERT INTO login_attempts (email, ip_address, portal, success, attempted_at) VALUES (?, ?, ?, ?, ?)',
            [mb_substr($email, 0, 190), $ip, $portal, $success ? 1 : 0, DB::now()],
        );
    }

    /** Failed attempts for this email since its last successful sign-in, within the window. */
    public static function recentFailuresForEmail(string $email, int $minutes): int
    {
        $since = gmdate('Y-m-d H:i:s', time() - $minutes * 60);
        $lastOk = DB::value(
            'SELECT MAX(attempted_at) FROM login_attempts WHERE email = ? AND success = 1 AND attempted_at >= ?',
            [$email, $since],
        );
        return (int) DB::value(
            'SELECT COUNT(*) FROM login_attempts WHERE email = ? AND success = 0 AND attempted_at >= ?',
            [$email, $lastOk ?: $since],
        );
    }

    public static function recentFailuresForIp(string $ip, int $minutes): int
    {
        $since = gmdate('Y-m-d H:i:s', time() - $minutes * 60);
        return (int) DB::value(
            'SELECT COUNT(*) FROM login_attempts WHERE ip_address = ? AND success = 0 AND attempted_at >= ?',
            [$ip, $since],
        );
    }

    /** Public sign-ups (learner and affiliate) from this IP in the last hour, from the activity log. */
    public static function recentSignupsForIp(string $ip): int
    {
        return (int) DB::value(
            "SELECT COUNT(*) FROM user_activity_logs
              WHERE module IN ('auth', 'affiliates') AND created_at >= ? AND action IN ('auth.registered', 'affiliates.registered') AND ip_address = ?",
            [gmdate('Y-m-d H:i:s', time() - 3600), $ip],
        );
    }

    /** Seconds until the oldest counted failure leaves the window. */
    public static function retryAfter(string $column, string $value, int $minutes): int
    {
        $since = gmdate('Y-m-d H:i:s', time() - $minutes * 60);
        $oldest = DB::value(
            "SELECT MIN(attempted_at) FROM login_attempts WHERE {$column} = ? AND success = 0 AND attempted_at >= ?",
            [$value, $since],
        );
        return $oldest ? max(1, strtotime($oldest . ' UTC') + $minutes * 60 - time()) : $minutes * 60;
    }
}
