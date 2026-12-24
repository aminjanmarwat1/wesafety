<?php

declare(strict_types=1);

namespace App\Services\Lms;

use App\Core\Database as DB;
use App\Services\Lms\Moodle\MoodleException;

/**
 * Retry-safe operation identifiers for LMS calls (Stage L1, table lms_operations).
 *
 * One logical operation (e.g. "subscribe contact X", "enrol enrolment Y") has one deterministic key. begin() claims
 * it atomically, so:
 *   - an operation that succeeded is never sent again (a repeat returns the stored outcome: duplicate prevented);
 *   - only one worker runs an operation at a time;
 *   - a definite failure can be retried (attempts are counted);
 *   - a write whose outcome is unknown (ambiguous failure, or an attempt that stopped mid-way) is parked as
 *     `unknown` and is retried only with an explicit confirmation that it was checked in Moodle.
 * Keys and subject references hold record codes or hashes, never personal data.
 */
final class LmsOperationLedger
{
    public const STALE_MINUTES = 5;

    /** Deterministic key: same capability + operation + subject = same key (the subject is hashed). */
    public static function key(string $capability, string $operation, string $subject): string
    {
        return mb_substr($capability, 0, 30) . ':' . mb_substr($operation, 0, 40) . ':' . substr(hash('sha256', $subject), 0, 40);
    }

    /**
     * @return array{claimed: bool, outcome: string, attempts: int, resultRef: ?string}
     *   outcome when claimed: 'new' | 'retry'; when not: 'succeeded' (duplicate) | 'in_progress' | 'unknown'
     */
    public static function begin(string $key, string $capability, string $operation, ?string $subjectRef, bool $write, bool $confirmedRetry = false): array
    {
        $now = DB::now();
        $inserted = DB::query(
            "INSERT IGNORE INTO lms_operations (operation_key, capability, operation, subject_ref, status, attempts, first_attempt_at, last_attempt_at)
             VALUES (?, ?, ?, ?, 'processing', 1, ?, ?)",
            [$key, $capability, $operation, $subjectRef !== null ? mb_substr($subjectRef, 0, 100) : null, $now, $now],
        )->rowCount();
        if ($inserted === 1) {
            return ['claimed' => true, 'outcome' => 'new', 'attempts' => 1, 'resultRef' => null];
        }
        $stale = gmdate('Y-m-d H:i:s', time() - self::STALE_MINUTES * 60);
        if ($write) {
            // A write attempt that stopped mid-way may have reached the LMS: park it for verification.
            DB::query("UPDATE lms_operations SET status = 'unknown', last_error = ? WHERE operation_key = ? AND status = 'processing' AND last_attempt_at < ?",
                ['A previous attempt stopped before the LMS answered. Check the LMS, then retry with confirmation.', $key, $stale]);
        }
        $from = "status = 'failed'" . ($confirmedRetry ? " OR status = 'unknown'" : '') . ($write ? '' : " OR (status = 'processing' AND last_attempt_at < ?)");
        $params = [$now, $key];
        if (!$write) {
            $params[] = $stale;
        }
        $claimed = DB::query(
            "UPDATE lms_operations SET status = 'processing', attempts = attempts + 1, last_attempt_at = ?, last_error = NULL, last_errorcode = NULL
              WHERE operation_key = ? AND ({$from})",
            $params,
        )->rowCount();
        $row = DB::first('SELECT status, attempts, result_ref FROM lms_operations WHERE operation_key = ?', [$key]) ?? [];
        if ($claimed === 1) {
            return ['claimed' => true, 'outcome' => 'retry', 'attempts' => (int) ($row['attempts'] ?? 0), 'resultRef' => null];
        }
        $outcome = match ((string) ($row['status'] ?? '')) {
            'succeeded' => 'succeeded',
            'unknown' => 'unknown',
            default => 'in_progress',
        };
        return ['claimed' => false, 'outcome' => $outcome, 'attempts' => (int) ($row['attempts'] ?? 0), 'resultRef' => $row['result_ref'] ?? null];
    }

    public static function succeed(string $key, ?string $resultRef = null): void
    {
        DB::query("UPDATE lms_operations SET status = 'succeeded', completed_at = ?, result_ref = ?, last_error = NULL, last_errorcode = NULL WHERE operation_key = ? AND status = 'processing'",
            [DB::now(), $resultRef !== null ? mb_substr($resultRef, 0, 100) : null, $key]);
    }

    /** An ambiguous failure of a write becomes `unknown`; anything else `failed` (retryable). */
    public static function fail(string $key, \Throwable $e, bool $write): void
    {
        $ambiguous = $write && $e instanceof MoodleException && $e->ambiguous;
        $message = $e instanceof MoodleException ? $e->getMessage() : 'Unexpected error.';
        DB::query("UPDATE lms_operations SET status = ?, last_error = ?, last_errorcode = ?, completed_at = NULL WHERE operation_key = ? AND status = 'processing'",
            [$ambiguous ? 'unknown' : 'failed', mb_substr($message, 0, 255), $e instanceof MoodleException ? $e->errorcode : null, $key]);
    }

    /**
     * Runs $fn once per claimed attempt. Returns ['outcome' => 'succeeded'|'duplicate'|'in_progress'|'unknown'|'failed',
     * 'result' => mixed, 'error' => ?\Throwable, 'attempts' => int].
     * @param callable(): mixed $fn returns the result; its result reference is taken from $ref($result)
     */
    public static function run(string $key, string $capability, string $operation, ?string $subjectRef, bool $write, callable $fn, ?callable $ref = null, bool $confirmedRetry = false): array
    {
        $claim = self::begin($key, $capability, $operation, $subjectRef, $write, $confirmedRetry);
        if (!$claim['claimed']) {
            return ['outcome' => $claim['outcome'] === 'succeeded' ? 'duplicate' : $claim['outcome'], 'result' => $claim['resultRef'], 'error' => null, 'attempts' => $claim['attempts']];
        }
        try {
            $result = $fn();
        } catch (\Throwable $e) {
            self::fail($key, $e, $write);
            $ambiguous = $write && $e instanceof MoodleException && $e->ambiguous;
            return ['outcome' => $ambiguous ? 'unknown' : 'failed', 'result' => null, 'error' => $e, 'attempts' => $claim['attempts']];
        }
        self::succeed($key, $ref ? $ref($result) : null);
        return ['outcome' => 'succeeded', 'result' => $result, 'error' => null, 'attempts' => $claim['attempts']];
    }
}
