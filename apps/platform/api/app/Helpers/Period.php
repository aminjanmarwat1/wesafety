<?php

declare(strict_types=1);

namespace App\Helpers;

use App\Core\HttpException;

/**
 * The one date-range engine for reports, analytics and dashboards.
 *
 * A period is a run of whole business-calendar days (`app.timezone`, Asia/Karachi) from `from`
 * to `to` inclusive; queries use its UTC bounds [startUtc, endUtc). "All time" has no bounds.
 * Comparison periods: rolling presets compare with the same number of days just before;
 * calendar presets with the same calendar span earlier (this month → last month to date);
 * `last_year` with the same days a year earlier.
 */
final class Period
{
    public const PRESETS = ['all', 'today', 'yesterday', '7d', '30d', '90d', '6m', '12m', 'month', 'last_month', 'quarter', 'year', 'custom'];

    /** Longest custom range (days) — keeps per-day bucketing bounded. */
    private const MAX_DAYS = 3700;

    /** Calendar presets → months to shift for the previous period. */
    private const CALENDAR = ['6m' => 6, '12m' => 12, 'month' => 1, 'last_month' => 1, 'quarter' => 3, 'year' => 12];

    private function __construct(
        public readonly string $preset,
        /** First day (Y-m-d, business calendar), null for all time. */
        public readonly ?string $from,
        /** Last day, inclusive. */
        public readonly ?string $to,
    ) {
    }

    /** Parses preset/from/to (query values); throws a 422 for a bad custom range. */
    public static function resolve(?string $preset, ?string $from = null, ?string $to = null, string $default = 'all', string $field = 'date'): self
    {
        $preset = $preset === null || $preset === '' ? $default : $preset;
        if (!in_array($preset, self::PRESETS, true)) {
            throw HttpException::validation([$field => 'Choose a valid date range.']);
        }
        $today = Dates::today();
        return match ($preset) {
            'all' => new self('all', null, null),
            'today' => new self($preset, $today, $today),
            'yesterday' => new self($preset, Dates::addDays($today, -1), Dates::addDays($today, -1)),
            '7d' => new self($preset, Dates::addDays($today, -6), $today),
            '30d' => new self($preset, Dates::addDays($today, -29), $today),
            '90d' => new self($preset, Dates::addDays($today, -89), $today),
            '6m' => new self($preset, Dates::monthStart($today, -5), $today),
            '12m' => new self($preset, Dates::monthStart($today, -11), $today),
            'month' => new self($preset, Dates::monthStart($today), $today),
            'last_month' => new self($preset, Dates::monthStart($today, -1), Dates::addDays(Dates::monthStart($today), -1)),
            'quarter' => new self($preset, self::quarterStart($today), $today),
            'year' => new self($preset, substr($today, 0, 4) . '-01-01', $today),
            'custom' => self::custom($from, $to, $field),
        };
    }

    /** An explicit range (used for comparison windows and dashboard sub-ranges). */
    public static function between(string $from, string $to, string $preset = 'custom'): self
    {
        return new self($preset, $from, $to);
    }

