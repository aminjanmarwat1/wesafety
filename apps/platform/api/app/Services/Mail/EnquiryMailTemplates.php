<?php

declare(strict_types=1);

namespace App\Services\Mail;

use App\Core\Config;
use App\Services\Enquiries\EnquirySettings;

/**
 * Stage 1.3.11: the website-enquiry emails, with wording taken from config/enquiry_mail.php (editable without code
 * changes) in the market's language (en | vi) and the market's local time. MailTemplates lays them out with the
 * platform's usual email frame and escapes every value.
 *
 * Only platform data goes into these emails (enquiry and lead numbers, type, office, currency, time, staff names).
 * The visitor's own text (name, contact details, organisation, message, course) is never used: it stays in the
 * platform behind its permission checks, and visitor text in staff emails could also be used for phishing.
 *
 * Rendering never fails: a missing or broken template falls back to built-in English wording, so a configuration
 * mistake cannot stop the mail worker (EnquiryMailTemplates::problems() reports it for the tests and checks).
 */
final class EnquiryMailTemplates
{
    public const TEMPLATES = ['enquiry_received', 'enquiry_assigned', 'enquiry_linked', 'enquiry_closed', 'enquiry_reopened'];
    public const LANGUAGES = ['en', 'vi'];
    public const PLACEHOLDERS = ['name', 'number', 'type', 'market', 'currency', 'received', 'lead', 'actor', 'platform'];
    private const LABEL_KEYS = ['enquiry', 'type', 'market', 'currency', 'received', 'lead', 'actor'];
    private const PARTS = ['subject', 'heading', 'lines', 'details', 'button', 'note'];

    /** Built-in English wording, used only when config/enquiry_mail.php lacks a template. */
    private const FALLBACK = [
        'enquiry_received' => ['subject' => 'New website enquiry {number}', 'heading' => 'New website enquiry',
            'lines' => ['A new website enquiry is waiting to be assigned.'], 'details' => ['enquiry', 'type', 'market', 'received'], 'button' => 'Open the enquiry', 'note' => null],
        'enquiry_assigned' => ['subject' => 'Website enquiry {number} assigned to you', 'heading' => 'A website enquiry was assigned to you',
            'lines' => ['Website enquiry {number} is now your CRM lead {lead}.'], 'details' => ['lead', 'enquiry', 'type', 'market'], 'button' => 'Open the lead', 'note' => null],
        'enquiry_linked' => ['subject' => 'Website enquiry {number} added to your lead {lead}', 'heading' => 'A website enquiry was added to your lead',
            'lines' => ['Website enquiry {number} was linked to your CRM lead {lead}.'], 'details' => ['lead', 'enquiry', 'type', 'market'], 'button' => 'Open the lead', 'note' => null],
        'enquiry_closed' => ['subject' => 'Website enquiry {number} was closed', 'heading' => 'Website enquiry closed',
            'lines' => ['{actor} closed website enquiry {number}.'], 'details' => ['enquiry', 'type', 'market'], 'button' => 'Open the enquiry', 'note' => null],
        'enquiry_reopened' => ['subject' => 'Website enquiry {number} was reopened', 'heading' => 'Website enquiry reopened',
            'lines' => ['{actor} reopened website enquiry {number}. It is waiting to be assigned again.'], 'details' => ['enquiry', 'type', 'market'], 'button' => 'Open the enquiry', 'note' => null],
    ];
    private const FALLBACK_LABELS = ['enquiry' => 'Enquiry', 'type' => 'Type', 'market' => 'TST office', 'currency' => 'Currency',
        'received' => 'Received', 'lead' => 'CRM lead', 'actor' => 'By'];

    /** The email language for a market's enquiries (config enquiries.markets.*.email_language; English otherwise). */
    public static function language(string $market): string
    {
        $lang = (string) (EnquirySettings::markets()[$market]['email_language'] ?? 'en');
        return in_array($lang, self::LANGUAGES, true) ? $lang : 'en';
    }

