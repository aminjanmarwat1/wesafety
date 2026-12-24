<?php
declare(strict_types=1);

// No bootstrap, env reads, real PDO connection, or network. Actual Database transactions and
// notification/reset/outbox services operate through a deterministic in-memory PDO adapter.
namespace App\Core {
    final class Config {
        public static array $values = ['app.mail.frontend_url' => 'https://portal.invalid', 'app.mail.encryption_key' => '',
            'app.password' => ['min_length' => 12, 'max_length' => 128, 'require_upper' => true, 'require_lower' => true, 'require_number' => true, 'require_symbol' => true]];
        public static function get(string $key, mixed $default = null): mixed { return self::$values[$key] ?? $default; }
    }
}
namespace App\Models {
    final class User { public static int $changed = 0; public static function updatePassword(int $id, string $hash, bool $force): void { self::$changed++; } }
    final class Session { public static int $revoked = 0; public static function revokeAllFor(int $id): void { self::$revoked++; } }
}
namespace App\Services {
    final class ActivityLogger { public static function log(mixed ...$args): void {} }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            $path = dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
            if (is_file($path)) require $path;
        }
    });
    use App\Core\Database as DB;
    use App\Core\Config;
    use App\Core\Request;
    use App\Services\Mail\MailOutbox;
    use App\Services\Mail\MailSettingsService;
    use App\Services\Mail\MailTransport;
    use App\Services\Mail\MailTemplates;
    use App\Services\Mail\MailCrypto;
    use App\Services\NotificationService;
    use App\Services\PasswordResetService;

    final class MemoryStatement extends PDOStatement {
        private array $params = [];
        private array $rows = [];
        private int $count = 0;
        public function __construct(private MemoryPDO $db, private string $sql) {}
        public function bindValue(string|int $param, mixed $value, int $type = PDO::PARAM_STR): bool { $this->params[$param] = $value; return true; }
        public function execute(?array $params = null): bool { [$this->rows, $this->count] = $this->db->run($this->sql, array_values($params ?? $this->params)); return true; }
        public function rowCount(): int { return $this->count; }
        public function fetch(int $mode = PDO::FETCH_DEFAULT, int $orientation = PDO::FETCH_ORI_NEXT, int $offset = 0): mixed { return array_shift($this->rows) ?? false; }
        public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array { return $this->rows; }
        public function fetchColumn(int $column = 0): mixed { return isset($this->rows[0]) ? array_values($this->rows[0])[$column] : false; }
    }
    final class MemoryPDO extends PDO {
        public array $outbox = [], $notifications = [], $preferences = [], $tokens = [], $business = [];
        public bool $failQueue = false, $failPersistence = false;
        public array $settings = ['enabled' => 1, 'host' => '127.0.0.1', 'port' => 1025, 'from_email' => 'sender@example.invalid', 'auth' => 0, 'notification_mode' => 'preferences'];
        public bool $knownAccount = true;
        private bool $transaction = false;
        private array $snapshot = [];
        public function __construct() {}
        public function prepare(string $query, array $options = []): PDOStatement|false { return new MemoryStatement($this, $query); }
        public function inTransaction(): bool { return $this->transaction; }
        public function beginTransaction(): bool { $this->snapshot = [$this->outbox, $this->notifications, $this->business, $this->tokens]; $this->transaction = true; return true; }
        public function commit(): bool { $this->transaction = false; return true; }
        public function rollBack(): bool { [$this->outbox, $this->notifications, $this->business, $this->tokens] = $this->snapshot; $this->transaction = false; return true; }
        public function lastInsertId(?string $name = null): string|false { return '1'; }
        public function run(string $sql, array $p): array {
            if (str_contains($sql,'SELECT id FROM users WHERE id=? FOR UPDATE')) return [[['id'=>$p[0]]],1];
            if (str_contains($sql,'SELECT id FROM notification_email_events WHERE event_key')) return [[],0];
            if (str_contains($sql,'SELECT id FROM mail_outbox WHERE event_key')) {
                return [array_values(array_map(static fn($m)=>['id'=>$m['id']],array_filter($this->outbox,static fn($m)=>$m['event_key']===$p[0]))),0];
            }
            if (str_contains($sql, 'COUNT(*) FROM user_activity_logs')) return [[['count' => 0]], 1];
            if (str_contains($sql, 'COUNT(*) FROM password_reset_tokens')) return [[['count' => 0]], 1];
            if (str_starts_with($sql, 'INSERT INTO password_reset_tokens')) {
                $this->tokens[$p[1]] = ['id' => 1, 'user_id' => $p[0], 'expires_at' => $p[2], 'used_at' => null, 'status' => 'active', 'role' => 'student']; return [[], 1];
            }
            if (str_contains($sql, 'SELECT u.id, u.full_name, u.email, u.status FROM users')) return [$this->knownAccount ? [['id' => 1, 'full_name' => 'Fixture', 'email' => 'fixture@example.invalid', 'status' => 'active']] : [], 0];
            if (str_contains($sql, 'FROM mail_settings s')) return [[$this->settings], 1];
            if (str_contains($sql, 'COUNT(*) FROM mail_outbox m')) return [[['count' => count($this->outbox)]], 1];
            if (str_contains($sql, 'SELECT m.*, u.full_name FROM mail_outbox m')) return [array_values(array_map(static fn ($m) => $m + ['full_name' => 'Fixture', 'last_error_category' => null, 'last_error' => null, 'sent_at' => null], $this->outbox)), 0];
            if (str_starts_with($sql, 'INSERT IGNORE INTO mail_outbox')) {
                if ($this->failQueue) { $e = new PDOException('fixture secret must never be logged'); $e->errorInfo = ['40001', 1213]; throw $e; }
                foreach ($this->outbox as $m) if ($m['event_key'] === $p[1]) return [[], 0];
                $id = count($this->outbox) + 1;
                $this->outbox[$id] = ['id' => $id, 'uuid' => $p[0], 'event_key' => $p[1], 'template' => $p[2], 'category' => $p[3], 'recipient_user_id' => $p[4], 'recipient_email' => $p[5], 'subject' => $p[6], 'params' => $p[7], 'status' => 'pending', 'attempts' => 0, 'max_attempts' => 5, 'next_attempt_at' => $p[8], 'created_at' => $p[9], 'updated_at' => DB::now()];
                return [[], 1];
            }
            if (str_starts_with($sql, 'INSERT IGNORE INTO notifications')) {
                if (isset($this->notifications[$p[12]])) return [[], 0];
                $this->notifications[$p[12]] = $p; return [[], 1];
            }
            if (str_contains($sql, 'FROM notification_preferences')) return [[['preferences' => json_encode($this->preferences)]], 1];
            if (str_contains($sql, 'FROM users u JOIN roles')) return [[['status' => 'active', 'deleted_at' => null, 'slug' => 'student', 'portal' => 'student', 'role'=>'student']], 1];
            if (str_contains($sql, 'SELECT email, full_name FROM users')) return [[['email' => 'fixture@example.invalid', 'full_name' => 'Fixture Person']], 1];
            if (str_contains($sql, 'FROM password_reset_tokens t')) return [isset($this->tokens[$p[0]]) ? [$this->tokens[$p[0]]] : [], 0];
            if (str_starts_with($sql, 'UPDATE password_reset_tokens')) {
                $changed = 0;
                foreach ($this->tokens as &$t) if ($t['used_at'] === null && (str_contains($sql, 'WHERE id') ? $t['id'] === $p[1] && $t['expires_at'] > $p[2] : $t['user_id'] === $p[1])) { $t['used_at'] = $p[0]; $changed++; }
                return [[], $changed];
            }
            if (str_contains($sql, 'SELECT id FROM mail_outbox')) {
                return [array_values(array_map(static fn ($m) => ['id' => $m['id']], array_filter($this->outbox, static fn ($m) => $m['status'] === 'pending' && ($m['next_attempt_at'] === null || $m['next_attempt_at'] <= $p[0])))), 0];
            }
            if (str_contains($sql, 'SELECT * FROM mail_outbox WHERE id')) return [isset($this->outbox[$p[0]]) ? [$this->outbox[$p[0]]] : [], 0];
            if (str_starts_with($sql, 'UPDATE mail_settings')) return [[], 1];
            if (str_starts_with($sql, 'UPDATE mail_outbox')) {
                $changed = 0;
                foreach ($this->outbox as &$m) {
                    if (str_contains($sql, "recipient_email = 'redacted@retention.invalid'")) {
                        if ($m['created_at'] >= $p[0] || !in_array($m['status'], ['sent', 'failed', 'skipped'], true)) continue;
                        $m['recipient_email'] = 'redacted@retention.invalid'; $m['recipient_user_id'] = null; $m['subject'] = '[retained delivery metadata]'; $m['params'] = null;
                    } elseif (str_contains($sql, 'attempts = attempts + 1')) {
                        if ($m['id'] !== $p[1] || $m['status'] !== 'pending') continue;
                        $m['status'] = 'sending'; $m['attempts']++; $m['updated_at'] = $p[0];
                    } elseif (str_contains($sql, 'updated_at <')) {
                        if ($m['status'] !== 'sending' || $m['updated_at'] >= $p[0]) continue;
                        $m['status'] = 'skipped'; $m['params'] = null; $m['last_error_category'] = 'delivery_unknown';
                    } elseif (str_contains($sql, 'JSON_EXTRACT')) {
                        // Mirrors the statement's status filter, whichever form the source uses.
                        $statuses = str_contains($sql, "status IN ('pending','failed')") ? ['pending', 'failed'] : ['pending'];
                        $params = json_decode($m['params'] ?? '{}', true);
                        if ($m['template'] !== 'password_reset' || !in_array($m['status'], $statuses, true) || ($params['expiresAt'] ?? '1970') > $p[0]) continue;
                        $m['status'] = 'skipped'; $m['params'] = null; $m['last_error_category'] = 'expired';
                    } elseif (str_contains($sql, "SET params = NULL WHERE template = 'password_reset'")) {
                        if ($m['template'] !== 'password_reset' || in_array($m['status'], ['pending', 'sending'], true) || $m['params'] === null) continue;
                        $m['params'] = null;
                    } elseif (str_contains($sql, 'retention')) {
                        if ($m['params'] === null || $m['created_at'] >= $p[0] || $m['status'] === 'sending') continue;
                        // Unconditional category write vs. pending-only CASE, as written in the statement.
                        if (!str_contains($sql, "last_error_category = CASE WHEN status = 'pending'") || $m['status'] === 'pending') $m['last_error_category'] = 'retention';
                        if ($m['status'] === 'pending') $m['status'] = 'skipped';
                        $m['params'] = null;
                    } else {
                        if ($m['id'] !== $p[count($p) - 2] || $m['status'] !== 'sending' || $m['attempts'] !== $p[count($p) - 1]) continue;
                        if ($this->failPersistence) throw new RuntimeException('Simulated crash before persistence');
                        preg_match("/SET status = '([^']+)'/", $sql, $matches); $m['status'] = $matches[1];
                        if ($m['status'] === 'pending') $m['next_attempt_at'] = $p[0];
                        if (str_contains($sql, 'params = NULL')) $m['params'] = null;
                        if ($m['status'] !== 'sent') $m['last_error_category'] = $p[$m['status'] === 'pending' ? 1 : 0];
                    }
                    $changed++;
                }
                return [[], $changed];
            }
            throw new RuntimeException('Unexpected fixture SQL: ' . $sql);
        }
    }
    final class FakeTransport implements MailTransport {
        public int $calls = 0;
        public mixed $during = null;
        public function __construct(public array $result = ['ok' => true, 'messageId' => '<fixture@invalid>']) {}
        public function send(array $message): array { $this->calls++; if ($this->during) ($this->during)(); return $this->result; }
    }
    function check(bool $condition, string $message): void { if (!$condition) throw new RuntimeException($message); }
    function fresh(): MemoryPDO {
        $db = new MemoryPDO(); DB::useConnection($db);
        $settings = ['enabled' => 1, 'host' => '127.0.0.1', 'port' => 1025, 'from_email' => 'sender@example.invalid', 'auth' => 0, 'notification_mode' => 'preferences'];
        (new ReflectionProperty(MailSettingsService::class, 'row'))->setValue(null, $settings);
        return $db;
    }
    function queue(string $key = 'event'): void { check(MailOutbox::queue($key, 'welcome', 'account', 1, 'fixture@example.invalid', ['firstName' => 'Fixture']), 'Queue expected'); }
    function request(array $body): Request {
        $r = Request::capture(); (new ReflectionProperty(Request::class, 'json'))->setValue($r, $body); return $r;
    }
    $passed = 0;
    function scenario(string $name, callable $test): void { global $passed; $test(); $passed++; echo "PASS {$name}\n"; }

    scenario('duplicate event queueing', function (): void { $db = fresh(); queue(); check(!MailOutbox::queue('event', 'welcome', 'account', 1, 'fixture@example.invalid', []), 'Duplicate must be ignored'); check(count($db->outbox) === 1, 'One event'); });
    scenario('worker overlap and successful payload removal', function (): void {
        $db = fresh(); queue(); $t = new FakeTransport(); $other = new FakeTransport();
        $t->during = static fn () => MailOutbox::dispatch(50, $other);
        $r = MailOutbox::dispatch(50, $t); check($t->calls === 1 && $other->calls === 0 && $r['sent'] === 1, 'Only claimant sends'); check($db->outbox[1]['params'] === null, 'Sent payload wiped');
    });
    scenario('pre-acceptance timeout retry with backoff', function (): void {
        $db = fresh(); queue(); $t = new FakeTransport(['ok' => false, 'category' => 'timeout', 'message' => 'Safe timeout', 'permanent' => false]);
        $r = MailOutbox::dispatch(50, $t); check($r['retrying'] === 1 && $db->outbox[1]['next_attempt_at'] > DB::now(), 'Retry delayed');
        MailOutbox::dispatch(50, $t); check($t->calls === 1, 'Not retried too early');
        $db->outbox[1]['next_attempt_at'] = null; $t->result = ['ok' => true]; MailOutbox::dispatch(50, $t); check($db->outbox[1]['status'] === 'sent', 'Retry succeeds');
    });
    scenario('crash after acceptance and stale-claim recovery', function (): void {
        $db = fresh(); queue(); $t = new FakeTransport(); $db->failPersistence = true;
        try { MailOutbox::dispatch(50, $t); throw new LogicException('Expected crash'); } catch (RuntimeException $e) { check($e->getMessage() === 'Simulated crash before persistence', 'Crash injected'); }
        check($t->calls === 1 && $db->outbox[1]['status'] === 'sending', 'Accepted but result not persisted');
        $db->failPersistence = false; $db->outbox[1]['updated_at'] = gmdate('Y-m-d H:i:s', time() - 1300);
        $r = MailOutbox::dispatch(50, $t); check($r['unknown'] === 1 && $t->calls === 1 && $db->outbox[1]['status'] === 'skipped' && $db->outbox[1]['params'] === null, 'Ambiguous claim counted and not resent');
    });
    scenario('late success cannot overwrite stale recovery', function (): void {
        $db = fresh(); queue(); $t = new FakeTransport();
        $t->during = static function () use ($db): void { $db->outbox[1]['updated_at'] = gmdate('Y-m-d H:i:s', time() - 1300); MailOutbox::dispatch(50, new FakeTransport()); };
        $r = MailOutbox::dispatch(50, $t); check($r['sent'] === 0 && $r['unknown'] === 1 && $db->outbox[1]['status'] === 'skipped', 'Late result fenced; no false success counter');
    });
    scenario('ambiguous DATA result is terminal and wiped', function (): void { $db = fresh(); queue(); MailOutbox::dispatch(50, new FakeTransport(['ok' => false, 'category' => 'delivery_unknown', 'message' => 'Review relay', 'permanent' => true])); check($db->outbox[1]['status'] === 'skipped' && $db->outbox[1]['params'] === null, 'No resend'); });
    scenario('notification email failure cannot roll back committed payment or in-app notice', function (): void {
        $db = fresh(); $db->failQueue = true;
        $file = tempnam(sys_get_temp_dir(), 'mail-isolation-'); $previous = ini_get('error_log'); ini_set('error_log', $file);
        try {
            DB::transaction(static function () use ($db): void {
                $db->business['payment'] = 'paid'; $db->business['walletLedger'] = 100;
                check(NotificationService::deliver(['to' => 1, 'group' => 'order', 'type' => 'order.paid', 'title' => 'Payment confirmed', 'body' => null, 'key' => 'paid']), 'In-app inserted');
                check($db->outbox === [], 'Mail queue waits for commit');
            });
            check($db->business['payment'] === 'paid' && count($db->notifications) === 1 && !$db->inTransaction(), 'Business committed despite mail deadlock');
            check(!str_contains(file_get_contents($file), 'fixture secret'), 'Raw exception redacted');
        } finally { ini_set('error_log', $previous); unlink($file); }
    });
    scenario('rolled-back financial operation queues no email', function (): void {
        $db = fresh();
        try { DB::transaction(static function () use ($db): void { $db->business['payment'] = 'paid'; NotificationService::deliver(['to' => 1, 'group' => 'order', 'type' => 'order.paid', 'title' => 'Payment', 'body' => null, 'key' => 'rollback']); throw new RuntimeException('Rollback'); }); } catch (RuntimeException) {}
        check(!$db->business && !$db->notifications && !$db->outbox, 'Rollback discards optional callbacks and all writes');
    });
    scenario('independent email preferences and mandatory security notices', function (): void {
        $db = fresh(); $db->preferences = ['order' => false, 'email' => true, 'announcement' => false];
        $n = ['to' => 1, 'group' => 'order', 'type' => 'order.paid', 'title' => 'Paid', 'body' => null, 'key' => 'preference'];
        check(!NotificationService::deliver($n) && count($db->outbox) === 1 && !$db->notifications, 'In-app off still permits email');
        NotificationService::deliver($n); check(count($db->outbox) === 1, 'Copy deduplicated without in-app');
        $db = fresh(); $db->preferences = ['email' => false]; NotificationService::deliver($n); check(count($db->notifications) === 1 && !$db->outbox, 'Email off still permits in-app');
        NotificationService::deliver($n + []); // Duplicate event remains idempotent.
        $n['group'] = 'security'; $n['type'] = 'security.password_changed'; $n['key'] = 'security'; NotificationService::deliver($n); check(count($db->outbox) === 1, 'Security bypasses email opt-out');
    });
    scenario('reset ciphertext encryption, terminal cleanup, and missing key', function (): void {
        $db = fresh(); Config::$values['app.mail.encryption_key'] = base64_encode(random_bytes(32));
        $secret = 'https://portal.invalid/reset-password?token=' . str_repeat('a', 64);
        check(MailOutbox::queuePasswordReset(1, 'fixture@example.invalid', 'Fixture', $secret, 30, 'reset:1'), 'Reset queued');
        check(!str_contains($db->outbox[1]['params'], $secret), 'Link not plaintext');
        MailOutbox::dispatch(50, new FakeTransport(['ok' => false, 'category' => 'recipient', 'message' => 'Refused', 'permanent' => true])); check($db->outbox[1]['params'] === null, 'Terminal reset removed');
        Config::$values['app.mail.encryption_key'] = ''; check(!MailOutbox::queuePasswordReset(1, 'fixture@example.invalid', 'Fixture', $secret, 30, 'reset:2'), 'Missing key refuses reset');
    });
    scenario('expired reset removed even when delivery disabled; ordinary retention', function (): void {
        $db = fresh(); queue(); $db->outbox[1]['created_at'] = gmdate('Y-m-d H:i:s', time() - 8 * 86400);
        queue('reset'); $db->outbox[2]['template'] = 'password_reset'; $db->outbox[2]['params'] = json_encode(['expiresAt' => '2000-01-01 00:00:00', 'linkEncrypted' => 'fixture']);
        (new ReflectionProperty(MailSettingsService::class, 'row'))->setValue(null, ['enabled' => 0]);
        $t = new FakeTransport(); MailOutbox::dispatch(50, $t); check($t->calls === 0 && $db->outbox[1]['params'] === null && $db->outbox[2]['params'] === null, 'Housekeeping without sending');
    });
    scenario('HTML escaping, safe URLs, and credential encryption', function (): void {
        $m = MailTemplates::render('notification', ['firstName' => '<script>x</script>', 'title' => "Title\r\nInjected", 'body' => '<img src=x onerror=evil>', 'path' => '//evil.invalid']);
        check(!str_contains($m['html'], '<script>') && !str_contains($m['html'], '<img') && str_contains($m['html'], '&lt;script&gt;'), 'HTML escaped');
        check(!str_contains($m['subject'], "\n") && !str_contains($m['html'], 'href="//evil'), 'Header and URL safe');
        Config::$values['app.mail.encryption_key'] = base64_encode(random_bytes(32)); $cipher = MailCrypto::encrypt('fixture-credential'); check(!str_contains($cipher, 'fixture-credential') && MailCrypto::decrypt($cipher) === 'fixture-credential', 'Encrypted');
        Config::$values['app.mail.encryption_key'] = base64_encode(random_bytes(32)); check(MailCrypto::decrypt($cipher) === null, 'Wrong key rejected');
    });
    scenario('password reset expiry, single use, and generic accepted response', function (): void {
        $db = fresh(); $token = str_repeat('b', 64); $hash = hash('sha256', $token);
        $db->tokens[$hash] = ['id' => 1, 'user_id' => 1, 'expires_at' => '2000-01-01 00:00:00', 'used_at' => null, 'status' => 'active', 'role' => 'student'];
        $r = request(['token' => $token, 'password' => 'Strong-Fixture123!', 'confirmPassword' => 'Strong-Fixture123!']);
        try { PasswordResetService::reset($r); throw new LogicException('Expired accepted'); } catch (App\Core\HttpException $e) { check($e->errorCode === 'reset_link_invalid', 'Expired rejected'); }
        $db->tokens[$hash]['expires_at'] = gmdate('Y-m-d H:i:s', time() + 1800); PasswordResetService::reset($r);
        check(App\Models\User::$changed === 1 && App\Models\Session::$revoked === 1, 'Password updated and sessions revoked');
        try { PasswordResetService::reset($r); throw new LogicException('Reused accepted'); } catch (App\Core\HttpException $e) { check($e->errorCode === 'reset_link_invalid', 'Single use'); }
        check(str_contains(PasswordResetService::GENERIC, 'accepted for processing') && !str_contains(PasswordResetService::GENERIC, "we've sent"), 'No delivery claim');
    });
    scenario('missing SMTP configuration and dispatch transaction guard', function (): void {
        $db = fresh(); (new ReflectionProperty(MailSettingsService::class, 'row'))->setValue(null, ['enabled' => 1, 'host' => null]); check(!MailSettingsService::deliveryEnabled(), 'Incomplete config unavailable');
        check(!MailOutbox::queue('missing', 'welcome', 'account', 1, 'fixture@example.invalid', []), 'No fake success');
        try { DB::transaction(static fn () => MailOutbox::dispatch(50, new FakeTransport())); throw new RuntimeException('Dispatch allowed in transaction'); } catch (LogicException) {}
    });
    scenario('known and unknown reset requests have the same accepted response while mail is off', function (): void {
        $db = fresh(); $db->settings['enabled'] = 0; (new ReflectionProperty(MailSettingsService::class, 'row'))->setValue(null, $db->settings);
        $known = PasswordResetService::request(request(['email' => 'fixture@example.invalid'])); $db->knownAccount = false;
        $unknown = PasswordResetService::request(request(['email' => 'unknown@example.invalid']));
        check($known === $unknown && $known['message'] === PasswordResetService::GENERIC && !$db->outbox, 'No account enumeration or delivery claim');
    });
    scenario('email opt-out after queueing suppresses dispatch; security-only mode suppresses optional mail', function (): void {
        $db = fresh(); $n = ['to' => 1, 'group' => 'order', 'type' => 'order.paid', 'title' => 'Paid', 'body' => null, 'key' => 'later-opt-out'];
        NotificationService::deliver($n); $db->preferences = ['email' => false]; $t = new FakeTransport(); MailOutbox::dispatch(50, $t);
        check($t->calls === 0 && $db->outbox[1]['status'] === 'skipped' && $db->outbox[1]['params'] === null, 'Current preferences honored');
        $db = fresh(); NotificationService::deliver($n); $db->settings['notification_mode'] = 'security_only'; (new ReflectionProperty(MailSettingsService::class, 'row'))->setValue(null, $db->settings);
        MailOutbox::dispatch(50, $t); check($t->calls === 0, 'Mode change honored');
    });
    scenario('reset queue failure preserves generic response and rolls back token creation', function (): void {
        $db = fresh(); $db->failQueue = true; Config::$values['app.mail.encryption_key'] = base64_encode(random_bytes(32));
        $known = PasswordResetService::request(request(['email' => 'fixture@example.invalid'])); $db->knownAccount = false;
        $unknown = PasswordResetService::request(request(['email' => 'unknown@example.invalid']));
        check($known === $unknown && !$db->tokens && !$db->outbox && !$db->inTransaction(), 'No queue-error enumeration or orphan reset token');
    });
    scenario('terminal delivery metadata loses personal data after 90 days without deleting deduplication keys', function (): void {
        $db = fresh(); queue(); $db->outbox[1]['status'] = 'sent'; $db->outbox[1]['created_at'] = gmdate('Y-m-d H:i:s', time() - 91 * 86400);
        MailOutbox::dispatch(50, new FakeTransport()); check($db->outbox[1]['recipient_email'] === 'redacted@retention.invalid' && $db->outbox[1]['recipient_user_id'] === null && $db->outbox[1]['event_key'] === 'event', 'Personal metadata minimized, key retained');
    });
    scenario('delivery-log API redacts recipient and excludes reset ciphertext and bearer tokens', function (): void {
        $db = fresh(); Config::$values['app.mail.encryption_key'] = base64_encode(random_bytes(32));
        $token = str_repeat('c', 64); MailOutbox::queuePasswordReset(1, 'fixture@example.invalid', 'Fixture', 'https://portal.invalid/reset-password?token=' . $token, 30, 'reset:api');
        $cipher = json_decode($db->outbox[1]['params'], true)['linkEncrypted']; $view = MailOutbox::list(Request::capture()); $json = json_encode($view);
        check(!str_contains($json, $token) && !str_contains($json, $cipher) && !str_contains($json, 'fixture@example.invalid') && !isset($view['items'][0]['params']), 'No sensitive payload or full recipient in API');
    });
    scenario('failed reset delivery stays a visible failure on later worker runs', function (): void {
        $db = fresh(); Config::$values['app.mail.encryption_key'] = base64_encode(random_bytes(32));
        check(MailOutbox::queuePasswordReset(1, 'fixture@example.invalid', 'Fixture', 'https://portal.invalid/reset-password?token=' . str_repeat('d', 64), 30, 'reset:fail'), 'Reset queued');
        MailOutbox::dispatch(50, new FakeTransport(['ok' => false, 'category' => 'auth', 'message' => 'Safe auth failure', 'permanent' => true]));
        check($db->outbox[1]['status'] === 'failed' && $db->outbox[1]['last_error_category'] === 'auth' && $db->outbox[1]['params'] === null, 'Terminal reset failure recorded, ciphertext removed');
        $t = new FakeTransport(); MailOutbox::dispatch(50, $t);
        check($t->calls === 0 && $db->outbox[1]['status'] === 'failed' && $db->outbox[1]['last_error_category'] === 'auth', 'Later run keeps the failure (not relabeled expired) and sends nothing');
    });
    scenario('payload retention keeps the failure reason of failed messages', function (): void {
        $db = fresh(); queue('old-failure');
        MailOutbox::dispatch(50, new FakeTransport(['ok' => false, 'category' => 'recipient', 'message' => 'Refused', 'permanent' => true]));
        check($db->outbox[1]['status'] === 'failed' && $db->outbox[1]['params'] !== null, 'Failed payload kept for manual retry');
        $db->outbox[1]['created_at'] = gmdate('Y-m-d H:i:s', time() - 8 * 86400);
        queue('old-pending'); $db->outbox[2]['created_at'] = gmdate('Y-m-d H:i:s', time() - 8 * 86400);
        (new ReflectionProperty(MailSettingsService::class, 'row'))->setValue(null, ['enabled' => 0]);
        MailOutbox::dispatch(50, new FakeTransport());
        check($db->outbox[1]['params'] === null && $db->outbox[1]['status'] === 'failed' && $db->outbox[1]['last_error_category'] === 'recipient', 'Failed row: payload removed, failure reason kept');
        check($db->outbox[2]['params'] === null && $db->outbox[2]['status'] === 'skipped' && $db->outbox[2]['last_error_category'] === 'retention', 'Pending row: dropped as retention');
    });
    echo "{$passed} isolated mail/auth/notification/transaction scenarios passed.\n";
}
