<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Middleware\PermissionMiddleware as Permissions;

final class AnnouncementService
{
    public static function listing(Request $request): array
    {
        $manage = $request->query('manage') === '1';
        if ($manage) Permissions::authorize($request, 'announcements.view');
        $page = max(1, (int) $request->query('page', '1'));
        $search = mb_substr(trim($request->query('search', '') ?? ''), 0, 160);
        $where = ['1=1'];
        $params = [];
        if (!$manage) {
            $portal = (string) ($request->user['role_portal'] ?? '');
            $where[] = "status = 'published' AND (audience = 'all' OR audience = ?)";
            $params[] = $portal === 'super_admin' ? 'admin' : $portal;
        }
        if ($search !== '') {
            $where[] = '(title LIKE ? OR body LIKE ?)';
            $params[] = '%' . $search . '%';
            $params[] = '%' . $search . '%';
        }
        $sql = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM announcements WHERE {$sql}", $params);
        $page = min($page, max(1, (int) ceil($total / 20)));
        $rows = DB::all("SELECT * FROM announcements WHERE {$sql} ORDER BY COALESCE(published_at,created_at) DESC,id DESC LIMIT 20 OFFSET " . (($page - 1) * 20), $params);
        return ['items' => array_map(self::present(...), $rows), 'total' => $total, 'page' => $page, 'totalPages' => max(1, (int) ceil($total / 20)),
            'canCreate' => $manage && Permissions::allows($request, 'announcements.create'),
            'canEdit' => $manage && Permissions::allows($request, 'announcements.edit')];
    }

    public static function save(Request $request, ?string $id = null): array
    {
        Permissions::authorize($request, $id === null ? 'announcements.create' : 'announcements.edit');
        $title = trim($request->str('title'));
        $body = trim($request->str('body'));
        $audience = $request->str('audience');
        $status = $request->str('status');
        $errors = [];
        if ($title === '' || mb_strlen($title) > 160) $errors['title'] = 'Enter a title of 1–160 characters.';
        if ($body === '' || mb_strlen($body) > 10000) $errors['body'] = 'Enter a message of 1–10,000 characters.';
        if (!in_array($audience, ['all','admin','sales_agent','affiliate','student'], true)) $errors['audience'] = 'Choose a supported audience.';
        if (!in_array($status, ['draft','published','archived'], true)) $errors['status'] = 'Choose a supported status.';
        if ($errors) throw HttpException::validation($errors);
        if ($id !== null && !ctype_digit($id)) throw HttpException::notFound('Announcement not found.');
        return DB::transaction(function () use ($request, $id, $title, $body, $audience, $status): array {
            $now = DB::now();
            if ($id === null) {
                DB::query('INSERT INTO announcements (title,body,audience,status,created_by,updated_by,published_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
                    [$title,$body,$audience,$status,$request->userId(),$request->userId(),$status === 'published' ? $now : null,$now,$now]);
                $key = DB::lastId();
            } else {
                $old = DB::first('SELECT * FROM announcements WHERE id=? FOR UPDATE', [(int) $id]);
                if (!$old) throw HttpException::notFound('Announcement not found.');
                $key = (int) $id;
                DB::query('UPDATE announcements SET title=?,body=?,audience=?,status=?,updated_by=?,published_at=?,updated_at=? WHERE id=?',
                    [$title,$body,$audience,$status,$request->userId(),$old['published_at'] ?? ($status === 'published' ? $now : null),$now,$key]);
            }
            ActivityLogger::log($request, $id === null ? 'announcements.created' : 'announcements.updated', 'Saved announcement publication settings', $key,
                ['audience' => $audience, 'status' => $status], null, 'announcement');
            return self::present(DB::first('SELECT * FROM announcements WHERE id=?', [$key]));
        });
    }

    private static function present(array $row): array
    {
        return ['id' => (string) $row['id'], 'title' => $row['title'], 'body' => $row['body'], 'audience' => $row['audience'], 'status' => $row['status'],
            'publishedAt' => AuthService::iso($row['published_at']), 'updatedAt' => AuthService::iso($row['updated_at'])];
    }
}
