<?php

declare(strict_types=1);

namespace App\Helpers;

/**
 * Decides whether `migrate.php --fresh` (DROP DATABASE + rebuild, as root) may run. It may only
 * reset the disposable automated-test database, and only when the caller names it twice:
 *
 *   DB_DATABASE=tst_partner_platform_test MIGRATE_FRESH_CONFIRM=tst_partner_platform_test
 *
 * Both must be real process environment variables. A name that comes only from api/.env or from the
 * built-in default is refused: those resolve to the working database on a developer machine. The
 * server must be local, and APP_ENV=production always refuses. Pure function, no I/O, so it can be
 * tested without a database.
 */
final class FreshResetGuard
{
    public const TEST_DATABASE = 'tst_partner_platform_test';
    public const CONFIRM_VARIABLE = 'MIGRATE_FRESH_CONFIRM';
    private const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1'];

    /**
     * @param string       $resolvedDatabase the name migrate.php would use (Config database.database)
     * @param string|false $explicitDatabase getenv('DB_DATABASE') — false when not in the process environment
     * @param string|false $confirmation     getenv('MIGRATE_FRESH_CONFIRM')
     * @param string       $host             Config database.host
     * @param string       $appEnv           Config app.env
     * @return string|null why the reset is refused, or null when it may proceed
     */
    public static function refusal(string $resolvedDatabase, string|false $explicitDatabase, string|false $confirmation, string $host, string $appEnv): ?string
    {
        if ($appEnv === 'production') {
            return '--fresh is disabled when APP_ENV=production.';
        }
        if ($explicitDatabase === false || $explicitDatabase === '') {
            return 'Refusing --fresh: DB_DATABASE is not set in the process environment, so the target would come from api/.env or the default (the working database). Set DB_DATABASE=' . self::TEST_DATABASE . ' explicitly.';
        }
        if ($explicitDatabase !== $resolvedDatabase) {
            return 'Refusing --fresh: the resolved database does not match DB_DATABASE from the process environment, so the target cannot be verified.';
        }
        if ($resolvedDatabase !== self::TEST_DATABASE) {
            return "Refusing --fresh: only the automated-test database '" . self::TEST_DATABASE . "' can be reset, not '{$resolvedDatabase}'.";
        }
        if ($confirmation !== self::TEST_DATABASE) {
            return 'Refusing --fresh: set ' . self::CONFIRM_VARIABLE . '=' . self::TEST_DATABASE . ' to confirm dropping that database.';
        }
        if (!in_array(strtolower($host), self::LOCAL_HOSTS, true)) {
            return 'Refusing --fresh: the test database must be on this machine (DB_HOST 127.0.0.1, localhost or ::1).';
        }
        return null;
    }
}
