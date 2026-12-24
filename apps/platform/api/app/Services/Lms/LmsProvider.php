<?php

declare(strict_types=1);

namespace App\Services\Lms;

/**
 * One external LMS, as TST needs it. An adapter implements only the operations its LMS's API
 * really offers (supports()); LmsIntegrationService checks before calling and records anything it
 * can't do. Adapters throw LmsException with a safe message on any failure.
 *
 * Shapes:
 *   course     ['id' => string, 'title' => string, 'status' => ?string, 'url' => ?string]
 *   user       ['id' => string, 'username' => ?string, 'email' => ?string]
 *   enrollment ['id' => ?string, 'status' => ?string]
 */
interface LmsProvider
{
    public const OPERATIONS = [
        'testConnection', 'listCourses', 'getCourse', 'findUser', 'createUser',
        'enrollUser', 'unenrollUser', 'getEnrollment', 'getCourseUrl',
    ];

    public function key(): string;

    public function supports(string $operation): bool;

    /** @return array{ok: bool, message: string} */
    public function testConnection(): array;

    /** @return list<array<string, mixed>> */
    public function listCourses(string $search = ''): array;

    /** @return array<string, mixed>|null null when the LMS has no such course */
    public function getCourse(string $lmsCourseId): ?array;

    /** @return array<string, mixed>|null */
    public function findUserByEmail(string $email): ?array;

    /**
     * @param array{email: string, firstName: string, lastName: string, externalRef: string} $user
     * @return array<string, mixed>
     */
    public function createUser(array $user): array;

    /**
     * Idempotent on the LMS side where the API allows it (externalRef = tst-enrollment-{id}).
     * Returns the LMS's own answer: ['id' => ?string, 'status' => ?string]. The enrollment counts as
     * synchronized only when that status is confirmed (active / enrolled). Throw
     * LmsException::ambiguous() when the request may have been applied without confirmation.
     * @return array<string, mixed>
     */
    public function enrollUser(string $lmsUserId, string $lmsCourseId, string $externalRef): array;

    public function unenrollUser(string $lmsUserId, string $lmsCourseId, string $externalRef): void;

    /**
     * A reliable lookup of the learner's enrollment in the course (['id' => ?string, 'status' => ?string]),
     * or null when there is none. Supporting it makes retries after an ambiguous failure safe.
     * @return array<string, mixed>|null
     */
    public function getEnrollment(string $lmsUserId, string $lmsCourseId, string $externalRef): ?array;

    /** The learner-facing URL of a course, when the LMS API provides one. */
    public function getCourseUrl(string $lmsCourseId): ?string;
}
