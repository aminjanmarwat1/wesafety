<?php
declare(strict_types=1);

// Executes the real endpoint service with a PDO fixture; no bootstrap, .env or network.
namespace App\Core {
    final class Config {
        public static function get(string $key, mixed $default = null): mixed { return $default; }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            $file = dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
            if (is_file($file)) require $file;
        }
    });
    final class ProfileStatement extends PDOStatement {
        public function __construct(private bool $exists) {}
        public function bindValue(string|int $param, mixed $value, int $type = PDO::PARAM_STR): bool { return true; }
        public function execute(?array $params = null): bool { return true; }
        public function fetch(int $mode = PDO::FETCH_DEFAULT, int $cursorOrientation = PDO::FETCH_ORI_NEXT, int $cursorOffset = 0): mixed {
            return $this->exists ? ['id' => 7, 'certificate_code' => 'LOCAL-CERT', 'status' => 'completed'] : false;
        }
    }
    final class ProfilePdo extends PDO {
        public int $queries = 0;
        public function __construct(private bool $exists) {}
        public function prepare(string $query, array $options = []): PDOStatement|false {
            $this->queries++;
            if (!str_contains($query, 'WHERE s.user_id = ?')) throw new RuntimeException('Unexpected certificate/foreign-record query');
            return new ProfileStatement($this->exists);
        }
        public function inTransaction(): bool { return false; }
    }
    $cases = [['student', true, 503, 'lms_certificates_unavailable', 1], ['student', false, 404, 'not_found', 1], ['admin', true, 403, 'forbidden', 0]];
    foreach ($cases as [$role, $exists, $status, $code, $queries]) {
        $pdo = new ProfilePdo($exists);
        App\Core\Database::useConnection($pdo);
        $request = App\Core\Request::capture();
        $request->user = ['id' => 21, 'role_portal' => $role];
        try {
            App\Services\LearnerPortalService::certificates($request);
            throw new RuntimeException('Unverified certificates were returned');
        } catch (App\Core\HttpException $e) {
            if ($e->status !== $status || $e->errorCode !== $code || $pdo->queries !== $queries) {
                throw new RuntimeException('Incorrect authority/ownership gate');
            }
        }
        echo "PASS {$role}/" . ($exists ? 'profile' : 'missing') . ": {$status}/{$code}\n";
    }
    echo "3 certificate authority checks passed.\n";
}
