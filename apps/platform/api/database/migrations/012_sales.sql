-- =============================================================================
-- 012 — Sales & Sales Agents. Extends the 002 sales tables (`sales_leads`, `sales_orders`) and
-- adds only what the Sales Agent portal needs and the schema lacked: an agent profile (code,
-- region, commission rate, payout details), immutable lead activity, follow-ups and monthly
-- targets. Customers are students (no customer copy): an agent's customers are the students
-- their converted leads point to; orders are real orders with a `sales_orders` attribution row.
--
-- Sales money reuses the existing financial tables, separate from affiliate money:
--   commissions          source_type = 'sales_agent', affiliate_id/referral_id always NULL
--   wallets              owner_type  = 'sales_agent' (one per agent user, affiliate_id NULL)
--   wallet_transactions  owner_type  = 'sales_agent'
--   payout_requests / payout_transactions owner_type = 'sales_agent'
-- Affiliate rows keep owner_type 'affiliate' and an affiliate_id (CHECK constraints below).
-- =============================================================================

SET @sales_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = IF(@@SESSION.sql_mode = '', 'STRICT_ALL_TABLES', CONCAT(@@SESSION.sql_mode, ',STRICT_ALL_TABLES'));

-- ---------------------------------------------------------------- sales_agent_profiles
-- One row per sales agent user (Team member with the sales_agent role). commission_rate NULL =
-- the default rate from config; rate changes only affect commissions created afterwards.
CREATE TABLE IF NOT EXISTS sales_agent_profiles (
  user_id               BIGINT UNSIGNED NOT NULL,
  agent_code            VARCHAR(20) NOT NULL,
  region                VARCHAR(80) NULL,
  manager_user_id       BIGINT UNSIGNED NULL,
  commission_rate       DECIMAL(5,2) NULL,
  availability          ENUM('active','on_leave') NOT NULL DEFAULT 'active',
  payout_method         ENUM('bank_transfer','jazzcash','easypaisa') NULL,
  payout_bank           VARCHAR(80) NULL,
  payout_account_title  VARCHAR(120) NULL,
  payout_account        VARCHAR(40) NULL,
  created_by            BIGINT UNSIGNED NULL,
  updated_by            BIGINT UNSIGNED NULL,
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_sales_agent_profiles_code (agent_code),
  KEY idx_sales_agent_profiles_region (region),
  CONSTRAINT fk_sales_agent_profiles_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_sales_agent_profiles_manager FOREIGN KEY (manager_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_agent_profiles_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_agent_profiles_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_sales_agent_profiles_rate CHECK (commission_rate IS NULL OR (commission_rate >= 0 AND commission_rate <= 50))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Existing sales agents get a profile (defaults only — no targets, rates or money are invented).
INSERT INTO sales_agent_profiles (user_id, agent_code, region)
  SELECT u.id, CONCAT('AGT-', LPAD(u.id, 4, '0')), u.city FROM users u JOIN roles r ON r.id = u.role_id
   WHERE r.slug = 'sales_agent' AND NOT EXISTS (SELECT 1 FROM sales_agent_profiles p WHERE p.user_id = u.id);

-- ---------------------------------------------------------------- sales_leads
-- status  the pipeline column (the portal's stages); funnel_stage the furthest point reached:
--         0 unqualified · 1 qualified (contacted) · 2 interested · 3 converted
-- student_id  the student the lead became (matched by email/phone or created) — the customer.
-- sales_agent_id  the owner; set by the backend from the session (agents) or an assignment (staff).
ALTER TABLE sales_leads
  CHANGE COLUMN stage status ENUM('new','contacted','interested','follow_up','qualified','converted','lost') NOT NULL DEFAULT 'new',
  ADD COLUMN uuid             CHAR(36) NULL AFTER id,
  ADD COLUMN student_id       BIGINT UNSIGNED NULL AFTER course_id,
  ADD COLUMN phone_key        VARCHAR(12) NULL AFTER phone,
  ADD COLUMN funnel_stage     TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER status,
  ADD COLUMN expected_value   DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER funnel_stage,
  ADD COLUMN lost_reason      VARCHAR(120) NULL AFTER notes,
  ADD COLUMN last_contact_at  DATETIME NULL AFTER next_follow_up_at,
  ADD COLUMN assigned_at      DATETIME NULL AFTER last_contact_at,
  ADD COLUMN assigned_by      BIGINT UNSIGNED NULL AFTER assigned_at,
  ADD COLUMN converted_at     DATETIME NULL AFTER assigned_by,
  ADD COLUMN lost_at          DATETIME NULL AFTER converted_at,
  ADD COLUMN created_by       BIGINT UNSIGNED NULL AFTER lost_at,
  ADD COLUMN updated_by       BIGINT UNSIGNED NULL AFTER created_by,
  ADD COLUMN deleted_at       DATETIME NULL AFTER updated_at;

UPDATE sales_leads SET uuid = UUID() WHERE uuid IS NULL;

ALTER TABLE sales_leads
  MODIFY COLUMN uuid CHAR(36) NOT NULL,
  ADD UNIQUE KEY uq_sales_leads_uuid (uuid),
  ADD KEY idx_sales_leads_student (student_id),
  ADD KEY idx_sales_leads_phone (sales_agent_id, phone_key),
  ADD KEY idx_sales_leads_created (sales_agent_id, created_at),
  ADD CONSTRAINT fk_sales_leads_student FOREIGN KEY (student_id) REFERENCES students (id),
  ADD CONSTRAINT fk_sales_leads_assigned_by FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_sales_leads_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_sales_leads_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_sales_leads_stage CHECK (funnel_stage <= 3 AND expected_value >= 0),
  ADD CONSTRAINT chk_sales_leads_converted CHECK (status <> 'converted' OR (student_id IS NOT NULL AND funnel_stage = 3));

-- ---------------------------------------------------------------- sales_lead_activities
-- Everything that happened to a lead (append-only).
CREATE TABLE IF NOT EXISTS sales_lead_activities (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lead_id         BIGINT UNSIGNED NOT NULL,
  sales_agent_id  BIGINT UNSIGNED NULL,
  kind            ENUM('created','assigned','contact','status','follow_up','edited','converted','lost','order','payment','enrollment') NOT NULL,
  channel         ENUM('call','whatsapp','email','meeting') NULL,
  title           VARCHAR(160) NOT NULL,
  detail          VARCHAR(500) NULL,
  meta            LONGTEXT NULL CHECK (meta IS NULL OR JSON_VALID(meta)),
  actor_id        BIGINT UNSIGNED NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sales_lead_activities_lead (lead_id, id),
  KEY idx_sales_lead_activities_agent (sales_agent_id, created_at),
  CONSTRAINT fk_sales_lead_activities_lead FOREIGN KEY (lead_id) REFERENCES sales_leads (id),
  CONSTRAINT fk_sales_lead_activities_agent FOREIGN KEY (sales_agent_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_lead_activities_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- sales_follow_ups
-- Scheduled calls. Overdue is derived (due and past its time). Closed follow-ups never change.
CREATE TABLE IF NOT EXISTS sales_follow_ups (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid            CHAR(36) NOT NULL,
  lead_id         BIGINT UNSIGNED NOT NULL,
  sales_agent_id  BIGINT UNSIGNED NULL,
  due_at          DATETIME NOT NULL,
  priority        ENUM('high','medium','low') NOT NULL DEFAULT 'medium',
  note            VARCHAR(300) NOT NULL,
  status          ENUM('due','done','cancelled') NOT NULL DEFAULT 'due',
  completed_at    DATETIME NULL,
  completed_by    BIGINT UNSIGNED NULL,
  cancelled_at    DATETIME NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sales_follow_ups_uuid (uuid),
  KEY idx_sales_follow_ups_lead (lead_id, status),
  KEY idx_sales_follow_ups_agent (sales_agent_id, status, due_at),
  CONSTRAINT fk_sales_follow_ups_lead FOREIGN KEY (lead_id) REFERENCES sales_leads (id),
  CONSTRAINT fk_sales_follow_ups_agent FOREIGN KEY (sales_agent_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_follow_ups_completed_by FOREIGN KEY (completed_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_follow_ups_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- sales_targets
-- Monthly targets per agent and metric. A month without its own row uses the latest earlier
-- one (targets carry forward); achievement is always computed from orders and leads.
CREATE TABLE IF NOT EXISTS sales_targets (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sales_agent_id  BIGINT UNSIGNED NOT NULL,
  period          CHAR(7) NOT NULL,
  metric          ENUM('revenue','orders','customers','conversions') NOT NULL,
  target          DECIMAL(12,2) NOT NULL,
  set_by          BIGINT UNSIGNED NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sales_targets_period (sales_agent_id, metric, period),
  CONSTRAINT fk_sales_targets_agent FOREIGN KEY (sales_agent_id) REFERENCES users (id),
  CONSTRAINT fk_sales_targets_set_by FOREIGN KEY (set_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_sales_targets_value CHECK (target >= 0 AND period REGEXP '^[0-9]{4}-(0[1-9]|1[0-2])$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- sales_orders (attribution)
-- One row per order an agent sold — set once by the backend, never changed or removed.
-- commission_rate: the agent's rate when the sale was recorded (the commission uses it, so a
-- later rate change only affects future sales).
ALTER TABLE sales_orders
  ADD COLUMN commission_rate DECIMAL(5,2) NULL AFTER lead_id,
  ADD COLUMN request_key CHAR(36) NULL AFTER commission_rate,
  ADD COLUMN created_by BIGINT UNSIGNED NULL AFTER request_key,
  ADD UNIQUE KEY uq_sales_orders_request (sales_agent_id, request_key),
  ADD CONSTRAINT chk_sales_orders_rate CHECK (commission_rate IS NULL OR (commission_rate >= 0 AND commission_rate <= 50)),
  ADD CONSTRAINT fk_sales_orders_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL;

-- ---------------------------------------------------------------- commissions
-- Sales commissions snapshot the agent's rate ('agent_rate') or the default; they never carry
-- affiliate attribution, and affiliate commissions always do.
ALTER TABLE commissions
  MODIFY COLUMN rule_source ENUM('rule','affiliate_rate','course_rate','default','agent_rate') NOT NULL DEFAULT 'rule',
  ADD CONSTRAINT chk_commissions_source CHECK ((source_type = 'affiliate' AND affiliate_id IS NOT NULL) OR (source_type = 'sales_agent' AND affiliate_id IS NULL AND referral_id IS NULL));

-- ---------------------------------------------------------------- wallets (owner type)
-- A wallet belongs to an affiliate (affiliate_id set) or to a sales agent user (affiliate_id NULL).
-- The only wallet without an affiliate before this migration is a sales agent's (002 seed).
ALTER TABLE wallets
  ADD COLUMN owner_type ENUM('affiliate','sales_agent') NOT NULL DEFAULT 'affiliate' AFTER user_id;
UPDATE wallets SET owner_type = 'sales_agent' WHERE affiliate_id IS NULL;
ALTER TABLE wallets
  ADD KEY idx_wallets_owner (owner_type, status),
  ADD CONSTRAINT chk_wallets_owner CHECK ((owner_type = 'affiliate' AND affiliate_id IS NOT NULL) OR (owner_type = 'sales_agent' AND affiliate_id IS NULL));

ALTER TABLE wallet_transactions
  MODIFY COLUMN affiliate_id BIGINT UNSIGNED NULL,
  ADD COLUMN owner_type ENUM('affiliate','sales_agent') NOT NULL DEFAULT 'affiliate' AFTER wallet_id,
  ADD CONSTRAINT chk_wallet_transactions_owner CHECK ((owner_type = 'affiliate' AND affiliate_id IS NOT NULL) OR (owner_type = 'sales_agent' AND affiliate_id IS NULL));

-- ---------------------------------------------------------------- payouts (owner type)
ALTER TABLE payout_requests
  ADD COLUMN owner_type ENUM('affiliate','sales_agent') NOT NULL DEFAULT 'affiliate' AFTER user_id,
  MODIFY COLUMN source ENUM('affiliate','staff','sales_agent') NOT NULL DEFAULT 'affiliate',
  ADD KEY idx_payout_requests_owner (owner_type, status),
  ADD CONSTRAINT chk_payout_requests_owner CHECK ((owner_type = 'affiliate' AND affiliate_id IS NOT NULL) OR (owner_type = 'sales_agent' AND affiliate_id IS NULL));

ALTER TABLE payout_transactions
  MODIFY COLUMN affiliate_id BIGINT UNSIGNED NULL,
  ADD COLUMN owner_type ENUM('affiliate','sales_agent') NOT NULL DEFAULT 'affiliate' AFTER wallet_id,
  ADD CONSTRAINT chk_payout_transactions_owner CHECK ((owner_type = 'affiliate' AND affiliate_id IS NOT NULL) OR (owner_type = 'sales_agent' AND affiliate_id IS NULL));

-- The owner of a payout request never changes either.
DROP TRIGGER IF EXISTS trg_payout_requests_immutable;
CREATE TRIGGER trg_payout_requests_immutable BEFORE UPDATE ON payout_requests FOR EACH ROW BEGIN IF NEW.amount <> OLD.amount OR NEW.wallet_id <> OLD.wallet_id OR NEW.user_id <> OLD.user_id OR NEW.owner_type <> OLD.owner_type OR NOT (NEW.affiliate_id <=> OLD.affiliate_id) OR NEW.currency <> OLD.currency OR NEW.uuid <> OLD.uuid OR NOT (NEW.request_key <=> OLD.request_key) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a payout request''s amount, wallet and owner never change'; END IF; END;

-- Append-only lead history and attribution; follow-ups are closed, never deleted or rewritten.
CREATE TRIGGER trg_sales_lead_activities_no_update BEFORE UPDATE ON sales_lead_activities FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'sales_lead_activities is append-only: record a new activity instead';
CREATE TRIGGER trg_sales_lead_activities_no_delete BEFORE DELETE ON sales_lead_activities FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'sales_lead_activities is append-only: lead history is never deleted';
CREATE TRIGGER trg_sales_follow_ups_no_delete BEFORE DELETE ON sales_follow_ups FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'follow-ups are cancelled, never deleted';
CREATE TRIGGER trg_sales_follow_ups_closed BEFORE UPDATE ON sales_follow_ups FOR EACH ROW BEGIN IF OLD.status <> 'due' OR NEW.lead_id <> OLD.lead_id OR NEW.due_at <> OLD.due_at OR NEW.note <> OLD.note OR NEW.uuid <> OLD.uuid THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a follow-up only changes from due to done or cancelled'; END IF; END;
CREATE TRIGGER trg_sales_orders_no_update BEFORE UPDATE ON sales_orders FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'sales attribution is set once and never changed';
CREATE TRIGGER trg_sales_orders_no_delete BEFORE DELETE ON sales_orders FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'sales attribution is never deleted';

-- Permissions (leads.assign for Admin, sales_payouts.request for Sales Agents) are seeder
-- EXTRA_PERMISSIONS: they're granted to those roles the first time they're created, on fresh
-- and existing databases alike. Everything else reuses the existing leads / customers / orders
-- / enrollments / performance / commissions / sales_agents permissions.

SET SESSION sql_mode = @sales_sql_mode;
