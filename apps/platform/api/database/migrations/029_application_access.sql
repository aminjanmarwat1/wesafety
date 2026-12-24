-- 029 — Application access control (Stage 1.3.3, docs/architecture/PHASE_1_3_3_IMPLEMENTATION_REPORT.md).
--
-- An application is opened only when it is EXPLICITLY granted — deny by default:
--   * role_applications: the applications a role opens by default (explicit rows; permissions alone never
--     open an application);
--   * user_applications: per-user overrides set by the Super Admin — 'grant' (opens it even without a role
--     default) or 'revoke' (closes it even with one).
-- An application can also only be used by a user whose roles open its portal (applications.portal), so a
-- grant never adds role capabilities. Applications that aren't ready (status 'not_ready') can't be granted.
-- The defaults below reproduce today's access exactly, so no existing account loses or gains anything.
-- Resolved on the server for every request by App\Services\ApplicationAccess.
-- Rollback: database/rollbacks/029_application_access.rollback.sql (by hand; never automatic).

CREATE TABLE IF NOT EXISTS applications (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug        VARCHAR(40)  NOT NULL,
  name        VARCHAR(80)  NOT NULL,
  description VARCHAR(255) NULL,
  portal      VARCHAR(20)  NULL,
  base_path   VARCHAR(80)  NULL,
  status      ENUM('active','inactive','not_ready') NOT NULL DEFAULT 'not_ready',
  sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_applications_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The integrated workspace also carries an earlier WeSafety application catalogue with
-- app_key/scope columns. Keep those rows and columns, and add the TST access fields in place
-- when this migration runs against that database. On a clean TST database the table above
-- already has the required shape, so these conditional statements are no-ops.
SET @has_app_slug = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'slug');
SET @app_compat_sql = IF(@has_app_slug = 0,
  'ALTER TABLE applications ADD COLUMN slug VARCHAR(40) NULL AFTER id', 'DO 0');
PREPARE app_compat_stmt FROM @app_compat_sql;
EXECUTE app_compat_stmt;
DEALLOCATE PREPARE app_compat_stmt;

SET @has_app_portal = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'portal');
SET @app_compat_sql = IF(@has_app_portal = 0,
  'ALTER TABLE applications ADD COLUMN portal VARCHAR(20) NULL AFTER description', 'DO 0');
PREPARE app_compat_stmt FROM @app_compat_sql;
EXECUTE app_compat_stmt;
DEALLOCATE PREPARE app_compat_stmt;

SET @has_app_path = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'base_path');
SET @app_compat_sql = IF(@has_app_path = 0,
  'ALTER TABLE applications ADD COLUMN base_path VARCHAR(80) NULL AFTER portal', 'DO 0');
PREPARE app_compat_stmt FROM @app_compat_sql;
EXECUTE app_compat_stmt;
DEALLOCATE PREPARE app_compat_stmt;

SET @app_status_type = (SELECT COLUMN_TYPE FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'status');
SET @app_compat_sql = IF(@app_status_type IS NOT NULL AND @app_status_type NOT LIKE '%not_ready%',
  'ALTER TABLE applications MODIFY COLUMN status ENUM(''active'',''inactive'',''not_ready'') NOT NULL DEFAULT ''not_ready''', 'DO 0');
PREPARE app_compat_stmt FROM @app_compat_sql;
EXECUTE app_compat_stmt;
DEALLOCATE PREPARE app_compat_stmt;

-- Assign non-portal legacy records stable, unique slugs without changing their existing app_key.
UPDATE applications SET slug = CONCAT('legacy_', id) WHERE slug IS NULL OR slug = '';
SET @app_slug_index = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'applications' AND INDEX_NAME = 'uq_applications_slug');
SET @app_compat_sql = IF(@app_slug_index = 0,
  'ALTER TABLE applications MODIFY COLUMN slug VARCHAR(40) NOT NULL, ADD UNIQUE KEY uq_applications_slug (slug)', 'DO 0');
PREPARE app_compat_stmt FROM @app_compat_sql;
EXECUTE app_compat_stmt;
DEALLOCATE PREPARE app_compat_stmt;

CREATE TABLE IF NOT EXISTS role_applications (
  role_id         BIGINT UNSIGNED NOT NULL,
  application_id  BIGINT UNSIGNED NOT NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (role_id, application_id),
  KEY idx_role_applications_app (application_id),
  CONSTRAINT fk_role_applications_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_role_applications_app FOREIGN KEY (application_id) REFERENCES applications (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_applications (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         BIGINT UNSIGNED NOT NULL,
  application_id  BIGINT UNSIGNED NOT NULL,
  access          ENUM('grant','revoke') NOT NULL,
  assigned_by     BIGINT UNSIGNED NULL,
  assigned_at     DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_applications_user_app (user_id, application_id),
  KEY idx_user_applications_app (application_id),
  CONSTRAINT fk_user_applications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_applications_app FOREIGN KEY (application_id) REFERENCES applications (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_applications_assigned_by FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO applications (slug, name, description, portal, base_path, status, sort_order) VALUES
  ('admin', 'Admin portal', 'TST operations for Admin, Support, Finance and Marketing.', 'admin', '/admin', 'active', 10),
  ('affiliate', 'Affiliate portal', 'Referral links, commissions, wallet and payouts for affiliates.', 'affiliate', '/affiliate', 'active', 20),
  ('sales_agent', 'Sales Agent portal', 'Leads, customers, orders and commissions for sales agents.', 'sales_agent', '/sales-agent', 'active', 30),
  ('learner', 'Learner portal', 'Courses, enrollments, payments and certificates for learners.', 'student', '/student', 'active', 40),
  ('wesafety', 'WeSafety central dashboard', 'The Super Admin dashboard. Not available to other roles yet: WeSafety has no per-user accounts.', 'super_admin', '/dashboard', 'active', 50),
  ('customer', 'Customer portal', 'Not built yet: /customer only redirects to the Learner portal and the WeSafety customer directory has no server.', NULL, '/customers/', 'not_ready', 60),
  ('iso', 'ISO portal', 'WeSafety ISO consultant app (/iso, /v42): a browser-only demo with no accounts or server data yet.', NULL, '/iso/', 'not_ready', 70);

INSERT IGNORE INTO role_applications (role_id, application_id)
  SELECT r.id, a.id FROM roles r JOIN applications a
   ON (r.slug, a.slug) IN (('super_admin', 'wesafety'), ('admin', 'admin'), ('support', 'admin'), ('finance', 'admin'),
                           ('marketing', 'admin'), ('sales_agent', 'sales_agent'), ('affiliate', 'affiliate'), ('student', 'learner'));
