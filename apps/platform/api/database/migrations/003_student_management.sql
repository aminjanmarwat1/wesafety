-- =============================================================================
-- 003 — Student Management: extends the existing `students` table (no new student
-- table), adds an intake to enrollments, and adds student groups (many-to-many).
-- =============================================================================

-- Fields the Student forms already collect, plus archive (soft delete) and audit columns.
ALTER TABLE students
  ADD COLUMN first_name        VARCHAR(60)  NOT NULL DEFAULT '' AFTER student_code,
  ADD COLUMN last_name         VARCHAR(60)  NOT NULL DEFAULT '' AFTER first_name,
  ADD COLUMN alt_phone         VARCHAR(30)  NULL AFTER phone,
  ADD COLUMN national_id       VARCHAR(30)  NULL AFTER gender,
  ADD COLUMN nationality       VARCHAR(60)  NULL AFTER national_id,
  ADD COLUMN preferred_contact ENUM('email','phone','whatsapp') NOT NULL DEFAULT 'email' AFTER nationality,
  ADD COLUMN address_line2     VARCHAR(255) NULL AFTER address,
  ADD COLUMN province          VARCHAR(80)  NULL AFTER city,
  ADD COLUMN postal_code       VARCHAR(20)  NULL AFTER province,
  ADD COLUMN student_type      ENUM('individual','corporate') NOT NULL DEFAULT 'individual' AFTER country,
  ADD COLUMN source            ENUM('direct','referral','affiliate','sales','admin','import') NOT NULL DEFAULT 'direct' AFTER student_type,
  ADD COLUMN profile_photo     VARCHAR(255) NULL AFTER source,
  ADD COLUMN notes             TEXT NULL AFTER profile_photo,
  ADD COLUMN created_by        BIGINT UNSIGNED NULL AFTER status,
  ADD COLUMN deleted_at        DATETIME NULL AFTER created_by,
  MODIFY COLUMN gender ENUM('male','female','other','undisclosed') NULL,
  MODIFY COLUMN status ENUM('active','inactive','suspended','pending','graduated') NOT NULL DEFAULT 'active',
  DROP INDEX idx_students_email,
  ADD UNIQUE KEY uq_students_email (email),
  ADD KEY idx_students_name (full_name),
  ADD KEY idx_students_created (created_at),
  ADD KEY idx_students_deleted (deleted_at),
  ADD CONSTRAINT fk_students_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL;

-- The short course name the Student pages show in tables and filters.
ALTER TABLE courses
  ADD COLUMN short_title VARCHAR(60) NULL AFTER title;

ALTER TABLE enrollments
  ADD COLUMN intake VARCHAR(20) NULL AFTER order_item_id,
  ADD KEY idx_enrollments_course_status (course_id, status);

CREATE TABLE student_groups (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         VARCHAR(20)  NOT NULL,              -- public id, e.g. GRP-1001
  name         VARCHAR(100) NOT NULL,
  description  VARCHAR(500) NULL,
  color        ENUM('blue','emerald','amber','violet','rose','cyan') NOT NULL DEFAULT 'blue',
  intake       VARCHAR(20)  NULL,
  status       ENUM('active','archived') NOT NULL DEFAULT 'active',
  created_by   BIGINT UNSIGNED NULL,
  deleted_at   DATETIME NULL,                      -- archived groups keep their history
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_student_groups_code (code),
  KEY idx_student_groups_name (name),
  KEY idx_student_groups_status (status, deleted_at),
  CONSTRAINT fk_student_groups_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Students are linked to groups, never copied into them.
CREATE TABLE student_group_members (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  group_id    BIGINT UNSIGNED NOT NULL,
  student_id  BIGINT UNSIGNED NOT NULL,
  added_by    BIGINT UNSIGNED NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_group_member (group_id, student_id),
  KEY idx_group_members_student (student_id),
  CONSTRAINT fk_group_members_group FOREIGN KEY (group_id) REFERENCES student_groups (id) ON DELETE CASCADE,
  CONSTRAINT fk_group_members_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_group_members_added_by FOREIGN KEY (added_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
