<?php

declare(strict_types=1);

namespace App\Helpers;

use App\Core\Config;

/** Small field validators that return a message or null. Rules match the React forms. */
final class Validator
{
    public static function email(string $v): ?string
    {
        if ($v === '') {
            return 'Email is required.';
        }
        if (mb_strlen($v) > 190 || !filter_var($v, FILTER_VALIDATE_EMAIL)) {
            return 'Enter a valid email address.';
        }
        return null;
    }

    public static function name(string $v): ?string
    {
        if ($v === '') {
            return 'Full name is required.';
        }
        if (mb_strlen($v) < 3) {
            return "Enter the member's full name.";
        }
        if (mb_strlen($v) > 60) {
            return 'Keep the name under 60 characters.';
        }
        return null;
    }

    public static function phone(string $v): ?string
    {
        if ($v === '') {
            return 'Phone number is required.';
        }
        $digits = strlen((string) preg_replace('/\D/', '', $v));
        if (!preg_match('/^\+?[\d\s()-]+$/', $v) || $digits < 10 || $digits > 15) {
            return 'Enter a valid phone number, e.g. +92 300 1234567.';
        }
        return null;
    }

    public static function username(string $v): ?string
    {
        if ($v === '') {
            return 'Username is required.';
        }
        if (!preg_match('/^[a-z0-9._]{3,30}$/', $v)) {
            return 'Use 3–30 lowercase letters, numbers, dots or underscores.';
        }
        return null;
    }

    /** The password policy from config/app.php (also served to React). @return array<string, int|bool> */
    public static function passwordPolicy(): array
    {
        $p = (array) Config::get('app.password');
        return [
            'minLength' => (int) $p['min_length'],
            'maxLength' => (int) $p['max_length'],
            'requireUpper' => (bool) $p['require_upper'],
            'requireLower' => (bool) $p['require_lower'],
            'requireNumber' => (bool) $p['require_number'],
            'requireSymbol' => (bool) $p['require_symbol'],
        ];
    }

    /** Checks a new password against the policy; $emptyMessage is used when it's blank. */
    public static function password(string $v, string $emptyMessage = 'Set a temporary password.'): ?string
    {
        $p = self::passwordPolicy();
        if ($v === '') {
            return $emptyMessage;
        }
        if (strlen($v) > $p['maxLength']) {
            return "Keep the password under {$p['maxLength']} characters.";
        }
        $missing = array_keys(array_filter([
            "at least {$p['minLength']} characters" => strlen($v) < $p['minLength'],
            'an upper-case letter' => $p['requireUpper'] && !preg_match('/[A-Z]/', $v),
            'a lower-case letter' => $p['requireLower'] && !preg_match('/[a-z]/', $v),
            'a number' => $p['requireNumber'] && !preg_match('/\d/', $v),
            'a symbol' => $p['requireSymbol'] && !preg_match('/[^A-Za-z0-9]/', $v),
        ]));
        return $missing ? 'The password needs ' . implode(', ', $missing) . '.' : null;
    }
}
