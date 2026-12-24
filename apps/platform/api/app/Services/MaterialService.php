<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Middleware\PermissionMiddleware as Permissions;
use App\Responses\ApiResponse;

/** Files are immutable attachments, never inline or executable; archive withdraws affiliate access. */
final class MaterialService
{
    private const TYPES = ['image/jpeg'=>'jpg', 'image/png'=>'png', 'image/webp'=>'webp', 'application/pdf'=>'pdf'];
    public const MAX_BYTES = 3145728;

    public static function listing(Request $request): array
    {
        $manage = $request->query('manage') === '1';
        self::authorizeRead($request, $manage);
        $where = $manage ? '1=1' : "status='published'";
        $params = [];
        $search = mb_substr(trim($request->query('search','') ?? ''),0,160);
        if ($search !== '') { $where .= ' AND (title LIKE ? OR description LIKE ?)'; $params = ['%'.$search.'%', '%'.$search.'%']; }
        $total = (int) DB::value("SELECT COUNT(*) FROM marketing_materials WHERE {$where}",$params);
        $pages = max(1,(int) ceil($total/20));
        $page = min($pages,max(1,(int) $request->query('page','1')));
        $rows = DB::all("SELECT * FROM marketing_materials WHERE {$where} ORDER BY id DESC LIMIT 20 OFFSET ".(($page-1)*20),$params);
        return ['items'=>array_map(self::present(...),$rows),'total'=>$total,'page'=>$page,'totalPages'=>$pages,
            'canCreate'=>$manage && Permissions::allows($request,'materials.create'), 'canEdit'=>$manage && Permissions::allows($request,'materials.edit')];
    }

