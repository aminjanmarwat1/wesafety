-- 034 — Moodle connection & authentication checks (Stage L2, docs/architecture/PHASE_L2_IMPLEMENTATION_REPORT.md)
-- — non-destructive: nullable columns only; existing rows, switches (all OFF) and the existing LMS connector unchanged.
--
-- What the last connection test found, for the Super Admin's Moodle tab:
--   token_state          valid | invalid | refused | account_blocked | unverified (never the token itself)
--   account_username/id  which Moodle service account the token belongs to (core_webservice_get_site_info), and
--   account_is_admin     whether it is a site administrator (a capability can't be switched on with one)
--   site_name/url        what Moodle reports for itself (settings row only)
--   site_release         the release seen through a capability's own token (capabilities row only)
--   site_functions       the functions of a capability's own token's external service (capabilities row only)
--   last_test_errorcode  Moodle's error code from the last test, if any
--   last_checks          the named checks of the last test as JSON (labels, pass/warn/fail/skip/info, messages)
-- No token, Moodle response body, email address or learner data is stored.

SET @lms034_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

ALTER TABLE lms_moodle_settings
  ADD COLUMN token_state         VARCHAR(20)     NULL AFTER token_updated_at,
  ADD COLUMN account_username    VARCHAR(100)    NULL AFTER token_state,
  ADD COLUMN account_userid      BIGINT UNSIGNED NULL AFTER account_username,
  ADD COLUMN account_is_admin    TINYINT(1)      NULL AFTER account_userid,
  ADD COLUMN site_name           VARCHAR(120)    NULL AFTER site_version,
  ADD COLUMN site_url_reported   VARCHAR(255)    NULL AFTER site_name,
  ADD COLUMN last_test_errorcode VARCHAR(60)     NULL AFTER last_test_message,
  ADD COLUMN last_checks         TEXT            NULL AFTER last_test_errorcode;

ALTER TABLE lms_moodle_capabilities
  ADD COLUMN token_state         VARCHAR(20)     NULL AFTER token_updated_at,
  ADD COLUMN account_username    VARCHAR(100)    NULL AFTER token_state,
  ADD COLUMN account_userid      BIGINT UNSIGNED NULL AFTER account_username,
  ADD COLUMN account_is_admin    TINYINT(1)      NULL AFTER account_userid,
  ADD COLUMN site_release        VARCHAR(100)    NULL AFTER account_is_admin,
  ADD COLUMN site_functions      TEXT            NULL AFTER site_release,
  ADD COLUMN last_test_errorcode VARCHAR(60)     NULL AFTER last_test_message,
  ADD COLUMN last_checks         TEXT            NULL AFTER last_test_errorcode;

SET SESSION sql_mode = @lms034_sql_mode;
