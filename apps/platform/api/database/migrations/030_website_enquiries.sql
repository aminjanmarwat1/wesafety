-- 030 — Public website enquiries (Stage 1.3.8, docs/architecture/PHASE_1_3_8_IMPLEMENTATION_REPORT.md).
--
-- website_enquiries: the central, durable record of every enquiry sent from the public website
-- (POST /api/public/enquiries). An enquiry arrives UNASSIGNED (status 'new'). It never creates a sales lead
-- by itself: only the Super Admin's assignment (POST /api/enquiries/{id}/assign) creates a lead for a sales
-- agent, or links an existing open lead of the same contact, so spam never reaches the CRM, its KPIs or the
-- agents, and the existing lead workflows are unchanged.
--   * market / currency: the regional market the enquiry is for (Vietnam or Pakistan) and the currency the
--     visitor wants prices in — validated together by App\Services\Enquiries\EnquirySettings.
--   * consent_at / consent_version: the explicit enquiry consent (required) and the privacy-notice version it
--     was given under. marketing_consent is separate and optional.
--   * fingerprint / ip_hash: keyed HMACs (ENQUIRY_HASH_KEY), never the raw IP; used for duplicate detection.
--   * anonymised_at: set by the retention job (database/purge-enquiries.php), which removes the personal fields.
-- Event times are DATETIME (UTC, written by the application): a TIMESTAMP NOT NULL column without a default
-- would be auto-updated by MariaDB on every UPDATE and silently rewrite the consent time.
--
-- enquiry_rate_events: one row per counted public submission attempt, keyed by an HMAC of the client IP or
-- email (no personal data), for the server-side rate limits. Rows older than two days are deleted.
--
-- Permissions: enquiries.view / enquiries.edit / enquiries.assign have no portal scope (Super Admin only): they
-- can't be granted to another role and never take effect for one (App\Services\PermissionCatalogue).
-- Rollback: database/rollbacks/030_website_enquiries.rollback.sql (by hand; never automatic).

CREATE TABLE IF NOT EXISTS website_enquiries (
  id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                  CHAR(36)     NOT NULL,
  submission_id         CHAR(36)     NULL,
  enquiry_type          ENUM('contact','course_interest','quotation','callback','consultant','partner',
                             'careers_candidate','careers_employer','careers_expert') NOT NULL,
  market                ENUM('vn','pk') NOT NULL,
  currency              ENUM('VND','USD','PKR') NOT NULL,
  language              ENUM('vi','en') NOT NULL,
  source                VARCHAR(40)  NOT NULL DEFAULT 'website',
  source_page           VARCHAR(255) NULL,
  full_name             VARCHAR(120) NULL,
  email                 VARCHAR(190) NULL,
  phone                 VARCHAR(30)  NULL,
  phone_key             VARCHAR(12)  NULL,
  organisation          VARCHAR(150) NULL,
  country               CHAR(2)      NULL,
  course_interest       VARCHAR(150) NULL,
  message               TEXT         NULL,
  details               LONGTEXT     NULL CHECK (details IS NULL OR JSON_VALID(details)),
  preferred_contact     ENUM('email','phone','whatsapp','zalo') NULL,
  consent_at            DATETIME     NOT NULL,
  consent_version       VARCHAR(40)  NOT NULL,
  marketing_consent     TINYINT(1)   NOT NULL DEFAULT 0,
  marketing_consent_at  DATETIME     NULL,
  fingerprint           CHAR(64)     NULL,
  ip_hash               CHAR(64)     NULL,
  duplicate_count       INT UNSIGNED NOT NULL DEFAULT 0,
  last_duplicate_at     DATETIME     NULL,
  status                ENUM('new','assigned','closed','spam') NOT NULL DEFAULT 'new',
  status_reason         VARCHAR(255) NULL,
  assigned_agent_id     BIGINT UNSIGNED NULL,
  assigned_by           BIGINT UNSIGNED NULL,
  assigned_at           DATETIME     NULL,
  lead_id               BIGINT UNSIGNED NULL,
  handled_by            BIGINT UNSIGNED NULL,
  handled_at            DATETIME     NULL,
  anonymised_at         DATETIME     NULL,
  created_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_website_enquiries_uuid (uuid),
  UNIQUE KEY uq_website_enquiries_submission (submission_id),
  KEY idx_website_enquiries_status (status, created_at),
  KEY idx_website_enquiries_fingerprint (fingerprint, created_at),
  KEY idx_website_enquiries_email (email),
  KEY idx_website_enquiries_phone (phone_key),
  KEY idx_website_enquiries_created (created_at),
  KEY idx_website_enquiries_lead (lead_id),
  CONSTRAINT fk_website_enquiries_agent FOREIGN KEY (assigned_agent_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_website_enquiries_assigned_by FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_website_enquiries_handled_by FOREIGN KEY (handled_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_website_enquiries_lead FOREIGN KEY (lead_id) REFERENCES sales_leads (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS enquiry_rate_events (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  bucket      VARCHAR(16) NOT NULL,
  key_hash    CHAR(64)    NOT NULL,
  created_at  TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_enquiry_rate_events_key (bucket, key_hash, created_at),
  KEY idx_enquiry_rate_events_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO permissions (module, action, name, description) VALUES
  ('enquiries', 'view', 'enquiries.view', 'View website enquiries'),
  ('enquiries', 'edit', 'enquiries.edit', 'Close, reopen or mark website enquiries as spam'),
  ('enquiries', 'assign', 'enquiries.assign', 'Assign website enquiries to sales agents');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.module = 'enquiries' WHERE r.slug = 'super_admin';