    private static function custom(?string $from, ?string $to, string $field): self
    {
        $valid = static fn (?string $d): bool => is_string($d) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) === 1
            && checkdate((int) substr($d, 5, 2), (int) substr($d, 8, 2), (int) substr($d, 0, 4));
        if (!$valid($from) || !$valid($to)) {
            throw HttpException::validation([$field => 'Pick a start and end date for a custom range.']);
        }
        if ($from > $to) {
            throw HttpException::validation([$field => 'The start date must be on or before the end date.']);
        }
        if (self::span($from, $to) > self::MAX_DAYS) {
            throw HttpException::validation([$field => 'Custom ranges can cover at most 10 years.']);
        }
        return new self('custom', $from, $to);
    }

    public function isAll(): bool
    {
        return $this->from === null;
    }

    /** Start as a UTC timestamp (inclusive), or null for all time. */
    public function startUtc(): ?string
    {
        return $this->from === null ? null : Dates::dayBoundUtc($this->from);
    }

    /** End as a UTC timestamp (exclusive): midnight after the last day. */
    public function endUtc(): ?string
    {
        return $this->to === null ? null : Dates::dayBoundUtc(Dates::addDays($this->to, 1));
    }

    public function days(): int
    {
        return $this->from === null ? 0 : self::span($this->from, (string) $this->to);
    }

    /** SQL condition "column within the period" (an indexable range); "1 = 1" for all time. */
    public function sql(string $column, SqlParams $b): string
    {
        if ($this->from === null) {
            return '1 = 1';
        }
        return "({$column} >= {$b->add((string) $this->startUtc())} AND {$column} < {$b->add((string) $this->endUtc())})";
    }

    /** The comparison period, or null (all time / compare = none). */
    public function previous(string $mode = 'previous'): ?self
    {
        if ($this->from === null || $mode === 'none') {
            return null;
        }
        if ($mode === 'last_year') {
            return new self('custom', self::shiftMonths($this->from, -12), self::shiftEnd((string) $this->to, -12));
        }
        $k = self::CALENDAR[$this->preset] ?? null;
        if ($k !== null) {
            $from = self::shiftMonths($this->from, -$k);
            $to = min(self::shiftEnd((string) $this->to, -$k), Dates::addDays($this->from, -1));
            return new self('custom', $from, $to);
        }
        $len = $this->days();
        return new self('custom', Dates::addDays($this->from, -$len), Dates::addDays($this->from, -1));
    }

    /** day ≤ 31 days, week ≤ 120 days, month beyond (and for all time). */
    public function granularity(): string
    {
        if ($this->from === null) {
            return 'month';
        }
        $d = $this->days();
        return $d <= 31 ? 'day' : ($d <= 120 ? 'week' : 'month');
    }

    /**
     * Zero-fill buckets covering the period: [label, from, to] in business days (to inclusive).
     * All time → the last 12 calendar months. Weeks run in 7-day steps from the first day.
     * @return list<array{label: string, from: string, to: string}>
     */
    public function buckets(?string $granularity = null): array
    {
        $g = $granularity ?? $this->granularity();
        $from = $this->from ?? Dates::monthStart(Dates::today(), -11);
        $to = $this->to ?? Dates::today();
        $out = [];
        if ($g === 'month') {
            for ($m = Dates::monthStart($from); $m <= $to && count($out) < 240; $m = Dates::monthStart($m, 1)) {
                $end = Dates::addDays(Dates::monthStart($m, 1), -1);
                $out[] = ['label' => self::fmt($m, 'M y'), 'from' => max($m, $from), 'to' => min($end, $to)];
            }
            return $out;
        }
        $step = $g === 'week' ? 7 : 1;
        for ($d = $from; $d <= $to && count($out) < 4000; $d = Dates::addDays($d, $step)) {
            $out[] = ['label' => self::fmt($d, 'd M'), 'from' => $d, 'to' => min(Dates::addDays($d, $step - 1), $to)];
        }
        return $out;
    }

    /** "01 Sep 2026 – 30 Sep 2026", or "All time". */
    public function label(): string
    {
        if ($this->from === null) {
            return 'All time';
        }
        return self::fmt($this->from, 'd M Y') . ' – ' . self::fmt((string) $this->to, 'd M Y');
    }

    /** @return array{preset: string, from: ?string, to: ?string, label: string, days: int} */
    public function toArray(): array
    {
        return ['preset' => $this->preset, 'from' => $this->from, 'to' => $this->to, 'label' => $this->label(), 'days' => $this->days()];
    }

    /**
     * Maps per-day values (day => number|string) onto bucket indexes.
     * @param array<string, mixed> $byDay
     * @param list<array{label: string, from: string, to: string}> $buckets
     * @return list<string> one decimal-string total per bucket
     */
    public static function fill(array $byDay, array $buckets, int $scale = 2): array
    {
        $out = array_fill(0, count($buckets), $scale > 0 ? '0.' . str_repeat('0', $scale) : '0');
        foreach ($byDay as $day => $value) {
            $i = self::bucketIndex((string) $day, $buckets);
            if ($i !== null) {
                $out[$i] = bcadd($out[$i], (string) ($value ?? 0), $scale);
            }
        }
        return $out;
    }

    /** @param list<array{label: string, from: string, to: string}> $buckets */
    public static function bucketIndex(string $day, array $buckets): ?int
    {
        $lo = 0;
        $hi = count($buckets) - 1;
        while ($lo <= $hi) {
            $mid = intdiv($lo + $hi, 2);
            if ($day < $buckets[$mid]['from']) {
                $hi = $mid - 1;
            } elseif ($day > $buckets[$mid]['to']) {
                $lo = $mid + 1;
            } else {
                return $mid;
            }
        }
        return null;
    }

    /** SQL expression: the business day (DATE) a stored UTC timestamp column falls on. */
    public static function daySql(string $column): string
    {
        return sprintf('DATE(%s + INTERVAL %d SECOND)', $column, Dates::offsetSeconds());
    }

    // ------------------------------------------------------------------ internals

    private static function span(string $from, string $to): int
    {
        return (int) ((new \DateTimeImmutable($to))->diff(new \DateTimeImmutable($from))->days) + 1;
    }

    private static function quarterStart(string $day): string
    {
        $m = (int) substr($day, 5, 2);
        return sprintf('%s-%02d-01', substr($day, 0, 4), intdiv($m - 1, 3) * 3 + 1);
    }

    /** Same day-of-month $months away, clamped to that month's length. */
    private static function shiftMonths(string $day, int $months): string
    {
        $first = Dates::monthStart($day, $months);
        $last = (int) (new \DateTimeImmutable($first))->format('t');
        return substr($first, 0, 8) . sprintf('%02d', min((int) substr($day, 8, 2), $last));
    }

    /** Like shiftMonths, but a month's last day stays the last day (30 Sep → 31 Aug). */
    private static function shiftEnd(string $day, int $months): string
    {
        $isLast = (new \DateTimeImmutable($day))->format('t') === substr($day, 8, 2);
        if ($isLast) {
            return Dates::addDays(Dates::monthStart($day, $months + 1), -1);
        }
        return self::shiftMonths($day, $months);
    }

    private static function fmt(string $day, string $format): string
    {
        return (new \DateTimeImmutable($day))->format($format);
    }
}
