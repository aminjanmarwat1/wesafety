<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;

/**
 * Orders and seats sold by the signed-in sales agent.
 *
 * Orders are real orders created through OrderService::createForSales (price, tax and totals
 * from the backend; affiliate attribution untouched) with a sales_orders attribution row.
 * Every sale reserves a seat: a pending enrollment linked to the order item, activated when
 * the order is paid in full. Payments an agent records are "pending" until staff verify them —
 * only then does the order confirm and the agent's commission start.
 */
final class SalesOrderService
{
    private const COLUMNS = "SELECT o.*, so.lead_id, so.commission_rate AS sale_rate, s.student_code, s.full_name AS student_name, s.phone AS student_phone, s.email AS student_email,
                   (SELECT GROUP_CONCAT(c.title ORDER BY oi.id SEPARATOR ', ') FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id) AS course_title,
                   (SELECT COALESCE(SUM(oi.unit_price * oi.quantity - oi.discount), 0) FROM order_items oi WHERE oi.order_id = o.id) AS basis,
                   (SELECT COUNT(*) FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent') AS com_n,
                   (SELECT COALESCE(SUM(CASE WHEN c.status IN ('pending','available','paid') THEN c.amount - c.reversed_amount ELSE c.amount END), 0)
                      FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent') AS com_amount,
                   (SELECT c.status FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent'
                     ORDER BY FIELD(c.status, 'available', 'pending', 'paid', 'reversed', 'cancelled') LIMIT 1) AS com_status,
                   (SELECT c.status_reason FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent' AND c.status_reason IS NOT NULL LIMIT 1) AS com_note,
                   (SELECT MIN(COALESCE(c.available_at, c.validation_ends_at)) FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent') AS com_available_at,
                   (SELECT MAX(c.paid_at) FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent') AS com_paid_at,
                   (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.order_id = o.id AND p.type = 'payment' AND p.status = 'pending') AS awaiting,
                   (SELECT p.reason FROM payments p WHERE p.order_id = o.id AND p.type = 'refund' ORDER BY p.id DESC LIMIT 1) AS refund_reason
              FROM orders o
              JOIN sales_orders so ON so.order_id = o.id
              LEFT JOIN students s ON s.id = o.student_id";

    // ------------------------------------------------------------------ placing orders

    /**
     * Places an order for the agent's lead (converting it to a customer first if needed) and
     * reserves the seat. Runs in one transaction (joins the caller's). Returns the order number.
     * $payment: paid (full amount) · partial (half, rounded to PKR 500) · pending (nothing yet).
     */
    public static function place(Request $request, int $agent, int $leadId, int $courseId, string $payment, string $method, string $notes, float $discount,
        ?string $startsAt = null, ?string $requestKey = null): string
    {
        return DB::transaction(function () use ($request, $agent, $leadId, $courseId, $payment, $method, $notes, $discount, $startsAt, $requestKey): string {
            if ($requestKey !== null && ($existing = DB::value('SELECT o.order_number FROM sales_orders so JOIN orders o ON o.id = so.order_id WHERE so.sales_agent_id = ? AND so.request_key = ?', [$agent, $requestKey]))) {
                return (string) $existing; // the same submission again
            }
            $l = DB::first('SELECT * FROM sales_leads WHERE id = ? AND sales_agent_id = ? AND deleted_at IS NULL FOR UPDATE', [$leadId, $agent]);
            if (!$l) {
                throw HttpException::validation(['leadId' => 'Choose the customer.'], 'Choose the customer.');
            }
            $course = DB::first('SELECT id, title, status FROM courses WHERE id = ?', [$courseId]);
            if (!$course || $course['status'] !== 'active') {
                throw HttpException::validation(['course' => 'Choose a course.'], 'Choose a course.');
            }
            if (!in_array($payment, ['paid', 'partial', 'pending'], true)) {
                throw HttpException::validation(['payment' => 'Choose how much was received.'], 'Choose how much was received.');
            }
            if (!isset(SalesService::PAYMENT_METHODS[$method])) {
                throw HttpException::validation(['method' => 'Choose how they paid.'], 'Choose how they paid.');
            }
            if (mb_strlen($notes) > 300) {
                throw HttpException::validation(['notes' => 'Keep notes under 300 characters.'], 'Keep notes under 300 characters.');
            }
            $wasOpen = $l['status'] !== 'converted';
            $studentId = SalesLeadService::convert($request, $agent, $leadId, true);
            // A seat is sold once: not to someone already enrolled in (or waiting for) the course.
            // The student row lock serialises two sales of the same course to the same learner.
            DB::first('SELECT id FROM students WHERE id = ? FOR UPDATE', [$studentId]);
            $current = DB::first("SELECT enrollment_code, status FROM enrollments WHERE student_id = ? AND course_id = ? AND status IN ('pending', 'active', 'suspended') LIMIT 1", [$studentId, $courseId]);
            if ($current) {
                $msg = "Already enrolled in {$course['title']} ({$current['enrollment_code']} is {$current['status']}).";
                throw HttpException::validation(['course' => $msg], $msg);
            }
            $price = (float) DB::value('SELECT IF(sale_price IS NOT NULL AND sale_price < price, sale_price, price) FROM courses WHERE id = ?', [$courseId]);
            $total = max(0.0, $price - $discount);
            $paidNow = match ($payment) {
                'paid' => $total,
                'partial' => min($total, round($total * 0.5 / 500) * 500),
                default => 0.0,
            };
            $rate = SalesService::rateOf($agent);
            $orderId = OrderService::createForSales($request, $studentId, $courseId, $discount, $method, $notes, $agent, $leadId, $rate,
                $paidNow > 0 ? ['amount' => $paidNow, 'method' => $method] : null, $requestKey);
            $item = DB::first('SELECT id FROM order_items WHERE order_id = ? ORDER BY id LIMIT 1', [$orderId]);
            $o = DB::first('SELECT order_number, total, status FROM orders WHERE id = ?', [$orderId]);
            // The seat: pending until the order is paid in full (activated by SalesCommissionService).
            $enrollmentId = EnrollmentService::enroll($request, $studentId, $courseId, [
                'orderItemId' => (int) $item['id'], 'source' => 'sales', 'status' => in_array($o['status'], ['confirmed', 'completed'], true) ? 'active' : 'pending',
                'startsAt' => $startsAt,
            ]);
            DB::query('UPDATE sales_leads SET last_contact_at = ?, expected_value = IF(?, ?, expected_value), updated_by = ? WHERE id = ?',
                [DB::now(), $wasOpen ? 1 : 0, $o['total'], $agent, $leadId]);
            $paidText = $payment === 'partial' ? ' · ' . SalesService::pkr($paidNow) . ' recorded (instalments)' : ($payment === 'pending' ? ' · awaiting payment' : '');
            SalesService::activity($request, $leadId, $agent, 'order', $wasOpen ? "Converted — enrolled in {$course['title']}" : "New order — {$course['title']}",
                "Order {$o['order_number']} · " . SalesService::pkr($o['total']) . ($discount > 0 ? ' after ' . SalesService::pkr($discount) . ' discount' : '') . $paidText
                    . ($paidNow > 0 ? ' · payment awaiting verification' : ''), null, ['order' => $o['order_number'], 'enrollment' => $enrollmentId]);
            return (string) $o['order_number'];
        });
    }

    /** POST /api/sales/orders {leadId, course, payment, method, discount?, notes?, idempotencyKey?} */
    public static function create(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $leadId = SalesService::leadIdFrom($request->str('leadId'));
        if (!$leadId) {
            throw HttpException::validation(['leadId' => 'Choose who the order is for.'], 'Choose who the order is for.');
        }
        $course = SalesLeadService::course($request->input('courseId') ?? $request->input('course'));
        if (!$course) {
            throw HttpException::validation(['course' => 'Choose a course.'], 'Choose a course.');
        }
        $discount = $request->input('discount');
        $discount = is_numeric($discount) ? (float) $discount : 0.0;
        $key = strtolower($request->str('idempotencyKey'));
        if ($key !== '' && !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $key)) {
            throw HttpException::validation(['idempotencyKey' => 'Invalid request key.'], 'Invalid request key.');
        }
        $number = self::place($request, $agent, $leadId, (int) $course['id'], $request->str('payment') ?: 'paid', $request->str('method') ?: 'cash',
            trim($request->str('notes')), $discount, null, $key !== '' ? $key : null);
        return self::forOrderIds($agent, [(int) DB::value('SELECT id FROM orders WHERE order_number = ?', [$number])])[0];
    }

    /** POST /api/sales/leads/{id}/convert {payment?, method?} — an order for the lead's course. */
    public static function convertLead(Request $request, string $leadPublic): array
    {
        $agent = SalesService::agentId($request);
        $l = SalesLeadService::own($agent, $leadPublic);
        if ($l['status'] === 'converted') {
            throw HttpException::validation(['status' => 'This lead is already a customer.'], 'This lead is already a customer.');
        }
        if (!$l['course_id']) {
            throw HttpException::validation(['course' => 'Choose a course on the lead first.'], 'Choose a course on the lead first.');
        }
        $number = self::place($request, $agent, (int) $l['id'], (int) $l['course_id'], $request->str('payment') ?: 'paid', $request->str('method') ?: 'cash', '', 0.0);
        return self::forOrderIds($agent, [(int) DB::value('SELECT id FROM orders WHERE order_number = ?', [$number])])[0];
    }

    /** POST /api/sales/orders/{id}/mark-paid {method?} — the balance, recorded as a payment awaiting verification. */
    public static function markPaid(Request $request, string $number): array
    {
        $agent = SalesService::agentId($request);
        $o = self::ownOrder($agent, $number);
        if (in_array($o['status'], ['cancelled', 'refunded'], true)) {
            throw HttpException::validation(['status' => "This order was {$o['status']}."], "This order was {$o['status']}.");
        }
        $awaiting = (float) $o['awaiting'];
        $due = round((float) $o['total'] - (float) $o['amount_paid'] - $awaiting, 2);
        if ($due <= 0) {
            if ($awaiting > 0) {
                throw HttpException::validation(['status' => 'The payment is already recorded — TST is verifying it.'], 'The payment is already recorded — TST is verifying it.');
            }
            return self::forOrderIds($agent, [(int) $o['id']])[0];
        }
        $method = $request->str('method') ?: ($o['payment_method'] ?: 'cash');
        DB::transaction(function () use ($request, $agent, $o, $due, $method): void {
            DB::first('SELECT id FROM orders WHERE id = ? FOR UPDATE', [(int) $o['id']]);
            OrderService::addSalesPayment($request, (int) $o['id'], $due, $method);
            if ($o['lead_id']) {
                SalesService::activity($request, (int) $o['lead_id'], $agent, 'payment', "Payment recorded for {$o['order_number']}",
                    SalesService::pkr($due) . ' · ' . (SalesService::PAYMENT_METHODS[$method] ?? $method) . ' · awaiting verification');
            }
        });
        return self::forOrderIds($agent, [(int) $o['id']])[0];
    }

    /**
     * POST /api/sales/customers/{LD-…}/enroll {course, batch, payment?, method?} — places the
     * customer in a batch: a seat they already bought just gets its start date; a new course is
     * a new order (with the seat booked).
     */
    public static function enroll(Request $request, string $leadPublic): array
    {
        $agent = SalesService::agentId($request);
        $l = SalesLeadService::own($agent, $leadPublic);
        if ($l['status'] !== 'converted') {
            throw HttpException::notFound('That customer no longer exists.');
        }
        $course = SalesLeadService::course($request->input('courseId') ?? $request->input('course'));
        if (!$course) {
            throw HttpException::validation(['course' => 'Choose a course.'], 'Choose a course.');
        }
        $batch = $request->str('batch');
        if (!in_array($batch, SalesService::batches(8), true)) {
            throw HttpException::validation(['batch' => 'Choose one of the upcoming batches.'], 'Choose one of the upcoming batches.');
        }
        $startsAt = gmdate('Y-m-d H:i:s', strtotime("{$batch} 09:00:00 UTC") - Dates::offsetSeconds());
        $waiting = DB::first(
            "SELECT e.id FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id JOIN sales_orders so ON so.order_id = oi.order_id
              WHERE so.sales_agent_id = ? AND e.student_id = ? AND e.course_id = ? AND e.status IN ('pending', 'active') AND e.progress = 0 ORDER BY e.id DESC LIMIT 1",
            [$agent, (int) $l['student_id'], (int) $course['id']],
        );
        $id = DB::transaction(function () use ($request, $agent, $l, $course, $batch, $startsAt, $waiting): int {
            if ($waiting) {
                EnrollmentService::scheduleStart($request, (int) $waiting['id'], $startsAt);
                $id = (int) $waiting['id'];
            } else {
                $payment = $request->str('payment');
                if ($payment === '') {
                    throw HttpException::validation(['amount' => 'Choose how much was received for this course.'], 'Choose how much was received for this course.');
                }
                $number = self::place($request, $agent, (int) $l['id'], (int) $course['id'], $payment, $request->str('method') ?: 'cash', '', 0.0, $startsAt);
                $id = (int) DB::value('SELECT e.id FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id JOIN orders o ON o.id = oi.order_id WHERE o.order_number = ?', [$number]);
            }
            DB::query('UPDATE sales_leads SET last_contact_at = ? WHERE id = ?', [DB::now(), (int) $l['id']]);
            SalesService::activity($request, (int) $l['id'], $agent, 'enrollment', "Placed in the {$course['title']} batch", 'Starts ' . gmdate('d M Y', strtotime($batch . ' UTC')));
            return $id;
        });
        $rows = self::enrollmentRows($agent, ['e.id = ?'], [$id]);
        return $rows[0] ?? throw HttpException::notFound('Enrollment not found.');
    }

    // ------------------------------------------------------------------ orders (portal)

    /** GET /api/sales/orders */
    public static function list(Request $request): array
    {
        $agent = SalesService::agentId($request);
        [$from, $to, $label] = SalesService::listRange($request);
        $base = ['so.sales_agent_id = ?'];
        $params = [$agent];
        if ($from !== null) {
            $base[] = 'o.placed_at BETWEEN ? AND ?';
            array_push($params, $from, $to);
        }
        $k = DB::first(
            "SELECT COUNT(*) AS total, COALESCE(SUM(o.payment_status IN ('paid', 'partially_refunded') AND o.status NOT IN ('cancelled', 'refunded')), 0) AS paid,
                    COALESCE(SUM(o.payment_status IN ('unpaid', 'partially_paid') AND o.status = 'pending'), 0) AS pending,
                    COALESCE(SUM(o.payment_status = 'partially_paid' AND o.status = 'pending'), 0) AS partial,
                    COALESCE(SUM(o.status IN ('cancelled', 'refunded')), 0) AS refunded,
                    COALESCE(SUM(CASE WHEN o.status NOT IN ('cancelled', 'refunded') THEN o.total - o.amount_refunded END), 0) AS revenue,
                    COALESCE(SUM(CASE WHEN o.status NOT IN ('cancelled', 'refunded') THEN o.amount_paid - o.amount_refunded END), 0) AS collected
               FROM orders o JOIN sales_orders so ON so.order_id = o.id WHERE " . implode(' AND ', $base),
            $params,
        ) ?? [];
        $where = $base;
        $wp = $params;
        $pay = (string) $request->query('payment', 'all');
        $payWhere = [
            'paid' => "o.payment_status IN ('paid', 'partially_refunded') AND o.status NOT IN ('cancelled', 'refunded')",
            'partial' => "o.payment_status = 'partially_paid' AND o.status = 'pending'",
            'pending' => "o.payment_status = 'unpaid' AND o.status = 'pending'",
            'refunded' => "o.status IN ('cancelled', 'refunded')",
        ];
        if (isset($payWhere[$pay])) {
            $where[] = $payWhere[$pay];
        }
        if (($course = trim((string) $request->query('course', 'all'))) !== '' && $course !== 'all') {
            $where[] = 'EXISTS (SELECT 1 FROM order_items ci JOIN courses cc ON cc.id = ci.course_id WHERE ci.order_id = o.id AND ' . (ctype_digit($course) ? 'cc.id = ?)' : 'cc.title = ?)');
            $wp[] = ctype_digit($course) ? (int) $course : $course;
        }
        if (($q = trim((string) $request->query('q', ''))) !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $where[] = '(o.order_number LIKE ? OR s.full_name LIKE ? OR s.student_code LIKE ? OR EXISTS (SELECT 1 FROM order_items qi JOIN courses qc ON qc.id = qi.course_id WHERE qi.order_id = o.id AND qc.title LIKE ?))';
            array_push($wp, $like, $like, $like, $like);
        }
        $sqlWhere = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM orders o JOIN sales_orders so ON so.order_id = o.id LEFT JOIN students s ON s.id = o.student_id WHERE {$sqlWhere}", $wp);
        ['page' => $page, 'per' => $per] = SalesService::paging($request);
        $page = min($page, max(1, (int) ceil($total / $per)));
        $rows = DB::all(self::COLUMNS . " WHERE {$sqlWhere} ORDER BY o.placed_at DESC, o.id DESC LIMIT {$per} OFFSET " . (($page - 1) * $per), $wp);
        return [
            'rangeLabel' => $label,
            'kpis' => ['total' => (int) $k['total'], 'paid' => (int) $k['paid'], 'pending' => (int) $k['pending'], 'partial' => (int) $k['partial'],
                'refunded' => (int) $k['refunded'], 'revenue' => (float) $k['revenue'], 'collected' => (float) $k['collected']],
            'total' => $total,
            'rows' => array_map(static fn ($o) => self::present($o) + ['customerId' => (string) $o['student_code']], $rows),
        ];
    }

    /** GET /api/sales/orders/{ORD-…} */
    public static function show(Request $request, string $number): array
    {
        $agent = SalesService::agentId($request);
        CommissionService::releaseDue($request);
        $o = self::ownOrder($agent, $number);
        $order = self::present($o);
        $enrollment = self::enrollmentRows($agent, ['oi.order_id = ?'], [(int) $o['id']], true)[0] ?? null;
        $since = DB::value("SELECT MIN(o2.placed_at) FROM orders o2 JOIN sales_orders s2 ON s2.order_id = o2.id WHERE s2.sales_agent_id = ? AND o2.student_id = ? AND o2.status NOT IN ('cancelled', 'refunded')",
            [$agent, (int) $o['student_id']]) ?: $o['placed_at'];
        $t = [];
        $add = static function (?string $at, string $title, ?string $detail, string $tone, bool $upcoming = false) use (&$t, $o): void {
            $t[] = ['id' => $o['order_number'] . '-' . count($t), 'at' => $at ?? AuthService::iso(DB::now()), 'title' => $title, 'detail' => $detail, 'tone' => $tone, 'upcoming' => $upcoming];
        };
        $add(AuthService::iso($o['placed_at']), 'Order created', "{$o['course_title']} · " . SalesService::pkr($o['subtotal']) . ((float) $o['discount'] > 0 ? ' − ' . SalesService::pkr($o['discount']) . ' discount' : ''), 'default');
        foreach (DB::all("SELECT * FROM payments WHERE order_id = ? ORDER BY id", [(int) $o['id']]) as $p) {
            $method = SalesService::PAYMENT_METHODS[$p['method']] ?? $p['method'];
            if ($p['type'] === 'refund') {
                $add(AuthService::iso($p['created_at']), 'Refunded', SalesService::pkr($p['amount']) . ($p['reason'] ? " · {$p['reason']}" : ''), 'danger');
            } elseif ($p['status'] === 'pending') {
                $add(AuthService::iso($p['created_at']), 'Payment recorded — awaiting verification', SalesService::pkr($p['amount']) . " · {$method}", 'warning');
            } elseif (in_array($p['status'], ['paid', 'partially_refunded', 'refunded'], true)) {
                $add(AuthService::iso($p['paid_at'] ?? $p['created_at']), 'Payment received', SalesService::pkr($p['amount']) . " · {$method}", 'success');
            } elseif ($p['status'] === 'failed') {
                $add(AuthService::iso($p['updated_at']), 'Payment not verified', SalesService::pkr($p['amount']) . ($p['reason'] ? " · {$p['reason']}" : ''), 'danger');
            }
        }
        if ($o['status'] === 'cancelled') {
            $add(AuthService::iso($o['cancelled_at']), 'Order cancelled', $o['cancel_reason'], 'danger');
        } elseif ($o['status'] === 'pending') {
            $add(null, 'Awaiting payment', SalesService::pkr((float) $o['total'] - (float) $o['amount_paid']) . ' still to be verified', 'warning', true);
        }
        if ($enrollment) {
            if ($enrollment['startsAt']) {
                $add($enrollment['startsAt'], $enrollment['status'] === 'upcoming' ? 'Course starts' : 'Course started', "{$enrollment['course']} · {$enrollment['days']} day" . ($enrollment['days'] === 1 ? '' : 's'), 'default', $enrollment['status'] === 'upcoming');
            } else {
                $add(null, 'Waiting for a batch', 'Use Enroll on the customer\'s profile', 'warning', true);
            }
            if ($enrollment['status'] === 'completed') {
                $add($enrollment['endsAt'], 'Course completed', 'Certificate issued', 'success');
            }
        }
        $status = $order['status'];
        if ((int) $o['com_n'] === 0) {
            if (!in_array($o['status'], ['cancelled', 'refunded'], true)) {
                $add(null, 'Commission', SalesService::pkr($order['commission']) . ' estimated · earned once the order is paid in full and verified', 'default', true);
            }
        } elseif (in_array($status, ['rejected', 'reversed'], true)) {
            $add(AuthService::iso($o['updated_at']), $status === 'reversed' ? 'Commission reversed' : 'Commission rejected', $o['com_note'], 'danger');
        } else {
            $credited = in_array($status, ['available', 'paid'], true);
            $add(AuthService::iso($o['com_available_at']), $credited ? 'Commission credited to your wallet' : 'Commission available',
                SalesService::pkr($order['commission']) . ' · after the ' . SalesService::validationDays() . '-day pending period', $credited ? 'success' : 'default', !$credited);
        }
        usort($t, static fn ($a, $b) => strcmp((string) $a['at'], (string) $b['at']) ?: ((int) $a['upcoming'] - (int) $b['upcoming']));
        return [
            'order' => $order,
            'customerId' => (string) $o['student_code'],
            'customer' => ['name' => (string) $o['student_name'], 'phone' => (string) $o['student_phone'], 'email' => $o['student_email'], 'since' => AuthService::iso($since)],
            'enrollment' => $enrollment ? array_intersect_key($enrollment, array_flip(['id', 'leadId', 'orderId', 'course', 'startsAt', 'endsAt', 'status'])) : null,
            'commission' => [
                'amount' => $order['commission'],
                'rate' => (float) ($o['sale_rate'] ?? SalesService::rateOf($agent)),
                'status' => $status,
                'availableAt' => AuthService::iso($o['com_available_at']) ?? AuthService::iso(gmdate('Y-m-d H:i:s', strtotime(((string) ($o['confirmed_at'] ?? DB::now())) . ' UTC') + SalesService::validationDays() * 86400)),
                'paidAt' => AuthService::iso($o['com_paid_at']),
                'payoutId' => null,
            ],
            'timeline' => $t,
        ];
    }

    /** GET /api/sales/orders/parties — customers first, then open leads (ordering converts them). */
    public static function parties(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $customers = DB::all(
            "SELECT l.id, l.full_name, l.phone, s.student_code, s.full_name AS student_name, COALESCE(s.phone, l.phone) AS student_phone,
                    COALESCE((SELECT c2.title FROM orders o2 JOIN sales_orders s2 ON s2.order_id = o2.id JOIN order_items i2 ON i2.order_id = o2.id JOIN courses c2 ON c2.id = i2.course_id
                               WHERE s2.sales_agent_id = l.sales_agent_id AND o2.student_id = l.student_id ORDER BY o2.placed_at DESC LIMIT 1), c.title) AS course
               FROM sales_leads l JOIN students s ON s.id = l.student_id LEFT JOIN courses c ON c.id = l.course_id
              WHERE l.sales_agent_id = ? AND l.status = 'converted' AND l.deleted_at IS NULL
                AND l.id = (SELECT MIN(l2.id) FROM sales_leads l2 WHERE l2.sales_agent_id = l.sales_agent_id AND l2.student_id = l.student_id AND l2.status = 'converted' AND l2.deleted_at IS NULL)
              ORDER BY s.full_name",
            [$agent],
        );
        $leads = DB::all(
            "SELECT l.id, l.full_name, l.phone, l.status, c.title AS course FROM sales_leads l LEFT JOIN courses c ON c.id = l.course_id
              WHERE l.sales_agent_id = ? AND l.deleted_at IS NULL AND l.status NOT IN ('converted', 'lost')
              ORDER BY FIELD(l.status, 'qualified', 'interested', 'follow_up', 'contacted', 'new'), l.created_at DESC",
            [$agent],
        );
        return [
            ...array_map(static fn ($l) => ['leadId' => SalesService::leadNumber((int) $l['id']), 'customerId' => $l['student_code'], 'name' => $l['student_name'],
                'phone' => (string) $l['student_phone'], 'course' => (string) $l['course'], 'kind' => 'customer'], $customers),
            ...array_map(static fn ($l) => ['leadId' => SalesService::leadNumber((int) $l['id']), 'customerId' => null, 'name' => $l['full_name'],
                'phone' => (string) $l['phone'], 'course' => (string) $l['course'], 'kind' => 'lead'], $leads),
        ];
    }

    // ------------------------------------------------------------------ enrollments (portal)

    /** GET /api/sales/enrollments */
    public static function enrollments(Request $request): array
    {
        $agent = SalesService::agentId($request);
        [$from, $to, $label] = SalesService::listRange($request);
        $where = [];
        $params = [];
        if ($from !== null) {
            $where[] = 'o.placed_at BETWEEN ? AND ?';
            array_push($params, $from, $to);
        }
        $all = self::enrollmentRows($agent, $where, $params);
        $course = trim((string) $request->query('course', 'all'));
        $stage = (string) $request->query('status', 'all');
        $q = mb_strtolower(trim((string) $request->query('q', '')));
        $rows = array_values(array_filter($all, static fn ($r) => ($course === '' || $course === 'all' || $r['course'] === $course || $r['courseId'] === $course)
            && (!in_array($stage, ['pending', 'upcoming', 'active', 'completed', 'suspended'], true) || $r['stage'] === $stage)
            && ($q === '' || str_contains(mb_strtolower($r['student']), $q) || str_contains(mb_strtolower($r['customerId']), $q)
                || str_contains(mb_strtolower($r['id']), $q) || str_contains(mb_strtolower((string) $r['orderId']), $q))));
        $count = static fn (string $s) => count(array_filter($all, static fn ($r) => $r['stage'] === $s));
        ['page' => $page, 'per' => $per] = SalesService::paging($request);
        $page = min($page, max(1, (int) ceil(count($rows) / $per)));
        return [
            'rangeLabel' => $label,
            'kpis' => [
                'total' => count($all), 'active' => $count('upcoming') + $count('active'), 'inClass' => $count('active'), 'upcoming' => $count('upcoming'),
                'completed' => $count('completed'), 'pending' => $count('pending'), 'suspended' => $count('suspended'),
                'awaitingPayment' => count(array_filter($all, static fn ($r) => $r['stage'] === 'pending' && $r['payment'] === 'pending')),
            ],
            'total' => count($rows),
            'rows' => array_slice($rows, ($page - 1) * $per, $per),
        ];
    }

    /** GET /api/sales/enrollments/{ENR-…} */
    public static function enrollment(Request $request, string $code): array
    {
        $agent = SalesService::agentId($request);
        $row = self::enrollmentRows($agent, ['e.enrollment_code = ?'], [strtoupper(trim($code))])[0] ?? null;
        if (!$row) {
            throw HttpException::notFound('Enrollment not found.');
        }
        $o = self::ownOrder($agent, (string) $row['orderId']);
        $order = self::present($o);
        $since = DB::value("SELECT MIN(o2.placed_at) FROM orders o2 JOIN sales_orders s2 ON s2.order_id = o2.id WHERE s2.sales_agent_id = ? AND o2.student_id = ? AND o2.status NOT IN ('cancelled', 'refunded')",
            [$agent, (int) $o['student_id']]) ?: $o['placed_at'];
        $a = [];
        $add = static function (?string $at, string $title, ?string $detail, string $tone, bool $upcoming = false) use (&$a, $row): void {
            $a[] = ['id' => $row['id'] . '-' . count($a), 'at' => $at ?? AuthService::iso(DB::now()), 'title' => $title, 'detail' => $detail, 'tone' => $tone, 'upcoming' => $upcoming];
        };
        $add($row['enrolledAt'], 'Enrolled', "Order {$o['order_number']} · " . SalesService::pkr($o['total']), 'default');
        if ($order['payment'] === 'pending') {
            $add(null, 'Awaiting payment', (float) $o['awaiting'] > 0 ? 'Payment recorded — TST is verifying it' : 'Not received yet', 'warning', true);
        } else {
            $add($order['paidAt'] ?? $row['enrolledAt'], $order['payment'] === 'partial' ? 'First instalment received' : 'Payment received', SalesService::pkr($order['paid']), 'success');
        }
        if (!$row['startsAt']) {
            $add(null, 'Waiting for a batch', 'Place them in an upcoming batch', 'warning', true);
        } else {
            $started = $row['stage'] === 'active' || $row['stage'] === 'completed';
            $add($row['startsAt'], $started ? 'Course started' : 'Course starts', "{$row['days']} day" . ($row['days'] === 1 ? '' : 's') . " · {$row['course']}", 'default', !$started);
            if ($row['endsAt']) {
                $done = $row['stage'] === 'completed';
                $add($row['endsAt'], $done ? 'Course completed' : 'Expected completion', $done ? 'Certificate issued' : null, $done ? 'success' : 'default', !$done);
            }
        }
        usort($a, static fn ($x, $y) => strcmp((string) $x['at'], (string) $y['at']) ?: ((int) $x['upcoming'] - (int) $y['upcoming']));
        return [
            'row' => $row,
            'order' => $order,
            'student' => ['name' => (string) $o['student_name'], 'phone' => (string) $o['student_phone'], 'email' => $o['student_email'], 'since' => AuthService::iso($since)],
            'milestones' => [
                ['label' => 'Enrolled', 'at' => $row['enrolledAt'], 'done' => true],
                ['label' => 'Paid', 'at' => $order['paidAt'], 'done' => $order['payment'] !== 'pending'],
                // Start dates are proposals until a genuine schedule source (the LMS) confirms them.
                ['label' => 'Start proposed', 'at' => $row['startsAt'] ? $row['enrolledAt'] : null, 'done' => (bool) $row['startsAt']],
                ['label' => 'Proposed start reached', 'at' => $row['startsAt'], 'done' => in_array($row['stage'], ['active', 'completed'], true)],
                ['label' => 'Completed', 'at' => $row['endsAt'], 'done' => $row['stage'] === 'completed'],
            ],
            'activity' => $a,
        ];
    }

    /**
     * Seats on the agent's orders (cancelled seats and refunded/cancelled orders left out unless
     * $any), newest first.
     * @param list<string> $where @param list<mixed> $params @return list<array<string, mixed>>
     */
    private static function enrollmentRows(int $agent, array $where, array $params, bool $any = false): array
    {
        $base = ['so.sales_agent_id = ?'];
        if (!$any) {
            $base[] = "e.status <> 'cancelled'";
            $base[] = "o.status NOT IN ('cancelled', 'refunded')";
        }
        $rows = DB::all(
            'SELECT e.*, c.title AS course_title, c.duration_value, c.duration_unit, o.order_number, o.placed_at, o.total, o.payment_status, o.status AS order_status,
                    so.lead_id, s.student_code, s.full_name AS student_name, s.phone AS student_phone
               FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id JOIN orders o ON o.id = oi.order_id
               JOIN sales_orders so ON so.order_id = o.id JOIN courses c ON c.id = e.course_id JOIN students s ON s.id = e.student_id
              WHERE ' . implode(' AND ', [...$base, ...$where]) . ' ORDER BY o.placed_at DESC, e.id DESC',
            [$agent, ...$params],
        );
        $now = time();
        return array_map(static function ($e) use ($now) {
            $days = SalesService::courseDays($e);
            $start = $e['starts_at'] ? strtotime($e['starts_at'] . ' UTC') : null;
            $end = $e['expected_end_at'] ? strtotime($e['expected_end_at'] . ' UTC') : ($start !== null ? $start + ($days - 1) * 86400 + 8 * 3600 : null);
            // The commercial status wins over dates: a suspended or cancelled seat is never "in progress".
            $status = match (true) {
                $e['status'] === 'completed' => 'completed',
                $e['status'] === 'suspended' => 'suspended',
                $e['status'] === 'cancelled' => 'cancelled',
                $start === null => 'awaiting',
                $start > $now => 'upcoming',
                $e['status'] === 'pending' => 'upcoming',
                default => 'in_progress',
            };
            $stage = ['awaiting' => 'pending', 'upcoming' => 'upcoming', 'in_progress' => 'active', 'completed' => 'completed',
                'suspended' => 'suspended', 'cancelled' => 'cancelled'][$status];
            return [
                'id' => $e['enrollment_code'],
                'leadId' => $e['lead_id'] ? SalesService::leadNumber((int) $e['lead_id']) : '',
                'orderId' => $e['order_number'],
                'course' => $e['course_title'],
                'courseId' => (string) $e['course_id'],
                'startsAt' => AuthService::iso($e['starts_at']),
                'endsAt' => $end !== null ? AuthService::iso(gmdate('Y-m-d H:i:s', $end)) : null,
                'status' => $status,
                // No 'progress': learning progress belongs to the LMS; the stored percentage is staff-recorded.
                'stage' => $stage,
                'customerId' => $e['student_code'],
                'student' => $e['student_name'],
                'phone' => (string) $e['student_phone'],
                'enrolledAt' => AuthService::iso($e['placed_at']),
                'amount' => (float) $e['total'],
                'payment' => self::payment($e['payment_status'], $e['order_status']),
                'days' => $days,
                'day' => $status === 'in_progress' && $start !== null ? min($days, (int) floor(($now - $start) / 86400) + 1) : null,
            ];
        }, $rows);
    }

    /** @return list<array<string, mixed>> Enrollment views of one customer's seats (newest first). */
    public static function enrollmentsForStudent(int $agent, int $studentId): array
    {
        return array_map(static fn ($r) => array_intersect_key($r, array_flip(['id', 'leadId', 'orderId', 'course', 'startsAt', 'endsAt', 'status'])),
            self::enrollmentRows($agent, ['e.student_id = ?'], [$studentId]));
    }

    // ------------------------------------------------------------------ shared

    /** @param list<int> $leadIds @return list<array<string, mixed>> */
    public static function forLeads(int $agent, array $leadIds): array
    {
        if (!$leadIds) {
            return [];
        }
        $in = implode(',', array_fill(0, count($leadIds), '?'));
        return array_map([self::class, 'present'], DB::all(self::COLUMNS . " WHERE so.sales_agent_id = ? AND so.lead_id IN ({$in}) ORDER BY o.placed_at DESC, o.id DESC", [$agent, ...$leadIds]));
    }

    /** @return list<array<string, mixed>> */
    public static function forStudent(int $agent, int $studentId): array
    {
        return array_map([self::class, 'present'], DB::all(self::COLUMNS . ' WHERE so.sales_agent_id = ? AND o.student_id = ? ORDER BY o.placed_at DESC, o.id DESC', [$agent, $studentId]));
    }

    /** @param list<int> $ids @return list<array<string, mixed>> */
    public static function forOrderIds(int $agent, array $ids): array
    {
        if (!$ids) {
            return [];
        }
        $in = implode(',', array_fill(0, count($ids), '?'));
        return array_map([self::class, 'present'], DB::all(self::COLUMNS . " WHERE so.sales_agent_id = ? AND o.id IN ({$in}) ORDER BY o.placed_at DESC", [$agent, ...$ids]));
    }

    public static function ownsOrder(int $agent, string $number): bool
    {
        return (bool) DB::value('SELECT 1 FROM orders o JOIN sales_orders so ON so.order_id = o.id WHERE o.order_number = ? AND so.sales_agent_id = ?', [strtoupper(trim($number)), $agent]);
    }

    public static function ownsEnrollment(int $agent, string $code): bool
    {
        return (bool) DB::value('SELECT 1 FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id JOIN sales_orders so ON so.order_id = oi.order_id
                                  WHERE e.enrollment_code = ? AND so.sales_agent_id = ?', [strtoupper(trim($code)), $agent]);
    }

    /** @return array<string, mixed> the agent's order (404 for anyone else's) */
    private static function ownOrder(int $agent, string $number): array
    {
        $o = DB::first(self::COLUMNS . ' WHERE o.order_number = ? AND so.sales_agent_id = ?', [strtoupper(trim($number)), $agent]);
        if (!$o) {
            throw HttpException::notFound('That order no longer exists.');
        }
        return $o;
    }

    /** The portal's payment status: paid · partial · pending (nothing yet) · refunded (or cancelled). */
    public static function payment(string $paymentStatus, string $orderStatus): string
    {
        if (in_array($orderStatus, ['cancelled', 'refunded'], true)) {
            return 'refunded';
        }
        return match ($paymentStatus) {
            'paid', 'partially_refunded' => 'paid',
            'partially_paid' => 'partial',
            default => 'pending',
        };
    }

    /** @param array<string, mixed> $o row from COLUMNS → SalesOrder */
    public static function present(array $o): array
    {
        $hasCommission = (int) $o['com_n'] > 0;
        $rate = $o['sale_rate'] !== null ? Money::of($o['sale_rate']) : SalesService::defaultRate();
        $status = $hasCommission ? SalesCommissionService::portalStatus((string) $o['com_status'])
            : ($o['status'] === 'refunded' ? 'reversed' : ($o['status'] === 'cancelled' ? 'rejected' : 'pending'));
        $note = $o['com_note'];
        if (!$hasCommission && $o['status'] === 'pending') {
            $note = (float) $o['awaiting'] > 0 ? 'Earned once TST verifies the payment.' : 'Earned once the order is paid in full.';
        } elseif (!$hasCommission && $o['status'] === 'cancelled') {
            $note = 'The order was cancelled' . ($o['cancel_reason'] ? " — {$o['cancel_reason']}" : '') . '.';
        }
        return [
            'id' => $o['order_number'],
            'leadId' => $o['lead_id'] ? SalesService::leadNumber((int) $o['lead_id']) : '',
            'customer' => (string) $o['student_name'],
            'course' => (string) $o['course_title'],
            'amount' => (float) $o['total'],
            'commission' => (float) ($hasCommission ? Money::of($o['com_amount']) : Money::percent(Money::of($o['basis']), $rate)),
            'status' => $status,
            'date' => AuthService::iso($o['placed_at']),
            'payment' => self::payment((string) $o['payment_status'], (string) $o['status']),
            'paid' => (float) Money::sub(Money::of($o['amount_paid']), Money::of($o['amount_refunded'])),
            'method' => $o['payment_method'] ?: 'cash',
            'listPrice' => (float) $o['subtotal'],
            'discount' => (float) $o['discount'],
            'notes' => (string) ($o['notes'] ?? ''),
            'paidAt' => AuthService::iso($o['confirmed_at']),
            'refundedAt' => AuthService::iso($o['refunded_at'] ?? $o['cancelled_at']),
            'refundReason' => $o['status'] === 'cancelled' ? ('Cancelled' . ($o['cancel_reason'] ? " — {$o['cancel_reason']}" : '')) : $o['refund_reason'],
            'commissionNote' => $note,
            'payoutId' => null,
            'orderStatus' => $o['status'],
            'awaitingVerification' => (float) $o['awaiting'],
        ];
    }
}
