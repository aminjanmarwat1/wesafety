<?php

declare(strict_types=1);

namespace App\Core;

/** The incoming HTTP request, plus what middleware learns about it (user, session). */
final class Request
{
    /** @var array<string, string> */
    public array $params = [];

    /** Set by AuthMiddleware. @var array<string, mixed>|null */
    public ?array $user = null;

    /** Set by AuthMiddleware. @var array<string, mixed>|null */
    public ?array $session = null;

    /** @var array<string, mixed>|null */
    private ?array $json = null;

    private function __construct(
        public readonly string $method,
        public readonly string $path,
    ) {
    }

    public static function capture(): self
    {
        $uri = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
        $path = '/' . trim(rawurldecode($uri), '/');
        $base = (string) Config::get('app.base_path', '');
        if ($base !== '' && str_starts_with($path, $base)) {
            $path = '/' . ltrim(substr($path, strlen($base)), '/');
        }
        return new self(strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET'), rtrim($path, '/') ?: '/');
    }

    public function header(string $name): ?string
    {
        $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        if ($name === 'Content-Type') {
            return $_SERVER['CONTENT_TYPE'] ?? $_SERVER[$key] ?? null;
        }
        return $_SERVER[$key] ?? null;
    }

    public function cookie(string $name): ?string
    {
        $v = $_COOKIE[$name] ?? null;
        return is_string($v) ? $v : null;
    }

    public function query(string $key, ?string $default = null): ?string
    {
        $v = $_GET[$key] ?? null;
        return is_string($v) ? $v : $default;
    }

    /** Set by limitBody(): the largest body this route accepts, in bytes. */
    private ?int $bodyLimit = null;

    /**
     * Caps the request body for this route (Stage 1.3.8, public endpoints): a declared Content-Length over the
     * limit is refused with 413 before anything is read, and a body that turns out larger (chunked, or a wrong
     * header) is refused too. Must be called before the body is first read. Routes that don't call it keep the
     * previous behaviour (read up to 6 MB).
     */
    public function limitBody(int $maxBytes): void
    {
        if ($this->json !== null) {
            throw new \LogicException('limitBody() must run before the request body is read.');
        }
        $declared = $_SERVER['CONTENT_LENGTH'] ?? $_SERVER['HTTP_CONTENT_LENGTH'] ?? null;
        if ($declared !== null && $declared !== '' && (!ctype_digit((string) $declared) || (int) $declared > $maxBytes)) {
            throw new HttpException(413, 'The request is too large.', null, 'payload_too_large');
        }
        $this->bodyLimit = $maxBytes;
    }

    /** JSON body (bodies must be JSON; anything else is rejected with 415 / 400). */
    public function input(?string $key = null, mixed $default = null): mixed
    {
        if ($this->json === null) {
            $this->json = [];
            $cap = $this->bodyLimit ?? 6 * 1024 * 1024;
            // With a route limit, one extra byte tells a body over the limit from one exactly at it.
            $raw = file_get_contents('php://input', false, null, 0, $this->bodyLimit !== null ? $cap + 1 : $cap) ?: '';
            if ($this->bodyLimit !== null && strlen($raw) > $this->bodyLimit) {
                throw new HttpException(413, 'The request is too large.', null, 'payload_too_large');
            }
            if ($raw !== '') {
                $type = strtolower($this->header('Content-Type') ?? '');
                if (!str_starts_with($type, 'application/json')) {
                    throw new HttpException(415, 'Send the request body as JSON.', null, 'unsupported_media_type');
                }
                $decoded = json_decode($raw, true);
                if (!is_array($decoded)) {
                    throw new HttpException(400, 'The request body is not valid JSON.', null, 'invalid_json');
                }
                $this->json = $decoded;
            }
        }
        return $key === null ? $this->json : ($this->json[$key] ?? $default);
    }

    public function str(string $key): string
    {
        $v = $this->input($key);
        return is_scalar($v) ? trim((string) $v) : '';
    }

    /**
     * A body field as an untrimmed string (passwords, keys, codes). Scalars are cast exactly as
     * `(string) $value` would; an array/object (e.g. {"password": {"$ne": ""}}) yields $default
     * instead of an "Array to string conversion" error, so callers return their normal 422.
     * Phase 1.1 security fix: see docs/security/PHASE_1_1_SECURITY_AUDIT.md.
     */
    public function text(string $key, string $default = ''): string
    {
        $v = $this->input($key);
        return is_scalar($v) ? (string) $v : $default;
    }

    public function ip(): string
    {
        return self::clientIp(
            (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'),
            isset($_SERVER['HTTP_X_FORWARDED_FOR']) ? (string) $_SERVER['HTTP_X_FORWARDED_FOR'] : null,
            (string) (Env::get('TRUSTED_PROXY') ?? ''),
        );
    }

    /**
     * The client's IP address. X-Forwarded-For is used only when the direct peer (REMOTE_ADDR) is a trusted
     * proxy listed in TRUSTED_PROXY (comma-separated IPs and/or CIDR ranges, IPv4 or IPv6). The header is then
     * read from the RIGHT: each proxy appends the address it received the request from, so the right-most
     * address that is not itself a trusted proxy is the client. Entries to its left were written by the client
     * and can be forged, so they are never used. If every address is a trusted proxy, the left-most is used; an
     * invalid entry stops the walk at the last trusted hop.
     *
     * Stage 1.3.8 security fix (docs/architecture/PHASE_1_3_8_IMPLEMENTATION_REPORT.md): the previous code took
     * the LEFT-most X-Forwarded-For entry, which a client can set when its proxy appends to the header, and
     * accepted only one exact proxy address. A single-IP TRUSTED_PROXY behaves exactly as before for a proxy that
     * overwrites the header (such as the local gateway).
     */
    public static function clientIp(string $remoteAddr, ?string $forwardedFor, string $trustedSpec): string
    {
        $ip = trim($remoteAddr);
        $trusted = array_values(array_filter(array_map('trim', explode(',', $trustedSpec)), static fn (string $t) => $t !== ''));
        if (!$trusted || $forwardedFor === null || !self::ipInList($ip, $trusted)) {
            return substr($ip, 0, 45);
        }
        $hops = array_reverse(array_map('trim', explode(',', $forwardedFor)));
        foreach ($hops as $hop) {
            if (filter_var($hop, FILTER_VALIDATE_IP) === false) {
                break;
            }
            $ip = $hop;
            if (!self::ipInList($hop, $trusted)) {
                break;
            }
        }
        return substr($ip, 0, 45);
    }

    /** @param list<string> $list IPs and CIDR ranges */
    private static function ipInList(string $ip, array $list): bool
    {
        $bin = @inet_pton($ip);
        if ($bin === false) {
            return false;
        }
        foreach ($list as $entry) {
            [$net, $bits] = str_contains($entry, '/') ? explode('/', $entry, 2) : [$entry, null];
            $netBin = @inet_pton($net);
            if ($netBin === false || strlen($netBin) !== strlen($bin)) {
                continue;
            }
            $max = strlen($bin) * 8;
            if ($bits === null) {
                if ($netBin === $bin) {
                    return true;
                }
                continue;
            }
            if (!ctype_digit($bits) || (int) $bits > $max) {
                continue;
            }
            $bits = (int) $bits;
            $bytes = intdiv($bits, 8);
            if (substr($bin, 0, $bytes) !== substr($netBin, 0, $bytes)) {
                continue;
            }
            $rest = $bits % 8;
            if ($rest === 0) {
                return true;
            }
            $mask = (0xFF << (8 - $rest)) & 0xFF;
            if ((ord($bin[$bytes]) & $mask) === (ord($netBin[$bytes]) & $mask)) {
                return true;
            }
        }
        return false;
    }

    public function userAgent(): string
    {
        return mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
    }

    public function isUnsafe(): bool
    {
        return !in_array($this->method, ['GET', 'HEAD', 'OPTIONS'], true);
    }

    public function userId(): int
    {
        return (int) ($this->user['id'] ?? 0);
    }
}
