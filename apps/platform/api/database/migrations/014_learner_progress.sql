-- =============================================================================
-- 014 — Learner progress. Courses have no lessons: their content is the syllabus staff keep in
-- `courses.modules` (title, hours, topics). Learners mark syllabus modules as studied in the
-- learner portal; one row here per studied module of an enrollment. The course progress shown
-- everywhere stays `enrollments.progress`, recalculated by EnrollmentService from these rows.
--
-- A row is matched to the syllabus by position and title: if staff rename or reorder a module,
-- that module simply counts as not studied until the learner marks it again. Rows are removed
-- with their enrollment. Completing the enrollment stays a staff action (enrollments.complete).
-- =============================================================================

SET @lp_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = IF(@@SESSION.sql_mode = '', 'STRICT_ALL_TABLES', CONCAT(@@SESSION.sql_mode, ',STRICT_ALL_TABLES'));

CREATE TABLE IF NOT EXISTS enrollment_module_progress (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  -- 1-based position in courses.modules when it was studied, and that module's title then.
  module_no     SMALLINT UNSIGNED NOT NULL,
  module_title  VARCHAR(150) NOT NULL,
  completed_at  DATETIME NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_enrollment_module (enrollment_id, module_no),
  KEY idx_enrollment_module_completed (enrollment_id, completed_at),
  CONSTRAINT fk_enrollment_module_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollments (id) ON DELETE CASCADE,
  CONSTRAINT chk_enrollment_module_no CHECK (module_no BETWEEN 1 AND 50)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET SESSION sql_mode = @lp_sql_mode;
