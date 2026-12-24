<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;
use App\Middleware\PermissionMiddleware;

/**
 * Shared pieces of the Sales module: who the signed-in agent is, public numbers, date ranges
 * and the reference data the Sales Agent portal shows (courses, rates, batches).
 *
 * The sales channel is separate from affiliate attribution: an agent's work is recorded in
 * sales_leads / sales_orders / commissions (source_type sales_agent) and never touches
 * referrals, affiliate_id or referral_id. An order can carry both attributions at once.
 */
final class SalesService
{
    public const LEAD_STATUSES = ['new', 'contacted', 'interested', 'follow_up', 'qualified', 'converted', 'lost'];
    public const STATUS_LABELS = [
        'new' => 'New', 'contacted' => 'Contacted', 'interested' => 'Interested', 'follow_up' => 'Follow-up',
        'qualified' => 'Qualified', 'converted' => 'Converted', 'lost' => 'Lost',
    ];
    /** Funnel stage each status implies at minimum: 0 unqualified · 1 qualified · 2 interested · 3 converted. */
    public const STAGE_OF = ['new' => 0, 'contacted' => 1, 'interested' => 2, 'follow_up' => 1, 'qualified' => 2, 'converted' => 3, 'lost' => 0];
    public const SOURCES = ['Website', 'Referral', 'Facebook', 'WhatsApp', 'Phone', 'Walk-in', 'Other'];
    public const PRIORITIES = ['high', 'medium', 'low'];
    public const LOST_REASONS = ['Fee too high', 'Chose another institute', "Couldn't reach them", "Batch dates don't suit", 'Not eligible yet', 'No longer interested'];
    public const CHANNELS = ['call' => 'Phone call', 'whatsapp' => 'WhatsApp', 'email' => 'Email', 'meeting' => 'Meeting'];
    public const PAYMENT_METHODS = ['cash' => 'Cash', 'bank_transfer' => 'Bank transfer', 'card' => 'Card', 'jazzcash' => 'JazzCash', 'easypaisa' => 'Easypaisa'];

    // ------------------------------------------------------------------ identity

    /**
     * The signed-in sales agent's user id. Every portal query is scoped by it — a sales agent id
     * sent by the browser is never used. Other roles get 403.
     */
    public static function agentId(Request $request): int
    {
        if (($request->user['role_slug'] ?? '') !== 'sales_agent') {
            throw HttpException::forbidden('Only sales agents can use the Sales portal.');
        }
        $id = $request->userId();
        SalesAgentService::ensureProfile($id);
        return $id;
    }

    /** Whether the request comes from a sales agent (generic endpoints scope their data then). */
    public static function isAgent(Request $request): bool
    {
        return ($request->user['role_slug'] ?? '') === 'sales_agent';
    }

    // ------------------------------------------------------------------ numbers

    public static function leadNumber(int $id): string
    {
        return sprintf('LD-%05d', $id);
    }

    public static function leadIdFrom(string $public): ?int
    {
        return preg_match('/^LD-(\d{1,12})$/i', trim($public), $m) ? (int) $m[1] : null;
    }

    public static function followUpNumber(int $id): string
    {
        return sprintf('FU-%05d', $id);
    }

    public static function followUpIdFrom(string $public): ?int
    {
        return preg_match('/^FU-(\d{1,12})$/i', trim($public), $m) ? (int) $m[1] : null;
    }

    /** Last 10 digits of a phone number: "0300 1234567" and "+92 300 1234567" are the same number. */
    public static function phoneKey(?string $phone): ?string
    {
        $d = (string) preg_replace('/\D/', '', (string) $phone);
        return strlen($d) >= 7 ? substr($d, -10) : null;
    }

    // ------------------------------------------------------------------ rates and periods

    public static function defaultRate(): string
    {
        return Money::of((string) Config::get('app.sales.default_rate', '5'));
    }

    /** The agent's commission % now (their own rate, or the default). */
    public static function rateOf(int $userId): string
    {
        $r = DB::value('SELECT commission_rate FROM sales_agent_profiles WHERE user_id = ?', [$userId]);
        return $r === null || $r === false ? self::defaultRate() : Money::of($r);
    }

    public static function validationDays(): int
    {
        return (int) Config::get('app.sales.validation_days', 7);
    }

    public static function refundWindowDays(): int
    {
        return min(self::validationDays(), (int) Config::get('app.sales.refund_window_days', 5));
    }

    /**
     * Dashboard / performance range → [fromDay, toDay] (business days, inclusive) and a label.
     * Presets: today, 7d, 30d, 90d, month, year, custom (from/to, at most a year back).
     * @return array{0: string, 1: string, 2: string}
     */
    public static function range(Request $request, string $default = '30d', ?string $force = null): array
    {
        $today = Dates::today();
        $preset = $force ?? (string) $request->query('preset', $default);
        $fmt = static fn (string $d) => gmdate('d M Y', strtotime($d . ' 00:00:00 UTC'));
        switch ($preset) {
            case 'today':
                return [$today, $today, 'Today'];
            case '7d':
                return [Dates::addDays($today, -6), $today, 'Last 7 days'];
            case '90d':
                return [Dates::addDays($today, -89), $today, 'Last 3 months'];
            case 'month':
                return [Dates::monthStart($today), $today, 'This month'];
            case 'year':
                return [substr($today, 0, 4) . '-01-01', $today, 'This year'];
            case 'custom':
                $from = (string) $request->query('from', '');
                $to = (string) $request->query('to', '');
                if (self::isDay($from) && self::isDay($to) && $from <= $to) {
                    $from = max($from, Dates::addDays($today, -365));
                    $to = min($to, $today);
                    if ($from <= $to) {
                        return [$from, $to, $fmt($from) . ' – ' . $fmt($to)];
                    }
                }
                return [Dates::addDays($today, -29), $today, 'Last 30 days'];
            default:
                return [Dates::addDays($today, -29), $today, 'Last 30 days'];
        }
    }

