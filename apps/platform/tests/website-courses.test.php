<?php
declare(strict_types=1);

// Stage 1.3.12 unit checks: website course recognition, classification of course enquiries (interest / registration /
// quotation), published fees by market currency (never invented; PKR always quotation), the course view for staff and
// the CRM note, and the validator's course_ref rule. Runs the real classes against the REAL generated catalogue
// (api/config/website_courses.json) and a small stub catalogue, with a stub Config; no bootstrap, .env, DB or network.
namespace App\Core {
    final class Config {
        /** @var array<string, mixed> */
        public static array $values = [];
        public static function get(string $key, mixed $default = null): mixed {
            $v = self::$values;
            foreach (explode('.', $key) as $part) {
                if (!is_array($v) || !array_key_exists($part, $v)) return $default;
                $v = $v[$part];
            }
            return $v;
        }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            $path = dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
            if (is_file($path)) require $path;
        }
    });
    use App\Core\Config;
    use App\Services\Enquiries\EnquiryValidator;
    use App\Services\Enquiries\WebsiteCourses as W;

    $pass = 0;
    $fails = 0;
    $check = static function (string $name, bool $ok, string $detail = '') use (&$pass, &$fails): void {
        echo ($ok ? 'PASS ' : 'FAIL ') . $name . ($ok || $detail === '' ? '' : "  -> {$detail}") . "\n";
        $ok ? $pass++ : $fails++;
    };

    // ------------------------------------------------------------ the real catalogue
    $real = require dirname(__DIR__) . '/api/config/website_courses.php';
    Config::$values = ['website_courses' => $real];
    W::reset();
    $cat = W::catalogue();
    $raw = $real['courses'] ?? [];
    $check('catalogue: config loader returns the generated file', ($real['version'] ?? 0) === 1 && count($raw) === 91, 'courses ' . count($raw));
    $check('catalogue: all 91 website courses load (every ref matches the REF rule, none dropped)', count($cat) === 91, 'loaded ' . count($cat));
    $check('catalogue: 32 training + 59 global courses',
        count(array_filter($cat, static fn ($c) => $c['catalogue'] === 'training')) === 32 && count(array_filter($cat, static fn ($c) => $c['catalogue'] === 'global')) === 59);
    $priced = array_filter($cat, static fn ($c) => !empty($c['prices']));
    $check('catalogue: 38 courses have a published fee', count($priced) === 38, (string) count($priced));
    $amounts = [];
    foreach ($cat as $c) {
        foreach ((array) ($c['prices'] ?? []) as $mode => $byCur) {
            foreach ((array) $byCur as $cur => $amount) {
                $amounts[] = [$c['ref'], $mode, $cur, $amount];
            }
        }
    }
    $check('catalogue: every published fee is a positive number (no 0 / placeholder fee kept)',
        $amounts !== [] && !array_filter($amounts, static fn ($a) => !(is_int($a[3]) || is_float($a[3])) || $a[3] <= 0));
    $check('catalogue: published fees are USD or VND only (no PKR fee exists to publish)',
        !array_filter($amounts, static fn ($a) => !in_array($a[2], ['USD', 'VND'], true)));
    $titles = array_map(static fn ($c) => mb_strtolower($c['title']), $cat);
    $check('catalogue: English titles are unique', count(array_unique($titles)) === count($titles));
    $check('catalogue: registration paths are known values', !array_filter($cat, static fn ($c) => !isset(W::REGISTRATION[$c['registration'] ?? ''])));
    $check('catalogue: every NEBOSH course registers on the NEBOSH page (tst.edu.vn)',
        !array_filter($cat, static fn ($c) => ($c['provider'] ?? '') === 'NEBOSH' && $c['registration'] !== 'nebosh_page'));
    $check('catalogue: no course id is a platform id (website refs only)', !array_filter(array_keys($cat), static fn ($r) => ctype_digit((string) $r)));

    // Recognition
    $check('resolve: a known ref', W::resolve('global-20', null) === 'global-20');
    $check('resolve: a known training ref', W::resolve('training:bbs', null) === 'training:bbs');
    $check('resolve: unknown ref + known title → the title decides', W::resolve('global-99999', 'IOSH Managing safely') === 'global-20');
    $check('resolve: the ref wins over a different title', W::resolve('global-20', 'GWO Sea Survival') === 'global-20');
    $check('resolve: exact English title, ignoring case and spacing', W::resolve(null, "  iosh   MANAGING safely ") === 'global-20');
    $check('resolve: ® / ™ marks ignored', W::resolve(null, 'Certificate in Behavior Based Safety (BBS)') === 'training:bbs');
    $check('resolve: Vietnamese title (as on Vietnamese pages)', W::resolve(null, 'GWO Huấn luyện sinh tồn trên biển') === 'global-57');
    $check('resolve: a partial / similar name is NOT guessed', W::resolve(null, 'IOSH Managing') === null && W::resolve(null, 'Managing safely') === null);
    $check('resolve: unknown course → not recognised (null)', W::resolve(null, 'Underwater basket weaving') === null && W::resolve(null, null) === null && W::resolve('', '') === null);

    // Classification and published fees
    $check('classify: course-interest form → interest (any market)',
        W::requestFor('course_interest', 'global-20', 'VND', ['format' => 'Classroom']) === 'interest' && W::requestFor('course_interest', null, 'PKR', null) === 'interest');
    $check('classify: dialog, USD, published Classroom fee → registration', W::requestFor('quotation', 'global-20', 'USD', ['format' => 'Classroom']) === 'registration');
    $check('classify: dialog, PKR → quotation (no PKR fees are published)', W::requestFor('quotation', 'global-20', 'PKR', ['format' => 'Classroom']) === 'quotation');
    $check('classify: dialog, VND, no VND fee published → quotation', W::requestFor('quotation', 'global-20', 'VND', ['format' => 'Classroom']) === 'quotation');
    $check('classify: dialog, course without published fees → quotation', W::requestFor('quotation', 'global-116', 'USD', ['format' => 'Classroom']) === 'quotation');
    $check('classify: dialog, training course without a fee for that format → quotation', W::requestFor('quotation', 'training:bbs', 'USD', ['format' => 'eLearning']) === 'quotation');
    $check('classify: dialog, unrecognised course → quotation', W::requestFor('quotation', null, 'USD', ['format' => 'Classroom']) === 'quotation');
    $check('classify: dialog without a format → quotation (no fee can be matched)', W::requestFor('quotation', 'global-20', 'USD', null) === 'quotation');
    $check('classify: other enquiry types → null', W::requestFor('contact', 'global-20', 'USD', null) === null && W::requestFor('callback', null, 'VND', null) === null);
    $fee = W::publishedFee('global-20', 'Classroom', 'USD');
    $check('published fee: exactly the website value (USD 590.00 Classroom)', $fee === ['amount' => '590.00', 'currency' => 'USD', 'format' => 'Classroom'], json_encode($fee));
    $check('published fee: eLearning value for the same course', (W::publishedFee('global-20', 'eLearning', 'USD')['amount'] ?? null) === '312.00');
    $check('published fee: "Blended learning + onsite practical" (GWO dialog label) is the eLearning fee',
        (W::publishedFee('global-55', 'Blended learning + onsite practical', 'USD')['amount'] ?? null) === '390.00');
    $check('published fee: never in PKR or an unknown currency', W::publishedFee('global-20', 'Classroom', 'PKR') === null && W::publishedFee('global-20', 'Classroom', 'EUR') === null);
    $check('published fee: unknown format → none', W::publishedFee('global-20', 'Weekend bootcamp', 'USD') === null);

    // Staff view and CRM note
    $row = static fn (array $o) => array_merge(['website_course_ref' => null, 'course_interest' => null, 'course_request' => null, 'details' => null, 'currency' => 'USD',
        'full_name' => 'Unit Test Person', 'email' => 'unit.person@example.invalid', 'phone' => '+84 900 000 000'], $o);
    $p = W::present($row(['website_course_ref' => 'global-20', 'course_interest' => 'IOSH Managing safely', 'course_request' => 'registration', 'details' => json_encode(['format' => 'Classroom'])]), null);
    $check('present: recognised course, fee, not linked', $p['recognised'] === true && $p['ref'] === 'global-20' && $p['provider'] === 'IOSH'
        && $p['publishedFee']['amount'] === '590.00' && $p['link'] === 'not_linked' && $p['platformCourse'] === null && $p['asWritten'] === 'IOSH Managing safely', json_encode($p));
    $check('present: fee note quotes the published fee and says TST confirms', str_contains($p['feeNote'], 'USD 590.00') && str_contains($p['feeNote'], 'confirmed by TST'));
    $check('present: lists all published fees for reference', count($p['publishedFees']) === 2);
    $linked = ['id' => 7, 'code' => 'IOSH-MS', 'title' => 'IOSH Managing Safely', 'status' => 'active'];
    $check('present: linked active platform course', W::present($row(['website_course_ref' => 'global-20', 'course_request' => 'quotation', 'currency' => 'PKR']), $linked)['link'] === 'linked');
    $check('present: linked course not active → "inactive"', W::present($row(['website_course_ref' => 'global-20', 'course_request' => 'quotation']), ['status' => 'draft'] + $linked)['link'] === 'inactive');
    $pk = W::present($row(['website_course_ref' => 'global-20', 'course_request' => 'quotation', 'currency' => 'PKR', 'details' => json_encode(['format' => 'Classroom'])]), null);
    $check('present: PKR → no fee, quotation in PKR', $pk['publishedFee'] === null && str_contains($pk['feeNote'], 'quotation in PKR'), $pk['feeNote']);
    $un = W::present($row(['course_interest' => 'Underwater basket weaving', 'course_request' => 'quotation']), null);
    $check('present: unrecognised course keeps the name as written (fallback)', $un['recognised'] === false && $un['title'] === 'Underwater basket weaving' && $un['ref'] === null
        && $un['link'] === 'unrecognised' && $un['publishedFee'] === null && str_contains($un['feeNote'], 'not recognised'));
    $int = W::present($row(['website_course_ref' => 'global-20', 'course_request' => 'interest', 'currency' => 'VND', 'details' => json_encode(['format' => 'Classroom'])]), null);
    $check('present: course interest shows no fee as requested', $int['publishedFee'] === null && $int['request'] === 'interest');
    $check('present: enquiry without a course → null', W::present($row([]), null) === null);
    $line = W::leadLine($row(['website_course_ref' => 'global-20', 'course_interest' => 'iosh managing SAFELY', 'course_request' => 'quotation', 'currency' => 'PKR', 'details' => json_encode(['format' => 'Classroom'])]), null);
    $check('CRM note: course, website ref, request, format, quotation and "lead has no course"', is_string($line)
        && str_contains($line, 'Course: IOSH Managing safely') && str_contains($line, 'website course global-20') && str_contains($line, 'Quotation request')
        && str_contains($line, 'format Classroom') && str_contains($line, 'no published fee (quotation)') && str_contains($line, 'not linked to a platform course (lead has no course)'), (string) $line);
    $check('CRM note: same name in other case is not repeated as "as written"', !str_contains((string) $line, 'as written'));
    $line2 = W::leadLine($row(['website_course_ref' => 'global-20', 'course_request' => 'registration', 'details' => json_encode(['format' => 'Classroom'])]), $linked);
    $check('CRM note: published fee and linked platform course code', str_contains((string) $line2, 'published fee USD 590.00') && str_contains((string) $line2, 'platform course IOSH-MS'), (string) $line2);
    $line3 = W::leadLine($row(['website_course_ref' => 'global-20', 'course_request' => 'quotation']), ['status' => 'archived'] + $linked);
    $check('CRM note: inactive link explained', str_contains((string) $line3, 'IOSH-MS is not active (lead has no course)'));
    $line4 = W::leadLine($row(['course_interest' => 'Underwater basket weaving', 'course_request' => 'quotation']), null);
    $check('CRM note: unrecognised course', str_contains((string) $line4, 'Course: Underwater basket weaving') && str_contains((string) $line4, 'not in the website catalogue'));
    $all = implode("\n", [$line, $line2, $line3, $line4]);
    $check('CRM note: never contains the contact details', !str_contains($all, 'unit.person') && !str_contains($all, '900 000') && !str_contains($all, 'Unit Test Person'));

    // ------------------------------------------------------------ stub catalogue: ambiguity, VND fees, quotation-only
    Config::$values = ['website_courses' => ['version' => 1, 'formatLabels' => ['Blended' => 'eLearning'], 'courses' => [
        ['ref' => 'global-a', 'catalogue' => 'global', 'title' => 'Shared Title', 'prices' => ['Classroom' => ['VND' => 12500000, 'USD' => 0]]],
        ['ref' => 'training:b', 'catalogue' => 'training', 'title' => 'Shared Title', 'titleVi' => 'Tên riêng', 'prices' => []],
        ['ref' => 'global-c', 'catalogue' => 'global', 'title' => 'Quote Only', 'quotationOnly' => true, 'prices' => ['Classroom' => ['USD' => 100]]],
        ['ref' => 'Global-Bad Ref', 'catalogue' => 'global', 'title' => 'Bad', 'prices' => []],
        ['ref' => 'global-a', 'catalogue' => 'global', 'title' => 'Duplicate ref', 'prices' => []],
    ]]];
    W::reset();
    $check('stub: malformed and duplicate refs are ignored', array_keys(W::catalogue()) === ['global-a', 'training:b', 'global-c'] && W::catalogue()['global-a']['title'] === 'Shared Title');
    $check('stub: a title shared by two courses never decides', W::resolve(null, 'Shared Title') === null);
    $check('stub: ...but each ref still does, and a unique VI title too', W::resolve('training:b', 'Shared Title') === 'training:b' && W::resolve(null, 'tên riêng') === 'training:b');
    $check('stub: VND published fee → registration in VND', W::requestFor('quotation', 'global-a', 'VND', ['format' => 'Classroom']) === 'registration'
        && W::publishedFee('global-a', 'Classroom', 'VND') === ['amount' => '12500000.00', 'currency' => 'VND', 'format' => 'Classroom']);
    $check('stub: a 0 fee is "not published" → quotation', W::requestFor('quotation', 'global-a', 'USD', ['format' => 'Classroom']) === 'quotation');
    $check('stub: quotation-only course never has a fee', W::publishedFee('global-c', 'Classroom', 'USD') === null && W::requestFor('quotation', 'global-c', 'USD', ['format' => 'Classroom']) === 'quotation');
    $check('stub: VND amounts shown without decimals', W::amount('12500000.00', 'VND') === '12,500,000' && W::amount('590.00', 'USD') === '590.00');
    Config::$values = [];
    W::reset();
    $check('no catalogue configured: nothing recognised, everything is a quotation (safe fallback)',
        W::catalogue() === [] && W::resolve('global-20', 'IOSH Managing safely') === null && W::requestFor('quotation', 'global-20', 'USD', ['format' => 'Classroom']) === 'quotation');

    // ------------------------------------------------------------ validator: course_ref
    $markets = [
        'vn' => ['label' => 'Vietnam', 'currencies' => ['VND', 'USD'], 'default_currency' => 'VND', 'default_language' => 'vi'],
        'pk' => ['label' => 'Pakistan', 'currencies' => ['PKR'], 'default_currency' => 'PKR', 'default_language' => 'en'],
    ];
    $base = ['enquiry_type' => 'quotation', 'market' => 'vn', 'currency' => 'USD', 'full_name' => 'Unit Tester', 'email' => 'unit@example.invalid',
        'phone' => '+84 912 345 678', 'course_interest' => 'IOSH Managing safely', 'consent' => true];
    $v = static fn (array $over) => EnquiryValidator::validate(array_merge($base, $over), $markets);
    [$o, $e] = $v(['course_ref' => 'Global-20']);
    $check('validator: course_ref kept (lower case) on a quotation', $e === [] && $o['course_ref'] === 'global-20', json_encode([$o['course_ref'] ?? null, $e]));
    [$o, $e] = $v(['enquiry_type' => 'course_interest', 'course_ref' => 'training:bbs']);
    $check('validator: course_ref kept on a course interest', $e === [] && $o['course_ref'] === 'training:bbs', json_encode($e));
    [$o, $e] = $v(['enquiry_type' => 'contact', 'message' => 'Hello there, please call.', 'course_ref' => 'global-20']);
    $check('validator: course_ref dropped for other enquiry types', $e === [] && $o['course_ref'] === null, json_encode($e));
    foreach (['../etc/passwd', 'training:A B', 'global-' . str_repeat('x', 70), 'course:1', '42', 'global-1 x', 'training:bbs;drop', ['global-1']] as $bad) {
        [$o, $e] = $v(['course_ref' => $bad]);
        $check('validator: malformed course_ref silently dropped (' . json_encode($bad) . ')', $e === [] && $o['course_ref'] === null, json_encode([$o['course_ref'] ?? null, $e]));
    }
    [$o, $e] = $v(['course_ref' => "  global-1\n"]);
    $check('validator: surrounding whitespace trimmed like every other field', $e === [] && $o['course_ref'] === 'global-1');
    [$o, $e] = $v([]);
    $check('validator: course_ref is optional', $e === [] && $o['course_ref'] === null);

    echo $fails === 0 ? "{$pass} website course checks passed.\n" : "{$fails} of " . ($pass + $fails) . " website course checks FAILED.\n";
    exit($fails === 0 ? 0 : 1);
}
