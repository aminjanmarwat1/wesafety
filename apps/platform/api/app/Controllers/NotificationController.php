<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\ActivityService;
use App\Services\NotificationService;

/**
 * The signed-in user's own notifications (every portal) and the activity feed. There is no
 * endpoint to create a notification: they only come from backend business events.
 */
final class NotificationController
{
    public function index(Request $request): void
    {
        ApiResponse::success(NotificationService::list($request), 'Notifications retrieved successfully.');
    }

    public function unreadCount(Request $request): void
    {
        ApiResponse::success(NotificationService::summary($request), 'Unread count retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(NotificationService::show($request, $request->params['id']), 'Notification retrieved successfully.');
    }

    public function read(Request $request): void
    {
        ApiResponse::success(NotificationService::markRead($request, $request->params['id']), 'Notification updated.');
    }

    public function readMany(Request $request): void
    {
        ApiResponse::success(NotificationService::markMany($request), 'Notifications updated.');
    }

    public function readAll(Request $request): void
    {
        ApiResponse::success(NotificationService::markAll($request), 'Notifications marked as read.');
    }

    public function destroy(Request $request): void
    {
        ApiResponse::success(NotificationService::remove($request, $request->params['id']), 'Notification deleted.');
    }

    public function destroyMany(Request $request): void
    {
        ApiResponse::success(NotificationService::remove($request), 'Notifications deleted.');
    }

    public function restore(Request $request): void
    {
        ApiResponse::success(NotificationService::restore($request), 'Notifications restored.');
    }

    public function preferences(Request $request): void
    {
        ApiResponse::success(NotificationService::preferences($request), 'Notification preferences retrieved successfully.');
    }

    public function savePreferences(Request $request): void
    {
        ApiResponse::success(NotificationService::savePreferences($request), 'Notification preferences saved.');
    }

    public function activity(Request $request): void
    {
        ApiResponse::success(ActivityService::list($request), 'Activity retrieved successfully.');
    }
}
