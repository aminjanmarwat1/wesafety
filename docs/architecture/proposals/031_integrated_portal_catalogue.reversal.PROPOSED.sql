-- PROPOSAL ONLY (Stage 1.4.0). NOT APPROVED. Deliberately NOT in api/database/rollbacks/ and never run by migrate.php.
-- Reverses migrations/031_integrated_portal_catalogue.sql on a database that holds ONLY this project's schema.
--
-- The production rule is unchanged (deploy guide section 4): rollback = restore the backup taken just before the
-- migration. This script exists so the owner can review what a manual reversal of 031 would involve. Running it
-- anywhere needs separate approval, a verified backup first, and a migration/administrator account.
--
-- What 031 did on a database with only this project's schema (tested in Stage 1.4.0 on throwaway databases):
--   * added applications.app_key, applications.uuid, applications.scope and unique keys on app_key and uuid
--     (this project's PHP code reads none of them; they exist for the sibling TST-UNIFIED-PLATFORM registry);
--   * shortened three descriptions (wesafety, customer, iso); every other portal value and every role default
--     is identical to what 029 seeds, so nothing else needs reversing.
--
-- Safety: does nothing when the database also carries the sibling project's application registry (its
-- organization_entitlements table or its 032_applications_entitlements migration). There the app_key / uuid / scope
-- columns belong to that registry, not to 031, and dropping them would break the sibling. That is the case for the
-- shared local database tst_partner_platform.
--
-- Open policy point (see RELEASE_AND_MIGRATION_POLICY.md): like the existing 028/029/030/032 rollback scripts, the
-- last statement deletes 031's schema_migrations row, which the deploy guide forbids. The owner must choose one rule.

SET @shared = (SELECT COUNT(*) FROM information_schema.TABLES
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'organization_entitlements')
            + (SELECT COUNT(*) FROM schema_migrations WHERE migration LIKE '032_applications_entitlements%');

SET @has = (SELECT COUNT(*) FROM information_schema.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND INDEX_NAME = 'uq_applications_app_key');
SET @sql = IF(@shared = 0 AND @has > 0, 'ALTER TABLE applications DROP KEY uq_applications_app_key', 'DO 0');
PREPARE reversal_stmt FROM @sql;
EXECUTE reversal_stmt;
DEALLOCATE PREPARE reversal_stmt;

SET @has = (SELECT COUNT(*) FROM information_schema.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND INDEX_NAME = 'uq_applications_uuid');
SET @sql = IF(@shared = 0 AND @has > 0, 'ALTER TABLE applications DROP KEY uq_applications_uuid', 'DO 0');
PREPARE reversal_stmt FROM @sql;
EXECUTE reversal_stmt;
DEALLOCATE PREPARE reversal_stmt;

SET @has = (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'scope');
SET @sql = IF(@shared = 0 AND @has > 0, 'ALTER TABLE applications DROP COLUMN scope', 'DO 0');
PREPARE reversal_stmt FROM @sql;
EXECUTE reversal_stmt;
DEALLOCATE PREPARE reversal_stmt;

SET @has = (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'uuid');
SET @sql = IF(@shared = 0 AND @has > 0, 'ALTER TABLE applications DROP COLUMN uuid', 'DO 0');
PREPARE reversal_stmt FROM @sql;
EXECUTE reversal_stmt;
DEALLOCATE PREPARE reversal_stmt;

SET @has = (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'app_key');
SET @sql = IF(@shared = 0 AND @has > 0, 'ALTER TABLE applications DROP COLUMN app_key', 'DO 0');
PREPARE reversal_stmt FROM @sql;
EXECUTE reversal_stmt;
DEALLOCATE PREPARE reversal_stmt;

-- Restore 029's descriptions, only where 031's text is still in place (a later edit is never overwritten).
UPDATE applications SET description = 'The Super Admin dashboard. Not available to other roles yet: WeSafety has no per-user accounts.'
 WHERE @shared = 0 AND slug = 'wesafety' AND description = 'The Super Admin dashboard.';
UPDATE applications SET description = 'Not built yet: /customer only redirects to the Learner portal and the WeSafety customer directory has no server.'
 WHERE @shared = 0 AND slug = 'customer' AND description = 'Not built yet: customer portal.';
UPDATE applications SET description = 'WeSafety ISO consultant app (/iso, /v42): a browser-only demo with no accounts or server data yet.'
 WHERE @shared = 0 AND slug = 'iso' AND description = 'Browser-only ISO demo; no accounts or server data yet.';

DELETE FROM schema_migrations WHERE @shared = 0 AND migration = '031_integrated_portal_catalogue.sql';

SELECT IF(@shared = 0, 'reversed (this-project-only database)', 'refused: shared sibling registry detected, nothing changed') AS result;
