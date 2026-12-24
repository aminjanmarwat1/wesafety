-- =============================================================================
-- 005 — Enrollment Management: extends the existing `enrollments` table (no second
-- enrollment table). Adds a UUID, the `suspended` status, where the enrollment came
-- from, the assigned trainer, the planned completion date, suspension/cancellation
-- details, notes and audit columns. Student, course and order stay linked by id.
-- =============================================================================

-- Backfill `cancelled_at` first, while `updated_at` still holds the original change time.
ALTER TABLE enrollments
  ADD COLUMN cancelled_at DATETIME NULL AFTER completed_at;

UPDATE enrollments SET cancelled_at = updated_at, updated_at = updated_at
 WHERE status = 'cancelled' AND cancelled_at IS NULL;

ALTER TABLE enrollments
  ADD COLUMN uuid           CHAR(36) NULL AFTER id,
  MODIFY COLUMN status      ENUM('pending','active','suspended','completed','cancelled') NOT NULL DEFAULT 'pending',
  ADD COLUMN source         ENUM('direct','admin','referral','affiliate','sales','import','order') NOT NULL DEFAULT 'admin' AFTER status,
  ADD COLUMN instructor_id  BIGINT UNSIGNED NULL AFTER course_id,
  ADD COLUMN expected_end_at DATETIME NULL AFTER starts_at,
  ADD COLUMN suspended_at   DATETIME NULL AFTER completed_at,
  ADD COLUMN cancel_reason  VARCHAR(255) NULL AFTER cancelled_at,
  ADD COLUMN notes          TEXT NULL AFTER certificate_code,
  ADD COLUMN created_by     BIGINT UNSIGNED NULL AFTER notes,
  ADD COLUMN updated_by     BIGINT UNSIGNED NULL AFTER created_by,
  ADD KEY idx_enrollments_enrolled (enrolled_at),
  ADD KEY idx_enrollments_status_enrolled (status, enrolled_at),
  ADD CONSTRAINT fk_enrollments_instructor FOREIGN KEY (instructor_id) REFERENCES course_instructors (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_enrollments_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_enrollments_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL;

-- Existing rows: a UUID each, the source of the student they belong to, and the course's trainer.
UPDATE enrollments SET uuid = UUID(), updated_at = updated_at WHERE uuid IS NULL;

UPDATE enrollments e JOIN students s ON s.id = e.student_id
   SET e.source = s.source, e.updated_at = e.updated_at;

UPDATE enrollments e JOIN courses c ON c.id = e.course_id
   SET e.instructor_id = c.instructor_id, e.updated_at = e.updated_at
 WHERE e.instructor_id IS NULL;

ALTER TABLE enrollments
  MODIFY COLUMN uuid CHAR(36) NOT NULL,
  ADD UNIQUE KEY uq_enrollments_uuid (uuid);