    public static function save(Request $request, ?string $id = null): array
    {
        Permissions::authorize($request,$id === null ? 'materials.create' : 'materials.edit');
        $title = trim($request->str('title'));
        $description = trim($request->str('description'));
        $status = $request->str('status');
        $errors = [];
        if ($title === '' || mb_strlen($title)>160) $errors['title']='Enter a title of 1–160 characters.';
        if (mb_strlen($description)>4000) $errors['description']='Keep the description under 4,000 characters.';
        if (!in_array($status,['draft','published','archived'],true)) $errors['status']='Choose a publication status.';
        if ($errors) throw HttpException::validation($errors);
        if ($id !== null && !ctype_digit($id)) throw HttpException::notFound('Material not found.');
        // Every upload creates a new immutable asset. Editing never replaces or deletes existing bytes.
        $file = $id === null ? self::decode($request->str('file')) : null;
        $newPath = null;
        $name = null;
        try {
            if ($file !== null) {
                $dir = self::directory();
                $name = bin2hex(random_bytes(16)).'.'.self::TYPES[$file['mime']];
                $newPath = $dir.'/'.$name;
                $handle = fopen($newPath,'xb');
                if ($handle === false) throw new \RuntimeException('Could not create marketing asset.');
                try { if (fwrite($handle,$file['bytes']) !== strlen($file['bytes'])) throw new \RuntimeException('Could not save marketing asset.'); }
                finally { fclose($handle); }
            }
            return DB::transaction(function () use ($request,$id,$title,$description,$status,$file,$name): array {
                $now = DB::now();
                if ($id === null) {
                    DB::query('INSERT INTO marketing_materials (title,description,status,stored_name,mime,size_bytes,sha256,created_by,updated_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                        [$title,$description,$status,$name,$file['mime'],strlen($file['bytes']),hash('sha256',$file['bytes']),$request->userId(),$request->userId(),$now,$now]);
                    $key = DB::lastId();
                } else {
                    $row = DB::first('SELECT id FROM marketing_materials WHERE id=? FOR UPDATE',[(int)$id]);
                    if (!$row) throw HttpException::notFound('Material not found.');
                    $key = (int)$id;
                    DB::query('UPDATE marketing_materials SET title=?,description=?,status=?,updated_by=?,updated_at=? WHERE id=?',[$title,$description,$status,$request->userId(),$now,$key]);
                }
                ActivityLogger::log($request,$id === null ? 'materials.created' : 'materials.updated','Saved marketing material publication settings',$key,['status'=>$status],null,'material');
                return self::present(DB::first('SELECT * FROM marketing_materials WHERE id=?',[$key]));
            });
        } catch (\Throwable $error) {
            // Only the exact newly created file is removed on failed creation; existing assets are retained.
            if ($newPath !== null && is_file($newPath)) unlink($newPath);
            throw $error;
        }
    }

    public static function download(Request $request, string $id): never
    {
        $manage = $request->query('manage') === '1';
        self::authorizeRead($request,$manage);
        $row = ctype_digit($id) ? DB::first('SELECT * FROM marketing_materials WHERE id=?',[(int)$id]) : null;
        if (!$row || (!$manage && $row['status'] !== 'published')) throw HttpException::notFound('Material not found.');
        if (!preg_match('/^[a-f0-9]{32}\.(jpg|png|webp|pdf)$/',$row['stored_name'])) throw HttpException::notFound('Material file unavailable.');
        $path = self::directory().'/'.$row['stored_name'];
        $bytes = is_file($path) ? file_get_contents($path) : false;
        if ($bytes === false || strlen($bytes) !== (int)$row['size_bytes'] || !hash_equals($row['sha256'],hash('sha256',$bytes))) {
            throw new HttpException(503,'The material file could not be verified. Contact support.',null,'material_file_unavailable');
        }
        header("Content-Security-Policy: default-src 'none'; sandbox");
        ApiResponse::file($bytes,'marketing-material-'.$row['id'].'.'.self::TYPES[$row['mime']],$row['mime']);
    }

    /** Content validation, not a malware-scanning claim. PDF assets are download-only. */
    public static function decode(string $data): array
    {
        if (!preg_match('#^data:(image/(?:jpeg|png|webp)|application/pdf);base64,([A-Za-z0-9+/=]+)$#',$data,$m)) {
            throw HttpException::validation(['file'=>'Upload a JPG, PNG, WebP or PDF file under 3 MB.']);
        }
        if (strlen($m[2])>4*1024*1024) throw HttpException::validation(['file'=>'Choose a file under 3 MB.']);
        $bytes = base64_decode($m[2],true);
        if ($bytes === false || $bytes === '' || strlen($bytes)>self::MAX_BYTES) throw HttpException::validation(['file'=>'Choose a nonempty file under 3 MB.']);
        $mime = (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
        if ($mime !== $m[1] || !isset(self::TYPES[$mime])) throw HttpException::validation(['file'=>'The file contents do not match its supported type.']);
        if ($mime === 'application/pdf') {
            if (!str_starts_with($bytes,'%PDF-')) throw HttpException::validation(['file'=>'Choose a valid PDF.']);
        } else {
            $info = @getimagesizefromstring($bytes);
            if (($info['mime'] ?? '') !== $mime || ($info[0] ?? 0)<1 || ($info[1] ?? 0)<1 || $info[0]*$info[1]>40000000) throw HttpException::validation(['file'=>'Choose a valid image under 40 megapixels.']);
        }
        return ['mime'=>$mime,'bytes'=>$bytes];
    }

    private static function directory(): string
    {
        $dir = API_ROOT.'/storage/materials';
        if (!is_dir($dir) && !mkdir($dir,0775,true) && !is_dir($dir)) throw new \RuntimeException('Material storage is unavailable.');
        $expected = str_replace('\\','/',realpath(API_ROOT.'/storage')).'/materials';
        $resolved = str_replace('\\','/',(string)realpath($dir));
        if (strcasecmp($expected,$resolved)!==0) throw new \RuntimeException('Unexpected material storage path.');
        return $resolved;
    }

    private static function authorizeRead(Request $request, bool $manage): void
    {
        if ($manage) Permissions::authorize($request,'materials.view');
        elseif (($request->user['role_slug'] ?? '') !== 'affiliate') throw HttpException::forbidden('Marketing materials are available in the affiliate portal.');
    }

    private static function present(array $row): array
    {
        return ['id'=>(string)$row['id'],'title'=>$row['title'],'description'=>$row['description'],'status'=>$row['status'],'mime'=>$row['mime'],
            'sizeBytes'=>(int)$row['size_bytes'],'sha256'=>$row['sha256'],'updatedAt'=>AuthService::iso($row['updated_at'])];
    }
}
