<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Money;
use App\Helpers\Str;
use App\Services\ActivityLogger;
use App\Services\AuthService;
use App\Services\SalesService;

/**
 * Super Admin handling of website enquiries (Stage 1.3.8): /api/enquiries*. Stage 1.3.11: the audit events written
 * here (enquiries.assigned, enquiries.status) also notify the people concerned (EnquiryNotifications). Every route is Super Admin only
 * (auth:super_admin + enquiries.* permissions, which no other role can hold); writes need CSRF.
 *
 * Assignment is the only way an enquiry reaches the CRM. It either creates ONE sales lead (source 'Website')
 * for an active sales agent, or links the enquiry to the contact's existing open lead. It never creates a
 * second open lead for a contact who already has one: the Super Admin is shown the match and links instead.
 */
final class EnquiryService
{
    // Stage 1.3.12: plus the platform course the enquiry's website course is linked to (website_course_map), if any.
    private const SELECT = "SELECT e.*, u.full_name AS agent_name, p.agent_code, ab.full_name AS assigned_by_name, l.status AS lead_status,
                                   lc.code AS lead_course_code, pc.id AS pc_id, pc.code AS pc_code, pc.title AS pc_title, pc.status AS pc_status
                              FROM website_enquiries e
                              LEFT JOIN users u ON u.id = e.assigned_agent_id
                              LEFT JOIN sales_agent_profiles p ON p.user_id = e.assigned_agent_id
                              LEFT JOIN users ab ON ab.id = e.assigned_by
                              LEFT JOIN sales_leads l ON l.id = e.lead_id
                              LEFT JOIN courses lc ON lc.id = l.course_id
                              LEFT JOIN website_course_map wcm ON wcm.website_ref = e.website_course_ref
                              LEFT JOIN courses pc ON pc.id = wcm.course_id";

    /** Stage 1.3.12: course enquiries (the forms that name a course). */
    private const COURSE_TYPES = ['course_interest', 'quotation'];

    private const OPEN_LEAD = "l.deleted_at IS NULL AND l.status NOT IN ('converted', 'lost')";

    /** Stage 1.3.9: the inbox shows active (new + assigned) and closed (closed + spam) enquiries separately. */
    private const GROUPS = ['active' => ['new', 'assigned'], 'closed' => ['closed', 'spam']];

    /** Stage 1.3.9: inbox sort keys (each maps to a fixed SQL expression in orderBy()). */
    private const SORTS = ['created', 'name', 'status', 'market', 'type'];

    /**
     * Stage 1.3.9: who an enquiry can be assigned to — the rule assign() enforces (activeAgent()): a sales agent
     * account that is not deleted and is active. Agents on leave stay eligible, as in the CRM's own lead assignment.
     */
    private const ELIGIBLE_AGENT = "FROM users u JOIN roles r ON r.id = u.role_id JOIN sales_agent_profiles p ON p.user_id = u.id
                                   WHERE r.slug = 'sales_agent' AND u.deleted_at IS NULL AND u.status = 'active'";

