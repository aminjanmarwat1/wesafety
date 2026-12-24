<?php

declare(strict_types=1);

// Actual OrderService and Database transactions, deterministic in-memory PDO and business
// collaborators. No bootstrap, environment file, real connection, financial job or network.
namespace App\Core {
    final class Config {
        public static function get(string $key, mixed $default = null): mixed { return $default; }
    }
}
namespace App\Services {
    final class ActivityLogger {
        public static array $actions = [];
        public static function log(mixed ...$args): void { self::$actions[] = $args[1]; }
    }
    final class AuthService {
        public static function iso(?string $date): ?string { return $date; }
    }
    final class CommissionService {
        public static int $calls = 0;
        public static bool $fail = false;
        public static function syncOrder(mixed ...$args): void {
            self::$calls++;
            if (self::$fail) throw new \RuntimeException('Isolated derived-ledger failure');
        }
    }
    final class SalesCommissionService { public static function syncOrder(mixed ...$args): void {} }
    final class LoyaltyService { public static function syncOrder(mixed ...$args): void {} }
    final class ReferralService { public static function syncReferral(mixed ...$args): void {} }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            $file = dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
            if (is_file($file)) require $file;
        }
    });
    use App\Core\Database as DB;
    use App\Core\HttpException;
    use App\Core\Request;
    use App\Services\OrderService;
    use App\Services\ActivityLogger;
    use App\Services\CommissionService;

    final class OrderStatement extends PDOStatement {
        private array $params = [], $rows = [];
        private int $count = 0;
        public function __construct(private OrderPDO $db, private string $sql) {}
        public function bindValue(string|int $param, mixed $value, int $type = PDO::PARAM_STR): bool { $this->params[$param] = $value; return true; }
        public function execute(?array $params = null): bool {
            [$this->rows, $this->count] = $this->db->run($this->sql, array_values($params ?? $this->params));
            return true;
        }
        public function fetch(int $mode = PDO::FETCH_DEFAULT, int $orientation = PDO::FETCH_ORI_NEXT, int $offset = 0): mixed { return array_shift($this->rows) ?? false; }
        public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array { return $this->rows; }
        public function fetchColumn(int $column = 0): mixed { return isset($this->rows[0]) ? array_values($this->rows[0])[$column] : false; }
        public function rowCount(): int { return $this->count; }
    }
    final class OrderPDO extends PDO {
        public array $order, $payments = [], $items, $locks = [], $writes = [];
        public mixed $beforeBegin = null;
        public bool $rejectPaymentClaim = false;
        public int $deletedItems = 0, $commits = 0, $rollbacks = 0;
        private bool $transaction = false;
        private array $snapshot = [];
        public function __construct() {
            $this->order = [
                'id' => 1, 'order_number' => 'ORD-10001', 'uuid' => '00000000-0000-4000-8000-000000000001',
                'student_id' => 1, 'student_code' => 'STU-1', 'student_name' => 'Fixture', 'student_email' => 'fixture@example.invalid',
                'student_phone' => '', 'student_status' => 'active', 'affiliate_id' => null, 'affiliate_name' => null, 'affiliate_code' => null,
                'referral_id' => null, 'sales_agent_id' => null, 'sales_agent_name' => null, 'source' => 'admin', 'coupon_code' => null,
                'status' => 'pending', 'payment_status' => 'unpaid', 'currency' => 'PKR', 'payment_method' => 'cash',
                'subtotal' => 100, 'discount' => 0, 'tax' => 0, 'total' => 100, 'amount_paid' => 0, 'amount_refunded' => 0,
                'notes' => '', 'cancel_reason' => null, 'first_course_id' => 1, 'first_course_code' => 'FIX-1', 'first_course_title' => 'Fixture',
                'last_payment_ref' => null, 'placed_at' => '2026-10-10 00:00:00', 'created_at' => '2026-10-10 00:00:00',
                'updated_at' => '2026-10-10 00:00:00', 'confirmed_at' => null, 'completed_at' => null, 'cancelled_at' => null, 'refunded_at' => null,
            ];
            $this->items = [['id' => 1, 'course_id' => 1, 'unit_price' => 100, 'list_price' => 100, 'price_overridden' => 0, 'quantity' => 1, 'discount' => 0, 'tax' => 0, 'total' => 100]];
        }
        public function pending(float $amount = 100): void {
            $this->payments[1] = $this->payment(1, 'PAY-1', $amount, 'pending');
        }
        private function payment(int $id, string $ref, float $amount, string $status): array {
            return ['id' => $id, 'order_id' => 1, 'transaction_ref' => $ref, 'amount' => $amount, 'refunded_amount' => 0,
                'type' => 'payment', 'method' => 'cash', 'currency' => 'PKR', 'status' => $status, 'failure_reason' => null,
                'reason' => null, 'paid_at' => null, 'refunded_at' => null, 'created_at' => '2026-10-10 00:00:00'];
        }
        public function prepare(string $query, array $options = []): PDOStatement|false { return new OrderStatement($this, $query); }
        public function inTransaction(): bool { return $this->transaction; }
        public function beginTransaction(): bool {
            // A competitor commits after the caller's initial lookup, before it acquires locks.
            // Snapshot after that commit: rolling back this request must not undo the winner.
            $other = $this->beforeBegin; $this->beforeBegin = null;
            if ($other) $other($this);
            $this->snapshot = [$this->order, $this->payments, $this->items, $this->deletedItems];
            $this->transaction = true;
            return true;
        }
        public function commit(): bool { $this->transaction = false; $this->commits++; return true; }
        public function rollBack(): bool {
            [$this->order, $this->payments, $this->items, $this->deletedItems] = $this->snapshot;
            $this->transaction = false; $this->rollbacks++;
            return true;
        }
        public function run(string $sql, array $p): array {
            $sql = trim((string) preg_replace('/\s+/', ' ', $sql));
            if (str_contains($sql, 'FOR UPDATE')) {
                if (!$this->transaction) throw new RuntimeException('Lock requested outside a transaction');
                $this->locks[] = str_contains($sql, 'FROM orders ') ? 'order' : 'payment';
            }
            if (str_starts_with($sql, 'SELECT o.*')) return [[$this->order], 0];
            if (str_starts_with($sql, 'SELECT * FROM orders') || str_starts_with($sql, 'SELECT total, amount_paid FROM orders')
                || str_starts_with($sql, 'SELECT order_number, total, amount_paid FROM orders')) return [[$this->order], 0];
            if (str_starts_with($sql, 'SELECT * FROM payments WHERE transaction_ref')) {
                return [array_values(array_filter($this->payments, static fn ($row) => $row['transaction_ref'] === $p[0])), 0];
            }
            if (str_starts_with($sql, 'SELECT * FROM payments WHERE id')) return [isset($this->payments[$p[0]]) ? [$this->payments[$p[0]]] : [], 0];
            if (str_starts_with($sql, 'SELECT id, transaction_ref FROM payments')) {
                return [array_values(array_filter($this->payments, static fn ($row) => $row['status'] === 'pending')), 0];
            }
            if (str_starts_with($sql, 'SELECT COALESCE(SUM(amount), 0) FROM payments')) {
                $sum = 0;
                foreach ($this->payments as $row) {
                    $eligible = str_contains($sql, "type = 'refund'") ? $row['type'] === 'refund' && $row['status'] === 'paid'
                        : $row['type'] === 'payment' && (str_contains($sql, "status = 'pending'") ? $row['status'] === 'pending'
                            : in_array($row['status'], ['paid', 'partially_refunded', 'refunded'], true));
                    if ($eligible) $sum += $row['amount'];
                }
                return [[['sum' => $sum]], 0];
            }
            if (str_starts_with($sql, 'SELECT 1 FROM payments')) return [[['exists' => count(array_filter($this->payments, static fn ($row) => $row['transaction_ref'] === $p[0]))]], 0];
            if (str_starts_with($sql, 'SELECT payment_method FROM orders')) return [[['method' => $this->order['payment_method']]], 0];
            if (str_starts_with($sql, 'SELECT course_id, unit_price')) return [$this->items, 0];
            if (str_starts_with($sql, 'SELECT * FROM order_items WHERE id')) return [$this->items, 0];
            if (str_starts_with($sql, 'SELECT id, code, title, status, price')) return [[['id' => 1, 'code' => 'FIX-1', 'title' => 'Fixture', 'status' => 'active', 'price' => 100, 'sale_price' => null]], 0];
            if (str_starts_with($sql, 'SELECT oi.*') || str_contains($sql, 'FROM user_activity_logs ') || str_starts_with($sql, 'SELECT 1 FROM enrollments')) return [[], 0];
            if (str_starts_with($sql, 'SELECT p.*')) return [array_values($this->payments), 0];
            if (str_starts_with($sql, 'UPDATE payments SET')) {
                [$values, $index] = $this->assignments($sql, $p);
                $id = $p[$index];
                if (!isset($this->payments[$id])) return [[], 0];
                if (str_contains($sql, "AND status = 'pending'") && ($this->rejectPaymentClaim || $this->payments[$id]['status'] !== 'pending')) return [[], 0];
                $this->writes[] = $sql;
                $this->payments[$id] = array_replace($this->payments[$id], $values);
                return [[], 1];
            }
            if (str_starts_with($sql, 'UPDATE orders SET')) {
                [$values] = $this->assignments($sql, $p);
                $this->writes[] = $sql;
                $this->order = array_replace($this->order, $values);
                return [[], 1];
            }
            if (str_starts_with($sql, 'INSERT INTO payments')) {
                $id = count($this->payments) + 1;
                $this->payments[$id] = $this->payment($id, $p[1], (float) $p[3], $p[4]);
                $this->writes[] = $sql;
                return [[], 1];
            }
            if (str_starts_with($sql, 'DELETE FROM order_items')) { $this->items = []; $this->deletedItems++; $this->writes[] = $sql; return [[], 1]; }
            if (str_starts_with($sql, 'INSERT INTO order_items')) {
                $this->items[] = ['id' => 1, 'course_id' => $p[1], 'list_price' => $p[2], 'unit_price' => $p[3], 'price_overridden' => $p[4],
                    'quantity' => $p[5], 'discount' => $p[6], 'tax' => $p[7], 'total' => $p[8]];
                $this->writes[] = $sql; return [[], 1];
            }
            if (str_starts_with($sql, 'UPDATE orders o JOIN')) {
                $this->order['total'] = array_sum(array_column($this->items, 'total'));
                $this->order['subtotal'] = $this->order['total'];
                $this->writes[] = $sql; return [[], 1];
            }
            throw new RuntimeException('Unexpected isolated SQL: ' . $sql);
        }
        private function assignments(string $sql, array $p): array {
            preg_match('/ SET (.+?) WHERE /', $sql, $m);
            $values = []; $index = 0;
            foreach (explode(', ', $m[1]) as $part) {
                if (!preg_match("/^([a-z_]+) = (\?|'.*?')$/", $part, $field)) throw new RuntimeException('Unexpected SET expression');
                $values[$field[1]] = $field[2] === '?' ? $p[$index++] : trim($field[2], "'");
            }
            return [$values, $index];
        }
    }
    function check(bool $ok, string $message): void { if (!$ok) throw new RuntimeException($message); }
    function request(array $body = []): Request {
        $r = Request::capture();
        (new ReflectionProperty(Request::class, 'json'))->setValue($r, $body);
        $r->user = ['id' => 1, 'role_slug' => 'super_admin', 'permissions' => []];
        return $r;
    }
    function fresh(bool $pending = true): OrderPDO {
        $db = new OrderPDO(); DB::useConnection($db);
        if ($pending) $db->pending();
        ActivityLogger::$actions = []; CommissionService::$calls = 0; CommissionService::$fail = false;
        return $db;
    }
    function rejects(callable $action, string $part): void {
        try { $action(); } catch (HttpException $e) {
            check($e->status === 422, 'Expected validation response');
            check(str_contains($e->getMessage(), $part) || str_contains(json_encode($e->errors), $part), 'Expected current-state rejection: ' . $part);
            return;
        }
        throw new RuntimeException('Stale request incorrectly succeeded');
    }
    $passed = 0;
    function scenario(string $name, callable $test): void { global $passed; $test(); $passed++; echo "PASS {$name}\n"; }

    foreach (['confirm' => 'paid', 'fail' => 'failed', 'cancel' => 'cancelled'] as $action => $expected) {
        scenario("valid {$action} transition", static function () use ($action, $expected): void {
            $db = fresh();
            $result = OrderService::changePayment(request(['reason' => 'Fixture decision']), 'PAY-1', $action);
            check($db->payments[1]['status'] === $expected && $db->commits === 1, 'Valid transition commits');
            check(array_slice($db->locks, 0, 2) === ['order', 'payment'], 'Order is locked before payment');
            check(CommissionService::$calls === 1, 'Derived financial changes occur once');
            check($result['order']['amountPaid'] === ($action === 'confirm' ? 100.0 : 0.0), 'Readback follows payment ledger');
        });
    }
    foreach (['confirm' => 'cancelled', 'fail' => 'paid', 'cancel' => 'paid', 'duplicate-confirm' => 'paid'] as $action => $winner) {
        scenario("stale {$action} cannot overwrite {$winner}", static function () use ($action, $winner): void {
            $db = fresh(); $db->order['total'] = 1000;
            $db->beforeBegin = static function (OrderPDO $d) use ($winner): void {
                $d->payments[1]['status'] = $winner;
                $d->order['amount_paid'] = $winner === 'paid' ? 100 : 0;
            };
            rejects(static fn () => OrderService::changePayment(request(['reason' => 'Fixture decision']), 'PAY-1', $action === 'duplicate-confirm' ? 'confirm' : $action), 'Only pending payments');
            check($db->payments[1]['status'] === $winner && $db->writes === [] && CommissionService::$calls === 0, 'Winner is preserved without duplicate effects');
        });
    }
    foreach (['confirm', 'fail', 'cancel'] as $action) {
        scenario("{$action} rejects a lost conditional claim", static function () use ($action): void {
            $db = fresh(); $db->rejectPaymentClaim = true;
            rejects(static fn () => OrderService::changePayment(request(['reason' => 'Fixture decision']), 'PAY-1', $action), 'payment changed');
            check($db->writes === [] && CommissionService::$calls === 0 && $db->rollbacks === 1, 'No effects for a rejected claim');
        });
    }
    foreach (['cancelled', 'refunded'] as $closed) {
        scenario("confirmation rechecks {$closed} order", static function () use ($closed): void {
            $db = fresh(); $db->beforeBegin = static function (OrderPDO $d) use ($closed): void { $d->order['status'] = $closed; };
            rejects(static fn () => OrderService::changePayment(request(), 'PAY-1', 'confirm'), "order is {$closed}");
            check($db->payments[1]['status'] === 'pending' && $db->writes === [], 'Closed order cannot receive confirmation');
        });
    }
    scenario('confirmation uses the current payment amount', static function (): void {
        $db = fresh(); $db->beforeBegin = static function (OrderPDO $d): void { $d->payments[1]['amount'] = 200; };
        rejects(static fn () => OrderService::changePayment(request(), 'PAY-1', 'confirm'), 'over its total');
        check($db->payments[1]['status'] === 'pending' && $db->writes === [], 'Current amount is checked');
    });
    scenario('verification rechecks the current ledger row type', static function (): void {
        $db = fresh(); $db->beforeBegin = static function (OrderPDO $d): void { $d->payments[1]['type'] = 'refund'; };
        rejects(static fn () => OrderService::changePayment(request(), 'PAY-1', 'confirm'), 'Only pending payments');
        check($db->payments[1]['type'] === 'refund' && $db->writes === [], 'Refund row cannot become a payment');
    });
    scenario('stale order cancellation cannot cancel newly paid order', static function (): void {
        $db = fresh(); $db->beforeBegin = static function (OrderPDO $d): void {
            $d->payments[1]['status'] = 'paid'; $d->order['status'] = 'confirmed'; $d->order['amount_paid'] = 100;
        };
        rejects(static fn () => OrderService::cancel(request(['reason' => 'Fixture cancellation']), 'ORD-10001'), 'has payments');
        check($db->order['status'] === 'confirmed' && $db->payments[1]['status'] === 'paid' && $db->writes === [], 'Paid winner stays intact');
    });
    scenario('unpaid cancellation cancels only pending payment', static function (): void {
        $db = fresh();
        OrderService::cancel(request(['reason' => 'Fixture cancellation']), 'ORD-10001');
        check($db->order['status'] === 'cancelled' && $db->payments[1]['status'] === 'cancelled', 'Cancellation commits both transitions');
        check(array_slice($db->locks, 0, 2) === ['order', 'payment'], 'Cancellation keeps lock order');
    });
    scenario('completion cannot overwrite a concurrent refund', static function (): void {
        $db = fresh(false); $db->order['status'] = 'confirmed'; $db->order['amount_paid'] = 100;
        $db->beforeBegin = static function (OrderPDO $d): void { $d->order['status'] = 'refunded'; $d->order['amount_refunded'] = 100; };
        rejects(static fn () => OrderService::complete(request(), 'ORD-10001'), "refunded order can't be completed");
        check($db->order['status'] === 'refunded' && $db->writes === [], 'Refund winner stays intact');
    });
    scenario('confirmed order completes normally', static function (): void {
        $db = fresh(false); $db->order['status'] = 'confirmed'; $db->order['amount_paid'] = 100;
        OrderService::complete(request(), 'ORD-10001');
        check($db->order['status'] === 'completed' && $db->commits === 1, 'Ordinary completion preserved');
    });
    foreach (['paid', 'pending', 'cancelled'] as $state) {
        scenario("item edit rechecks competing {$state} state", static function () use ($state): void {
            $db = fresh(false);
            $db->beforeBegin = static function (OrderPDO $d) use ($state): void {
                if ($state === 'cancelled') $d->order['status'] = 'cancelled';
                elseif ($state === 'paid') { $d->order['amount_paid'] = 100; $d->order['status'] = 'confirmed'; }
                else $d->pending();
            };
            rejects(static fn () => OrderService::update(request(['items' => [['courseId' => 1, 'quantity' => 2]]]), 'ORD-10001'), $state === 'cancelled' ? "can't be edited" : "Items can't be changed");
            check($db->deletedItems === 0 && $db->writes === [] && $db->items[0]['total'] === 100, 'Frozen items are not deleted or repriced');
        });
    }
    scenario('unpaid item edit preserves working behavior', static function (): void {
        $db = fresh(false);
        $result = OrderService::update(request(['items' => [['courseId' => 1, 'quantity' => 2]]]), 'ORD-10001');
        check($result['order']['total'] === 200.0 && $db->items[0]['quantity'] === 2 && $db->commits === 1, 'Valid item update persists');
    });
    scenario('item edit retains the current price snapshot after another edit', static function (): void {
        $db = fresh(false); $db->beforeBegin = static function (OrderPDO $d): void { $d->items[0]['unit_price'] = 200; $d->items[0]['list_price'] = 200; };
        $result = OrderService::update(request(['items' => [['courseId' => 1, 'quantity' => 2]]]), 'ORD-10001');
        check($result['order']['total'] === 400.0 && $db->items[0]['unit_price'] === 200.0, 'Current snapshot is not replaced by stale price');
    });
    scenario('header edit rechecks newly applied referral attribution', static function (): void {
        $db = fresh(false); $db->beforeBegin = static function (OrderPDO $d): void { $d->order['source'] = 'affiliate'; $d->order['referral_id'] = 1; };
        rejects(static fn () => OrderService::update(request(['source' => 'direct']), 'ORD-10001'), "source can't change");
        check($db->order['source'] === 'affiliate' && $db->writes === [], 'Current attribution is preserved');
    });
    foreach (['cancelled', 'refunded'] as $closed) {
        scenario("payment insertion rechecks {$closed} order", static function () use ($closed): void {
            $db = fresh(false); $db->beforeBegin = static function (OrderPDO $d) use ($closed): void { $d->order['status'] = $closed; };
            rejects(static fn () => OrderService::addPayment(request(['amount' => 100, 'method' => 'cash']), 'ORD-10001'), "Payments can't be added");
            check($db->payments === [] && $db->writes === [], 'No payment appended after closure');
        });
    }
    scenario('payment insertion rechecks a competing reserved amount', static function (): void {
        $db = fresh(false); $db->beforeBegin = static function (OrderPDO $d): void { $d->pending(90); };
        rejects(static fn () => OrderService::addPayment(request(['amount' => 50, 'method' => 'cash']), 'ORD-10001'), 'most that can be paid');
        check(count($db->payments) === 1 && $db->writes === [], 'No overpayment appended');
    });
    scenario('valid direct payment still confirms the order', static function (): void {
        $db = fresh(false);
        $result = OrderService::addPayment(request(['amount' => 100, 'method' => 'cash', 'reference' => 'PAY-NEW']), 'ORD-10001');
        check($result['order']['status'] === 'confirmed' && $result['order']['amountPaid'] === 100.0 && count($db->payments) === 1, 'Valid insertion persists');
    });
    scenario('refund rechecks a competing terminal order state', static function (): void {
        $db = fresh(); $db->payments[1]['status'] = 'paid'; $db->order['status'] = 'confirmed'; $db->order['amount_paid'] = 100;
        $db->beforeBegin = static function (OrderPDO $d): void { $d->order['status'] = 'refunded'; $d->order['amount_refunded'] = 100; $d->payments[1]['refunded_amount'] = 100; };
        rejects(static fn () => OrderService::refund(request(['amount' => 100, 'reason' => 'Fixture refund']), 'ORD-10001', 'PAY-1'), "refunded order can't be refunded");
        check($db->writes === [] && $db->order['amount_refunded'] === 100, 'Competing refund is preserved');
    });
    scenario('enrollment linking cannot outlive a competing refund', static function (): void {
        $db = fresh(false); $db->order['status'] = 'confirmed'; $db->order['amount_paid'] = 100;
        $db->beforeBegin = static function (OrderPDO $d): void { $d->order['status'] = 'refunded'; };
        rejects(static fn () => OrderService::enrollItem(request(), 'ORD-10001', '1'), 'once the order is paid');
        check($db->writes === [], 'No enrollment mutation after refunded state');
    });
    scenario('derived financial failure rolls payment transition back', static function (): void {
        $db = fresh(); CommissionService::$fail = true;
        try { OrderService::changePayment(request(), 'PAY-1', 'confirm'); throw new LogicException('Expected failure'); }
        catch (RuntimeException $e) { check($e->getMessage() === 'Isolated derived-ledger failure', 'Expected collaborator failure'); }
        check($db->payments[1]['status'] === 'pending' && $db->order['amount_paid'] === 0 && $db->rollbacks === 1, 'Business transaction is atomic');
    });
    echo "{$passed} isolated order/payment transition scenarios passed.\n";
}
