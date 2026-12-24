<?php
/**
 * Stage 1.3.9 test fixtures: synthetic website enquiries for the Super Admin enquiry interface suites
 * (scripts/test-enquiry-admin-phase139.cjs, scripts/test-enquiry-admin-browser.cjs).
 *
 *   php scripts/enquiry-fixtures.php seed      -> removes earlier fixtures, inserts a fresh set, prints JSON
 *   php scripts/enquiry-fixtures.php export    -> prints every fixture row (and the leads they reached) as JSON
 *   php scripts/enquiry-fixtures.php teardown  -> removes the fixture enquiries; soft-deletes the leads they created
 *
 * The rows are written straight into a TEST database, so the public intake (POST /api/public/enquiries) stays
 * switched off throughout this stage. Every row is marked source = 'fixture-139' and uses @enq-test.invalid
 * addresses; nothing else is touched. Leads are soft-deleted (lead history is append-only and is never deleted).
 */
// CLI only: the script sits under the web server's document root.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once __DIR__ . '/../apps/platform/api/bootstrap.php';

use App\Core\Database as DB;
use App\Helpers\Str;

const SOURCE = 'fixture-139';
const DOMAIN = '@enq-test.invalid';

// Test databases only: never production, a tst_* database, on this machine.
$env = (string) (getenv('APP_ENV') ?: \App\Core\Env::get('APP_ENV', 'production'));
$db = (string) (getenv('DB_DATABASE') ?: \App\Core\Env::get('DB_DATABASE', ''));
$host = (string) (getenv('DB_HOST') ?: \App\Core\Env::get('DB_HOST', ''));
if ($env === 'production' || !str_starts_with($db, 'tst_') || !in_array($host, ['127.0.0.1', 'localhost'], true)) {
    fwrite(STDERR, "Refusing: needs a non-production APP_ENV, a tst_* DB_DATABASE and a loopback DB_HOST.\n");
    exit(2);
}

function teardown(): array
{
    $leads = DB::value(
        "SELECT COUNT(*) FROM sales_leads WHERE deleted_at IS NULL
            AND (id IN (SELECT lead_id FROM website_enquiries WHERE source = ? AND lead_id IS NOT NULL) OR email LIKE ?)",
        [SOURCE, '%' . DOMAIN],
    );
    DB::query(
        "UPDATE sales_leads SET deleted_at = UTC_TIMESTAMP() WHERE deleted_at IS NULL
            AND (id IN (SELECT lead_id FROM (SELECT lead_id FROM website_enquiries WHERE source = ? AND lead_id IS NOT NULL) x) OR email LIKE ?)",
        [SOURCE, '%' . DOMAIN],
    );
    $n = (int) DB::value('SELECT COUNT(*) FROM website_enquiries WHERE source = ?', [SOURCE]);
    DB::query('DELETE FROM website_enquiries WHERE source = ?', [SOURCE]);
    return ['enquiriesDeleted' => $n, 'leadsSoftDeleted' => (int) $leads];
}

