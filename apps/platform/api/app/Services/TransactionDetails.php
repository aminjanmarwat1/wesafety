<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Helpers\Money;

/**
 * The detail drawer of one transaction (TransactionService::show): fields, timeline, related
 * records and a note — read from the source record. Internal staff notes (payments.notes,
 * payout staff notes, wallet adjustment notes) and full account numbers are never included;
 * learners don't see who on the staff recorded something.
 */
final class TransactionDetails
{
    /**
     * @param array<string, mixed> $row normalised row (TransactionService::branch)
     * @return array{sourceId: string, fields: list<array<string, mixed>>, events: list<array<string, string>>, related: list<array<string, mixed>>, note: ?string}
     */
    public static function for(array $row, array $scope): array
    {
        $staff = ($scope['kind'] ?? '') === 'staff';
        $id = (int) $row['src_id'];
        return match ((string) $row['kind']) {
            'payment' => self::payment($id, $staff),
            'commission' => self::commission($id),
            'payout' => self::payout($id),
            'wallet' => self::wallet($id),
            default => self::loyalty($id),
        };
    }

    private static function payment(int $id, bool $staff): array
    {
        $p = DB::first(
            'SELECT p.*, o.id AS oid, o.order_number, o.total AS order_total, o.placed_at, s.student_code, s.full_name AS student_name,
                    cb.full_name AS created_by_name, parent.transaction_ref AS parent_ref, parent.paid_at AS parent_paid_at, parent.amount AS parent_amount
               FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN students s ON s.id = o.student_id
               LEFT JOIN users cb ON cb.id = p.created_by LEFT JOIN payments parent ON parent.id = p.parent_id
              WHERE p.id = ?',
            [$id],
        );
        $courses = array_column(DB::all('SELECT c.title FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = ? ORDER BY oi.id', [(int) $p['oid']]), 'title');
        $method = OrderService::METHODS[$p['method']] ?? (string) $p['method'];
        $by = $staff ? ($p['created_by_name'] ?? 'System') : 'TST';
        $related = [self::ref('order', $p['order_number'])];
        if ($staff && $p['student_code']) {
            $related[] = self::ref('student', $p['student_code'], $p['student_name']);
        }
        if ($p['type'] === 'refund') {
            $fields = [
                self::field('Course', implode(', ', $courses) ?: '—'),
                self::field('Refunded to', $method),
                self::field('Refund', self::pkr($p['amount'])),
                self::field('Original payment', (string) ($p['parent_ref'] ?? '—'), true),
                self::field('Refund reference', (string) $p['transaction_ref'], true),
            ];
            if ($staff) {
                $fields[] = self::field('Reason', (string) ($p['reason'] ?? '—'));
                $fields[] = self::field('Issued by', $by);
            }
            $events = [];
            if ($p['parent_paid_at']) {
                $events[] = self::event($p['parent_paid_at'], 'Paid ' . self::pkr($p['parent_amount']) . " by {$method}", (string) ($p['student_name'] ?? 'Student'));
            }
            $events[] = self::event($p['paid_at'] ?? $p['created_at'], 'Refund of ' . self::pkr($p['amount']) . ($p['status'] === 'paid' ? ' issued' : " — {$p['status']}"), $by);
            return self::out($p['transaction_ref'], $fields, $events, $related, null);
        }
        $fields = [
            self::field(count($courses) > 1 ? 'Courses' : 'Course', implode(', ', $courses) ?: '—'),
            self::field('Payment method', $method),
            self::field('Payment reference', (string) $p['transaction_ref'], true),
        ];
        if ($p['gateway_ref']) {
            $fields[] = self::field('Gateway reference', (string) $p['gateway_ref'], true);
        }
        $fields[] = self::field('Payment status', ['pending' => 'Pending verification', 'paid' => 'Paid', 'failed' => 'Failed', 'refunded' => 'Refunded',
            'partially_refunded' => 'Partially refunded', 'cancelled' => 'Cancelled'][$p['status']] ?? $p['status']);
        $fields[] = self::field('Amount', self::pkr($p['amount']));
        if (Money::isPositive(Money::of($p['refunded_amount']))) {
            $fields[] = self::field('Refunded so far', self::pkr($p['refunded_amount']));
        }
        $fields[] = self::field('Order total', self::pkr($p['order_total']));
        $fields[] = self::field('Order placed', self::when($p['placed_at']));
        $events = [self::event($p['created_at'], 'Payment of ' . self::pkr($p['amount']) . " recorded ({$method})", $by)];
        if ($p['paid_at'] && in_array($p['status'], ['paid', 'partially_refunded', 'refunded'], true)) {
            $events[] = self::event($p['paid_at'], 'Payment confirmed', $by);
        }
        if (in_array($p['status'], ['failed', 'cancelled'], true)) {
            $events[] = self::event($p['updated_at'], $p['status'] === 'failed' ? 'Payment failed' . ($staff && $p['failure_reason'] ? " — {$p['failure_reason']}" : '') : 'Payment cancelled', $by);
        }
        foreach (DB::all("SELECT r.transaction_ref, r.amount, r.paid_at, r.created_at, u.full_name FROM payments r LEFT JOIN users u ON u.id = r.created_by
                           WHERE r.parent_id = ? AND r.type = 'refund' ORDER BY r.id", [$id]) as $r) {
            $events[] = self::event($r['paid_at'] ?? $r['created_at'], 'Refunded ' . self::pkr($r['amount']) . " ({$r['transaction_ref']})", $staff ? ($r['full_name'] ?? 'System') : 'TST');
        }
        $note = match ($p['status']) {
            'pending' => 'Waiting for verification — not counted as paid yet.',
            'failed' => "The payment didn't go through — no money was taken.",
            'cancelled' => 'Cancelled before it was confirmed — no money was taken.',
            'refunded' => 'Refunded in full — see the refund transactions.',
            default => null,
        };
        return self::out($p['transaction_ref'], $fields, self::sorted($events), $related, $note);
    }

    private static function commission(int $id): array
    {
        $c = DB::first(
            'SELECT c.*, o.order_number, co.title AS course_title, s.student_code, s.full_name AS student_name, u.full_name AS beneficiary,
                    sp.agent_code, w.id AS wallet_id
               FROM commissions c JOIN orders o ON o.id = c.order_id JOIN users u ON u.id = c.beneficiary_user_id
               LEFT JOIN courses co ON co.id = c.course_id LEFT JOIN students s ON s.id = c.student_id
               LEFT JOIN sales_agent_profiles sp ON sp.user_id = c.beneficiary_user_id LEFT JOIN wallets w ON w.user_id = c.beneficiary_user_id
              WHERE c.id = ?',
            [$id],
        );
        $num = CommissionService::number($id);
        $live = in_array($c['status'], ['pending', 'available', 'paid'], true) ? Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount'])) : '0.00';
        $fields = [
            self::field('Order', (string) $c['order_number'], true),
            self::field('Customer', (string) ($c['student_name'] ?? '—')),
            self::field('Course', (string) ($c['course_title'] ?? '—')),
            self::field('Commission basis', self::pkr($c['base_amount'])),
            self::field('Rate', CommissionRuleService::summary($c['rate_type'], $c['rate'])),
            self::field('Commission', self::pkr($c['amount'])),
        ];
        if (Money::isPositive(Money::of($c['reversed_amount']))) {
            $fields[] = self::field('Reversed', '−' . self::pkr($c['reversed_amount']));
        }
        $fields[] = self::field('Payable', self::pkr($live));
        $fields[] = self::field('Commission status', CommissionService::LABELS[$c['status']] ?? $c['status']);
        if ($c['status'] === 'pending' && $c['validation_ends_at']) {
            $fields[] = self::field('Available from', self::when($c['validation_ends_at']));
        }
        $events = [self::event($c['earned_at'] ?? $c['created_at'], "Earned on {$c['order_number']} — " . self::pkr($c['amount']), 'Commission engine')];
        if ($c['available_at']) {
            $events[] = self::event($c['available_at'], 'Validation period ended — available in the wallet', 'System');
        }
        if ($c['paid_at']) {
            $events[] = self::event($c['paid_at'], 'Marked paid', 'Finance');
        }
        foreach (DB::all('SELECT amount, created_at FROM commission_adjustments WHERE commission_id = ? ORDER BY id', [$id]) as $a) {
            $events[] = self::event($a['created_at'], 'Reduced by ' . self::pkr($a['amount']) . ' — the order was partly refunded', 'Commission engine');
        }
        if ($c['cancelled_at']) {
            $events[] = self::event($c['cancelled_at'], 'Cancelled' . ($c['status_reason'] ? " — {$c['status_reason']}" : ''), 'Staff');
        }
        if ($c['reversed_at']) {
            $events[] = self::event($c['reversed_at'], 'Reversed' . ($c['status_reason'] ? " — {$c['status_reason']}" : ''), 'Commission engine');
        }
        $related = [self::ref('commission', $num), self::ref('order', $c['order_number']), self::owner($c['source_type'], $c['affiliate_id'], $c['agent_code'], (int) $c['beneficiary_user_id'], $c['beneficiary'])];
        if ($c['wallet_id']) {
            $related[] = self::ref('wallet', WalletService::number((int) $c['wallet_id']));
        }
        $note = in_array($c['status'], ['cancelled', 'reversed'], true) ? "Not payable — this commission doesn't count towards the wallet." : null;
        return self::out($num, $fields, self::sorted($events), $related, $note);
    }

    private static function payout(int $id): array
    {
        $p = DB::first('SELECT p.*, u.full_name AS owner_name, sp.agent_code FROM payout_requests p JOIN users u ON u.id = p.user_id
                          LEFT JOIN sales_agent_profiles sp ON sp.user_id = p.user_id WHERE p.id = ?', [$id]);
        $num = PayoutService::number($id);
        $actorIds = array_values(array_unique(array_filter(array_map('intval', [$p['created_by'], $p['reviewed_by'], $p['approved_by'], $p['processed_by'],
            $p['paid_by'], $p['rejected_by'], $p['cancelled_by'], $p['failed_by']]))));
        $names = $actorIds ? array_column(DB::all('SELECT id, full_name FROM users WHERE id IN (' . implode(',', $actorIds) . ')'), 'full_name', 'id') : [];
        $who = static fn ($uid, string $fallback) => $uid ? ($names[(int) $uid] ?? $fallback) : $fallback;
        $method = AffiliateService::PAYOUT_METHODS[$p['method']] ?? (string) $p['method'];
        $fields = [
            self::field('Method', $method),
            self::field('Paid to', (string) ($p['account_masked'] ?? '—')),
            self::field('Payout status', ['pending' => 'Pending', 'under_review' => 'Under review', 'approved' => 'Approved', 'processing' => 'Processing',
                'paid' => 'Paid', 'rejected' => 'Rejected', 'cancelled' => 'Cancelled', 'failed' => 'Failed'][$p['status']] ?? $p['status']),
            self::field('Requested by', ['affiliate' => 'The affiliate', 'sales_agent' => 'The sales agent', 'staff' => 'Staff, on their behalf'][$p['source']] ?? $p['source']),
        ];
        if ($p['processing_reference']) {
            $fields[] = self::field('Batch reference', (string) $p['processing_reference'], true);
        }
        if ($p['transaction_reference']) {
            $fields[] = self::field('Transfer reference', (string) $p['transaction_reference'], true);
        }
        $events = [self::event($p['requested_at'], 'Payout of ' . self::pkr($p['amount']) . ' requested', $who($p['created_by'], (string) $p['owner_name']))];
        foreach ([
            ['reviewed_at', 'reviewed_by', 'Review started'], ['approved_at', 'approved_by', 'Approved'], ['processed_at', 'processed_by', "Sent for payment ({$method})"],
            ['paid_at', 'paid_by', "Paid to {$p['account_masked']}"], ['rejected_at', 'rejected_by', 'Rejected' . ($p['rejection_reason'] ? " — {$p['rejection_reason']}" : '')],
            ['cancelled_at', 'cancelled_by', 'Cancelled' . ($p['cancel_reason'] ? " — {$p['cancel_reason']}" : '')],
            ['failed_at', 'failed_by', 'Payment failed' . ($p['failure_reason'] ? " — {$p['failure_reason']}" : '')],
        ] as [$at, $by, $text]) {
            if ($p[$at]) {
                $events[] = self::event($p[$at], $text, $who($p[$by], 'Finance'));
            }
        }
        $note = in_array($p['status'], ['rejected', 'cancelled', 'failed'], true) ? 'Not paid — the amount went back to the wallet.'
            : (in_array($p['status'], ['pending', 'under_review', 'approved', 'processing'], true) ? 'In progress — the amount is reserved in the wallet until it is paid.' : null);
        $related = [self::ref('payout', $num), self::ref('wallet', WalletService::number((int) $p['wallet_id'])),
            self::owner($p['owner_type'], $p['affiliate_id'], $p['agent_code'], (int) $p['user_id'], $p['owner_name'])];
        return self::out($num, $fields, self::sorted($events), $related, $note);
    }

    private static function wallet(int $id): array
    {
        $t = DB::first('SELECT t.*, w.owner_type, w.user_id AS owner_id, u.full_name AS owner_name, sp.agent_code, cb.full_name AS created_by_name
                          FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id JOIN users u ON u.id = w.user_id
                          LEFT JOIN sales_agent_profiles sp ON sp.user_id = w.user_id LEFT JOIN users cb ON cb.id = t.created_by WHERE t.id = ?', [$id]);
        $wal = WalletService::number((int) $t['wallet_id']);
        $fields = [
            self::field('Wallet', $wal, true),
            self::field('Reason', (string) ($t['reason'] ?? '—')),
            self::field('Balance before', self::pkr($t['balance_before'])),
            self::field('Balance after', self::pkr($t['balance_after'])),
        ];
        if (Money::isPositive(Money::of($t['owed_after'])) || Money::isPositive(Money::of($t['owed_before']))) {
            $fields[] = self::field('Owed after', self::pkr($t['owed_after']));
        }
        $fields[] = self::field('Posted by', (string) ($t['created_by_name'] ?? 'System'));
        $events = [self::event($t['created_at'], (string) ($t['description'] ?: ('Manual ' . $t['direction'])), (string) ($t['created_by_name'] ?? 'System'))];
        $related = [self::ref('wallet', $wal), self::owner($t['owner_type'], $t['affiliate_id'], $t['agent_code'], (int) $t['owner_id'], $t['owner_name'])];
        return self::out(WalletService::txNumber($id), $fields, $events, $related, $t['status'] === 'pending' ? 'Not applied to the balance yet.' : null);
    }

    private static function loyalty(int $id): array
    {
        $t = DB::first("SELECT lt.*, s.student_code, COALESCE(s.full_name, u.full_name) AS member, x.reward_name, x.status AS redemption_status, cb.full_name AS created_by_name,
                               lo.order_number, le.enrollment_code
                          FROM loyalty_transactions lt JOIN users u ON u.id = lt.user_id LEFT JOIN students s ON s.user_id = lt.user_id
                          LEFT JOIN loyalty_redemptions x ON x.id = lt.redemption_id LEFT JOIN users cb ON cb.id = lt.created_by
                          LEFT JOIN orders lo ON lt.reference_type = 'order' AND lo.id = lt.reference_id
                          LEFT JOIN enrollments le ON lt.reference_type = 'enrollment' AND le.id = lt.reference_id
                         WHERE lt.id = ?", [$id]);
        $sign = (int) $t['points'] >= 0 ? '+' : '−';
        $fields = [
            self::field('Source', ['purchase' => 'Course purchase', 'completion' => 'Course completion', 'welcome' => 'Welcome bonus', 'adjustment' => 'Manual adjustment',
                'redemption' => 'Reward redemption', 'expiry' => 'Points expiry'][$t['source']] ?? ucfirst((string) $t['source'])),
            self::field('Points', $sign . number_format(abs((int) $t['points']))),
            self::field('Balance before', number_format((int) $t['balance_before']) . ' pts'),
            self::field('Balance after', number_format((int) $t['balance_after']) . ' pts'),
        ];
        if ($t['reward_name']) {
            $fields[] = self::field('Reward', (string) $t['reward_name']);
            $fields[] = self::field('Redemption status', ucfirst((string) $t['redemption_status']));
        }
        if ($t['expires_at']) {
            $fields[] = self::field('Expires', self::when($t['expires_at']));
        }
        $fields[] = self::field('Recorded by', (string) ($t['created_by_name'] ?? 'Loyalty programme'));
        $related = [];
        if ($t['redemption_id']) {
            $related[] = self::ref('redemption', LoyaltyService::redemptionNumber((int) $t['redemption_id']), $t['reward_name']);
        } elseif ($t['order_number']) {
            $related[] = self::ref('order', $t['order_number']);
        } elseif ($t['enrollment_code']) {
            $related[] = self::ref('enrollment', $t['enrollment_code']);
        }
        if ($t['student_code']) {
            $related[] = self::ref('student', $t['student_code'], $t['member']);
        }
        return self::out(LoyaltyService::txNumber($id), $fields, [self::event($t['created_at'], (string) ($t['description'] ?: 'Points ' . $t['type']), (string) ($t['created_by_name'] ?? 'Loyalty programme'))],
            $related, 'Loyalty points are not money — they never count towards PKR totals.');
    }

    // ------------------------------------------------------------------ helpers

    private static function out(string $sourceId, array $fields, array $events, array $related, ?string $note): array
    {
        return ['sourceId' => $sourceId, 'fields' => $fields, 'events' => $events, 'related' => array_values(array_filter($related)), 'note' => $note];
    }

    private static function field(string $label, string $value, bool $mono = false): array
    {
        return ['label' => $label, 'value' => $value] + ($mono ? ['mono' => true] : []);
    }

    private static function event(?string $at, string $text, string $actor): array
    {
        return ['at' => AuthService::iso((string) $at), 'text' => $text, 'actor' => $actor];
    }

    /** @param list<array{at: string}> $events oldest first */
    private static function sorted(array $events): array
    {
        usort($events, static fn ($a, $b) => strcmp((string) $a['at'], (string) $b['at']));
        return $events;
    }

    private static function ref(string $kind, ?string $id, ?string $label = null): ?array
    {
        return $id === null || $id === '' ? null : ['label' => $label ?? $id, 'kind' => $kind, 'id' => $id];
    }

    private static function owner(string $type, mixed $affiliateId, ?string $agentCode, int $userId, ?string $name): ?array
    {
        return $type === 'affiliate'
            ? self::ref('affiliate', AffiliateService::number((int) $affiliateId), $name)
            : self::ref('sales_agent', $agentCode ?: sprintf('AGT-%04d', $userId), $name);
    }

    private static function pkr(mixed $v): string
    {
        return 'PKR ' . number_format((float) Money::of($v), 2);
    }

    private static function when(?string $utc): string
    {
        return $utc ? TransactionService::localTime(AuthService::iso($utc)) : '—';
    }
}
