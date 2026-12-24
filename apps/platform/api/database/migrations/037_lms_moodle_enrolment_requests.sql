-- 037 — Controlled Moodle enrolment execution (Stage L5, docs/architecture/PHASE_L5_IMPLEMENTATION_REPORT.md) —
-- non-destructive: three new tables. Existing tables, rows, switches (all OFF), platform orders and enrolments, the
-- Stage L4 tables and the existing JSON LMS connector (lms_user_map, lms_enrollments, ...) are unchanged.
--
--   lms_moodle_enrolment_requests        one row per logical enrolment: TST Platform learner + platform enrolment
--                                        (+ its order, if it was bought) -> Moodle user + Moodle course, under ONE
--                                        deterministic operation key (the same key lms_operations and the ownership
--                                        table use), so the same enrolment can never be prepared or sent twice.
--                                        States: pending (prepared, not validated), blocked (a mandatory check failed
--                                        or was unavailable; reasons in last_checks), ready (every check passed),
--                                        submitting (the single Moodle request is in flight), succeeded (Moodle
--                                        confirmed, and a read-back saw the enrolment), failed (Moodle refused, nothing
--                                        was applied), uncertain (no reliable answer: NEVER retried automatically),
--                                        reconciled_enrolled (an uncertain write, after which Moodle shows an
--                                        enrolment: not treated as platform-created).
--                                        moodle_confirmed_at = when Moodle answered the enrolment request with its
--                                        success confirmation (set even if the read-back then could not confirm it).
--                                        live_pair = "moodle user:moodle course" while submitting / uncertain /
--                                        succeeded / reconciled_enrolled, NULL otherwise: its UNIQUE key stops a second
--                                        request for the same Moodle user and course being sent or counted twice.
--   lms_moodle_enrolment_request_events  append-only audit history of every request (who, when, what, short reason).
--   lms_moodle_enrolment_settings        one row: the Moodle role ID to assign (the Student role ID given by the TST
--                                        LMS administrator; never assumed), who set it and when.
-- The separate enrolment execution switch is a server setting, LMS_ENROLMENT_EXECUTION_ALLOWED (default false), not
-- a table row: it can't be switched on from the browser.
-- Never stored: a token, a Moodle response body, a learner's name or email address.

SET @lms037_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS lms_moodle_enrolment_requests (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  operation_key       VARCHAR(120)    NOT NULL,
  student_id          BIGINT UNSIGNED NOT NULL,
  enrollment_id       BIGINT UNSIGNED NOT NULL,
  order_id            BIGINT UNSIGNED NULL,
  platform_course_id  BIGINT UNSIGNED NOT NULL,
  mapping_id          BIGINT UNSIGNED NULL,
  moodle_user_id      BIGINT UNSIGNED NOT NULL,
  moodle_course_id    BIGINT UNSIGNED NOT NULL,
  state               VARCHAR(24)     NOT NULL DEFAULT 'pending',
  live_pair           VARCHAR(41)     NULL,
  attempts            INT UNSIGNED    NOT NULL DEFAULT 0,
  last_checks         LONGTEXT        NULL,
  last_message        VARCHAR(255)    NULL,
  ownership_id        BIGINT UNSIGNED NULL,
  prepared_by         BIGINT UNSIGNED NULL,
  prepared_at         DATETIME        NOT NULL,
  validated_at        DATETIME        NULL,
  last_attempt_at     DATETIME        NULL,
  last_attempt_by     BIGINT UNSIGNED NULL,
  moodle_confirmed_at DATETIME        NULL,
  completed_at        DATETIME        NULL,
  reconciled_at       DATETIME        NULL,
  reconciled_by       BIGINT UNSIGNED NULL,
  updated_at          DATETIME        NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_moodle_enrolment_requests_key (operation_key),
  UNIQUE KEY uq_lms_moodle_enrolment_requests_live (live_pair),
  KEY idx_lms_moodle_enrolment_requests_state (state, updated_at),
  KEY idx_lms_moodle_enrolment_requests_enrollment (enrollment_id),
  KEY idx_lms_moodle_enrolment_requests_pair (moodle_user_id, moodle_course_id),
  CONSTRAINT chk_lms_moodle_enrolment_requests_state CHECK (state IN ('pending', 'blocked', 'ready', 'submitting', 'succeeded', 'failed', 'uncertain', 'reconciled_enrolled')),
  CONSTRAINT chk_lms_moodle_enrolment_requests_live CHECK (
    (state IN ('submitting', 'uncertain', 'succeeded', 'reconciled_enrolled') AND live_pair IS NOT NULL AND live_pair = CONCAT(moodle_user_id, ':', moodle_course_id))
    OR (state IN ('pending', 'blocked', 'ready', 'failed') AND live_pair IS NULL)),
  CONSTRAINT chk_lms_moodle_enrolment_requests_ids CHECK (moodle_user_id >= 1 AND moodle_course_id >= 2),
  CONSTRAINT chk_lms_moodle_enrolment_requests_checks CHECK (last_checks IS NULL OR JSON_VALID(last_checks)),
  CONSTRAINT fk_lms_moodle_enrolment_requests_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lms_moodle_enrolment_requests_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lms_moodle_enrolment_requests_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lms_moodle_enrolment_requests_course FOREIGN KEY (platform_course_id) REFERENCES courses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lms_moodle_enrolment_requests_mapping FOREIGN KEY (mapping_id) REFERENCES lms_moodle_course_map (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_enrolment_requests_ownership FOREIGN KEY (ownership_id) REFERENCES lms_moodle_enrolment_ownership (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_enrolment_requests_prepared_by FOREIGN KEY (prepared_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_enrolment_requests_attempt_by FOREIGN KEY (last_attempt_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_enrolment_requests_reconciled_by FOREIGN KEY (reconciled_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_enrolment_request_events (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id     BIGINT UNSIGNED NOT NULL,
  action         VARCHAR(32)     NOT NULL,
  state_after    VARCHAR(24)     NOT NULL,
  message        VARCHAR(255)    NULL,
  actor_user_id  BIGINT UNSIGNED NULL,
  created_at     DATETIME        NOT NULL,
  PRIMARY KEY (id),
  KEY idx_lms_moodle_enrolment_request_events_request (request_id, id),
  CONSTRAINT chk_lms_moodle_enrolment_request_events_action CHECK (action IN ('prepared', 'validated', 'blocked', 'refused', 'submitted', 'succeeded', 'failed', 'uncertain',
    'ownership_recorded', 'ownership_not_recorded', 'reconciled_enrolled', 'reconciled_not_enrolled', 'reconcile_inconclusive')),
  CONSTRAINT fk_lms_moodle_enrolment_request_events_request FOREIGN KEY (request_id) REFERENCES lms_moodle_enrolment_requests (id) ON DELETE CASCADE,
  CONSTRAINT fk_lms_moodle_enrolment_request_events_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_enrolment_settings (
  id           TINYINT UNSIGNED NOT NULL,
  role_id      INT UNSIGNED     NULL,
  role_set_by  BIGINT UNSIGNED  NULL,
  role_set_at  DATETIME         NULL,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_lms_moodle_enrolment_settings_single CHECK (id = 1),
  CONSTRAINT chk_lms_moodle_enrolment_settings_role CHECK (role_id IS NULL OR role_id >= 1),
  CONSTRAINT fk_lms_moodle_enrolment_settings_set_by FOREIGN KEY (role_set_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO lms_moodle_enrolment_settings (id) VALUES (1);

SET SESSION sql_mode = @lms037_sql_mode;
