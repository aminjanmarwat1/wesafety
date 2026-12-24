-- =============================================================================
-- 010 — Payout management (affiliates): extends the existing `payout_requests` and
-- `payout_transactions` tables from 002 and the wallet from 009 — no new tables.
--   wallet.available → payout request (reserved) → paid (lifetime_paid)
--                                               ↘ rejected / cancelled / failed (released back)
-- Money only moves through App\Services\PayoutService + WalletService, in one database
-- transaction with the wallet row locked FOR UPDATE.
-- =============================================================================

SET @payouts_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = IF(@@SESSION.sql_mode = '', 'STRICT_ALL_TABLES', CONCAT(@@SESSION.sql_mode, ',STRICT_ALL_TABLES'));

-- Lifecycle: pending → under_review → approved → processing → paid, with rejected (from
-- pending / under review), cancelled (pending / under review / approved) and failed (processing).
ALTER TABLE payout_requests
  MODIFY COLUMN status ENUM('pending','under_review','approved','processing','paid','rejected','cancelled','failed') NOT NULL DEFAULT 'pending';

-- ---------------------------------------------------------------- wallets
-- reserved_balance: money in open payouts (pending → processing). It has left the available
-- balance (a `payout` ledger debit) and goes to lifetime_paid when paid, or back to available
-- (a `payout_reversal` credit) when the payout is rejected, cancelled or fails.
ALTER TABLE wallets
  ADD COLUMN reserved_balance DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER pending_balance;
ALTER TABLE wallets
  ADD CONSTRAINT chk_wallets_reserved CHECK (reserved_balance >= 0);

-- ---------------------------------------------------------------- payout_requests
-- account_details keeps a snapshot of where the money goes (needed to send it); responses and
-- logs only ever use account_masked.
ALTER TABLE payout_requests
  ADD COLUMN uuid                  CHAR(36) NULL AFTER id,
  ADD COLUMN affiliate_id          BIGINT UNSIGNED NULL AFTER user_id,
  ADD COLUMN currency              CHAR(3) NOT NULL DEFAULT 'PKR' AFTER amount,
  ADD COLUMN account_masked        VARCHAR(40) NULL AFTER account_details,
  ADD COLUMN source                ENUM('affiliate','staff') NOT NULL DEFAULT 'affiliate' AFTER account_masked,
  ADD COLUMN request_key           CHAR(36) NULL AFTER source,
  ADD COLUMN notes                 VARCHAR(500) NULL AFTER request_key,
  ADD COLUMN staff_note            VARCHAR(500) NULL AFTER notes,
  ADD COLUMN reviewed_at           DATETIME NULL AFTER requested_at,
  ADD COLUMN reviewed_by           BIGINT UNSIGNED NULL AFTER reviewed_at,
  ADD COLUMN approved_at           DATETIME NULL AFTER reviewed_by,
  ADD COLUMN approved_by           BIGINT UNSIGNED NULL AFTER approved_at,
  ADD COLUMN processing_reference  VARCHAR(80) NULL AFTER processed_at,
  ADD COLUMN paid_at               DATETIME NULL AFTER processing_reference,
  ADD COLUMN paid_by               BIGINT UNSIGNED NULL AFTER paid_at,
  ADD COLUMN transaction_reference VARCHAR(80) NULL AFTER paid_by,
  ADD COLUMN rejected_at           DATETIME NULL AFTER transaction_reference,
  ADD COLUMN rejected_by           BIGINT UNSIGNED NULL AFTER rejected_at,
  ADD COLUMN cancelled_at          DATETIME NULL AFTER rejection_reason,
  ADD COLUMN cancelled_by          BIGINT UNSIGNED NULL AFTER cancelled_at,
  ADD COLUMN cancel_reason         VARCHAR(255) NULL AFTER cancelled_by,
  ADD COLUMN failed_at             DATETIME NULL AFTER cancel_reason,
  ADD COLUMN failed_by             BIGINT UNSIGNED NULL AFTER failed_at,
  ADD COLUMN failure_reason        VARCHAR(255) NULL AFTER failed_by,
  ADD COLUMN created_by            BIGINT UNSIGNED NULL AFTER updated_at,
  ADD COLUMN updated_by            BIGINT UNSIGNED NULL AFTER created_by;

UPDATE payout_requests SET uuid = UUID() WHERE uuid IS NULL;
UPDATE payout_requests p JOIN wallets w ON w.id = p.wallet_id SET p.affiliate_id = w.affiliate_id WHERE p.affiliate_id IS NULL;

