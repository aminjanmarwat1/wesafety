<?php

declare(strict_types=1);

namespace App\Models;

use App\Core\Database as DB;
use App\Services\LmsIntegrationService;
use App\Services\NotificationService;

final class ActivityLog
{
    public static function insert(
        ?int $userId,
        string $action,
        string $module,
        string $description,
        ?string $targetType = null,
        ?int $targetId = null,
        ?array $metadata = null,
        ?string $ip = null,
        ?string $userAgent = null,
    ): void {
        DB::query(
            'INSERT INTO user_activity_logs (user_id, action, module, description, target_type, target_id, metadata, ip_address, user_agent, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $userId,
                $action,
                $module,
                mb_substr($description, 0, 500),
                $targetType,
                $targetId,
                $metadata ? json_encode($metadata, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
                $ip,
                $userAgent ? mb_substr($userAgent, 0, 255) : null,
                DB::now(),
            ],
        );
        // The audit row is the business event; notifications for the people it concerns follow from
        // it, in the same transaction (NotificationService never breaks the caller's operation).
        NotificationService::fromActivity(DB::lastId(), $userId, $action, $targetType, $targetId, $metadata);
        // Enrollment lifecycle events keep the external LMS in step — queued until the transaction
        // commits, so an LMS call never happens for a rolled-back change and can't roll one back.
        LmsIntegrationService::fromActivity($action, $targetType, $targetId, $userId);
    }

    /**
     * What a user did, plus what was done to their account, newest first.
     * @return list<array<string, mixed>>
     */
    public static function forUser(int $userId, int $limit = 20): array
    {
        return DB::all(
            "SELECT l.id, l.user_id, l.action, l.module, l.description, l.target_type, l.target_id, l.metadata,
                    l.ip_address, l.user_agent, l.created_at, a.full_name AS actor_name
               FROM user_activity_logs l
               LEFT JOIN users a ON a.id = l.user_id
              WHERE l.user_id = :uid OR (l.target_type = 'user' AND l.target_id = :tid)
              ORDER BY l.created_at DESC, l.id DESC
              LIMIT :lim",
            ['uid' => $userId, 'tid' => $userId, 'lim' => $limit],
        );
    }

    /** @return array{logins: int, actions30d: int} */
    public static function summaryFor(int $userId): array
    {
        $since = gmdate('Y-m-d H:i:s', time() - 30 * 86400);
        return [
            'logins' => (int) DB::value("SELECT COUNT(*) FROM user_activity_logs WHERE user_id = ? AND action = 'auth.login'", [$userId]),
            'actions30d' => (int) DB::value('SELECT COUNT(*) FROM user_activity_logs WHERE user_id = ? AND created_at >= ?', [$userId, $since]),
        ];
    }
}
