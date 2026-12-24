<?php

declare(strict_types=1);

namespace App\Services\Lms;

use App\Core\Config;

/**
 * The LMS adapters this build has. "custom" is the TST LMS: its credentials can be stored, but it
 * has no adapter until the LMS's API documentation is available — nothing is guessed, so it can't
 * be enabled yet. "mock" is the automated tests' fake LMS: offered only to automated tests and local
 * development, never to staging or production, where it could mark enrollments synchronized.
 */
final class LmsProviders
{
    /** @return array<string, array{label: string, adapter: bool}> */
    public static function all(): array
    {
        $out = ['custom' => ['label' => 'TST LMS (custom API)', 'adapter' => false]];
        if (self::testsAllowed()) {
            $out['mock'] = ['label' => 'Test LMS (automated tests only)', 'adapter' => true];
        }
        return $out;
    }

    public static function exists(string $key): bool
    {
        return isset(self::all()[$key]);
    }

    public static function hasAdapter(string $key): bool
    {
        return self::all()[$key]['adapter'] ?? false;
    }

    public static function make(string $key, string $baseUrl, string $apiKey): ?LmsProvider
    {
        return match (true) {
            $key === 'mock' && self::testsAllowed() => new MockLmsProvider($baseUrl, $apiKey),
            default => null,
        };
    }

    private static function testsAllowed(): bool
    {
        return in_array(Config::get('app.env', 'production'), ['testing', 'local'], true);
    }
}
