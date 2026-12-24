<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;

/**
 * Leads, follow-ups and customers of the signed-in sales agent.
 *
 * Ownership: every query is scoped to SalesService::agentId() (the session's user) — another
 * agent's lead is reported exactly like a missing one. A lead's history (sales_lead_activities)
 * is append-only. A customer is a student: converting a lead matches an existing student by
 * email, then phone, or creates one through StudentService (never a separate customer record).
 */
final class SalesLeadService
{
    private const PHONE = '/^(\+92\s?3\d{2}\s?\d{7}|03\d{2}\s?\d{7})$/';
    private const EMAIL = '/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/';
    private const ACTIVE_DAYS = 90;

    private const COLUMNS = 'SELECT l.*, c.title AS course_title, c.price AS course_price, s.student_code
              FROM sales_leads l
              LEFT JOIN courses c ON c.id = l.course_id
              LEFT JOIN students s ON s.id = l.student_id';

    // ------------------------------------------------------------------ leads

    /** GET /api/sales/leads — KPIs for the date range, then the list page or the pipeline columns. */
    public static function list(Request $request): array
    {
        $agent = SalesService::agentId($request);
        [$from, $to, $label] = SalesService::listRange($request);
        $base = ['l.sales_agent_id = ?', 'l.deleted_at IS NULL'];
        $params = [$agent];
        if ($from !== null) {
            $base[] = 'l.created_at BETWEEN ? AND ?';
            array_push($params, $from, $to);
        }
        $k = DB::first(
            'SELECT COUNT(*) AS total, COALESCE(SUM(l.status = \'new\'), 0) AS new_n, COALESCE(SUM(l.funnel_stage >= 1), 0) AS qualified,
                    COALESCE(SUM(l.funnel_stage = 3), 0) AS converted FROM sales_leads l WHERE ' . implode(' AND ', $base),
            $params,
        ) ?? [];
        [$where, $wp] = self::filters($request, $base, $params);
        $view = (string) $request->query('view', 'list') === 'pipeline' ? 'pipeline' : 'list';
        $total = (int) DB::value('SELECT COUNT(*) FROM sales_leads l LEFT JOIN courses c ON c.id = l.course_id WHERE ' . $where, $wp);
        $out = [
            'rangeLabel' => $label,
            'kpis' => ['total' => (int) $k['total'], 'newLeads' => (int) $k['new_n'], 'contacted' => (int) $k['total'] - (int) $k['new_n'],
                'qualified' => (int) $k['qualified'], 'converted' => (int) $k['converted']],
            'total' => $total,
            'rows' => [],
            'columns' => null,
        ];
        if ($view === 'list') {
            ['page' => $page, 'per' => $per] = SalesService::paging($request);
            $page = min($page, max(1, (int) ceil($total / $per)));
            $rows = DB::all(self::COLUMNS . " WHERE {$where} ORDER BY l.created_at DESC, l.id DESC LIMIT {$per} OFFSET " . (($page - 1) * $per), $wp);
            $out['rows'] = array_map([self::class, 'present'], $rows);
            return $out;
        }
        $columns = [];
        foreach (SalesService::LEAD_STATUSES as $status) {
            $open = !in_array($status, ['converted', 'lost'], true);
            $order = $open ? 'l.next_follow_up_at IS NULL, l.next_follow_up_at ASC, l.created_at DESC' : 'COALESCE(l.last_contact_at, l.created_at) DESC';
            $agg = DB::first("SELECT COUNT(*) AS n, COALESCE(SUM(l.expected_value), 0) AS v FROM sales_leads l LEFT JOIN courses c ON c.id = l.course_id WHERE {$where} AND l.status = ?", [...$wp, $status]) ?? [];
            $rows = DB::all(self::COLUMNS . " WHERE {$where} AND l.status = ? ORDER BY {$order}, l.id DESC LIMIT 200", [...$wp, $status]);
            $columns[] = ['status' => $status, 'count' => (int) $agg['n'], 'value' => (float) $agg['v'], 'leads' => array_map([self::class, 'present'], $rows)];
        }
        $out['columns'] = $columns;
        return $out;
    }

