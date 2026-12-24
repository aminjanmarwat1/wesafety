<?php
declare(strict_types=1);
// Queues due optional notification mail; never sends SMTP and never installs a task.
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
require dirname(__DIR__).'/bootstrap.php';
use App\Services\PlatformSettingsService;
use App\Services\Mail\NotificationEmailSchedule;
try {
    $dryRun=in_array('--dry-run',$argv,true);
    $limit=50;
    foreach(array_slice($argv,1) as $arg) {
        if ($arg==='--dry-run') continue;
        if (!preg_match('/^--limit=([1-9]\d{0,2})$/',$arg,$match) || (int)$match[1]>200) throw new InvalidArgumentException('Use --dry-run and/or --limit=1..200.');
        $limit=(int)$match[1];
    }
    PlatformSettingsService::apply();
    echo json_encode(NotificationEmailSchedule::produce($limit,$dryRun),JSON_THROW_ON_ERROR)."\n";
} catch (Throwable) {
    fwrite(STDERR,"Notification schedule producer failed; check configuration and database availability. No message contents logged.\n");
    exit(2);
}
