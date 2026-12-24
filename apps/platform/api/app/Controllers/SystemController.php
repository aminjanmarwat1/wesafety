<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Database;
use App\Core\HttpException;
use App\Core\Request;
use App\Models\Department;
use App\Responses\ApiResponse;
use App\Services\PhotoStorage;

final class SystemController
{
    /** GET /api/health — is the API up and can it reach the database? */
    public function health(Request $request): void
    {
        $db = true;
        try {
            Database::value('SELECT 1');
        } catch (\Throwable) {
            $db = false;
        }
        ApiResponse::success(['status' => $db ? 'ok' : 'degraded', 'database' => $db], $db ? 'OK' : 'Database unavailable');
    }

    /** GET /api/departments */
    public function departments(Request $request): void
    {
        ApiResponse::success(array_map(static fn ($d) => [
            'id' => (int) $d['id'],
            'name' => $d['name'],
            'slug' => $d['slug'],
        ], Department::active()));
    }

    /** GET /api/files/avatars/{file} — profile photos, for signed-in users only. */
    public function avatar(Request $request): void
    {
        self::sendImage(PhotoStorage::path($request->params['file'], 'avatars'));
    }

    /** GET /api/files/courses/{file} — course images, for signed-in users only. */
    public function courseImage(Request $request): void
    {
        self::sendImage(PhotoStorage::path($request->params['file'], 'courses'));
    }

    private static function sendImage(?string $path): never
    {
        if (!$path) {
            throw HttpException::notFound('File not found.');
        }
        $mime = match (pathinfo($path, PATHINFO_EXTENSION)) {
            'png' => 'image/png',
            'webp' => 'image/webp',
            default => 'image/jpeg',
        };
        header_remove('Content-Security-Policy');
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . filesize($path));
        header('Cache-Control: private, max-age=86400');
        header('X-Content-Type-Options: nosniff');
        readfile($path);
        exit;
    }
}
