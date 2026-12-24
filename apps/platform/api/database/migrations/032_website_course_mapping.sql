-- 032 — Website course mapping and course-enquiry classification (Stage 1.3.12,
-- docs/architecture/PHASE_1_3_12_IMPLEMENTATION_REPORT.md).
--
-- website_course_map: which EXISTING platform course (courses.id) a website course is sold as. One row per website
-- course ref ("global-…" / "training:…", from config/website_courses.json, generated from the website). Rows are
-- written only by the Super Admin (PUT /api/enquiries/courses, ref in the body); nothing is pre-filled, because platform course
-- ids differ between databases and no course or price may be invented. A website course without a row (or with a
-- NULL course_id) is "not linked": its enquiries keep the website course name and become leads without a course.
-- Deleting a platform course unlinks it (ON DELETE SET NULL).
--
-- website_enquiries (additive, nullable):
--   * website_course_ref — the website course the enquiry names, when the platform recognises it (from the form's
--     course reference, else the exact English / Vietnamese title). NULL = not recognised: the typed name in
--     course_interest is kept as before.
--   * course_request — what a course enquiry asks for: 'interest' (course-interest form), 'registration' (course
--     dialog with a fee the website publishes for that format and currency), 'quotation' (course dialog without a
--     published fee, e.g. every PKR request). NULL for other enquiry types.
-- Existing enquiries are classified once below with the same rule the intake uses for a course it cannot look up:
-- a course-interest enquiry is 'interest'; a quotation enquiry is 'registration' when the website stated a listed
-- fee in it (never in PKR, which has no published fees), otherwise 'quotation'. No other row or table is changed.
--
-- Rollback: database/rollbacks/032_website_course_mapping.rollback.sql (by hand; never automatic).

CREATE TABLE IF NOT EXISTS website_course_map (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  website_ref  VARCHAR(80)     NOT NULL,
  course_id    BIGINT UNSIGNED NULL,
  mapped_by    BIGINT UNSIGNED NULL,
  mapped_at    DATETIME        NULL,
  created_at   TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_website_course_map_ref (website_ref),
  KEY idx_website_course_map_course (course_id),
  CONSTRAINT fk_website_course_map_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE SET NULL,
  CONSTRAINT fk_website_course_map_user FOREIGN KEY (mapped_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @has_ref = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'website_enquiries' AND COLUMN_NAME = 'website_course_ref');
SET @course_sql = IF(@has_ref = 0,
  'ALTER TABLE website_enquiries ADD COLUMN website_course_ref VARCHAR(80) NULL AFTER course_interest, ADD COLUMN course_request ENUM(''interest'',''registration'',''quotation'') NULL AFTER website_course_ref, ADD KEY idx_website_enquiries_course_ref (website_course_ref)',
  'DO 0');
PREPARE course_stmt FROM @course_sql;
EXECUTE course_stmt;
DEALLOCATE PREPARE course_stmt;

UPDATE website_enquiries SET course_request = 'interest' WHERE enquiry_type = 'course_interest' AND course_request IS NULL;
UPDATE website_enquiries SET course_request = IF(currency <> 'PKR' AND message LIKE 'Listed fee:%', 'registration', 'quotation')
 WHERE enquiry_type = 'quotation' AND course_request IS NULL;
