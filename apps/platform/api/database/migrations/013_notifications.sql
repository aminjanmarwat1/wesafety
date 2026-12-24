-- =============================================================================
-- 013 — Notifications. Extends the 002 `notifications` table (never used until now) into the
-- user-facing delivery layer on top of `user_activity_logs`, which stays the audit trail:
--
--   business event → user_activity_logs (audit) → NotificationService → notifications (per recipient)
--
-- Only events meaningful to a recipient become notifications. `event_key` is deterministic per
-- business event, and UNIQUE (user_id, event_key) makes delivery idempotent: the same event can
-- never notify the same person twice. Notifications carry references (entity_type / entity_id,
-- link_url), never secrets, account numbers or card data.
--
-- `notification_preferences` stores each user's in-app / e-mail switches per category (the
-- Settings → Notifications sections). E-mail is stored only — the platform has no mail delivery.
-- =============================================================================

SET @notif_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = IF(@@SESSION.sql_mode = '', 'STRICT_ALL_TABLES', CONCAT(@@SESSION.sql_mode, ',STRICT_ALL_TABLES'));

-- ---------------------------------------------------------------- notifications
-- user_id = the recipient. category = the recipient portal's tab (e.g. Admin "financial",
-- affiliate "commissions"); type = the event (e.g. "payout.approved"). read_at NULL = unread.
-- deleted_at = removed by the recipient (kept so "Undo" can restore it; nothing is purged).
ALTER TABLE notifications
  ADD COLUMN uuid          CHAR(36) NULL AFTER id,
  ADD COLUMN severity      ENUM('info','success','warning','error') NOT NULL DEFAULT 'info' AFTER type,
  ADD COLUMN priority      ENUM('normal','high') NOT NULL DEFAULT 'normal' AFTER severity,
  ADD COLUMN entity_type   VARCHAR(50) NULL AFTER link_url,
  ADD COLUMN entity_id     VARCHAR(40) NULL AFTER entity_type,
  ADD COLUMN actor_user_id BIGINT UNSIGNED NULL AFTER entity_id,
  ADD COLUMN event_key     VARCHAR(190) NULL AFTER actor_user_id,
  ADD COLUMN details       LONGTEXT NULL AFTER event_key,
  ADD COLUMN deleted_at    DATETIME NULL AFTER read_at,
  ADD COLUMN updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD UNIQUE KEY uq_notifications_uuid (uuid),
  ADD UNIQUE KEY uq_notifications_event (user_id, event_key),
  ADD KEY idx_notifications_feed (user_id, deleted_at, created_at),
  ADD CONSTRAINT fk_notifications_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_notifications_details CHECK (details IS NULL OR json_valid(details));

-- ---------------------------------------------------------------- notification_preferences
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id     BIGINT UNSIGNED NOT NULL,
  preferences LONGTEXT NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_notification_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_notification_preferences_json CHECK (json_valid(preferences))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET SESSION sql_mode = @notif_sql_mode;
