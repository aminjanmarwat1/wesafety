<?php
declare(strict_types=1);
namespace App\Services\Mail;

use App\Core\Database as DB;
use App\Services\NotificationService;
use App\Helpers\Str;
use DateTimeImmutable;
use DateTimeZone;

/** Durable optional-mail events; bounded transactional producer, never SMTP. */
final class NotificationEmailSchedule
{
    /** null preserves the existing immediate queue path. */
    public static function capture(string $key,string $template,int $userId,array $params): ?bool
    {
        $preference = $params['_emailPreference'] ?? null;
        if (!is_array($preference) || !empty($params['_scheduleProduced'])) return null;
        $portal = (string)($preference['portal'] ?? '');
        $p = NotificationService::preferencesFor($userId,$portal);
        if (NotificationSchedulePolicy::frequency($p)==='off' && (($p['schedulingVersion'] ?? null)!==1 || empty($p['quietHours']))) return null;
        if (!self::eligible($userId,$preference)) return false;
        $now=new DateTimeImmutable(DB::now(),new DateTimeZone('UTC'));
        $due=NotificationSchedulePolicy::nextDigestAfter($p,$now) ?? NotificationSchedulePolicy::quietEnd($p,$now) ?? $now;
        return DB::query("INSERT IGNORE INTO notification_email_events (uuid,event_key,user_id,template,params,status,next_attempt_at,created_at) VALUES (?,?,?,?,?,'pending',?,?)",
            [Str::uuid(),$key,$userId,$template,json_encode($params,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE),$due->format('Y-m-d H:i:s'),DB::now()])->rowCount()>0;
    }

    /** Current account and per-category preference; role changes cannot inherit old portal opt-ins. */
    public static function eligible(int $userId,array $preference,int $eventId=0,int $mailId=0): bool
    {
        $u = DB::first('SELECT u.status,u.deleted_at,r.slug AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?',[$userId]);
        if (!$u || $u['status']!=='active' || $u['deleted_at']!==null) return false;
        $portal = (string)($preference['portal'] ?? '');
        if ($portal !== $u['role'] && !($portal==='admin' && $u['role']==='super_admin')) return false;
        // Stage 1.3.11: an enquiry email only while the recipient still handles that enquiry or lead.
        if (!\App\Services\Enquiries\EnquiryNotifications::entitled($userId,$preference)) return false;
        $category=(string)($preference['category'] ?? 'system');
        $p=NotificationService::preferencesFor($userId,$portal);
        if (!empty($preference['personalEscalation']) && empty($p['escalations'])) return false;
        foreach (array_merge(['*',$category],!empty($preference['personalEscalation']) ? ['personalEscalation'] : []) as $key) {
            $cutoff=$p['emailSuppression'][$key] ?? [];
            if (($eventId>0 && $eventId<=(int)($cutoff['eventId'] ?? 0)) || ($mailId>0 && $mailId<=(int)($cutoff['mailId'] ?? 0))) return false;
        }
        return EmailNotifier::wantsEmail($userId,$portal,$category);
    }

