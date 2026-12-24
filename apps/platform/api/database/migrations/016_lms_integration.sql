-- 016: external LMS integration — non-destructive.
--
-- The external LMS owns course content, learning progress and completion. TST keeps only what
-- commerce needs to hand a paid learner over to it:
--   lms_settings      one row: provider, base URL, the API key ENCRYPTED (AES-256-GCM, key in the
--                     server environment) and its last 4 characters for display — never returned
--   lms_course_map    TST course ↔ LMS course (one each way per provider) + sync metadata
--   lms_user_map      TST learner ↔ LMS user
--   lms_enrollments   the LMS counterpart of each TST enrollment: status, attempts, last error
--                     (one per enrollment; the deterministic reference tst-enrollment-{id})
--   lms_sync_log      what was attempted, by whom, and how it ended (never credentials)

SET @lms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS lms_settings (
  id                 TINYINT UNSIGNED NOT NULL,
  provider           VARCHAR(40)  NOT NULL DEFAULT 'custom',
  base_url           VARCHAR(255) NULL,
  api_key_encrypted  TEXT         NULL,
  api_key_last4      CHAR(4)      NULL,
  enabled            TINYINT(1)   NOT NULL DEFAULT 0,
  last_test_at       DATETIME     NULL,
  last_test_ok       TINYINT(1)   NULL,
  last_test_message  VARCHAR(255) NULL,
  updated_by         BIGINT UNSIGNED NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_lms_settings_single CHECK (id = 1),
  CONSTRAINT fk_lms_settings_user FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_course_map (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id       BIGINT UNSIGNED NOT NULL,
  lms_provider    VARCHAR(40)  NOT NULL,
  lms_course_id   VARCHAR(100) NOT NULL,
  lms_title       VARCHAR(255) NULL,
  lms_status      VARCHAR(40)  NULL,
  lms_url         VARCHAR(500) NULL,
  last_synced_at  DATETIME     NULL,
  sync_status     ENUM('ok','failed','missing') NOT NULL DEFAULT 'ok',
  sync_error      VARCHAR(255) NULL,
  mapped_by       BIGINT UNSIGNED NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_course_map_course (course_id),
  UNIQUE KEY uq_lms_course_map_lms (lms_provider, lms_course_id),
  CONSTRAINT fk_lms_course_map_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE,
  CONSTRAINT fk_lms_course_map_user FOREIGN KEY (mapped_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_user_map (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id      BIGINT UNSIGNED NOT NULL,
  lms_provider    VARCHAR(40)  NOT NULL,
  lms_user_id     VARCHAR(100) NOT NULL,
  lms_username    VARCHAR(190) NULL,
  lms_status      ENUM('linked','created') NOT NULL DEFAULT 'linked',
  last_synced_at  DATETIME     NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_user_map_student (student_id, lms_provider),
  UNIQUE KEY uq_lms_user_map_lms (lms_provider, lms_user_id),
  CONSTRAINT fk_lms_user_map_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_enrollments (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id    BIGINT UNSIGNED NOT NULL,
  external_ref     VARCHAR(60)  NOT NULL,
  lms_provider     VARCHAR(40)  NOT NULL,
  lms_course_id    VARCHAR(100) NULL,
  lms_user_id      VARCHAR(100) NULL,
  lms_enrollment_id VARCHAR(100) NULL,
  status           ENUM('pending','processing','enrolled','unenrolled','failed','not_mapped') NOT NULL DEFAULT 'pending',
  attempts         INT UNSIGNED NOT NULL DEFAULT 0,
  last_error       VARCHAR(255) NULL,
  last_attempt_at  DATETIME     NULL,
  synced_at        DATETIME     NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_enrollments_enrollment (enrollment_id),
  UNIQUE KEY uq_lms_enrollments_ref (external_ref),
  KEY idx_lms_enrollments_status (status),
  CONSTRAINT fk_lms_enrollments_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollments (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_sync_log (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  operation     VARCHAR(40)  NOT NULL,
  entity_type   VARCHAR(30)  NULL,
  entity_id     VARCHAR(60)  NULL,
  status        ENUM('ok','failed','skipped') NOT NULL,
  message       VARCHAR(255) NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  created_at    DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_lms_sync_log_created (created_at),
  KEY idx_lms_sync_log_entity (entity_type, entity_id),
  CONSTRAINT fk_lms_sync_log_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET SESSION sql_mode = @lms_sql_mode;