    /** GET /api/enquiries?group=&status=&market=&type=&q=&sort=&dir=&page=&per_page= */
    public static function list(Request $request): array
    {
        $where = ['1 = 1'];
        $params = [];
        $group = (string) $request->query('group', 'all');
        if ($group !== 'all') {
            if (!isset(self::GROUPS[$group])) {
                throw HttpException::validation(['group' => 'Choose Active, Closed or All.']);
            }
            $where[] = "e.status IN ('" . implode("', '", self::GROUPS[$group]) . "')";
        }
        $status = (string) $request->query('status', 'all');
        if ($status === 'unassigned') {
            $status = 'new';
        }
        if ($status !== 'all') {
            if (!in_array($status, EnquirySettings::STATUSES, true)) {
                throw HttpException::validation(['status' => 'Choose a valid status.']);
            }
            $where[] = 'e.status = ?';
            $params[] = $status;
        }
        $market = (string) $request->query('market', '');
        if ($market !== '') {
            if (!isset(EnquirySettings::markets()[$market])) {
                throw HttpException::validation(['market' => 'Choose a valid market.']);
            }
            $where[] = 'e.market = ?';
            $params[] = $market;
        }
        $type = (string) $request->query('type', '');
        if ($type !== '') {
            if (!isset(EnquirySettings::TYPES[$type])) {
                throw HttpException::validation(['type' => 'Choose a valid enquiry type.']);
            }
            $where[] = 'e.enquiry_type = ?';
            $params[] = $type;
        }
        // Stage 1.3.12: course enquiries by what they ask for, and those whose course isn't linked to a platform course.
        $courseRequest = (string) $request->query('request', '');
        if ($courseRequest !== '') {
            if (!isset(WebsiteCourses::REQUESTS[$courseRequest])) {
                throw HttpException::validation(['request' => 'Choose interest, registration or quotation.']);
            }
            $where[] = 'e.course_request = ?';
            $params[] = $courseRequest;
        }
        $course = (string) $request->query('course', '');
        if ($course !== '') {
            if ($course !== 'unlinked') {
                throw HttpException::validation(['course' => 'Choose a valid course filter.']);
            }
            $where[] = "e.enquiry_type IN ('" . implode("', '", self::COURSE_TYPES) . "') AND NOT EXISTS (SELECT 1 FROM website_course_map m JOIN courses c ON c.id = m.course_id
                         WHERE m.website_ref = e.website_course_ref AND c.status = 'active')";
        }
        $q = mb_substr(trim((string) $request->query('q', '')), 0, 100);
        if ($q !== '') {
            if (preg_match('/^ENQ-?0*(\d{1,9})$/i', $q, $m)) {
                // Stage 1.3.9: an enquiry number (as shown in the inbox and the audit log) finds that enquiry.
                $where[] = 'e.id = ?';
                $params[] = (int) $m[1];
            } else {
                $like = '%' . addcslashes($q, '%_\\') . '%';
                $match = 'e.full_name LIKE ? OR e.email LIKE ? OR e.phone LIKE ? OR e.organisation LIKE ?';
                array_push($params, $like, $like, $like, $like);
                // Stage 1.3.9: a phone number typed in any format also matches the stored digits.
                $digits = (string) preg_replace('/\D/', '', $q);
                if (preg_match('/^[\d\s+().-]+$/', $q) && strlen($digits) >= 4) {
                    $match .= ' OR e.phone_key LIKE ?';
                    $params[] = '%' . substr($digits, -10) . '%';
                }
                $where[] = "({$match})";
            }
        }
        $sort = (string) $request->query('sort', 'created');
        if (!in_array($sort, self::SORTS, true)) {
            throw HttpException::validation(['sort' => 'Choose a valid sort order.']);
        }
        $dir = strtolower((string) $request->query('dir', $sort === 'created' ? 'desc' : 'asc'));
        if ($dir !== 'asc' && $dir !== 'desc') {
            throw HttpException::validation(['dir' => 'Choose ascending or descending.']);
        }
        $page = max(1, (int) $request->query('page', '1'));
        $per = max(1, min(100, (int) $request->query('per_page', '25')));
        $sqlWhere = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM website_enquiries e WHERE {$sqlWhere}", $params);
        $rows = DB::all(self::SELECT . " WHERE {$sqlWhere} ORDER BY " . self::orderBy($sort, $dir) . " LIMIT {$per} OFFSET " . (($page - 1) * $per), $params);
        $counts = array_fill_keys(EnquirySettings::STATUSES, 0);
        foreach (DB::all('SELECT status, COUNT(*) AS n FROM website_enquiries GROUP BY status') as $c) {
            $counts[$c['status']] = (int) $c['n'];
        }
        return [
            'items' => array_map(static fn (array $r) => self::present($r, false), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'counts' => $counts,
            'types' => EnquirySettings::TYPES,
            'courseRequests' => WebsiteCourses::REQUESTS,
            'markets' => array_map(static fn (array $m) => ['label' => $m['label'], 'currencies' => $m['currencies']], EnquirySettings::markets()),
            // Stage 1.3.9 (additive): the order applied, and whether the public intake is switched on and fully
            // configured — booleans only, never which setting is missing or any value.
            'sort' => ['key' => $sort, 'dir' => $dir],
            'intake' => ['enabled' => EnquirySettings::enabled(), 'configured' => EnquirySettings::problems() === []],
        ];
    }