    /** @return array{0: string, 1: list<mixed>} */
    private static function filters(Request $request, array $where, array $params): array
    {
        if (in_array($s = (string) $request->query('status', 'all'), SalesService::LEAD_STATUSES, true)) {
            $where[] = 'l.status = ?';
            $params[] = $s;
        }
        if (in_array($s = (string) $request->query('source', 'all'), SalesService::SOURCES, true)) {
            $where[] = 'l.source = ?';
            $params[] = $s;
        }
        if (in_array($s = (string) $request->query('priority', 'all'), SalesService::PRIORITIES, true)) {
            $where[] = 'l.priority = ?';
            $params[] = $s;
        }
        if (($course = trim((string) $request->query('course', 'all'))) !== '' && $course !== 'all') {
            $where[] = ctype_digit($course) ? 'l.course_id = ?' : 'c.title = ?';
            $params[] = ctype_digit($course) ? (int) $course : $course;
        }
        if (($q = trim((string) $request->query('q', ''))) !== '') {
            $like = '%' . addcslashes(mb_strtolower($q), '\\%_') . '%';
            $parts = ['LOWER(l.full_name) LIKE ?', 'LOWER(l.email) LIKE ?', 'LOWER(c.title) LIKE ?'];
            array_push($params, $like, $like, $like);
            if (($id = SalesService::leadIdFrom($q)) !== null) {
                $parts[] = 'l.id = ?';
                $params[] = $id;
            }
            $digits = (string) preg_replace('/\D/', '', $q);
            if (strlen($digits) >= 4) {
                $parts[] = 'l.phone_key LIKE ?';
                $params[] = '%' . substr(ltrim(preg_replace('/^92/', '', $digits) ?? '', '0'), -10) . '%';
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        return [implode(' AND ', $where), $params];
    }

    /** GET /api/sales/leads/options — open leads and customers for the quick-action pickers. */
    public static function options(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $pick = static fn ($l) => ['id' => SalesService::leadNumber((int) $l['id']), 'name' => $l['full_name'], 'course' => (string) ($l['course_title'] ?? ''), 'status' => $l['status']];
        $open = DB::all(self::COLUMNS . " WHERE l.sales_agent_id = ? AND l.deleted_at IS NULL AND l.status NOT IN ('converted', 'lost') ORDER BY l.created_at DESC LIMIT 60", [$agent]);
        $customers = DB::all(self::COLUMNS . " WHERE l.sales_agent_id = ? AND l.deleted_at IS NULL AND l.status = 'converted' ORDER BY l.converted_at DESC LIMIT 60", [$agent]);
        return ['open' => array_map($pick, $open), 'customers' => array_map($pick, $customers)];
    }

    /** GET /api/sales/leads/{id} — the lead, its follow-ups, history (newest first) and orders. */
    public static function show(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        $l = self::own($agent, $public);
        return [
            'lead' => self::present($l),
            'followUps' => self::followUps([(int) $l['id']]),
            'activity' => self::activities([(int) $l['id']]),
            'orders' => SalesOrderService::forLeads($agent, [(int) $l['id']]),
            // Stage 1.3.12 (additive): the website enquiries behind this lead — source, course, request and published fee
            // or quotation note (no contact data beyond the lead's own).
            'websiteEnquiries' => \App\Services\Enquiries\EnquiryService::forLead((int) $l['id']),
        ];
    }

    /** POST /api/sales/leads — owner is always the signed-in agent. */
    public static function create(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $in = self::readLead($request, true);
        $followAt = null;
        if ($request->str('followUpDate') !== '' || $request->str('followUpTime') !== '') {
            $followAt = self::followUpAt($request->str('followUpDate'), $request->str('followUpTime'), 'followUpDate', 'followUpTime');
            if ($followAt < gmdate('Y-m-d H:i:s')) {
                throw HttpException::validation(['followUpTime' => 'That time has passed — pick a later time.'], 'That time has passed — pick a later time.');
            }
        }
        $id = DB::transaction(function () use ($request, $agent, $in, $followAt): int {
            self::rejectDuplicate($agent, $in['phoneKey'], null);
            $now = DB::now();
            DB::query(
                'INSERT INTO sales_leads (uuid, sales_agent_id, course_id, full_name, email, phone, phone_key, source, priority, status, funnel_stage,
                        expected_value, notes, assigned_at, created_by, updated_by)
                 VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?, \'new\', 0, ?, ?, ?, ?, ?)',
                [$agent, $in['courseId'], $in['name'], $in['email'], $in['phone'], $in['phoneKey'], $in['source'], $in['priority'], $in['expectedValue'],
                    $in['notes'] ?: null, $now, $agent, $agent],
            );
            $id = DB::lastId();
            SalesService::activity($request, $id, $agent, 'created', 'Lead created', "Added by you · source {$in['source']}");
            if ($followAt !== null) {
                self::insertFollowUp($request, $id, $agent, $followAt, $in['priority'], 'First call — introduce the course');
                SalesService::activity($request, $id, $agent, 'follow_up', 'First call scheduled', self::when($followAt));
            }
            ActivityLogger::log($request, 'sales.lead_created', 'Lead ' . SalesService::leadNumber($id) . " ({$in['name']}) created", $id,
                ['source' => $in['source'], 'course' => $in['courseTitle']], null, 'sales_lead');
            return $id;
        });
        return self::present(self::find($id));
    }

    /** PUT /api/sales/leads/{id} */
    public static function update(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        $l = self::own($agent, $public);
        $in = self::readLead($request, false);
        $changed = array_keys(array_filter([
            'name' => $in['name'] !== $l['full_name'], 'email' => $in['email'] !== $l['email'], 'phone' => $in['phone'] !== $l['phone'],
            'course' => $in['courseId'] !== ($l['course_id'] === null ? null : (int) $l['course_id']), 'source' => $in['source'] !== $l['source'],
            'priority' => $in['priority'] !== $l['priority'], 'expected value' => Money::cmp(Money::of($in['expectedValue']), Money::of($l['expected_value'])) !== 0,
            'notes' => $in['notes'] !== (string) $l['notes'],
        ]));
        if (!$changed) {
            return self::present($l);
        }
        DB::transaction(function () use ($request, $agent, $l, $in, $changed): void {
            if ($in['phoneKey'] !== $l['phone_key'] && !in_array($l['status'], ['converted', 'lost'], true)) {
                self::rejectDuplicate($agent, $in['phoneKey'], (int) $l['id']);
            }
            DB::query(
                'UPDATE sales_leads SET full_name = ?, email = ?, phone = ?, phone_key = ?, course_id = ?, source = ?, priority = ?, expected_value = ?, notes = ?, updated_by = ? WHERE id = ?',
                [$in['name'], $in['email'], $in['phone'], $in['phoneKey'], $in['courseId'], $in['source'], $in['priority'], $in['expectedValue'], $in['notes'] ?: null, $agent, (int) $l['id']],
            );
            SalesService::activity($request, (int) $l['id'], $agent, 'edited', 'Details updated', 'Changed ' . implode(', ', $changed));
        });
        return self::present(self::find((int) $l['id']));
    }

    /** POST /api/sales/leads/{id}/move {status, stage?} — drag-and-drop. Converting and losing have their own actions. */
    public static function move(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        $to = $request->str('status');
        if (!in_array($to, SalesService::LEAD_STATUSES, true)) {
            throw HttpException::validation(['status' => 'Choose a stage.'], 'Choose a stage.');
        }
        if (in_array($to, ['converted', 'lost'], true)) {
            throw HttpException::validation(['status' => 'Use Convert or Mark Lost for that.'], 'Use Convert or Mark Lost for that.');
        }
        $restore = $request->input('stage');
        return DB::transaction(function () use ($request, $agent, $public, $to, $restore): array {
            $l = self::own($agent, $public, true);
            if ($l['status'] === 'converted') {
                throw HttpException::validation(['status' => "Converted leads already have an order and can't be moved."], "Converted leads already have an order and can't be moved.");
            }
            if ($l['status'] === $to) {
                return self::present($l);
            }
            $stage = is_int($restore) && $restore >= 0 && $restore <= 2 ? $restore : max((int) $l['funnel_stage'], SalesService::STAGE_OF[$to]);
            $reopen = $l['status'] === 'lost';
            DB::query('UPDATE sales_leads SET status = ?, funnel_stage = ?, lost_reason = ?, lost_at = ?, updated_by = ? WHERE id = ?',
                [$to, $stage, $reopen ? null : $l['lost_reason'], $reopen ? null : $l['lost_at'], $agent, (int) $l['id']]);
            $from = SalesService::STATUS_LABELS[$l['status']];
            SalesService::activity($request, (int) $l['id'], $agent, 'status',
                $l['status'] === 'lost' ? 'Reopened as ' . SalesService::STATUS_LABELS[$to] : 'Moved to ' . SalesService::STATUS_LABELS[$to], "From {$from}");
            return self::present(self::find((int) $l['id']));
        });
    }

    /** POST /api/sales/leads/{id}/contact {channel, note} */
    public static function logContact(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        $channel = $request->str('channel');
        $note = trim($request->str('note'));
        $errors = [];
        if (!isset(SalesService::CHANNELS[$channel])) {
            $errors['channel'] = 'Choose how you were in touch.';
        }
        if (mb_strlen($note) < 3) {
            $errors['note'] = 'Add a short note about how it went.';
        } elseif (mb_strlen($note) > 300) {
            $errors['note'] = 'Keep it under 300 characters.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        return DB::transaction(function () use ($request, $agent, $public, $channel, $note): array {
            $l = self::own($agent, $public, true);
            $promote = $l['status'] === 'new';
            DB::query('UPDATE sales_leads SET last_contact_at = ?, status = ?, funnel_stage = GREATEST(funnel_stage, ?), updated_by = ? WHERE id = ?',
                [DB::now(), $promote ? 'contacted' : $l['status'], $promote ? 1 : 0, $agent, (int) $l['id']]);
            SalesService::activity($request, (int) $l['id'], $agent, 'contact', SalesService::CHANNELS[$channel] . ' logged', $note, $channel);
            return self::present(self::find((int) $l['id']));
        });
    }

