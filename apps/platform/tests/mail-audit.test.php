<?php
declare(strict_types=1);
// Source services with a deterministic PDO adapter. No bootstrap, environment file or network.
namespace App\Core {
    final class Config {
        public static function get(string $key, mixed $default = null): mixed { return $default; }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            require dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
        }
    });
    use App\Core\Database as DB;
    use App\Core\Request;
    use App\Services\Mail\MailOutbox;
    use App\Services\Mail\MailSettingsService;

    final class AuditStatement extends PDOStatement {
        private array $bindings = [], $rows = [];
        public function __construct(private AuditPDO $db, private string $sql) {}
        public function bindValue(string|int $param, mixed $value, int $type = PDO::PARAM_STR): bool { $this->bindings[$param] = $value; return true; }
        public function execute(?array $params = null): bool { $this->rows = $this->db->run($this->sql, array_values($params ?? $this->bindings)); return true; }
        public function fetch(int $mode = PDO::FETCH_DEFAULT, int $orientation = PDO::FETCH_ORI_NEXT, int $offset = 0): mixed { return array_shift($this->rows) ?? false; }
        public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array { return $this->rows; }
        public function fetchColumn(int $column = 0): mixed { return isset($this->rows[0]) ? array_values($this->rows[0])[$column] : false; }
    }
    final class AuditPDO extends PDO {
        public bool $statsFail = false;
        public function __construct() {}
        public function prepare(string $query, array $options = []): PDOStatement|false { return new AuditStatement($this, $query); }
        public function run(string $sql, array $params): array {
            if (str_contains($sql, 'FROM mail_settings s')) return [[
                'enabled' => 0, 'host' => null, 'port' => null, 'auth' => 0, 'encryption' => 'starttls',
                'password_encrypted' => null, 'notification_mode' => 'preferences',
                'last_test_at' => null, 'last_success_at' => null, 'last_error' => null,
                'updated_at' => null, 'updated_by_name' => null,
            ]];
            if (str_contains($sql, 'SUM(status')) {
                if ($this->statsFail) throw new PDOException('secret SQL detail must not leave the service');
                return [['pending' => null, 'failed' => null, 'sent24h' => null, 'review' => null]];
            }
            if (str_contains($sql, 'FROM mail_outbox m')) {
                if (!str_contains($sql, "m.status = 'skipped' AND m.last_error_category = 'delivery_unknown'")) throw new RuntimeException('Review filter must select ambiguous skipped messages only.');
                if (str_contains($sql, 'COUNT(*)')) return [['total' => 1]];
                return [[
                    'uuid' => 'fixture-reference', 'template' => 'welcome', 'category' => 'account',
                    'subject' => 'Fixture subject', 'recipient_email' => 'private@example.invalid',
                    'full_name' => 'Fixture', 'status' => 'skipped', 'attempts' => 1, 'max_attempts' => 5,
                    'last_error_category' => 'delivery_unknown', 'last_error' => 'Review relay logs.',
                    'next_attempt_at' => null, 'sent_at' => null, 'created_at' => '2026-10-10 00:00:00',
                    'params' => '{"linkEncrypted":"hidden-token","body":"private-content"}',
                    'smtp_message_id' => '<fixture-reference@portal.invalid>',
                ]];
            }
            throw new RuntimeException('Unexpected isolated query');
        }
    }
    $db = new AuditPDO();
    DB::useConnection($db);
    $empty = MailSettingsService::view();
    if ($empty['outbox'] !== ['pending' => 0, 'failed' => 0, 'sent24h' => 0, 'review' => 0]) throw new RuntimeException('Successful empty aggregate must preserve zeros.');
    echo "PASS successful empty mail statistics retain zeros\n";
    $db->statsFail = true;
    $failed = MailSettingsService::view();
    if ($failed['outbox'] !== null || str_contains(json_encode($failed), 'secret SQL')) throw new RuntimeException('Failed mail statistics must be unavailable and redacted.');
    echo "PASS failed mail statistics unavailable and redacted\n";
    $_GET = ['status' => 'review'];
    $page = MailOutbox::list(Request::capture());
    $row = $page['items'][0];
    if ($row['canRetry'] !== false || $row['messageId'] !== '<fixture-reference@portal.invalid>' || $row['id'] !== 'fixture-reference') throw new RuntimeException('Review identifiers/no-retry contract');
    $serialized = json_encode($page);
    foreach (['private@example.invalid', 'hidden-token', 'private-content', 'linkEncrypted'] as $secret) {
        if (str_contains($serialized, $secret)) throw new RuntimeException('Outbox response leaked private payload.');
    }
    echo "PASS review filter and safe identifiers prohibit retry and redact payload\n";
    echo "3 mail audit scenarios passed\n";
}