    /**
     * GET /api/enquiries/agents (Stage 1.3.9): the sales agents an enquiry can be assigned to — the same rule assign()
     * enforces — with how many open leads each already has. Agent codes and names only (no contact or payout data).
     */
    public static function agents(Request $request): array
    {
        $rows = DB::all("SELECT u.id, u.full_name, p.agent_code, p.region, p.availability,
                                (SELECT COUNT(*) FROM sales_leads l WHERE l.sales_agent_id = u.id AND " . self::OPEN_LEAD . ") AS open_leads
                         " . self::ELIGIBLE_AGENT . ' ORDER BY u.full_name, p.agent_code');
        return ['items' => array_map(static fn (array $a) => [
            'code' => $a['agent_code'],
            'name' => $a['full_name'],
            'region' => $a['region'],
            'onLeave' => $a['availability'] === 'on_leave',
            'openLeads' => (int) $a['open_leads'],
        ], $rows)];
    }

    /** GET /api/enquiries/{id}: the enquiry, the contact's other enquiries and their open leads. */
    public static function show(Request $request, string $uuid): array
    {
        $row = self::find($uuid);
        $out = self::present($row, true);
        $out['related'] = [];
        $out['matchingLeads'] = [];
        if ($row['anonymised_at'] === null) {
            [$cond, $params] = self::contactMatch('e', $row);
            if ($cond !== null) {
                $out['related'] = array_map(static fn (array $r) => [
                    'id' => $r['uuid'], 'number' => EnquirySettings::number((int) $r['id']), 'type' => $r['enquiry_type'],
                    'status' => $r['status'], 'createdAt' => AuthService::iso($r['created_at']),
                ], DB::all("SELECT e.id, e.uuid, e.enquiry_type, e.status, e.created_at FROM website_enquiries e WHERE ({$cond}) AND e.id <> ? ORDER BY e.id DESC LIMIT 10", [...$params, (int) $row['id']]));
            }
            $out['matchingLeads'] = array_map(self::presentLead(...), self::openLeadsFor($row));
        }
        $out['history'] = self::history($row);
        // Stage 1.3.11 (additive): who was notified about this enquiry, in the platform and by email, with each
        // email's delivery status and times. Recipient names only, never their addresses.
        $out['notifications'] = EnquiryNotifications::statusFor($row);
        return $out;
    }

    /**
     * Stage 1.3.9: what happened to one enquiry, oldest first: when it arrived, identical resubmissions, every
     * assignment and status change from the audit log (who and when), and anonymisation under the retention policy.
     * Audit rows are matched on their `enquiry` number, from the enquiry's own creation time onwards.
     * @return list<array{kind: string, title: string, detail: ?string, actor: ?string, at: ?string}>
     */
    private static function history(array $row): array
    {
        $number = EnquirySettings::number((int) $row['id']);
        $events = [[
            'kind' => 'submitted', 'title' => 'Submitted on the website',
            'detail' => 'Consent to be contacted given' . ($row['consent_version'] ? " (privacy notice {$row['consent_version']})" : ''),
            'actor' => null, 'at' => AuthService::iso($row['created_at']), 'order' => 0,
        ]];
        if ((int) $row['duplicate_count'] > 0) {
            $n = (int) $row['duplicate_count'];
            $events[] = ['kind' => 'resubmitted', 'title' => 'Sent again ' . ($n === 1 ? 'once' : "{$n} times"),
                'detail' => 'Identical submissions are merged into this enquiry; the latest is shown.', 'actor' => null,
                'at' => AuthService::iso($row['last_duplicate_at'] ?? $row['created_at']), 'order' => 1];
        }
        $logs = DB::all(
            "SELECT l.id, l.action, l.metadata, l.created_at, a.full_name AS actor, ta.full_name AS agent_name, tp.agent_code
               FROM user_activity_logs l
               LEFT JOIN users a ON a.id = l.user_id
               LEFT JOIN users ta ON l.target_type = 'sales_agent' AND ta.id = l.target_id
               LEFT JOIN sales_agent_profiles tp ON l.target_type = 'sales_agent' AND tp.user_id = l.target_id
              WHERE l.module = 'enquiries' AND l.created_at >= ? AND JSON_UNQUOTE(JSON_EXTRACT(l.metadata, '$.enquiry')) = ?
              ORDER BY l.created_at, l.id LIMIT 50",
            [$row['created_at'], $number],
        );
        foreach ($logs as $l) {
            $meta = json_decode((string) ($l['metadata'] ?? ''), true) ?: [];
            $agent = $l['agent_name'] ? trim($l['agent_name'] . ($l['agent_code'] ? " ({$l['agent_code']})" : '')) : null;
            if ($l['action'] === 'enquiries.assigned') {
                $linked = !empty($meta['linked']);
                $event = ['kind' => $linked ? 'linked' : 'assigned',
                    'title' => ($linked ? 'Linked to existing lead ' : 'Assigned as new lead ') . ($meta['lead'] ?? ''),
                    'detail' => $agent ? "Sales agent: {$agent}" : null];
            } elseif ($l['action'] === 'enquiries.status') {
                $to = (string) ($meta['to'] ?? '');
                $event = ['kind' => match ($to) { 'closed' => 'closed', 'spam' => 'spam', default => 'reopened' },
                    'title' => match ($to) { 'closed' => 'Closed', 'spam' => 'Marked as spam', default => 'Reopened' },
                    'detail' => isset($meta['reason']) && $meta['reason'] !== '' ? 'Reason: ' . $meta['reason'] : null];
            } else {
                continue;
            }
            $events[] = $event + ['actor' => $l['actor'] ?? 'System', 'at' => AuthService::iso($l['created_at']), 'order' => 2 + (int) $l['id']];
        }
        if ($row['anonymised_at'] !== null) {
            $events[] = ['kind' => 'anonymised', 'title' => 'Anonymised under the retention policy',
                'detail' => 'Contact details and message were removed.', 'actor' => null, 'at' => AuthService::iso($row['anonymised_at']), 'order' => PHP_INT_MAX];
        }
        usort($events, static fn (array $a, array $b) => [(string) $a['at'], $a['order']] <=> [(string) $b['at'], $b['order']]);
        return array_map(static function (array $e) {
            unset($e['order']);
            return $e;
        }, $events);
    }

    /** POST /api/enquiries/{id}/assign {agent: "AGT-0001"} or {lead: "LD-00012"} */
    public static function assign(Request $request, string $uuid): array
    {
        $agentCode = strtoupper($request->str('agent'));
        $leadRef = $request->str('lead');
        if (($agentCode === '') === ($leadRef === '')) {
            throw HttpException::validation(['agent' => 'Choose a sales agent, or the existing lead to link this enquiry to.']);
        }
        $result = DB::transaction(function () use ($request, $uuid, $agentCode, $leadRef): array {
            $row = self::find($uuid, true);
            $number = EnquirySettings::number((int) $row['id']);
            if ($row['anonymised_at'] !== null) {
                throw new HttpException(409, 'This enquiry was anonymised under the retention policy and can no longer be assigned.', null, 'enquiry_anonymised');
            }
            if ($row['status'] === 'assigned') {
                throw new HttpException(409, "{$number} is already assigned.", null, 'already_assigned');
            }
            if ($row['status'] !== 'new') {
                throw new HttpException(409, "Reopen {$number} before assigning it.", null, 'enquiry_not_open');
            }
            $now = DB::now();
            $by = $request->userId() ?: null;
            // Stage 1.3.12: the platform course the enquiry's website course is linked to. A new lead gets it only while
            // it is active (the CRM's own rule for a lead's course); otherwise the lead has no course and its notes name
            // the website course. A linked existing lead keeps its own course.
            $platform = WebsiteCourses::platformCourse($row['website_course_ref'] ?? null);
            $leadCourseId = $platform !== null && $platform['status'] === 'active' ? $platform['id'] : null;

            if ($leadRef !== '') {
                $lead = self::linkableLead($row, $leadRef);
                $leadId = (int) $lead['id'];
                $agentId = (int) $lead['sales_agent_id'];
                SalesService::activity($request, $leadId, $agentId, 'assigned', "Website enquiry {$number} linked to this lead",
                    self::summary($row, 400, $platform));
                $linked = true;
                $agent = ['id' => $agentId, 'full_name' => $lead['agent_name'], 'agent_code' => $lead['agent_code']];
            } else {
                $agent = self::activeAgent($agentCode);
                $matches = self::openLeadsFor($row);
                if ($matches) {
                    throw new HttpException(409, 'This contact already has an open lead. Link the enquiry to it instead of creating another lead.',
                        ['lead' => 'Link to ' . implode(', ', array_map(static fn (array $l) => SalesService::leadNumber((int) $l['id']), $matches))], 'existing_lead');
                }
                $agentId = (int) $agent['id'];
                // The expected value stays 0: the CRM's lead value is in PKR, and a website fee (USD / VND) or a quotation
                // is never converted or guessed.
                DB::query("INSERT INTO sales_leads (uuid, sales_agent_id, course_id, full_name, email, phone, phone_key, source, priority, status, funnel_stage, expected_value, notes,
                                  assigned_at, assigned_by, created_by, updated_by)
                           VALUES (?, ?, ?, ?, ?, ?, ?, 'Website', 'medium', 'new', 0, ?, ?, ?, ?, ?, ?)",
                    [Str::uuid(), $agentId, $leadCourseId, $row['full_name'], $row['email'], $row['phone'], $row['phone_key'], Money::of('0'),
                        self::summary($row, 1000, $platform), $now, $by, $by, $by]);
                $leadId = DB::lastId();
                $courseNote = $row['course_request'] !== null ? ' · ' . (WebsiteCourses::REQUESTS[$row['course_request']] ?? '') : '';
                SalesService::activity($request, $leadId, $agentId, 'assigned', 'Website enquiry assigned to you',
                    "{$number} · " . EnquirySettings::TYPES[$row['enquiry_type']] . $courseNote . ' · ' . EnquirySettings::marketLabel($row['market']) . ' · by ' . ($request->user['full_name'] ?? 'TST'));
                $linked = false;
            }
            DB::query("UPDATE website_enquiries SET status = 'assigned', status_reason = NULL, assigned_agent_id = ?, assigned_by = ?, assigned_at = ?, lead_id = ?,
                              handled_by = ?, handled_at = ? WHERE id = ?",
                [$agentId, $by, $now, $leadId, $by, $now, (int) $row['id']]);
            $leadNo = SalesService::leadNumber($leadId);
            ActivityLogger::log($request, 'enquiries.assigned',
                "Website enquiry {$number} " . ($linked ? "linked to existing lead {$leadNo}" : "assigned as lead {$leadNo}") . " ({$agent['full_name']}, {$agent['agent_code']})",
                $agentId, ['enquiry' => $number, 'lead' => $leadNo, 'linked' => $linked]
                    + ($row['website_course_ref'] !== null ? ['website_course' => $row['website_course_ref']] : [])
                    + (!$linked && $leadCourseId !== null ? ['course' => $platform['code']] : []), null, 'sales_agent');
            return ['linked' => $linked];
        });
        return self::present(self::find($uuid), true) + ['linkedExistingLead' => $result['linked']];
    }

