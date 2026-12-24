<?php

declare(strict_types=1);

namespace App\Helpers;

/**
 * Decimal-safe money arithmetic for financial records (bcmath strings, 2 decimal places).
 * Never use floats for commission amounts: values from MySQL DECIMAL columns arrive as
 * strings and stay strings until they are presented.
 */
final class Money
{
    private const SCALE = 8;

    /** A DECIMAL column / numeric input → canonical "123.45" (rejects non-numeric input as 0). */
    public static function of(mixed $v): string
    {
        if (is_int($v)) {
            return $v . '.00';
        }
        $s = is_string($v) ? trim($v) : (is_float($v) ? number_format($v, 2, '.', '') : '0');
        if (!preg_match('/^-?\d+(\.\d+)?$/', $s)) {
            return '0.00';
        }
        return self::round($s);
    }

    /** Round half away from zero to 2 decimals. */
    public static function round(string $v): string
    {
        $half = str_starts_with($v, '-') ? '-0.005' : '0.005';
        return bcadd(bcadd($v, $half, self::SCALE), '0', 2);
    }

    public static function add(string $a, string $b): string
    {
        return bcadd($a, $b, 2);
    }

    public static function sub(string $a, string $b): string
    {
        return bcsub($a, $b, 2);
    }

    public static function mul(string $a, string $b): string
    {
        return self::round(bcmul($a, $b, self::SCALE));
    }

    /** a × num ÷ den, rounded once at the end (den must be > 0). */
    public static function ratio(string $a, string $num, string $den): string
    {
        if (self::cmp($den, '0') <= 0) {
            return '0.00';
        }
        return self::round(bcdiv(bcmul($a, $num, self::SCALE), $den, self::SCALE));
    }

    /** basis × percent ÷ 100 */
    public static function percent(string $basis, string $percent): string
    {
        return self::round(bcdiv(bcmul($basis, $percent, self::SCALE), '100', self::SCALE));
    }

    public static function cmp(string $a, string $b): int
    {
        return bccomp($a, $b, 2);
    }

    public static function min(string $a, string $b): string
    {
        return self::cmp($a, $b) <= 0 ? $a : $b;
    }

    public static function max(string $a, string $b): string
    {
        return self::cmp($a, $b) >= 0 ? $a : $b;
    }

    public static function isPositive(string $a): bool
    {
        return self::cmp($a, '0') > 0;
    }

    /** For JSON output only. */
    public static function out(mixed $v): float
    {
        return (float) self::of($v);
    }
}
