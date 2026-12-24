<?php
declare(strict_types=1);

// Explicitly invoked only by audit/run-isolated-audit.ps1, never npm test.
// Real independent PDO connections and OrderService; middleware is covered by API suites.
if (getenv('DB_DATABASE') !== 'tst_partner_platform_test' || getenv('DB_HOST') !== '127.0.0.1'
    || getenv('DB_PORT') !== '3306' || getenv('APP_ENV') !== 'testing') {
    fwrite(STDERR, "Refusing database concurrency test: unexpected process target.\n");
    exit(2);
}
require dirname(__DIR__) . '/api/bootstrap.php';

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Services\OrderService;

$proofText = (string) file_get_contents(dirname(__DIR__) . '/audit/isolated-mariadb-proof.json');
$proof = json_decode(preg_replace('/^\xEF\xBB\xBF/', '', $proofText), true, 512, JSON_THROW_ON_ERROR);
$config = Config::get('database');
if ($config['database'] !== 'tst_partner_platform_test' || $config['host'] !== '127.0.0.1' || (int) $config['port'] !== 3306
    || realpath((string) DB::value('SELECT @@datadir')) !== realpath($proof['DataDirectory'])) {
    throw new RuntimeException('Refusing concurrency test: resolved server identity differs from disposable proof.');
}
if ((int) DB::value('SELECT COALESCE(MAX(enabled), 0) FROM lms_settings') !== 0) {
    throw new RuntimeException('Refusing concurrency test: LMS integration must remain disabled.');
}

function requestFor(array $body): Request {
    $_SERVER['REQUEST_METHOD'] = 'POST';
    $_SERVER['REQUEST_URI'] = '/api/test-concurrency';
    $_SERVER['REMOTE_ADDR'] = '127.0.0.1';
    $request = Request::capture();
    $request->user = DB::first("SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='super_admin' AND u.status='active' LIMIT 1");
    if (!$request->user) throw new RuntimeException('Missing fixture administrator.');
    (new ReflectionProperty(Request::class, 'json'))->setValue($request, $body);
    return $request;
}

if (($argv[1] ?? '') === 'worker') {
    DB::query('SET SESSION innodb_lock_wait_timeout = 20');
    try {
        $request = requestFor(['reason' => 'Disposable concurrency fixture']);
        if ($argv[2] === 'order-cancel') OrderService::cancel($request, $argv[3]);
        else OrderService::changePayment($request, $argv[3], $argv[2]);
        echo json_encode(['status' => 200], JSON_THROW_ON_ERROR);
    } catch (HttpException $e) {
        echo json_encode(['status' => $e->status, 'code' => $e->errorCode], JSON_THROW_ON_ERROR);
    } catch (Throwable $e) {
        echo json_encode(['status' => 500, 'exception' => get_class($e)], JSON_THROW_ON_ERROR);
    }
    exit;
}

