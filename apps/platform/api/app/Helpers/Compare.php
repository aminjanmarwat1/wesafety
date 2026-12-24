<?php

declare(strict_types=1);

namespace App\Helpers;

/**
 * Period-over-period comparison, computed on the server so every screen agrees.
 *
 * `change` is the percent change (the frontend's existing convention) and `changePercent`
 * the same number; `delta` is the absolute difference. A previous value of 0 never yields
 * Infinity/NaN: 0 → 0 is "flat" (0%), 0 → anything is "new" with a null percent. Without a
 * comparison period everything but the current value is null.
 */
final class Compare
{
    /**
     * @return array{current: float, previous: ?float, delta: ?float, change: ?float, changePercent: ?float, trend: ?string}
     */
    public static function of(string|int|float $current, string|int|float|null $previous): array
    {
        $cur = self::dec($current);
        if ($previous === null) {
            return ['current' => (float) $cur, 'previous' => null, 'delta' => null, 'change' => null, 'changePercent' => null, 'trend' => null];
        }
        $prev = self::dec($previous);
        $delta = bcsub($cur, $prev, 6);
        if (bccomp($prev, '0', 6) === 0) {
            $pct = bccomp($cur, '0', 6) === 0 ? 0.0 : null;
            $trend = $pct === null ? 'new' : 'flat';
        } else {
            $abs = ltrim($prev, '-');
            $pct = round((float) bcdiv(bcmul($delta, '100', 6), $abs, 6), 1);
            $trend = $pct > 0 ? 'up' : ($pct < 0 ? 'down' : 'flat');
        }
        return [
            'current' => (float) $cur,
            'previous' => (float) $prev,
            'delta' => round((float) $delta, 2),
            'change' => $pct,
            'changePercent' => $pct,
            'trend' => $trend,
        ];
    }

    /**
     * A KPI / metric card: label, value, comparison and display hints.
     * @return array<string, mixed>
     */
    public static function metric(string $label, string|int|float $current, string|int|float|null $previous, string $format, string $hint, bool $invert = false): array
    {
        $c = self::of($current, $previous);
        $out = [
            'label' => $label,
            'value' => self::value($c['current'], $format),
            'previous' => $c['previous'] === null ? null : self::value($c['previous'], $format),
            'change' => $c['change'],
            'changePercent' => $c['changePercent'],
            'delta' => $c['delta'],
            'trend' => $c['trend'],
            'format' => $format,
            'hint' => $hint,
        ];
        if ($invert) {
            $out['invert'] = true;
        }
        return $out;
    }

    /** a ÷ b × 100, rounded to one decimal; 0 when b is 0 (never NaN). */
    public static function pct(string|int|float $a, string|int|float $b): float
    {
        $den = self::dec($b);
        if (bccomp($den, '0', 6) === 0) {
            return 0.0;
        }
        return round((float) bcdiv(bcmul(self::dec($a), '100', 6), $den, 6), 1);
    }

    /** Decimal string for numbers coming from SQL (DECIMAL strings, ints) or PHP. */
    public static function dec(string|int|float|null $v): string
    {
        if ($v === null || $v === '') {
            return '0';
        }
        if (is_float($v)) {
            return number_format($v, 6, '.', '');
        }
        $s = trim((string) $v);
        return preg_match('/^-?\d+(\.\d+)?$/', $s) ? $s : '0';
    }

    private static function value(float $v, string $format): float|int
    {
        return match ($format) {
            'number', 'points' => (int) round($v),
            'percent' => round($v, 1),
            default => round($v, 2),
        };
    }
}
