<?php

declare(strict_types=1);

namespace App\Services;

/**
 * The one definition of every permission (Stage 1.3.4, docs/architecture/PHASE_1_3_4_IMPLEMENTATION_REPORT.md).
 *
 * Used by the seeder (which permissions exist, first-time role defaults), by RoleResolver (where a permission
 * takes effect), by RoleService (what the Super Admin may grant) and served to the React Roles & Permissions
 * page (GET /api/permissions/catalogue), so no client keeps its own list. Which role holds which permission
 * lives in the database (role_permissions) and is changed by the Super Admin; this file only describes them.
 *
 * Scope: the portal applications whose API checks a permission. A permission only takes effect for a user
 * whose portal is in its scope, and can only be granted to a role whose portal is in its scope — e.g. the
 * Admin-portal Students permissions can never open the Students API to a Sales Agent, whatever is stored.
 */
final class PermissionCatalogue
{
    public const ACTIONS = ['view', 'create', 'edit', 'delete'];

    /** Modules that stay with the Super Admin: never granted to another role, never effective for one. */
    public const RESERVED_MODULES = ['team', 'roles'];

    /** Actions whose grant needs an explicit confirmation (a confirmation rule, not a restriction). */
    public const SENSITIVE_ACTIONS = ['delete', 'approve', 'process', 'adjust', 'refund', 'reverse', 'suspend', 'import', 'override_price'];

    public const ADMIN = 'admin';
    public const SALES = 'sales_agent';

    /** Portal application => label (the application slugs of Stage 1.3.3). */
    public const PORTALS = [
        'super_admin' => 'Super Admin',
        'admin' => 'Admin portal',
        'sales_agent' => 'Sales Agent portal',
        'affiliate' => 'Affiliate portal',
        'student' => 'Learner portal',
    ];

    /** roles.portal => the portal application a role's permissions are for ('staff' roles work in the Admin portal). */
    private const ROLE_PORTAL = [
        'super_admin' => 'super_admin', 'admin' => 'admin', 'staff' => 'admin',
        'sales_agent' => 'sales_agent', 'affiliate' => 'affiliate', 'student' => 'student',
    ];

    /**
     * module => [label, group, CRUD actions created for it, scope]. The labels also build the descriptions of
     * the CRUD permissions ("View Sales Agents"), exactly as the seeder always has. Modules with no CRUD
     * actions only have the additional permissions below.
     */
    private const MODULES = [
        'students' => ['Students', 'Learning', self::ACTIONS, [self::ADMIN]],
        'courses' => ['Courses', 'Learning', self::ACTIONS, [self::ADMIN]],
        'enrollments' => ['Enrollments', 'Learning', self::ACTIONS, [self::ADMIN]],
        'orders' => ['Orders', 'Sales & orders', self::ACTIONS, [self::ADMIN]],
        'payments' => ['Payments', 'Sales & orders', [], [self::ADMIN]],
        'leads' => ['Leads', 'Sales & orders', self::ACTIONS, [self::SALES]],
        'customers' => ['Customers', 'Sales & orders', self::ACTIONS, [self::SALES]],
        'performance' => ['Performance', 'Sales & orders', self::ACTIONS, [self::SALES]],
        'sales_payouts' => ['Sales payouts', 'Sales & orders', [], [self::SALES]],
        'sales_agents' => ['Sales Agents', 'Sales & orders', self::ACTIONS, [self::ADMIN]],
        'affiliates' => ['Affiliates', 'Affiliates & marketing', self::ACTIONS, [self::ADMIN]],
        'affiliate_links' => ['Referral links', 'Affiliates & marketing', [], [self::ADMIN]],
        'referrals' => ['Referrals', 'Affiliates & marketing', self::ACTIONS, [self::ADMIN]],
        'campaigns' => ['Campaigns', 'Affiliates & marketing', self::ACTIONS, [self::ADMIN]],
        'materials' => ['Marketing materials', 'Affiliates & marketing', ['view', 'create', 'edit'], [self::ADMIN]],
        'commissions' => ['Commissions', 'Finance', self::ACTIONS, [self::ADMIN]],
        'commission_rules' => ['Commission rules', 'Finance', [], [self::ADMIN]],
        'wallets' => ['Wallets', 'Finance', self::ACTIONS, [self::ADMIN]],
        'payouts' => ['Payouts', 'Finance', self::ACTIONS, [self::ADMIN]],
        'transactions' => ['Transactions', 'Finance', self::ACTIONS, [self::ADMIN]],
        'financial_reports' => ['Financial Reports', 'Finance', self::ACTIONS, [self::ADMIN]],
        'reports' => ['Reports', 'Reports', self::ACTIONS, [self::ADMIN]],
        'loyalty' => ['Loyalty', 'Engagement', self::ACTIONS, [self::ADMIN]],
        'support' => ['Support', 'Communication', self::ACTIONS, [self::ADMIN]],
        'announcements' => ['Announcements', 'Communication', ['view', 'create', 'edit'], [self::ADMIN]],
        'team' => ['Team', 'Super Admin only', self::ACTIONS, []],
        'roles' => ['Roles & Permissions', 'Super Admin only', ['view', 'edit'], []],
        // Stage 1.3.8: website enquiries are handled by the Super Admin only (no portal scope, so these can never
        // be granted to, or take effect for, another role). Inserted into existing databases by migration 030.
        'enquiries' => ['Website enquiries', 'Super Admin only', ['view', 'edit'], []],
    ];

