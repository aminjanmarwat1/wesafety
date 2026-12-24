<?php
declare(strict_types=1);
// Windows PowerShell removes empty environment values. Define these explicitly before Env loads
// so credentials from the working .env cannot override the isolated stack's blank local-root password.
if (getenv('DB_DATABASE') !== 'tst_partner_platform_test' || getenv('DB_HOST') !== '127.0.0.1'
    || getenv('DB_USERNAME') !== 'root') {
    fwrite(STDERR, "Refused test-only PHP environment: unexpected target.\n");
    exit(2);
}
$auditPassword = getenv('AUDIT_DB_PASSWORD');
putenv('DB_PASSWORD=' . ($auditPassword === false ? '' : $auditPassword));
putenv('DB_ROOT_PASSWORD=' . ($auditPassword === false ? '' : $auditPassword));
