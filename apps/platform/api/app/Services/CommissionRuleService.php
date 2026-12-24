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
 * Commission rules (`commission_rules`, affiliates only for now) and the resolver that picks
 * the rule for a sale.
 *
 * Precedence (deterministic):
 *   1. Active custom rules valid on the sale's business day, most specific first —
 *      affiliate (8) + course (4) + category (2) + partner type (1) — then the higher priority.
 *      Two matching rules with the same specificity and priority are a configuration error:
 *      nothing is chosen and no commission is created until it's fixed.
 *   2. The affiliate's own rate (affiliates.commission_rate).
 *   3. The course rate (courses.commission_rate).
 *   4. The programme default (COMMISSION_DEFAULT_RATE).
 */
final class CommissionRuleService
{
    public const SOURCES = ['rule' => 'Custom rule', 'affiliate_rate' => 'Affiliate rate', 'course_rate' => 'Course rate', 'default' => 'Programme default'];
    public const PARTNER_TYPES = AffiliateService::TYPES;

    private const COLUMNS = "SELECT r.*, a.partner_code, au.full_name AS affiliate_name, c.code AS course_code, c.title AS course_title,
                   cat.name AS category_name, cu.full_name AS created_by_name,
                   (SELECT COUNT(*) FROM commissions x WHERE x.commission_rule_id = r.id) AS usage_count,
                   (SELECT COALESCE(SUM(CASE WHEN x.status IN ('pending', 'available', 'paid') THEN x.amount - x.reversed_amount END), 0)
                      FROM commissions x WHERE x.commission_rule_id = r.id) AS usage_amount
              FROM commission_rules r
              LEFT JOIN affiliates a ON a.id = r.affiliate_id
              LEFT JOIN users au ON au.id = a.user_id
              LEFT JOIN courses c ON c.id = r.course_id
              LEFT JOIN course_categories cat ON cat.id = r.category_id
              LEFT JOIN users cu ON cu.id = r.created_by";

    public static function number(int $id): string
    {
        return sprintf('RULE-%04d', $id);
    }

    public static function idFrom(string $public): ?int
    {
        return preg_match('/^RULE-(\d{1,10})$/i', trim($public), $m) ? (int) $m[1] : (ctype_digit(trim($public)) ? (int) trim($public) : null);
    }

    public static function defaultRate(): string
    {
        return Money::of((string) Config::get('app.commissions.default_rate', '10'));
    }

    // ------------------------------------------------------------------ resolution

    /**
     * Every rule that applies to this affiliate × course on a business day, best first.
     * @param array{id: int, partner_type: string, commission_rate: mixed, name?: string} $affiliate
     * @param array{id: int, category_id: mixed, commission_rate: mixed, title?: string} $course
     * @return array{winner: ?array, candidates: list<array>, conflict: ?array}
     */
    public static function resolve(array $affiliate, array $course, string $day): array
    {
        $rows = DB::all(
            "SELECT r.* FROM commission_rules r
              WHERE r.applies_to = 'affiliate' AND r.status = 'active'
                AND (r.valid_from IS NULL OR r.valid_from <= ?) AND (r.valid_to IS NULL OR r.valid_to >= ?)
                AND (r.affiliate_id IS NULL OR r.affiliate_id = ?)
                AND (r.course_id IS NULL OR r.course_id = ?)
                AND (r.category_id IS NULL OR r.category_id = ?)
                AND (r.partner_type IS NULL OR r.partner_type = ?)",
            [$day, $day, (int) $affiliate['id'], (int) $course['id'], (int) ($course['category_id'] ?? 0), (string) $affiliate['partner_type']],
        );
        $custom = array_map(static fn ($r) => [
            'ruleId' => (int) $r['id'], 'source' => 'rule', 'name' => $r['name'], 'rateType' => $r['rate_type'], 'rate' => Money::of($r['rate']),
            'score' => self::score($r), 'priority' => (int) $r['priority'],
        ], $rows);
        usort($custom, static fn ($a, $b) => [$b['score'], $b['priority'], $a['ruleId']] <=> [$a['score'], $a['priority'], $b['ruleId']]);
        $conflict = null;
        if (count($custom) > 1 && $custom[0]['score'] === $custom[1]['score'] && $custom[0]['priority'] === $custom[1]['priority']) {
            $conflict = ['rules' => [self::number($custom[0]['ruleId']), self::number($custom[1]['ruleId'])],
                'message' => 'Rules ' . self::number($custom[0]['ruleId']) . ' and ' . self::number($custom[1]['ruleId']) . ' match with the same scope and priority.'];
        }
        $base = [];
        if ($affiliate['commission_rate'] !== null && $affiliate['commission_rate'] !== '') {
            $base[] = ['ruleId' => null, 'source' => 'affiliate_rate', 'name' => 'Affiliate rate' . (isset($affiliate['name']) ? " — {$affiliate['name']}" : ''),
                'rateType' => 'percent', 'rate' => Money::of($affiliate['commission_rate']), 'score' => -1, 'priority' => 0];
        }
        if ($course['commission_rate'] !== null && $course['commission_rate'] !== '') {
            $base[] = ['ruleId' => null, 'source' => 'course_rate', 'name' => 'Course rate' . (isset($course['title']) ? " — {$course['title']}" : ''),
                'rateType' => 'percent', 'rate' => Money::of($course['commission_rate']), 'score' => -2, 'priority' => 0];
        }
        $base[] = ['ruleId' => null, 'source' => 'default', 'name' => 'Programme default', 'rateType' => 'percent', 'rate' => self::defaultRate(), 'score' => -3, 'priority' => 0];
        $all = [...$custom, ...$base];
        return ['winner' => $conflict ? null : $all[0], 'candidates' => $all, 'conflict' => $conflict];
    }

