<?php

declare(strict_types=1);

namespace App\Core;

use PDO;
use PDOStatement;

/** One shared PDO connection (utf8mb4, exceptions, real prepared statements, UTC). */
final class Database
{
    private static ?PDO $pdo = null;

    public static function connection(): PDO
    {
        if (self::$pdo === null) {
            self::$pdo = self::connect(true);
        }
        return self::$pdo;
    }

    /** CLI scripts (migrate/seed) run with their own, more privileged connection. */
    public static function useConnection(PDO $pdo): void
    {
        self::$pdo = $pdo;
    }

    /**
     * @param bool $withDatabase false connects to the server only (used to create the database).
     * @param array{username?: string, password?: string} $credentials override the app user
     */
    public static function connect(bool $withDatabase, array $credentials = []): PDO
    {
        $c = array_merge(Config::get('database'), $credentials);
        $dsn = sprintf('mysql:host=%s;port=%d;charset=%s', $c['host'], $c['port'], $c['charset']);
        if ($withDatabase) {
            $dsn .= ';dbname=' . $c['database'];
        }
        $pdo = new PDO($dsn, (string) $c['username'], (string) $c['password'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ]);
        $pdo->exec("SET NAMES {$c['charset']} COLLATE {$c['collation']}, time_zone = '+00:00'");
        return $pdo;
    }

    /** @param array<string|int, mixed> $params */
    public static function query(string $sql, array $params = []): PDOStatement
    {
        $stmt = self::connection()->prepare($sql);
        foreach ($params as $key => $value) {
            $name = is_int($key) ? $key + 1 : ':' . ltrim($key, ':');
            $type = match (true) {
                is_int($value) => PDO::PARAM_INT,
                is_bool($value) => PDO::PARAM_BOOL,
                $value === null => PDO::PARAM_NULL,
                default => PDO::PARAM_STR,
            };
            $stmt->bindValue($name, $value, $type);
        }
        $stmt->execute();
        return $stmt;
    }

    /** @return array<string, mixed>|null */
    public static function first(string $sql, array $params = []): ?array
    {
        $row = self::query($sql, $params)->fetch();
        return $row === false ? null : $row;
    }

    /** @return list<array<string, mixed>> */
    public static function all(string $sql, array $params = []): array
    {
        return self::query($sql, $params)->fetchAll();
    }

    public static function value(string $sql, array $params = []): mixed
    {
        $v = self::query($sql, $params)->fetchColumn();
        return $v === false ? null : $v;
    }

    public static function lastId(): int
    {
        return (int) self::connection()->lastInsertId();
    }

    /**
     * @template T
     * @param callable(): T $fn
     * @return T
     */
    /**
     * Runs $fn in a transaction. Nested calls join the outer transaction, so a multi-service
     * operation (e.g. a refund that also cancels enrollments) commits or rolls back as one.
     */
    public static function transaction(callable $fn): mixed
    {
        $pdo = self::connection();
        if ($pdo->inTransaction()) {
            return $fn();
        }
        $pdo->beginTransaction();
        try {
            $result = $fn();
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            self::$afterCommit = [];
            throw $e;
        }
        self::runAfterCommit();
        return $result;
    }

    /** @var list<callable> work queued until the outer transaction commits */
    private static array $afterCommit = [];

    /**
     * Runs $fn once the current transaction has committed (immediately when there is none). For
     * side effects outside the database — e.g. calling the external LMS — that must never run for
     * a rolled-back change, nor be able to roll the change back. Errors in $fn are the callback's
     * own business: they're caught and reported, never thrown to the caller.
     */
    public static function afterCommit(callable $fn): void
    {
        if (self::connection()->inTransaction()) {
            self::$afterCommit[] = $fn;
            return;
        }
        self::runSafely($fn);
    }

    private static function runAfterCommit(): void
    {
        while (self::$afterCommit) {
            self::runSafely(array_shift(self::$afterCommit));
        }
    }

    private static function runSafely(callable $fn): void
    {
        try {
            $fn();
        } catch (\Throwable $e) {
            error_log('afterCommit callback failed: ' . $e->getMessage());
        }
    }

    public static function now(): string
    {
        return gmdate('Y-m-d H:i:s');
    }
}
