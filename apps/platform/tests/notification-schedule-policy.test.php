<?php
declare(strict_types=1);
require __DIR__.'/../api/app/Services/Mail/NotificationSchedulePolicy.php';
use App\Services\Mail\NotificationSchedulePolicy as Policy;
$count=0;
$check=static function(bool $condition,string $label) use (&$count): void { if (!$condition) throw new RuntimeException($label); $count++; echo "PASS $label\n"; };
$at=static fn(string $date): DateTimeImmutable => new DateTimeImmutable($date,new DateTimeZone('UTC'));
$stamp=static fn(?DateTimeImmutable $date): ?string => $date?->format('Y-m-d H:i:s');
$p=['schedulingVersion'=>1,'digest'=>'daily','digestTime'=>'08:00','quietHours'=>true,'quietFrom'=>'22:00','quietTo'=>'07:00'];
$check(Policy::frequency(['digest'=>'daily'])==='off','historical unsupported daily does not opt in');
$check($stamp(Policy::quietEnd($p,$at('2026-10-11 16:59:59')))===null,'quiet interval before start');
$check($stamp(Policy::quietEnd($p,$at('2026-10-11 17:00:00')))==='2026-10-12 02:00:00','overnight interval exact start');
$check($stamp(Policy::quietEnd($p,$at('2026-10-12 01:59:59')))==='2026-10-12 02:00:00','overnight interval before end');
$check(Policy::quietEnd($p,$at('2026-10-12 02:00:00'))===null,'quiet interval exact end is allowed');
$check($stamp(Policy::cutoff($p,$at('2026-10-12 02:59:59')))==='2026-10-11 03:00:00','daily before due uses previous cutoff');
$check($stamp(Policy::cutoff($p,$at('2026-10-12 03:00:00')))==='2026-10-12 03:00:00','daily exact PKT due');
$p['digest']='weekly';
$check($stamp(Policy::cutoff($p,$at('2026-10-12 02:59:59')))==='2026-10-05 03:00:00','Monday before due uses previous week');
$check($stamp(Policy::cutoff($p,$at('2026-10-12 03:00:00')))==='2026-10-12 03:00:00','weekly Monday exact due');
$check($stamp(Policy::cutoff($p,$at('2026-10-18 20:00:00')))==='2026-10-12 03:00:00','weekly missed schedule uses single last cutoff');
$p['quietFrom']='09:00'; $p['quietTo']='17:00';
$check($stamp(Policy::quietEnd($p,$at('2026-10-12 04:00:00')))==='2026-10-12 12:00:00','daytime quiet exact start');
$check(Policy::quietEnd($p,$at('2026-10-12 12:00:00'))===null,'daytime quiet exact end');
$p['quietTo']='09:00';
try { Policy::quietEnd($p,$at('2026-10-12 04:00:00')); throw new RuntimeException('equal endpoints accepted'); } catch (InvalidArgumentException) { $check(true,'equal endpoints rejected'); }
echo "$count passed, 0 failed; actual scheduling policy\n";
