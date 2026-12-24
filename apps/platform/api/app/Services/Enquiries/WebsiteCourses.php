<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Money;
use App\Services\ActivityLogger;
use App\Services\AuthService;

/**
 * Stage 1.3.12 — website courses in the enquiry workflow (docs/architecture/PHASE_1_3_12_IMPLEMENTATION_REPORT.md).
 *
 *  - The website catalogue (config/website_courses.json, generated from the website by
 *    apps/website/build-course-catalogue.cjs): every course a website enquiry form can name, its English and
 *    Vietnamese titles, how the website registers it, and the fees the website PUBLISHES (USD / VND by format).
 *  - Recognition: an enquiry's course is recognised from the form's course reference, else from its exact English or
 *    Vietnamese title. Anything else is "not recognised": the typed name is kept, as before (safe fallback).
 *  - Classification of course enquiries: 'interest' (course-interest form), 'registration' (course dialog and the
 *    website publishes a fee for that format and currency), 'quotation' (course dialog without a published fee —
 *    always the case in PKR, which has no published fees).
 *  - The Super Admin's links from website courses to EXISTING platform courses (website_course_map). Nothing is
 *    pre-filled; a course can only be linked to a course that exists in this platform's catalogue. Assignment gives
 *    the new CRM lead that platform course only while it is active; otherwise the lead has no course and its notes
 *    carry the website course name.
 * No price is ever invented: fees shown are the website's published ones, PKR is quotation only, and the CRM lead's
 * expected value stays 0 (the platform's lead value is in PKR, so a website fee in another currency is never copied).
 */
final class WebsiteCourses
{
    /** A website course reference: "global-…" (global catalogue) or "training:…" (TST training catalogue). */
    public const REF = '/^(?:global-[a-z0-9][a-z0-9-]{0,60}|training:[a-z0-9][a-z0-9-]{0,60})$/';

    public const REQUESTS = [
        'interest' => 'Course interest',
        'registration' => 'Registration at a published fee',
        'quotation' => 'Quotation request',
    ];

    public const REGISTRATION = [
        'dialog' => 'Website course registration form (sends a registration / quotation enquiry)',
        'nebosh_page' => 'Separate NEBOSH registration page (tst.edu.vn learner system)',
        'none' => 'No online registration on the website',
    ];

    /** @var array<string, array<string, mixed>>|null */
    private static ?array $byRef = null;
    /** @var array<string, string>|null normalised title => ref (ambiguous titles left out) */
    private static ?array $byTitle = null;

    /** For tests: forget the loaded catalogue (Config may have been replaced). */
    public static function reset(): void
    {
        self::$byRef = null;
        self::$byTitle = null;
    }

    /** @return array<string, array<string, mixed>> the website catalogue by ref */
    public static function catalogue(): array
    {
        if (self::$byRef === null) {
            self::$byRef = [];
            self::$byTitle = [];
            $ambiguous = [];
            foreach ((array) Config::get('website_courses.courses', []) as $c) {
                if (!is_array($c) || !is_string($c['ref'] ?? null) || !preg_match(self::REF, $c['ref']) || isset(self::$byRef[$c['ref']])) {
                    continue;
                }
                self::$byRef[$c['ref']] = $c;
                foreach ([$c['title'] ?? null, $c['titleVi'] ?? null] as $t) {
                    $k = is_string($t) ? self::key($t) : '';
                    if ($k === '') {
                        continue;
                    }
                    if (isset(self::$byTitle[$k]) && self::$byTitle[$k] !== $c['ref']) {
                        $ambiguous[$k] = true;
                    }
                    self::$byTitle[$k] = $c['ref'];
                }
            }
            // A title shared by two courses never decides which one was meant.
            self::$byTitle = array_diff_key(self::$byTitle, $ambiguous);
        }
        return self::$byRef;
    }

    /** @return array<string, mixed>|null */
    public static function find(?string $ref): ?array
    {
        return $ref !== null && $ref !== '' ? (self::catalogue()[$ref] ?? null) : null;
    }

    /**
     * The website course an enquiry names: its course reference when the catalogue knows it, else the exact English or
     * Vietnamese title (ignoring case, spacing and ® / ™ marks). Null = not recognised (the typed name is kept).
     */
    public static function resolve(?string $ref, ?string $title): ?string
    {
        $catalogue = self::catalogue();
        if ($ref !== null && isset($catalogue[$ref])) {
            return $ref;
        }
        $k = $title !== null ? self::key($title) : '';
        return $k !== '' ? (self::$byTitle[$k] ?? null) : null;
    }

