<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;

/**
 * Help & Support settings for the signed-in user's portal: request categories and priorities
 * (no promised response times — there's no SLA), attachment rules, the support contact channels
 * that are actually configured (SUPPORT_* in .env; empty ones are left out), and the real
 * programme figures the static help text quotes (payout minimum, validation days, limits…).
 */
final class HelpService
{
    public const CATEGORIES = [
        'student' => [
            'getting-started' => 'Getting started', 'courses' => 'Courses & online learning', 'enrollments' => 'Enrollments',
            'payments' => 'Payments & refunds', 'certificates' => 'Certificates', 'rewards' => 'Loyalty points & rewards',
            'account' => 'Account & sign-in', 'other' => 'Something else',
        ],
        'affiliate' => [
            'referral-links' => 'Referral links & tracking', 'commissions' => 'Commissions', 'payouts' => 'Payouts & wallet',
            'courses' => 'Courses & promotions', 'account' => 'Account & profile', 'technical' => "Something isn't working", 'other' => 'Something else',
        ],
        'sales_agent' => [
            'leads' => 'Leads & follow-ups', 'customers' => 'Customers & enrolments', 'orders' => 'Orders & payments',
            'commissions' => 'Commissions', 'targets' => 'Targets', 'payouts' => 'Payouts & wallet',
            'technical' => "Something isn't working", 'other' => 'Something else',
        ],
        'admin' => [
            'technical' => "Something isn't working", 'access' => 'Access & permissions', 'payouts' => 'Commissions & payouts',
            'orders' => 'Orders & refunds', 'data' => 'Fix incorrect data', 'feature' => 'Suggest an improvement', 'other' => 'Something else',
        ],
    ];

    public const PRIORITIES = [
        'low' => ['Low', 'A general question'],
        'normal' => ['Normal', 'Something needs looking at'],
        'high' => ['High', 'Money, access or a sale is affected'],
        'urgent' => ['Urgent', "I can't use my account at all"],
    ];

    /** Extension → acceptable detected types (by file contents). */
    public const FILE_TYPES = [
        'png' => ['image/png'], 'jpg' => ['image/jpeg'], 'jpeg' => ['image/jpeg'], 'webp' => ['image/webp'],
        'pdf' => ['application/pdf'], 'txt' => ['text/plain'], 'csv' => ['text/plain', 'text/csv', 'application/csv'],
        'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'],
        'xlsx' => ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip'],
    ];

    /** GET /api/help — the signed-in user's Help settings. */
    public static function meta(Request $request): array
    {
        $portal = self::portal($request);
        $form = $portal === 'super_admin' ? 'admin' : $portal;
        $c = static fn (string $k) => trim((string) Config::get("app.support.{$k}", ''));
        $contact = array_filter(['email' => $c('email'), 'phone' => $c('phone'), 'whatsapp' => $c('whatsapp'), 'hours' => $c('hours')], static fn ($v) => $v !== '');
        return [
            'portal' => $portal,
            // Super Admins answer requests; they don't send them.
            'canSubmit' => $portal !== 'super_admin',
            'contact' => $contact ?: null,
            'categories' => array_map(static fn ($k, $v) => ['value' => $k, 'label' => $v], array_keys(self::CATEGORIES[$form]), self::CATEGORIES[$form]),
            'priorities' => array_map(static fn ($k, $v) => ['value' => $k, 'label' => $v[0], 'description' => $v[1]], array_keys(self::PRIORITIES), self::PRIORITIES),
            'attachments' => self::attachmentRules(),
            'facts' => self::facts($request, $portal),
        ];
    }

    /** @return array{maxFiles: int, maxBytes: int, extensions: list<string>} */
    public static function attachmentRules(): array
    {
        return [
            'maxFiles' => (int) Config::get('app.support.max_files', 5),
            'maxBytes' => (int) Config::get('app.support.max_file_bytes', 5 * 1024 * 1024),
            'extensions' => array_keys(self::FILE_TYPES),
        ];
    }

    /** student | affiliate | sales_agent | admin | super_admin (from the session, never the request). */
    public static function portal(Request $request): string
    {
        $u = $request->user ?? [];
        return match (true) {
            ($u['role_slug'] ?? '') === 'super_admin' => 'super_admin',
            ($u['role_portal'] ?? '') === 'student' => 'student',
            ($u['role_portal'] ?? '') === 'affiliate' => 'affiliate',
            ($u['role_portal'] ?? '') === 'sales_agent' => 'sales_agent',
            in_array($u['role_portal'] ?? '', ['admin', 'staff'], true) => 'admin',
            default => throw HttpException::forbidden('Help is not available for this account.'),
        };
    }

    /** The real figures the help text quotes, per portal. */
    private static function facts(Request $request, string $portal): array
    {
        $num = static fn (string $k, $d) => (float) Config::get($k, $d);
        $common = [
            'minPayout' => $num('app.payouts.min_amount', '5000'),
            'maxPayout' => $num('app.payouts.max_amount', '1000000'),
        ];
        return match ($portal) {
            'student' => [
                'loyaltyExpiryMonths' => (int) Config::get('app.loyalty.expiry_months', 24),
                'pointValuePkr' => $num('app.loyalty.point_value_pkr', '1'),
            ],
            'affiliate' => $common + [
                'validationDays' => (int) Config::get('app.commissions.validation_days', 14),
                'attributionDays' => ReferralService::windowDays(),
                'defaultRate' => $num('app.commissions.default_rate', '10'),
                // The affiliate's own base rate (null = course / rule rates apply).
                'ownRate' => ($r = DB::value('SELECT commission_rate FROM affiliates WHERE user_id = ?', [$request->userId()])) === null || $r === false ? null : (float) $r,
            ],
            'sales_agent' => $common + [
                'validationDays' => (int) Config::get('app.sales.validation_days', 7),
                'refundWindowDays' => (int) Config::get('app.sales.refund_window_days', 5),
                'ownRate' => (float) SalesService::rateOf($request->userId()),
                'monthlyTarget' => SalesInsightsService::target($request->userId(), 'revenue', substr(Dates::today(), 0, 7)) ?: null,
            ],
            default => $common + [
                'validationDays' => (int) Config::get('app.commissions.validation_days', 14),
                'attributionDays' => ReferralService::windowDays(),
                'refundLimit' => $num('app.orders.admin_refund_limit', '50000'),
                'maxCommissionRate' => $num('app.referrals.admin_max_commission_rate', '15'),
                'maxFixedCommission' => $num('app.commissions.admin_max_fixed', '50000'),
                'maxAgentRate' => $num('app.sales.admin_max_rate', '10'),
                'loyaltyAdjustLimit' => (int) Config::get('app.loyalty.admin_adjust_limit', 1000),
                'loyaltyRewardLimit' => (int) Config::get('app.loyalty.admin_reward_limit', 5000),
                'loyaltyExpiryMonths' => (int) Config::get('app.loyalty.expiry_months', 24),
                'salesValidationDays' => (int) Config::get('app.sales.validation_days', 7),
            ],
        };
    }
}
