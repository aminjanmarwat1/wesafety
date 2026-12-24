<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;

/**
 * CSV import: the browser sends the file's text plus which column holds which field.
 * The server parses and validates everything; `dryRun: true` returns the preview (nothing
 * is written), `dryRun: false` re-validates and inserts only the valid rows.
 */
final class StudentImportService
{
    public const MAX_BYTES = 1024 * 1024;   // 1 MB
    public const MAX_ROWS = 2000;
    private const TARGETS = ['firstName', 'lastName', 'fullName', 'email', 'phone', 'city', 'country', 'group', 'course'];
    private const DEFAULT_INTAKE = '2026-10';

    public static function run(Request $request): array
    {
        $csv = $request->input('csv');
        $dryRun = $request->input('dryRun', true) !== false;
        if (!is_string($csv) || trim($csv) === '') {
            throw HttpException::validation(['file' => 'Choose a CSV file to import.'], 'Validation failed.');
        }
        if (strlen($csv) > self::MAX_BYTES) {
            throw HttpException::validation(['file' => 'The file is larger than 1 MB. Split it into smaller files.'], 'Validation failed.');
        }
        if (!mb_check_encoding($csv, 'UTF-8') || str_contains($csv, "\0")) {
            throw HttpException::validation(['file' => 'The file must be a UTF-8 text CSV.'], 'Validation failed.');
        }

        $rows = self::parse($csv);
        if (count($rows) < 2) {
            throw HttpException::validation(['file' => 'The file needs a header row and at least one student.'], 'Validation failed.');
        }
        $header = array_map(static fn ($h) => trim((string) $h), array_shift($rows));
        if (count($rows) > self::MAX_ROWS) {
            throw HttpException::validation(['file' => 'Import at most ' . self::MAX_ROWS . ' students at a time.'], 'Validation failed.');
        }
        $mapping = self::mapping($request->input('mapping'), count($header));

        $defaultGroup = $request->str('defaultGroupId') ?: null;
        if ($defaultGroup && !DB::value('SELECT 1 FROM student_groups WHERE code = ? AND deleted_at IS NULL', [$defaultGroup])) {
            throw HttpException::validation(['defaultGroupId' => 'Choose an existing group.'], 'Validation failed.');
        }
        $groups = DB::all('SELECT code, name FROM student_groups WHERE deleted_at IS NULL');
        $courses = DB::all("SELECT code, title, short_title FROM courses WHERE status = 'active'");

        $seen = [];
        $results = [];
        foreach ($rows as $i => $row) {
            $results[] = self::checkRow($i + 2, $row, count($header), $mapping, $groups, $courses, $defaultGroup, $seen);
        }

        $imported = [];
        if (!$dryRun) {
            $valid = array_filter($results, static fn ($r) => $r['status'] === 'valid');
            if (!$valid) {
                throw HttpException::validation(['file' => 'There are no valid rows to import.'], 'Validation failed.');
            }
            DB::transaction(function () use ($request, $valid, &$imported, &$results): void {
                foreach ($valid as $k => $r) {
                    $id = StudentService::insertStudent($request, $r['input'], 'import', null);
                    $code = (string) DB::value('SELECT student_code FROM students WHERE id = ?', [$id]);
                    $imported[] = $code;
                    $results[$k]['status'] = 'imported';
                    $results[$k]['studentId'] = $code;
                }
                ActivityLogger::log($request, 'students.imported', 'Imported ' . count($valid) . ' student' . (count($valid) === 1 ? '' : 's') . ' from CSV', null, [
                    'imported' => count($valid),
                    'rows' => count($results),
                ]);
            });
        }

        $count = static fn (string $s) => count(array_filter($results, static fn ($r) => $r['status'] === $s));
        return [
            'dryRun' => $dryRun,
            'summary' => [
                'total' => count($results),
                'valid' => $count('valid') + $count('imported'),
                'invalid' => $count('invalid'),
                'duplicates' => $count('duplicate'),
                'imported' => count($imported),
            ],
            'ignoredColumns' => array_values(array_diff_key($header, array_flip(array_values($mapping)))),
            'rows' => array_map(static function ($r) {
                unset($r['input']);
                return $r;
            }, $results),
        ];
    }

    /** RFC 4180 parsing via fgetcsv (quoted fields, escaped quotes, CRLF/LF, BOM). @return list<list<string>> */
    private static function parse(string $csv): array
    {
        $csv = preg_replace('/^\xEF\xBB\xBF/', '', $csv) ?? $csv;
        $fh = fopen('php://temp', 'r+');
        fwrite($fh, $csv);
        rewind($fh);
        $rows = [];
        while (($row = fgetcsv($fh, 0, ',', '"', '')) !== false) {
            if ($row === [null] || implode('', array_map('trim', array_map('strval', $row))) === '') {
                continue; // blank line
            }
            $rows[] = array_map('strval', $row);
            if (count($rows) > self::MAX_ROWS + 1) {
                break;
            }
        }
        fclose($fh);
        return $rows;
    }

