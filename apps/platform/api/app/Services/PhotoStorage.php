<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\HttpException;

/**
 * Images (profile photos, course images) arrive as data URLs from the React forms. They're
 * decoded, checked to be a real JPEG/PNG/WebP image by their contents (not the declared type),
 * size-limited, and written under storage/uploads/<folder> with a random name. Only that
 * relative name is stored in MySQL; files are served by SystemController (signed-in only).
 */
final class PhotoStorage
{
    private const TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    private const FOLDERS = ['avatars', 'courses'];

    /** @return string stored name, e.g. "avatars/5f2c….jpg" */
    public static function storeDataUrl(string $dataUrl, string $field = 'photo', string $folder = 'avatars'): string
    {
        self::assertFolder($folder);
        if (!preg_match('#^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$#', $dataUrl, $m)) {
            throw HttpException::validation([$field => 'Upload a JPG, PNG or WebP image.']);
        }
        $bytes = base64_decode(preg_replace('/\s+/', '', $m[2]) ?? '', true);
        $max = (int) Config::get($folder === 'avatars' ? 'app.uploads.max_avatar_bytes' : "app.uploads.max_{$folder}_bytes");
        if ($bytes === false || $bytes === '') {
            throw HttpException::validation([$field => 'We couldn\'t read that image.']);
        }
        if (strlen($bytes) > $max) {
            throw HttpException::validation([$field => 'Choose an image under ' . (int) ($max / 1048576) . ' MB.']);
        }
        // The real type comes from the file's contents; the data URL's declared type must agree.
        $info = @getimagesizefromstring($bytes);
        $mime = $info['mime'] ?? '';
        if (!isset(self::TYPES[$mime]) || $mime !== $m[1] || ($info[0] ?? 0) < 1 || ($info[1] ?? 0) < 1) {
            throw HttpException::validation([$field => 'Upload a JPG, PNG or WebP image.']);
        }

        $dir = (string) Config::get("app.uploads.{$folder}");
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            throw new \RuntimeException("Upload directory {$folder} is not writable.");
        }
        $name = bin2hex(random_bytes(16)) . '.' . self::TYPES[$mime];
        if (file_put_contents($dir . '/' . $name, $bytes) === false) {
            throw new \RuntimeException('Could not save the image.');
        }
        return $folder . '/' . $name;
    }

    public static function delete(?string $stored): void
    {
        if (!$stored || !preg_match('#^(avatars|courses)/([a-f0-9]{32}\.(?:jpg|png|webp))$#', $stored, $m)) {
            return;
        }
        $path = Config::get("app.uploads.{$m[1]}") . '/' . $m[2];
        if (is_file($path)) {
            @unlink($path);
        }
    }

    /** Absolute path for a requested file name, or null if it isn't a valid stored file. */
    public static function path(string $file, string $folder = 'avatars'): ?string
    {
        if (!in_array($folder, self::FOLDERS, true) || !preg_match('/^[a-f0-9]{32}\.(?:jpg|png|webp)$/', $file)) {
            return null;
        }
        $path = Config::get("app.uploads.{$folder}") . '/' . $file;
        return is_file($path) ? $path : null;
    }

    private static function assertFolder(string $folder): void
    {
        if (!in_array($folder, self::FOLDERS, true)) {
            throw new \InvalidArgumentException("Unknown upload folder {$folder}.");
        }
    }
}
