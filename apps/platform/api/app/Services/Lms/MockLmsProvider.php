<?php

declare(strict_types=1);

namespace App\Services\Lms;

/**
 * TEST-ONLY adapter for the fake LMS used by the automated suites (never available when
 * APP_ENV=production — see LmsProviders). It speaks the small protocol of that fake server, which
 * is TST's own test fixture, not any real LMS:
 *
 *   Authorization: Bearer {api key}
 *   GET    /ping                                  → {ok, name}
 *   GET    /courses?search=                       → {courses: [{id, title, status, url}]}
 *   GET    /courses/{id}                          → {course} | 404
 *   GET    /users?email=                          → {users: [{id, username, email}]}
 *   POST   /users {email, firstName, lastName, externalRef}            → {user}
 *   GET    /enrollments?userId=&courseId=         → {enrollments: [{id, status, externalRef}]}
 *   POST   /enrollments {userId, courseId, externalRef}                → {enrollment, created}
 *   DELETE /enrollments {userId, courseId, externalRef}                → {ok}
 *
 * The adapter for the real TST LMS is added once its API documentation is available.
 */
final class MockLmsProvider implements LmsProvider
{
    private LmsHttp $http;

    public function __construct(string $baseUrl, string $apiKey)
    {
        $this->http = new LmsHttp($baseUrl, ['Authorization' => "Bearer {$apiKey}"], $apiKey);
    }

    public function key(): string
    {
        return 'mock';
    }

    public function supports(string $operation): bool
    {
        return in_array($operation, self::OPERATIONS, true);
    }

    public function testConnection(): array
    {
        $r = $this->http->get('ping');
        if (($r['ok'] ?? false) !== true) {
            throw new LmsException('The LMS answered, but not with a healthy status.');
        }
        return ['ok' => true, 'message' => 'Connected to ' . (string) ($r['name'] ?? 'the LMS') . '.'];
    }

    public function listCourses(string $search = ''): array
    {
        $r = $this->http->get('courses', ['search' => $search]);
        return array_values(array_map(self::course(...), is_array($r['courses'] ?? null) ? $r['courses'] : []));
    }

    public function getCourse(string $lmsCourseId): ?array
    {
        try {
            $r = $this->http->get('courses/' . rawurlencode($lmsCourseId));
        } catch (LmsException $e) {
            if (str_contains($e->getMessage(), 'HTTP 404')) {
                return null;
            }
            throw $e;
        }
        return is_array($r['course'] ?? null) ? self::course($r['course']) : null;
    }

    public function findUserByEmail(string $email): ?array
    {
        $r = $this->http->get('users', ['email' => $email]);
        $u = is_array($r['users'] ?? null) ? ($r['users'][0] ?? null) : null;
        return is_array($u) ? self::user($u) : null;
    }

    public function createUser(array $user): array
    {
        $r = $this->http->post('users', $user);
        if (!is_array($r['user'] ?? null) || !isset($r['user']['id'])) {
            throw new LmsException('The LMS did not return the new user.');
        }
        return self::user($r['user']);
    }

    public function enrollUser(string $lmsUserId, string $lmsCourseId, string $externalRef): array
    {
        $r = $this->http->post('enrollments', ['userId' => $lmsUserId, 'courseId' => $lmsCourseId, 'externalRef' => $externalRef]);
        $e = is_array($r['enrollment'] ?? null) ? $r['enrollment'] : [];
        // Report only what the LMS said — never assume success (LmsIntegrationService validates it).
        return ['id' => isset($e['id']) ? (string) $e['id'] : null, 'status' => isset($e['status']) ? (string) $e['status'] : null];
    }

    public function unenrollUser(string $lmsUserId, string $lmsCourseId, string $externalRef): void
    {
        $this->http->delete('enrollments', ['userId' => $lmsUserId, 'courseId' => $lmsCourseId, 'externalRef' => $externalRef]);
    }

    public function getEnrollment(string $lmsUserId, string $lmsCourseId, string $externalRef): ?array
    {
        $r = $this->http->get('enrollments', ['userId' => $lmsUserId, 'courseId' => $lmsCourseId]);
        foreach (is_array($r['enrollments'] ?? null) ? $r['enrollments'] : [] as $e) {
            if (is_array($e) && ($e['status'] ?? '') === 'active') {
                return ['id' => isset($e['id']) ? (string) $e['id'] : null, 'status' => 'active'];
            }
        }
        return null;
    }

    public function getCourseUrl(string $lmsCourseId): ?string
    {
        return $this->getCourse($lmsCourseId)['url'] ?? null;
    }

    /** @param array<string, mixed> $c */
    private static function course(array $c): array
    {
        return [
            'id' => (string) ($c['id'] ?? ''),
            'title' => (string) ($c['title'] ?? ''),
            'status' => isset($c['status']) ? (string) $c['status'] : null,
            'url' => isset($c['url']) && is_string($c['url']) && preg_match('#^https?://#i', $c['url']) ? $c['url'] : null,
        ];
    }

    /** @param array<string, mixed> $u */
    private static function user(array $u): array
    {
        return ['id' => (string) $u['id'], 'username' => isset($u['username']) ? (string) $u['username'] : null, 'email' => isset($u['email']) ? (string) $u['email'] : null];
    }
}
