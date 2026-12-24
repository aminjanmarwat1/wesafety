-- =============================================================================
-- 009 — Wallet management (affiliates): extends the existing `wallets` and
-- `wallet_transactions` tables from 002 — no new wallet tables.
--   affiliate → wallet (one each) → wallet_transactions (append-only ledger)
--             → commission / commission adjustment / (future) payout references
-- Balances are only ever changed by App\Services\WalletService, in the same database
-- transaction as the commission event that caused them; every change is a ledger row
-- with the balance before and after it.
-- =============================================================================

-- Strict mode for this migration only: a value that doesn't fit (e.g. an old ledger type
-- that has no new equivalent) stops the migration instead of being silently converted.
SET @wallets_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = IF(@@SESSION.sql_mode = '', 'STRICT_ALL_TABLES', CONCAT(@@SESSION.sql_mode, ',STRICT_ALL_TABLES'));

-- Ledger types. The 002 table has never been written to; if it had rows with the old
-- types, this statement fails (strict mode) before anything else changes.
--   commission_available     credit  a commission became available (once per commission)
--   commission_reversal      debit   refund / cancellation / referral rejection / staff reversal
--   commission_reinstatement credit  a reversed commission was restored (undoes a reversal)
--   manual_adjustment        either  Super Admin correction with a reason
--   payout / payout_reversal          reserved for the Payouts module — never written yet
ALTER TABLE wallet_transactions
  MODIFY COLUMN type ENUM('commission_available','commission_reversal','commission_reinstatement',
                          'manual_adjustment','payout','payout_reversal') NOT NULL;

-- ---------------------------------------------------------------- wallets
-- available_balance  validated money the affiliate holds (never negative)
-- pending_balance    commissions still in their validation period (a projection of the
--                    commissions table, refreshed on every commission change — not ledger money)
-- amount_owed        reversals that exceeded the available balance; recovered from the next
--                    credits before anything is added to available_balance (never negative,
--                    and never at the same time as an available balance)
-- lifetime_*         running totals of the ledger: earned = commission credits,
--                    reversed = reversals − reinstatements, paid = payouts (0 until Payouts)
ALTER TABLE wallets
  ADD COLUMN uuid                CHAR(36) NULL AFTER id,
  ADD COLUMN affiliate_id        BIGINT UNSIGNED NULL AFTER user_id,
  ADD COLUMN lifetime_reversed   DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER lifetime_earned,
  ADD COLUMN lifetime_paid       DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER lifetime_reversed,
  ADD COLUMN amount_owed         DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER lifetime_paid,
  ADD COLUMN status              ENUM('active','on_hold','closed') NOT NULL DEFAULT 'active' AFTER amount_owed,
  ADD COLUMN status_reason       VARCHAR(255) NULL AFTER status,
  ADD COLUMN status_changed_at   DATETIME NULL AFTER status_reason,
  ADD COLUMN status_changed_by   BIGINT UNSIGNED NULL AFTER status_changed_at,
  ADD COLUMN last_transaction_at DATETIME NULL AFTER status_changed_by,
  ADD COLUMN created_by          BIGINT UNSIGNED NULL AFTER updated_at,
  ADD COLUMN updated_by          BIGINT UNSIGNED NULL AFTER created_by;

-- Existing wallets: an id for the API, and the affiliate they belong to (wallets were keyed
-- by user only). A wallet whose user isn't an affiliate (the sales agent's from 002) keeps
-- affiliate_id NULL: it is left untouched and outside Wallet Management.
UPDATE wallets SET uuid = UUID() WHERE uuid IS NULL;
UPDATE wallets w JOIN affiliates a ON a.user_id = w.user_id SET w.affiliate_id = a.id WHERE w.affiliate_id IS NULL;