$cmd = $argv[1] ?? '';
if ($cmd === 'teardown') {
    echo json_encode(teardown());
    exit(0);
}
if ($cmd === 'export') {
    $rows = DB::all('SELECT * FROM website_enquiries WHERE source = ? ORDER BY id', [SOURCE]);
    $leadIds = array_values(array_filter(array_map(static fn ($r) => $r['lead_id'] ? (int) $r['lead_id'] : null, $rows)));
    $leads = DB::all(
        'SELECT id, sales_agent_id, full_name, email, phone, source, status, notes, created_at, deleted_at FROM sales_leads WHERE email LIKE ?'
        . ($leadIds ? ' OR id IN (' . implode(',', $leadIds) . ')' : '') . ' ORDER BY id',
        ['%' . DOMAIN],
    );
    echo json_encode(['enquiries' => $rows, 'leads' => $leads], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit(0);
}
if ($cmd !== 'seed') {
    fwrite(STDERR, "usage: enquiry-fixtures.php seed|export|teardown\n");
    exit(2);
}

teardown();
$tag = bin2hex(random_bytes(3));
$digits = str_pad((string) random_int(0, 999), 3, '0', STR_PAD_LEFT);

// [key, name, market, type, status, days ago, options]
$spec = [
    ['alpha', 'Fx Alpha Tran', 'vn', 'course_interest', 'new', 1, ['course' => 'IOSH Managing Safely', 'org' => 'Saigon Build Co', 'pref' => 'zalo', 'marketing' => true, 'details' => ['seats' => 4]]],
    ['bravo', 'Fx Bravo Khan', 'pk', 'quotation', 'new', 2, ['course' => 'NEBOSH IGC', 'org' => 'Lahore Steel Works', 'details' => ['seats' => 12]]],
    ['charlie', 'Fx Charlie Le', 'vn', 'contact', 'new', 3, ['message' => "Hello,\nPlease send the course schedule for January.\n\nThanks"]],
    ['delta', 'Fx Delta Ahmed', 'pk', 'callback', 'new', 4, ['pref' => 'phone']],
    ['echo', 'Fx Echo Pham', 'vn', 'partner', 'closed', 6, ['reason' => 'Not a fit for the partner programme']],
    ['foxtrot', 'Fx Foxtrot Raza', 'pk', 'consultant', 'spam', 7, ['reason' => 'Advertising']],
    ['golf', 'Fx Golf Vo', 'vn', 'careers_candidate', 'new', 9, ['dup' => 2]],
    ['hotel', 'Fx Hotel Siddiqui', 'pk', 'careers_employer', 'new', 10, ['org' => 'Karachi Ports Ltd']],
    ['india', 'Fx India Do', 'vn', 'careers_expert', 'new', 11, []],
    ['juliet', 'Fx Juliet Malik', 'pk', 'course_interest', 'new', 12, ['course' => 'First Aid at Work']],
    // One contact, two enquiries: "other enquiries" in the drawer, then create-then-link duplicate prevention.
    ['kilo1', 'Fx Kilo Hoang', 'vn', 'quotation', 'new', 13, ['email' => 'kilo', 'phoneOf' => 'kilo', 'course' => 'ISO 45001 Lead Auditor']],
    ['kilo2', 'Fx Kilo Hoang', 'vn', 'callback', 'new', 5, ['email' => 'kilo', 'phoneOf' => 'kilo']],
    // A contact who already has an open CRM lead (the suites create it through the existing CRM API).
    ['lima', 'Fx Lima Butt', 'pk', 'course_interest', 'new', 8, ['course' => 'Fire Safety Awareness']],
    // Anonymised under the retention policy.
    ['anon', null, 'vn', 'contact', 'closed', 40, ['anonymised' => true]],
];
$types = ['contact', 'course_interest', 'quotation', 'callback', 'consultant', 'partner', 'careers_candidate', 'careers_employer', 'careers_expert'];
for ($i = 1; $i <= 16; $i++) {
    $spec[] = [sprintf('m%02d', $i), sprintf('Fx Member %02d', $i), $i % 2 ? 'vn' : 'pk', $types[$i % 9], 'new', 14 + $i, $types[$i % 9] === 'contact' ? ['message' => 'General question'] : (in_array($types[$i % 9], ['course_interest', 'quotation'], true) ? ['course' => 'Working at Height'] : [])];
}

$out = [];
$i = 0;
foreach ($spec as [$key, $name, $market, $type, $status, $days, $o]) {
    $i++;
    $at = gmdate('Y-m-d H:i:s', time() - $days * 86400 - $i * 37);
    $contactKey = $o['email'] ?? $key;
    $email = $name === null ? null : "{$contactKey}.{$tag}" . DOMAIN;
    $n = isset($o['phoneOf']) ? 99 : $i; // both "kilo" enquiries share one phone number
    $phone = $name === null ? null : ($market === 'vn' ? sprintf('+84 9%s %03d %03d', $digits, $n, 100 + $n) : sprintf('+92 3%s %03d %04d', $digits, $n, 1000 + $n));
    $phoneKey = $phone === null ? null : substr((string) preg_replace('/\D/', '', $phone), -10);
    $message = $name === null ? null : ($o['message'] ?? ($type === 'contact' ? 'I have a question about your courses.' : null));
    DB::query(
        "INSERT INTO website_enquiries (uuid, submission_id, enquiry_type, market, currency, language, source, source_page, full_name, email, phone, phone_key,
                organisation, country, course_interest, message, details, preferred_contact, consent_at, consent_version, marketing_consent, marketing_consent_at,
                fingerprint, ip_hash, duplicate_count, last_duplicate_at, status, status_reason, handled_at, anonymised_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            Str::uuid(), Str::uuid(), $type, $market, $market === 'vn' ? 'VND' : 'PKR', $market === 'vn' ? 'vi' : 'en', SOURCE,
            $name === null ? null : '/courses',
            $name, $email, $phone, $phoneKey,
            $name === null ? null : ($o['org'] ?? null), $name === null ? null : strtoupper($market), $name === null ? null : ($o['course'] ?? null),
            $message, isset($o['details']) && $name !== null ? json_encode($o['details']) : null, $name === null ? null : ($o['pref'] ?? 'email'),
            $at, '2026-12-test', !empty($o['marketing']) ? 1 : 0, !empty($o['marketing']) ? $at : null,
            $name === null ? null : bin2hex(random_bytes(32)), $name === null ? null : bin2hex(random_bytes(32)),
            (int) ($o['dup'] ?? 0), isset($o['dup']) ? gmdate('Y-m-d H:i:s', strtotime($at . ' UTC') + 3600) : null,
            $status, $o['reason'] ?? null, $status === 'new' ? null : gmdate('Y-m-d H:i:s', strtotime($at . ' UTC') + 7200),
            !empty($o['anonymised']) ? gmdate('Y-m-d H:i:s', time() - 86400) : null, $at,
        ],
    );
    $id = DB::lastId();
    $row = DB::first('SELECT uuid FROM website_enquiries WHERE id = ?', [$id]);
    $out[$key] = ['id' => $id, 'number' => sprintf('ENQ-%05d', $id), 'uuid' => $row['uuid'], 'name' => $name, 'email' => $email, 'phone' => $phone,
        'market' => $market, 'type' => $type, 'status' => $status, 'createdAt' => $at];
}
echo json_encode(['tag' => $tag, 'digits' => $digits, 'source' => SOURCE, 'enquiries' => $out], JSON_UNESCAPED_SLASHES);