ALTER TABLE payout_requests
  MODIFY COLUMN uuid CHAR(36) NOT NULL,
  ADD UNIQUE KEY uq_payout_requests_uuid (uuid),
  ADD UNIQUE KEY uq_payout_requests_key (wallet_id, request_key),
  ADD KEY idx_payout_requests_affiliate (affiliate_id, status),
  ADD KEY idx_payout_requests_updated (updated_at),
  ADD CONSTRAINT fk_payout_requests_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_payout_requests_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payout_requests_approved_by FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payout_requests_paid_by FOREIGN KEY (paid_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payout_requests_rejected_by FOREIGN KEY (rejected_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payout_requests_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payout_requests_failed_by FOREIGN KEY (failed_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payout_requests_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payout_requests_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_payout_requests_amount CHECK (amount > 0),
  ADD CONSTRAINT chk_payout_requests_currency CHECK (currency REGEXP '^[A-Z]{3}$'),
  ADD CONSTRAINT chk_payout_requests_paid CHECK (status <> 'paid' OR (paid_at IS NOT NULL AND transaction_reference IS NOT NULL));

-- ---------------------------------------------------------------- payout_transactions
-- The payout ledger (append-only): one row per money event of a payout —
--   reserve   available → reserved      (payout:{uuid}:reserve)
--   paid      reserved → lifetime_paid  (payout:{uuid}:paid)
--   reversal  reserved → available      (payout:{uuid}:reversal; rejected / cancelled / failed)
-- transaction_ref holds that deterministic key (unique); `reference` the bank / wallet reference.
ALTER TABLE payout_transactions
  ADD COLUMN uuid                  CHAR(36) NULL AFTER id,
  ADD COLUMN type                  ENUM('reserve','paid','reversal') NULL AFTER payout_request_id,
  ADD COLUMN wallet_id             BIGINT UNSIGNED NULL AFTER type,
  ADD COLUMN affiliate_id          BIGINT UNSIGNED NULL AFTER wallet_id,
  ADD COLUMN currency              CHAR(3) NOT NULL DEFAULT 'PKR' AFTER amount,
  ADD COLUMN wallet_transaction_id BIGINT UNSIGNED NULL AFTER status,
  ADD COLUMN available_before      DECIMAL(12,2) NULL AFTER wallet_transaction_id,
  ADD COLUMN available_after       DECIMAL(12,2) NULL AFTER available_before,
  ADD COLUMN reserved_before       DECIMAL(12,2) NULL AFTER available_after,
  ADD COLUMN reserved_after        DECIMAL(12,2) NULL AFTER reserved_before,
  ADD COLUMN paid_before           DECIMAL(12,2) NULL AFTER reserved_after,
  ADD COLUMN paid_after            DECIMAL(12,2) NULL AFTER paid_before,
  ADD COLUMN reference             VARCHAR(80) NULL AFTER paid_after,
  ADD COLUMN failure_reason        VARCHAR(255) NULL AFTER reference,
  ADD COLUMN processed_at          DATETIME NULL AFTER failure_reason,
  ADD COLUMN completed_at          DATETIME NULL AFTER paid_at,
  ADD COLUMN created_by            BIGINT UNSIGNED NULL AFTER created_at,
  ADD COLUMN updated_by            BIGINT UNSIGNED NULL AFTER created_by;

ALTER TABLE payout_transactions
  MODIFY COLUMN uuid CHAR(36) NOT NULL,
  MODIFY COLUMN type ENUM('reserve','paid','reversal') NOT NULL,
  MODIFY COLUMN wallet_id BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN affiliate_id BIGINT UNSIGNED NOT NULL,
  ADD UNIQUE KEY uq_payout_transactions_uuid (uuid),
  ADD UNIQUE KEY uq_payout_transactions_type (payout_request_id, type),
  ADD UNIQUE KEY uq_payout_transactions_wallet_tx (wallet_transaction_id),
  ADD KEY idx_payout_transactions_wallet (wallet_id, created_at),
  ADD CONSTRAINT fk_payout_transactions_wallet FOREIGN KEY (wallet_id) REFERENCES wallets (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_payout_transactions_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_payout_transactions_wallet_tx FOREIGN KEY (wallet_transaction_id) REFERENCES wallet_transactions (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_payout_transactions_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payout_transactions_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_payout_transactions_amounts CHECK (
    amount > 0 AND reserved_before >= 0 AND reserved_after >= 0 AND available_before >= 0 AND available_after >= 0
    AND paid_before >= 0 AND paid_after >= 0),
  ADD CONSTRAINT chk_payout_transactions_kind CHECK (
       (type = 'reserve'  AND wallet_transaction_id IS NOT NULL AND reserved_after = reserved_before + amount AND paid_after = paid_before)
    OR (type = 'reversal' AND wallet_transaction_id IS NOT NULL AND reserved_after = reserved_before - amount AND paid_after = paid_before)
    OR (type = 'paid'     AND wallet_transaction_id IS NULL AND reserved_after = reserved_before - amount AND paid_after = paid_before + amount
                          AND available_after = available_before AND reference IS NOT NULL)),
  ADD CONSTRAINT chk_payout_transactions_currency CHECK (currency REGEXP '^[A-Z]{3}$');

-- Append-only payout ledger; payout requests are never deleted and their money columns never change.
CREATE TRIGGER trg_payout_transactions_no_update BEFORE UPDATE ON payout_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payout_transactions is append-only: record a new payout transaction instead';
CREATE TRIGGER trg_payout_transactions_no_delete BEFORE DELETE ON payout_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payout_transactions is append-only: payout history is never deleted';
CREATE TRIGGER trg_payout_requests_no_delete BEFORE DELETE ON payout_requests FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payout requests are never deleted';
CREATE TRIGGER trg_payout_requests_immutable BEFORE UPDATE ON payout_requests FOR EACH ROW BEGIN IF NEW.amount <> OLD.amount OR NEW.wallet_id <> OLD.wallet_id OR NEW.user_id <> OLD.user_id OR NOT (NEW.affiliate_id <=> OLD.affiliate_id) OR NEW.currency <> OLD.currency OR NEW.uuid <> OLD.uuid OR NOT (NEW.request_key <=> OLD.request_key) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a payout request''s amount, wallet and owner never change'; END IF; END;

-- Admin gets view-only payout access once (approval / processing stay with Finance and Super Admin).
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.name = 'payouts.view' WHERE r.slug = 'admin';

SET SESSION sql_mode = @payouts_sql_mode;