ALTER TABLE wallets
  MODIFY COLUMN uuid CHAR(36) NOT NULL,
  ADD UNIQUE KEY uq_wallets_uuid (uuid),
  ADD UNIQUE KEY uq_wallets_affiliate (affiliate_id),
  ADD KEY idx_wallets_status (status, updated_at),
  ADD KEY idx_wallets_last_transaction (last_transaction_at),
  ADD CONSTRAINT fk_wallets_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_wallets_status_changed_by FOREIGN KEY (status_changed_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_wallets_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_wallets_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_wallets_balances CHECK (
    available_balance >= 0 AND pending_balance >= 0 AND amount_owed >= 0
    AND lifetime_earned >= 0 AND lifetime_reversed >= 0 AND lifetime_paid >= 0
    AND (available_balance = 0 OR amount_owed = 0)),
  ADD CONSTRAINT chk_wallets_currency CHECK (currency REGEXP '^[A-Z]{3}$');

-- ---------------------------------------------------------------- wallet_transactions
-- One row per balance change. balance_* is the available balance and owed_* the amount
-- owed, before and after the row; `reference` is a deterministic key (e.g.
-- commission_available:{commission uuid}) so a repeated event can never post twice.
ALTER TABLE wallet_transactions
  ADD COLUMN uuid                     CHAR(36) NULL AFTER id,
  ADD COLUMN affiliate_id             BIGINT UNSIGNED NULL AFTER wallet_id,
  ADD COLUMN currency                 CHAR(3) NOT NULL DEFAULT 'PKR' AFTER amount,
  ADD COLUMN balance_before           DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER currency,
  ADD COLUMN owed_before              DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER balance_after,
  ADD COLUMN owed_after               DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER owed_before,
  ADD COLUMN commission_id            BIGINT UNSIGNED NULL AFTER owed_after,
  ADD COLUMN commission_adjustment_id BIGINT UNSIGNED NULL AFTER commission_id,
  ADD COLUMN payout_id                BIGINT UNSIGNED NULL AFTER commission_adjustment_id,
  ADD COLUMN reference                VARCHAR(160) NULL AFTER payout_id,
  ADD COLUMN reason                   VARCHAR(120) NULL AFTER description,
  ADD COLUMN notes                    VARCHAR(500) NULL AFTER reason,
  ADD COLUMN created_by               BIGINT UNSIGNED NULL AFTER created_at;

ALTER TABLE wallet_transactions
  MODIFY COLUMN uuid CHAR(36) NOT NULL,
  MODIFY COLUMN affiliate_id BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN reference VARCHAR(160) NOT NULL,
  ADD UNIQUE KEY uq_wallet_transactions_uuid (uuid),
  ADD UNIQUE KEY uq_wallet_transactions_reference (reference),
  ADD UNIQUE KEY uq_wallet_transactions_adjustment (commission_adjustment_id),
  ADD KEY idx_wallet_transactions_affiliate (affiliate_id, created_at),
  ADD KEY idx_wallet_transactions_commission (commission_id),
  ADD KEY idx_wallet_transactions_type (type, created_at),
  ADD CONSTRAINT fk_wallet_transactions_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_wallet_transactions_commission FOREIGN KEY (commission_id) REFERENCES commissions (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_wallet_transactions_adjustment FOREIGN KEY (commission_adjustment_id) REFERENCES commission_adjustments (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_wallet_transactions_payout FOREIGN KEY (payout_id) REFERENCES payout_requests (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_wallet_transactions_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_wallet_transactions_amounts CHECK (
    amount > 0 AND balance_before >= 0 AND balance_after >= 0 AND owed_before >= 0 AND owed_after >= 0
    AND (balance_before = 0 OR owed_before = 0) AND (balance_after = 0 OR owed_after = 0)),
  ADD CONSTRAINT chk_wallet_transactions_math CHECK (
    balance_after - owed_after = balance_before - owed_before + (CASE WHEN direction = 'credit' THEN amount ELSE -amount END)),
  ADD CONSTRAINT chk_wallet_transactions_kind CHECK (
       (type = 'commission_available' AND direction = 'credit' AND commission_id IS NOT NULL)
    OR (type = 'commission_reinstatement' AND direction = 'credit' AND commission_id IS NOT NULL)
    OR (type = 'commission_reversal' AND direction = 'debit' AND commission_id IS NOT NULL)
    OR (type = 'manual_adjustment' AND reason IS NOT NULL AND commission_id IS NULL)
    OR (type = 'payout' AND direction = 'debit' AND payout_id IS NOT NULL)
    OR (type = 'payout_reversal' AND direction = 'credit' AND payout_id IS NOT NULL)),
  ADD CONSTRAINT chk_wallet_transactions_currency CHECK (currency REGEXP '^[A-Z]{3}$');

-- Append-only, enforced by the database: ledger rows can't be edited or deleted (a mistake is
-- corrected with a new row), and wallets are never deleted.
CREATE TRIGGER trg_wallet_transactions_no_update BEFORE UPDATE ON wallet_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'wallet_transactions is append-only: post a correcting transaction instead';
CREATE TRIGGER trg_wallet_transactions_no_delete BEFORE DELETE ON wallet_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'wallet_transactions is append-only: ledger rows are never deleted';
CREATE TRIGGER trg_wallets_no_delete BEFORE DELETE ON wallets FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'wallets are never deleted';

-- Admin gets view-only wallet access once (Super Admin has everything; Finance already had
-- wallets.view). On a fresh database the roles don't exist yet and the seeder's defaults do it.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.name = 'wallets.view' WHERE r.slug = 'admin';

SET SESSION sql_mode = @wallets_sql_mode;
