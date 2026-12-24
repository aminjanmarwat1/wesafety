-- 021: email delivery — non-destructive, no data.
--
-- mail_settings  one row (id = 1): the SMTP connection the Super Admin configures in
--                Settings → Mail. The password is stored only encrypted (AES-256-GCM with the
--                server-side MAIL_ENCRYPTION_KEY, separate from the LMS key) and never returned.
-- mail_outbox    every email the platform sends or tries to send, which is also the delivery log.
--                event_key is UNIQUE, so the same business event (or a retried request) can never
--                queue a second copy. Only template parameters are stored, never a password or a
--                reset token: password-reset emails are sent immediately and logged without the
--                link. status "sent" means the SMTP server accepted the message (not that it
--                reached the inbox). Retries are bounded (attempts / next_attempt_at).
-- Existing tables are reused: password_reset_tokens (001) for the reset flow, notifications and
-- notification_preferences (013) for what to email and to whom.

SET @mail_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS mail_settings (
  id                 TINYINT UNSIGNED NOT NULL,
  enabled            TINYINT(1)   NOT NULL DEFAULT 0,
  transport          VARCHAR(20)  NOT NULL DEFAULT 'smtp',
  host               VARCHAR(190) NULL,
  port               SMALLINT UNSIGNED NULL,
  encryption         ENUM('starttls','ssl','none') NOT NULL DEFAULT 'starttls',
  auth               TINYINT(1)   NOT NULL DEFAULT 1,
  username           VARCHAR(190) NULL,
  password_encrypted TEXT         NULL,
  from_email         VARCHAR(190) NULL,
  from_name          VARCHAR(120) NULL,
  reply_to           VARCHAR(190) NULL,
  -- 'preferences': notification emails follow each person's settings; 'security_only': only
  -- account and security emails (password reset, security alerts, invitations) are sent.
  notification_mode  ENUM('preferences','security_only') NOT NULL DEFAULT 'preferences',
  last_test_at       DATETIME     NULL,
  last_test_ok       TINYINT(1)   NULL,
  last_success_at    DATETIME     NULL,
  last_error         VARCHAR(255) NULL,
  updated_by         BIGINT UNSIGNED NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_mail_settings_single CHECK (id = 1),
  CONSTRAINT fk_mail_settings_user FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mail_outbox (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid               CHAR(36)     NOT NULL,
  event_key          VARCHAR(191) NOT NULL,
  template           VARCHAR(60)  NOT NULL,
  category           ENUM('security','account','notification','test') NOT NULL,
  recipient_user_id  BIGINT UNSIGNED NULL,
  recipient_email    VARCHAR(190) NOT NULL,
  subject            VARCHAR(200) NOT NULL,
  params             LONGTEXT     NULL,
  status             ENUM('pending','sending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
  attempts           TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts       TINYINT UNSIGNED NOT NULL DEFAULT 5,
  next_attempt_at    DATETIME     NULL,
  last_error_category VARCHAR(40) NULL,
  last_error         VARCHAR(255) NULL,
  smtp_message_id    VARCHAR(190) NULL,
  sent_at            DATETIME     NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_mail_outbox_uuid (uuid),
  UNIQUE KEY uq_mail_outbox_event (event_key),
  KEY idx_mail_outbox_due (status, next_attempt_at),
  KEY idx_mail_outbox_recipient (recipient_user_id, created_at),
  KEY idx_mail_outbox_created (created_at),
  CONSTRAINT fk_mail_outbox_user FOREIGN KEY (recipient_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_mail_outbox_params CHECK (params IS NULL OR json_valid(params))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET SESSION sql_mode = @mail_sql_mode;
