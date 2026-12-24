<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

use App\Core\Database as DB;

/**
 * Server-side rate limits for public enquiries (Stage 1.3.8), in the database (works on shared hosting, with
 * several PHP processes). Each counted attempt is INSERTED FIRST and then counted, so concurrent requests can
 * never all slip under the limit: at most `max` attempts inside the window are allowed. Keys are HMACs of the
 * client IP or contact (EnquirySettings::hmac), never the raw values. Rows older than two days are removed.
 */
final class EnquiryRateLimiter
{
    /** Records one attempt; returns the seconds to wait when the key is over its limit, or null when allowed. */
    public static function hit(string $bucket, string $value, int $max, int $windowSeconds): ?int
    {
        $key = EnquirySettings::hmac('rate:' . $bucket, $value);
        DB::query('INSERT INTO enquiry_rate_events (bucket, key_hash) VALUES (?, ?)', [$bucket, $key]);
        $row = DB::first(
            'SELECT COUNT(*) AS n, TIMESTAMPDIFF(SECOND, NOW(), MIN(created_at) + INTERVAL ? SECOND) AS wait
               FROM enquiry_rate_events
              WHERE bucket = ? AND key_hash = ? AND created_at > NOW() - INTERVAL ? SECOND',
            [$windowSeconds, $bucket, $key, $windowSeconds],
        );
        self::prune();
        if ((int) ($row['n'] ?? 0) <= $max) {
            return null;
        }
        return max(1, min($windowSeconds, (int) ($row['wait'] ?? $windowSeconds)));
    }

    /** Occasionally deletes events past every window (the retention job also does it). */
    private static function prune(): void
    {
        if (random_int(1, 50) === 1) {
            DB::query('DELETE FROM enquiry_rate_events WHERE created_at < NOW() - INTERVAL 2 DAY LIMIT 1000');
        }
    }
}
