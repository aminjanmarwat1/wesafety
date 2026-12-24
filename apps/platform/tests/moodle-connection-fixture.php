<?php
declare(strict_types=1);

// Stage L2 — calls the real MoodleClient + CurlMoodleTransport against a loopback FAKE server of
// moodle-connection.test.cjs (any URL, including https with a self-signed certificate) and prints the outcome as
// JSON. No bootstrap, no .env, no database, no real Moodle.
//   php moodle-connection-fixture.php <site-url> <token> <timeout-seconds>
spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'App\\Services\\Lms\\')) {
        $path = dirname(__DIR__) . '/api/app/Services/Lms/' . str_replace('\\', '/', substr($class, 17)) . '.php';
        if (is_file($path)) require $path;
    }
});

use App\Services\Lms\Moodle\CurlMoodleTransport;
use App\Services\Lms\Moodle\MoodleClient;
use App\Services\Lms\Moodle\MoodleException;

[, $url, $token, $timeout] = $argv;
$client = new MoodleClient($url, $token, (int) $timeout, new CurlMoodleTransport(), [MoodleClient::READ_FUNCTIONS[0]]);
try {
    echo json_encode(['ok' => true, 'result' => $client->siteDetails(), 'meta' => $client->lastMeta()]);
} catch (MoodleException $e) {
    echo json_encode(['ok' => false, 'kind' => $e->kind, 'reason' => $e->reason, 'ambiguous' => $e->ambiguous, 'errorcode' => $e->errorcode,
        'httpStatus' => $e->httpStatus, 'message' => $e->getMessage(), 'meta' => $client->lastMeta()]);
}
