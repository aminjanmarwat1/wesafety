<?php

declare(strict_types=1);

namespace App\Responses;

/**
 * Every response has the same shape:
 *   success → {"success": true,  "message": "...", "data": ...}
 *   failure → {"success": false, "message": "...", "errors": {...}?, "code": "..."?}
 */
final class ApiResponse
{
    public static function success(mixed $data = null, string $message = 'OK', int $status = 200): never
    {
        self::send($status, ['success' => true, 'message' => $message, 'data' => $data]);
    }

    /** @param array<string, string>|null $errors */
    public static function error(string $message, int $status, ?array $errors = null, ?string $code = null): never
    {
        $body = ['success' => false, 'message' => $message];
        if ($errors) {
            $body['errors'] = $errors;
        }
        if ($code) {
            $body['code'] = $code;
        }
        self::send($status, $body);
    }

    /** A file download (report exports). The filename is ASCII-only by construction. */
    public static function file(string $body, string $filename, string $contentType): never
    {
        http_response_code(200);
        header("Content-Type: {$contentType}");
        header('Content-Disposition: attachment; filename="' . str_replace(['"', "\r", "\n"], '', $filename) . '"');
        header('Content-Length: ' . strlen($body));
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        header('Access-Control-Expose-Headers: Content-Disposition');
        echo $body;
        exit;
    }

    public static function noContent(): never
    {
        http_response_code(204);
        exit;
    }

    /** @param array<string, mixed> $body */
    private static function send(int $status, array $body): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
}
