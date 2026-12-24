-- 038 — Moodle completion tracking & learner progress (Stage L6, docs/architecture/PHASE_L6_IMPLEMENTATION_REPORT.md) —
-- non-destructive: four new tables. Existing tables, rows, switches (all OFF), platform enrolments, platform progress,
-- KPI data and the Stage L1–L5 tables are unchanged. Read-only towards Moodle: nothing here is ever sent to Moodle.
--
--   lms_moodle_learner_links    one row per platform learner linked to an EXISTING Moodle user ID (entered by the
--                               Super Admin). The link is checked against Moodle at every progress sync (the account
--                               exists and its email address matches the platform learner's); never matched by name.
--   lms_moodle_progress         one row per platform learner and Moodle-mapped platform course (UNIQUE pair, so a sync
--                               updates rows and never duplicates them). state: complete | incomplete | unavailable
--                               (Moodle answered, but has no completion data: tracking off, no criteria, learner not
--                               tracked) | unknown (identity or mapping not verified, or Moodle withheld the data).
--                               percentage only when Moodle supplied a usable value; no completion date (Moodle's web
--                               services do not provide one) and no last-access date (not approved). state_at = when
--                               Moodle last reported the state; a failed read keeps it and records last_error instead.
--   lms_moodle_progress_syncs   one row per manual sync (who, when, Moodle release, counts). running_slot is UNIQUE:
--                               one sync at a time.
--   lms_moodle_progress_settings one row: the retention period chosen by the Super Admin.
-- Never stored: a token, a Moodle answer, a learner's name, email address, grades, answers, messages or activity.
-- Learner and enrolment rows CASCADE: progress is derived data and must not outlive the learner or block deletion.

SET @lms038_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS lms_moodle_learner_links (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id      BIGINT UNSIGNED NOT NULL,
  moodle_user_id  BIGINT UNSIGNED NOT NULL,
  verify_state    VARCHAR(12)     NOT NULL DEFAULT 'unverified',
  verify_message  VARCHAR(255)    NULL,
  verified_at     DATETIME        NULL,
  checked_at      DATETIME        NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME        NOT NULL,
  updated_at      DATETIME        NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_moodle_learner_links_student (student_id),
  UNIQUE KEY uq_lms_moodle_learner_links_moodle_user (moodle_user_id),
  CONSTRAINT chk_lms_moodle_learner_links_state CHECK (verify_state IN ('unverified', 'verified', 'failed')),
  CONSTRAINT chk_lms_moodle_learner_links_user CHECK (moodle_user_id >= 1),
  CONSTRAINT chk_lms_moodle_learner_links_verified CHECK (verify_state <> 'verified' OR verified_at IS NOT NULL),
  CONSTRAINT fk_lms_moodle_learner_links_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_lms_moodle_learner_links_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_progress_syncs (
  id               BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  status           VARCHAR(10)      NOT NULL DEFAULT 'running',
  running_slot     TINYINT UNSIGNED NULL,
  started_at       DATETIME         NOT NULL,
  lock_expires_at  DATETIME         NOT NULL,
  finished_at      DATETIME         NULL,
  duration_ms      INT UNSIGNED     NULL,
  actor_user_id    BIGINT UNSIGNED  NULL,
  source           VARCHAR(20)      NOT NULL DEFAULT 'Moodle LMS',
  site_url         VARCHAR(255)     NULL,
  site_release     VARCHAR(100)     NULL,
  rows_total       INT UNSIGNED     NOT NULL DEFAULT 0,
  rows_read        INT UNSIGNED     NOT NULL DEFAULT 0,
  rows_failed      INT UNSIGNED     NOT NULL DEFAULT 0,
  rows_remaining   INT UNSIGNED     NOT NULL DEFAULT 0,
  learners_read    INT UNSIGNED     NOT NULL DEFAULT 0,
  count_complete   INT UNSIGNED     NOT NULL DEFAULT 0,
  count_incomplete INT UNSIGNED     NOT NULL DEFAULT 0,
  count_unavailable INT UNSIGNED    NOT NULL DEFAULT 0,
  count_unknown    INT UNSIGNED     NOT NULL DEFAULT 0,
  requests         SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  retries          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  message          VARCHAR(255)     NULL,
  lms_errorcode    VARCHAR(60)      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_moodle_progress_syncs_running (running_slot),
  KEY idx_lms_moodle_progress_syncs_status (status, finished_at),
  CONSTRAINT chk_lms_moodle_progress_syncs_status CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
  -- IS NOT NULL keeps the check from passing on NULL (a CHECK accepts an unknown result).
  CONSTRAINT chk_lms_moodle_progress_syncs_slot CHECK ((status = 'running' AND running_slot IS NOT NULL AND running_slot = 1) OR (status <> 'running' AND running_slot IS NULL)),
  CONSTRAINT fk_lms_moodle_progress_syncs_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_progress (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id          BIGINT UNSIGNED NOT NULL,
  platform_course_id  BIGINT UNSIGNED NOT NULL,
  enrollment_id       BIGINT UNSIGNED NULL,
  link_id             BIGINT UNSIGNED NULL,
  mapping_id          BIGINT UNSIGNED NULL,
  moodle_course_id    BIGINT UNSIGNED NULL,
  state               VARCHAR(12)     NOT NULL DEFAULT 'unknown',
  reason              VARCHAR(32)     NULL,
  message             VARCHAR(255)    NULL,
  percentage          DECIMAL(5,2)    NULL,
  state_at            DATETIME        NULL,
  state_sync_id       BIGINT UNSIGNED NULL,
  last_error          VARCHAR(255)    NULL,
  last_error_at       DATETIME        NULL,
  checked_at          DATETIME        NOT NULL,
  created_at          DATETIME        NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_moodle_progress_pair (student_id, platform_course_id),
  KEY idx_lms_moodle_progress_state (state, checked_at),
  KEY idx_lms_moodle_progress_checked (checked_at),
  CONSTRAINT chk_lms_moodle_progress_state CHECK (state IN ('complete', 'incomplete', 'unavailable', 'unknown')),
  CONSTRAINT chk_lms_moodle_progress_percentage CHECK (percentage IS NULL OR (percentage >= 0 AND percentage <= 100 AND state IN ('complete', 'incomplete'))),
  CONSTRAINT chk_lms_moodle_progress_reason CHECK (state IN ('complete', 'incomplete') OR reason IS NOT NULL),
  CONSTRAINT chk_lms_moodle_progress_course CHECK (moodle_course_id IS NULL OR moodle_course_id >= 2),
  CONSTRAINT fk_lms_moodle_progress_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_lms_moodle_progress_course FOREIGN KEY (platform_course_id) REFERENCES courses (id) ON DELETE CASCADE,
  CONSTRAINT fk_lms_moodle_progress_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollments (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_progress_link FOREIGN KEY (link_id) REFERENCES lms_moodle_learner_links (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_progress_mapping FOREIGN KEY (mapping_id) REFERENCES lms_moodle_course_map (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_progress_sync FOREIGN KEY (state_sync_id) REFERENCES lms_moodle_progress_syncs (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_progress_settings (
  id              TINYINT UNSIGNED  NOT NULL,
  retention_days  SMALLINT UNSIGNED NOT NULL DEFAULT 365,
  set_by          BIGINT UNSIGNED   NULL,
  set_at          DATETIME          NULL,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_lms_moodle_progress_settings_single CHECK (id = 1),
  CONSTRAINT chk_lms_moodle_progress_settings_days CHECK (retention_days BETWEEN 30 AND 1825),
  CONSTRAINT fk_lms_moodle_progress_settings_set_by FOREIGN KEY (set_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO lms_moodle_progress_settings (id) VALUES (1);

SET SESSION sql_mode = @lms038_sql_mode;
