-- 020: platform settings the Super Admin edits in Settings — non-destructive, no data.
--
-- One row (id = 1) holding a JSON document of the sections the Super Admin has saved:
-- password policy, session policy, failed sign-in policy, registration switches and the
-- organisation / support identity. Values never saved keep coming from config/app.php (.env).
-- PlatformSettingsService validates every value and applies the saved ones over the
-- configuration at the start of each API request, so the existing validators, session code
-- and sign-in throttle use them. Nothing secret is stored here (no passwords or keys).
-- The table starts empty: until a Super Admin saves, behaviour is exactly as before.

SET @ps_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS platform_settings (
  id          TINYINT UNSIGNED NOT NULL,
  settings    LONGTEXT NOT NULL,
  updated_by  BIGINT UNSIGNED NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_platform_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_platform_settings_single CHECK (id = 1),
  CONSTRAINT chk_platform_settings_json CHECK (json_valid(settings))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET SESSION sql_mode = @ps_sql_mode;
