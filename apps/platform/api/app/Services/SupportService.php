<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Middleware\PermissionMiddleware;

/**
 * Support requests. A learner, affiliate, sales agent or Admin sends a request and sees only their
 * own; staff with support.view work the inbox (requests sent by Admins reach only Super Admins)
 * and support.edit replies, changes the status or adds internal notes. Everything that happens to
 * a request is appended to `support_request_messages` (never updated or deleted). Internal notes
 * and staff names never reach the requester; message bodies never go into the activity log.
 */
final class SupportService
{
    public const STATUSES = ['open', 'in_progress', 'waiting', 'resolved'];
    private const LABELS = ['open' => 'Open', 'in_progress' => 'In progress', 'waiting' => 'Waiting for reply', 'resolved' => 'Resolved'];
    /** How the requester sees each status. */
    private const OWN_LABELS = ['open' => 'Open', 'in_progress' => 'In progress', 'waiting' => 'Waiting for your reply', 'resolved' => 'Resolved'];
    private const PORTAL_LABELS = ['student' => 'Learner', 'affiliate' => 'Affiliate', 'sales_agent' => 'Sales agent', 'admin' => 'Admin'];
    /** Files can be added to your own message for this long after sending it. */
    private const ATTACH_MINUTES = 30;

    public static function number(int $id): string
    {
        return sprintf('SUP-%06d', $id);
    }

    public static function idFrom(string $public): ?int
    {
        return preg_match('/^SUP-(\d{1,12})$/i', trim($public), $m) ? (int) $m[1] : null;
    }

    // ================================================================== requester

    /** POST /api/support/requests {subject, category, priority, message} */
    public static function create(Request $request): array
    {
        $portal = self::requesterPortal($request);
        $uid = $request->userId();
        $subject = preg_replace('/\s+/u', ' ', $request->str('subject')) ?? '';
        $category = $request->str('category');
        $priority = $request->str('priority') ?: 'normal';
        $message = self::text($request->input('message'));
        $errors = [];
        $len = mb_strlen($subject);
        if ($len < 5) {
            $errors['subject'] = 'Add a short subject (at least 5 characters).';
        } elseif ($len > 120) {
            $errors['subject'] = 'Keep the subject under 120 characters.';
        }
        if (!isset(HelpService::CATEGORIES[$portal][$category])) {
            $errors['category'] = 'Choose a category.';
        }
        if (!isset(HelpService::PRIORITIES[$priority])) {
            $errors['priority'] = 'Choose a priority.';
        }
        $mlen = mb_strlen($message);
        if ($mlen < 20) {
            $errors['message'] = 'Tell us a bit more — at least 20 characters.';
        } elseif ($mlen > 2000) {
            $errors['message'] = 'Keep the message under 2,000 characters.';
        }
        if ($errors) {
            throw HttpException::validation($errors);
        }
        $max = (int) Config::get('app.support.max_per_hour', 5);
        if ((int) DB::value('SELECT COUNT(*) FROM support_requests WHERE requester_user_id = ? AND created_at >= ?', [$uid, gmdate('Y-m-d H:i:s', time() - 3600)]) >= $max) {
            throw new HttpException(429, "You've sent {$max} requests in the last hour. Please wait a little, or add to an existing request.", null, 'too_many_requests');
        }
        $id = DB::transaction(function () use ($request, $uid, $portal, $subject, $category, $priority, $message): int {
            $now = DB::now();
            DB::query(
                'INSERT INTO support_requests (requester_user_id, requester_portal, category, priority, subject, status, last_requester_at, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, \'open\', ?, ?, ?)',
                [$uid, $portal, $category, $priority, $subject, $now, $now, $now],
            );
            $id = DB::lastId();
            self::append($id, $uid, 'requester', 'message', $message);
            ActivityLogger::log($request, 'support.requested', 'Sent support request ' . self::number($id), $id,
                ['portal' => $portal, 'category' => $category, 'priority' => $priority], null, 'support_request');
            return $id;
        });
        return self::ownDetail($request, self::number($id));
    }