    /** POST /api/sales/leads/{id}/lost {reason, note} */
    public static function markLost(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        $reason = $request->str('reason');
        $note = trim($request->str('note'));
        if (!in_array($reason, SalesService::LOST_REASONS, true)) {
            throw HttpException::validation(['reason' => 'Choose a reason.'], 'Choose a reason.');
        }
        if (mb_strlen($note) > 300) {
            throw HttpException::validation(['note' => 'Keep it under 300 characters.'], 'Keep it under 300 characters.');
        }
        return DB::transaction(function () use ($request, $agent, $public, $reason, $note): array {
            $l = self::own($agent, $public, true);
            if ($l['status'] === 'converted') {
                throw HttpException::validation(['status' => "Converted leads can't be marked lost."], "Converted leads can't be marked lost.");
            }
            if ($l['status'] === 'lost') {
                return self::present($l);
            }
            DB::query("UPDATE sales_leads SET status = 'lost', lost_reason = ?, lost_at = ?, next_follow_up_at = NULL, updated_by = ? WHERE id = ?",
                [$reason, DB::now(), $agent, (int) $l['id']]);
            self::cancelFollowUps((int) $l['id']);
            SalesService::activity($request, (int) $l['id'], $agent, 'lost', 'Marked as lost', $note !== '' ? "{$reason} · {$note}" : $reason);
            return self::present(self::find((int) $l['id']));
        });
    }

    // ------------------------------------------------------------------ follow-ups

    /** POST /api/sales/follow-ups {leadId, date, time, priority, note, contacted?} */
    public static function recordFollowUp(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $priority = $request->str('priority') ?: 'medium';
        $note = trim($request->str('note'));
        $errors = [];
        if (!in_array($priority, SalesService::PRIORITIES, true)) {
            $errors['priority'] = 'Choose a priority.';
        }
        if (mb_strlen($note) < 3) {
            $errors['note'] = 'Add a short note about the call.';
        } elseif (mb_strlen($note) > 300) {
            $errors['note'] = 'Keep it under 300 characters.';
        }
        $leadId = SalesService::leadIdFrom($request->str('leadId'));
        if (!$leadId) {
            $errors['leadId'] = 'Choose who to follow up with.';
        }
        $at = self::followUpAt($request->str('date'), $request->str('time'));
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $contacted = $request->input('contacted') !== false;
        return DB::transaction(function () use ($request, $agent, $leadId, $at, $priority, $note, $contacted): array {
            $l = DB::first('SELECT * FROM sales_leads WHERE id = ? AND sales_agent_id = ? AND deleted_at IS NULL FOR UPDATE', [$leadId, $agent]);
            if (!$l) {
                throw HttpException::validation(['leadId' => 'Choose who to follow up with.'], 'Choose who to follow up with.');
            }
            if ($l['status'] === 'lost') {
                throw HttpException::validation(['leadId' => 'This lead is lost — reopen it first.'], 'This lead is lost — reopen it first.');
            }
            $id = self::insertFollowUp($request, (int) $l['id'], $agent, $at, $priority, $note);
            $promote = in_array($l['status'], ['new', 'contacted'], true);
            DB::query('UPDATE sales_leads SET status = ?, funnel_stage = GREATEST(funnel_stage, ?), last_contact_at = ?, updated_by = ? WHERE id = ?',
                [$promote ? 'follow_up' : $l['status'], $promote ? 1 : 0, $contacted ? DB::now() : $l['last_contact_at'], $agent, (int) $l['id']]);
            self::refreshNextFollowUp((int) $l['id']);
            SalesService::activity($request, (int) $l['id'], $agent, 'follow_up', 'Follow-up scheduled', self::when($at) . " · {$note}");
            return self::followUps([(int) $l['id']], $id)[0];
        });
    }

