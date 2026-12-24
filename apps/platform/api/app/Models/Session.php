<?php

declare(strict_types=1);

namespace App\Models;

use App\Core\Database as DB;

/** user_sessions — only SHA-256 hashes of the session and CSRF tokens are stored. */
final class Session
{
    public static function create(
        int $userId,
        string $tokenHash,
        string $csrfHash,
        string $portal,
        bool $remember,
        string $expiresAt,
        string $ip,
        string $userAgent,
    ): int {
        DB::query(
            'INSERT INTO user_sessions (user_id, token_hash, csrf_hash, portal, remember, expires_at, ip_address, user_agent, last_activity_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$userId, $tokenHash, $csrfHash, $portal, $remember ? 1 : 0, $expiresAt, $ip, $userAgent, DB::now()],
        );
        return DB::lastId();
    }

    /** @return array<string, mixed>|null */
    public static function findActive(string $tokenHash): ?array
    {
        return DB::first(
            'SELECT s.* FROM user_sessions s
               JOIN users u ON u.id = s.user_id
              WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.deleted_at IS NULL',
            [$tokenHash, DB::now()],
        );
    }

    public static function touch(int $id): void
    {
        DB::query('UPDATE user_sessions SET last_activity_at = ? WHERE id = ?', [DB::now(), $id]);
    }

    public static function revoke(int $id): void
    {
        DB::query('UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [DB::now(), $id]);
    }

    public static function revokeByHash(string $tokenHash): void
    {
        DB::query('UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', [DB::now(), $tokenHash]);
    }

    /** Signs a user out everywhere (deactivation, deletion, password reset). */
    public static function revokeAllFor(int $userId): void
    {
        DB::query('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [DB::now(), $userId]);
    }

    /** Housekeeping: drop sessions that ended more than a week ago. */
    public static function prune(): void
    {
        $cutoff = gmdate('Y-m-d H:i:s', time() - 7 * 86400);
        DB::query('DELETE FROM user_sessions WHERE expires_at < ? OR revoked_at < ?', [$cutoff, $cutoff]);
    }
}
