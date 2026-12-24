<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Request;
use App\Models\ActivityLog;

/** Writes user_activity_logs with the request's actor, IP and user agent. */
final class ActivityLogger
{
    public static function log(
        Request $request,
        string $action,
        string $description,
        ?int $targetId = null,
        ?array $metadata = null,
        ?int $actorId = null,
        string $targetType = 'user',
    ): void {
        ActivityLog::insert(
            $actorId ?? ($request->userId() ?: null),
            $action,
            explode('.', $action)[0],
            $description,
            $targetId === null ? null : $targetType,
            $targetId,
            $metadata,
            $request->ip(),
            $request->userAgent(),
        );
    }
}