    /** Descriptions that differ from the generated "Action Label" (as created by migrations 023 and 025). */
    private const DESCRIPTIONS = [
        'announcements.view' => 'View announcement drafts and publication history',
        'announcements.create' => 'Create and publish announcements',
        'announcements.edit' => 'Edit and archive announcements',
        'materials.view' => 'View marketing asset drafts and history',
        'materials.create' => 'Upload and publish marketing assets',
        'materials.edit' => 'Edit and archive marketing assets',
        'enquiries.view' => 'View website enquiries',
        'enquiries.edit' => 'Close, reopen or mark website enquiries as spam',
    ];

    /** Permissions beyond view/create/edit/delete: name => [description, roles granted when it is first created]. */
    private const EXTRAS = [
        'students.import' => ['Import students from CSV', ['admin']],
        'students.groups' => ['Manage student groups', ['admin']],
        'courses.archive' => ['Archive courses', ['admin']],
        'enrollments.complete' => ['Mark enrollments as completed', ['admin']],
        'enrollments.cancel' => ['Cancel enrollments', ['admin']],
        'orders.cancel' => ['Cancel unpaid orders', ['admin']],
        'orders.refund' => ['Refund orders', ['admin']],
        'orders.override_price' => ['Override course prices and give discounts on orders', []],
        'payments.view' => ['View payments', ['admin', 'finance']],
        'payments.create' => ['Record and verify payments', ['admin', 'finance']],
        'payments.refund' => ['Refund individual payments', ['admin']],
        'affiliates.approve' => ['Approve or reject affiliate applications', ['admin', 'marketing']],
        'affiliates.suspend' => ['Suspend and reactivate affiliates', ['admin', 'marketing']],
        'affiliate_links.view' => ['View affiliate referral links', ['admin', 'marketing']],
        'affiliate_links.create' => ['Create referral links for affiliates', ['admin', 'marketing']],
        'affiliate_links.edit' => ['Edit and turn referral links on or off', ['admin', 'marketing']],
        'affiliate_links.delete' => ['Delete referral links (reserved — links are turned off, not deleted)', []],
        // Voiding commissions and commission rules: Super Admin only until a Super Admin decides otherwise.
        'commissions.reverse' => ['Cancel, reverse or restore commissions', []],
        'commission_rules.view' => ['View commission rules', ['admin', 'finance']],
        'commission_rules.create' => ['Create commission rules', []],
        'commission_rules.edit' => ['Edit, activate or deactivate commission rules', []],
        'commission_rules.delete' => ['Delete unused commission rules', []],
        // Financial adjustments: Super Admin only until granted to another role.
        'wallets.adjust' => ['Post manual wallet adjustments (credit or debit)', []],
        // Money-moving payout steps belong to Finance.
        'payouts.approve' => ['Approve or reject payout requests', ['finance']],
        'payouts.process' => ['Send payouts for payment and mark them paid or failed', ['finance']],
        'payouts.cancel' => ['Cancel payout requests (the amount returns to the wallet)', ['finance']],
        'loyalty.adjust' => ['Add or remove loyalty points manually', []],
        'loyalty.redemptions' => ['Approve, deliver or reject reward redemptions', []],
        // Staff assign leads to agents; agents request payouts from their own sales wallet.
        'leads.assign' => ['Assign leads to sales agents', ['admin']],
        'sales_payouts.request' => ['Request payouts from their own sales wallet', ['sales_agent']],
        // Stage 1.3.8: the Super Admin assigns website enquiries (creates or links the sales lead).
        'enquiries.assign' => ['Assign website enquiries to sales agents', []],
    ];

