<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Period;
use App\Middleware\PermissionMiddleware;

/**
 * Who is asking for a report and with which (validated) filters.
 *
 * Ownership is derived from the session, never from the query: a sales agent always gets
 * their own sales (any ?agent= / ?affiliate= is ignored), an affiliate their own referrals.
 * Learners get no reports. Staff need reports.view (or financial_reports.view for the money
 * reports) plus the view permission of the module a report summarises.
 */
final class ReportContext
{
    public const TYPES = ['sales', 'affiliates', 'commissions', 'payouts', 'loyalty'];

    /** Reports an owner (agent / affiliate) may open — always scoped to their own records. */
    private const OWN_TYPES = [
        'agent' => ['sales', 'commissions', 'payouts'],
        'affiliate' => ['affiliates', 'commissions', 'payouts'],
    ];

    /** The module a report summarises → its view permission. */
    private const MODULE = [
        'sales' => 'orders.view', 'affiliates' => 'affiliates.view', 'commissions' => 'commissions.view',
        'payouts' => 'payouts.view', 'loyalty' => 'loyalty.view',
    ];

    private const FINANCIAL = ['sales', 'commissions', 'payouts'];

    public const CHANNELS = ['direct', 'affiliate', 'sales_agent'];

    private function __construct(
        public readonly Request $request,
        /** staff | agent | affiliate */
        public readonly string $scope,
        public readonly Period $period,
        public readonly ?int $agentId,
        public readonly ?int $affiliateId,
        public readonly ?int $courseId,
        public readonly ?string $status,
        public readonly ?string $channel,
    ) {
    }

    public function isStaff(): bool
    {
        return $this->scope === 'staff';
    }

    /** The report types this user may open (for the overview and options). @return list<string> */
    public static function allowedTypes(Request $request): array
    {
        $scope = self::scopeOf($request);
        if ($scope !== 'staff') {
            return self::OWN_TYPES[$scope];
        }
        return array_values(array_filter(self::TYPES, static fn ($t) => self::staffMay($request, $t)));
    }

    /**
     * Builds the context for one report type (or 'analytics' / 'dashboard', staff only).
     * Filters come from the query: date|period, from, to, course, affiliate, agent, status, channel.
     */
    public static function for(Request $request, string $type, string $defaultPreset = 'all', string $dateKey = 'date'): self
    {
        if (!in_array($type, [...self::TYPES, 'analytics', 'overview'], true)) {
            throw HttpException::notFound('That report does not exist.');
        }
        $scope = self::scopeOf($request);
        if ($scope === 'staff') {
            $ok = match ($type) {
                'analytics' => PermissionMiddleware::allows($request, 'reports.view'),
                'overview' => self::allowedTypes($request) !== [],
                default => self::staffMay($request, $type),
            };
            if (!$ok) {
                throw HttpException::forbidden("You don't have permission to view this report.");
            }
        } elseif (!in_array($type, self::OWN_TYPES[$scope], true) && $type !== 'overview') {
            throw HttpException::forbidden("You don't have permission to view this report.");
        }

        $q = static fn (string $k): ?string => is_string($v = $request->query($k)) && trim($v) !== '' ? trim($v) : null;
        $period = Period::resolve($q($dateKey), $q('from'), $q('to'), $defaultPreset, $dateKey);

        $agentId = null;
        $affiliateId = null;
        if ($scope === 'agent') {
            $agentId = (int) $request->userId();
        } elseif ($scope === 'affiliate') {
            $affiliateId = self::ownAffiliate($request);
        } else {
            $agentId = self::agent($q('agent'));
            $affiliateId = self::affiliate($q('affiliate'));
        }

        // Status values differ per report; the overview and analytics have no status filter.
        $status = in_array($type, self::TYPES, true) ? $q('status') : null;
        if ($status !== null && $status !== 'all' && !in_array($status, array_column(self::statuses()[$type], 'id'), true)) {
            throw HttpException::validation(['status' => 'Choose a valid status.']);
        }
        if ($status === 'all') {
            $status = null;
        }
        $channel = $q('channel') === 'all' ? null : $q('channel');
        if ($channel !== null && !in_array($channel, self::CHANNELS, true)) {
            throw HttpException::validation(['channel' => 'Choose a valid channel.']);
        }
        return new self($request, $scope, $period, $agentId, $affiliateId, self::course($q('course')), $status, $channel);
    }

