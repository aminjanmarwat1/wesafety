-- =============================================================================
-- 008 — Commission management: extends the existing `commissions` and
-- `commission_rules` tables and adds `commission_adjustments` (the reversal audit trail).
--   affiliate → referral → student → order → order item → payment → commission
-- One commission per attributed order item (never per order), created by the backend
-- when the order is paid; amounts are snapshots and are never recalculated from rules.
-- =============================================================================

-- Statuses: pending (validation period) → available → paid; cancelled (voided before it
-- became available) and reversed (refund / clawback). The old `rejected` value becomes `cancelled`.
ALTER TABLE commissions
  MODIFY COLUMN status ENUM('pending','available','paid','rejected','reversed','cancelled') NOT NULL DEFAULT 'pending';
UPDATE commissions SET status = 'cancelled' WHERE status = 'rejected';
ALTER TABLE commissions
  MODIFY COLUMN status ENUM('pending','available','paid','cancelled','reversed') NOT NULL DEFAULT 'pending';

-- Commission record: who earned it on which order item, the rule/rate snapshot, the
-- reversal total, the validation period and lifecycle dates.
ALTER TABLE commissions
  ADD COLUMN uuid               CHAR(36) NULL AFTER id,
  ADD COLUMN affiliate_id       BIGINT UNSIGNED NULL AFTER source_type,
  ADD COLUMN referral_id        BIGINT UNSIGNED NULL AFTER affiliate_id,
  ADD COLUMN order_item_id      BIGINT UNSIGNED NULL AFTER order_id,
  ADD COLUMN student_id         BIGINT UNSIGNED NULL AFTER order_item_id,
  ADD COLUMN course_id          BIGINT UNSIGNED NULL AFTER student_id,
  ADD COLUMN rule_source        ENUM('rule','affiliate_rate','course_rate','default') NOT NULL DEFAULT 'rule' AFTER commission_rule_id,
  ADD COLUMN rule_name          VARCHAR(160) NULL AFTER rule_source,
  ADD COLUMN rate_type          ENUM('percent','fixed') NOT NULL DEFAULT 'percent' AFTER rule_name,
  MODIFY COLUMN rate            DECIMAL(12,2) NOT NULL,
  ADD COLUMN reversed_amount    DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER amount,
  ADD COLUMN currency           CHAR(3) NOT NULL DEFAULT 'PKR' AFTER reversed_amount,
  ADD COLUMN status_reason      VARCHAR(255) NULL AFTER status,
  ADD COLUMN void_source        ENUM('refund','order_cancelled','referral','manual') NULL AFTER status_reason,
  ADD COLUMN earned_at          DATETIME NULL AFTER void_source,
  ADD COLUMN validation_days    SMALLINT UNSIGNED NOT NULL DEFAULT 14 AFTER earned_at,
  ADD COLUMN validation_ends_at DATETIME NULL AFTER validation_days,
  ADD COLUMN approved_at        DATETIME NULL AFTER available_at,
  ADD COLUMN approved_by        BIGINT UNSIGNED NULL AFTER approved_at,
  ADD COLUMN cancelled_at       DATETIME NULL AFTER paid_at,
  ADD COLUMN reversed_at        DATETIME NULL AFTER cancelled_at,
  ADD COLUMN notes              VARCHAR(500) NULL AFTER reversed_at,
  ADD COLUMN created_by         BIGINT UNSIGNED NULL AFTER notes,
  ADD COLUMN updated_by         BIGINT UNSIGNED NULL AFTER created_by,
  ADD KEY idx_commissions_order (order_id),
  ADD UNIQUE KEY uq_commissions_uuid (uuid),
  -- Idempotency: an order item can only ever earn one affiliate (or agent) commission.
  ADD UNIQUE KEY uq_commissions_item (order_item_id, source_type),
  ADD KEY idx_commissions_affiliate (affiliate_id, status, earned_at),
  ADD KEY idx_commissions_status (status, validation_ends_at),
  ADD KEY idx_commissions_earned (earned_at),
  ADD KEY idx_commissions_referral (referral_id),
  ADD CONSTRAINT fk_commissions_affiliate  FOREIGN KEY (affiliate_id)  REFERENCES affiliates (id),
  ADD CONSTRAINT fk_commissions_referral   FOREIGN KEY (referral_id)   REFERENCES referrals (id),
  ADD CONSTRAINT fk_commissions_order_item FOREIGN KEY (order_item_id) REFERENCES order_items (id),
  ADD CONSTRAINT fk_commissions_student    FOREIGN KEY (student_id)    REFERENCES students (id),
  ADD CONSTRAINT fk_commissions_course     FOREIGN KEY (course_id)     REFERENCES courses (id),
  ADD CONSTRAINT fk_commissions_approved_by FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_commissions_created_by  FOREIGN KEY (created_by)  REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_commissions_updated_by  FOREIGN KEY (updated_by)  REFERENCES users (id) ON DELETE SET NULL,
  -- Never negative, never reversed beyond the original amount.
  ADD CONSTRAINT chk_commissions_amounts CHECK (base_amount >= 0 AND rate >= 0 AND amount >= 0
      AND reversed_amount >= 0 AND reversed_amount <= amount AND (rate_type = 'fixed' OR rate <= 100));

