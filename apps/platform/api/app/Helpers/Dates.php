<?php

declare(strict_types=1);

namespace App\Helpers;

use App\Core\Config;

/**
 * Calendar days picked in forms are days in the business timezone (`app.timezone`), while
 * timestamps are stored in UTC. Without this, "today" in Pakistan is rejected as a future
 * date between midnight and 05:00 (UTC is still on the previous day).
 */
final class Dates
{
    /** Today's date (Y-m-d) in the business timezone. */
    public static function today(): string
    {
        return (new \DateTimeImmutable('now', self::zone()))->format('Y-m-d');
    }

    /** A picked day as a stored timestamp: the current time if it's today, else that day at $time. */
    public static function stamp(string $day, string $time = '12:00:00'): string
    {
        return $day === self::today() ? gmdate('Y-m-d H:i:s') : "{$day} {$time}";
    }

    /** The business timezone's UTC offset in seconds (Asia/Karachi: +18000, no DST). */
    public static function offsetSeconds(): int
    {
        return self::zone()->getOffset(new \DateTimeImmutable('now', new \DateTimeZone('UTC')));
    }

    /** A business-calendar day's start or end as a UTC timestamp string. */
    public static function dayBoundUtc(string $day, bool $end = false): string
    {
        $local = new \DateTimeImmutable($day . ($end ? ' 23:59:59' : ' 00:00:00'), self::zone());
        return $local->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }

    /** The business-calendar day (Y-m-d) a stored UTC timestamp falls on. */
    public static function dayOf(string $utc): string
    {
        return (new \DateTimeImmutable($utc, new \DateTimeZone('UTC')))->setTimezone(self::zone())->format('Y-m-d');
    }

    /** A business day plus/minus whole days (calendar arithmetic, no time-of-day drift). */
    public static function addDays(string $day, int $days): string
    {
        return (new \DateTimeImmutable($day, new \DateTimeZone('UTC')))->modify(($days >= 0 ? '+' : '') . $days . ' days')->format('Y-m-d');
    }

    /** First day of the business month containing $day, shifted by $months. */
    public static function monthStart(string $day, int $months = 0): string
    {
        return (new \DateTimeImmutable(substr($day, 0, 7) . '-01', new \DateTimeZone('UTC')))->modify("{$months} months")->format('Y-m-d');
    }

    private static function zone(): \DateTimeZone
    {
        try {
            return new \DateTimeZone((string) Config::get('app.timezone', 'Asia/Karachi'));
        } catch (\Exception) {
            return new \DateTimeZone('UTC');
        }
    }
}