    /**
     * Stage 1.3.12: the website enquiries behind one CRM lead, for the lead's own sales agent (SalesLeadService::show
     * has already checked ownership). Enquiry source and course details only: no contact data, message, IP or ids.
     * @return list<array<string, mixed>>
     */
    public static function forLead(int $leadId): array
    {
        $rows = DB::all(self::SELECT . ' WHERE e.lead_id = ? ORDER BY e.id DESC LIMIT 10', [$leadId]);
        return array_map(static function (array $r): array {
            $platform = $r['pc_id'] !== null ? ['id' => (int) $r['pc_id'], 'code' => (string) $r['pc_code'], 'title' => (string) $r['pc_title'], 'status' => (string) $r['pc_status']] : null;
            $c = WebsiteCourses::present($r, $platform);
            $details = $r['details'] ? (json_decode((string) $r['details'], true) ?: []) : [];
            $fmt = static fn (string $k): ?string => is_string($details[$k] ?? null) && $details[$k] !== '' ? $details[$k] : (is_int($details[$k] ?? null) ? (string) $details[$k] : null);
            return [
                'number' => EnquirySettings::number((int) $r['id']),
                'type' => $r['enquiry_type'],
                'typeLabel' => EnquirySettings::TYPES[$r['enquiry_type']] ?? $r['enquiry_type'],
                'source' => 'Website',
                'sourcePage' => $r['source_page'],
                'market' => $r['market'],
                'marketLabel' => EnquirySettings::marketLabel($r['market']),
                'currency' => $r['currency'],
                'course' => $c === null ? null : [
                    'title' => $c['title'], 'asWritten' => $c['asWritten'], 'recognised' => $c['recognised'], 'ref' => $c['ref'],
                    'provider' => $c['provider'], 'request' => $c['request'], 'requestLabel' => $c['requestLabel'], 'format' => $c['format'],
                    'publishedFee' => $c['publishedFee'], 'feeNote' => $c['feeNote'], 'registrationLabel' => $c['registrationLabel'],
                    'link' => $c['link'], 'platformCourse' => $c['platformCourse'] !== null ? ['code' => $c['platformCourse']['code'], 'title' => $c['platformCourse']['title']] : null,
                ],
                'preferredDate' => $fmt('preferred_date') ?? $fmt('month'),
                'seats' => $fmt('seats'),
                'receivedAt' => AuthService::iso($r['created_at']),
            ];
        }, $rows);
    }

