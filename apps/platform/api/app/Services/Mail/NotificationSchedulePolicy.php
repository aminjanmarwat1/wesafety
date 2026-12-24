<?php
declare(strict_types=1);
namespace App\Services\Mail;

use DateTimeImmutable;
use DateTimeZone;

/** Pure PKT scheduling arithmetic. Database producer and dispatch provide their own clock. */
final class NotificationSchedulePolicy
{
    public static function quietEnd(array $preferences, DateTimeImmutable $at): ?DateTimeImmutable
    {
        if (($preferences['schedulingVersion'] ?? null) !== 1 || empty($preferences['quietHours'])) return null;
        $from = (string)$preferences['quietFrom'];
        $to = (string)$preferences['quietTo'];
        if ($from === $to) throw new \InvalidArgumentException('Quiet-hour endpoints must differ.');
        $local = $at->setTimezone(new DateTimeZone('Asia/Karachi'));
        $clock = $local->format('H:i');
        $overnight = $from > $to;
        $inside = $overnight ? ($clock >= $from || $clock < $to) : ($clock >= $from && $clock < $to);
        if (!$inside) return null;
        $end = self::time($local,$to);
        if ($overnight && $clock >= $from) $end = $end->modify('+1 day');
        return $end->setTimezone(new DateTimeZone('UTC'));
    }

    /** Most recent digest cutoff. Events exactly at cutoff belong to the next digest. */
    public static function cutoff(array $preferences, DateTimeImmutable $now): ?DateTimeImmutable
    {
        $frequency = self::frequency($preferences);
        if ($frequency === 'off') return null;
        $local = $now->setTimezone(new DateTimeZone('Asia/Karachi'));
        $due = self::time($local,(string)$preferences['digestTime']);
        if ($frequency === 'weekly') $due = $due->modify('-'.((int)$due->format('N')-1).' days');
        if ($due > $local) $due = $due->modify($frequency === 'weekly' ? '-7 days' : '-1 day');
        return $due->setTimezone(new DateTimeZone('UTC'));
    }

    public static function frequency(array $preferences): string
    {
        if (($preferences['schedulingVersion'] ?? null) !== 1) return 'off';
        return in_array($preferences['digest'] ?? 'off',['daily','weekly'],true) ? $preferences['digest'] : 'off';
    }

    public static function nextDigestAfter(array $preferences, DateTimeImmutable $after): ?DateTimeImmutable
    {
        $cutoff = self::cutoff($preferences,$after);
        return $cutoff?->modify(self::frequency($preferences)==='weekly' ? '+7 days' : '+1 day');
    }

    private static function time(DateTimeImmutable $day,string $clock): DateTimeImmutable
    {
        if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/',$clock)) throw new \InvalidArgumentException('Invalid schedule time.');
        [$hour,$minute] = array_map('intval',explode(':',$clock));
        return $day->setTime($hour,$minute,0);
    }
}
