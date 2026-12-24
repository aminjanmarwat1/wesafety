-- 031 — Complete the TST portal catalogue when sharing the WeSafety application registry.
-- Migration 029 can encounter the integrated registry's legacy app_key/uuid/scope fields and
-- INSERT IGNORE then leaves portal rows out because those legacy columns are required. Preserve
-- the registry rows and fill the compatibility fields for every TST portal entry here.

SET @has_app_key = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'app_key');
SET @portal_sql = IF(@has_app_key = 0,
  'ALTER TABLE applications ADD COLUMN app_key VARCHAR(50) NULL AFTER slug', 'DO 0');
PREPARE portal_stmt FROM @portal_sql;
EXECUTE portal_stmt;
DEALLOCATE PREPARE portal_stmt;

SET @has_app_uuid = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'uuid');
SET @portal_sql = IF(@has_app_uuid = 0,
  'ALTER TABLE applications ADD COLUMN uuid CHAR(36) NULL AFTER app_key', 'DO 0');
PREPARE portal_stmt FROM @portal_sql;
EXECUTE portal_stmt;
DEALLOCATE PREPARE portal_stmt;

SET @has_app_scope = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'scope');
SET @portal_sql = IF(@has_app_scope = 0,
  'ALTER TABLE applications ADD COLUMN scope ENUM(''platform'',''organization'') NOT NULL DEFAULT ''platform'' AFTER base_path', 'DO 0');
PREPARE portal_stmt FROM @portal_sql;
EXECUTE portal_stmt;
DEALLOCATE PREPARE portal_stmt;

UPDATE applications SET uuid = UUID() WHERE uuid IS NULL OR uuid = '';
UPDATE applications SET app_key = slug WHERE app_key IS NULL OR app_key = '';

SET @app_key_unique = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'app_key' AND NON_UNIQUE = 0);
SET @portal_sql = IF(@app_key_unique = 0,
  'ALTER TABLE applications ADD UNIQUE KEY uq_applications_app_key (app_key)', 'DO 0');
PREPARE portal_stmt FROM @portal_sql;
EXECUTE portal_stmt;
DEALLOCATE PREPARE portal_stmt;

SET @app_uuid_unique = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'uuid' AND NON_UNIQUE = 0);
SET @portal_sql = IF(@app_uuid_unique = 0,
  'ALTER TABLE applications ADD UNIQUE KEY uq_applications_uuid (uuid)', 'DO 0');
PREPARE portal_stmt FROM @portal_sql;
EXECUTE portal_stmt;
DEALLOCATE PREPARE portal_stmt;

INSERT INTO applications (slug, app_key, uuid, name, description, portal, base_path, scope, status, sort_order, created_at, updated_at) VALUES
  ('admin', 'admin', UUID(), 'Admin portal', 'TST operations for Admin, Support, Finance and Marketing.', 'admin', '/admin', 'platform', 'active', 10, NOW(), NOW()),
  ('affiliate', 'affiliate', UUID(), 'Affiliate portal', 'Referral links, commissions, wallet and payouts for affiliates.', 'affiliate', '/affiliate', 'platform', 'active', 20, NOW(), NOW()),
  ('sales_agent', 'sales_agent', UUID(), 'Sales Agent portal', 'Leads, customers, orders and commissions for sales agents.', 'sales_agent', '/sales-agent', 'platform', 'active', 30, NOW(), NOW()),
  ('learner', 'learner', UUID(), 'Learner portal', 'Courses, enrollments, payments and certificates for learners.', 'student', '/student', 'platform', 'active', 40, NOW(), NOW()),
  ('wesafety', 'wesafety', UUID(), 'WeSafety central dashboard', 'The Super Admin dashboard.', 'super_admin', '/dashboard', 'platform', 'active', 50, NOW(), NOW()),
  ('customer', 'customer', UUID(), 'Customer portal', 'Not built yet: customer portal.', NULL, '/customers/', 'platform', 'not_ready', 60, NOW(), NOW()),
  ('iso', 'iso', UUID(), 'ISO portal', 'Browser-only ISO demo; no accounts or server data yet.', NULL, '/iso/', 'platform', 'not_ready', 70, NOW(), NOW())
ON DUPLICATE KEY UPDATE
  name = VALUES(name), description = VALUES(description), portal = VALUES(portal),
  base_path = VALUES(base_path), status = VALUES(status), sort_order = VALUES(sort_order),
  updated_at = NOW();

INSERT IGNORE INTO role_applications (role_id, application_id)
  SELECT r.id, a.id FROM roles r JOIN applications a
   ON (r.slug, a.slug) IN (('super_admin', 'wesafety'), ('admin', 'admin'), ('support', 'admin'), ('finance', 'admin'),
                           ('marketing', 'admin'), ('sales_agent', 'sales_agent'), ('affiliate', 'affiliate'), ('student', 'learner'));
