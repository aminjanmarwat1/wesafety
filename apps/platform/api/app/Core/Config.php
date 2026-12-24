<?php

declare(strict_types=1);

namespace App\Core;

/** Reads config/*.php with dot keys: Config::get('app.session.cookie'). */
final class Config
{
    /** @var array<string, array<string, mixed>> */
    private static array $cache = [];

    public static function get(string $key, mixed $default = null): mixed
    {
        $parts = explode('.', $key);
        $file = array_shift($parts);
        if (!isset(self::$cache[$file])) {
            $path = API_ROOT . '/config/' . basename($file) . '.php';
            self::$cache[$file] = is_file($path) ? (array) require $path : [];
        }
        $value = self::$cache[$file];
        foreach ($parts as $part) {
            if (!is_array($value) || !array_key_exists($part, $value)) {
                return $default;
            }
            $value = $value[$part];
        }
        return $value;
    }

    /**
     * Overrides one value for the rest of this request (PlatformSettingsService applies the
     * Super Admin's saved settings this way, so every reader sees the effective value).
     */
    public static function set(string $key, mixed $value): void
    {
        $parts = explode('.', $key);
        $file = array_shift($parts);
        self::get($file); // loads the file into the cache
        $ref = &self::$cache[$file];
        foreach ($parts as $part) {
            if (!isset($ref[$part]) || !is_array($ref[$part])) {
                $ref[$part] = [];
            }
            $ref = &$ref[$part];
        }
        $ref = $value;
    }
}