    /** No filters, staff scope — for dashboards, which check their own permissions per widget. */
    public static function unfiltered(Request $request, string $preset = '30d'): self
    {
        return new self($request, 'staff', Period::resolve($preset), null, null, null, null, null);
    }

    /** Status filter values per report (the real enum values of each module). */
    public static function statuses(): array
    {
        $o = static fn (array $m) => array_map(static fn ($id, $label) => ['id' => $id, 'label' => $label], array_keys($m), $m);
        return [
            'sales' => $o(['pending' => 'Pending', 'confirmed' => 'Confirmed', 'completed' => 'Completed', 'cancelled' => 'Cancelled', 'refunded' => 'Refunded']),
            'affiliates' => $o(['active' => 'Active', 'pending' => 'Pending approval', 'suspended' => 'Suspended', 'rejected' => 'Rejected', 'inactive' => 'Inactive']),
            'commissions' => $o(['pending' => 'Pending', 'available' => 'Available', 'paid' => 'Paid', 'cancelled' => 'Cancelled', 'reversed' => 'Reversed']),
            'payouts' => $o(['pending' => 'Pending', 'under_review' => 'Under review', 'approved' => 'Approved', 'processing' => 'Processing',
                'paid' => 'Paid', 'rejected' => 'Rejected', 'cancelled' => 'Cancelled', 'failed' => 'Failed']),
            'loyalty' => $o(['pending' => 'Pending', 'approved' => 'Approved', 'completed' => 'Completed', 'rejected' => 'Rejected', 'cancelled' => 'Cancelled']),
        ];
    }

    // ------------------------------------------------------------------ internals

    private static function scopeOf(Request $request): string
    {
        $portal = $request->user['role_portal'] ?? null;
        $role = $request->user['role_slug'] ?? null;
        if ($portal === 'student' || $role === 'student') {
            throw HttpException::forbidden("Reports aren't available in the learner portal.");
        }
        return match (true) {
            $role === 'sales_agent' => 'agent',
            $role === 'affiliate' => 'affiliate',
            default => 'staff',
        };
    }

    private static function staffMay(Request $request, string $type): bool
    {
        $base = PermissionMiddleware::allows($request, 'reports.view')
            || (in_array($type, self::FINANCIAL, true) && PermissionMiddleware::allows($request, 'financial_reports.view'));
        return $base && PermissionMiddleware::allows($request, self::MODULE[$type]);
    }

    private static function ownAffiliate(Request $request): int
    {
        $id = DB::value('SELECT id FROM affiliates WHERE user_id = ?', [(int) $request->userId()]);
        if ($id === null) {
            throw HttpException::forbidden('No affiliate account is linked to this sign-in.');
        }
        return (int) $id;
    }

    private static function course(?string $v): ?int
    {
        if ($v === null || $v === 'all') {
            return null;
        }
        if (!ctype_digit($v) || !DB::value('SELECT 1 FROM courses WHERE id = ?', [(int) $v])) {
            throw HttpException::validation(['course' => 'That course does not exist.']);
        }
        return (int) $v;
    }

    private static function affiliate(?string $v): ?int
    {
        if ($v === null || $v === 'all') {
            return null;
        }
        $id = preg_match('/^AFF-(\d+)$/i', $v, $m) ? (int) $m[1] : (ctype_digit($v) ? (int) $v : 0);
        if ($id <= 0 || !DB::value('SELECT 1 FROM affiliates WHERE id = ?', [$id])) {
            throw HttpException::validation(['affiliate' => 'That affiliate does not exist.']);
        }
        return $id;
    }

    private static function agent(?string $v): ?int
    {
        if ($v === null || $v === 'all') {
            return null;
        }
        $id = DB::value(
            "SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN sales_agent_profiles p ON p.user_id = u.id
              WHERE r.slug = 'sales_agent' AND (p.agent_code = ? OR u.id = ?)",
            [$v, ctype_digit($v) ? (int) $v : 0],
        );
        if ($id === null) {
            throw HttpException::validation(['agent' => 'That sales agent does not exist.']);
        }
        return (int) $id;
    }
}