    /** GET /api/support/requests?status=&page=&per_page= — the signed-in user's own requests. */
    public static function mine(Request $request): array
    {
        self::requesterPortal($request);
        $uid = $request->userId();
        $where = 'r.requester_user_id = ?';
        $params = [$uid];
        $status = (string) $request->query('status', '');
        if ($status === 'active') {
            $where .= " AND r.status <> 'resolved'";
        } elseif (in_array($status, self::STATUSES, true)) {
            $where .= ' AND r.status = ?';
            $params[] = $status;
        }
        [$page, $per] = self::paging($request, 20);
        $total = (int) DB::value("SELECT COUNT(*) FROM support_requests r WHERE {$where}", $params);
        $rows = DB::all(self::LIST_SQL . " WHERE {$where} ORDER BY r.updated_at DESC, r.id DESC LIMIT {$per} OFFSET " . (($page - 1) * $per), $params);
        $counts = DB::first("SELECT COUNT(*) AS total, SUM(status <> 'resolved') AS active, SUM(status = 'waiting') AS waiting FROM support_requests WHERE requester_user_id = ?", [$uid]) ?? [];
        return [
            'items' => array_map(static fn ($r) => self::summary($r, true), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'counts' => ['total' => (int) ($counts['total'] ?? 0), 'active' => (int) ($counts['active'] ?? 0), 'waiting' => (int) ($counts['waiting'] ?? 0)],
        ];
    }

    /** GET /api/support/requests/{id} — own request with its public thread (no internal notes). */
    public static function ownDetail(Request $request, string $public): array
    {
        $r = self::findOwn($request, $public);
        return [
            'request' => self::summary($r, true),
            'thread' => self::thread((int) $r['id'], false, $request->userId()),
            'canReply' => true,
            'canResolve' => $r['status'] !== 'resolved',
        ];
    }

    /** POST /api/support/requests/{id}/messages {message} — a follow-up; reopens a waiting / resolved request. */
    public static function followUp(Request $request, string $public): array
    {
        $r = self::findOwn($request, $public);
        $body = self::text($request->input('message'));
        if (mb_strlen($body) < 2) {
            throw HttpException::validation(['message' => 'Write a message.']);
        }
        if (mb_strlen($body) > 2000) {
            throw HttpException::validation(['message' => 'Keep the message under 2,000 characters.']);
        }
        $id = (int) $r['id'];
        DB::transaction(function () use ($request, $r, $id, $body): void {
            self::lock($id);
            $uid = $request->userId();
            self::append($id, $uid, 'requester', 'message', $body);
            $now = DB::now();
            $reopen = in_array($r['status'], ['waiting', 'resolved'], true);
            if ($reopen) {
                self::append($id, $uid, 'requester', 'status', null, $r['status'], 'open');
            }
            DB::query('UPDATE support_requests SET last_requester_at = ?, updated_at = ?' . ($reopen ? ", status = 'open', resolved_at = NULL" : '') . ' WHERE id = ?', [$now, $now, $id]);
            ActivityLogger::log($request, 'support.message_added', 'Added a message to support request ' . self::number($id), $id,
                $reopen ? ['from' => $r['status'], 'to' => 'open'] : null, null, 'support_request');
        });
        return self::ownDetail($request, $public);
    }

    /** POST /api/support/requests/{id}/resolve — the requester closes their own request. */
    public static function resolveOwn(Request $request, string $public): array
    {
        $r = self::findOwn($request, $public);
        if ($r['status'] === 'resolved') {
            throw HttpException::validation(['status' => 'This request is already resolved.'], 'This request is already resolved.');
        }
        self::changeStatus($request, $r, 'resolved', 'requester');
        return self::ownDetail($request, $public);
    }

    // ================================================================== staff inbox

    /** GET /api/support/inbox?status=&portal=&search=&page= — support.view. */
    public static function inbox(Request $request): array
    {
        [$scope, $params] = self::inboxScope($request);
        $where = $scope;
        $status = (string) $request->query('status', 'active');
        if ($status === 'active') {
            $where .= " AND r.status <> 'resolved'";
        } elseif (in_array($status, self::STATUSES, true)) {
            $where .= ' AND r.status = ?';
            $params[] = $status;
        }
        $portal = (string) $request->query('portal', '');
        if (isset(self::PORTAL_LABELS[$portal])) {
            $where .= ' AND r.requester_portal = ?';
            $params[] = $portal;
        }
        $q = trim((string) $request->query('search', ''));
        if ($q !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['r.subject LIKE ?', 'u.full_name LIKE ?', 'u.email LIKE ?'];
            array_push($params, $like, $like, $like);
            if (($id = self::idFrom($q)) !== null) {
                $parts[] = 'r.id = ?';
                $params[] = $id;
            }
            $where .= ' AND (' . implode(' OR ', $parts) . ')';
        }
        [$page, $per] = self::paging($request, 20);
        $total = (int) DB::value("SELECT COUNT(*) FROM support_requests r JOIN users u ON u.id = r.requester_user_id WHERE {$where}", $params);
        $rows = DB::all(self::LIST_SQL . " WHERE {$where} ORDER BY FIELD(r.status, 'open', 'in_progress', 'waiting', 'resolved'), r.updated_at DESC, r.id DESC LIMIT {$per} OFFSET " . (($page - 1) * $per), $params);
        [$scopeOnly, $scopeParams] = self::inboxScope($request);
        $c = DB::first(
            "SELECT COUNT(*) AS total, SUM(r.status = 'open') AS open, SUM(r.status = 'in_progress') AS in_progress,
                    SUM(r.status = 'waiting') AS waiting, SUM(r.status = 'resolved') AS resolved
               FROM support_requests r JOIN users u ON u.id = r.requester_user_id WHERE {$scopeOnly}",
            $scopeParams,
        ) ?? [];
        $int = static fn ($k) => (int) ($c[$k] ?? 0);
        return [
            'items' => array_map(static fn ($r) => self::summary($r, false), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'counts' => ['total' => $int('total'), 'open' => $int('open'), 'in_progress' => $int('in_progress'), 'waiting' => $int('waiting'),
                'resolved' => $int('resolved'), 'active' => $int('open') + $int('in_progress') + $int('waiting')],
            'canReply' => PermissionMiddleware::allows($request, 'support.edit'),
        ];
    }

    /** GET /api/support/inbox/{id} — the full thread, internal notes included (marked internal). */
    public static function inboxDetail(Request $request, string $public): array
    {
        $r = self::findInbox($request, $public);
        $canReply = PermissionMiddleware::allows($request, 'support.edit');
        return [
            'request' => self::summary($r, false),
            'requester' => [
                'name' => $r['requester_name'], 'email' => $r['requester_email'], 'portal' => $r['requester_portal'],
                'portalLabel' => self::PORTAL_LABELS[$r['requester_portal']] ?? $r['requester_portal'],
                'reference' => self::requesterReference((int) $r['requester_user_id'], $r['requester_portal']),
            ],
            'thread' => self::thread((int) $r['id'], true, $request->userId()),
            'canReply' => $canReply,
            'statuses' => array_map(static fn ($s) => ['value' => $s, 'label' => self::LABELS[$s]], self::STATUSES),
        ];
    }

    /** POST /api/support/inbox/{id}/reply {message, status?} — support.edit. Default status: waiting for the requester. */
    public static function reply(Request $request, string $public): array
    {
        $r = self::findInbox($request, $public);
        $body = self::text($request->input('message'));
        $to = $request->str('status') ?: 'waiting';
        $errors = [];
        if (mb_strlen($body) < 2) {
            $errors['message'] = 'Write a reply.';
        } elseif (mb_strlen($body) > 4000) {
            $errors['message'] = 'Keep the reply under 4,000 characters.';
        }
        if (!in_array($to, self::STATUSES, true)) {
            $errors['status'] = 'Choose a status.';
        }
        if ($errors) {
            throw HttpException::validation($errors);
        }
        $id = (int) $r['id'];
        DB::transaction(function () use ($request, $r, $id, $body, $to): void {
            self::lock($id);
            $uid = $request->userId();
            self::append($id, $uid, 'staff', 'message', $body);
            $now = DB::now();
            if ($to !== $r['status']) {
                self::append($id, $uid, 'staff', 'status', null, $r['status'], $to);
            }
            DB::query('UPDATE support_requests SET status = ?, last_staff_reply_at = ?, updated_at = ?, resolved_at = ? WHERE id = ?',
                [$to, $now, $now, $to === 'resolved' ? $now : null, $id]);
            ActivityLogger::log($request, 'support.replied', 'Replied to support request ' . self::number($id), $id,
                ['from' => $r['status'], 'to' => $to], null, 'support_request');
        });
        return self::inboxDetail($request, $public);
    }

    /** POST /api/support/inbox/{id}/notes {note} — support.edit. Internal: never shown to the requester. */
    public static function note(Request $request, string $public): array
    {
        $r = self::findInbox($request, $public);
        $body = self::text($request->input('note'));
        if (mb_strlen($body) < 2 || mb_strlen($body) > 2000) {
            throw HttpException::validation(['note' => mb_strlen($body) < 2 ? 'Write a note.' : 'Keep the note under 2,000 characters.']);
        }
        $id = (int) $r['id'];
        DB::transaction(function () use ($request, $id, $body): void {
            self::append($id, $request->userId(), 'staff', 'note', $body);
            ActivityLogger::log($request, 'support.note_added', 'Added an internal note to support request ' . self::number($id), $id, null, null, 'support_request');
        });
        return self::inboxDetail($request, $public);
    }

    /** POST /api/support/inbox/{id}/status {status} — support.edit. */
    public static function setStatus(Request $request, string $public): array
    {
        $r = self::findInbox($request, $public);
        $to = $request->str('status');
        if (!in_array($to, self::STATUSES, true)) {
            throw HttpException::validation(['status' => 'Choose a status.']);
        }
        if ($to === $r['status']) {
            throw HttpException::validation(['status' => 'The request already has this status.'], 'The request already has this status.');
        }
        self::changeStatus($request, $r, $to, 'staff');
        return self::inboxDetail($request, $public);
    }

    // ================================================================== attachments

    /**
     * POST /api/support/messages/{id}/attachments (multipart, field "file"). Only the message's
     * author, only on their own message (never an internal note), within 30 minutes of sending it.
     */
    public static function attach(Request $request, string $messageId): array
    {
        $m = ctype_digit($messageId) ? DB::first('SELECT * FROM support_request_messages WHERE id = ?', [(int) $messageId]) : null;
        if (!$m || (int) $m['author_user_id'] !== $request->userId() || $m['kind'] !== 'message') {
            throw HttpException::notFound('Message not found.');
        }
        // Still allowed to see the request (e.g. an Admin who lost support.view can't add to a staff reply).
        $r = DB::first('SELECT * FROM support_requests WHERE id = ?', [(int) $m['request_id']]);
        if ($m['author_side'] === 'requester' ? (int) $r['requester_user_id'] !== $request->userId() : !self::canSeeInbox($request, $r)) {
            throw HttpException::notFound('Message not found.');
        }
        if (strtotime($m['created_at'] . ' UTC') < time() - self::ATTACH_MINUTES * 60) {
            throw HttpException::validation(['file' => 'Files can only be added right after sending a message.']);
        }
        $rules = HelpService::attachmentRules();
        if ((int) DB::value('SELECT COUNT(*) FROM support_attachments WHERE message_id = ?', [(int) $m['id']]) >= $rules['maxFiles']) {
            throw HttpException::validation(['file' => "Attach up to {$rules['maxFiles']} files."]);
        }
        $f = $_FILES['file'] ?? null;
        if (!is_array($f) || !is_string($f['tmp_name'] ?? null) || ($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
            $tooBig = in_array($f['error'] ?? null, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true);
            throw HttpException::validation(['file' => $tooBig ? 'That file is too large.' : 'Choose a file to attach.']);
        }
        $name = self::cleanName((string) $f['name']);
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $size = (int) filesize($f['tmp_name']);
        if (!isset(HelpService::FILE_TYPES[$ext])) {
            throw HttpException::validation(['file' => 'Attach an image (PNG, JPG, WebP), PDF, text, CSV, Word or Excel file.']);
        }
        if ($size < 1 || $size > $rules['maxBytes']) {
            throw HttpException::validation(['file' => $size < 1 ? 'That file is empty.' : 'Files can be up to ' . round($rules['maxBytes'] / 1048576, 1) . ' MB.']);
        }
        // The type is taken from the contents, and must match the extension.
        $mime = (string) (new \finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
        if (!in_array($mime, HelpService::FILE_TYPES[$ext], true)) {
            throw HttpException::validation(['file' => "That file isn't a real .{$ext} file."]);
        }
        $dir = (string) Config::get('app.uploads.support');
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            throw new \RuntimeException('Support upload directory is not writable.');
        }
        $stored = bin2hex(random_bytes(16)) . '.' . $ext;
        if (!move_uploaded_file($f['tmp_name'], $dir . '/' . $stored)) {
            throw new \RuntimeException('Could not save the attachment.');
        }
        $canonical = in_array($mime, ['application/zip', 'text/plain'], true) && $ext !== 'txt' ? HelpService::FILE_TYPES[$ext][0] : $mime;
        DB::query(
            'INSERT INTO support_attachments (request_id, message_id, uploaded_by, original_name, stored_name, mime, size_bytes, sha256, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [(int) $m['request_id'], (int) $m['id'], $request->userId(), $name, $stored, $canonical, $size, hash_file('sha256', $dir . '/' . $stored), DB::now()],
        );
        return self::attachment(DB::first('SELECT * FROM support_attachments WHERE id = ?', [DB::lastId()]));
    }

    /** GET /api/support/attachments/{id} — the requester (public messages only) or inbox staff. */
    public static function download(Request $request, string $public): void
    {
        $id = preg_match('/^ATT-(\d{1,12})$/i', $public, $mm) ? (int) $mm[1] : 0;
        $a = $id ? DB::first(
            'SELECT a.*, m.kind, r.requester_user_id, r.requester_portal FROM support_attachments a
               JOIN support_request_messages m ON m.id = a.message_id JOIN support_requests r ON r.id = a.request_id WHERE a.id = ?',
            [$id],
        ) : null;
        $own = $a && (int) $a['requester_user_id'] === $request->userId() && $a['kind'] === 'message';
        if (!$a || (!$own && !self::canSeeInbox($request, $a))) {
            throw HttpException::notFound('File not found.');
        }
        $path = (string) Config::get('app.uploads.support') . '/' . $a['stored_name'];
        if (!preg_match('/^[a-f0-9]{32}\.[a-z]{3,4}$/', $a['stored_name']) || !is_file($path)) {
            throw HttpException::notFound('File not found.');
        }
        http_response_code(200);
        header('Content-Type: ' . $a['mime']);
        header('Content-Length: ' . filesize($path));
        header('Content-Disposition: attachment; filename="' . str_replace(['"', "\r", "\n", '\\'], '', $a['original_name']) . '"');
        header('Cache-Control: private, no-store');
        header('X-Content-Type-Options: nosniff');
        header("Content-Security-Policy: default-src 'none'; sandbox");
        header('Access-Control-Expose-Headers: Content-Disposition');
        readfile($path);
        exit;
    }

    // ================================================================== internals

    private const LIST_SQL = "SELECT r.*, u.full_name AS requester_name, u.email AS requester_email,
               (SELECT COUNT(*) FROM support_request_messages m WHERE m.request_id = r.id AND m.kind = 'message') AS message_count,
               (SELECT COUNT(*) FROM support_attachments a JOIN support_request_messages am ON am.id = a.message_id
                 WHERE a.request_id = r.id AND am.kind = 'message') AS attachment_count,
               (SELECT m2.body FROM support_request_messages m2 WHERE m2.request_id = r.id AND m2.kind = 'message' AND m2.author_side = 'staff'
                 ORDER BY m2.id DESC LIMIT 1) AS last_staff_reply
          FROM support_requests r JOIN users u ON u.id = r.requester_user_id";

    /** The portal a requester belongs to; Super Admins answer requests and can't send them. */
    private static function requesterPortal(Request $request): string
    {
        $portal = HelpService::portal($request);
        if ($portal === 'super_admin') {
            throw HttpException::forbidden('Super Admins answer support requests from the Support inbox.');
        }
        return $portal;
    }

    /** @return array{0: string, 1: list<mixed>} SQL + params limiting the inbox to what this user may see. */
    private static function inboxScope(Request $request): array
    {
        PermissionMiddleware::authorize($request, 'support.view');
        if (HelpService::portal($request) === 'super_admin') {
            return ['1 = 1', []];
        }
        // Admin-sent requests go to the Super Admin; nobody works their own request.
        return ["r.requester_portal <> 'admin' AND r.requester_user_id <> ?", [$request->userId()]];
    }

    private static function canSeeInbox(Request $request, array $r): bool
    {
        if (!PermissionMiddleware::allows($request, 'support.view')) {
            return false;
        }
        return HelpService::portal($request) === 'super_admin'
            || ($r['requester_portal'] !== 'admin' && (int) $r['requester_user_id'] !== $request->userId());
    }

    private static function findOwn(Request $request, string $public): array
    {
        self::requesterPortal($request);
        $id = self::idFrom($public);
        $r = $id ? DB::first(self::LIST_SQL . ' WHERE r.id = ?', [$id]) : null;
        // Someone else's request looks exactly like a missing one.
        if (!$r || (int) $r['requester_user_id'] !== $request->userId()) {
            throw HttpException::notFound('Support request not found.');
        }
        return $r;
    }

    private static function findInbox(Request $request, string $public): array
    {
        PermissionMiddleware::authorize($request, 'support.view');
        $id = self::idFrom($public);
        $r = $id ? DB::first(self::LIST_SQL . ' WHERE r.id = ?', [$id]) : null;
        if (!$r || !self::canSeeInbox($request, $r)) {
            throw HttpException::notFound('Support request not found.');
        }
        return $r;
    }

    private static function changeStatus(Request $request, array $r, string $to, string $side): void
    {
        $id = (int) $r['id'];
        DB::transaction(function () use ($request, $r, $id, $to, $side): void {
            self::lock($id);
            $now = DB::now();
            self::append($id, $request->userId(), $side, 'status', null, $r['status'], $to);
            DB::query('UPDATE support_requests SET status = ?, updated_at = ?, resolved_at = ? WHERE id = ?', [$to, $now, $to === 'resolved' ? $now : null, $id]);
            ActivityLogger::log($request, 'support.status_changed',
                'Support request ' . self::number($id) . ': ' . self::LABELS[$r['status']] . ' → ' . self::LABELS[$to], $id,
                ['from' => $r['status'], 'to' => $to, 'by' => $side], null, 'support_request');
        });
    }

    private static function lock(int $id): void
    {
        DB::first('SELECT id FROM support_requests WHERE id = ? FOR UPDATE', [$id]);
    }

    /** Append-only history. */
    private static function append(int $requestId, int $userId, string $side, string $kind, ?string $body, ?string $from = null, ?string $to = null): int
    {
        DB::query(
            'INSERT INTO support_request_messages (request_id, author_user_id, author_side, kind, body, from_status, to_status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [$requestId, $userId, $side, $kind, $body, $from, $to, DB::now()],
        );
        return DB::lastId();
    }

    /** @param bool $staff staff view: author names and internal notes */
    private static function thread(int $requestId, bool $staff, int $viewer): array
    {
        $rows = DB::all(
            'SELECT m.*, u.full_name FROM support_request_messages m JOIN users u ON u.id = m.author_user_id
              WHERE m.request_id = ?' . ($staff ? '' : " AND m.kind <> 'note'") . ' ORDER BY m.id',
            [$requestId],
        );
        $files = [];
        foreach (DB::all('SELECT * FROM support_attachments WHERE request_id = ? ORDER BY id', [$requestId]) as $a) {
            $files[(int) $a['message_id']][] = self::attachment($a);
        }
        return array_map(static function ($m) use ($staff, $viewer, $files) {
            $mine = (int) $m['author_user_id'] === $viewer;
            $author = match (true) {
                $mine => 'You',
                $m['author_side'] === 'staff' => $staff ? $m['full_name'] : 'TST Support',
                default => $m['full_name'],
            };
            return [
                'id' => (int) $m['id'],
                'kind' => $m['kind'],
                'side' => $m['author_side'],
                'internal' => $m['kind'] === 'note',
                'author' => $author,
                'mine' => $mine,
                'body' => $m['body'],
                'from' => $m['from_status'], 'to' => $m['to_status'],
                'statusText' => $m['kind'] === 'status' ? self::statusText($m, $staff) : null,
                'attachments' => $files[(int) $m['id']] ?? [],
                'at' => AuthService::iso($m['created_at']),
            ];
        }, $rows);
    }

    private static function statusText(array $m, bool $staff): string
    {
        $labels = $staff ? self::LABELS : self::OWN_LABELS;
        return match (true) {
            $m['to_status'] === 'resolved' => 'Marked as resolved',
            $m['to_status'] === 'open' && $m['author_side'] === 'requester' => 'Reopened',
            default => 'Status changed to ' . ($labels[$m['to_status']] ?? $m['to_status']),
        };
    }

    private static function summary(array $r, bool $own): array
    {
        $portal = $r['requester_portal'];
        $last = $r['last_staff_reply'] ?? null;
        $out = [
            'id' => self::number((int) $r['id']),
            'subject' => $r['subject'],
            'category' => $r['category'],
            'categoryLabel' => HelpService::CATEGORIES[$portal][$r['category']] ?? $r['category'],
            'priority' => $r['priority'],
            'priorityLabel' => HelpService::PRIORITIES[$r['priority']][0] ?? $r['priority'],
            'status' => $r['status'],
            'statusLabel' => ($own ? self::OWN_LABELS : self::LABELS)[$r['status']],
            'messages' => (int) ($r['message_count'] ?? 0),
            'attachments' => (int) ($r['attachment_count'] ?? 0),
            'lastReply' => $last !== null ? mb_substr((string) $last, 0, 200) : null,
            'lastReplyAt' => AuthService::iso($r['last_staff_reply_at']),
            'createdAt' => AuthService::iso($r['created_at']),
            'updatedAt' => AuthService::iso($r['updated_at']),
            'resolvedAt' => AuthService::iso($r['resolved_at']),
        ];
        if (!$own) {
            // Staff only: who sent it and when they last wrote.
            $out['requester'] = ['name' => $r['requester_name'], 'portal' => $r['requester_portal'], 'portalLabel' => self::PORTAL_LABELS[$r['requester_portal']] ?? $r['requester_portal']];
            $out['lastRequesterAt'] = AuthService::iso($r['last_requester_at']);
        }
        return $out;
    }

    /** Where staff can look the requester up (learner number / partner code / agent code), if any. */
    private static function requesterReference(int $userId, string $portal): ?array
    {
        return match ($portal) {
            'student' => ($c = DB::value('SELECT student_code FROM students WHERE user_id = ?', [$userId])) ? ['type' => 'student', 'id' => (string) $c] : null,
            'affiliate' => ($a = DB::value('SELECT id FROM affiliates WHERE user_id = ?', [$userId])) ? ['type' => 'affiliate', 'id' => AffiliateService::number((int) $a)] : null,
            default => null,
        };
    }

    private static function attachment(array $a): array
    {
        return [
            'id' => sprintf('ATT-%06d', (int) $a['id']),
            'name' => $a['original_name'],
            'size' => (int) $a['size_bytes'],
            'type' => $a['mime'],
        ];
    }

    private static function cleanName(string $name): string
    {
        $name = basename(str_replace('\\', '/', $name));
        $name = preg_replace('/[^\p{L}\p{N} ._()\-]+/u', '_', $name) ?? 'file';
        $name = trim($name, ' .');
        return mb_substr($name !== '' ? $name : 'file', -160);
    }

    private static function text(mixed $v): string
    {
        return is_string($v) ? trim(str_replace("\r\n", "\n", $v)) : '';
    }

    /** @return array{0: int, 1: int} */
    private static function paging(Request $request, int $default): array
    {
        $page = max(1, (int) ($request->query('page') ?? 1));
        $per = min(100, max(1, (int) ($request->query('per_page') ?? $default)));
        return [$page, $per];
    }
}