    public static function produce(int $limit=50,bool $dryRun=false,?DateTimeImmutable $clock=null): array
    {
        if (DB::connection()->inTransaction()) throw new \LogicException('The schedule producer requires its own transactions.');
        $limit=max(1,min(200,$limit));
        $now=($clock ?? new DateTimeImmutable('now',new DateTimeZone('UTC')))->setTimezone(new DateTimeZone('UTC'));
        $out=['users'=>0,'queued'=>0,'suppressed'=>0,'deferred'=>0,'truncated'=>false,'disabled'=>false,'dryRun'=>$dryRun];
        if (!MailSettingsService::notificationEmails()) { $out['disabled']=true; return $out; }
        // Payloads expire seven days after becoming due, so a late run still sends a weekly event captured just
        // after the previous cutoff; fifteen days after capture (week + quiet hours + grace) is the hard bound.
        // MariaDB applies SET left to right: the reason must read the status before it changes.
        if (!$dryRun) DB::query("UPDATE notification_email_events SET reason=CASE WHEN status='pending' THEN 'retention' ELSE reason END,status=CASE WHEN status='pending' THEN 'suppressed' ELSE status END,params=NULL WHERE params IS NOT NULL AND (next_attempt_at<? OR created_at<?)",[$now->modify('-7 days')->format('Y-m-d H:i:s'),$now->modify('-15 days')->format('Y-m-d H:i:s')]);
        $users=DB::all("SELECT DISTINCT user_id FROM notification_email_events WHERE status='pending' AND next_attempt_at<=? ORDER BY user_id LIMIT ".($limit+1),[$now->format('Y-m-d H:i:s')]);
        $out['truncated']=count($users)>$limit;
        foreach(array_slice($users,0,$limit) as $entry) {
            $uid=(int)$entry['user_id'];
            $result=DB::transaction(static function() use($uid,$now,$dryRun): array {
                // A stable per-user lock excludes two producers; no SMTP or external calls here.
                $user=DB::first('SELECT id,email,full_name FROM users WHERE id=? FOR UPDATE',[$uid]);
                $rows=DB::all("SELECT * FROM notification_email_events WHERE user_id=? AND status='pending' AND next_attempt_at<=? ORDER BY id LIMIT 51 FOR UPDATE",[$uid,$now->format('Y-m-d H:i:s')]);
                $result=['queued'=>0,'suppressed'=>0,'deferred'=>0,'truncated'=>count($rows)>50];
                $digest=[];
                foreach(array_slice($rows,0,50) as $row) {
                    $params=json_decode((string)$row['params'],true,512,JSON_THROW_ON_ERROR);
                    $preference=$params['_emailPreference'];
                    if (!$user || !self::eligible($uid,$preference,(int)$row['id'])) {
                        if (!$dryRun) self::finish((int)$row['id'],'suppressed','preferences');
                        $result['suppressed']++; continue;
                    }
                    $p=NotificationService::preferencesFor($uid,(string)$preference['portal']);
                    $quietEnd=NotificationSchedulePolicy::quietEnd($p,$now);
                    if ($quietEnd!==null) {
                        if (!$dryRun) self::defer((int)$row['id'],$quietEnd);
                        $result['deferred']++; continue;
                    }
                    $cutoff=NotificationSchedulePolicy::cutoff($p,$now);
                    if ($cutoff!==null) {
                        if ($row['created_at'] >= $cutoff->format('Y-m-d H:i:s')) {
                            if (!$dryRun) self::defer((int)$row['id'],NotificationSchedulePolicy::nextDigestAfter($p,$now));
                            $result['deferred']++; continue;
                        }
                        $digest[]=['row'=>$row,'params'=>$params];
                        continue;
                    }
                    if (!$dryRun) {
                        // Original event key is retained so preference changes cannot enqueue a second copy.
                        if (!self::enqueue($row['event_key'],$row['template'],$uid,$user['email'],$params+['_scheduleProduced'=>true])) {
                            self::defer((int)$row['id'],$now->modify('+1 minute'));
                            $result['deferred']++; continue;
                        }
                        self::finish((int)$row['id'],'queued',null);
                    }
                    $result['queued']++;
                }
                if ($digest) {
                    $ids=array_column(array_column($digest,'row'),'id');
                    $items=array_map(static fn(array $event): array => [
                        'title'=>mb_substr((string)($event['params']['title'] ?? $event['params']['subject'] ?? 'Notification'),0,200),
                        'body'=>mb_substr((string)($event['params']['body'] ?? ''),0,500),
                        'preference'=>$event['params']['_emailPreference'],
                    ],$digest);
                    if (!$dryRun) {
                        if (self::enqueue('digest:'.$uid.':'.hash('sha256',implode(',',$ids)),'notification_digest',$uid,$user['email'],[
                            'firstName'=>explode(' ',$user['full_name'])[0],'items'=>$items,'_scheduleProduced'=>true])) {
                            foreach($ids as $id) self::finish((int)$id,'queued',null);
                        } else {
                            foreach($ids as $id) self::defer((int)$id,$now->modify('+1 minute'));
                            $result['deferred']+=count($ids);
                            return $result;
                        }
                    }
                    $result['queued']++;
                }
                return $result;
            });
            $out['users']++;
            foreach(['queued','suppressed','deferred'] as $key) $out[$key]+=$result[$key];
            $out['truncated']=$out['truncated']||$result['truncated'];
        }
        return $out;
    }

    private static function finish(int $id,string $status,?string $reason): void
    {
        DB::query('UPDATE notification_email_events SET status=?,reason=?,params=NULL,processed_at=? WHERE id=? AND status=\'pending\'',[$status,$reason,DB::now(),$id]);
    }

    private static function defer(int $id,DateTimeImmutable $until): void
    {
        DB::query("UPDATE notification_email_events SET next_attempt_at=? WHERE id=? AND status='pending'",[$until->format('Y-m-d H:i:s'),$id]);
    }

    private static function enqueue(string $key,string $template,int $uid,string $email,array $params): bool
    {
        return MailOutbox::queue($key,$template,'notification',$uid,$email,$params)
            || DB::value('SELECT id FROM mail_outbox WHERE event_key=?',[$key])!==null;
    }
}
