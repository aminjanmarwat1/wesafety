<?php

declare(strict_types=1);

namespace App\Middleware;

use App\Core\Config;
use App\Core\HttpException;
use App\Core\Request;

/**
 * Runs for every request. Only origins listed in FRONTEND_ORIGINS get CORS headers
 * (with credentials) — never "*". A state-changing request from any other origin is
 * refused outright, which also blocks login CSRF from other sites.
 */
final class CorsMiddleware
{
    public const PUBLIC_ENQUIRY_PATH = '/api/public/enquiries';
    public const PUBLIC_ENQUIRY_CONFIG_PATH = '/api/public/enquiries/config';

    public static function handle(Request $request): void
    {
        header_remove('X-Powered-By'); // don't advertise the PHP version (also set expose_php = Off)
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: no-referrer');
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
        header('Cache-Control: no-store');

        $origin = $request->header('Origin');
        $allowed = $origin !== null && in_array($origin, (array) Config::get('app.frontend_origins', []), true);

        if ($allowed) {
            header("Access-Control-Allow-Origin: {$origin}");
            header('Access-Control-Allow-Credentials: true');
            header('Vary: Origin');
        }

        // Stage 1.3.8: the public website's own origins (ENQUIRY_ALLOWED_ORIGINS) may send an enquiry
        // cross-origin — to this one endpoint only, and without credentials (no cookies are sent or read).
        // Stage 1.3.10: the same origins may also read the forms' public settings (GET only, no credentials).
        $enquiryMethod = match ($request->path) {
            self::PUBLIC_ENQUIRY_PATH => 'POST',
            self::PUBLIC_ENQUIRY_CONFIG_PATH => 'GET',
            default => null,
        };
        if (!$allowed && $origin !== null && $enquiryMethod !== null
            && in_array($origin, (array) Config::get('app.enquiries.allowed_origins', []), true)) {
            header("Access-Control-Allow-Origin: {$origin}");
            header('Vary: Origin');
            if ($request->method === 'OPTIONS') {
                header("Access-Control-Allow-Methods: {$enquiryMethod}, OPTIONS");
                header('Access-Control-Allow-Headers: Content-Type');
                header('Access-Control-Max-Age: 600');
                http_response_code(204);
                exit;
            }
            if ($request->method !== $enquiryMethod) {
                throw HttpException::forbidden('Origin not allowed.');
            }
            return;
        }

        if ($request->method === 'OPTIONS') {
            if (!$allowed) {
                throw HttpException::forbidden('Origin not allowed.');
            }
            header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
            header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, X-Requested-With');
            header('Access-Control-Max-Age: 600');
            http_response_code(204);
            exit;
        }

        if ($origin !== null && !$allowed && $request->isUnsafe()) {
            throw HttpException::forbidden('Origin not allowed.');
        }
    }
}
