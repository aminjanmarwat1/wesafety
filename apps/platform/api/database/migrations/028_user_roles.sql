-- 028 — Additional roles per user (Stage 1.3.2, docs/architecture/PHASE_1_3_2_IMPLEMENTATION_REPORT.md).
--
-- users.role_id stays every user's PRIMARY role, exactly as before: nothing is copied or moved, so every
-- existing account keeps its current access. This table holds only ADDITIONAL roles granted by a Super
-- Admin. A user's effective roles = the primary role + the additional grants that are allowed and active,
-- resolved on the server by App\Services\RoleResolver on every request. One row per (user, role), so a
-- duplicate grant is impossible. Grants and removals are recorded in user_activity_logs.
-- Rollback: database/rollbacks/028_user_roles.rollback.sql (run by hand; never applied automatically).

CREATE TABLE IF NOT EXISTS user_roles (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NOT NULL,
  role_id      BIGINT UNSIGNED NOT NULL,
  assigned_by  BIGINT UNSIGNED NULL,
  assigned_at  DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_roles_user_role (user_id, role_id),
  KEY idx_user_roles_role (role_id),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT,
  CONSTRAINT fk_user_roles_assigned_by FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Disabled roles grant nothing (RoleResolver). The Super Admin role must therefore never be disabled:
-- that would lock every Super Admin out of the platform.
ALTER TABLE roles ADD CONSTRAINT chk_roles_super_admin_active CHECK (slug <> 'super_admin' OR status = 'active');
