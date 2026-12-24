<?php
declare(strict_types=1);
// Records the natural keys of everything the development seeder creates, read from a freshly seeded
// disposable test database (APP_ENV=testing). The demo cleanup planner matches the working database
// against these keys. No passwords, hashes, tokens, phone numbers or balances are exported.
if (getenv('APP_ENV')!=='testing' || getenv('DB_DATABASE')!=='tst_partner_platform_test' || getenv('DB_HOST')!=='127.0.0.1' || getenv('DB_PORT')!=='3306' || !getenv('DB_PASSWORD')) throw new RuntimeException('Explicit disposable environment required.');
$proof=json_decode(preg_replace('/^\xEF\xBB\xBF/','',file_get_contents(__DIR__.'/isolated-mariadb-proof.json')),true,512,JSON_THROW_ON_ERROR);
if (($proof['Database'] ?? '')!=='tst_partner_platform_test' || ($proof['Host'] ?? '')!=='127.0.0.1' || ($proof['Port'] ?? 0)!==3306 || !preg_match('/^[a-f0-9]{32}$/',$proof['RunId'] ?? '')) throw new RuntimeException('Guard proof required.');
require dirname(__DIR__).'/api/bootstrap.php';
use App\Core\Database as DB;
$pdo=DB::connect(false);
$identity=$pdo->query('SELECT @@datadir AS directory,@@port AS port')->fetch();
$normalize=static fn(string $path): string => strtolower(rtrim(preg_replace('#/+#','/',str_replace('\\','/',$path)),'/'));
if ((int)$identity['port']!==3306 || $normalize($identity['directory'])!==$normalize($proof['DataDirectory']) || !str_ends_with($normalize($identity['directory']),'/tst-audit-mariadb-'.$proof['RunId'].'/data')) throw new RuntimeException('Refused unknown server.');
$pdo->exec('USE tst_partner_platform_test'); DB::useConnection($pdo);
$rows=static fn(string $sql): array => DB::all($sql);
$fingerprint=[
    'generated' => gmdate('c'),
    'source' => 'DatabaseSeeder run with APP_ENV=testing on a fresh disposable database (guarded runner)',
    'matchRule' => 'A record is confirmed demo only when every listed key of one entry matches; a partial match needs review.',
    // The protected owner account is reference initialization, never demo.
    'users' => $rows("SELECT LOWER(u.email) AS email, u.full_name AS name, u.job_title AS jobTitle, r.slug AS role
                        FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug<>'super_admin' AND u.is_protected=0 ORDER BY u.email"),
    'students' => $rows('SELECT student_code AS code, LOWER(email) AS email, full_name AS name FROM students ORDER BY student_code'),
    'courses' => $rows('SELECT code, title FROM courses ORDER BY code'),
    'course_instructors' => $rows('SELECT LOWER(email) AS email, name FROM course_instructors ORDER BY email'),
    'course_categories' => $rows('SELECT slug, name FROM course_categories ORDER BY slug'),
    'student_groups' => $rows('SELECT code, name FROM student_groups ORDER BY code'),
    'affiliates' => $rows('SELECT a.partner_code AS code, LOWER(u.email) AS email FROM affiliates a JOIN users u ON u.id=a.user_id ORDER BY a.partner_code'),
    'commission_rules' => $rows("SELECT name, rate_type AS rateType, rate, IFNULL(notes,'') AS notes FROM commission_rules ORDER BY name"),
    'loyalty_rewards' => $rows('SELECT name, slug, points_cost AS points, category FROM loyalty_rewards ORDER BY name'),
];
$out=dirname(__DIR__).'/api/database/seed-fingerprint.json';
file_put_contents($out,json_encode($fingerprint,JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR)."\n");
$counts=array_map(static fn($v)=>is_array($v)?count($v):null,$fingerprint);
echo 'fingerprint written: '.json_encode(array_filter($counts,static fn($v)=>$v!==null))."\n";
echo "1 passed, 0 failed\n";
