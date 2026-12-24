<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Str;
use App\Middleware\PermissionMiddleware;

/**
 * Orders & payments (`orders`, `order_items`, `payments`). All money rules live here:
 *  - item prices are snapshotted from the course when the item is created (React prices are
 *    ignored unless the user may override them), and never recalculated afterwards;
 *  - `payments` is a ledger: payments and refunds are rows; nothing is deleted or edited once paid;
 *  - the order's paid / refunded amounts, payment status and status are always recalculated
 *    here from the ledger (`recalculate()`), never taken from the client.
 * Lifecycle: pending → confirmed (fully paid) → completed; pending → cancelled (nothing paid);
 * confirmed/completed → refunded (fully refunded).
 * Commissions and loyalty points are synced in afterFinancialChange(); wallets follow commissions.
 */
final class OrderService
{
    public const STATUSES = ['pending', 'confirmed', 'completed', 'cancelled', 'refunded'];
    public const PAYMENT_STATUSES = ['unpaid', 'partially_paid', 'paid', 'partially_refunded', 'refunded'];
    public const METHODS = ['card' => 'Card', 'bank_transfer' => 'Bank transfer', 'jazzcash' => 'JazzCash', 'easypaisa' => 'Easypaisa', 'cash' => 'Cash'];
    public const SOURCES = [
        'direct' => 'Direct', 'online' => 'Online checkout', 'admin' => 'Admin', 'sales' => 'Sales agent',
        'affiliate' => 'Affiliate', 'referral' => 'Referral',
    ];
    private const PAGE_SIZES = [10, 20, 25, 50, 100];
    private const MAX_ITEMS = 20;
    private const MAX_QUANTITY = 100;

    private const FROM = ' FROM orders o
          LEFT JOIN students s ON s.id = o.student_id
          LEFT JOIN affiliates a ON a.id = o.affiliate_id
          LEFT JOIN users au ON au.id = a.user_id
          LEFT JOIN sales_orders so ON so.order_id = o.id
          LEFT JOIN users sa ON sa.id = so.sales_agent_id';

    private const COLUMNS = "SELECT o.*, s.student_code, s.full_name AS student_name, s.email AS student_email,
               s.phone AS student_phone, s.status AS student_status,
               a.partner_code AS affiliate_code, au.full_name AS affiliate_name,
               so.sales_agent_id, sa.full_name AS sales_agent_name,
               (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
               (SELECT c.title FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS first_course_title,
               (SELECT c.id FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS first_course_id,
               (SELECT c.code FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS first_course_code,
               (SELECT p.transaction_ref FROM payments p WHERE p.order_id = o.id AND p.type = 'payment' ORDER BY p.id DESC LIMIT 1) AS last_payment_ref,
               (SELECT MAX(p.paid_at) FROM payments p WHERE p.order_id = o.id AND p.type = 'payment' AND p.paid_at IS NOT NULL) AS last_paid_at,
               (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.order_id = o.id AND p.type = 'payment' AND p.status = 'pending') AS pending_amount,
               (SELECT r.reason FROM payments r WHERE r.order_id = o.id AND r.type = 'refund' ORDER BY r.id DESC LIMIT 1) AS last_refund_reason,
               (SELECT pp.transaction_ref FROM payments pp WHERE pp.order_id = o.id AND pp.type = 'payment' AND pp.status = 'pending' ORDER BY pp.id LIMIT 1) AS pending_payment_ref,
               (SELECT pp.amount FROM payments pp WHERE pp.order_id = o.id AND pp.type = 'payment' AND pp.status = 'pending' ORDER BY pp.id LIMIT 1) AS pending_payment_amount";

    // ------------------------------------------------------------------ queries

    /** GET /api/orders — server-side search, filters, sorting and pagination. */
    public static function list(Request $request): array
    {
        [$where, $params] = self::filters($request, false);
        $dir = strtolower((string) ($request->query('direction') ?? $request->query('dir', 'desc'))) === 'asc' ? 'ASC' : 'DESC';
        $order = match ((string) $request->query('sort', 'date')) {
            'amount', 'total' => "o.total {$dir}",
            'number', 'id' => "o.id {$dir}",
            'student' => "s.full_name {$dir}",
            'status' => "FIELD(o.status, 'pending', 'confirmed', 'completed', 'refunded', 'cancelled') {$dir}",
            'paid' => "o.amount_paid {$dir}",
            default => "o.placed_at {$dir}",
        };
        $sqlWhere = ' WHERE ' . implode(' AND ', $where);
        $total = (int) DB::value('SELECT COUNT(*)' . self::FROM . $sqlWhere, $params);
        $perPage = (int) $request->query('per_page', '10');
        $perPage = in_array($perPage, self::PAGE_SIZES, true) ? $perPage : 10;
        $pages = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) $request->query('page', '1')), $pages);
        $rows = DB::all(
            self::COLUMNS . self::FROM . $sqlWhere . " ORDER BY {$order}, o.id DESC LIMIT :limit OFFSET :offset",
            $params + ['limit' => $perPage, 'offset' => ($page - 1) * $perPage],
        );
        return [
            'items' => array_map([self::class, 'present'], $rows),
            'pagination' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'totalPages' => $pages],
            'stats' => self::stats($request),
        ];
    }

