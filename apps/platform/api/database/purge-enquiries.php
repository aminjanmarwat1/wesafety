<?php

declare(strict_types=1);

/*
 * Website enquiry retention (Stage 1.3.8): deletes or anonymises enquiries past the configured periods
 * (ENQUIRY_RETENTION_DAYS, ENQUIRY_SPAM_RETENTION_DAYS) and old rate-limit events. Run daily, e.g. from a
 * hosting-panel cron job:
 *
 *   php api/database/purge-enquiries.php            apply the policy
 *   php api/database/purge-enquiries.php --dry-run  only count what would change
 *
 * Prints counts only, never personal data. See App\Services\Enquiries\EnquiryRetention.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Services\Enquiries\EnquiryRetention;

try {
    $result = EnquiryRetention::run(in_array('--dry-run', array_slice($argv, 1), true));
    echo json_encode($result, JSON_PRETTY_PRINT) . "\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'Enquiry retention failed: ' . $e->getMessage() . "\n");
    exit(1);
}
