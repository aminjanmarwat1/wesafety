-- =============================================================================
-- 001 — Core: identity, roles & permissions, departments, sessions, audit.
-- MySQL 8 / MariaDB 10.4+ · InnoDB · utf8mb4
-- =============================================================================

CREATE TABLE roles (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(80)  NOT NULL,
  slug            VARCHAR(50)  NOT NULL,
  description     VARCHAR(255) NULL,
  -- System roles ship with the platform and can't be renamed or deleted.
  is_system_role  TINYINT(1)   NOT NULL DEFAULT 0,
  -- Protected roles (Super Admin) can't have their permissions changed either.
  is_protected    TINYINT(1)   NOT NULL DEFAULT 0,
  -- Whether Team management may assign this role (never true for super_admin).
  is_assignable   TINYINT(1)   NOT NULL DEFAULT 1,
  -- Which sign-in a role uses: the private Super Admin page or the shared /login.
  portal          ENUM('super_admin','admin','sales_agent','affiliate','student','staff') NOT NULL,
  status          ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE permissions (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  module       VARCHAR(50)  NOT NULL,
  action       VARCHAR(30)  NOT NULL,
  name         VARCHAR(100) NOT NULL,   -- e.g. "team.create"
  description  VARCHAR(255) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_name (name),
  UNIQUE KEY uq_permissions_module_action (module, action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE role_permissions (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_id        BIGINT UNSIGNED NOT NULL,
  permission_id  BIGINT UNSIGNED NOT NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_role_permission (role_id, permission_id),
  KEY idx_role_permissions_permission (permission_id),
  CONSTRAINT fk_role_permissions_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_role_permissions_permission FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE departments (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name         VARCHAR(80)  NOT NULL,
  slug         VARCHAR(80)  NOT NULL,
  description  VARCHAR(255) NULL,
  status       ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_departments_slug (slug),
  UNIQUE KEY uq_departments_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE users (
  id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                  CHAR(36)     NOT NULL,     -- public identifier used in URLs / API
  full_name             VARCHAR(120) NOT NULL,
  email                 VARCHAR(190) NOT NULL,
  username              VARCHAR(40)  NULL,
  phone                 VARCHAR(30)  NULL,
  password_hash         VARCHAR(255) NOT NULL,     -- password_hash() output; never plain text
  must_change_password  TINYINT(1)   NOT NULL DEFAULT 0,
  profile_photo         VARCHAR(255) NULL,         -- path under storage/uploads
  role_id               BIGINT UNSIGNED NOT NULL,
  department_id         BIGINT UNSIGNED NULL,
  job_title             VARCHAR(100) NULL,
  employee_code         VARCHAR(20)  NULL,         -- e.g. AGT-2001 for staff
  city                  VARCHAR(80)  NULL,
  -- Soft delete is deleted_at (status is kept so a delete can be undone exactly).
  status                ENUM('active','inactive','pending','suspended') NOT NULL DEFAULT 'active',
  -- The primary Super Admin can't be deleted or disabled through the API.
  is_protected          TINYINT(1)   NOT NULL DEFAULT 0,
  last_login_at         DATETIME NULL,
  last_activity_at      DATETIME NULL,
  created_by            BIGINT UNSIGNED NULL,
  deleted_at            DATETIME NULL,
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_uuid (uuid),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_employee_code (employee_code),
  KEY idx_users_role (role_id),
  KEY idx_users_department (department_id),
  KEY idx_users_status (status),
  KEY idx_users_created_at (created_at),
  KEY idx_users_last_login (last_login_at),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT,
  CONSTRAINT fk_users_department FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE SET NULL,
  CONSTRAINT fk_users_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_sessions (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id           BIGINT UNSIGNED NOT NULL,
  token_hash        CHAR(64)  NOT NULL,   -- SHA-256 of the session token; the raw token only lives in the cookie
  csrf_hash         CHAR(64)  NOT NULL,   -- SHA-256 of the CSRF token sent in X-CSRF-Token
  portal            ENUM('super_admin','common') NOT NULL,
  remember          TINYINT(1) NOT NULL DEFAULT 0,
  expires_at        DATETIME  NOT NULL,
  ip_address        VARCHAR(45)  NULL,
  user_agent        VARCHAR(255) NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_activity_at  DATETIME  NULL,
  revoked_at        DATETIME  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_sessions_token (token_hash),
  KEY idx_user_sessions_user (user_id),
  KEY idx_user_sessions_expires (expires_at),
  CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Failed / successful sign-in attempts, for rate limiting.
CREATE TABLE login_attempts (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email         VARCHAR(190) NOT NULL,
  ip_address    VARCHAR(45)  NULL,
  portal        ENUM('super_admin','common') NOT NULL,
  success       TINYINT(1)   NOT NULL DEFAULT 0,
  attempted_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_login_attempts_email (email, attempted_at),
  KEY idx_login_attempts_ip (ip_address, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Who did what. user_id is the actor; target_* is the record acted on (if any).
CREATE TABLE user_activity_logs (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NULL,
  action       VARCHAR(80)  NOT NULL,     -- e.g. team.member_created
  module       VARCHAR(50)  NOT NULL,     -- e.g. team, auth, roles
  description  VARCHAR(500) NOT NULL,
  target_type  VARCHAR(50)  NULL,
  target_id    BIGINT UNSIGNED NULL,
  metadata     LONGTEXT NULL CHECK (metadata IS NULL OR JSON_VALID(metadata)),
  ip_address   VARCHAR(45)  NULL,
  user_agent   VARCHAR(255) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_activity_user (user_id, created_at),
  KEY idx_activity_target (target_type, target_id, created_at),
  KEY idx_activity_module (module, created_at),
  CONSTRAINT fk_activity_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- For a future emailed reset-link flow (Team "reset password" sets a temporary password today).
CREATE TABLE password_reset_tokens (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  token_hash  CHAR(64) NOT NULL,
  expires_at  DATETIME NOT NULL,
  used_at     DATETIME NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_password_reset_token (token_hash),
  KEY idx_password_reset_user (user_id),
  CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