    /**
     * @param array<string, mixed> $p name, number, type, market, currency, receivedAt (UTC Y-m-d H:i:s), lead, actor, path
     * @return array{subject: string, heading: string, lines: list<string>, button: ?array{0: string, 1: string}, note: ?string, lang: string, frame: array<string, string>}
     */
    public static function compose(string $template, array $p): array
    {
        $market = (string) ($p['market'] ?? '');
        $lang = self::language($market);
        $set = self::languageSet($lang);
        $t = self::template($set, $template, $market);
        $types = (array) ($set['types'] ?? []);
        $markets = (array) ($set['markets'] ?? []);
        $values = [
            'name' => self::value($p['name'] ?? ''),
            'number' => self::value($p['number'] ?? ''),
            'type' => self::value($types[$p['type'] ?? ''] ?? EnquirySettings::TYPES[$p['type'] ?? ''] ?? ($p['type'] ?? '')),
            'market' => self::value($markets[$market] ?? EnquirySettings::marketLabel($market)),
            'currency' => self::value($p['currency'] ?? ''),
            'received' => self::received((string) ($p['receivedAt'] ?? ''), $market, $set),
            'lead' => self::value($p['lead'] ?? ''),
            'actor' => self::value($p['actor'] ?? '') !== '' ? self::value($p['actor']) : 'TST',
            'platform' => self::value(Config::get('app.identity.platform_name') ?: 'TST Partner Education Platform'),
        ];
        $fill = static fn (string $s): string => strtr($s, array_combine(array_map(static fn ($k) => '{' . $k . '}', array_keys($values)), array_values($values)));

        $lines = [];
        if ($values['name'] !== '') {
            $lines[] = $fill((string) ($set['greeting'] ?? 'Hello {name},'));
        }
        foreach ((array) $t['lines'] as $line) {
            $lines[] = $fill((string) $line);
        }
        $labels = (array) ($set['labels'] ?? []) + self::FALLBACK_LABELS;
        $rows = [];
        foreach ((array) $t['details'] as $key) {
            $value = $values[$key === 'enquiry' ? 'number' : $key] ?? '';
            if (in_array($key, self::LABEL_KEYS, true) && $value !== '') {
                $rows[] = $labels[$key] . ': ' . $value;
            }
        }
        if ($rows) {
            $lines[] = implode("\n", $rows);
        }
        $path = (string) ($p['path'] ?? '');
        return [
            'subject' => $fill((string) $t['subject']),
            'heading' => $fill((string) $t['heading']),
            'lines' => $lines,
            'button' => $path !== '' && (string) ($t['button'] ?? '') !== '' ? [$fill((string) $t['button']), MailTemplates::url($path)] : null,
            'note' => ($t['note'] ?? null) !== null && (string) $t['note'] !== '' ? $fill((string) $t['note']) : null,
            'lang' => $lang,
            'frame' => array_map('strval', (array) ($set['frame'] ?? [])),
        ];
    }

