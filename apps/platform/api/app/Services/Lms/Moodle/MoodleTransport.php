<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/** Sends one form-encoded POST to a Moodle REST endpoint. Implementations never throw for HTTP or network errors. */
interface MoodleTransport
{
    public function post(string $url, string $formBody, int $timeoutSeconds): MoodleRawResponse;
}
