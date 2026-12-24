<?php
declare(strict_types=1);

// Isolated tests of LmsIntegrationService::reconcile() — the real service code, run against a
// deterministic in-memory PDO stand-in and an injected fake LMS provider. No bootstrap, no .env,
// no database server, no network, no real LMS. (The database-backed suite with the fake LMS HTTP
// server is apilms.mjs.)
namespace App\Core {
    final class Config {
        public static array $values = ['app.env' => 'testing'];
        public static function get(string $key, mixed $default = null): mixed { return self::$values[$key] ?? $default; }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            $path = dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
            if (is_file($path)) require $path;
        }
    });
    use App\Core\Database as DB;
    use App\Services\Lms\LmsException;
    use App\Services\Lms\LmsProvider;
    use App\Services\LmsIntegrationService as Lms;

    final class Stmt extends PDOStatement {
        private array $rows = [];
        private array $params = [];
        private int $count = 0;
        public function __construct(private Mem $db, private string $sql) {}
        public function bindValue(string|int $param, mixed $value, int $type = PDO::PARAM_STR): bool { $this->params[$param] = $value; return true; }
        public function execute(?array $params = null): bool { [$this->rows, $this->count] = $this->db->run($this->sql, array_values($params ?? $this->params)); return true; }
        public function rowCount(): int { return $this->count; }
        public function fetch(int $mode = PDO::FETCH_DEFAULT, int $orientation = PDO::FETCH_ORI_NEXT, int $offset = 0): mixed { return array_shift($this->rows) ?? false; }
        public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array { return $this->rows; }
        public function fetchColumn(int $column = 0): mixed { return isset($this->rows[0]) ? array_values($this->rows[0])[$column] : false; }
    }
    /** Models only the statements reconcile() issues, with the same uniqueness rules as migration 016. */
    final class Mem extends PDO {
        public array $enrollments = [], $lms = [], $courseMap = [], $userMap = [], $students = [], $log = [], $accessMap = [];
        public function __construct() {}
        public function prepare(string $query, array $options = []): PDOStatement|false { return new Stmt($this, $query); }
        public function inTransaction(): bool { return false; }
        public function run(string $sql, array $p): array {
            $sql = preg_replace('/\s+/', ' ', $sql);
            if (str_contains($sql, 'FROM enrollments e JOIN students s')) return [isset($this->enrollments[$p[0]]) ? [$this->enrollments[$p[0]]] : [], 0];
            if (str_starts_with($sql, 'SELECT * FROM lms_enrollments WHERE enrollment_id')) { foreach ($this->lms as $r) if ($r['enrollment_id'] === $p[0]) return [[$r], 0]; return [[], 0]; }
            if (str_starts_with($sql, 'SELECT * FROM lms_enrollments WHERE id')) return [isset($this->lms[$p[0]]) ? [$this->lms[$p[0]]] : [], 0];
            if (str_starts_with($sql, 'SELECT status FROM lms_enrollments WHERE enrollment_id')) { foreach ($this->lms as $r) if ($r['enrollment_id'] === $p[0]) return [[['status' => $r['status']]], 0]; return [[], 0]; }
            if (str_starts_with($sql, 'SELECT lms_url FROM lms_course_map')) return [isset($this->accessMap[$p[0]]) ? [['lms_url' => $this->accessMap[$p[0]]]] : [], 0];
            if (str_starts_with($sql, 'INSERT IGNORE INTO lms_enrollments')) {
                foreach ($this->lms as $r) if ($r['enrollment_id'] === $p[0] || $r['external_ref'] === $p[1]) return [[], 0];
                $id = count($this->lms) + 1;
                $this->lms[$id] = ['id' => $id, 'enrollment_id' => $p[0], 'external_ref' => $p[1], 'lms_provider' => $p[2], 'status' => $p[3], 'attempts' => 0,
                    'last_error' => null, 'last_attempt_at' => null, 'lms_course_id' => null, 'lms_user_id' => null, 'lms_enrollment_id' => null, 'synced_at' => null];
                return [[], 1];
            }
            if (str_contains($sql, "SET status = 'unknown', last_error = ? WHERE id = ? AND status = 'processing' AND last_attempt_at < ?")) {
                $r = &$this->lms[$p[1]];
                if ($r['status'] !== 'processing' || $r['last_attempt_at'] >= $p[2]) return [[], 0];
                $r['status'] = 'unknown'; $r['last_error'] = $p[0]; return [[], 1];
            }
            if (str_contains($sql, "SET status = 'processing', attempts = attempts + 1")) {
                preg_match("/status IN \\(([^)]*)\\)/", $sql, $m);
                $from = array_map(static fn ($s) => trim($s, " '"), explode(',', $m[1]));
                $r = &$this->lms[$p[2]];
                if (!in_array($r['status'], $from, true) && !($r['status'] === 'processing' && $r['last_attempt_at'] < $p[3])) return [[], 0];
                $r['status'] = 'processing'; $r['attempts']++; $r['last_attempt_at'] = $p[0]; return [[], 1];
            }
            if (str_starts_with($sql, 'SELECT lms_course_id FROM lms_course_map')) return [isset($this->courseMap[$p[0]]) ? [['lms_course_id' => $this->courseMap[$p[0]]]] : [], 0];
            if (str_starts_with($sql, 'SELECT lms_user_id FROM lms_user_map WHERE student_id')) { foreach ($this->userMap as $u) if ($u['student_id'] === $p[0]) return [[['lms_user_id' => $u['lms_user_id']]], 0]; return [[], 0]; }
            if (str_starts_with($sql, 'INSERT IGNORE INTO lms_user_map')) {
                foreach ($this->userMap as $u) if ($u['student_id'] === $p[0] || $u['lms_user_id'] === $p[2]) return [[], 0];
                $this->userMap[] = ['student_id' => $p[0], 'lms_user_id' => $p[2], 'status' => $p[4]]; return [[], 1];
            }
            if (str_starts_with($sql, 'SELECT s.student_code FROM lms_user_map m JOIN students s')) { foreach ($this->userMap as $u) if ($u['lms_user_id'] === $p[1]) return [[['student_code' => $this->students[$u['student_id']]]], 0]; return [[], 0]; }
            if (str_contains($sql, "SET status = 'enrolled'")) {
                $r = &$this->lms[$p[4]]; $r['status'] = 'enrolled'; $r['lms_course_id'] = $p[0]; $r['lms_user_id'] = $p[1]; $r['lms_enrollment_id'] = $p[2]; $r['last_error'] = null; $r['synced_at'] = $p[3]; return [[], 1];
            }
            if (str_starts_with($sql, 'UPDATE lms_enrollments SET status = ?, last_error = ? WHERE id = ?')) { $r = &$this->lms[$p[2]]; $r['status'] = $p[0]; $r['last_error'] = $p[1]; return [[], 1]; }
            if (str_contains($sql, "SET status = 'unenrolled'")) { $r = &$this->lms[$p[1]]; $r['status'] = 'unenrolled'; return [[], 1]; }
            if (str_starts_with($sql, 'INSERT INTO lms_sync_log')) { $this->log[] = ['op' => $p[0], 'status' => $p[3], 'message' => $p[4]]; return [[], 1]; }
            throw new RuntimeException('Unexpected SQL in fixture: ' . $sql);
        }
    }
    /** Scriptable stand-in for an LMS adapter; records every call. */
    final class FakeLms implements LmsProvider {
        public array $calls = [];
        public array $users = [];          // email => user
        public mixed $enroll = ['id' => 'LE-1', 'status' => 'active'];   // array, or Throwable to throw
        public mixed $lookup = null;       // what getEnrollment returns
        public function __construct(public bool $canLookUp = true) {}
        public function key(): string { return 'fake'; }
        public function supports(string $op): bool { return $op === 'getEnrollment' ? $this->canLookUp : true; }
        public function testConnection(): array { return ['ok' => true, 'message' => 'ok']; }
        public function listCourses(string $search = ''): array { return []; }
        public function getCourse(string $id): ?array { return null; }
        public function findUserByEmail(string $email): ?array { $this->calls[] = 'findUser'; return $this->users[$email] ?? null; }
        public function createUser(array $u): array { $this->calls[] = 'createUser'; return $this->users[$u['email']] = ['id' => 'U-' . count($this->users), 'username' => $u['email'], 'email' => $u['email']]; }
        public function enrollUser(string $u, string $c, string $ref): array { $this->calls[] = "enroll:{$u}:{$c}"; if ($this->enroll instanceof Throwable) throw $this->enroll; return $this->enroll; }
        public function unenrollUser(string $u, string $c, string $ref): void { $this->calls[] = 'unenroll'; }
        public function getEnrollment(string $u, string $c, string $ref): ?array { $this->calls[] = 'lookup'; return $this->lookup; }
        public function getCourseUrl(string $id): ?string { return null; }
    }

    function check(bool $c, string $m): void { if (!$c) throw new RuntimeException($m); }
    function world(string $status = 'active'): Mem {
        $db = new Mem(); DB::useConnection($db);
        $db->students = [7 => 'STU-0007', 8 => 'STU-0008'];
        $db->enrollments[1] = ['id' => 1, 'enrollment_code' => 'ENR-000001', 'status' => $status, 'course_id' => 3, 'student_id' => 7, 'student_code' => 'STU-0007', 'full_name' => 'Ayla Test', 'email' => 'ayla@example.invalid'];
        $db->courseMap[3] = 'LMS-C3';
        return $db;
    }
    function row(Mem $db): array { return array_values($db->lms)[0] ?? []; }
    function enrolls(FakeLms $p): int { return count(array_filter($p->calls, static fn ($c) => str_starts_with($c, 'enroll:'))); }
    $passed = 0;
    function scenario(string $name, callable $t): void { global $passed; $t(); $passed++; echo "PASS {$name}\n"; }

    scenario('paid enrollment: confirmed LMS response → enrolled with LMS ids', function (): void {
        $db = world(); $p = new FakeLms();
        $r = Lms::reconcile(1, null, 'auto', $p);
        check($r['status'] === 'enrolled' && row($db)['lms_enrollment_id'] === 'LE-1' && row($db)['lms_user_id'] === 'U-0' && row($db)['lms_course_id'] === 'LMS-C3', 'enrolled with ids');
        check(in_array('createUser', $p->calls, true) && $db->userMap[0]['status'] === 'created', 'missing LMS user created once and mapped');
    });
    scenario('unpaid (pending) enrollment never reaches the LMS', function (): void {
        $db = world('pending'); $p = new FakeLms();
        check(Lms::reconcile(1, null, 'auto', $p) === null && $p->calls === [] && $db->lms === [], 'no call, no counterpart');
    });
    scenario('unmapped course → not_mapped, no LMS enrollment call', function (): void {
        $db = world(); $db->courseMap = []; $p = new FakeLms();
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'not_mapped' && enrolls($p) === 0, 'not_mapped');
    });
    scenario('response without confirmation is not "enrolled" (no lookup → unknown)', function (): void {
        $db = world(); $p = new FakeLms(false); $p->enroll = ['id' => null, 'status' => null];
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'unknown', 'unconfirmed reply parked as unknown');
    });
    scenario('response without confirmation with a lookup → failed (retry looks up first)', function (): void {
        $db = world(); $p = new FakeLms(true); $p->enroll = ['id' => 'X', 'status' => 'pending_approval'];
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'failed', 'unconfirmed reply with lookup → failed');
    });
    scenario('ambiguous timeout without lookup → unknown; automatic paths never resend', function (): void {
        $db = world(); $p = new FakeLms(false); $p->enroll = LmsException::ambiguous('The LMS could not be reached: Operation timed out. The request may have reached the LMS.');
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'unknown' && enrolls($p) === 1, 'unknown after one attempt');
        Lms::reconcile(1, null, 'auto', $p); Lms::reconcile(1, null, 'bulk', $p);
        check(enrolls($p) === 1 && row($db)['status'] === 'unknown', 'repeated events and bulk sync did not resend');
        $p->enroll = ['id' => 'LE-9', 'status' => 'active'];
        check(Lms::reconcile(1, 5, 'retry', $p, true)['status'] === 'enrolled' && enrolls($p) === 2, 'staff-verified retry resends once');
    });
    scenario('ambiguous timeout with lookup → failed; retry finds the existing LMS enrollment, no second enroll', function (): void {
        $db = world(); $p = new FakeLms(true); $p->enroll = LmsException::ambiguous('The LMS answered HTTP 504.');
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'failed', 'failed (safe to retry)');
        $p->lookup = ['id' => 'LE-7', 'status' => 'active'];
        check(Lms::reconcile(1, null, 'retry', $p)['status'] === 'enrolled' && enrolls($p) === 1 && row($db)['lms_enrollment_id'] === 'LE-7', 'lookup confirmed it; enrolled once');
    });
    scenario('definite failure → failed and retryable', function (): void {
        $db = world(); $p = new FakeLms(false); $p->enroll = new LmsException('The LMS answered HTTP 422: Course closed.');
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'failed' && str_contains(row($db)['last_error'], 'HTTP 422'), 'failed with safe error');
        $p->enroll = ['id' => 'LE-2', 'status' => 'active'];
        check(Lms::reconcile(1, null, 'retry', $p)['status'] === 'enrolled', 'retry succeeds');
    });
    scenario('a removed / cancelled LMS enrollment found by lookup does not count as enrolled', function (): void {
        $db = world(); $p = new FakeLms(true); $p->lookup = ['id' => 'OLD', 'status' => 'removed'];
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'enrolled' && enrolls($p) === 1 && row($db)['lms_enrollment_id'] === 'LE-1', 'enrolled afresh, not via the removed record');
    });
    scenario('already enrolled: repeated events and retries never enroll twice', function (): void {
        $db = world(); $p = new FakeLms();
        Lms::reconcile(1, null, 'auto', $p); Lms::reconcile(1, null, 'auto', $p); Lms::reconcile(1, null, 'retry', $p);
        check(enrolls($p) === 1, 'one LMS enrollment call');
    });
    scenario('concurrent request: a fresh in-flight claim blocks a second sender', function (): void {
        $db = world(); $p = new FakeLms(false);
        $db->lms[1] = ['id' => 1, 'enrollment_id' => 1, 'external_ref' => 'tst-enrollment-1', 'lms_provider' => 'fake', 'status' => 'processing', 'attempts' => 1,
            'last_error' => null, 'last_attempt_at' => gmdate('Y-m-d H:i:s'), 'lms_course_id' => null, 'lms_user_id' => null, 'lms_enrollment_id' => null, 'synced_at' => null];
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'processing' && enrolls($p) === 0, 'no second send while in flight');
    });
    scenario('interrupted attempt (stale claim) without lookup → unknown, not resent', function (): void {
        $db = world(); $p = new FakeLms(false);
        $db->lms[1] = ['id' => 1, 'enrollment_id' => 1, 'external_ref' => 'tst-enrollment-1', 'lms_provider' => 'fake', 'status' => 'processing', 'attempts' => 1,
            'last_error' => null, 'last_attempt_at' => gmdate('Y-m-d H:i:s', time() - 3600), 'lms_course_id' => null, 'lms_user_id' => null, 'lms_enrollment_id' => null, 'synced_at' => null];
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'unknown' && enrolls($p) === 0, 'parked for verification');
    });
    scenario('interrupted attempt with lookup → reclaimed, looked up before any enroll', function (): void {
        $db = world(); $p = new FakeLms(true); $p->lookup = ['id' => 'LE-5', 'status' => 'active'];
        $db->lms[1] = ['id' => 1, 'enrollment_id' => 1, 'external_ref' => 'tst-enrollment-1', 'lms_provider' => 'fake', 'status' => 'processing', 'attempts' => 1,
            'last_error' => null, 'last_attempt_at' => gmdate('Y-m-d H:i:s', time() - 3600), 'lms_course_id' => null, 'lms_user_id' => null, 'lms_enrollment_id' => null, 'synced_at' => null];
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'enrolled' && enrolls($p) === 0 && in_array('lookup', $p->calls, true), 'found by lookup');
    });
    scenario('existing LMS account is linked by email, not duplicated', function (): void {
        $db = world(); $p = new FakeLms(); $p->users['ayla@example.invalid'] = ['id' => 'U-42', 'username' => 'ayla', 'email' => 'ayla@example.invalid'];
        Lms::reconcile(1, null, 'auto', $p);
        check(!in_array('createUser', $p->calls, true) && $db->userMap[0]['lms_user_id'] === 'U-42' && $db->userMap[0]['status'] === 'linked' && row($db)['lms_user_id'] === 'U-42', 'linked');
    });
    scenario('LMS account already linked to another learner → explicit failure, never an empty user id', function (): void {
        $db = world(); $p = new FakeLms(); $p->users['ayla@example.invalid'] = ['id' => 'U-42', 'username' => 'ayla', 'email' => 'ayla@example.invalid'];
        $db->userMap[] = ['student_id' => 8, 'lms_user_id' => 'U-42', 'status' => 'linked'];
        $r = Lms::reconcile(1, null, 'auto', $p);
        check($r['status'] === 'failed' && enrolls($p) === 0 && str_contains((string) $r['lastError'], 'STU-0008') && row($db)['lms_user_id'] === null, 'conflict reported; nothing enrolled');
        check(count($db->userMap) === 1, 'no second mapping created');
    });
    scenario('LMS account without an id is rejected', function (): void {
        $db = world(); $p = new FakeLms(); $p->users['ayla@example.invalid'] = ['id' => '', 'username' => 'ayla', 'email' => 'ayla@example.invalid'];
        check(Lms::reconcile(1, null, 'auto', $p)['status'] === 'failed' && enrolls($p) === 0 && $db->userMap === [], 'rejected');
    });
    scenario('safe sync log: messages carry no credentials', function (): void {
        $db = world(); $p = new FakeLms(false); $p->enroll = new LmsException('The LMS answered HTTP 500.');
        Lms::reconcile(1, null, 'auto', $p);
        check($db->log !== [] && !preg_grep('/Bearer|api[_-]?key|password/i', array_column($db->log, 'message')), 'no secrets in log');
    });
    scenario('learner access distinguishes failed and unknown outcomes without dispatch or timing claims', function (): void {
        $db = world();
        $db->accessMap[3] = 'https://lms.example.invalid/course';
        $settings = new ReflectionProperty(Lms::class, 'settingsCache');
        $settings->setValue(null, ['provider' => 'mock', 'enabled' => 1]);
        try {
            foreach (['failed', 'unknown', 'not_mapped', 'unenrolled', 'pending', 'processing', 'enrolled'] as $status) {
                $db->lms = [['enrollment_id' => 1, 'status' => $status]];
                $access = Lms::learnerAccess(1, 'active', 3);
                $expected = $status === 'enrolled' ? 'ready' : (in_array($status, ['pending', 'processing'], true) ? 'setting_up' : 'unavailable');
                check($access['state'] === $expected, "{$status} maps to {$expected}");
                check(($access['url'] !== null) === ($status === 'enrolled'), 'only confirmed access exposes a URL');
                check(!str_contains((string) $access['note'], 'notified') && !str_contains((string) $access['note'], 'few minutes'), 'no unsupported dispatch or timing promise');
                if ($status === 'unknown') check(str_contains($access['note'], 'verification'), 'unknown explicitly needs verification');
            }
            check(Lms::learnerAccess(1, 'suspended', 3)['state'] === 'locked', 'suspended commercial seat remains locked');
            check($db->log === [] && $db->userMap === [], 'access inspection creates no provider/account/log side effects');
        } finally {
            $settings->setValue(null, null);
        }
    });
    echo "{$passed} LMS reconcile scenarios passed.\n";
}
