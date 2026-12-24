-- =============================================================================
-- 011 — Loyalty & Rewards (students). Extends `loyalty_accounts`, `loyalty_transactions` and
-- `loyalty_rewards` from 002 and adds what the existing programme needs and 002 lacked:
-- redemption requests, versioned earning rules and the redemption settings.
-- Points only move through App\Services\LoyaltyService, in one database transaction with the
-- account row locked FOR UPDATE. Points are integers and never cash: nothing here touches
-- orders, payments, commissions, wallets or payouts.
-- =============================================================================

SET @loyalty_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = IF(@@SESSION.sql_mode = '', 'STRICT_ALL_TABLES', CONCAT(@@SESSION.sql_mode, ',STRICT_ALL_TABLES'));

-- ---------------------------------------------------------------- loyalty_accounts
-- points_balance   spendable points
-- reserved_points  points in redemption requests that aren't finished yet (pending / approved)
-- lifetime_points  points earned, net of reversals and adjustments — decides the tier
-- lifetime_redeemed / lifetime_expired  completed redemptions / expired points
ALTER TABLE loyalty_accounts
  ADD COLUMN uuid              CHAR(36) NULL AFTER id,
  ADD COLUMN reserved_points   INT NOT NULL DEFAULT 0 AFTER points_balance,
  ADD COLUMN lifetime_redeemed INT NOT NULL DEFAULT 0 AFTER lifetime_points,
  ADD COLUMN lifetime_expired  INT NOT NULL DEFAULT 0 AFTER lifetime_redeemed,
  ADD COLUMN status            ENUM('active','suspended') NOT NULL DEFAULT 'active' AFTER tier,
  ADD COLUMN last_activity_at  DATETIME NULL AFTER status,
  MODIFY COLUMN tier VARCHAR(30) NOT NULL DEFAULT 'Bronze';

-- Every student with a login has exactly one account (older databases may miss a few).
INSERT INTO loyalty_accounts (user_id)
  SELECT s.user_id FROM students s
   WHERE s.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM loyalty_accounts la WHERE la.user_id = s.user_id);

UPDATE loyalty_accounts SET uuid = UUID() WHERE uuid IS NULL;
-- Tier from lifetime points (the 002 default 'Silver' was never earned).
UPDATE loyalty_accounts SET tier = CASE WHEN lifetime_points >= 6000 THEN 'Platinum' WHEN lifetime_points >= 3000 THEN 'Gold' WHEN lifetime_points >= 1000 THEN 'Silver' ELSE 'Bronze' END;

ALTER TABLE loyalty_accounts
  MODIFY COLUMN uuid CHAR(36) NOT NULL,
  ADD UNIQUE KEY uq_loyalty_accounts_uuid (uuid),
  ADD KEY idx_loyalty_accounts_tier (tier, points_balance),
  ADD CONSTRAINT chk_loyalty_accounts_points CHECK (points_balance >= 0 AND reserved_points >= 0 AND lifetime_points >= 0 AND lifetime_redeemed >= 0 AND lifetime_expired >= 0),
  ADD CONSTRAINT chk_loyalty_accounts_tier CHECK (tier IN ('Bronze','Silver','Gold','Platinum'));

-- ---------------------------------------------------------------- loyalty_rewards (the catalogue)
ALTER TABLE loyalty_rewards
  ADD COLUMN category          ENUM('discount','exam','materials','merchandise','course','session') NOT NULL DEFAULT 'discount' AFTER description,
  ADD COLUMN fulfilment        ENUM('digital','physical') NOT NULL DEFAULT 'digital' AFTER category,
  ADD COLUMN value_pkr         DECIMAL(12,2) NULL AFTER points_cost,
  ADD COLUMN stock             INT UNSIGNED NULL AFTER value_pkr,
  ADD COLUMN min_tier          VARCHAR(20) NOT NULL DEFAULT 'Bronze' AFTER stock,
  ADD COLUMN limit_per_member  TINYINT UNSIGNED NULL AFTER min_tier,
  ADD COLUMN created_by        BIGINT UNSIGNED NULL AFTER updated_at,
  ADD COLUMN updated_by        BIGINT UNSIGNED NULL AFTER created_by,
  MODIFY COLUMN status ENUM('active','inactive','draft','archived') NOT NULL DEFAULT 'draft';
UPDATE loyalty_rewards SET status = 'archived' WHERE status = 'inactive';
ALTER TABLE loyalty_rewards
  MODIFY COLUMN status ENUM('active','draft','archived') NOT NULL DEFAULT 'draft',
  ADD KEY idx_loyalty_rewards_status (status, points_cost),
  ADD CONSTRAINT fk_loyalty_rewards_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_loyalty_rewards_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_loyalty_rewards_values CHECK (points_cost >= 1 AND (value_pkr IS NULL OR value_pkr > 0) AND (limit_per_member IS NULL OR limit_per_member >= 1)),
  ADD CONSTRAINT chk_loyalty_rewards_tier CHECK (min_tier IN ('Bronze','Silver','Gold','Platinum'));