    /**
     * @return array{0: list<string>, 1: array<string, mixed>}
     * $datesOnly: just the date range (the KPI cards describe the period, before other filters).
     */
    private static function filters(Request $request, bool $datesOnly): array
    {
        $where = ['1 = 1'];
        $params = [];
        // A sales agent (orders.view) only ever sees the orders they sold.
        if (SalesService::isAgent($request)) {
            $where[] = 'EXISTS (SELECT 1 FROM sales_orders sx WHERE sx.order_id = o.id AND sx.sales_agent_id = :own_agent)';
            $params['own_agent'] = $request->userId();
        }
        foreach (['date_from' => '>=', 'date_to' => '<='] as $key => $op) {
            $v = (string) $request->query($key, '');
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) && checkdate((int) substr($v, 5, 2), (int) substr($v, 8, 2), (int) substr($v, 0, 4))) {
                $where[] = "o.placed_at {$op} :{$key}";
                $params[$key] = $v . ($op === '>=' ? ' 00:00:00' : ' 23:59:59');
            }
        }
        if ($datesOnly) {
            return [$where, $params];
        }
        $q = trim((string) ($request->query('search') ?? $request->query('q', '')));
        if ($q !== '') {
            $like = '%' . addcslashes(mb_substr($q, 0, 80), '%_\\') . '%';
            $where[] = "(o.order_number LIKE :q1 OR s.full_name LIKE :q2 OR s.email LIKE :q3 OR s.student_code LIKE :q4
                         OR EXISTS (SELECT 1 FROM order_items qi JOIN courses qc ON qc.id = qi.course_id
                                     WHERE qi.order_id = o.id AND (qc.title LIKE :q5 OR qc.code LIKE :q6))
                         OR EXISTS (SELECT 1 FROM payments qp WHERE qp.order_id = o.id AND qp.transaction_ref LIKE :q7))";
            foreach (['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'] as $k) {
                $params[$k] = $like;
            }
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, self::STATUSES, true)) {
            $where[] = 'o.status = :status';
            $params['status'] = $status;
        }
        $pay = (string) $request->query('payment_status', '');
        if (in_array($pay, self::PAYMENT_STATUSES, true)) {
            $where[] = 'o.payment_status = :pay';
            $params['pay'] = $pay;
        } elseif ($pay === 'refunded_any') {
            $where[] = "o.payment_status IN ('partially_refunded', 'refunded')";
        } elseif ($pay === 'awaiting_verification') {
            $where[] = "EXISTS (SELECT 1 FROM payments wp WHERE wp.order_id = o.id AND wp.type = 'payment' AND wp.status = 'pending')";
        }
        $student = trim((string) ($request->query('student_id') ?? $request->query('student', '')));
        if ($student !== '') {
            $where[] = 's.student_code = :student';
            $params['student'] = $student;
        }
        $course = trim((string) ($request->query('course_id') ?? $request->query('course', '')));
        if ($course !== '' && $course !== 'all') {
            $where[] = 'EXISTS (SELECT 1 FROM order_items ci JOIN courses cc ON cc.id = ci.course_id WHERE ci.order_id = o.id AND '
                . (ctype_digit($course) ? 'cc.id = :course)' : 'cc.code = :course)');
            $params['course'] = ctype_digit($course) ? (int) $course : $course;
        }
        $method = (string) $request->query('payment_method', '');
        if (isset(self::METHODS[$method])) {
            $where[] = '(o.payment_method = :method OR EXISTS (SELECT 1 FROM payments mp WHERE mp.order_id = o.id AND mp.type = \'payment\' AND mp.method = :method2))';
            $params['method'] = $method;
            $params['method2'] = $method;
        }
        $source = (string) $request->query('source', '');
        if (isset(self::SOURCES[$source])) {
            $where[] = 'o.source = :source';
            $params['source'] = $source;
        }
        $affiliate = (string) $request->query('affiliate', '');
        if ($affiliate === 'none') {
            $where[] = 'o.affiliate_id IS NULL';
        } elseif (ctype_digit($affiliate)) {
            $where[] = 'o.affiliate_id = :affiliate';
            $params['affiliate'] = (int) $affiliate;
        }
        $agent = (string) $request->query('sales_agent', '');
        if ($agent === 'none') {
            $where[] = 'so.sales_agent_id IS NULL';
        } elseif (ctype_digit($agent)) {
            $where[] = 'so.sales_agent_id = :agent';
            $params['agent'] = (int) $agent;
        }
        return [$where, $params];
    }

    /** KPI figures for the selected date range. */
    public static function stats(Request $request): array
    {
        [$where, $params] = self::filters($request, true);
        $row = DB::first(
            "SELECT COUNT(*) AS total,
                    SUM(o.status = 'pending') AS pending, SUM(o.status = 'confirmed') AS confirmed,
                    SUM(o.status = 'completed') AS completed, SUM(o.status = 'cancelled') AS cancelled,
                    SUM(o.status = 'refunded') AS refunded, SUM(o.payment_status = 'partially_refunded') AS partially_refunded,
                    SUM(o.payment_status IN ('paid', 'partially_refunded')) AS paid,
                    SUM(o.status = 'pending' AND o.payment_status = 'partially_paid') AS partially_paid,
                    COALESCE(SUM((SELECT COUNT(*) FROM payments fp WHERE fp.order_id = o.id AND fp.type = 'payment' AND fp.status = 'failed')), 0) AS failed_payments,
                    COALESCE(SUM(o.amount_paid - o.amount_refunded), 0) AS revenue,
                    COALESCE(SUM(o.amount_refunded), 0) AS refunded_amount,
                    COALESCE(SUM(CASE WHEN o.status = 'pending' THEN o.total - o.amount_paid END), 0) AS pending_amount,
                    COALESCE(SUM(CASE WHEN o.status = 'cancelled' THEN o.total END), 0) AS cancelled_amount,
                    COALESCE(SUM(CASE WHEN o.status IN ('confirmed', 'completed') THEN o.amount_paid - o.amount_refunded END), 0) AS settled_amount,
                    SUM(EXISTS (SELECT 1 FROM payments wp WHERE wp.order_id = o.id AND wp.type = 'payment' AND wp.status = 'pending')) AS awaiting_verification
               FROM orders o WHERE " . implode(' AND ', $where),
            $params,
        ) ?? [];
        $int = static fn ($k) => (int) ($row[$k] ?? 0);
        $money = static fn ($k) => round((float) ($row[$k] ?? 0), 2);
        return [
            'total' => $int('total'), 'pending' => $int('pending'), 'confirmed' => $int('confirmed'),
            'completed' => $int('completed'), 'cancelled' => $int('cancelled'), 'refunded' => $int('refunded'),
            'partiallyRefunded' => $int('partially_refunded'), 'paid' => $int('paid'),
            'awaitingVerification' => $int('awaiting_verification'), 'partiallyPaid' => $int('partially_paid'),
            'failedPayments' => $int('failed_payments'),
            'revenue' => $money('revenue'), 'refundedAmount' => $money('refunded_amount'),
            'pendingAmount' => $money('pending_amount'), 'cancelledAmount' => $money('cancelled_amount'),
            'settledAmount' => $money('settled_amount'),
        ];
    }

    /** GET /api/orders/options — what the create form and filters offer. */
    public static function options(Request $request): array
    {
        return [
            'courses' => array_map(static fn ($c) => [
                'id' => (int) $c['id'], 'code' => $c['code'], 'title' => $c['title'], 'status' => $c['status'],
                'price' => (float) $c['price'], 'effectivePrice' => self::coursePrice($c),
            ], DB::all('SELECT id, code, title, status, price, sale_price FROM courses ORDER BY title')),
            'affiliates' => array_map(static fn ($a) => ['id' => (int) $a['id'], 'name' => $a['full_name'], 'code' => $a['partner_code'], 'status' => $a['status']],
                DB::all('SELECT a.id, a.partner_code, a.status, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id ORDER BY u.full_name')),
            'salesAgents' => array_map(static fn ($s) => ['id' => (int) $s['id'], 'name' => $s['full_name']],
                DB::all('SELECT DISTINCT u.id, u.full_name FROM sales_orders so JOIN users u ON u.id = so.sales_agent_id ORDER BY u.full_name')),
            'methods' => array_map(static fn ($id, $label) => ['id' => $id, 'label' => $label], array_keys(self::METHODS), self::METHODS),
            'sources' => array_map(static fn ($id, $label) => ['id' => $id, 'label' => $label], array_keys(self::SOURCES), self::SOURCES),
            'statuses' => self::STATUSES,
            'paymentStatuses' => self::PAYMENT_STATUSES,
            'taxRate' => self::taxRate(),
            'adminRefundLimit' => self::refundLimit(),
            'canOverridePrice' => PermissionMiddleware::allows($request, 'orders.override_price'),
        ];
    }

    /** GET /api/orders/{id} — customer, items (with enrollment links), payments, totals and history. */
    public static function show(string $number): array
    {
        $o = self::find($number);
        $oid = (int) $o['id'];
        $items = DB::all(
            "SELECT oi.*, c.code AS course_code, c.title AS course_title, c.status AS course_status,
                    e.enrollment_code, e.status AS enrollment_status, e.enrolled_at
               FROM order_items oi JOIN courses c ON c.id = oi.course_id
               LEFT JOIN enrollments e ON e.order_item_id = oi.id
              WHERE oi.order_id = ? ORDER BY oi.id",
            [$oid],
        );
        $payments = DB::all(
            'SELECT p.*, u.full_name AS created_by_name, par.transaction_ref AS parent_ref
               FROM payments p LEFT JOIN users u ON u.id = p.created_by LEFT JOIN payments par ON par.id = p.parent_id
              WHERE p.order_id = ? ORDER BY p.id',
            [$oid],
        );
        $logs = DB::all(
            "SELECT l.id, l.action, l.description, l.created_at, a.full_name AS actor
               FROM user_activity_logs l LEFT JOIN users a ON a.id = l.user_id
              WHERE l.target_type = 'order' AND l.target_id = ? ORDER BY l.created_at DESC, l.id DESC LIMIT 100",
            [$oid],
        );
        $events = array_map(static fn ($l) => [
            'id' => 'log-' . $l['id'],
            'kind' => match (true) {
                $l['action'] === 'orders.created' => 'created',
                $l['action'] === 'orders.cancelled' => 'cancel',
                in_array($l['action'], ['orders.refunded', 'payments.refunded'], true) => 'refund',
                $l['action'] === 'payments.failed' => 'failed',
                in_array($l['action'], ['payments.confirmed'], true) => 'paid',
                str_starts_with($l['action'], 'payments.') => 'payment',
                str_contains($l['action'], 'enroll') => 'enrollment',
                default => 'note',
            },
            'text' => $l['description'],
            'actor' => $l['actor'] ?? 'System',
            'at' => AuthService::iso($l['created_at']),
        ], $logs);
        if (!array_filter($logs, static fn ($l) => $l['action'] === 'orders.created')) {
            $events[] = ['id' => 'created', 'kind' => 'created', 'text' => "Order {$o['order_number']} placed", 'actor' => 'System', 'at' => AuthService::iso($o['placed_at'])];
        }
        return [
            'order' => self::present($o),
            'customer' => [
                'id' => $o['student_code'], 'name' => $o['student_name'], 'email' => (string) $o['student_email'],
                'phone' => (string) $o['student_phone'], 'status' => $o['student_status'],
            ],
            'items' => array_map(static fn ($i) => [
                'id' => (int) $i['id'],
                'courseId' => (int) $i['course_id'],
                'courseCode' => $i['course_code'],
                'courseTitle' => $i['course_title'],
                'courseStatus' => $i['course_status'],
                'listPrice' => $i['list_price'] === null ? null : (float) $i['list_price'],
                'unitPrice' => (float) $i['unit_price'],
                'priceOverridden' => (bool) $i['price_overridden'],
                'quantity' => (int) $i['quantity'],
                'discount' => (float) $i['discount'],
                'tax' => (float) $i['tax'],
                'total' => (float) $i['total'],
                'enrollment' => $i['enrollment_code'] ? [
                    'id' => $i['enrollment_code'], 'status' => $i['enrollment_status'], 'enrolledAt' => AuthService::iso($i['enrolled_at']),
                ] : null,
            ], $items),
            'payments' => array_map([self::class, 'presentPayment'], $payments),
            'events' => $events,
        ];
    }

    // ------------------------------------------------------------------ create / update

    /** POST /api/orders — one transaction: order, items (price snapshot), optional payment, totals, log. */
    public static function create(Request $request): array
    {
        $errors = [];
        $studentCode = $request->str('studentId');
        $student = $studentCode !== '' ? DB::first('SELECT id, student_code, full_name, status FROM students WHERE student_code = ? AND deleted_at IS NULL', [$studentCode]) : null;
        if (!$student) {
            $errors['studentId'] = $studentCode === '' ? 'Select a student.' : 'Choose an existing student.';
        }
        $items = self::readItems($request, $errors, []);
        [$method, $source, $coupon, $notes] = self::readHeader($request, $errors, null);
        // Affiliate attribution comes only from the learner's live referral — never from the request.
        $attribution = $student ? ReferralService::attributionForStudent((int) $student['id']) : null;
        if ($attribution) {
            $source = 'affiliate';
        } elseif ($source === 'affiliate' && $student) {
            $errors['source'] = "This learner has no live affiliate referral, so the order can't be marked as an affiliate sale.";
        }
        $placed = self::readDate($request->str('placedAt'), 'placedAt', $errors, true);

        // Optional first payment recorded with the order (e.g. paid at the counter).
        $payment = $request->input('payment');
        $paymentIn = null;
        if (is_array($payment) && $payment) {
            if (!PermissionMiddleware::allows($request, 'payments.create')) {
                throw HttpException::forbidden("You don't have permission to record payments.");
            }
            $paymentIn = self::readPayment($payment, $errors, 'payment.');
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }

        $orderId = DB::transaction(function () use ($request, $student, $items, $method, $source, $attribution, $coupon, $notes, $placed, $paymentIn): int {
            $by = $request->userId() ?: null;
            DB::query(
                'INSERT INTO orders (uuid, order_number, student_id, affiliate_id, referral_id, attributed_at, currency, status, payment_status, payment_method,
                        source, coupon_code, placed_at, notes, created_by, updated_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, \'pending\', \'unpaid\', ?, ?, ?, ?, ?, ?, ?)',
                [Str::uuid(), 'TMP-' . bin2hex(random_bytes(8)), (int) $student['id'], $attribution['affiliate_id'] ?? null, $attribution['id'] ?? null,
                    $attribution ? DB::now() : null, 'PKR', $method, $source, $coupon, $placed ?? DB::now(), $notes ?: null, $by, $by],
            );
            $orderId = DB::lastId();
            DB::query("UPDATE orders SET order_number = CONCAT('ORD-', 10000 + id) WHERE id = ?", [$orderId]);
            self::insertItems($orderId, $items);
            self::recalculateTotals($orderId);
            $number = (string) DB::value('SELECT order_number FROM orders WHERE id = ?', [$orderId]);
            $total = (float) DB::value('SELECT total FROM orders WHERE id = ?', [$orderId]);
            ActivityLogger::log(
                $request, 'orders.created',
                "Created order {$number} for {$student['full_name']} ({$student['student_code']}) · " . count($items) . ' ' . (count($items) === 1 ? 'item' : 'items')
                    . ' · PKR ' . number_format($total, 2),
                $orderId, ['student' => $student['student_code'], 'items' => count($items), 'total' => $total, 'source' => $source,
                    'referral' => $attribution ? ReferralService::number($attribution['id']) : null], null, 'order',
            );
            if ($attribution) {
                ActivityLogger::log($request, 'referrals.order_attributed', "Order {$number} attributed to referral " . ReferralService::number($attribution['id']),
                    $attribution['id'], ['order' => $number], null, 'referral');
            }
            if ($paymentIn) {
                self::insertPayment($request, $orderId, $paymentIn);
            }
            self::recalculate($request, $orderId);
            return $orderId;
        });
        return self::show((string) DB::value('SELECT order_number FROM orders WHERE id = ?', [$orderId]));
    }

    /**
     * An order a sales agent sold (SalesOrderService) — one course, priced from the course like
     * every order (a discount needs orders.override_price), with the learner's affiliate
     * attribution kept as it is (it coexists with the sales attribution, never replaced). The
     * sales_orders row is written before the money is recalculated, so the agent's commission
     * follows the same transaction. A payment recorded by an agent is always "pending"
     * (awaiting verification by staff with payments.create). Runs in the caller's transaction.
     * @param array{amount: float, method: string}|null $payment
     */
    public static function createForSales(Request $request, int $studentId, int $courseId, float $discount, ?string $method, string $notes,
        int $agentId, int $leadId, string $rate, ?array $payment, ?string $requestKey = null): int
    {
        $course = DB::first('SELECT id, code, title, status, price, sale_price FROM courses WHERE id = ?', [$courseId]);
        if (!$course || $course['status'] !== 'active') {
            throw HttpException::validation(['course' => 'Choose an active course.'], 'Choose an active course.');
        }
        if ($method !== null && !isset(self::METHODS[$method])) {
            throw HttpException::validation(['method' => 'Choose how they paid.'], 'Choose how they paid.');
        }
        $list = (float) $course['price'];
        $unit = self::coursePrice($course);
        $discount = round($discount, 2);
        if ($discount < 0) {
            throw HttpException::validation(['discount' => 'Enter a discount of PKR 0 or more.'], 'Enter a discount of PKR 0 or more.');
        }
        if ($discount > 0 && !PermissionMiddleware::allows($request, 'orders.override_price')) {
            throw HttpException::validation(['discount' => 'Discounts need manager approval — ask TST to apply it.'], 'Discounts need manager approval.');
        }
        if ($discount > $unit * 0.5) {
            throw HttpException::validation(['discount' => 'Discounts above 50% need manager approval.'], 'Discounts above 50% need manager approval.');
        }
        $tax = round(($unit - $discount) * self::taxRate() / 100, 2);
        $item = ['courseId' => (int) $course['id'], 'listPrice' => $list, 'unitPrice' => round($unit, 2), 'overridden' => false,
            'quantity' => 1, 'discount' => $discount, 'tax' => $tax, 'total' => round($unit - $discount + $tax, 2)];
        $student = DB::first('SELECT id, student_code, full_name FROM students WHERE id = ? AND deleted_at IS NULL', [$studentId]);
        if (!$student) {
            throw HttpException::validation(['leadId' => 'Choose an existing customer.'], 'Choose an existing customer.');
        }
        // The learner's own live referral decides affiliate attribution, as for any order.
        $attribution = ReferralService::attributionForStudent($studentId);
        $by = $request->userId() ?: null;
        DB::query(
            'INSERT INTO orders (uuid, order_number, student_id, affiliate_id, referral_id, attributed_at, currency, status, payment_status, payment_method,
                    source, placed_at, notes, created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, \'PKR\', \'pending\', \'unpaid\', ?, \'sales\', ?, ?, ?, ?)',
            [Str::uuid(), 'TMP-' . bin2hex(random_bytes(8)), $studentId, $attribution['affiliate_id'] ?? null, $attribution['id'] ?? null,
                $attribution ? DB::now() : null, $method, DB::now(), $notes ?: null, $by, $by],
        );
        $orderId = DB::lastId();
        DB::query("UPDATE orders SET order_number = CONCAT('ORD-', 10000 + id) WHERE id = ?", [$orderId]);
        self::insertItems($orderId, [$item]);
        self::recalculateTotals($orderId);
        try {
            DB::query('INSERT INTO sales_orders (order_id, sales_agent_id, lead_id, commission_rate, request_key, created_by) VALUES (?, ?, ?, ?, ?, ?)',
                [$orderId, $agentId, $leadId, $rate, $requestKey, $by]);
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000' && str_contains($e->getMessage(), 'uq_sales_orders_request')) {
                throw new HttpException(409, 'This order was already submitted.');
            }
            throw $e;
        }
        $number = (string) DB::value('SELECT order_number FROM orders WHERE id = ?', [$orderId]);
        $total = (float) DB::value('SELECT total FROM orders WHERE id = ?', [$orderId]);
        ActivityLogger::log($request, 'orders.created',
            "Created order {$number} for {$student['full_name']} ({$student['student_code']}) · 1 item · PKR " . number_format($total, 2) . ' · sold by a sales agent',
            $orderId, ['student' => $student['student_code'], 'items' => 1, 'total' => $total, 'source' => 'sales', 'lead' => SalesService::leadNumber($leadId),
                'referral' => $attribution ? ReferralService::number($attribution['id']) : null], null, 'order');
        if ($attribution) {
            ActivityLogger::log($request, 'referrals.order_attributed', "Order {$number} attributed to referral " . ReferralService::number($attribution['id']),
                $attribution['id'], ['order' => $number], null, 'referral');
        }
        if ($payment && $payment['amount'] > 0) {
            self::insertPayment($request, $orderId, ['amount' => min($payment['amount'], $total), 'method' => $payment['method'], 'status' => 'pending',
                'reference' => '', 'notes' => 'Recorded by the sales agent — awaiting verification', 'paidAt' => null]);
        }
        self::recalculate($request, $orderId);
        return $orderId;
    }

    /** Records an agent-reported payment (always pending verification) on their own order. */
    public static function addSalesPayment(Request $request, int $orderId, float $amount, string $method): void
    {
        if (!isset(self::METHODS[$method])) {
            throw HttpException::validation(['method' => 'Choose how they paid.'], 'Choose how they paid.');
        }
        self::insertPayment($request, $orderId, ['amount' => round($amount, 2), 'method' => $method, 'status' => 'pending', 'reference' => '',
            'notes' => 'Recorded by the sales agent — awaiting verification', 'paidAt' => null]);
        self::recalculate($request, $orderId);
    }

    /**
     * PUT /api/orders/{id} — notes, source, affiliate and coupon; items only while the order is
     * pending with nothing paid or awaiting verification (financial records are frozen after that).
     */
    public static function update(Request $request, string $number): array
    {
        $o = self::find($number);
        $body = $request->input();
        $errors = [];
        foreach (['studentId' => (string) $o['student_code'], 'orderNumber' => $o['order_number'], 'uuid' => $o['uuid'],
            'total' => null, 'amountPaid' => null, 'status' => null, 'paymentStatus' => null] as $key => $current) {
            if (array_key_exists($key, $body) && ($current === null || strcasecmp(trim((string) (is_scalar($body[$key]) ? $body[$key] : '')), $current) !== 0)) {
                $errors[$key] = match ($key) {
                    'status' => 'Use the cancel, complete or refund actions to change the status.',
                    'paymentStatus', 'amountPaid' => 'Payment status is calculated from the recorded payments.',
                    'total' => 'Totals are calculated from the order items.',
                    default => "This can't be changed.",
                };
            }
        }
        if (in_array($o['status'], ['cancelled', 'refunded'], true)) {
            throw HttpException::validation(['status' => "A {$o['status']} order can't be edited."], "A {$o['status']} order can't be edited.");
        }
        [$method, $source, $coupon, $notes] = self::readHeader($request, $errors, $o);
        if ($o['referral_id'] !== null && $source !== $o['source']) {
            $errors['source'] = "This order is attributed to an affiliate referral; its source can't change.";
        } elseif ($source === 'affiliate' && $o['source'] !== 'affiliate') {
            $errors['source'] = "Affiliate orders come from a learner's referral and can't be set by hand.";
        }
        $items = null;
        if (array_key_exists('items', $body)) {
            $locked = (float) $o['amount_paid'] > 0 || (float) DB::value("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = ? AND type = 'payment' AND status = 'pending'", [(int) $o['id']]) > 0
                || $o['status'] !== 'pending';
            if ($locked) {
                $errors['items'] = "Items can't be changed once a payment has been recorded. Cancel or refund the order instead.";
            } else {
                $existing = [];
                foreach (DB::all('SELECT course_id, unit_price, list_price, price_overridden FROM order_items WHERE order_id = ?', [(int) $o['id']]) as $row) {
                    $existing[(int) $row['course_id']] = $row;
                }
                $items = self::readItems($request, $errors, $existing);
            }
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }

        $changes = [];
        $sets = [];
        foreach (['payment_method' => [$method, 'paymentMethod'], 'source' => [$source, 'source'],
            'coupon_code' => [$coupon, 'couponCode'], 'notes' => [$notes ?: null, 'notes']] as $col => [$value, $field]) {
            if (array_key_exists($field, $body) && (string) $value !== (string) $o[$col]) {
                $sets[$col] = $value;
                $changes[] = $field;
            }
        }
        if ($items !== null) {
            $changes[] = 'items';
        }
        if (!$changes) {
            return self::show($number);
        }
        DB::transaction(function () use ($request, $o, $sets, $items, $changes): void {
            $o = self::lockOrder($o);
            $oid = (int) $o['id'];
            if (in_array($o['status'], ['cancelled', 'refunded'], true)) {
                throw HttpException::validation(['status' => "A {$o['status']} order can't be edited."], "A {$o['status']} order can't be edited.");
            }
            if (isset($sets['source']) && $o['referral_id'] !== null && $sets['source'] !== $o['source']) {
                throw HttpException::validation(['source' => "This order is attributed to an affiliate referral; its source can't change."], 'Validation failed.');
            }
            if ($items !== null) {
                $pending = (float) DB::value("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = ? AND type = 'payment' AND status = 'pending'", [$oid]);
                if ((float) $o['amount_paid'] > 0 || $pending > 0 || $o['status'] !== 'pending') {
                    throw HttpException::validation(['items' => "Items can't be changed once a payment has been recorded. Cancel or refund the order instead."], 'Validation failed.');
                }
                // Another editor may have changed the price snapshot while this request waited.
                $existing = [];
                foreach (DB::all('SELECT course_id, unit_price, list_price, price_overridden FROM order_items WHERE order_id = ?', [$oid]) as $row) {
                    $existing[(int) $row['course_id']] = $row;
                }
                $errors = [];
                $items = self::readItems($request, $errors, $existing);
                if ($errors) {
                    throw HttpException::validation($errors, 'Validation failed.');
                }
            }
            $sets['updated_by'] = $request->userId() ?: null;
            DB::query('UPDATE orders SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?', [...array_values($sets), $oid]);
            if ($items !== null) {
                if (DB::value('SELECT 1 FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id WHERE oi.order_id = ?', [$oid])) {
                    throw HttpException::validation(['items' => "Items linked to enrollments can't be replaced."], 'Validation failed.');
                }
                DB::query('DELETE FROM order_items WHERE order_id = ?', [$oid]);
                self::insertItems($oid, $items);
                self::recalculateTotals($oid);
            }
            ActivityLogger::log($request, 'orders.updated', "Updated order {$o['order_number']}", $oid, ['fields' => $changes], null, 'order');
            self::recalculate($request, $oid);
        });
        return self::show($number);
    }

    /** POST /api/orders/{id}/cancel {reason} — only while nothing has been paid (net). */
    public static function cancel(Request $request, string $number): array
    {
        $o = self::find($number);
        $reason = $request->str('reason');
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw HttpException::validation(['reason' => $reason === '' ? 'Give a reason for the cancellation.' : 'Keep the reason under 255 characters.'], 'Validation failed.');
        }
        DB::transaction(function () use ($request, $o, $reason): void {
            $o = self::lockOrder($o);
            if (!in_array($o['status'], ['pending', 'confirmed'], true)) {
                throw self::rule("A {$o['status']} order can't be cancelled.");
            }
            if ((float) $o['amount_paid'] - (float) $o['amount_refunded'] > 0) {
                throw self::rule('This order has payments. Refund them before cancelling — paid orders are refunded, not cancelled.');
            }
            $oid = (int) $o['id'];
            $pending = DB::all("SELECT id, transaction_ref FROM payments WHERE order_id = ? AND type = 'payment' AND status = 'pending' FOR UPDATE", [$oid]);
            foreach ($pending as $p) {
                DB::query("UPDATE payments SET status = 'cancelled', reason = ?, updated_by = ? WHERE id = ? AND status = 'pending'", [$reason, $request->userId() ?: null, (int) $p['id']]);
                ActivityLogger::log($request, 'payments.cancelled', "Cancelled pending payment {$p['transaction_ref']} on {$o['order_number']}", $oid,
                    ['payment' => $p['transaction_ref']], null, 'order');
            }
            DB::query("UPDATE orders SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_by = ? WHERE id = ?",
                [DB::now(), $reason, $request->userId() ?: null, $oid]);
            ActivityLogger::log($request, 'orders.cancelled', "Cancelled order {$o['order_number']} — {$reason}", $oid,
                ['from' => $o['status'], 'to' => 'cancelled', 'reason' => $reason], null, 'order');
            // A cancelled order is never a conversion and never earns a commission.
            self::afterFinancialChange($request, $oid, $o['referral_id'] === null ? null : (int) $o['referral_id']);
        });
        return self::show($number);
    }

    /** POST /api/orders/{id}/complete — a confirmed (fully paid) order is fulfilled. */
    public static function complete(Request $request, string $number): array
    {
        $o = self::find($number);
        DB::transaction(function () use ($request, $o): void {
            $o = self::lockOrder($o);
            if ($o['status'] !== 'confirmed') {
                throw self::rule($o['status'] === 'pending'
                    ? 'The order has to be fully paid (confirmed) before it can be completed.'
                    : "A {$o['status']} order can't be completed.");
            }
            DB::query("UPDATE orders SET status = 'completed', completed_at = ?, updated_by = ? WHERE id = ?", [DB::now(), $request->userId() ?: null, (int) $o['id']]);
            ActivityLogger::log($request, 'orders.status_changed', "Order {$o['order_number']} completed", (int) $o['id'],
                ['from' => 'confirmed', 'to' => 'completed'], null, 'order');
            self::afterFinancialChange($request, (int) $o['id'], $o['referral_id'] === null ? null : (int) $o['referral_id']);
        });
        return self::show($number);
    }

    // ------------------------------------------------------------------ payments

    /** POST /api/orders/{id}/payments — record a payment (pending = awaiting verification, paid, or failed). */
    public static function addPayment(Request $request, string $number): array
    {
        $o = self::find($number);
        if (in_array($o['status'], ['cancelled', 'refunded'], true)) {
            throw self::rule("Payments can't be added to a {$o['status']} order.");
        }
        $errors = [];
        $in = self::readPayment((array) $request->input(), $errors, '');
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        DB::transaction(function () use ($request, $o, $in): void {
            self::insertPayment($request, (int) $o['id'], $in);
            self::recalculate($request, (int) $o['id']);
        });
        return self::show($number);
    }

    /** POST /api/payments/{ref}/confirm|fail|cancel — verification of a pending payment. */
    public static function changePayment(Request $request, string $ref, string $to): array
    {
        $p = self::findPayment($ref);
        $reason = $request->str('reason');
        if ($to !== 'confirm' && ($reason === '' || mb_strlen($reason) > 255)) {
            throw HttpException::validation(['reason' => $reason === '' ? 'Give a reason.' : 'Keep the reason under 255 characters.'], 'Validation failed.');
        }
        $number = DB::transaction(function () use ($request, $p, $to, $reason): string {
            // Every payment path takes the order lock before the payment lock (also refund/insert).
            // The initial reference lookup locates the rows; only these current locked rows decide.
            $o = self::lockOrder(['id' => (int) $p['order_id']]);
            $p = DB::first('SELECT * FROM payments WHERE id = ? FOR UPDATE', [(int) $p['id']]);
            if (!$p || (int) $p['order_id'] !== (int) $o['id']) {
                throw HttpException::notFound('Payment not found.');
            }
            if ($p['type'] !== 'payment' || $p['status'] !== 'pending') {
                throw self::rule("Only pending payments can be {$to}ed — {$p['transaction_ref']} is {$p['status']}.");
            }
            if (in_array($o['status'], ['cancelled', 'refunded'], true) && $to === 'confirm') {
                throw self::rule("The order is {$o['status']}, so this payment can't be confirmed.");
            }
            $by = $request->userId() ?: null;
            $oid = (int) $o['id'];
            if ($to === 'confirm') {
                if ((float) $o['amount_paid'] + (float) $p['amount'] > (float) $o['total'] + 0.004) {
                    throw self::rule('Confirming this payment would take the order over its total.');
                }
                $paidAt = $request->str('paidAt');
                $paidAt = $paidAt !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $paidAt) && $paidAt <= Dates::today() ? Dates::stamp($paidAt) : DB::now();
                if (DB::query("UPDATE payments SET status = 'paid', paid_at = ?, updated_by = ? WHERE id = ? AND status = 'pending'", [$paidAt, $by, (int) $p['id']])->rowCount() !== 1) {
                    throw self::rule('The payment changed. Reload it before trying again.');
                }
                ActivityLogger::log($request, 'payments.confirmed', "Payment {$p['transaction_ref']} of PKR " . number_format((float) $p['amount'], 2) . " verified on {$o['order_number']}",
                    $oid, ['payment' => $p['transaction_ref'], 'amount' => (float) $p['amount'], 'from' => 'pending', 'to' => 'paid'], null, 'order');
            } else {
                $status = $to === 'fail' ? 'failed' : 'cancelled';
                if (DB::query("UPDATE payments SET status = ?, failure_reason = ?, reason = ?, updated_by = ? WHERE id = ? AND status = 'pending'",
                    [$status, $to === 'fail' ? $reason : null, $reason, $by, (int) $p['id']])->rowCount() !== 1) {
                    throw self::rule('The payment changed. Reload it before trying again.');
                }
                ActivityLogger::log($request, $to === 'fail' ? 'payments.failed' : 'payments.cancelled',
                    "Payment {$p['transaction_ref']} on {$o['order_number']} " . ($to === 'fail' ? 'rejected' : 'cancelled') . " — {$reason}",
                    $oid, ['payment' => $p['transaction_ref'], 'from' => 'pending', 'to' => $status, 'reason' => $reason], null, 'order');
            }
            self::recalculate($request, $oid);
            return (string) $o['order_number'];
        });
        return self::show($number);
    }

    /**
     * POST /api/orders/{id}/refund {amount, reason, note?, paymentId?, cancelEnrollments?}.
     * Refunds are new ledger rows linked to the payment they return; the original payment is
     * kept and marked partially/fully refunded. Never more than what's refundable.
     */
    public static function refund(Request $request, string $number, ?string $paymentRef = null): array
    {
        $o = self::find($number);
        $oid = (int) $o['id'];
        if (!in_array($o['status'], ['pending', 'confirmed', 'completed'], true)) {
            throw self::rule("A {$o['status']} order can't be refunded.");
        }
        $errors = [];
        $amount = self::money($request->input('amount'));
        $refundable = round((float) $o['amount_paid'] - (float) $o['amount_refunded'], 2);
        $target = null;
        $paymentRef ??= $request->str('paymentId') ?: null;
        if ($paymentRef !== null) {
            $target = self::findPayment($paymentRef);
            if ((int) $target['order_id'] !== $oid || $target['type'] !== 'payment' || !in_array($target['status'], ['paid', 'partially_refunded'], true)) {
                throw self::rule("Payment {$paymentRef} isn't a paid payment on this order.");
            }
            $refundable = min($refundable, round((float) $target['amount'] - (float) $target['refunded_amount'], 2));
        }
        if ($refundable <= 0) {
            throw self::rule('Nothing on this order can be refunded — no paid amount is left.');
        }
        if ($amount === null || $amount <= 0) {
            $errors['amount'] = 'Enter a refund amount above 0.';
        } elseif ($amount > $refundable + 0.004) {
            $errors['amount'] = 'You can refund at most PKR ' . number_format($refundable, 2) . '.';
        }
        $reason = $request->str('reason');
        if ($reason === '' || mb_strlen($reason) > 255) {
            $errors['reason'] = $reason === '' ? 'Give a reason for the refund.' : 'Keep the reason under 255 characters.';
        }
        $note = $request->str('note');
        if (mb_strlen($note) > 500) {
            $errors['note'] = 'Keep the note under 500 characters.';
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $limit = self::refundLimit();
        if (($request->user['role_slug'] ?? null) !== 'super_admin' && $amount > $limit) {
            throw HttpException::forbidden('Refunds over PKR ' . number_format($limit) . ' need a Super Admin.');
        }
        $cancelEnrollments = $request->input('cancelEnrollments') === true;
        if ($cancelEnrollments && !PermissionMiddleware::allows($request, 'enrollments.cancel')) {
            throw HttpException::forbidden("You don't have permission to cancel enrollments.");
        }

        DB::transaction(function () use ($request, $o, $oid, $amount, $reason, $note, $target, $cancelEnrollments): void {
            $by = $request->userId() ?: null;
            $o = self::lockOrder($o);
            if (!in_array($o['status'], ['pending', 'confirmed', 'completed'], true)) {
                throw self::rule("A {$o['status']} order can't be refunded.");
            }
            $sources = $target ? [$target] : DB::all(
                "SELECT * FROM payments WHERE order_id = ? AND type = 'payment' AND status IN ('paid', 'partially_refunded') AND amount > refunded_amount
                  ORDER BY paid_at DESC, id DESC",
                [$oid],
            );
            $left = round($amount, 2);
            $n = (int) DB::value("SELECT COUNT(*) FROM payments WHERE order_id = ? AND type = 'refund'", [$oid]);
            foreach ($sources as $p) {
                if ($left <= 0) {
                    break;
                }
                $p = DB::first('SELECT * FROM payments WHERE id = ? FOR UPDATE', [(int) $p['id']]);
                $available = round((float) $p['amount'] - (float) $p['refunded_amount'], 2);
                $take = min($available, $left);
                if ($take <= 0) {
                    continue;
                }
                $n++;
                DB::query(
                    "INSERT INTO payments (order_id, type, parent_id, transaction_ref, method, amount, currency, status, reason, notes, paid_at, created_by, updated_by)
                     VALUES (?, 'refund', ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?)",
                    [$oid, (int) $p['id'], sprintf('RFD-%05d-%d', $oid, $n) . '-' . strtoupper(bin2hex(random_bytes(2))), $p['method'], $take,
                        $p['currency'], $reason, $note ?: null, DB::now(), $by, $by],
                );
                $newRefunded = round((float) $p['refunded_amount'] + $take, 2);
                $full = $newRefunded >= (float) $p['amount'] - 0.004;
                DB::query('UPDATE payments SET refunded_amount = ?, status = ?, refunded_at = ?, updated_by = ? WHERE id = ?',
                    [$newRefunded, $full ? 'refunded' : 'partially_refunded', DB::now(), $by, (int) $p['id']]);
                $left = round($left - $take, 2);
            }
            if ($left > 0.004) {
                throw self::rule('The refund is larger than the refundable payments.');
            }
            ActivityLogger::log($request, 'orders.refunded',
                'Refunded PKR ' . number_format($amount, 2) . " on {$o['order_number']} — {$reason}" . ($note !== '' ? " ({$note})" : ''),
                $oid, ['amount' => $amount, 'reason' => $reason, 'payment' => $target['transaction_ref'] ?? null], null, 'order');
            $after = self::recalculate($request, $oid);
            if ($cancelEnrollments && $after['status'] === 'refunded') {
                foreach (DB::all("SELECT e.enrollment_code FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id
                                   WHERE oi.order_id = ? AND e.status IN ('pending', 'active', 'suspended')", [$oid]) as $e) {
                    EnrollmentService::cancelForOrder($request, (string) $e['enrollment_code'], "Order {$o['order_number']} refunded");
                }
            }
        });
        return self::show((string) $o['order_number']);
    }

    /** POST /api/orders/{id}/items/{itemId}/enroll — through the Enrollment service (no duplicates). */
    public static function enrollItem(Request $request, string $number, string $itemId): array
    {
        $o = self::find($number);
        if (!in_array($o['status'], ['confirmed', 'completed'], true)) {
            throw self::rule('Students are enrolled once the order is paid (confirmed).');
        }
        $item = ctype_digit($itemId) ? DB::first('SELECT * FROM order_items WHERE id = ? AND order_id = ?', [(int) $itemId, (int) $o['id']]) : null;
        if (!$item) {
            throw HttpException::notFound('Order item not found.');
        }
        DB::transaction(function () use ($request, $o, $item): void {
            $o = self::lockOrder($o);
            if (!in_array($o['status'], ['confirmed', 'completed'], true)) {
                throw self::rule('Students are enrolled once the order is paid (confirmed).');
            }
            $code = EnrollmentService::enrollFromOrderItem($request, (int) $o['student_id'], (int) $item['course_id'], (int) $item['id']);
            ActivityLogger::log($request, 'orders.enrollment_linked', "Order {$o['order_number']} item linked to enrollment {$code}", (int) $o['id'],
                ['item' => (int) $item['id'], 'enrollment' => $code], null, 'order');
        });
        return self::show((string) $o['order_number']);
    }

    // ------------------------------------------------------------------ internals

    /**
     * Recomputes paid / refunded amounts and the payment status from the ledger, then applies the
     * status rules (fully paid → confirmed; fully refunded → refunded). Logs what changed.
     * @return array{status: string, paymentStatus: string}
     */
    public static function recalculate(Request $request, int $orderId): array
    {
        $o = DB::first('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId]);
        $paid = round((float) DB::value("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = ? AND type = 'payment' AND status IN ('paid', 'partially_refunded', 'refunded')", [$orderId]), 2);
        $refunded = round((float) DB::value("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = ? AND type = 'refund' AND status = 'paid'", [$orderId]), 2);
        $total = round((float) $o['total'], 2);
        $paymentStatus = match (true) {
            $refunded > 0 && $refunded >= $paid - 0.004 => 'refunded',
            $refunded > 0 => 'partially_refunded',
            $paid <= 0 => $total <= 0 ? 'paid' : 'unpaid',
            $paid >= $total - 0.004 => 'paid',
            default => 'partially_paid',
        };
        $status = $o['status'];
        $now = DB::now();
        $sets = ['amount_paid' => $paid, 'amount_refunded' => $refunded, 'payment_status' => $paymentStatus];
        if ($status === 'pending' && $paymentStatus === 'paid') {
            $status = 'confirmed';
            $sets['confirmed_at'] = $now;
        } elseif (in_array($status, ['pending', 'confirmed', 'completed'], true) && $paymentStatus === 'refunded') {
            $status = 'refunded';
            $sets['refunded_at'] = $now;
        }
        $sets['status'] = $status;
        DB::query('UPDATE orders SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?', [...array_values($sets), $orderId]);
        if ($paymentStatus !== $o['payment_status']) {
            ActivityLogger::log($request, 'orders.payment_status_changed', "Payment status of {$o['order_number']}: " . str_replace('_', ' ', $o['payment_status']) . ' → ' . str_replace('_', ' ', $paymentStatus),
                $orderId, ['from' => $o['payment_status'], 'to' => $paymentStatus, 'paid' => $paid, 'refunded' => $refunded], null, 'order');
        }
        if ($status !== $o['status']) {
            ActivityLogger::log($request, 'orders.status_changed', "Order {$o['order_number']} {$status}", $orderId,
                ['from' => $o['status'], 'to' => $status], null, 'order');
        }
        self::afterFinancialChange($request, $orderId, $o['referral_id'] === null ? null : (int) $o['referral_id']);
        return ['status' => $status, 'paymentStatus' => $paymentStatus];
    }

    /**
     * Every financial change of an order (payment, refund, cancellation, completion) ends here:
     * the referral stage is re-derived and CommissionService creates / adjusts the commissions,
     * inside the same transaction as the money change.
     */
    private static function afterFinancialChange(Request $request, int $orderId, ?int $referralId): void
    {
        if ($referralId !== null) {
            ReferralService::syncReferral($request, $referralId);
        }
        CommissionService::syncOrder($request, $orderId);
        // Sales agent commission and seat activation for orders an agent sold (independent of affiliate attribution).
        SalesCommissionService::syncOrder($request, $orderId);
        // Purchase points (separate from commissions — points are never cash).
        LoyaltyService::syncOrder($request, $orderId);
    }

    /** Order money from its items (items are never priced from the current course here). */
    private static function recalculateTotals(int $orderId): void
    {
        DB::query(
            'UPDATE orders o JOIN (SELECT order_id, SUM(unit_price * quantity) AS subtotal, SUM(discount) AS discount, SUM(tax) AS tax, SUM(total) AS total
                                     FROM order_items WHERE order_id = ? GROUP BY order_id) t ON t.order_id = o.id
                SET o.subtotal = t.subtotal, o.discount = t.discount, o.tax = t.tax, o.total = t.total
              WHERE o.id = ?',
            [$orderId, $orderId],
        );
    }

    /** @param list<array<string, mixed>> $items */
    private static function insertItems(int $orderId, array $items): void
    {
        foreach ($items as $i) {
            DB::query(
                'INSERT INTO order_items (order_id, course_id, list_price, unit_price, price_overridden, quantity, discount, tax, total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$orderId, $i['courseId'], $i['listPrice'], $i['unitPrice'], $i['overridden'] ? 1 : 0, $i['quantity'], $i['discount'], $i['tax'], $i['total']],
            );
        }
    }

    /** @param array<string, mixed> $in */
    private static function insertPayment(Request $request, int $orderId, array $in): void
    {
        $o = self::lockOrder(['id' => $orderId]);
        if (in_array($o['status'], ['cancelled', 'refunded'], true)) {
            throw self::rule("Payments can't be added to a {$o['status']} order.");
        }
        $pending = (float) DB::value("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = ? AND type = 'payment' AND status = 'pending'", [$orderId]);
        $due = round((float) $o['total'] - (float) $o['amount_paid'] - $pending, 2);
        if ($in['status'] !== 'failed' && $in['amount'] > $due + 0.004) {
            throw HttpException::validation(
                ['amount' => $due <= 0 ? 'This order is already fully paid or has payments awaiting verification.' : 'The most that can be paid on this order is PKR ' . number_format($due, 2) . '.'],
                'Validation failed.',
            );
        }
        $ref = $in['reference'] ?: 'PAY-' . strtoupper(bin2hex(random_bytes(5)));
        if (DB::value('SELECT 1 FROM payments WHERE transaction_ref = ?', [$ref])) {
            throw HttpException::validation(['reference' => 'A payment with this transaction reference is already recorded.'], 'Validation failed.');
        }
        $by = $request->userId() ?: null;
        DB::query(
            'INSERT INTO payments (order_id, type, transaction_ref, method, amount, currency, status, failure_reason, notes, paid_at, created_by, updated_by)
             VALUES (?, \'payment\', ?, ?, ?, \'PKR\', ?, ?, ?, ?, ?, ?)',
            [$orderId, $ref, $in['method'], $in['amount'], $in['status'], $in['status'] === 'failed' ? ($in['notes'] ?: 'Payment failed') : null,
                $in['notes'] ?: null, $in['status'] === 'paid' ? ($in['paidAt'] ?? DB::now()) : null, $by, $by],
        );
        ActivityLogger::log($request, $in['status'] === 'paid' ? 'payments.created' : ($in['status'] === 'failed' ? 'payments.failed' : 'payments.created'),
            ucfirst($in['status'] === 'pending' ? 'recorded pending payment' : ($in['status'] === 'paid' ? 'recorded payment' : 'recorded failed payment'))
                . " {$ref} of PKR " . number_format($in['amount'], 2) . ' (' . self::METHODS[$in['method']] . ") on {$o['order_number']}",
            $orderId, ['payment' => $ref, 'amount' => $in['amount'], 'method' => $in['method'], 'status' => $in['status']], null, 'order');
        if ($in['method'] && !DB::value('SELECT payment_method FROM orders WHERE id = ?', [$orderId])) {
            DB::query('UPDATE orders SET payment_method = ? WHERE id = ?', [$in['method'], $orderId]);
        }
    }

    /**
     * Validates items and snapshots their prices from the course. A submitted unit price or
     * discount is only accepted from users who may override prices.
     * @param array<int, array<string, mixed>> $existing course_id => existing item (keeps its snapshot)
     * @return list<array<string, mixed>>
     */
    private static function readItems(Request $request, array &$errors, array $existing): array
    {
        $raw = $request->input('items');
        if (!is_array($raw) || !array_is_list($raw) || count($raw) === 0) {
            $errors['items'] = 'Add at least one course.';
            return [];
        }
        if (count($raw) > self::MAX_ITEMS) {
            $errors['items'] = 'Add at most ' . self::MAX_ITEMS . ' items.';
            return [];
        }
        $canOverride = PermissionMiddleware::allows($request, 'orders.override_price');
        $rate = self::taxRate();
        $items = [];
        $seen = [];
        foreach ($raw as $i => $item) {
            $key = "items.{$i}";
            if (!is_array($item)) {
                $errors["{$key}.courseId"] = 'Choose a course.';
                continue;
            }
            $cid = $item['courseId'] ?? null;
            $course = (is_int($cid) || (is_string($cid) && ctype_digit($cid))) ? DB::first('SELECT id, code, title, status, price, sale_price FROM courses WHERE id = ?', [(int) $cid]) : null;
            if (!$course) {
                $errors["{$key}.courseId"] = 'Choose an existing course.';
                continue;
            }
            $kept = $existing[(int) $course['id']] ?? null;
            if (!$kept && $course['status'] !== 'active') {
                $errors["{$key}.courseId"] = "{$course['title']} is {$course['status']} and can't be sold.";
                continue;
            }
            if (isset($seen[(int) $course['id']])) {
                $errors["{$key}.courseId"] = "{$course['title']} is already in this order — change its quantity instead.";
                continue;
            }
            $seen[(int) $course['id']] = true;
            $qty = $item['quantity'] ?? 1;
            if (!(is_int($qty) || (is_string($qty) && ctype_digit($qty))) || (int) $qty < 1 || (int) $qty > self::MAX_QUANTITY) {
                $errors["{$key}.quantity"] = 'Enter a quantity from 1 to ' . self::MAX_QUANTITY . '.';
                continue;
            }
            $qty = (int) $qty;
            // Price snapshot: the course's current price (sale price when lower), or the kept snapshot.
            $list = $kept ? (float) ($kept['list_price'] ?? $kept['unit_price']) : (float) $course['price'];
            $unit = $kept ? (float) $kept['unit_price'] : self::coursePrice($course);
            $overridden = $kept ? (bool) $kept['price_overridden'] : false;
            $submittedPrice = array_key_exists('unitPrice', $item) && $item['unitPrice'] !== null && $item['unitPrice'] !== '' ? self::money($item['unitPrice']) : null;
            if ($submittedPrice !== null && abs($submittedPrice - $unit) > 0.004) {
                if (!$canOverride) {
                    $errors["{$key}.unitPrice"] = "You can't change course prices on orders.";
                    continue;
                }
                if ($submittedPrice < 0 || $submittedPrice > 99999999) {
                    $errors["{$key}.unitPrice"] = 'Enter a price of 0 or more.';
                    continue;
                }
                $unit = $submittedPrice;
                $overridden = true;
            } elseif (array_key_exists('unitPrice', $item) && $item['unitPrice'] !== null && $item['unitPrice'] !== '' && $submittedPrice === null) {
                $errors["{$key}.unitPrice"] = 'Enter a valid price.';
                continue;
            }
            $line = round($unit * $qty, 2);
            $discount = 0.0;
            if (array_key_exists('discount', $item) && $item['discount'] !== null && $item['discount'] !== '' && $item['discount'] !== 0) {
                $discount = self::money($item['discount']);
                if ($discount === null || $discount < 0) {
                    $errors["{$key}.discount"] = 'Enter a discount of 0 or more.';
                    continue;
                }
                if ($discount > 0 && !$canOverride) {
                    $errors["{$key}.discount"] = "You can't give discounts on orders.";
                    continue;
                }
                if ($discount > $line) {
                    $errors["{$key}.discount"] = "The discount can't be more than the line total.";
                    continue;
                }
            }
            $tax = round(($line - $discount) * $rate / 100, 2);
            $items[] = [
                'courseId' => (int) $course['id'], 'listPrice' => $list, 'unitPrice' => round($unit, 2), 'overridden' => $overridden,
                'quantity' => $qty, 'discount' => round($discount, 2), 'tax' => $tax, 'total' => round($line - $discount + $tax, 2),
            ];
        }
        return $items;
    }

    /** @return array{0: ?string, 1: string, 2: ?string, 3: string} method, source, coupon, notes */
    private static function readHeader(Request $request, array &$errors, ?array $o): array
    {
        $body = $request->input();
        $method = array_key_exists('paymentMethod', $body) ? ($request->str('paymentMethod') ?: null) : ($o['payment_method'] ?? null);
        if ($method !== null && !isset(self::METHODS[$method])) {
            $errors['paymentMethod'] = 'Choose a payment method from the list.';
        }
        $source = array_key_exists('source', $body) ? $request->str('source') : ($o['source'] ?? 'admin');
        if (!isset(self::SOURCES[$source])) {
            $errors['source'] = 'Choose a source from the list.';
        }
        // Attribution is never taken from the browser (see ReferralService); a value here is refused.
        if (array_key_exists('affiliateId', $body) && $body['affiliateId'] !== null && $body['affiliateId'] !== ''
            // Phase 1.1: a non-scalar value is refused like any other change (no "Array to string" 500).
            && ($o === null || !is_scalar($body['affiliateId']) || (string) $body['affiliateId'] !== (string) $o['affiliate_id'])) {
            $errors['affiliateId'] = "Affiliate attribution comes from the learner's referral and can't be set or changed on an order.";
        }
        $coupon = array_key_exists('couponCode', $body) ? strtoupper($request->str('couponCode')) : ($o['coupon_code'] ?? null);
        if ($coupon !== null && $coupon !== '' && !preg_match('/^[A-Z0-9_-]{2,40}$/', $coupon)) {
            $errors['couponCode'] = 'Use 2–40 letters, numbers, dashes or underscores.';
        }
        $notes = array_key_exists('notes', $body) ? $request->str('notes') : (string) ($o['notes'] ?? '');
        if (mb_strlen($notes) > 500) {
            $errors['notes'] = 'Keep notes under 500 characters.';
        }
        return [$method, $source, $coupon ?: null, $notes];
    }

    /** @return array<string, mixed> */
    private static function readPayment(array $p, array &$errors, string $prefix): array
    {
        $amount = self::money($p['amount'] ?? null);
        if ($amount === null || $amount <= 0) {
            $errors["{$prefix}amount"] = 'Enter a payment amount above 0.';
        } elseif ($amount > 99999999) {
            $errors["{$prefix}amount"] = 'Enter a valid amount.';
        }
        $method = is_string($p['method'] ?? null) ? $p['method'] : '';
        if (!isset(self::METHODS[$method])) {
            $errors["{$prefix}method"] = 'Choose a payment method.';
        }
        $status = is_string($p['status'] ?? null) && $p['status'] !== '' ? $p['status'] : 'paid';
        if (!in_array($status, ['pending', 'paid', 'failed'], true)) {
            $errors["{$prefix}status"] = 'A new payment is Pending (awaiting verification), Paid or Failed.';
        }
        $ref = is_scalar($p['reference'] ?? null) ? trim((string) $p['reference']) : '';
        if ($ref !== '' && !preg_match('/^[A-Za-z0-9._\/-]{3,40}$/', $ref)) {
            $errors["{$prefix}reference"] = 'Use 3–40 letters, numbers, dots, dashes or slashes.';
        }
        $notes = is_scalar($p['notes'] ?? null) ? trim((string) $p['notes']) : '';
        if (mb_strlen($notes) > 500) {
            $errors["{$prefix}notes"] = 'Keep notes under 500 characters.';
        }
        // Card numbers or CVVs never belong in notes or references.
        if (preg_match('/\b(?:\d[ -]?){13,19}\b/', $notes . ' ' . $ref)) {
            $errors["{$prefix}notes"] = "Don't store card numbers — record only the transaction reference.";
        }
        $paidAt = null;
        $d = is_string($p['paidAt'] ?? null) ? $p['paidAt'] : '';
        if ($d !== '') {
            $paidAt = self::readDate($d, "{$prefix}paidAt", $errors, true);
        }
        return ['amount' => $amount ?? 0.0, 'method' => $method, 'status' => $status, 'reference' => $ref, 'notes' => $notes, 'paidAt' => $paidAt];
    }

    private static function readDate(string $v, string $field, array &$errors, bool $notFuture): ?string
    {
        if ($v === '') {
            return null;
        }
        if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m) || !checkdate((int) $m[2], (int) $m[3], (int) $m[1]) || $v < '2000-01-01') {
            $errors[$field] = 'Choose a valid date.';
            return null;
        }
        if ($notFuture && $v > Dates::today()) {
            $errors[$field] = "The date can't be in the future.";
            return null;
        }
        return Dates::stamp($v);
    }

    private static function money(mixed $v): ?float
    {
        if (is_int($v) || is_float($v) || (is_string($v) && is_numeric(trim($v)))) {
            return round((float) $v, 2);
        }
        return null;
    }

    /** @param array<string, mixed> $c */
    private static function coursePrice(array $c): float
    {
        return $c['sale_price'] !== null && (float) $c['sale_price'] < (float) $c['price'] ? (float) $c['sale_price'] : (float) $c['price'];
    }

    private static function taxRate(): float
    {
        return (float) Config::get('app.orders.tax_rate', 0);
    }

    private static function refundLimit(): float
    {
        return (float) Config::get('app.orders.admin_refund_limit', 50000);
    }

    private static function rule(string $message): HttpException
    {
        return HttpException::validation(['status' => $message], $message);
    }

    /** Fresh order state under the transaction's lock; retain joined presentation fields. */
    private static function lockOrder(array $order): array
    {
        $current = DB::first('SELECT * FROM orders WHERE id = ? FOR UPDATE', [(int) $order['id']]);
        if (!$current) {
            throw HttpException::notFound('Order not found.');
        }
        return array_replace($order, $current);
    }

    public static function find(string $number): array
    {
        $number = trim($number);
        $row = null;
        if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $number)) {
            $row = DB::first(self::COLUMNS . self::FROM . ' WHERE o.uuid = ?', [$number]);
        } elseif (preg_match('/^ORD-\d{1,12}$/i', $number)) {
            $row = DB::first(self::COLUMNS . self::FROM . ' WHERE o.order_number = ?', [strtoupper($number)]);
        }
        if (!$row) {
            throw HttpException::notFound('Order not found.');
        }
        return $row;
    }

    public static function findPayment(string $ref): array
    {
        $row = preg_match('/^[A-Za-z0-9._\/-]{3,60}$/', $ref) ? DB::first('SELECT * FROM payments WHERE transaction_ref = ?', [$ref]) : null;
        if (!$row) {
            throw HttpException::notFound('Payment not found.');
        }
        return $row;
    }

    public static function present(array $o): array
    {
        $total = (float) $o['total'];
        $paid = (float) $o['amount_paid'];
        $refunded = (float) $o['amount_refunded'];
        return [
            'id' => $o['order_number'],
            'uuid' => $o['uuid'],
            'studentId' => $o['student_code'],
            'studentName' => $o['student_name'],
            'studentEmail' => (string) $o['student_email'],
            'status' => $o['status'],
            'paymentStatus' => $o['payment_status'],
            'paymentMethod' => $o['payment_method'],
            'paymentMethodLabel' => $o['payment_method'] ? self::METHODS[$o['payment_method']] : null,
            'source' => $o['source'],
            'sourceLabel' => self::SOURCES[$o['source']] ?? $o['source'],
            'currency' => $o['currency'],
            'subtotal' => (float) $o['subtotal'],
            'discount' => (float) $o['discount'],
            'couponCode' => $o['coupon_code'],
            'tax' => (float) $o['tax'],
            'total' => $total,
            'amountPaid' => $paid,
            'amountRefunded' => $refunded,
            'amountDue' => max(0.0, round($total - $paid, 2)),
            'refundable' => max(0.0, round($paid - $refunded, 2)),
            'pendingAmount' => (float) ($o['pending_amount'] ?? 0),
            'itemCount' => (int) ($o['item_count'] ?? 0),
            'courseId' => $o['first_course_id'] === null ? null : (int) $o['first_course_id'],
            'courseCode' => $o['first_course_code'],
            'courseTitle' => $o['first_course_title'],
            'transactionRef' => $o['last_payment_ref'],
            'pendingPayment' => ($o['pending_payment_ref'] ?? null)
                ? ['id' => $o['pending_payment_ref'], 'amount' => (float) $o['pending_payment_amount']] : null,
            'affiliate' => $o['affiliate_id'] ? ['id' => (int) $o['affiliate_id'], 'name' => $o['affiliate_name'], 'code' => $o['affiliate_code']] : null,
            'referralId' => $o['referral_id'] ? ReferralService::number((int) $o['referral_id']) : null,
            'attributedAt' => AuthService::iso($o['attributed_at'] ?? null),
            'salesAgent' => $o['sales_agent_id'] ? ['id' => (int) $o['sales_agent_id'], 'name' => $o['sales_agent_name']] : null,
            'notes' => (string) $o['notes'],
            'cancelReason' => $o['cancel_reason'],
            'refundReason' => $o['last_refund_reason'] ?? null,
            'placedAt' => AuthService::iso($o['placed_at']),
            'confirmedAt' => AuthService::iso($o['confirmed_at']),
            'completedAt' => AuthService::iso($o['completed_at']),
            'cancelledAt' => AuthService::iso($o['cancelled_at']),
            'refundedAt' => AuthService::iso($o['refunded_at']),
            'paidAt' => AuthService::iso($o['last_paid_at'] ?? null),
            'createdAt' => AuthService::iso($o['created_at']),
            'updatedAt' => AuthService::iso($o['updated_at']),
        ];
    }

    public static function presentPayment(array $p): array
    {
        return [
            'id' => $p['transaction_ref'],
            'type' => $p['type'],
            'parentId' => $p['parent_ref'] ?? null,
            'method' => $p['method'],
            'methodLabel' => self::METHODS[$p['method']] ?? $p['method'],
            'amount' => (float) $p['amount'],
            'refundedAmount' => (float) $p['refunded_amount'],
            'currency' => $p['currency'],
            'status' => $p['status'],
            'reason' => $p['reason'] ?? $p['failure_reason'],
            'notes' => (string) ($p['notes'] ?? ''),
            'paidAt' => AuthService::iso($p['paid_at']),
            'refundedAt' => AuthService::iso($p['refunded_at']),
            'createdAt' => AuthService::iso($p['created_at']),
            'createdBy' => $p['created_by_name'] ?? null,
        ];
    }
}
