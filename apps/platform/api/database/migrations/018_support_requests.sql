-- =============================================================================
-- 018 — Help & Support: real support requests.
--   support_requests          one row per request (subject, category, priority, status)
--   support_request_messages  APPEND-ONLY history: the requester's messages, staff replies,
--                             internal staff notes and status changes (never updated or deleted)
--   support_attachments       files on a message (stored privately under storage/uploads/support)
-- Learners, affiliates, sales agents and Admins see only their own requests; staff with
-- support.view see the inbox (Admin-submitted requests: Super Admin only); support.edit replies.
-- No demo requests are created.
-- =============================================================================
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE IF NOT EXISTS support_requests (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  requester_user_id  BIGINT UNSIGNED NOT NULL,
  requester_portal   ENUM('student','affiliate','sales_agent','admin') NOT NULL,
  category           VARCHAR(40)  NOT NULL,
  priority           ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
  subject            VARCHAR(120) NOT NULL,
  status             ENUM('open','in_progress','waiting','resolved') NOT NULL DEFAULT 'open',
  last_staff_reply_at DATETIME NULL,
  last_requester_at  DATETIME NOT NULL,
  resolved_at        DATETIME NULL,
  created_at         DATETIME NOT NULL,
  updated_at         DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_support_requester (requester_user_id, created_at),
  KEY idx_support_inbox (requester_portal, status, updated_at),
  KEY idx_support_status (status, updated_at),
  CONSTRAINT fk_support_requester FOREIGN KEY (requester_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_request_messages (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id     BIGINT UNSIGNED NOT NULL,
  author_user_id BIGINT UNSIGNED NOT NULL,
  author_side    ENUM('requester','staff') NOT NULL,
  -- message: visible to the requester · note: internal (staff only) · status: a status change
  kind           ENUM('message','note','status') NOT NULL,
  body           TEXT NULL,
  from_status    ENUM('open','in_progress','waiting','resolved') NULL,
  to_status      ENUM('open','in_progress','waiting','resolved') NULL,
  created_at     DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_support_messages_request (request_id, id),
  CONSTRAINT fk_support_messages_request FOREIGN KEY (request_id) REFERENCES support_requests (id),
  CONSTRAINT fk_support_messages_author FOREIGN KEY (author_user_id) REFERENCES users (id),
  CONSTRAINT chk_support_messages_note CHECK (kind <> 'note' OR author_side = 'staff')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_attachments (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id    BIGINT UNSIGNED NOT NULL,
  message_id    BIGINT UNSIGNED NOT NULL,
  uploaded_by   BIGINT UNSIGNED NOT NULL,
  original_name VARCHAR(160) NOT NULL,
  stored_name   VARCHAR(64)  NOT NULL,
  mime          VARCHAR(100) NOT NULL,
  size_bytes    INT UNSIGNED NOT NULL,
  sha256        CHAR(64)     NOT NULL,
  created_at    DATETIME     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_support_attachments_stored (stored_name),
  KEY idx_support_attachments_message (message_id),
  KEY idx_support_attachments_request (request_id),
  CONSTRAINT fk_support_attachments_request FOREIGN KEY (request_id) REFERENCES support_requests (id),
  CONSTRAINT fk_support_attachments_message FOREIGN KEY (message_id) REFERENCES support_request_messages (id),
  CONSTRAINT fk_support_attachments_user FOREIGN KEY (uploaded_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The Support permissions (CRUD module, normally created by the seeder) and the Admin default:
-- view the inbox + reply (user decision). Existing grants are kept.
INSERT IGNORE INTO permissions (module, action, name, description) VALUES
  ('support', 'view', 'support.view', 'View Support'),
  ('support', 'create', 'support.create', 'Create Support'),
  ('support', 'edit', 'support.edit', 'Edit Support'),
  ('support', 'delete', 'support.delete', 'Delete Support');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.name IN ('support.view', 'support.edit') WHERE r.slug = 'admin';