    /**
     * What is wrong with config/enquiry_mail.php (empty when nothing): missing templates or parts, unknown
     * placeholders, unknown detail rows, or a market language that has no wording.
     * @return list<string>
     */
    public static function problems(): array
    {
        $out = [];
        $languages = (array) Config::get('enquiry_mail.languages', []);
        foreach (self::LANGUAGES as $lang) {
            $set = $languages[$lang] ?? null;
            if (!is_array($set)) {
                $out[] = "{$lang}: language missing";
                continue;
            }
            foreach (array_keys(EnquirySettings::TYPES) as $type) {
                if (!is_string($set['types'][$type] ?? null) || $set['types'][$type] === '') {
                    $out[] = "{$lang}: type label {$type} missing";
                }
            }
            foreach (array_keys(EnquirySettings::markets()) as $market) {
                if (!is_string($set['markets'][$market] ?? null) || !is_string($set['time_zones'][$market] ?? null)) {
                    $out[] = "{$lang}: market {$market} label or time zone missing";
                }
            }
            foreach (self::LABEL_KEYS as $key) {
                if (!is_string($set['labels'][$key] ?? null)) {
                    $out[] = "{$lang}: label {$key} missing";
                }
            }
            $texts = [(string) ($set['greeting'] ?? '')];
            foreach (self::TEMPLATES as $name) {
                $t = $set['templates'][$name] ?? null;
                if (!is_array($t)) {
                    $out[] = "{$lang}: template {$name} missing";
                    continue;
                }
                foreach (['subject', 'heading', 'button'] as $part) {
                    if (!is_string($t[$part] ?? null) || trim($t[$part]) === '') {
                        $out[] = "{$lang}: {$name}.{$part} missing";
                    }
                }
                if (!is_array($t['lines'] ?? null) || !$t['lines'] || !array_is_list($t['lines'])) {
                    $out[] = "{$lang}: {$name}.lines must be a list of sentences";
                }
                foreach ((array) ($t['details'] ?? []) as $key) {
                    if (!in_array($key, self::LABEL_KEYS, true)) {
                        $out[] = "{$lang}: {$name}.details has unknown row {$key}";
                    }
                }
                array_push($texts, (string) ($t['subject'] ?? ''), (string) ($t['heading'] ?? ''), (string) ($t['button'] ?? ''), (string) ($t['note'] ?? ''), ...array_map('strval', (array) ($t['lines'] ?? [])));
            }
            foreach ($texts as $text) {
                preg_match_all('/\{([a-z_]+)\}/', $text, $m);
                foreach (array_diff($m[1], self::PLACEHOLDERS) as $unknown) {
                    $out[] = "{$lang}: unknown placeholder {{$unknown}}";
                }
            }
        }
        foreach (EnquirySettings::markets() as $market => $m) {
            if (!in_array((string) ($m['email_language'] ?? 'en'), self::LANGUAGES, true)) {
                $out[] = "market {$market}: email language must be one of " . implode(', ', self::LANGUAGES);
            }
            if (!in_array((string) ($m['timezone'] ?? ''), \DateTimeZone::listIdentifiers(), true)) {
                $out[] = "market {$market}: time zone missing or invalid";
            }
        }
        return array_values(array_unique($out));
    }

    /** @return array<string, mixed> */
    private static function languageSet(string $lang): array
    {
        $set = Config::get("enquiry_mail.languages.{$lang}");
        if (!is_array($set)) {
            $set = Config::get('enquiry_mail.languages.en');
        }
        return is_array($set) ? $set : [];
    }

    /** The template for this language and market (market overrides merged in), else the built-in English one. */
    private static function template(array $set, string $template, string $market): array
    {
        if (!isset(self::FALLBACK[$template])) {
            throw new \InvalidArgumentException("Unknown enquiry email template {$template}.");
        }
        $t = $set['templates'][$template] ?? null;
        $override = Config::get("enquiry_mail.overrides.{$market}.templates.{$template}");
        if (is_array($t) && is_array($override)) {
            $t = array_replace($t, array_intersect_key($override, array_flip(self::PARTS)));
        }
        $valid = is_array($t) && is_string($t['subject'] ?? null) && is_string($t['heading'] ?? null)
            && is_array($t['lines'] ?? null) && is_array($t['details'] ?? []);
        return $valid ? $t + ['details' => [], 'button' => null, 'note' => null] : self::FALLBACK[$template];
    }

    /** "21 Dec 2026, 14:05 (Vietnam time)" in the market's own time zone. */
    private static function received(string $utc, string $market, array $set): string
    {
        if ($utc === '') {
            return '';
        }
        try {
            $zone = new \DateTimeZone((string) (EnquirySettings::markets()[$market]['timezone'] ?? 'UTC'));
        } catch (\Throwable) {
            $zone = new \DateTimeZone('UTC');
        }
        try {
            $at = (new \DateTimeImmutable($utc, new \DateTimeZone('UTC')))->setTimezone($zone);
        } catch (\Throwable) {
            return '';
        }
        $label = (string) ($set['time_zones'][$market] ?? $zone->getName());
        return $at->format((string) ($set['date_format'] ?? 'j M Y, H:i')) . ($label !== '' ? " ({$label})" : '');
    }

    private static function value(mixed $v): string
    {
        return mb_substr(trim((string) preg_replace('/[\r\n\t]+/u', ' ', (string) $v)), 0, 120);
    }
}
