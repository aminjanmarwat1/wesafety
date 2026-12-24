<?php
declare(strict_types=1);

// P10 regression: the sales agent's enrollment view must follow the commercial status before dates.
// Runs the real SalesOrderService::enrollmentRows() mapping on rows from a stub PDO — no bootstrap,
// .env, database server or network.
namespace App\Core {
    final class Config {
        public static function get(string $key, mixed $default = null): mixed { return $default; }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            $path = dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
            if (is_file($path)) require $path;
        }
    });

    final class RowsStmt extends PDOStatement {
        public function __construct(private array $rows) {}
        public function bindValue(string|int $param, mixed $value, int $type = PDO::PARAM_STR): bool { return true; }
        public function execute(?array $params = null): bool { return true; }
        public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array { return $this->rows; }
    }
    final class RowsPdo extends PDO {
        public function __construct(private array $rows) {}
        public function prepare(string $query, array $options = []): PDOStatement|false { return new RowsStmt($this->rows); }
        public function inTransaction(): bool { return false; }
    }

    $past = gmdate('Y-m-d H:i:s', time() - 10 * 86400);
    $future = gmdate('Y-m-d H:i:s', time() + 10 * 86400);
    $row = static fn (string $code, string $status, ?string $starts): array => [
        'enrollment_code' => $code, 'status' => $status, 'starts_at' => $starts, 'expected_end_at' => null, 'progress' => 40,
        'course_title' => 'Course', 'course_id' => 3, 'duration_value' => 30, 'duration_unit' => 'days', 'order_number' => 'ORD-1',
        'placed_at' => $past, 'total' => 1000, 'payment_status' => 'paid', 'order_status' => 'confirmed', 'lead_id' => 9,
        'student_code' => 'STU-1', 'student_name' => 'Learner', 'student_phone' => '0300',
    ];
    App\Core\Database::useConnection(new RowsPdo([
        $row('ENR-A', 'active', $past),       // started, active → in progress
        $row('ENR-S', 'suspended', $past),    // started, suspended → must NOT be in progress
        $row('ENR-C', 'cancelled', $past),    // cancelled → cancelled
        $row('ENR-U', 'active', $future),     // not started yet → upcoming
        $row('ENR-D', 'completed', $past),    // completed
        $row('ENR-P', 'pending', null),       // no start date → awaiting
    ]));
    $m = new ReflectionMethod(App\Services\SalesOrderService::class, 'enrollmentRows');
    $out = [];
    foreach ($m->invoke(null, 1, [], [], true) as $r) {
        $out[$r['id']] = [$r['status'], $r['stage'], $r['day']];
    }
    $expect = [
        'ENR-A' => ['in_progress', 'active'],
        'ENR-S' => ['suspended', 'suspended'],
        'ENR-C' => ['cancelled', 'cancelled'],
        'ENR-U' => ['upcoming', 'upcoming'],
        'ENR-D' => ['completed', 'completed'],
        'ENR-P' => ['awaiting', 'pending'],
    ];
    $fails = 0;
    foreach ($expect as $code => [$status, $stage]) {
        $ok = ($out[$code][0] ?? null) === $status && ($out[$code][1] ?? null) === $stage;
        echo ($ok ? 'PASS ' : 'FAIL ') . "{$code}: expected {$status}/{$stage}, got " . implode('/', array_slice($out[$code] ?? ['?', '?'], 0, 2)) . "\n";
        $fails += $ok ? 0 : 1;
    }
    // A suspended seat gets no "day N of M" class-progress counter.
    $okDay = $out['ENR-S'][2] === null && is_int($out['ENR-A'][2]);
    echo ($okDay ? 'PASS' : 'FAIL') . " suspended seat has no in-class day counter\n";
    $fails += $okDay ? 0 : 1;
    echo $fails === 0 ? "7 sales enrollment status checks passed.\n" : "{$fails} sales enrollment status checks FAILED.\n";
    exit($fails === 0 ? 0 : 1);
}