    /** @return array<string, int> target => column index */
    private static function mapping(mixed $raw, int $columns): array
    {
        if (!is_array($raw)) {
            throw HttpException::validation(['mapping' => 'Map the CSV columns to student fields.'], 'Validation failed.');
        }
        $mapping = [];
        foreach ($raw as $target => $index) {
            if (!in_array($target, self::TARGETS, true)) {
                throw HttpException::validation(['mapping' => "Unknown field \"{$target}\"."], 'Validation failed.');
            }
            if ($index === null || (int) $index < 0) {
                continue;
            }
            if (!is_int($index) || $index >= $columns) {
                throw HttpException::validation(['mapping' => "The column for {$target} doesn't exist in the file."], 'Validation failed.');
            }
            $mapping[$target] = $index;
        }
        if (count(array_unique($mapping)) !== count($mapping)) {
            throw HttpException::validation(['mapping' => 'Each column can only be mapped to one field.'], 'Validation failed.');
        }
        if (!isset($mapping['email'])) {
            throw HttpException::validation(['mapping' => 'Map a column to Email.'], 'Validation failed.');
        }
        if (!isset($mapping['fullName']) && !(isset($mapping['firstName'], $mapping['lastName']))) {
            throw HttpException::validation(['mapping' => 'Map First name and Last name, or map Full name.'], 'Validation failed.');
        }
        return $mapping;
    }

    private static function checkRow(int $line, array $row, int $columns, array $mapping, array $groups, array $courses, ?string $defaultGroup, array &$seen): array
    {
        $cell = static fn (string $k) => isset($mapping[$k])
            ? trim(preg_replace('/[\x00-\x1F\x7F]/u', ' ', (string) ($row[$mapping[$k]] ?? '')) ?? '')
            : '';
        $first = $cell('firstName');
        $last = $cell('lastName');
        if (($first === '' || $last === '') && ($full = $cell('fullName')) !== '') {
            $parts = preg_split('/\s+/', $full) ?: [];
            $first = $first ?: (string) array_shift($parts);
            $last = $last ?: implode(' ', $parts);
        }
        $email = mb_strtolower($cell('email'));
        $groupName = $cell('group');
        $courseName = $cell('course');

        $base = [
            'line' => $line, 'firstName' => $first, 'lastName' => $last, 'email' => $email, 'phone' => $cell('phone'),
            'city' => $cell('city'), 'country' => $cell('country') ?: 'Pakistan', 'group' => null, 'course' => null,
            'status' => 'valid', 'errors' => [], 'warnings' => [],
        ];
        if (count($row) !== $columns) {
            return ['status' => 'invalid', 'errors' => ["Malformed row: expected {$columns} columns, found " . count($row) . '.']] + $base;
        }

        $group = null;
        if ($groupName !== '') {
            foreach ($groups as $g) {
                if (mb_strtolower($g['name']) === mb_strtolower($groupName) || $g['code'] === $groupName) {
                    $group = $g;
                }
            }
            if (!$group) {
                $base['warnings'][] = "Unknown group \"{$groupName}\" — skipped";
            }
        }
        $course = null;
        if ($courseName !== '') {
            foreach ($courses as $c) {
                foreach ([$c['code'], $c['title'], $c['short_title']] as $n) {
                    if ($n !== null && mb_strtolower($n) === mb_strtolower($courseName)) {
                        $course = $c;
                    }
                }
            }
            if (!$course) {
                $base['warnings'][] = "Unknown course \"{$courseName}\" — not enrolled";
            }
        }
        $base['group'] = $group['name'] ?? null;
        $base['course'] = $course ? ($course['short_title'] ?: $course['title']) : null;

        $input = [
            'firstName' => $first, 'lastName' => $last, 'email' => $email, 'phone' => $base['phone'], 'altPhone' => '',
            'dateOfBirth' => '', 'gender' => '', 'nationalId' => '', 'nationality' => '', 'preferredContact' => 'email',
            'address' => ['line1' => '', 'line2' => '', 'city' => $base['city'], 'province' => '', 'postalCode' => '', 'country' => $base['country']],
            'username' => '', 'temporaryPassword' => '', 'status' => 'active', 'studentType' => 'individual',
            'learnerNumber' => '', 'groupId' => $group['code'] ?? $defaultGroup, 'groupProvided' => true,
            'enrollments' => $course ? [['courseId' => $course['code'], 'intake' => self::DEFAULT_INTAKE]] : [],
            'notes' => '', 'photo' => null,
        ];

        $errors = StudentService::validate($input, null, true, false);
        if ($base['phone'] === '') {
            unset($errors['phone']); // phone is optional in imports
        }
        $duplicate = null;
        if ($email !== '' && !isset($errors['email']) && isset($seen[$email])) {
            $duplicate = "Duplicate of line {$seen[$email]} in this file";
        } elseif (isset($errors['email']) && preg_match('/already uses|archived student|Another account/', $errors['email'])) {
            $duplicate = 'Email already registered';
            unset($errors['email']);
        }
        if ($email !== '' && !isset($seen[$email])) {
            $seen[$email] = $line;
        }

        $labels = [
            'firstName' => 'First name', 'lastName' => 'Last name', 'email' => 'Email', 'phone' => 'Phone',
            'address.city' => 'City', 'address.country' => 'Country', 'groupId' => 'Group',
        ];
        foreach ($errors as $field => $message) {
            $base['errors'][] = ($labels[$field] ?? ucfirst($field)) . ': ' . $message;
        }
        if ($base['errors']) {
            $base['status'] = 'invalid';
        } elseif ($duplicate) {
            $base['status'] = 'duplicate';
            $base['errors'][] = $duplicate;
        }
        return $base + ['input' => $input];
    }
}
