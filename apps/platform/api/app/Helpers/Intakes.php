<?php

declare(strict_types=1);

namespace App\Helpers;

/** Course intakes ("YYYY-MM" => label), shared by Students, Courses and Enrollments. */
final class Intakes
{
    public const ALL = [
        '2026-07' => 'July 2026',
        '2026-09' => 'September 2026',
        '2026-10' => 'October 2026',
        '2026-11' => 'November 2026',
        '2027-01' => 'January 2027',
    ];

    public static function label(?string $id): ?string
    {
        return $id === null ? null : (self::ALL[$id] ?? $id);
    }

    public static function valid(string $id): bool
    {
        return isset(self::ALL[$id]);
    }
}