    /** POST /api/sales/follow-ups/{id}/complete */
    public static function completeFollowUp(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        $id = SalesService::followUpIdFrom($public) ?? 0;
        return DB::transaction(function () use ($request, $agent, $id): array {
            $f = DB::first('SELECT f.* FROM sales_follow_ups f JOIN sales_leads l ON l.id = f.lead_id WHERE f.id = ? AND l.sales_agent_id = ? AND l.deleted_at IS NULL FOR UPDATE', [$id, $agent]);
            if (!$f) {
                throw HttpException::notFound('That follow-up no longer exists.');
            }
            if ($f['status'] === 'due') {
                $now = DB::now();
                DB::query("UPDATE sales_follow_ups SET status = 'done', completed_at = ?, completed_by = ? WHERE id = ?", [$now, $agent, $id]);
                $l = DB::first('SELECT * FROM sales_leads WHERE id = ? FOR UPDATE', [(int) $f['lead_id']]);
                $promote = $l['status'] === 'new';
                DB::query('UPDATE sales_leads SET last_contact_at = ?, status = ?, funnel_stage = GREATEST(funnel_stage, ?), updated_by = ? WHERE id = ?',
                    [$now, $promote ? 'contacted' : $l['status'], $promote ? 1 : 0, $agent, (int) $l['id']]);
                self::refreshNextFollowUp((int) $l['id']);
                SalesService::activity($request, (int) $l['id'], $agent, 'contact', 'Follow-up call done', $f['note']);
            }
            return self::followUps([(int) $f['lead_id']], $id)[0];
        });
    }

    private static function insertFollowUp(Request $request, int $leadId, int $agent, string $at, string $priority, string $note): int
    {
        DB::query('INSERT INTO sales_follow_ups (uuid, lead_id, sales_agent_id, due_at, priority, note, created_by) VALUES (UUID(), ?, ?, ?, ?, ?, ?)',
            [$leadId, $agent, $at, $priority, mb_substr($note, 0, 300), $request->userId() ?: null]);
        $id = DB::lastId();
        self::refreshNextFollowUp($leadId);
        return $id;
    }

    /** Booked calls with a lead that just closed stay in its history, marked cancelled. */
    public static function cancelFollowUps(int $leadId): void
    {
        DB::query("UPDATE sales_follow_ups SET status = 'cancelled', cancelled_at = ? WHERE lead_id = ? AND status = 'due'", [DB::now(), $leadId]);
        DB::query('UPDATE sales_leads SET next_follow_up_at = NULL WHERE id = ?', [$leadId]);
    }

    private static function refreshNextFollowUp(int $leadId): void
    {
        DB::query("UPDATE sales_leads SET next_follow_up_at = (SELECT MIN(due_at) FROM sales_follow_ups WHERE lead_id = ? AND status = 'due') WHERE id = ?", [$leadId, $leadId]);
    }