    /** Commission for a basis under a rule: percent of the basis, or fixed × quantity capped at the basis. */
    public static function apply(array $rule, string $basis, int $quantity = 1): string
    {
        if (!Money::isPositive($basis)) {
            return '0.00';
        }
        $amount = $rule['rateType'] === 'fixed' ? Money::mul($rule['rate'], (string) max(1, $quantity)) : Money::percent($basis, $rule['rate']);
        return Money::min($amount, $basis);
    }

    private static function score(array $r): int
    {
        return ($r['affiliate_id'] !== null ? 8 : 0) + ($r['course_id'] !== null ? 4 : 0) + ($r['category_id'] !== null ? 2 : 0) + ($r['partner_type'] !== null ? 1 : 0);
    }

    // ------------------------------------------------------------------ API

    /** GET /api/commission-rules — custom rules, base rates, limits and form options. */
    public static function list(Request $request): array
    {
        $where = ["r.applies_to = 'affiliate'"];
        $params = [];
        $q = trim((string) $request->query('search', ''));
        if ($q !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['r.name LIKE ?', 'au.full_name LIKE ?', 'a.partner_code LIKE ?', 'c.title LIKE ?', 'cat.name LIKE ?'];
            array_push($params, $like, $like, $like, $like, $like);
            if (($id = self::idFrom($q)) !== null) {
                $parts[] = 'r.id = ?';
                $params[] = $id;
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        $rows = DB::all(self::COLUMNS . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY r.status, r.created_at DESC, r.id DESC LIMIT 500', $params);
        $items = array_map(static fn ($r) => self::present($r), $rows);
        $state = (string) $request->query('state', '');
        if (in_array($state, ['active', 'scheduled', 'expired', 'inactive'], true)) {
            $items = array_values(array_filter($items, static fn ($r) => $r['state'] === $state));
        }
        $all = array_map(static fn ($r) => self::present($r), DB::all(self::COLUMNS . " WHERE r.applies_to = 'affiliate'"));
        $courses = DB::all("SELECT id, code, title, commission_rate, category_id, price, sale_price, status FROM courses WHERE status <> 'archived' ORDER BY title");
        $affiliates = DB::all("SELECT a.id, a.partner_code, a.partner_type, a.commission_rate, a.status, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id
                                WHERE a.status <> 'rejected' ORDER BY u.full_name");
        return [
            'items' => $items,
            'stats' => [
                'custom' => count($all),
                'active' => count(array_filter($all, static fn ($r) => $r['state'] === 'active')),
                'scheduled' => count(array_filter($all, static fn ($r) => $r['state'] === 'scheduled')),
                'inactive' => count(array_filter($all, static fn ($r) => $r['state'] === 'inactive' || $r['state'] === 'expired')),
            ],
            'base' => [
                'defaultRate' => (float) self::defaultRate(),
                'courses' => array_map(static fn ($c) => ['id' => (int) $c['id'], 'code' => $c['code'], 'title' => $c['title'],
                    'rate' => $c['commission_rate'] === null ? null : (float) $c['commission_rate']], $courses),
                'affiliates' => array_values(array_map(static fn ($a) => ['id' => AffiliateService::number((int) $a['id']), 'name' => $a['full_name'], 'code' => $a['partner_code'],
                    'rate' => (float) $a['commission_rate'], 'status' => $a['status']], array_filter($affiliates, static fn ($a) => $a['commission_rate'] !== null))),
            ],
            'options' => [
                'affiliates' => array_map(static fn ($a) => ['id' => AffiliateService::number((int) $a['id']), 'name' => $a['full_name'], 'code' => $a['partner_code'], 'status' => $a['status']], $affiliates),
                'courses' => array_map(static fn ($c) => ['id' => (int) $c['id'], 'code' => $c['code'], 'title' => $c['title'], 'price' => (float) self::effectivePrice($c)], $courses),
                'categories' => array_map(static fn ($c) => ['id' => (int) $c['id'], 'name' => $c['name']], DB::all('SELECT id, name FROM course_categories ORDER BY name')),
                'partnerTypes' => array_map(static fn ($k, $v) => ['id' => $k, 'label' => $v], array_keys(self::PARTNER_TYPES), self::PARTNER_TYPES),
            ],
            'limits' => self::limits($request),
            'can' => [
                'create' => PermissionMiddleware::allows($request, 'commission_rules.create'),
                'edit' => PermissionMiddleware::allows($request, 'commission_rules.edit'),
                'delete' => PermissionMiddleware::allows($request, 'commission_rules.delete'),
            ],
        ];
    }

    public static function show(Request $request, string $public): array
    {
        return self::present(self::find($public));
    }

    /** POST /api/commission-rules */
    public static function create(Request $request): array
    {
        $in = self::read($request, null);
        $id = DB::transaction(function () use ($request, $in): int {
            $by = $request->userId() ?: null;
            DB::query(
                "INSERT INTO commission_rules (name, applies_to, affiliate_id, course_id, category_id, partner_type, rate_type, rate, priority, valid_from, valid_to, status, notes, created_by, updated_by)
                 VALUES (?, 'affiliate', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                [$in['name'], $in['affiliate_id'], $in['course_id'], $in['category_id'], $in['partner_type'], $in['rate_type'], $in['rate'], $in['priority'],
                    $in['valid_from'], $in['valid_to'], $in['status'], $in['notes'] ?: null, $by, $by],
            );
            $id = DB::lastId();
            ActivityLogger::log($request, 'commission_rules.created', 'Created commission rule ' . self::number($id) . " \"{$in['name']}\" (" . self::summary($in['rate_type'], $in['rate']) . ')',
                $id, ['rateType' => $in['rate_type'], 'rate' => $in['rate'], 'status' => $in['status'], 'priority' => $in['priority']], null, 'commission_rule');
            return $id;
        });
        return self::show($request, self::number($id));
    }

    /** PUT /api/commission-rules/{id} — existing commissions keep their snapshot. */
    public static function update(Request $request, string $public): array
    {
        $r = self::find($public);
        $in = self::read($request, $r);
        $changes = [];
        foreach (['name', 'affiliate_id', 'course_id', 'category_id', 'partner_type', 'rate_type', 'rate', 'priority', 'valid_from', 'valid_to', 'status', 'notes'] as $col) {
            $cur = $r[$col];
            $new = $col === 'notes' ? ($in['notes'] ?: null) : $in[$col];
            $same = $col === 'rate' ? Money::cmp(Money::of($cur), (string) $new) === 0 : (string) ($cur ?? '') === (string) ($new ?? '');
            if (!$same) {
                $changes[$col] = $new;
            }
        }
        if ($changes) {
            DB::transaction(function () use ($request, $r, $changes): void {
                $sets = $changes + ['updated_by' => $request->userId() ?: null];
                DB::query('UPDATE commission_rules SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?', [...array_values($sets), (int) $r['id']]);
                $action = isset($changes['status']) && count($changes) === 1 ? ($changes['status'] === 'active' ? 'commission_rules.activated' : 'commission_rules.disabled') : 'commission_rules.updated';
                ActivityLogger::log($request, $action, 'Updated commission rule ' . self::number((int) $r['id']) . ' (' . implode(', ', array_keys($changes)) . ')',
                    (int) $r['id'], ['fields' => array_keys($changes)], null, 'commission_rule');
            });
        }
        return self::show($request, self::number((int) $r['id']));
    }

    /** POST /api/commission-rules/{id}/activate|deactivate */
    public static function setStatus(Request $request, string $public, bool $active): array
    {
        $r = self::find($public);
        $to = $active ? 'active' : 'inactive';
        if ($r['status'] === $to) {
            throw HttpException::validation(['status' => $active ? 'This rule is already active.' : 'This rule is already inactive.']);
        }
        if ($active) {
            self::assertCaps($request, $r['rate_type'], Money::of($r['rate']));
            if (($c = self::conflicting($r + ['status' => 'active'], (int) $r['id'])) !== null) {
                throw HttpException::validation(['status' => self::conflictMessage($c)], self::conflictMessage($c));
            }
        }
        DB::transaction(function () use ($request, $r, $to, $active): void {
            DB::query('UPDATE commission_rules SET status = ?, updated_by = ? WHERE id = ?', [$to, $request->userId() ?: null, (int) $r['id']]);
            ActivityLogger::log($request, $active ? 'commission_rules.activated' : 'commission_rules.disabled',
                ($active ? 'Activated' : 'Disabled') . ' commission rule ' . self::number((int) $r['id']) . " \"{$r['name']}\"", (int) $r['id'], ['from' => $r['status'], 'to' => $to], null, 'commission_rule');
        });
        return self::show($request, self::number((int) $r['id']));
    }

    /** DELETE /api/commission-rules/{id} — only rules no commission has used. */
    public static function delete(Request $request, string $public): void
    {
        $r = self::find($public);
        if ((int) DB::value('SELECT COUNT(*) FROM commissions WHERE commission_rule_id = ?', [(int) $r['id']]) > 0) {
            throw new HttpException(409, 'This rule set existing commissions — make it inactive instead so their history stays intact.', null, 'rule_in_use');
        }
        DB::transaction(function () use ($request, $r): void {
            DB::query('DELETE FROM commission_rules WHERE id = ?', [(int) $r['id']]);
            ActivityLogger::log($request, 'commission_rules.deleted', 'Deleted unused commission rule ' . self::number((int) $r['id']) . " \"{$r['name']}\"", (int) $r['id'], null, null, 'commission_rule');
        });
    }

    /** GET /api/commission-rules/preview?affiliate=&course=&amount= — which rule a sale today would use. */
    public static function preview(Request $request): array
    {
        $aid = AffiliateService::idFromPublic((string) $request->query('affiliate', ''));
        $affiliate = $aid ? DB::first('SELECT a.id, a.partner_type, a.commission_rate, u.full_name AS name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ?', [$aid]) : null;
        $cid = (int) $request->query('course', '0');
        $course = $cid ? DB::first('SELECT id, title, category_id, commission_rate, price, sale_price FROM courses WHERE id = ?', [$cid]) : null;
        if (!$affiliate || !$course) {
            throw HttpException::validation(array_filter(['affiliate' => $affiliate ? null : 'Choose an affiliate.', 'course' => $course ? null : 'Choose a course.']));
        }
        $amount = (string) $request->query('amount', '');
        $base = preg_match('/^\d+(\.\d{1,2})?$/', $amount) ? Money::of($amount) : self::effectivePrice($course);
        $res = self::resolve($affiliate, $course, Dates::today());
        $describe = static fn ($c) => [
            'id' => $c['ruleId'] ? self::number($c['ruleId']) : null, 'source' => $c['source'], 'sourceLabel' => self::SOURCES[$c['source']],
            'name' => $c['name'], 'rateType' => $c['rateType'], 'rate' => (float) $c['rate'], 'summary' => self::summary($c['rateType'], $c['rate']),
            'amount' => (float) self::apply($c, $base), 'priority' => $c['priority'],
        ];
        return [
            'base' => (float) $base,
            'day' => Dates::today(),
            'winner' => $res['winner'] ? $describe($res['winner']) : null,
            'candidates' => array_map($describe, $res['candidates']),
            'conflict' => $res['conflict'],
        ];
    }

    // ------------------------------------------------------------------ helpers

    public static function summary(string $type, mixed $rate): string
    {
        $r = Money::of($rate);
        return $type === 'fixed' ? 'PKR ' . number_format((float) $r, 0) . ' flat' : rtrim(rtrim($r, '0'), '.') . '%';
    }

    public static function effectivePrice(array $course): string
    {
        $price = Money::of($course['price'] ?? '0');
        $sale = $course['sale_price'] ?? null;
        return $sale !== null && Money::cmp(Money::of($sale), $price) < 0 ? Money::of($sale) : $price;
    }

    /** @return array{maxPercent: float, maxFixed: ?float, superAdmin: bool} */
    public static function limits(Request $request): array
    {
        $super = ($request->user['role_slug'] ?? '') === 'super_admin';
        return [
            'maxPercent' => $super ? 100.0 : (float) Config::get('app.referrals.admin_max_commission_rate', 15),
            'maxFixed' => $super ? null : (float) Money::of((string) Config::get('app.commissions.admin_max_fixed', '50000')),
            'superAdmin' => $super,
        ];
    }

    private static function assertCaps(Request $request, string $type, string $rate): void
    {
        $l = self::limits($request);
        if ($type === 'percent' && (float) $rate > $l['maxPercent']) {
            throw HttpException::validation(['rate' => "Rates above {$l['maxPercent']}% need a Super Admin."]);
        }
        if ($type === 'fixed' && $l['maxFixed'] !== null && (float) $rate > $l['maxFixed']) {
            throw HttpException::validation(['rate' => 'Fixed amounts above PKR ' . number_format($l['maxFixed']) . ' need a Super Admin.']);
        }
    }

    /** @return array<string, mixed> */
    private static function find(string $public): array
    {
        $id = self::idFrom($public);
        $r = $id ? DB::first(self::COLUMNS . " WHERE r.id = ? AND r.applies_to = 'affiliate'", [$id]) : null;
        if (!$r) {
            throw HttpException::notFound('Commission rule not found.');
        }
        return $r;
    }

    /** @return array<string, mixed> validated input for create / update */
    private static function read(Request $request, ?array $r): array
    {
        $body = (array) $request->input();
        $errors = [];
        $pick = static fn (string $key, mixed $cur) => array_key_exists($key, $body) ? $body[$key] : $cur;

        $name = trim((string) preg_replace('/\s+/', ' ', (string) (is_scalar($pick('name', $r['name'] ?? '')) ? $pick('name', $r['name'] ?? '') : '')));
        if (mb_strlen($name) < 3 || mb_strlen($name) > 120) {
            $errors['name'] = 'Give the rule a name of 3–120 characters.';
        }

        $affiliateId = null;
        $aff = $pick('affiliateId', $r === null ? null : ($r['affiliate_id'] === null ? null : AffiliateService::number((int) $r['affiliate_id'])));
        if ($aff !== null && $aff !== '' && $aff !== 'all') {
            $affiliateId = is_scalar($aff) ? AffiliateService::idFromPublic((string) $aff) : null;
            $row = $affiliateId ? DB::first('SELECT id, status FROM affiliates WHERE id = ?', [$affiliateId]) : null;
            if (!$row || $row['status'] === 'rejected') {
                $errors['affiliateId'] = 'Choose an existing affiliate.';
                $affiliateId = null;
            }
        }
        $courseId = null;
        $course = null;
        $cv = $pick('courseId', $r['course_id'] ?? null);
        if ($cv !== null && $cv !== '' && $cv !== 'all') {
            $course = is_numeric($cv) ? DB::first('SELECT id, category_id, price, sale_price, title FROM courses WHERE id = ?', [(int) $cv])
                : (is_string($cv) ? DB::first('SELECT id, category_id, price, sale_price, title FROM courses WHERE code = ?', [$cv]) : null);
            if (!$course) {
                $errors['courseId'] = 'Choose a course from the list.';
            } else {
                $courseId = (int) $course['id'];
            }
        }
        $categoryId = null;
        $cat = $pick('categoryId', $r['category_id'] ?? null);
        if ($cat !== null && $cat !== '' && $cat !== 'all') {
            $categoryId = is_numeric($cat) && DB::value('SELECT 1 FROM course_categories WHERE id = ?', [(int) $cat]) ? (int) $cat : null;
            if ($categoryId === null) {
                $errors['categoryId'] = 'Choose a category from the list.';
            }
        }
        if ($courseId !== null && $categoryId !== null) {
            $errors['categoryId'] = 'Choose a course or a category, not both — a course already belongs to one category.';
        }
        $ptype = $pick('partnerType', $r['partner_type'] ?? null);
        $ptype = $ptype === '' || $ptype === 'all' ? null : $ptype;
        if ($ptype !== null && (!is_string($ptype) || !isset(self::PARTNER_TYPES[$ptype]))) {
            $errors['partnerType'] = 'Choose a partner type from the list.';
            $ptype = null;
        }

        // Phase 1.1: non-scalar values (arrays/objects) become '' and fail validation (422) instead of a 500.
        $type = $pick('rateType', $r['rate_type'] ?? 'percent');
        $type = is_scalar($type) ? (string) $type : '';
        if (!in_array($type, ['percent', 'fixed'], true)) {
            $errors['rateType'] = 'Choose a percentage or a fixed amount.';
            $type = 'percent';
        }
        $rawRate = $pick('rate', $r['rate'] ?? null);
        $rate = is_numeric($rawRate) && preg_match('/^\d+(\.\d{1,2})?$/', (string) $rawRate) ? Money::of((string) $rawRate) : null;
        if ($rate === null || !Money::isPositive($rate)) {
            $errors['rate'] = $type === 'percent' ? 'Enter a rate above 0 (up to 2 decimals).' : 'Enter an amount above 0 (up to 2 decimals).';
        } elseif ($type === 'percent' && Money::cmp($rate, '100') > 0) {
            $errors['rate'] = 'A percentage can be at most 100%.';
        } elseif ($type === 'fixed' && $course && Money::cmp($rate, self::effectivePrice($course)) >= 0) {
            $errors['rate'] = 'A fixed amount must be less than the course price (PKR ' . number_format((float) self::effectivePrice($course), 2) . ').';
        } elseif ($type === 'fixed' && Money::cmp($rate, '9999999') > 0) {
            $errors['rate'] = 'Enter a smaller amount.';
        }

        $priority = $pick('priority', $r['priority'] ?? 0);
        if (!is_numeric($priority) || (int) $priority != $priority || (int) $priority < -100 || (int) $priority > 100) {
            $errors['priority'] = 'Priority is a whole number from -100 to 100.';
            $priority = 0;
        }
        $day = '/^\d{4}-\d{2}-\d{2}$/';
        $from = $pick('validFrom', $r['valid_from'] ?? null);
        $from = $from === '' ? null : $from;
        $to = $pick('validTo', $r['valid_to'] ?? null);
        $to = $to === '' ? null : $to;
        if ($from === null || !is_string($from) || !preg_match($day, $from)) {
            $errors['validFrom'] = 'Choose a start date.';
            $from = null;
        } elseif ($from < Dates::today() && ($r === null || $from !== (string) $r['valid_from'])) {
            $errors['validFrom'] = "Rules can't be backdated — commissions already earned keep the rule they were earned under.";
        }
        if ($to !== null && (!is_string($to) || !preg_match($day, $to))) {
            $errors['validTo'] = 'Enter a valid end date or leave it empty.';
            $to = null;
        } elseif ($to !== null && $from !== null && $to < $from) {
            $errors['validTo'] = 'The end date must be on or after the start date.';
        }
        $status = $pick('status', $r['status'] ?? 'active');
        $status = is_scalar($status) ? (string) $status : '';
        if (!in_array($status, ['active', 'inactive'], true)) {
            $errors['status'] = 'Choose active or inactive.';
            $status = 'inactive';
        }
        $notes = trim((string) (is_scalar($pick('notes', $r['notes'] ?? '')) ? $pick('notes', $r['notes'] ?? '') : ''));
        if (mb_strlen($notes) > 500) {
            $errors['notes'] = 'Keep notes under 500 characters.';
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        self::assertCaps($request, $type, (string) $rate);
        $in = ['name' => $name, 'affiliate_id' => $affiliateId, 'course_id' => $courseId, 'category_id' => $categoryId, 'partner_type' => $ptype,
            'rate_type' => $type, 'rate' => (string) $rate, 'priority' => (int) $priority, 'valid_from' => $from, 'valid_to' => $to, 'status' => $status, 'notes' => $notes];
        if ($status === 'active' && ($c = self::conflicting($in, $r === null ? 0 : (int) $r['id'])) !== null) {
            throw HttpException::validation(['priority' => self::conflictMessage($c)], self::conflictMessage($c));
        }
        return $in;
    }

    /** Another active rule with the same scope and priority whose dates overlap. */
    private static function conflicting(array $in, int $ignoreId): ?array
    {
        return DB::first(
            "SELECT id, name FROM commission_rules
              WHERE applies_to = 'affiliate' AND status = 'active' AND id <> ?
                AND affiliate_id <=> ? AND course_id <=> ? AND category_id <=> ? AND partner_type <=> ? AND priority = ?
                AND (valid_to IS NULL OR ? IS NULL OR valid_to >= ?)
                AND (? IS NULL OR valid_from IS NULL OR valid_from <= ?)
              LIMIT 1",
            [$ignoreId, $in['affiliate_id'], $in['course_id'], $in['category_id'], $in['partner_type'], (int) $in['priority'],
                $in['valid_from'], $in['valid_from'], $in['valid_to'], $in['valid_to']],
        );
    }

    private static function conflictMessage(array $c): string
    {
        return self::number((int) $c['id']) . " \"{$c['name']}\" already covers this scope with the same priority for overlapping dates — change the priority or dates, or make it inactive first.";
    }

    public static function present(array $r): array
    {
        $today = Dates::today();
        $state = $r['status'] !== 'active' ? 'inactive'
            : ($r['valid_from'] !== null && $r['valid_from'] > $today ? 'scheduled'
                : ($r['valid_to'] !== null && $r['valid_to'] < $today ? 'expired' : 'active'));
        $scope = array_values(array_filter([
            $r['affiliate_name'] ?? null, $r['course_title'] ?? null, isset($r['category_name']) ? "{$r['category_name']} courses" : null,
            $r['partner_type'] ? (self::PARTNER_TYPES[$r['partner_type']] ?? $r['partner_type']) . ' partners' : null,
        ]));
        return [
            'id' => self::number((int) $r['id']),
            'name' => $r['name'],
            'affiliate' => $r['affiliate_id'] ? ['id' => AffiliateService::number((int) $r['affiliate_id']), 'name' => $r['affiliate_name'], 'code' => $r['partner_code']] : null,
            'course' => $r['course_id'] ? ['id' => (int) $r['course_id'], 'code' => $r['course_code'], 'title' => $r['course_title']] : null,
            'category' => $r['category_id'] ? ['id' => (int) $r['category_id'], 'name' => $r['category_name']] : null,
            'partnerType' => $r['partner_type'],
            'scope' => $scope ? implode(' · ', $scope) : 'All affiliates · every course',
            'specificity' => self::score($r),
            'rateType' => $r['rate_type'],
            'rate' => (float) $r['rate'],
            'summary' => self::summary($r['rate_type'], $r['rate']),
            'priority' => (int) $r['priority'],
            'validFrom' => $r['valid_from'],
            'validTo' => $r['valid_to'],
            'status' => $r['status'],
            'state' => $state,
            'notes' => $r['notes'] ?? '',
            'usage' => ['count' => (int) ($r['usage_count'] ?? 0), 'amount' => (float) ($r['usage_amount'] ?? 0)],
            'createdBy' => $r['created_by_name'] ?? null,
            'createdAt' => AuthService::iso($r['created_at']),
            'updatedAt' => AuthService::iso($r['updated_at']),
        ];
    }
}
