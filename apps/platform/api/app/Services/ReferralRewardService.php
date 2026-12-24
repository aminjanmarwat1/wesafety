<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\Request;
use App\Middleware\PermissionMiddleware;

/**
 * Referral rewards (staff): the affiliate commissions earned through referrals — one row per
 * commission whose `referral_id` is set — with totals and the top referrers. Read-only; amounts
 * come straight from `commissions` (the same figures as the Commissions pages). Referrals only
 * ever reward affiliates: learners have no referral codes and earn no points for referrals.
 */
final class ReferralRewardService
{
    private const FROM = ' FROM commissions c
          JOIN referrals r ON r.id = c.referral_id
          JOIN affiliates a ON a.id = c.affiliate_id
          JOIN users au ON au.id = a.user_id
          JOIN orders o ON o.id = c.order_id
          LEFT JOIN students s ON s.id = c.student_id
          LEFT JOIN courses co ON co.id = c.course_id
         WHERE c.referral_id IS NOT NULL';

    /** "awaiting" = pending + available (not paid out yet). */
    private const STATUS_FILTERS = ['pending', 'available', 'paid', 'cancelled', 'reversed', 'awaiting'];

    /** GET /api/referrals/rewards — needs referrals.view (route) and commissions.view (money). */
    public static function rewards(Request $request): array
    {
        PermissionMiddleware::authorize($request, 'commissions.view');
        [$where, $params] = self::filters($request);
        $page = max(1, (int) ($request->query('page') ?? 1));
        $per = min(100, max(1, (int) ($request->query('per_page') ?? 10)));
        $total = (int) DB::value('SELECT COUNT(*)' . self::FROM . $where, $params);
        $rows = DB::all(
            'SELECT c.id, c.status, c.amount, c.reversed_amount, c.earned_at, c.created_at, c.student_id,
                    r.id AS referral_id, r.status AS referral_status,
                    a.id AS affiliate_id, a.partner_code, au.full_name AS affiliate_name,
                    o.order_number, s.student_code, s.full_name AS student_name, co.title AS course_title'
                . self::FROM . $where
                . ' ORDER BY COALESCE(c.earned_at, c.created_at) DESC, c.id DESC LIMIT ' . $per . ' OFFSET ' . (($page - 1) * $per),
            $params,
        );
        return [
            'items' => array_map(self::present(...), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'stats' => self::stats(),
            'topReferrers' => self::topReferrers(),
            'policy' => [
                'attributionDays' => ReferralService::windowDays(),
                'validationDays' => (int) Config::get('app.commissions.validation_days', 14),
                'minPayout' => (float) Config::get('app.payouts.min_amount', '5000'),
            ],
        ];
    }

    /** @return array{0: string, 1: array<string, mixed>} */
    private static function filters(Request $request): array
    {
        $where = '';
        $params = [];
        $status = (string) $request->query('status', '');
        if ($status === 'awaiting') {
            $where .= " AND c.status IN ('pending', 'available')";
        } elseif (in_array($status, self::STATUS_FILTERS, true)) {
            $where .= ' AND c.status = :status';
            $params['status'] = $status;
        }
        $q = trim((string) $request->query('search', ''));
        if ($q !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['au.full_name LIKE :q1', 'a.partner_code LIKE :q2', 's.full_name LIKE :q3', 's.student_code LIKE :q4', 'co.title LIKE :q5', 'o.order_number LIKE :q6'];
            $params += ['q1' => $like, 'q2' => $like, 'q3' => $like, 'q4' => $like, 'q5' => $like, 'q6' => $like];
            if (($rid = ReferralService::idFrom($q)) !== null) {
                $parts[] = 'r.id = :rid';
                $params['rid'] = $rid;
            }
            if (($cid = CommissionService::idFrom($q)) !== null) {
                $parts[] = 'c.id = :cid';
                $params['cid'] = $cid;
            }
            $where .= ' AND (' . implode(' OR ', $parts) . ')';
        }
        return [$where, $params];
    }

    /** Totals for every referral commission (not the list filters), as on the Commissions page. */
    private static function stats(): array
    {
        $row = DB::first(
            "SELECT COUNT(*) AS n,
                    COALESCE(SUM(CASE WHEN c.status IN ('pending', 'available', 'paid') THEN c.amount - c.reversed_amount END), 0) AS generated,
                    COALESCE(SUM(CASE WHEN c.status IN ('pending', 'available') THEN c.amount - c.reversed_amount END), 0) AS awaiting,
                    COALESCE(SUM(CASE WHEN c.status = 'paid' THEN c.amount - c.reversed_amount END), 0) AS paid,
                    SUM(c.status IN ('cancelled', 'reversed')) AS voided_n,
                    COALESCE(SUM(CASE WHEN c.status IN ('cancelled', 'reversed') THEN c.amount WHEN c.status IN ('pending', 'available', 'paid') THEN c.reversed_amount END), 0) AS voided,
                    COUNT(DISTINCT c.referral_id) AS referrals"
                . self::FROM,
        ) ?? [];
        return [
            'count' => (int) ($row['n'] ?? 0),
            'referrals' => (int) ($row['referrals'] ?? 0),
            'generated' => round((float) ($row['generated'] ?? 0), 2),
            'awaiting' => round((float) ($row['awaiting'] ?? 0), 2),
            'paid' => round((float) ($row['paid'] ?? 0), 2),
            'reversedCount' => (int) ($row['voided_n'] ?? 0),
            'reversed' => round((float) ($row['voided'] ?? 0), 2),
        ];
    }

    /** Affiliates with converted referrals, most conversions first (then commission). */
    private static function topReferrers(): array
    {
        $rows = DB::all(
            "SELECT a.id, a.partner_code, au.full_name,
                    SUM(r.student_id IS NOT NULL AND r.status <> 'rejected') AS learners,
                    SUM(r.status = 'converted') AS converted,
                    COALESCE(SUM((SELECT COALESCE(SUM(cm.amount - cm.reversed_amount), 0) FROM commissions cm
                                   WHERE cm.referral_id = r.id AND cm.status IN ('pending', 'available', 'paid'))), 0) AS commission
               FROM referrals r
               JOIN affiliates a ON a.id = r.affiliate_id
               JOIN users au ON au.id = a.user_id
              GROUP BY a.id, a.partner_code, au.full_name
             HAVING converted > 0
              ORDER BY converted DESC, commission DESC, a.id
              LIMIT 5",
        );
        return array_map(static fn ($r) => [
            'affiliate' => ['id' => AffiliateService::number((int) $r['id']), 'name' => $r['full_name'], 'code' => $r['partner_code']],
            'learners' => (int) $r['learners'],
            'converted' => (int) $r['converted'],
            'commission' => round((float) $r['commission'], 2),
        ], $rows);
    }

    private static function present(array $c): array
    {
        $live = in_array($c['status'], CommissionService::LIVE, true);
        return [
            'id' => CommissionService::number((int) $c['id']),
            'status' => $c['status'],
            'statusLabel' => CommissionService::LABELS[$c['status']] ?? $c['status'],
            'referral' => ['id' => ReferralService::number((int) $c['referral_id']), 'status' => $c['referral_status']],
            'affiliate' => ['id' => AffiliateService::number((int) $c['affiliate_id']), 'name' => $c['affiliate_name'], 'code' => $c['partner_code']],
            'customer' => $c['student_id'] ? ['id' => $c['student_code'], 'name' => $c['student_name']] : null,
            'courseTitle' => $c['course_title'],
            'order' => $c['order_number'],
            'amount' => round((float) $c['amount'], 2),
            'reversedAmount' => round((float) $c['reversed_amount'], 2),
            /** What the affiliate keeps: amount − reversals while live, 0 once cancelled/reversed. */
            'payable' => $live ? round((float) $c['amount'] - (float) $c['reversed_amount'], 2) : 0.0,
            'earnedAt' => AuthService::iso($c['earned_at'] ?? $c['created_at']),
        ];
    }
}
