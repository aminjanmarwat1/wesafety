-- 033 — Moodle integration foundation (Stage L1, docs/architecture/PHASE_L1_IMPLEMENTATION_REPORT.md) — non-destructive.
--
-- The TST LMS (Moodle, tst.edu.vn) is reached only by the PHP API, through Moodle's REST web services.
--   lms_moodle_settings      one row: the Moodle site address, the connection token ENCRYPTED (AES-256-GCM via
--                            LmsCrypto / LMS_ENCRYPTION_KEY) with its last 4 characters for display, the version the
--                            Super Admin expects, and what the last connection test reported (release, functions).
--   lms_moodle_capabilities  one row per capability; every switch starts OFF. A capability may carry its own token
--                            (least privilege); NULL means it uses the connection token.
--   lms_operations           retry-safe operation identifiers: one row per logical operation (unique key), so a
--                            retry never sends the same operation twice once it succeeded or may have succeeded.
--   lms_health_checks        connection test / health history (kept 90 days by database/lms-retention.php).
--   lms_sync_log (existing)  gains capability, operation key, HTTP status, Moodle error code and duration
--                            (additive, nullable; existing rows and the existing LMS connector are unchanged).
-- Nothing here stores a token in clear text, a Moodle response body, or learner personal data.

SET @lms033_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS lms_moodle_settings (
  id                 TINYINT UNSIGNED NOT NULL,
  base_url           VARCHAR(255) NULL,
  token_encrypted    TEXT         NULL,
  token_last4        CHAR(4)      NULL,
  token_updated_at   DATETIME     NULL,
  expected_version   VARCHAR(40)  NULL,
  site_release       VARCHAR(100) NULL,
  site_version       VARCHAR(40)  NULL,
  site_functions     TEXT         NULL,
  last_test_at       DATETIME     NULL,
  last_test_ok       TINYINT(1)   NULL,
  last_test_message  VARCHAR(255) NULL,
  last_success_at    DATETIME     NULL,
  updated_by         BIGINT UNSIGNED NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_lms_moodle_settings_single CHECK (id = 1),
  CONSTRAINT fk_lms_moodle_settings_user FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_capabilities (
  capability         VARCHAR(30)  NOT NULL,
  enabled            TINYINT(1)   NOT NULL DEFAULT 0,
  token_encrypted    TEXT         NULL,
  token_last4        CHAR(4)      NULL,
  token_updated_at   DATETIME     NULL,
  last_test_at       DATETIME     NULL,
  last_test_ok       TINYINT(1)   NULL,
  last_test_message  VARCHAR(255) NULL,
  missing_functions  VARCHAR(1000) NULL,
  excess_functions   VARCHAR(1000) NULL,
  enabled_at         DATETIME     NULL,
  enabled_by         BIGINT UNSIGNED NULL,
  updated_by         BIGINT UNSIGNED NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (capability),
  CONSTRAINT fk_lms_moodle_cap_enabled_by FOREIGN KEY (enabled_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_cap_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every capability starts OFF.
INSERT IGNORE INTO lms_moodle_capabilities (capability, enabled) VALUES
  ('contact_subscription', 0), ('learner_lookup', 0), ('course_enrolment', 0), ('kpi_reporting', 0), ('wesafety_reporting', 0);

CREATE TABLE IF NOT EXISTS lms_operations (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  operation_key     VARCHAR(120) NOT NULL,
  capability        VARCHAR(30)  NOT NULL,
  operation         VARCHAR(60)  NOT NULL,
  subject_ref       VARCHAR(100) NULL,
  status            ENUM('processing','succeeded','failed','unknown') NOT NULL DEFAULT 'processing',
  attempts          INT UNSIGNED NOT NULL DEFAULT 0,
  last_error        VARCHAR(255) NULL,
  last_errorcode    VARCHAR(60)  NULL,
  result_ref        VARCHAR(100) NULL,
  first_attempt_at  DATETIME     NOT NULL,
  last_attempt_at   DATETIME     NOT NULL,
  completed_at      DATETIME     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_operations_key (operation_key),
  KEY idx_lms_operations_status (status, last_attempt_at),
  KEY idx_lms_operations_capability (capability, last_attempt_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_health_checks (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  capability    VARCHAR(30)  NOT NULL,
  checked_at    DATETIME     NOT NULL,
  ok            TINYINT(1)   NOT NULL,
  latency_ms    INT UNSIGNED NULL,
  http_status   SMALLINT     NULL,
  lms_errorcode VARCHAR(60)  NULL,
  message       VARCHAR(255) NULL,
  PRIMARY KEY (id),
  KEY idx_lms_health_checked (checked_at),
  KEY idx_lms_health_capability (capability, checked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE lms_sync_log
  ADD COLUMN capability    VARCHAR(30)  NULL AFTER operation,
  ADD COLUMN operation_key VARCHAR(120) NULL AFTER capability,
  ADD COLUMN http_status   SMALLINT     NULL AFTER message,
  ADD COLUMN lms_errorcode VARCHAR(60)  NULL AFTER http_status,
  ADD COLUMN duration_ms   INT UNSIGNED NULL AFTER lms_errorcode,
  ADD KEY idx_lms_sync_log_capability (capability, created_at);

SET SESSION sql_mode = @lms033_sql_mode;