    /** A business-timezone date + time (not before today) → UTC timestamp. */
    private static function followUpAt(string $date, string $time, string $field = 'date', string $timeField = 'time'): string
    {
        if (!SalesService::isDay($date)) {
            throw HttpException::validation([$field => 'Choose a date.'], 'Choose a date.');
        }
        if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
            throw HttpException::validation([$timeField => 'Choose a time.'], 'Choose a time.');
        }
        if ($date < Dates::today()) {
            throw HttpException::validation([$field => 'Pick today or a later date.'], 'Pick today or a later date.');
        }
        if ($date > Dates::addDays(Dates::today(), 366)) {
            throw HttpException::validation([$field => 'Pick a date within the next year.'], 'Pick a date within the next year.');
        }
        $offset = Dates::offsetSeconds();
        return gmdate('Y-m-d H:i:s', strtotime("{$date} {$time}:00 UTC") - $offset);
    }

    private static function when(string $utc): string
    {
        return gmdate('d M, H:i', strtotime($utc . ' UTC') + Dates::offsetSeconds());
    }

    /** @param list<int> $leadIds @return list<array<string, mixed>> newest first */
    public static function followUps(array $leadIds, ?int $onlyId = null): array
    {
        if (!$leadIds) {
            return [];
        }
        $in = implode(',', array_fill(0, count($leadIds), '?'));
        $rows = DB::all(
            "SELECT f.*, l.full_name, c.title AS course_title FROM sales_follow_ups f JOIN sales_leads l ON l.id = f.lead_id LEFT JOIN courses c ON c.id = l.course_id
              WHERE f.lead_id IN ({$in})" . ($onlyId ? ' AND f.id = ?' : '') . ' ORDER BY f.due_at DESC, f.id DESC',
            $onlyId ? [...$leadIds, $onlyId] : $leadIds,
        );
        return array_map([self::class, 'presentFollowUp'], $rows);
    }

    public static function presentFollowUp(array $f): array
    {
        $now = gmdate('Y-m-d H:i:s');
        return [
            'id' => SalesService::followUpNumber((int) $f['id']),
            'leadId' => SalesService::leadNumber((int) $f['lead_id']),
            'customer' => $f['full_name'],
            'course' => (string) ($f['course_title'] ?? ''),
            'at' => AuthService::iso($f['due_at']),
            'priority' => $f['priority'],
            'status' => $f['status'] === 'due' ? ((string) $f['due_at'] < $now ? 'overdue' : 'due') : $f['status'],
            'note' => $f['note'],
        ];
    }

    /** @param list<int> $leadIds @return list<array<string, mixed>> newest first */
    public static function activities(array $leadIds): array
    {
        if (!$leadIds) {
            return [];
        }
        $in = implode(',', array_fill(0, count($leadIds), '?'));
        $kinds = ['created' => 'created', 'assigned' => 'created', 'contact' => 'contact', 'status' => 'status', 'follow_up' => 'follow_up', 'edited' => 'edited',
            'converted' => 'converted', 'lost' => 'lost', 'order' => 'converted', 'payment' => 'status', 'enrollment' => 'follow_up'];
        return array_map(static fn ($a) => [
            'id' => 'EV-' . $a['id'],
            'kind' => $kinds[$a['kind']] ?? 'status',
            'at' => AuthService::iso($a['created_at']),
            'title' => $a['title'],
            'detail' => $a['detail'],
        ], DB::all("SELECT * FROM sales_lead_activities WHERE lead_id IN ({$in}) ORDER BY id DESC LIMIT 200", $leadIds));
    }

    // ------------------------------------------------------------------ customers

    /** GET /api/sales/customers — the agent's customers (students of their converted leads). */
    public static function customers(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $all = self::customerSummaries($agent);
        $monthStart = Dates::dayBoundUtc(Dates::monthStart(Dates::today()));
        [$from, $to] = SalesService::listRange($request);
        $course = trim((string) $request->query('course', 'all'));
        $status = (string) $request->query('status', 'all');
        $type = (string) $request->query('type', 'all');
        $q = mb_strtolower(trim((string) $request->query('q', '')));
        $digits = substr((string) preg_replace('/\D/', '', $q), -10);
        $rows = array_values(array_filter($all, static function ($c) use ($from, $to, $course, $status, $type, $q, $digits) {
            $since = (string) $c['_since'];
            if ($from !== null && ($since < $from || $since > $to)) {
                return false;
            }
            if ($course !== '' && $course !== 'all' && !in_array($course, $c['courses'], true)) {
                return false;
            }
            if (in_array($status, ['active', 'inactive'], true) && $c['status'] !== $status) {
                return false;
            }
            if (in_array($type, ['new', 'repeat'], true) && $c['type'] !== $type) {
                return false;
            }
            if ($q === '') {
                return true;
            }
            return str_contains(mb_strtolower($c['name']), $q) || str_contains(mb_strtolower($c['id']), $q) || str_contains(mb_strtolower((string) $c['email']), $q)
                || (strlen($digits) >= 4 && str_contains((string) SalesService::phoneKey($c['phone']), ltrim($digits, '0')));
        }));
        usort($rows, static fn ($a, $b) => strcmp((string) $b['_since'], (string) $a['_since']));
        ['page' => $page, 'per' => $per] = SalesService::paging($request);
        $page = min($page, max(1, (int) ceil(count($rows) / $per)));
        $strip = static fn ($c) => array_diff_key($c, ['_since' => 1, '_studentId' => 1, '_leadIds' => 1]);
        return [
            'kpis' => [
                'total' => count($all),
                'newThisMonth' => count(array_filter($all, static fn ($c) => (string) $c['_since'] >= $monthStart)),
                'active' => count(array_filter($all, static fn ($c) => $c['status'] === 'active')),
                'repeat' => count(array_filter($all, static fn ($c) => $c['type'] === 'repeat')),
            ],
            'total' => count($rows),
            'rows' => array_map($strip, array_slice($rows, ($page - 1) * $per, $per)),
        ];
    }

    /**
     * One row per student the agent converted (their earliest converted lead is the customer's
     * lead record), with what they bought through this agent.
     * @return list<array<string, mixed>>
     */
    private static function customerSummaries(int $agent, ?int $studentId = null): array
    {
        $leads = DB::all(
            "SELECT l.*, c.title AS course_title, s.student_code, s.full_name AS student_name, s.email AS student_email, s.phone AS student_phone
               FROM sales_leads l JOIN students s ON s.id = l.student_id LEFT JOIN courses c ON c.id = l.course_id
              WHERE l.sales_agent_id = ? AND l.status = 'converted' AND l.deleted_at IS NULL" . ($studentId ? ' AND l.student_id = ?' : '') . '
              ORDER BY l.converted_at, l.id',
            $studentId ? [$agent, $studentId] : [$agent],
        );
        if (!$leads) {
            return [];
        }
        $byStudent = [];
        foreach ($leads as $l) {
            $byStudent[(int) $l['student_id']] ??= ['lead' => $l, 'leadIds' => []];
            $byStudent[(int) $l['student_id']]['leadIds'][] = (int) $l['id'];
        }
        $ids = array_keys($byStudent);
        $in = implode(',', array_fill(0, count($ids), '?'));
        $orders = [];
        foreach (DB::all(
            "SELECT o.student_id, o.placed_at, o.total, o.amount_refunded, o.status FROM orders o JOIN sales_orders so ON so.order_id = o.id
              WHERE so.sales_agent_id = ? AND o.student_id IN ({$in}) AND o.status NOT IN ('cancelled', 'refunded') ORDER BY o.placed_at",
            [$agent, ...$ids],
        ) as $o) {
            $orders[(int) $o['student_id']][] = $o;
        }
        $enrollments = [];
        foreach (DB::all(
            "SELECT o.student_id, e.status, c.title FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id JOIN orders o ON o.id = oi.order_id
               JOIN sales_orders so ON so.order_id = o.id JOIN courses c ON c.id = e.course_id
              WHERE so.sales_agent_id = ? AND o.student_id IN ({$in}) AND e.status <> 'cancelled' ORDER BY e.enrolled_at",
            [$agent, ...$ids],
        ) as $e) {
            $enrollments[(int) $e['student_id']][] = $e;
        }
        $lastActivity = [];
        foreach (DB::all(
            "SELECT l.student_id, MAX(a.created_at) AS at FROM sales_lead_activities a JOIN sales_leads l ON l.id = a.lead_id
              WHERE l.sales_agent_id = ? AND l.student_id IN ({$in}) GROUP BY l.student_id",
            [$agent, ...$ids],
        ) as $r) {
            $lastActivity[(int) $r['student_id']] = (string) $r['at'];
        }
        $now = time();
        $out = [];
        foreach ($byStudent as $sid => $c) {
            $l = $c['lead'];
            $os = $orders[$sid] ?? [];
            $es = $enrollments[$sid] ?? [];
            $current = array_filter($es, static fn ($e) => in_array($e['status'], ['pending', 'active', 'suspended'], true));
            $first = $os[0]['placed_at'] ?? null;
            $lastOrder = $os ? (string) end($os)['placed_at'] : null;
            $since = $first ?? ($l['converted_at'] ?? $l['created_at']);
            $last = max(array_filter([(string) $l['last_contact_at'], (string) $lastOrder, $lastActivity[$sid] ?? '', (string) $l['created_at']]));
            $recentBuy = $lastOrder !== null && $now - strtotime($lastOrder . ' UTC') < self::ACTIVE_DAYS * 86400;
            $courses = $es ? array_values(array_unique(array_map(static fn ($e) => $e['title'], $es))) : array_values(array_filter([(string) ($l['course_title'] ?? '')]));
            $out[] = [
                'id' => $l['student_code'],
                'leadId' => SalesService::leadNumber((int) $l['id']),
                'name' => $l['student_name'],
                'email' => $l['student_email'],
                'phone' => (string) ($l['student_phone'] ?? $l['phone']),
                'source' => in_array($l['source'], SalesService::SOURCES, true) ? $l['source'] : 'Other',
                'since' => AuthService::iso($since),
                'courses' => $courses,
                'orders' => count($os),
                'totalValue' => (float) array_reduce($os, static fn ($a, $o) => Money::add($a, Money::sub(Money::of($o['total']), Money::of($o['amount_refunded']))), '0.00'),
                'lastActivityAt' => AuthService::iso($last),
                'status' => $current || $recentBuy ? 'active' : 'inactive',
                'type' => count($os) > 1 ? 'repeat' : 'new',
                'currentCourses' => count($current),
                '_since' => $since,
                '_studentId' => $sid,
                '_leadIds' => $c['leadIds'],
            ];
        }
        return $out;
    }

    /** GET /api/sales/customers/{STU-…} */
    public static function customer(Request $request, string $code): array
    {
        $agent = SalesService::agentId($request);
        $sid = (int) DB::value('SELECT id FROM students WHERE student_code = ? AND deleted_at IS NULL', [strtoupper(trim($code))]);
        $rows = $sid ? self::customerSummaries($agent, $sid) : [];
        if (!$rows) {
            throw HttpException::notFound('Customer not found.');
        }
        $c = $rows[0];
        $leadIds = $c['_leadIds'];
        $lead = self::find(SalesService::leadIdFrom($c['leadId']) ?? 0);
        $followUps = self::followUps($leadIds);
        $open = array_values(array_filter($followUps, static fn ($f) => in_array($f['status'], ['due', 'overdue'], true)));
        $orders = SalesOrderService::forStudent($agent, $sid);
        return [
            'customer' => array_diff_key($c, ['_since' => 1, '_studentId' => 1, '_leadIds' => 1]),
            'lead' => self::present($lead),
            'enrollments' => SalesOrderService::enrollmentsForStudent($agent, $sid),
            'orders' => $orders,
            'followUps' => $followUps,
            'activity' => self::activities($leadIds),
            'lastContactAt' => AuthService::iso($lead['last_contact_at']),
            'nextFollowUpAt' => $open ? $open[count($open) - 1]['at'] : null,
            'paidTotal' => (float) array_reduce($orders, static fn ($a, $o) => $a + ($o['payment'] === 'refunded' ? 0 : $o['paid']), 0.0),
        ];
    }

    /**
     * POST /api/sales/customers {name, phone, email, course, source?, notes?, payment?, method?}
     * A walk-in customer: the lead is created and converted at once (matched to an existing
     * student or a new one), and — with a payment choice — their first order is placed.
     */
    public static function addCustomer(Request $request): array
    {
        $agent = SalesService::agentId($request);
        $in = self::readLead($request, true, 'Walk-in');
        $payment = $request->str('payment');
        if ($payment !== '' && !in_array($payment, ['paid', 'partial', 'pending'], true)) {
            throw HttpException::validation(['payment' => 'Choose how much was received.'], 'Choose how much was received.');
        }
        $result = DB::transaction(function () use ($request, $agent, $in, $payment): array {
            $now = DB::now();
            DB::query(
                "INSERT INTO sales_leads (uuid, sales_agent_id, course_id, full_name, email, phone, phone_key, source, priority, status, funnel_stage,
                        expected_value, notes, last_contact_at, assigned_at, created_by, updated_by)
                 VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, 'medium', 'qualified', 2, ?, ?, ?, ?, ?, ?)",
                [$agent, $in['courseId'], $in['name'], $in['email'], $in['phone'], $in['phoneKey'], $in['source'], $in['expectedValue'], $in['notes'] ?: null, $now, $now, $agent, $agent],
            );
            $leadId = DB::lastId();
            SalesService::activity($request, $leadId, $agent, 'created', 'Added as a customer', "Source {$in['source']}");
            $studentId = self::convert($request, $agent, $leadId, true);
            $order = null;
            if ($payment !== '') {
                $order = SalesOrderService::place($request, $agent, $leadId, (int) $in['courseId'], $payment, $request->str('method') ?: 'cash', '', 0.0);
            }
            return ['leadId' => $leadId, 'studentId' => $studentId, 'order' => $order];
        });
        $lead = self::find($result['leadId']);
        return self::present($lead) + ['customerId' => $lead['student_code'], 'orderId' => $result['order']];
    }

    /** PUT /api/sales/customers/{LD-…} {name, email, phone, notes} — the agent's lead record of the customer. */
    public static function updateCustomer(Request $request, string $leadPublic): array
    {
        $agent = SalesService::agentId($request);
        $l = self::own($agent, $leadPublic);
        if ($l['status'] !== 'converted') {
            throw HttpException::notFound('That customer no longer exists.');
        }
        $name = trim((string) preg_replace('/\s+/', ' ', $request->str('name')));
        $email = mb_strtolower(trim($request->str('email')));
        $phone = trim($request->str('phone'));
        $notes = trim($request->str('notes'));
        $errors = [];
        if (mb_strlen($name) < 3 || mb_strlen($name) > 120) {
            $errors['name'] = 'Enter the full name.';
        }
        if (!preg_match(self::PHONE, $phone)) {
            $errors['phone'] = 'Enter a mobile number like 0300 1234567.';
        }
        if ($email !== '' && !preg_match(self::EMAIL, $email)) {
            $errors['email'] = 'Enter a valid email, like name@example.com.';
        }
        if (mb_strlen($notes) > 500) {
            $errors['notes'] = 'Keep notes under 500 characters.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $changed = array_keys(array_filter(['name' => $name !== $l['full_name'], 'email' => ($email ?: null) !== $l['email'], 'phone' => $phone !== $l['phone'], 'notes' => $notes !== (string) $l['notes']]));
        if ($changed) {
            DB::transaction(function () use ($request, $agent, $l, $name, $email, $phone, $notes, $changed): void {
                DB::query('UPDATE sales_leads SET full_name = ?, email = ?, phone = ?, phone_key = ?, notes = ?, updated_by = ? WHERE id = ?',
                    [$name, $email ?: null, $phone, SalesService::phoneKey($phone), $notes ?: null, $agent, (int) $l['id']]);
                SalesService::activity($request, (int) $l['id'], $agent, 'edited', 'Details updated', 'Changed ' . implode(', ', $changed) . ' (your lead record — the student account is managed by TST)');
            });
        }
        return self::present(self::find((int) $l['id']));
    }

    /**
     * Turns the agent's lead into a customer: the student it matches (email first, then phone) or
     * a new student account (StudentService, source "sales"). Runs inside the caller's transaction
     * with the lead locked. Returns the student id.
     */
    public static function convert(Request $request, int $agent, int $leadId, bool $quiet = false): int
    {
        $l = DB::first('SELECT * FROM sales_leads WHERE id = ? AND sales_agent_id = ? FOR UPDATE', [$leadId, $agent]);
        if (!$l) {
            throw HttpException::notFound('Lead not found.');
        }
        if ($l['student_id'] !== null) {
            if ($l['status'] !== 'converted') {
                DB::query("UPDATE sales_leads SET status = 'converted', funnel_stage = 3, lost_reason = NULL, lost_at = NULL, converted_at = COALESCE(converted_at, ?), updated_by = ? WHERE id = ?",
                    [DB::now(), $agent, $leadId]);
            }
            return (int) $l['student_id'];
        }
        $email = mb_strtolower(trim((string) $l['email']));
        $student = null;
        if ($email !== '') {
            $student = DB::first('SELECT id, student_code, status FROM students WHERE email = ? AND deleted_at IS NULL', [$email]);
        }
        if (!$student && $l['phone_key']) {
            $matches = DB::all("SELECT id, student_code, status FROM students WHERE deleted_at IS NULL AND phone IS NOT NULL
                                 AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', ''), 10) = ? LIMIT 2", [$l['phone_key']]);
            if (count($matches) > 1) {
                throw HttpException::validation(['email' => 'More than one student uses this phone number — add the customer\'s email so the right one is matched.'],
                    'More than one student uses this phone number — add their email.');
            }
            $student = $matches[0] ?? null;
        }
        $created = false;
        if (!$student) {
            if ($email === '') {
                throw HttpException::validation(['email' => 'Add the customer\'s email first — their student account needs one.'], 'Add the customer\'s email first — their student account needs one.');
            }
            $parts = explode(' ', trim((string) $l['full_name']), 2);
            $in = [
                'firstName' => $parts[0], 'lastName' => $parts[1] ?? '', 'email' => $email, 'phone' => (string) $l['phone'], 'altPhone' => '',
                'dateOfBirth' => '', 'gender' => '', 'nationalId' => '', 'nationality' => '', 'preferredContact' => 'phone',
                'address' => ['line1' => '', 'line2' => '', 'city' => '', 'province' => '', 'postalCode' => '', 'country' => ''],
                'username' => '', 'temporaryPassword' => '', 'status' => 'active', 'studentType' => 'individual', 'learnerNumber' => '',
                'groupId' => null, 'groupProvided' => false, 'enrollments' => [], 'notes' => '', 'photo' => null,
            ];
            $errors = StudentService::validate($in, null, true, false);
            if ($errors) {
                // Name / phone / email problems are reported on the lead's own fields.
                $map = ['firstName' => 'name', 'lastName' => 'name', 'email' => 'email', 'phone' => 'phone'];
                $out = [];
                foreach ($errors as $k => $msg) {
                    $out[$map[$k] ?? $k] = $k === 'lastName' ? 'Enter the customer\'s full name (first and last).' : $msg;
                }
                throw HttpException::validation($out, (string) array_values($out)[0]);
            }
            $sid = StudentService::insertStudent($request, $in, 'sales', null);
            $student = DB::first('SELECT id, student_code, status FROM students WHERE id = ?', [$sid]);
            $created = true;
        }
        if ($student['status'] === 'suspended') {
            throw HttpException::validation(['email' => "{$student['student_code']}'s account is suspended — contact TST."], 'This student\'s account is suspended.');
        }
        DB::query("UPDATE sales_leads SET student_id = ?, status = 'converted', funnel_stage = 3, lost_reason = NULL, lost_at = NULL, next_follow_up_at = NULL,
                          converted_at = ?, updated_by = ? WHERE id = ?", [(int) $student['id'], DB::now(), $agent, $leadId]);
        self::cancelFollowUps($leadId);
        if (!$quiet) {
            SalesService::activity($request, $leadId, $agent, 'converted', 'Converted to a customer', ($created ? 'New student ' : 'Matched student ') . $student['student_code']);
        }
        ActivityLogger::log($request, 'sales.lead_converted', 'Lead ' . SalesService::leadNumber($leadId) . ' converted — ' . ($created ? 'new student ' : 'existing student ') . $student['student_code'],
            $leadId, ['student' => $student['student_code'], 'matched' => !$created], null, 'sales_lead');
        return (int) $student['id'];
    }

    // ------------------------------------------------------------------ helpers

    /** @return array<string, mixed> the agent's lead (404 for anyone else's) */
    public static function own(int $agent, string $public, bool $lock = false): array
    {
        $id = SalesService::leadIdFrom($public) ?? 0;
        if ($lock && !DB::value('SELECT 1 FROM sales_leads WHERE id = ? AND sales_agent_id = ? AND deleted_at IS NULL FOR UPDATE', [$id, $agent])) {
            throw HttpException::notFound('That lead no longer exists.');
        }
        $l = DB::first(self::COLUMNS . ' WHERE l.id = ? AND l.sales_agent_id = ? AND l.deleted_at IS NULL', [$id, $agent]);
        if (!$l) {
            throw HttpException::notFound('That lead no longer exists.');
        }
        return $l;
    }

    /** @return array<string, mixed> */
    public static function find(int $id): array
    {
        return DB::first(self::COLUMNS . ' WHERE l.id = ?', [$id]) ?? throw HttpException::notFound('Lead not found.');
    }

    private static function rejectDuplicate(int $agent, ?string $phoneKey, ?int $exceptId): void
    {
        if ($phoneKey === null) {
            return;
        }
        $dup = DB::value("SELECT id FROM sales_leads WHERE sales_agent_id = ? AND phone_key = ? AND deleted_at IS NULL AND status NOT IN ('converted', 'lost') AND id <> ? LIMIT 1",
            [$agent, $phoneKey, $exceptId ?? 0]);
        if ($dup) {
            $msg = 'You already have an open lead with this number (' . SalesService::leadNumber((int) $dup) . ').';
            throw HttpException::validation(['phone' => $msg], $msg);
        }
    }

    /** Resolves a course from its id or exact title. @return array<string, mixed>|null */
    public static function course(mixed $v, bool $activeOnly = true): ?array
    {
        $v = is_scalar($v) ? trim((string) $v) : '';
        if ($v === '') {
            return null;
        }
        $c = ctype_digit($v) ? DB::first('SELECT * FROM courses WHERE id = ?', [(int) $v]) : DB::first('SELECT * FROM courses WHERE title = ? ORDER BY status = \'active\' DESC, id LIMIT 1', [$v]);
        return $c && (!$activeOnly || $c['status'] === 'active') ? $c : null;
    }

    /** @return array<string, mixed> validated lead fields */
    private static function readLead(Request $request, bool $creating, string $defaultSource = ''): array
    {
        $name = trim((string) preg_replace('/\s+/', ' ', $request->str('name')));
        $phone = trim($request->str('phone'));
        $email = mb_strtolower(trim($request->str('email')));
        $source = $request->str('source') ?: $defaultSource;
        $priority = $request->str('priority') ?: 'medium';
        $notes = trim($request->str('notes'));
        $course = self::course($request->input('courseId') ?? $request->input('course'));
        $errors = [];
        if (mb_strlen($name) < 3) {
            $errors['name'] = 'Enter the full name.';
        } elseif (mb_strlen($name) > 120) {
            $errors['name'] = 'Keep the name under 120 characters.';
        }
        if (!preg_match(self::PHONE, $phone)) {
            $errors['phone'] = 'Enter a mobile number like 0300 1234567.';
        }
        if (!$course) {
            $errors['course'] = 'Choose a course.';
        }
        if (!in_array($source, SalesService::SOURCES, true)) {
            $errors['source'] = 'Choose where the lead came from.';
        }
        if ($email !== '' && (!preg_match(self::EMAIL, $email) || mb_strlen($email) > 190)) {
            $errors['email'] = 'Enter a valid email, like name@example.com.';
        }
        if (!in_array($priority, SalesService::PRIORITIES, true)) {
            $errors['priority'] = 'Choose a priority.';
        }
        $raw = $request->input('expectedValue');
        $value = null;
        if ($raw !== null && $raw !== '') {
            if (!is_numeric($raw) || (float) $raw < 1000) {
                $errors['expectedValue'] = 'Enter at least PKR 1,000.';
            } elseif ((float) $raw > 1000000) {
                $errors['expectedValue'] = "That's more than any enrolment is worth — check it.";
            } else {
                $value = Money::of((string) round((float) $raw));
            }
        }
        if (mb_strlen($notes) > 500) {
            $errors['notes'] = 'Keep notes under 500 characters.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $price = $course['sale_price'] !== null && (float) $course['sale_price'] < (float) $course['price'] ? $course['sale_price'] : $course['price'];
        return [
            'name' => $name, 'phone' => $phone, 'phoneKey' => SalesService::phoneKey($phone), 'email' => $email ?: null, 'source' => $source,
            'priority' => $priority, 'notes' => $notes, 'courseId' => (int) $course['id'], 'courseTitle' => $course['title'],
            'expectedValue' => $value ?? Money::of((string) $price),
        ];
    }

    /** @param array<string, mixed> $l lead row from COLUMNS */
    public static function present(array $l): array
    {
        return [
            'id' => SalesService::leadNumber((int) $l['id']),
            'name' => $l['full_name'],
            'email' => $l['email'],
            'phone' => (string) $l['phone'],
            'course' => (string) ($l['course_title'] ?? ''),
            'courseId' => $l['course_id'] === null ? null : (string) $l['course_id'],
            'source' => in_array($l['source'], SalesService::SOURCES, true) ? $l['source'] : 'Other',
            'status' => $l['status'],
            'stage' => (int) $l['funnel_stage'],
            'priority' => $l['priority'],
            'expectedValue' => (float) $l['expected_value'],
            'notes' => (string) ($l['notes'] ?? ''),
            'lostReason' => $l['lost_reason'],
            'createdAt' => AuthService::iso($l['assigned_at'] ?? $l['created_at']),
            'lastContactAt' => AuthService::iso($l['last_contact_at']),
            'nextFollowUpAt' => AuthService::iso($l['next_follow_up_at']),
            'customerId' => $l['student_code'] ?? null,
        ];
    }
}