    /** POST /api/enquiries/{id}/status {status: closed|spam|new, reason?} */
    public static function setStatus(Request $request, string $uuid): array
    {
        $to = $request->str('status');
        $reason = mb_substr(EnquiryValidator::line($request->input('reason')), 0, 255);
        if (!in_array($to, ['new', 'closed', 'spam'], true)) {
            throw HttpException::validation(['status' => 'Choose Closed, Spam or New (reopen).']);
        }
        DB::transaction(function () use ($request, $uuid, $to, $reason): void {
            $row = self::find($uuid, true);
            $number = EnquirySettings::number((int) $row['id']);
            if ($row['anonymised_at'] !== null) {
                throw new HttpException(409, 'This enquiry was anonymised under the retention policy and can no longer be changed.', null, 'enquiry_anonymised');
            }
            if ($row['status'] === 'assigned') {
                throw new HttpException(409, "{$number} is assigned: follow it up on its sales lead.", null, 'already_assigned');
            }
            if ($row['status'] === $to) {
                throw HttpException::validation(['status' => "{$number} is already {$to}."]);
            }
            if ($to !== 'new' && $row['status'] !== 'new') {
                throw HttpException::validation(['status' => "Reopen {$number} first."]);
            }
            $by = $request->userId() ?: null;
            DB::query('UPDATE website_enquiries SET status = ?, status_reason = ?, handled_by = ?, handled_at = ? WHERE id = ?',
                [$to, $reason !== '' ? $reason : null, $by, DB::now(), (int) $row['id']]);
            // Stage 1.3.9: the optional reason is kept in the audit record too, so each change in the history keeps its own.
            ActivityLogger::log($request, 'enquiries.status', "Website enquiry {$number}: {$row['status']} → {$to}", (int) $row['id'],
                ['enquiry' => $number, 'from' => $row['status'], 'to' => $to] + ($reason !== '' ? ['reason' => $reason] : []), null, 'website_enquiry');
        });
        return self::present(self::find($uuid), true);
    }