    /** Permissions whose scope differs from their module's: the Sales Agent portal reuses these names. */
    private const SCOPE = [
        'orders.view' => [self::ADMIN, self::SALES],
        'orders.create' => [self::ADMIN, self::SALES],
        'orders.override_price' => [self::ADMIN, self::SALES],
        'enrollments.view' => [self::ADMIN, self::SALES],
        'enrollments.create' => [self::ADMIN, self::SALES],
        'commissions.view' => [self::ADMIN, self::SALES],
        'leads.assign' => [self::ADMIN], // Admin → Sales Agents → assign leads
    ];

    /**
     * Permissions no route, service or page checks yet: granting them has no effect today. Kept (existing
     * grants stay) and shown as such, so the matrix never suggests an access that doesn't exist.
     * Verified against the code by scripts/test-auth-phase134.cjs.
     */
    private const NOT_ENFORCED = [
        'orders.delete', 'enrollments.delete', 'leads.delete', 'customers.delete',
        'performance.create', 'performance.edit', 'performance.delete', 'sales_agents.delete',
        'referrals.create', 'referrals.delete', 'campaigns.create', 'campaigns.edit', 'campaigns.delete',
        'affiliate_links.delete', 'commissions.create', 'commissions.delete', 'wallets.create', 'wallets.delete',
        'payouts.delete', 'transactions.create', 'transactions.edit', 'transactions.delete',
        'financial_reports.create', 'financial_reports.edit', 'financial_reports.delete',
        'reports.create', 'reports.edit', 'reports.delete', 'support.create', 'support.delete',
    ];

    /** First-time role defaults (v = view, c = create, e = edit, d = delete), plus EXTRAS' roles above. */
    private const DEFAULTS = [
        'admin' => ['students' => 'vced', 'courses' => 'vced', 'orders' => 'vce', 'enrollments' => 'vce',
            'affiliates' => 'vce', 'referrals' => 've', 'sales_agents' => 'vce', 'commissions' => 've', 'wallets' => 'v',
            'payouts' => 'v', 'loyalty' => 'v', 'reports' => 'v', 'support' => 've', 'announcements' => 'vce', 'materials' => 'vce'],
        'sales_agent' => ['leads' => 'vced', 'customers' => 'vce', 'orders' => 'vc', 'enrollments' => 'vc',
            'performance' => 'v', 'commissions' => 'v'],
        'support' => ['students' => 've', 'orders' => 'v', 'enrollments' => 've', 'support' => 'vce'],
        'finance' => ['orders' => 'v', 'commissions' => 've', 'wallets' => 'v', 'payouts' => 'vce',
            'transactions' => 'v', 'financial_reports' => 'v'],
        'marketing' => ['affiliates' => 'vce', 'referrals' => 've', 'campaigns' => 'vced', 'reports' => 'v'],
    ];

    /** @var array<string, array<string, mixed>>|null */
    private static ?array $all = null;

    /**
     * Every permission, in a stable order: name => {module, action, description, scope, sensitive, enforced,
     * reserved, crud, initialRoles, requires}.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function all(): array
    {
        if (self::$all !== null) {
            return self::$all;
        }
        $out = [];
        foreach (self::MODULES as $module => [$label, , $actions, $scope]) {
            foreach ($actions as $action) {
                $out["{$module}.{$action}"] = [$module, $action, self::DESCRIPTIONS["{$module}.{$action}"] ?? ucfirst($action) . ' ' . $label, true, []];
            }
        }
        foreach (self::EXTRAS as $name => [$description, $roles]) {
            [$module, $action] = explode('.', $name, 2);
            $out[$name] = [$module, $action, $description, false, $roles];
        }
        $result = [];
        foreach ($out as $name => [$module, $action, $description, $crud, $roles]) {
            $scope = self::SCOPE[$name] ?? self::MODULES[$module][3];
            $result[$name] = [
                'module' => $module,
                'action' => $action,
                'description' => $description,
                'scope' => $scope,
                'sensitive' => in_array($action, self::SENSITIVE_ACTIONS, true),
                'enforced' => !in_array($name, self::NOT_ENFORCED, true),
                'reserved' => in_array($module, self::RESERVED_MODULES, true),
                'crud' => $crud,
                'initialRoles' => $roles,
            ];
        }
        // A module's permissions need its View when both work in the same portal (Create needs View, but
        // Admin's "assign leads" doesn't need the agents' own Leads view).
        foreach ($result as $name => &$p) {
            $view = "{$p['module']}.view";
            $p['requires'] = $name !== $view && isset($result[$view]) && !array_diff($p['scope'], $result[$view]['scope']) ? $view : null;
        }
        unset($p);
        return self::$all = $result;
    }

    public static function has(string $name): bool
    {
        return isset(self::all()[$name]);
    }

    /** @return array<string, mixed>|null */
    public static function get(string $name): ?array
    {
        return self::all()[$name] ?? null;
    }