    /** What a course enquiry asks for (null for other enquiry types). */
    public static function requestFor(string $type, ?string $ref, string $currency, ?array $details): ?string
    {
        return match ($type) {
            'course_interest' => 'interest',
            'quotation' => self::publishedFee($ref, is_string($details['format'] ?? null) ? $details['format'] : null, $currency) !== null ? 'registration' : 'quotation',
            default => null,
        };
    }

    /**
     * The fee the website publishes for this course, learning format and currency: {amount, currency, format}, or null
     * when it publishes none (PKR never; a 0 / missing fee is "not published"). Never estimated or converted.
     *
     * @return array{amount: string, currency: string, format: string}|null
     */
    public static function publishedFee(?string $ref, ?string $format, string $currency): ?array
    {
        $c = self::find($ref);
        if ($c === null || $currency === 'PKR' || !in_array($currency, ['USD', 'VND'], true) || !empty($c['quotationOnly'])) {
            return null;
        }
        $mode = self::mode($format);
        $amount = $mode !== null ? ($c['prices'][$mode][$currency] ?? null) : null;
        if ((!is_int($amount) && !is_float($amount)) || $amount <= 0) {
            return null;
        }
        return ['amount' => Money::of((string) $amount), 'currency' => $currency, 'format' => $mode];
    }

    /** The fee key for a learning format as the course dialog stores it ("Blended learning + onsite practical" → eLearning). */
    private static function mode(?string $format): ?string
    {
        if ($format === null || trim($format) === '') {
            return null;
        }
        $format = trim($format);
        $labels = (array) Config::get('website_courses.formatLabels', []);
        return is_string($labels[$format] ?? null) ? $labels[$format] : $format;
    }

    /** @return array{id: int, code: string, title: string, status: string}|null the platform course a website course is linked to */
    public static function platformCourse(?string $ref): ?array
    {
        if ($ref === null || $ref === '') {
            return null;
        }
        $c = DB::first('SELECT c.id, c.code, c.title, c.status FROM website_course_map m JOIN courses c ON c.id = m.course_id WHERE m.website_ref = ?', [$ref]);
        return $c ? ['id' => (int) $c['id'], 'code' => (string) $c['code'], 'title' => (string) $c['title'], 'status' => (string) $c['status']] : null;
    }

    /**
     * Staff view of an enquiry's course (enquiry details, CRM lead). `$platform` is the linked platform course (or null).
     * @param array<string, mixed> $row website_enquiries row
     * @return array<string, mixed>|null null when the enquiry names no course
     */
    public static function present(array $row, ?array $platform): ?array
    {
        $ref = $row['website_course_ref'] ?? null;
        $typed = $row['course_interest'] ?? null;
        $request = $row['course_request'] ?? null;
        if ($ref === null && ($typed === null || $typed === '') && $request === null) {
            return null;
        }
        $c = self::find($ref);
        $details = is_string($row['details'] ?? null) ? (json_decode($row['details'], true) ?: []) : (is_array($row['details'] ?? null) ? $row['details'] : []);
        $format = is_string($details['format'] ?? null) ? $details['format'] : null;
        $currency = (string) ($row['currency'] ?? '');
        $fee = $request === 'interest' ? null : self::publishedFee($ref, $format, $currency);
        $fees = [];
        foreach ((array) ($c['prices'] ?? []) as $mode => $byCurrency) {
            foreach ((array) $byCurrency as $cur => $amount) {
                $fees[] = ['format' => (string) $mode, 'currency' => (string) $cur, 'amount' => Money::of((string) $amount)];
            }
        }
        $active = $platform !== null && $platform['status'] === 'active';
        return [
            'recognised' => $c !== null,
            'ref' => $c !== null ? $ref : null,
            'title' => $c !== null ? (string) $c['title'] : ($typed !== null && $typed !== '' ? (string) $typed : null),
            'titleVi' => $c['titleVi'] ?? null,
            'asWritten' => $typed !== null && $typed !== '' ? (string) $typed : null,
            'catalogue' => $c['catalogue'] ?? null,
            'provider' => $c['provider'] ?? null,
            'code' => $c['code'] ?? null,
            'registration' => $c['registration'] ?? null,
            'registrationLabel' => isset($c['registration']) ? (self::REGISTRATION[$c['registration']] ?? null) : null,
            'request' => $request,
            'requestLabel' => $request !== null ? (self::REQUESTS[$request] ?? null) : null,
            'format' => $format,
            'currency' => $currency,
            'publishedFee' => $fee,
            'publishedFees' => $fees,
            'feeNote' => self::feeNote($c, $request, $currency, $fee),
            'platformCourse' => $platform,
            'link' => $c === null ? 'unrecognised' : ($platform === null ? 'not_linked' : ($active ? 'linked' : 'inactive')),
        ];
    }

