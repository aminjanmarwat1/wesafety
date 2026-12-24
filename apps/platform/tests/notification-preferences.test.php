<?php

declare(strict_types=1);

// Isolated validation only: do not bootstrap the API, load .env or initialize PDO.
require __DIR__ . '/../api/app/Core/HttpException.php';
require __DIR__ . '/../api/app/Services/NotificationService.php';

use App\Core\HttpException;
use App\Services\NotificationService;

$validate = new ReflectionMethod(NotificationService::class, 'validatePreferences');
$check = static function (bool $condition, string $message): void {
    if (!$condition) {
        throw new RuntimeException($message);
    }
};
$reject = static function (array $input, string $field) use ($validate, $check): void {
    try {
        $validate->invoke(null, 'admin', $input);
    } catch (HttpException $e) {
        $check($e->status === 422 && isset($e->errors[$field]), 'Wrong validation failure.');
        return;
    }
    throw new RuntimeException('Invalid preference was accepted.');
};

$input = NotificationService::DEFAULTS['admin'];
foreach ($input['channels'] as &$channel) {
    $channel = ['inApp' => false, 'email' => false];
}
unset($channel);
foreach (['off', 'daily', 'weekly'] as $digest) {
    $input['digest'] = $digest;
    $input['quietHours'] = $input['escalations'] = $input['sound'] = true;
    $input['showBadge'] = false;
    $input['quietFrom'] = '08:00'; $input['quietTo'] = '09:00';
    $out = $validate->invoke(null, 'admin', $input);
    $check($out['digest'] === $digest && $out['schedulingVersion']===1, 'Explicit scheduling choice was not retained.');
    $check($out['quietHours'] && $out['escalations'] && $out['escalationVersion']===1 && $out['sound'] && $out['soundVersion']===1, 'Explicit scheduling/escalation/sound choice was not retained.');
    $check(!$out['showBadge'], 'Implemented badge preference changed.');
    $check($out['channels']['system']['inApp'] === true, 'Required security in-app channel disabled.');
    foreach ($out['channels'] as $channel) {
        $check($channel['email'] === false, 'Optional email opt-out changed.');
    }
}

$independent = NotificationService::DEFAULTS['admin'];
$independent['channels']['orders'] = ['inApp' => false, 'email' => true];
$out = $validate->invoke(null, 'admin', $independent);
$check($out['channels']['orders'] === ['inApp' => false, 'email' => true], 'Independent channels were coupled.');

foreach (['affiliate', 'sales_agent', 'student'] as $portal) {
    $values = NotificationService::DEFAULTS[$portal];
    $values['email'] = false;
    $check($validate->invoke(null, $portal, $values) === $values, 'Member preference policy changed.');
}

$invalid = NotificationService::DEFAULTS['admin'];
$invalid['quietHours']=true;
$invalid['quietFrom']=$invalid['quietTo']='08:00';
$reject($invalid,'quietTo');
$invalid = NotificationService::DEFAULTS['admin'];
$invalid['digest'] = 'hourly';
$reject($invalid, 'digest');
$invalid = NotificationService::DEFAULTS['admin'];
$invalid['channels']['orders']['email'] = 'false';
$reject($invalid, 'channels.orders.email');
$invalid = NotificationService::DEFAULTS['admin'];
$invalid['digestTime'] = '25:01';
$reject($invalid, 'digestTime');

echo "Notification preference regressions: 4 grouped checks passed.\n";
