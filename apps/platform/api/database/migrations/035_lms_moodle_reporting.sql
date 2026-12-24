-- 035 — Moodle read-only reporting (Stage L3, docs/architecture/PHASE_L3_IMPLEMENTATION_REPORT.md) — non-destructive:
-- two new tables. Existing tables, rows, switches (all OFF) and platform KPI data are unchanged.
--
--   lms_moodle_report_metrics  one row per Moodle metric: which Moodle Report Builder report (ID) it is read from,
--                              set by the Super Admin. A report can serve one metric only (UNIQUE), so the same
--                              report is never counted twice. confirmed_at/by: course completions are read only after
--                              the Super Admin confirmed completion tracking is on in the TST LMS (X6).
--   lms_moodle_report_syncs    one row per manual sync ("Sync Now"). A succeeded row is a snapshot of aggregate
--                              totals; the newest succeeded row is what Moodle Analytics shows, so a failed sync never
--                              replaces it. running_slot is 1 while a sync runs and NULL after: the UNIQUE key lets
--                              only one sync run at a time (a crashed one is released after lock_expires_at).
-- Stored per metric: status, the validated count (or NULL when unavailable), the report ID and a message. Never a
-- Moodle response body, a report row, a learner's name, email address or ID, or a token.

SET @lms035_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS lms_moodle_report_metrics (
  metric        VARCHAR(40)     NOT NULL,
  report_id     INT UNSIGNED    NULL,
  confirmed_at  DATETIME        NULL,
  confirmed_by  BIGINT UNSIGNED NULL,
  updated_by    BIGINT UNSIGNED NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (metric),
  UNIQUE KEY uq_lms_moodle_report_metrics_report (report_id),
  CONSTRAINT fk_lms_moodle_report_metrics_confirmed_by FOREIGN KEY (confirmed_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_report_metrics_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO lms_moodle_report_metrics (metric) VALUES
  ('learners_total'), ('learners_active'), ('learners_suspended'),
  ('courses_total'), ('courses_active'), ('courses_inactive'),
  ('enrolments_total'), ('completions_total');

CREATE TABLE IF NOT EXISTS lms_moodle_report_syncs (
  id               BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  status           VARCHAR(12)      NOT NULL,
  running_slot     TINYINT UNSIGNED NULL,
  trigger_type     VARCHAR(12)      NOT NULL DEFAULT 'manual',
  started_at       DATETIME         NOT NULL,
  lock_expires_at  DATETIME         NOT NULL,
  finished_at      DATETIME         NULL,
  duration_ms      INT UNSIGNED     NULL,
  requests         SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  retries          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  site_url         VARCHAR(255)     NULL,
  site_release     VARCHAR(100)     NULL,
  period_start     DATETIME         NULL,
  period_end       DATETIME         NULL,
  metrics          TEXT             NULL,
  checks           TEXT             NULL,
  message          VARCHAR(255)     NULL,
  lms_errorcode    VARCHAR(60)      NULL,
  actor_user_id    BIGINT UNSIGNED  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_moodle_report_syncs_running (running_slot),
  KEY idx_lms_moodle_report_syncs_status (status, id),
  CONSTRAINT chk_lms_moodle_report_syncs_status CHECK (status IN ('running', 'succeeded', 'failed')),
  CONSTRAINT chk_lms_moodle_report_syncs_slot CHECK (running_slot IS NULL OR running_slot = 1),
  CONSTRAINT fk_lms_moodle_report_syncs_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET SESSION sql_mode = @lms035_sql_mode;