    /** One plain sentence about the price, never an invented one. */
    private static function feeNote(?array $c, ?string $request, string $currency, ?array $fee): string
    {
        if ($c === null) {
            return 'Course not recognised in the website catalogue: no published fee is shown. TST prepares a quotation.';
        }
        if ($currency === 'PKR') {
            return 'PKR fees are not published: TST prepares a quotation in PKR.';
        }
        if ($fee !== null) {
            return "The website lists {$fee['currency']} " . self::amount($fee['amount'], $fee['currency']) . " for {$fee['format']}. Final amount, taxes and invoice details are confirmed by TST.";
        }
        if ($request === 'interest') {
            return empty($c['prices']) ? 'The website publishes no fee for this course.' : 'Published website fees are listed for reference.';
        }
        return "The website publishes no {$currency} fee for this course and format: TST prepares a quotation.";
    }

    public static function amount(string $amount, string $currency): string
    {
        return $currency === 'VND' ? number_format((float) $amount, 0, '.', ',') : number_format((float) $amount, 2, '.', ',');
    }

    /** Short text for the CRM lead's notes and activity (no contact data). */
    public static function leadLine(array $row, ?array $platform): ?string
    {
        $p = self::present($row, $platform);
        if ($p === null) {
            return null;
        }
        $parts = ['Course: ' . ($p['title'] ?? 'not given')];
        if ($p['recognised'] && $p['asWritten'] !== null && self::key($p['asWritten']) !== self::key((string) $p['title'])) {
            $parts[0] .= " (as written: {$p['asWritten']})";
        }
        $parts[] = $p['recognised'] ? "website course {$p['ref']}" : 'not in the website catalogue';
        if ($p['requestLabel'] !== null) {
            $parts[] = $p['requestLabel'];
        }
        if ($p['format'] !== null) {
            $parts[] = 'format ' . $p['format'];
        }
        $parts[] = $p['publishedFee'] !== null
            ? "published fee {$p['publishedFee']['currency']} " . self::amount($p['publishedFee']['amount'], $p['publishedFee']['currency'])
            : ($p['request'] === 'interest' ? 'fee not requested' : 'no published fee (quotation)');
        if ($p['link'] === 'linked') {
            $parts[] = "platform course {$platform['code']}";
        } elseif ($p['link'] === 'inactive') {
            $parts[] = "linked platform course {$platform['code']} is not active (lead has no course)";
        } else {
            $parts[] = 'not linked to a platform course (lead has no course)';
        }
        return implode(' · ', $parts);
    }

    // ------------------------------------------------------------------ Super Admin: course mapping