    /**
     * List filters' date range (DateRangeValue: all, today, 7d, 30d, month, custom) → UTC bounds or null.
     * @return array{0: ?string, 1: ?string, 2: string} fromUtc, toUtc, label
     */
    public static function listRange(Request $request): array
    {
        $today = Dates::today();
        $preset = (string) $request->query('date', 'all');
        [$from, $to, $label] = match ($preset) {
            'today' => [$today, $today, 'Today'],
            '7d' => [Dates::addDays($today, -6), $today, 'Last 7 days'],
            '30d' => [Dates::addDays($today, -29), $today, 'Last 30 days'],
            'month' => [Dates::monthStart($today), $today, 'This month'],
            'custom' => self::isDay($f = (string) $request->query('from', '')) && self::isDay($t = (string) $request->query('to', '')) && $f <= $t
                ? [$f, $t, "{$f} – {$t}"] : [null, null, 'All time'],
            default => [null, null, 'All time'],
        };
        return $from === null ? [null, null, $label] : [Dates::dayBoundUtc($from), Dates::dayBoundUtc($to, true), $label];
    }

    public static function isDay(string $v): bool
    {
        return (bool) preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) && checkdate((int) substr($v, 5, 2), (int) substr($v, 8, 2), (int) substr($v, 0, 4));
    }

    /** % change vs the previous period, one decimal (null when there's nothing to compare). */
    public static function change(float $cur, float $prev): ?float
    {
        return $prev > 0 ? round(($cur - $prev) / $prev * 100, 1) : null;
    }

    /** @return array{page: int, per: int} */
    public static function paging(Request $request, int $default = 10): array
    {
        return [
            'page' => max(1, (int) ($request->query('page') ?? 1)),
            'per' => min(100, max(1, (int) ($request->query('page_size') ?? $request->query('per_page') ?? $default))),
        ];
    }

    // ------------------------------------------------------------------ reference data

    /** Active courses agents can sell: id, title, price now (sale price when lower), length in days. */
    public static function courses(): array
    {
        return array_map(static fn ($c) => [
            'id' => (string) $c['id'],
            'title' => $c['title'],
            'price' => (float) ($c['sale_price'] !== null && (float) $c['sale_price'] < (float) $c['price'] ? $c['sale_price'] : $c['price']),
            'days' => self::courseDays($c),
        ], DB::all("SELECT id, title, price, sale_price, duration_value, duration_unit FROM courses WHERE status = 'active' ORDER BY price, title"));
    }

    /** A course's length in calendar days (from its duration), at least 1. */
    public static function courseDays(array $c): int
    {
        $v = max(1, (int) ($c['duration_value'] ?? 1));
        return match ($c['duration_unit'] ?? 'days') {
            'hours' => max(1, (int) ceil($v / 8)),
            'weeks' => $v * 7,
            'months' => $v * 30,
            default => $v,
        };
    }

    /** The next batch start days (Mondays, at least two days away), soonest first. */
    public static function batches(int $count = 8): array
    {
        $d = new \DateTimeImmutable(Dates::addDays(Dates::today(), 2), new \DateTimeZone('UTC'));
        $dow = (int) $d->format('N');
        $d = $d->modify('+' . ((8 - $dow) % 7) . ' days');
        $out = [];
        for ($k = 0; $k < $count; $k++) {
            $out[] = $d->modify("+{$k} weeks")->format('Y-m-d');
        }
        return $out;
    }

    /** GET /api/sales/meta — what the portal's forms need, from the database and config. */
    public static function meta(Request $request): array
    {
        $agent = self::agentId($request);
        return [
            'courses' => self::courses(),
            'commissionRate' => (float) self::rateOf($agent),
            'pendingDays' => self::validationDays(),
            'refundWindowDays' => self::refundWindowDays(),
            'minimumPayout' => (float) PayoutService::minAmount(),
            'canDiscount' => PermissionMiddleware::allows($request, 'orders.override_price'),
            'sources' => self::SOURCES,
            'statuses' => self::LEAD_STATUSES,
            'priorities' => self::PRIORITIES,
            'lostReasons' => self::LOST_REASONS,
            'batches' => self::batches(),
            'paymentMethods' => array_map(static fn ($k, $v) => ['value' => $k, 'label' => $v], array_keys(self::PAYMENT_METHODS), self::PAYMENT_METHODS),
            'currency' => WalletService::currency(),
        ];
    }

    /** Writes one immutable lead activity row. */
    public static function activity(Request $request, int $leadId, ?int $agentId, string $kind, string $title, ?string $detail = null, ?string $channel = null, array $meta = []): void
    {
        DB::query(
            'INSERT INTO sales_lead_activities (lead_id, sales_agent_id, kind, channel, title, detail, meta, actor_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [$leadId, $agentId, $kind, $channel, mb_substr($title, 0, 160), $detail === null ? null : mb_substr($detail, 0, 500),
                $meta ? json_encode($meta, JSON_UNESCAPED_UNICODE) : null, $request->userId() ?: null],
        );
    }

    public static function pkr(float|string $n): string
    {
        return 'PKR ' . number_format((float) $n, 0);
    }
}
