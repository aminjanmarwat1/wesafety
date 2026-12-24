-- =============================================================================
-- 004 — Courses: extends the existing `courses` and `course_categories` tables (no second
-- courses table) and adds `course_instructors` for the trainers both Courses pages assign.
-- Statuses become draft / active / inactive / archived ("published" rows become "active").
-- =============================================================================

CREATE TABLE course_instructors (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  title       VARCHAR(120) NULL,
  email       VARCHAR(190) NULL,
  bio         VARCHAR(500) NULL,
  rating      DECIMAL(2,1) NULL,
  status      ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_course_instructors_email (email),
  KEY idx_course_instructors_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Description, colour and ordering shown on the Categories pages; names are unique.
ALTER TABLE course_categories
  ADD COLUMN description VARCHAR(500) NULL AFTER slug,
  ADD COLUMN color       VARCHAR(20)  NOT NULL DEFAULT 'slate' AFTER description,
  ADD COLUMN sort_order  INT          NOT NULL DEFAULT 0 AFTER status,
  ADD UNIQUE KEY uq_course_categories_name (name),
  ADD KEY idx_course_categories_sort (sort_order, name);

-- Rename the status vocabulary without losing rows: widen, convert, then narrow.
ALTER TABLE courses
  MODIFY COLUMN status ENUM('draft','published','active','inactive','archived') NOT NULL DEFAULT 'draft';

UPDATE courses SET status = 'active' WHERE status = 'published';

ALTER TABLE courses
  MODIFY COLUMN status ENUM('draft','active','inactive','archived') NOT NULL DEFAULT 'draft',
  ADD COLUMN instructor_id     BIGINT UNSIGNED NULL AFTER category_id,
  ADD COLUMN short_description VARCHAR(255) NULL AFTER description,
  ADD COLUMN learning_outcomes JSON NULL AFTER short_description,
  ADD COLUMN modules           JSON NULL AFTER learning_outcomes,
  ADD COLUMN level             ENUM('beginner','intermediate','advanced','all_levels') NOT NULL DEFAULT 'beginner' AFTER modules,
  ADD COLUMN delivery_mode     ENUM('online','live_virtual','classroom','blended') NOT NULL DEFAULT 'online' AFTER level,
  ADD COLUMN language          VARCHAR(60) NOT NULL DEFAULT 'English' AFTER delivery_mode,
  ADD COLUMN duration_value    SMALLINT UNSIGNED NULL AFTER language,
  ADD COLUMN duration_unit     ENUM('hours','days','weeks','months') NOT NULL DEFAULT 'weeks' AFTER duration_value,
  ADD COLUMN intakes           JSON NULL AFTER lessons_count,
  ADD COLUMN certificate       TINYINT(1) NOT NULL DEFAULT 1 AFTER intakes,
  ADD COLUMN sale_price        DECIMAL(12,2) NULL AFTER price,
  ADD COLUMN installments      TINYINT(1) NOT NULL DEFAULT 0 AFTER currency,
  ADD COLUMN commission_rate   DECIMAL(5,2) NOT NULL DEFAULT 10.00 AFTER installments,
  ADD COLUMN loyalty_points    INT UNSIGNED NULL AFTER commission_rate,
  ADD COLUMN featured          TINYINT(1) NOT NULL DEFAULT 0 AFTER status,
  ADD COLUMN cover_tone        VARCHAR(20) NOT NULL DEFAULT 'blue' AFTER featured,
  ADD COLUMN image_path        VARCHAR(255) NULL AFTER cover_tone,
  ADD COLUMN sort_order        INT NOT NULL DEFAULT 0 AFTER image_path,
  ADD COLUMN published_at      DATETIME NULL AFTER sort_order,
  ADD COLUMN archived_at       DATETIME NULL AFTER published_at,
  ADD COLUMN created_by        BIGINT UNSIGNED NULL AFTER archived_at,
  ADD COLUMN updated_by        BIGINT UNSIGNED NULL AFTER created_by,
  ADD KEY idx_courses_title (title),
  ADD KEY idx_courses_updated (updated_at),
  ADD KEY idx_courses_featured (featured, status),
  ADD CONSTRAINT fk_courses_instructor FOREIGN KEY (instructor_id) REFERENCES course_instructors (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_courses_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_courses_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL;

UPDATE courses SET published_at = created_at WHERE status = 'active' AND published_at IS NULL;
UPDATE courses SET archived_at = updated_at WHERE status = 'archived' AND archived_at IS NULL;