    /**
     * GET /api/enquiries/courses — the website catalogue with each course's platform link and enquiry counts, the
     * platform courses it can be linked to, and how many enquiries name a course the catalogue doesn't know.
     */
    public static function mappingIndex(Request $request): array
    {
        $links = [];
        foreach (DB::all('SELECT m.website_ref, m.mapped_at, u.full_name AS mapped_by, c.id, c.code, c.title, c.status
                            FROM website_course_map m LEFT JOIN courses c ON c.id = m.course_id LEFT JOIN users u ON u.id = m.mapped_by') as $m) {
            $links[$m['website_ref']] = $m;
        }
        $counts = [];
        foreach (DB::all("SELECT website_course_ref AS ref, COUNT(*) AS n, SUM(status = 'new') AS open_n FROM website_enquiries
                           WHERE website_course_ref IS NOT NULL GROUP BY website_course_ref") as $r) {
            $counts[$r['ref']] = ['total' => (int) $r['n'], 'open' => (int) $r['open_n']];
        }
        $items = [];
        foreach (self::catalogue() as $ref => $c) {
            $m = $links[$ref] ?? null;
            $platform = $m && $m['id'] !== null ? ['id' => (int) $m['id'], 'code' => (string) $m['code'], 'title' => (string) $m['title'], 'status' => (string) $m['status']] : null;
            $fees = [];
            foreach ((array) ($c['prices'] ?? []) as $mode => $byCurrency) {
                foreach ((array) $byCurrency as $cur => $amount) {
                    $fees[] = ['format' => (string) $mode, 'currency' => (string) $cur, 'amount' => Money::of((string) $amount)];
                }
            }
            $items[] = [
                'ref' => $ref,
                'title' => (string) $c['title'],
                'titleVi' => $c['titleVi'] ?? null,
                'catalogue' => (string) ($c['catalogue'] ?? ''),
                'provider' => $c['provider'] ?? null,
                'code' => $c['code'] ?? null,
                'registration' => $c['registration'] ?? null,
                'formats' => array_values((array) ($c['formats'] ?? [])),
                'publishedFees' => $fees,
                'platformCourse' => $platform,
                'link' => $platform === null ? 'not_linked' : ($platform['status'] === 'active' ? 'linked' : 'inactive'),
                'mappedBy' => $m['mapped_by'] ?? null,
                'mappedAt' => $m ? AuthService::iso($m['mapped_at']) : null,
                'enquiries' => $counts[$ref] ?? ['total' => 0, 'open' => 0],
            ];
        }
        $courses = array_map(static fn (array $c) => ['id' => (int) $c['id'], 'code' => (string) $c['code'], 'title' => (string) $c['title'], 'status' => (string) $c['status']],
            DB::all("SELECT id, code, title, status FROM courses WHERE status <> 'archived' ORDER BY status = 'active' DESC, title, id"));
        $unrecognised = (int) DB::value("SELECT COUNT(*) FROM website_enquiries WHERE enquiry_type IN ('course_interest', 'quotation') AND website_course_ref IS NULL AND anonymised_at IS NULL");
        return [
            'items' => $items,
            'platformCourses' => $courses,
            'summary' => [
                'websiteCourses' => count($items),
                'linked' => count(array_filter($items, static fn (array $i) => $i['link'] === 'linked')),
                'inactive' => count(array_filter($items, static fn (array $i) => $i['link'] === 'inactive')),
                'notLinked' => count(array_filter($items, static fn (array $i) => $i['link'] === 'not_linked')),
                'platformCourses' => count($courses),
                'unrecognisedEnquiries' => $unrecognised,
            ],
            'catalogueVersion' => (int) Config::get('website_courses.version', 0),
        ];
    }

    /** PUT /api/enquiries/courses {ref, courseId: id | null} — link a website course to an existing platform course, or unlink it. */
    public static function updateMapping(Request $request): array
    {
        $ref = $request->str('ref');
        $c = preg_match(self::REF, $ref) ? self::find($ref) : null;
        if ($c === null) {
            throw HttpException::validation(['ref' => 'Choose a course from the website catalogue.']);
        }
        $raw = $request->input('courseId');
        $courseId = null;
        $course = null;
        if ($raw !== null && $raw !== '') {
            if (!(is_int($raw) || (is_string($raw) && ctype_digit($raw))) || (int) $raw < 1) {
                throw HttpException::validation(['courseId' => 'Choose a platform course.']);
            }
            $course = DB::first('SELECT id, code, title, status FROM courses WHERE id = ?', [(int) $raw]);
            if (!$course) {
                throw HttpException::validation(['courseId' => 'That platform course does not exist.']);
            }
            if ($course['status'] === 'archived') {
                throw HttpException::validation(['courseId' => 'Archived courses cannot be linked. Choose an active course.']);
            }
            $courseId = (int) $course['id'];
        }
        DB::transaction(function () use ($request, $ref, $c, $courseId, $course): void {
            $before = DB::first('SELECT m.course_id, c.code FROM website_course_map m LEFT JOIN courses c ON c.id = m.course_id WHERE m.website_ref = ? FOR UPDATE', [$ref]);
            $previous = $before && $before['course_id'] !== null ? (int) $before['course_id'] : null;
            if ($previous === $courseId) {
                return;
            }
            $by = $request->userId() ?: null;
            DB::query('INSERT INTO website_course_map (website_ref, course_id, mapped_by, mapped_at) VALUES (?, ?, ?, ?)
                       ON DUPLICATE KEY UPDATE course_id = VALUES(course_id), mapped_by = VALUES(mapped_by), mapped_at = VALUES(mapped_at)',
                [$ref, $courseId, $by, DB::now()]);
            ActivityLogger::log($request, 'enquiries.course_mapped',
                $courseId !== null ? "Website course {$c['title']} ({$ref}) linked to platform course {$course['code']}" : "Website course {$c['title']} ({$ref}) unlinked",
                $courseId, ['website_course' => $ref, 'course' => $course['code'] ?? null, 'previous' => $before['code'] ?? null], null, 'course');
        });
        $platform = self::platformCourse($ref);
        return ['ref' => $ref, 'platformCourse' => $platform, 'link' => $platform === null ? 'not_linked' : ($platform['status'] === 'active' ? 'linked' : 'inactive')];
    }

    /** Comparison key for titles: lower case, single spaces, without ® ™ © marks. */
    private static function key(string $s): string
    {
        $s = str_replace(['®', '™', '©'], ' ', $s);
        return mb_strtolower(trim((string) preg_replace('/\s+/u', ' ', $s)));
    }
}
