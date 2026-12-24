<?php
declare(strict_types=1);

// Calls the real App\Services\Lms\Moodle\MoodleClient (with the real cURL transport) against the loopback fake
// Moodle server of moodle-client.test.cjs and prints the outcome as JSON. No bootstrap, no .env, no database, no
// real Moodle (Stage L1).
//   php moodle-client-fixture.php <port> <prefix> <token> <function> [params-json] [allowed-functions-json]
spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'App\\Services\\Lms\\')) {
        $path = dirname(__DIR__) . '/api/app/Services/Lms/' . str_replace('\\', '/', substr($class, 17)) . '.php';
        if (is_file($path)) require $path;
    }
});

use App\Services\Lms\Moodle\CurlMoodleTransport;
use App\Services\Lms\Moodle\MoodleClient;
use App\Services\Lms\Moodle\MoodleException;

[, $port, $prefix, $token, $function] = $argv;
$params = json_decode($argv[5] ?? '{}', true) ?: [];
$allowed = isset($argv[6]) ? json_decode($argv[6], true) : MoodleClient::READ_FUNCTIONS;
$client = new MoodleClient("http://127.0.0.1:{$port}{$prefix}", $token, 1, new CurlMoodleTransport(), $allowed);
try {
    $r = $function === 'siteinfo' ? $client->siteInfo() : $client->call($function, $params);
    echo json_encode(['ok' => true, 'result' => $r, 'meta' => $client->lastMeta()]);
} catch (MoodleException $e) {
    echo json_encode([
        'ok' => false, 'kind' => $e->kind, 'ambiguous' => $e->ambiguous, 'retryable' => $e->retryable(),
        'errorcode' => $e->errorcode, 'httpStatus' => $e->httpStatus, 'message' => $e->getMessage(), 'meta' => $client->lastMeta(),
    ]);
}