-- One commission per order item replaces the old one-per-order key.
ALTER TABLE commissions DROP INDEX uq_commissions_order_beneficiary;

-- Reversal audit trail: every amount taken back from a commission (partial or full refund).
-- Rows are append-only; the commission keeps its original amount and a running reversed total.
CREATE TABLE commission_adjustments (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  commission_id   BIGINT UNSIGNED NOT NULL,
  type            ENUM('refund') NOT NULL DEFAULT 'refund',
  amount          DECIMAL(12,2) NOT NULL,
  reversed_total  DECIMAL(12,2) NOT NULL,
  order_paid      DECIMAL(12,2) NOT NULL,
  order_refunded  DECIMAL(12,2) NOT NULL,
  reason          VARCHAR(255) NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_commission_adjustments_commission (commission_id, created_at),
  CONSTRAINT fk_commission_adjustments_commission FOREIGN KEY (commission_id) REFERENCES commissions (id),
  CONSTRAINT fk_commission_adjustments_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_commission_adjustments CHECK (amount > 0 AND reversed_total >= amount AND order_refunded >= 0 AND order_paid >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Rules: scope by affiliate, course, category and partner type; explicit priority; notes; audit.
ALTER TABLE commission_rules
  ADD COLUMN affiliate_id BIGINT UNSIGNED NULL AFTER applies_to,
  ADD COLUMN category_id  BIGINT UNSIGNED NULL AFTER course_id,
  ADD COLUMN partner_type ENUM('individual','influencer','agency','corporate') NULL AFTER category_id,
  ADD COLUMN priority     SMALLINT NOT NULL DEFAULT 0 AFTER rate,
  ADD COLUMN notes        VARCHAR(500) NULL AFTER status,
  ADD COLUMN created_by   BIGINT UNSIGNED NULL AFTER notes,
  ADD COLUMN updated_by   BIGINT UNSIGNED NULL AFTER created_by,
  ADD KEY idx_commission_rules_affiliate (affiliate_id),
  ADD KEY idx_commission_rules_category (category_id),
  ADD CONSTRAINT fk_commission_rules_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id),
  ADD CONSTRAINT fk_commission_rules_category  FOREIGN KEY (category_id) REFERENCES course_categories (id),
  ADD CONSTRAINT fk_commission_rules_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_commission_rules_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_commission_rules_rate CHECK (rate > 0 AND (rate_type = 'fixed' OR rate <= 100)),
  ADD CONSTRAINT chk_commission_rules_dates CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from);