$student = DB::first("SELECT student_code FROM students WHERE status='active' AND deleted_at IS NULL ORDER BY id LIMIT 1");
$course = DB::first("SELECT id FROM courses WHERE status='active' ORDER BY id LIMIT 1");
if (!$student || !$course) throw new RuntimeException('Missing seeded student/course fixtures.');
$results = [];
foreach (['fail', 'cancel', 'order-cancel'] as $opponent) {
    foreach ([0, 1] as $reverse) {
        $created = OrderService::create(requestFor(['studentId' => $student['student_code'], 'items' => [['courseId' => (int) $course['id']]] ]));
        $number = $created['order']['id'];
        $order = DB::first('SELECT id,total FROM orders WHERE order_number=?', [$number]);
        OrderService::addPayment(requestFor(['amount' => (string) $order['total'], 'method' => 'cash', 'status' => 'pending']), $number);
        $payment = DB::first("SELECT id,transaction_ref FROM payments WHERE order_id=? AND type='payment' AND status='pending'", [(int) $order['id']]);
        if (!$payment) throw new RuntimeException('Pending fixture payment did not persist.');
        $pdo = DB::connection();
        $pdo->beginTransaction();
        DB::first('SELECT id FROM orders WHERE id=? FOR UPDATE', [(int) $order['id']]);
        $children = [];
        try {
            $actions = $reverse ? [$opponent, 'confirm'] : ['confirm', $opponent];
            foreach ($actions as $action) {
                $target = $action === 'order-cancel' ? $number : $payment['transaction_ref'];
                $process = proc_open([PHP_BINARY, __FILE__, 'worker', $action, $target], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, dirname(__DIR__));
                if (!is_resource($process)) throw new RuntimeException('Could not start independent PDO worker.');
                fclose($pipes[0]);
                $children[] = [$process, $pipes];
            }
            $deadline = microtime(true) + 15;
            do {
                // Both actual service calls must reach the order lock before either is released.
                $waiting = (int) DB::value("SELECT COUNT(*) FROM information_schema.PROCESSLIST WHERE DB=? AND INFO LIKE 'SELECT * FROM orders WHERE id =%FOR UPDATE'", ['tst_partner_platform_test']);
                if ($waiting >= 2) break;
                usleep(20000);
            } while (microtime(true) < $deadline);
            if ($waiting < 2) throw new RuntimeException('Could not prove both service workers reached the held order lock.');
            $pdo->commit();
            $responses = [];
            foreach ($children as [$process, $pipes]) {
                $output = stream_get_contents($pipes[1]);
                $errors = stream_get_contents($pipes[2]);
                fclose($pipes[1]); fclose($pipes[2]);
                $exit = proc_close($process);
                if ($exit !== 0 || $errors !== '') throw new RuntimeException('PDO worker failed unexpectedly.');
                $responses[] = json_decode($output, true, 512, JSON_THROW_ON_ERROR);
            }
            $children = [];
            $statuses = array_column($responses, 'status'); sort($statuses);
            if ($statuses !== [200, 422]) throw new RuntimeException('Expected exactly one successful transition and one rejected stale transition.');
            $persisted = DB::first('SELECT o.status AS order_status,o.amount_paid,o.total,p.status AS payment_status FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND p.id=?', [(int) $order['id'], (int) $payment['id']]);
            $paid = $persisted['payment_status'] === 'paid';
            $expectedPayment = $paid ? 'paid' : ($opponent === 'fail' ? 'failed' : 'cancelled');
            $expectedOrder = $paid ? 'confirmed' : ($opponent === 'order-cancel' ? 'cancelled' : 'pending');
            if ((float) $persisted['amount_paid'] !== ($paid ? (float) $persisted['total'] : 0.0)
                || $persisted['payment_status'] !== $expectedPayment
                || $persisted['order_status'] !== $expectedOrder) {
                throw new RuntimeException('Persisted payment/order totals contradict the winning transition.');
            }
            if ((int) DB::value('SELECT COUNT(*) FROM payments WHERE order_id=?', [(int) $order['id']]) !== 1) throw new RuntimeException('Duplicate payment row.');
            $results[] = ['opponent' => $opponent, 'reverseLaunch' => (bool) $reverse, 'statuses' => $statuses, 'persisted' => $persisted];
        } finally {
            if ($pdo->inTransaction()) $pdo->rollBack();
            foreach ($children as [$process, $pipes]) {
                if (is_resource($process)) proc_terminate($process);
                foreach ($pipes as $pipe) if (is_resource($pipe)) fclose($pipe);
                if (is_resource($process)) proc_close($process);
            }
        }
    }
}
file_put_contents(dirname(__DIR__) . '/audit/order-concurrency-db-results.json', json_encode(['target' => 'tst_partner_platform_test@127.0.0.1:3306', 'passed' => count($results), 'failed' => 0, 'results' => $results], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR) . "\n");
echo count($results) . " real-PDO concurrency scenarios passed; persisted order/payment state read back.\n";
