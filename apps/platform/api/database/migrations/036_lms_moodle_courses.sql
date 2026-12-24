-- 036 — Moodle course catalogue, course mapping, enrolment safety and ownership (Stage L4,
-- docs/architecture/PHASE_L4_IMPLEMENTATION_REPORT.md) — non-destructive: five new tables. Existing tables, rows,
-- switches (all OFF), platform course IDs and the existing JSON LMS connector (lms_course_map etc.) are unchanged.
--
--   lms_moodle_courses               read-only copy of the Moodle course catalogue, for searching and mapping: course
--                                    ID, full and short name, category, visibility, start and end dates. Nothing
--                                    else Moodle sends (summaries, teachers' names, files) is stored. `present` = seen
--                                    in the last successful refresh.
--   lms_moodle_course_map            TST Platform course -> Moodle course. One row per platform course (UNIQUE), so a
--                                    platform course never points at two Moodle courses. active_moodle_course_id is
--                                    the Moodle course ID while the mapping is active and NULL otherwise: its UNIQUE
--                                    key stops two active mappings sharing a Moodle course (the CHECK keeps it in
--                                    step with status). Who created and last changed it, and when.
--   lms_moodle_course_map_events     append-only history of every mapping change (who, when, from, to).
--   lms_moodle_enrolment_ownership   enrolments the TST Platform itself created in Moodle. Written ONLY after a
--                                    confirmed successful platform enrolment operation (lms_operations status
--                                    'succeeded'); nothing writes it in Stage L4, which never enrols. An existing
--                                    Moodle enrolment is never recorded here. owned_pair (Moodle user:course while
--                                    owned) stops two ownership records for the same enrolment.
--   lms_moodle_course_settings       one row: the Super Admin's confirmation that the enrolment service account can
--                                    see every participant (tied to the site address and token it was given for),
--                                    and the state of the last catalogue refresh.
-- Never stored: a token, a Moodle response body, a learner's name or email address.

SET @lms036_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS lms_moodle_courses (
  moodle_course_id  BIGINT UNSIGNED NOT NULL,
  fullname          VARCHAR(255)    NOT NULL,
  shortname         VARCHAR(255)    NOT NULL,
  category_id       BIGINT UNSIGNED NULL,
  category_name     VARCHAR(255)    NULL,
  visible           TINYINT(1)      NULL,
  start_date        DATETIME        NULL,
  end_date          DATETIME        NULL,
  details_verified  TINYINT(1)      NOT NULL DEFAULT 0,
  present           TINYINT(1)      NOT NULL DEFAULT 1,
  first_seen_at     DATETIME        NOT NULL,
  last_seen_at      DATETIME        NOT NULL,
  PRIMARY KEY (moodle_course_id),
  KEY idx_lms_moodle_courses_present (present, fullname)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_course_map (
  id                       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  platform_course_id       BIGINT UNSIGNED NOT NULL,
  moodle_course_id         BIGINT UNSIGNED NOT NULL,
  status                   VARCHAR(10)     NOT NULL DEFAULT 'active',
  active_moodle_course_id  BIGINT UNSIGNED NULL,
  moodle_fullname          VARCHAR(255)    NULL,
  moodle_shortname         VARCHAR(255)    NULL,
  verified_at              DATETIME        NOT NULL,
  note                     VARCHAR(255)    NULL,
  created_by               BIGINT UNSIGNED NULL,
  created_at               DATETIME        NOT NULL,
  updated_by               BIGINT UNSIGNED NULL,
  updated_at               DATETIME        NULL,
  deactivated_by           BIGINT UNSIGNED NULL,
  deactivated_at           DATETIME        NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_moodle_course_map_platform (platform_course_id),
  UNIQUE KEY uq_lms_moodle_course_map_active_moodle (active_moodle_course_id),
  KEY idx_lms_moodle_course_map_moodle (moodle_course_id),
  CONSTRAINT chk_lms_moodle_course_map_status CHECK (
    (status = 'active' AND active_moodle_course_id IS NOT NULL AND active_moodle_course_id = moodle_course_id) OR (status = 'inactive' AND active_moodle_course_id IS NULL)),
  CONSTRAINT fk_lms_moodle_course_map_course FOREIGN KEY (platform_course_id) REFERENCES courses (id) ON DELETE CASCADE,
  CONSTRAINT fk_lms_moodle_course_map_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_course_map_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_lms_moodle_course_map_deactivated_by FOREIGN KEY (deactivated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_course_map_events (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mapping_id             BIGINT UNSIGNED NOT NULL,
  action                 VARCHAR(12)     NOT NULL,
  from_moodle_course_id  BIGINT UNSIGNED NULL,
  to_moodle_course_id    BIGINT UNSIGNED NULL,
  note                   VARCHAR(255)    NULL,
  actor_user_id          BIGINT UNSIGNED NULL,
  created_at             DATETIME        NOT NULL,
  PRIMARY KEY (id),
  KEY idx_lms_moodle_course_map_events_mapping (mapping_id, id),
  CONSTRAINT chk_lms_moodle_course_map_events_action CHECK (action IN ('created', 'changed', 'deactivated', 'reactivated')),
  CONSTRAINT fk_lms_moodle_course_map_events_mapping FOREIGN KEY (mapping_id) REFERENCES lms_moodle_course_map (id) ON DELETE CASCADE,
  CONSTRAINT fk_lms_moodle_course_map_events_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_enrolment_ownership (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  moodle_user_id    BIGINT UNSIGNED NOT NULL,
  moodle_course_id  BIGINT UNSIGNED NOT NULL,
  student_id        BIGINT UNSIGNED NOT NULL,
  enrollment_id     BIGINT UNSIGNED NULL,
  order_id          BIGINT UNSIGNED NULL,
  operation_key     VARCHAR(120)    NOT NULL,
  status            VARCHAR(10)     NOT NULL DEFAULT 'owned',
  owned_pair        VARCHAR(41)     NULL,
  enrolled_at       DATETIME        NOT NULL,
  created_at        DATETIME        NOT NULL,
  released_at       DATETIME        NULL,
  released_by       BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_moodle_enrolment_ownership_operation (operation_key),
  UNIQUE KEY uq_lms_moodle_enrolment_ownership_pair (owned_pair),
  KEY idx_lms_moodle_enrolment_ownership_student (student_id),
  CONSTRAINT chk_lms_moodle_enrolment_ownership_status CHECK (
    (status = 'owned' AND owned_pair IS NOT NULL AND owned_pair = CONCAT(moodle_user_id, ':', moodle_course_id)) OR (status = 'released' AND owned_pair IS NULL)),
  CONSTRAINT chk_lms_moodle_enrolment_ownership_ref CHECK (enrollment_id IS NOT NULL OR order_id IS NOT NULL),
  CONSTRAINT fk_lms_moodle_enrolment_ownership_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lms_moodle_enrolment_ownership_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lms_moodle_enrolment_ownership_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_lms_moodle_enrolment_ownership_operation FOREIGN KEY (operation_key) REFERENCES lms_operations (operation_key) ON DELETE RESTRICT,
  CONSTRAINT fk_lms_moodle_enrolment_ownership_released_by FOREIGN KEY (released_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lms_moodle_course_settings (
  id                       TINYINT UNSIGNED NOT NULL,
  visibility_confirmed_at  DATETIME        NULL,
  visibility_confirmed_by  BIGINT UNSIGNED NULL,
  visibility_site_url      VARCHAR(255)    NULL,
  visibility_token_ref     CHAR(16)        NULL,
  catalogue_refreshed_at   DATETIME        NULL,
  catalogue_refresh_ok     TINYINT(1)      NULL,
  catalogue_message        VARCHAR(255)    NULL,
  catalogue_success_at     DATETIME        NULL,
  catalogue_courses        INT UNSIGNED    NULL,
  updated_at               TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_lms_moodle_course_settings_single CHECK (id = 1),
  CONSTRAINT fk_lms_moodle_course_settings_confirmed_by FOREIGN KEY (visibility_confirmed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO lms_moodle_course_settings (id) VALUES (1);

SET SESSION sql_mode = @lms036_sql_mode;