    public static function isReserved(string $name): bool
    {
        return in_array(explode('.', $name, 2)[0], self::RESERVED_MODULES, true);
    }

    public static function isSensitive(string $name): bool
    {
        return in_array(explode('.', $name, 2)[1] ?? '', self::SENSITIVE_ACTIONS, true);
    }

    /** Whether the permission takes effect in this portal application. Unknown and reserved names never do. */
    public static function appliesTo(string $name, ?string $portal): bool
    {
        $p = self::get($name);
        return $p !== null && $portal !== null && !$p['reserved'] && in_array($portal, $p['scope'], true);
    }

    /** The portal application a role's permissions are for (from roles.portal). */
    public static function portalOfRole(?string $rolePortal): ?string
    {
        return self::ROLE_PORTAL[(string) $rolePortal] ?? null;
    }

    /** @return list<string> the names a role may hold: those that take effect in its portal */
    public static function applicableTo(?string $portal): array
    {
        return array_keys(array_filter(self::all(), static fn (array $p, string $n) => self::appliesTo($n, $portal), ARRAY_FILTER_USE_BOTH));
    }

    /** @return list<string> the first-time defaults of a role (empty for the Super Admin, who has everything) */
    public static function defaults(string $roleSlug): array
    {
        $names = [];
        $map = ['v' => 'view', 'c' => 'create', 'e' => 'edit', 'd' => 'delete'];
        foreach (self::DEFAULTS[$roleSlug] ?? [] as $module => $spec) {
            foreach (str_split($spec) as $ch) {
                $names[] = "{$module}.{$map[$ch]}";
            }
        }
        foreach (self::EXTRAS as $name => [, $roles]) {
            if (in_array($roleSlug, $roles, true)) {
                $names[] = $name;
            }
        }
        $order = array_flip(array_keys(self::all()));
        $names = array_values(array_unique($names));
        usort($names, static fn ($a, $b) => ($order[$a] ?? PHP_INT_MAX) <=> ($order[$b] ?? PHP_INT_MAX));
        return $names;
    }

    /** @return array<string, string> role slug => compact spec, for the seeder (first-time CRUD defaults) */
    public static function defaultSpecs(): array
    {
        return self::DEFAULTS;
    }

    /**
     * For the Roles & Permissions page: modules grouped, each permission with its label, scope and flags.
     * `descriptions` (name => description from the permissions table) wins over the catalogue's text.
     *
     * @param array<string, string> $descriptions
     * @return array<string, mixed>
     */
    public static function present(array $descriptions = []): array
    {
        $modules = [];
        foreach (self::MODULES as $slug => [$label, $group, , $scope]) {
            $modules[$slug] = ['slug' => $slug, 'label' => $label, 'group' => $group, 'scope' => $scope,
                'reserved' => in_array($slug, self::RESERVED_MODULES, true), 'permissions' => []];
        }
        foreach (self::all() as $name => $p) {
            $modules[$p['module']]['permissions'][] = [
                'name' => $name,
                'action' => $p['action'],
                'label' => $p['crud'] ? ucfirst($p['action']) : ($descriptions[$name] ?? $p['description']),
                'description' => $descriptions[$name] ?? $p['description'],
                'crud' => $p['crud'],
                'scope' => $p['scope'],
                'sensitive' => $p['sensitive'],
                'enforced' => $p['enforced'],
                'reserved' => $p['reserved'],
                'requires' => $p['requires'],
            ];
        }
        return [
            'actions' => self::ACTIONS,
            'portals' => self::PORTALS,
            'reservedModules' => self::RESERVED_MODULES,
            'sensitiveActions' => self::SENSITIVE_ACTIONS,
            'modules' => array_values($modules),
        ];
    }
}
