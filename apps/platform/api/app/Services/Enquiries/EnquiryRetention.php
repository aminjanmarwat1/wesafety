<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

use App\Core\Database as DB;

/**
 * The enquiry retention policy (Stage 1.3.8), run daily by database/purge-enquiries.php:
 *   * spam older than spam_retention_days                         → deleted;
 *   * enquiries never linked to a lead, older than retention_days → deleted;
 *   * enquiries linked to a lead, older than retention_days       → anonymised: name, contact details, message,
 *     details, page, hashes and submission id are removed; type, market, currency, consent record, status and
 *     the lead link stay (the sales lead keeps the CRM copy, under the CRM's own rules);
 *   * rate-limit events older than two days                       → deleted.
 * Ages count from when the enquiry was received. Personal data is never printed.
 */
final class EnquiryRetention
{
    /** @return array<string, int|bool> counts (what would be affected, when $dryRun) */
    public static function run(bool $dryRun): array
    {
        $days = (int) EnquirySettings::get('retention_days', 365);
        $spamDays = (int) EnquirySettings::get('spam_retention_days', 30);
        $rules = [
            'spam_deleted' => ["status = 'spam' AND created_at < NOW() - INTERVAL ? DAY", [$spamDays]],
            'unlinked_deleted' => ["status <> 'spam' AND lead_id IS NULL AND created_at < NOW() - INTERVAL ? DAY", [$days]],
            'linked_anonymised' => ['lead_id IS NOT NULL AND anonymised_at IS NULL AND created_at < NOW() - INTERVAL ? DAY', [$days]],
        ];
        $out = ['dry_run' => $dryRun, 'retention_days' => $days, 'spam_retention_days' => $spamDays];
        foreach ($rules as $name => [$where, $params]) {
            $out[$name] = (int) DB::value("SELECT COUNT(*) FROM website_enquiries WHERE {$where}", $params);
        }
        $out['rate_events_deleted'] = (int) DB::value('SELECT COUNT(*) FROM enquiry_rate_events WHERE created_at < NOW() - INTERVAL 2 DAY');
        if ($dryRun) {
            return $out;
        }
        DB::transaction(static function () use ($rules): void {
            DB::query('DELETE FROM website_enquiries WHERE ' . $rules['spam_deleted'][0], $rules['spam_deleted'][1]);
            DB::query('DELETE FROM website_enquiries WHERE ' . $rules['unlinked_deleted'][0], $rules['unlinked_deleted'][1]);
            DB::query('UPDATE website_enquiries SET full_name = NULL, email = NULL, phone = NULL, phone_key = NULL, organisation = NULL,
                              course_interest = NULL, message = NULL, details = NULL, source_page = NULL, status_reason = NULL,
                              fingerprint = NULL, ip_hash = NULL, submission_id = NULL, anonymised_at = ?
                        WHERE ' . $rules['linked_anonymised'][0], [DB::now(), ...$rules['linked_anonymised'][1]]);
            DB::query('DELETE FROM enquiry_rate_events WHERE created_at < NOW() - INTERVAL 2 DAY');
        });
        return $out;
    }
}