    // ------------------------------------------------------------------ helpers

    /** Stage 1.3.9: ORDER BY for an inbox sort key (fixed expressions; market and type follow their labels). */
    private static function orderBy(string $sort, string $dir): string
    {
        $d = $dir === 'asc' ? 'ASC' : 'DESC';
        $byLabel = static function (string $column, array $labels): string {
            asort($labels, SORT_NATURAL | SORT_FLAG_CASE);
            $keys = array_values(array_filter(array_map('strval', array_keys($labels)), static fn (string $k) => (bool) preg_match('/^[a-z_]{1,40}$/', $k)));
            return $keys ? "FIELD({$column}, '" . implode("', '", $keys) . "')" : $column;
        };
        $expr = match ($sort) {
            'name' => 'e.full_name',
            'status' => "FIELD(e.status, 'new', 'assigned', 'closed', 'spam')",
            'market' => $byLabel('e.market', array_map(static fn (array $m) => (string) $m['label'], EnquirySettings::markets())),
            'type' => $byLabel('e.enquiry_type', EnquirySettings::TYPES),
            default => 'e.created_at',
        };
        return "{$expr} {$d}, e.id {$d}";
    }

    /** @return array<string, mixed> */
    private static function find(string $uuid, bool $lock = false): array
    {
        if (!Str::isUuid(strtolower($uuid))) {
            throw HttpException::notFound('Enquiry not found.');
        }
        $row = $lock
            ? DB::first('SELECT * FROM website_enquiries WHERE uuid = ? FOR UPDATE', [strtolower($uuid)])
            : DB::first(self::SELECT . ' WHERE e.uuid = ?', [strtolower($uuid)]);
        if (!$row) {
            throw HttpException::notFound('Enquiry not found.');
        }
        return $row;
    }

