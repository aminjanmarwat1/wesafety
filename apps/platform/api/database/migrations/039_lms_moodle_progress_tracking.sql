-- 039 — Moodle progress tracking capability and encrypted learner links (Stage L7,
-- docs/architecture/PHASE_L7_IMPLEMENTATION_REPORT.md, owner decisions D9 and D10).
--
--   D10  lms_moodle_learner_links stores the Moodle user ID ENCRYPTED (moodle_user_enc: LmsCrypto AES-256-GCM,
--        "v1:..." with LMS_ENCRYPTION_KEY) instead of in plain text, plus a keyed lookup hash (moodle_user_hash:
--        HMAC-SHA256 derived from the same key) that keeps "one learner per Moodle user ID" UNIQUE and searchable.
--        The plain moodle_user_id column is removed. SQL can't encrypt with the server key, so this migration REFUSES
--        to run while any learner link exists (the new CHECK constraints fail on existing rows and the whole ALTER is
--        rolled back): export and remove those links first, then re-enter them after migrating. Stage L6 (038) has
--        not been deployed anywhere, so no real links exist.
--   D9   a sixth capability, progress_tracking (Progress tracking), OFF like every other. It must use its own
--        read-only token (no enrolment or account function); Course enrolment's token is no longer used for progress.
-- No other table changes. Platform enrolments, platform progress, KPI data and the L1–L6 rows are untouched.

SET @lms039_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

ALTER TABLE lms_moodle_learner_links
  DROP CONSTRAINT chk_lms_moodle_learner_links_user,
  DROP INDEX uq_lms_moodle_learner_links_moodle_user,
  DROP COLUMN moodle_user_id,
  ADD COLUMN moodle_user_enc  VARCHAR(255) NOT NULL AFTER student_id,
  ADD COLUMN moodle_user_hash CHAR(64)     NOT NULL AFTER moodle_user_enc,
  ADD UNIQUE KEY uq_lms_moodle_learner_links_moodle_user (moodle_user_hash),
  ADD CONSTRAINT chk_lms_moodle_learner_links_enc CHECK (moodle_user_enc LIKE 'v1:%' AND CHAR_LENGTH(moodle_user_enc) >= 40),
  ADD CONSTRAINT chk_lms_moodle_learner_links_hash CHECK (moodle_user_hash REGEXP '^[0-9a-f]{64}$');

-- Every capability starts OFF.
INSERT IGNORE INTO lms_moodle_capabilities (capability, enabled) VALUES ('progress_tracking', 0);

SET SESSION sql_mode = @lms039_sql_mode;
