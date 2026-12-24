-- 015: per-user account preferences (Settings) — non-destructive.
--
-- One JSON document per user with the portal preferences that change something in the app
-- (Admin start page / unsaved-changes guard / display, Sales Agent course order / lead priority /
-- display, learner course view / resume). Validated per portal by AccountService; notification
-- preferences stay in notification_preferences (013). Rows go with their user.

SET @prefs_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id     BIGINT UNSIGNED NOT NULL,
  preferences LONGTEXT NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_user_preferences_json CHECK (json_valid(preferences))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET SESSION sql_mode = @prefs_sql_mode;