-- ---------------------------------------------------------------- loyalty_redemptions
-- A reward request. Its points leave the balance when requested (reserved) and are either
-- redeemed for good (completed) or returned (rejected / cancelled). reward_name and points are
-- a snapshot taken at request time.
CREATE TABLE loyalty_redemptions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                CHAR(36) NOT NULL,
  loyalty_account_id  BIGINT UNSIGNED NOT NULL,
  user_id             BIGINT UNSIGNED NOT NULL,
  loyalty_reward_id   BIGINT UNSIGNED NOT NULL,
  reward_name         VARCHAR(120) NOT NULL,
  fulfilment          ENUM('digital','physical') NOT NULL,
  points              INT NOT NULL,
  status              ENUM('pending','approved','completed','rejected','cancelled') NOT NULL DEFAULT 'pending',
  channel             ENUM('portal','admin') NOT NULL DEFAULT 'portal',
  request_key         CHAR(36) NULL,
  code                VARCHAR(20) NULL,
  approval            ENUM('auto','staff') NULL,
  note                VARCHAR(500) NULL,
  rejection_reason    VARCHAR(255) NULL,
  requested_at        DATETIME NOT NULL,
  approved_at         DATETIME NULL,
  approved_by         BIGINT UNSIGNED NULL,
  completed_at        DATETIME NULL,
  completed_by        BIGINT UNSIGNED NULL,
  rejected_at         DATETIME NULL,
  rejected_by         BIGINT UNSIGNED NULL,
  cancelled_at        DATETIME NULL,
  cancelled_by        BIGINT UNSIGNED NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_loyalty_redemptions_uuid (uuid),
  UNIQUE KEY uq_loyalty_redemptions_key (loyalty_account_id, request_key),
  UNIQUE KEY uq_loyalty_redemptions_code (code),
  KEY idx_loyalty_redemptions_status (status, requested_at),
  KEY idx_loyalty_redemptions_reward (loyalty_reward_id, status),
  CONSTRAINT fk_loyalty_redemptions_account FOREIGN KEY (loyalty_account_id) REFERENCES loyalty_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_loyalty_redemptions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_loyalty_redemptions_reward FOREIGN KEY (loyalty_reward_id) REFERENCES loyalty_rewards (id) ON DELETE RESTRICT,
  CONSTRAINT fk_loyalty_redemptions_approved_by FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_loyalty_redemptions_completed_by FOREIGN KEY (completed_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_loyalty_redemptions_rejected_by FOREIGN KEY (rejected_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_loyalty_redemptions_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_loyalty_redemptions_points CHECK (points > 0),
  CONSTRAINT chk_loyalty_redemptions_completed CHECK (status <> 'completed' OR completed_at IS NOT NULL),
  CONSTRAINT chk_loyalty_redemptions_rejected CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- loyalty_transactions (the ledger)
--   earned    credit  purchase / completion / welcome          (once per source event)
--   reversed  debit   an earning taken back (refund, payment reversed)
--   adjusted  either  manual adjustment by staff (reason + notes)
--   redeemed  debit   reward requested (points reserved)
--   returned  credit  redemption rejected or cancelled
--   expired   debit   balance expired after the inactivity period
-- `reference` is a deterministic, unique key per event, so repeats can never post twice.
ALTER TABLE loyalty_transactions
  MODIFY COLUMN type ENUM('earned','redeemed','expired','adjusted','reversed','returned') NOT NULL,
  ADD COLUMN uuid            CHAR(36) NULL AFTER id,
  ADD COLUMN user_id         BIGINT UNSIGNED NULL AFTER loyalty_account_id,
  ADD COLUMN direction       ENUM('credit','debit') NULL AFTER type,
  ADD COLUMN balance_before  INT NULL AFTER points,
  ADD COLUMN balance_after   INT NULL AFTER balance_before,
  ADD COLUMN redemption_id   BIGINT UNSIGNED NULL AFTER loyalty_reward_id,
  ADD COLUMN reference       VARCHAR(120) NULL AFTER reference_id,
  ADD COLUMN reason          VARCHAR(80) NULL AFTER description,
  ADD COLUMN notes           VARCHAR(500) NULL AFTER reason,
  ADD COLUMN created_by      BIGINT UNSIGNED NULL AFTER created_at;

UPDATE loyalty_transactions SET uuid = UUID() WHERE uuid IS NULL;
UPDATE loyalty_transactions t JOIN loyalty_accounts a ON a.id = t.loyalty_account_id SET t.user_id = a.user_id WHERE t.user_id IS NULL;

ALTER TABLE loyalty_transactions
  MODIFY COLUMN uuid CHAR(36) NOT NULL,
  MODIFY COLUMN user_id BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN direction ENUM('credit','debit') NOT NULL,
  MODIFY COLUMN balance_before INT NOT NULL,
  MODIFY COLUMN balance_after INT NOT NULL,
  MODIFY COLUMN reference VARCHAR(120) NOT NULL,
  ADD UNIQUE KEY uq_loyalty_transactions_uuid (uuid),
  ADD UNIQUE KEY uq_loyalty_transactions_reference (reference),
  ADD KEY idx_loyalty_transactions_type (type, created_at),
  ADD KEY idx_loyalty_transactions_source (reference_type, reference_id),
  ADD CONSTRAINT fk_loyalty_transactions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_loyalty_transactions_redemption FOREIGN KEY (redemption_id) REFERENCES loyalty_redemptions (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_loyalty_transactions_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_loyalty_transactions_math CHECK (
    points <> 0 AND balance_before >= 0 AND balance_after >= 0 AND balance_after = balance_before + points
    AND ((direction = 'credit' AND points > 0) OR (direction = 'debit' AND points < 0))),
  ADD CONSTRAINT chk_loyalty_transactions_type CHECK (
       (type IN ('earned','returned') AND direction = 'credit')
    OR (type IN ('redeemed','expired','reversed') AND direction = 'debit')
    OR type = 'adjusted');

-- ---------------------------------------------------------------- loyalty_earning_rules (versioned)
-- Each change adds a version that applies from `effective_from`; an event earns what the
-- version in force at its time gave, so past activity keeps its points. Rule names, units and
-- the ranges Admins may set live in LoyaltyService.
CREATE TABLE loyalty_earning_rules (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rule_key        ENUM('purchase','completion','welcome') NOT NULL,
  value           DECIMAL(10,2) NOT NULL,
  active          TINYINT(1) NOT NULL DEFAULT 1,
  effective_from  DATETIME NOT NULL,
  note            VARCHAR(255) NOT NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_loyalty_rules_key (rule_key, effective_from),
  CONSTRAINT fk_loyalty_rules_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_loyalty_rules_value CHECK (value >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The programme's launch values (from the existing Loyalty screens), in force from now on:
-- nothing that happened before this migration earns points retroactively.
INSERT INTO loyalty_earning_rules (rule_key, value, active, effective_from, note) VALUES
  ('purchase', 1.00, 1, UTC_TIMESTAMP(), 'Programme launch'),
  ('completion', 100.00, 1, UTC_TIMESTAMP(), 'Programme launch'),
  ('welcome', 50.00, 1, UTC_TIMESTAMP(), 'Programme launch');

-- ---------------------------------------------------------------- loyalty_settings (one row)
CREATE TABLE loyalty_settings (
  id                     TINYINT UNSIGNED NOT NULL,
  min_balance            INT UNSIGNED NOT NULL,
  auto_approve_up_to     INT UNSIGNED NOT NULL,
  max_per_month          TINYINT UNSIGNED NOT NULL,
  physical_needs_approval TINYINT(1) NOT NULL DEFAULT 1,
  updated_by             BIGINT UNSIGNED NULL,
  updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_loyalty_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_loyalty_settings_single CHECK (id = 1),
  CONSTRAINT chk_loyalty_settings_values CHECK (min_balance <= 1000 AND auto_approve_up_to <= 2000 AND max_per_month BETWEEN 1 AND 10)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO loyalty_settings (id, min_balance, auto_approve_up_to, max_per_month, physical_needs_approval) VALUES (1, 300, 500, 3, 1);

-- Append-only ledger and rule history; redemptions are never deleted and their points never change.
CREATE TRIGGER trg_loyalty_transactions_no_update BEFORE UPDATE ON loyalty_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'loyalty_transactions is append-only: record a new loyalty transaction instead';
CREATE TRIGGER trg_loyalty_transactions_no_delete BEFORE DELETE ON loyalty_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'loyalty_transactions is append-only: loyalty history is never deleted';
CREATE TRIGGER trg_loyalty_rules_no_update BEFORE UPDATE ON loyalty_earning_rules FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'earning rules are versioned: add a new version instead';
CREATE TRIGGER trg_loyalty_rules_no_delete BEFORE DELETE ON loyalty_earning_rules FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'earning rule history is never deleted';
CREATE TRIGGER trg_loyalty_redemptions_no_delete BEFORE DELETE ON loyalty_redemptions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'redemptions are never deleted';
CREATE TRIGGER trg_loyalty_redemptions_immutable BEFORE UPDATE ON loyalty_redemptions FOR EACH ROW BEGIN IF NEW.points <> OLD.points OR NEW.loyalty_account_id <> OLD.loyalty_account_id OR NEW.user_id <> OLD.user_id OR NEW.loyalty_reward_id <> OLD.loyalty_reward_id OR NEW.uuid <> OLD.uuid OR NOT (NEW.request_key <=> OLD.request_key) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a redemption''s points, member and reward never change'; END IF; END;

-- Admin gets view-only Loyalty access once (the seeder adds the other loyalty permissions).
INSERT IGNORE INTO permissions (module, action, name, description) VALUES ('loyalty', 'view', 'loyalty.view', 'View Loyalty');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.name = 'loyalty.view' WHERE r.slug = 'admin';

SET SESSION sql_mode = @loyalty_sql_mode;