    /** @return array{0: ?string, 1: list<string>} SQL matching the enquiry's email or phone key */
    private static function contactMatch(string $alias, array $row): array
    {
        $parts = [];
        $params = [];
        if ($row['email']) {
            $parts[] = "{$alias}.email = ?";
            $params[] = $row['email'];
        }
        if ($row['phone_key']) {
            $parts[] = "{$alias}.phone_key = ?";
            $params[] = $row['phone_key'];
        }
        return [$parts ? implode(' OR ', $parts) : null, $params];
    }

    /** Open (not converted, lost or deleted) sales leads of the same contact, any agent. @return list<array<string, mixed>> */
    private static function openLeadsFor(array $row): array
    {
        [$cond, $params] = self::contactMatch('l', $row);
        if ($cond === null) {
            return [];
        }
        return DB::all("SELECT l.id, l.status, l.sales_agent_id, l.created_at, u.full_name AS agent_name, p.agent_code
                          FROM sales_leads l LEFT JOIN users u ON u.id = l.sales_agent_id LEFT JOIN sales_agent_profiles p ON p.user_id = l.sales_agent_id
                         WHERE (" . $cond . ') AND ' . self::OPEN_LEAD . ' ORDER BY l.id DESC LIMIT 5', $params);
    }

    /** The lead the Super Admin chose to link: open, owned by an agent, and for the same contact. */
    private static function linkableLead(array $row, string $leadRef): array
    {
        $leadId = SalesService::leadIdFrom($leadRef) ?? 0;
        $lead = DB::first('SELECT l.*, u.full_name AS agent_name, p.agent_code FROM sales_leads l LEFT JOIN users u ON u.id = l.sales_agent_id
                             LEFT JOIN sales_agent_profiles p ON p.user_id = l.sales_agent_id WHERE l.id = ? AND l.deleted_at IS NULL', [$leadId]);
        if (!$lead) {
            throw HttpException::validation(['lead' => 'Lead not found.']);
        }
        if (in_array($lead['status'], ['converted', 'lost'], true)) {
            throw HttpException::validation(['lead' => 'That lead is closed. Assign the enquiry to an agent instead.']);
        }
        if (!$lead['sales_agent_id']) {
            throw HttpException::validation(['lead' => 'That lead has no sales agent yet. Assign the lead first.']);
        }
        $sameEmail = $row['email'] && $lead['email'] && strcasecmp((string) $row['email'], (string) $lead['email']) === 0;
        $samePhone = $row['phone_key'] && $lead['phone_key'] && $row['phone_key'] === $lead['phone_key'];
        if (!$sameEmail && !$samePhone) {
            throw HttpException::validation(['lead' => 'That lead belongs to a different contact.']);
        }
        return $lead;
    }

    /** An active (signed-in-capable) sales agent by agent code. */
    private static function activeAgent(string $code): array
    {
        $agent = DB::first("SELECT u.id, u.full_name, u.status, p.agent_code FROM users u JOIN roles r ON r.id = u.role_id
                              JOIN sales_agent_profiles p ON p.user_id = u.id
                             WHERE r.slug = 'sales_agent' AND u.deleted_at IS NULL AND p.agent_code = ?", [$code]);
        if (!$agent) {
            throw HttpException::validation(['agent' => 'Sales agent not found.']);
        }
        if ($agent['status'] !== 'active') {
            throw HttpException::validation(['agent' => "{$agent['full_name']} is inactive."]);
        }
        return $agent;
    }

    /**
     * The enquiry as a short note for the sales lead (no IP, consent internals or hashes). Stage 1.3.12: the course line
     * names the website course, what was asked for, the published fee (or that a quotation is needed) and the platform
     * course link — never an invented price.
     */
    private static function summary(array $row, int $max, ?array $platform = null): string
    {
        $parts = ['Website enquiry ' . EnquirySettings::number((int) $row['id']), EnquirySettings::TYPES[$row['enquiry_type']] ?? $row['enquiry_type'],
            EnquirySettings::marketLabel($row['market']) . ", prices in {$row['currency']}"];
        if ($row['organisation']) {
            $parts[] = 'Organisation: ' . $row['organisation'];
        }
        $courseLine = WebsiteCourses::leadLine($row, $platform);
        if ($courseLine !== null) {
            $parts[] = $courseLine;
        } elseif ($row['course_interest']) {
            $parts[] = 'Course: ' . $row['course_interest'];
        }
        if ($row['preferred_contact']) {
            $parts[] = 'Prefers ' . $row['preferred_contact'];
        }
        $text = implode(' · ', $parts) . '.';
        if ($row['message']) {
            $text .= "\n" . $row['message'];
        }
        return mb_strlen($text) > $max ? mb_substr($text, 0, $max - 1) . '…' : $text;
    }

    private static function presentLead(array $l): array
    {
        return ['number' => SalesService::leadNumber((int) $l['id']), 'status' => $l['status'],
            'agent' => $l['sales_agent_id'] ? ['name' => $l['agent_name'], 'code' => $l['agent_code']] : null, 'createdAt' => AuthService::iso($l['created_at'])];
    }

    /** Staff view. Never exposes the IP hash, fingerprint or submission id. */
    private static function present(array $r, bool $detail): array
    {
        $message = (string) ($r['message'] ?? '');
        $out = [
            'id' => $r['uuid'],
            'number' => EnquirySettings::number((int) $r['id']),
            'type' => $r['enquiry_type'],
            'typeLabel' => EnquirySettings::TYPES[$r['enquiry_type']] ?? $r['enquiry_type'],
            'market' => $r['market'],
            'marketLabel' => EnquirySettings::marketLabel($r['market']),
            'currency' => $r['currency'],
            'language' => $r['language'],
            'name' => $r['full_name'],
            'email' => $r['email'],
            'phone' => $r['phone'],
            'organisation' => $r['organisation'],
            'country' => $r['country'],
            'courseInterest' => $r['course_interest'],
            'preferredContact' => $r['preferred_contact'],
            'messagePreview' => mb_strlen($message) > 140 ? mb_substr($message, 0, 139) . '…' : ($message !== '' ? $message : null),
            'consent' => ['given' => true, 'at' => AuthService::iso($r['consent_at']), 'version' => $r['consent_version']],
            'marketingConsent' => ['given' => (bool) $r['marketing_consent'], 'at' => AuthService::iso($r['marketing_consent_at'])],
            'status' => $r['status'],
            'statusReason' => $r['status_reason'],
            'duplicateCount' => (int) $r['duplicate_count'],
            'lastDuplicateAt' => AuthService::iso($r['last_duplicate_at']),
            'assignedAgent' => $r['assigned_agent_id'] ? ['name' => $r['agent_name'] ?? null, 'code' => $r['agent_code'] ?? null] : null,
            'assignedBy' => $r['assigned_by_name'] ?? null,
            'assignedAt' => AuthService::iso($r['assigned_at']),
            'lead' => $r['lead_id'] ? ['number' => SalesService::leadNumber((int) $r['lead_id']), 'status' => $r['lead_status'] ?? null] : null,
            'anonymised' => $r['anonymised_at'] !== null,
            'createdAt' => AuthService::iso($r['created_at']),
        ];
        // Stage 1.3.12 (additive): the website course the enquiry names, what it asks for, and its platform course link.
        $platform = isset($r['pc_id']) && $r['pc_id'] !== null
            ? ['id' => (int) $r['pc_id'], 'code' => (string) $r['pc_code'], 'title' => (string) $r['pc_title'], 'status' => (string) $r['pc_status']] : null;
        $course = WebsiteCourses::present($r, $platform);
        $out['courseRef'] = $course['ref'] ?? null;
        $out['courseTitle'] = $course['title'] ?? null;
        $out['courseRequest'] = $r['course_request'] ?? null;
        $out['courseRequestLabel'] = $course['requestLabel'] ?? null;
        $out['courseLink'] = $course['link'] ?? null;
        if ($detail) {
            $out['message'] = $message !== '' ? $message : null;
            $out['details'] = $r['details'] ? json_decode((string) $r['details'], true) : null;
            $out['sourcePage'] = $r['source_page'];
            $out['handledAt'] = AuthService::iso($r['handled_at']);
            $out['anonymisedAt'] = AuthService::iso($r['anonymised_at']);
            $out['course'] = $course;
            $out['leadCourse'] = $r['lead_id'] ? ($r['lead_course_code'] ?? null) : null;
        }
        return $out;
    }
}
