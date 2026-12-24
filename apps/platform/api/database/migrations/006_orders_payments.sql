-- =============================================================================
-- 006 — Orders & Payments: extends the existing `orders`, `order_items` and `payments`
-- tables (no new tables). Orders get a payment status, method, source, tax, cached paid /
-- refunded amounts, lifecycle dates and audit columns; items keep the price actually charged;
-- payments become a ledger where refunds are their own rows linked to the original payment.
-- =============================================================================

-- Order lifecycle: pending → confirmed (fully paid) → completed; cancelled; refunded.
ALTER TABLE orders
  MODIFY COLUMN status ENUM('pending','paid','confirmed','completed','cancelled','refunded') NOT NULL DEFAULT 'pending';

UPDATE orders SET status = 'confirmed', updated_at = updated_at WHERE status = 'paid';

ALTER TABLE orders
  MODIFY COLUMN status  ENUM('pending','confirmed','completed','cancelled','refunded') NOT NULL DEFAULT 'pending',
  ADD COLUMN payment_status ENUM('unpaid','partially_paid','paid','partially_refunded','refunded') NOT NULL DEFAULT 'unpaid' AFTER status,
  ADD COLUMN payment_method ENUM('card','bank_transfer','jazzcash','easypaisa','cash') NULL AFTER payment_status,
  ADD COLUMN source         ENUM('direct','online','admin','sales','affiliate','referral') NOT NULL DEFAULT 'admin' AFTER payment_method,
  ADD COLUMN coupon_code    VARCHAR(40) NULL AFTER discount,
  ADD COLUMN tax            DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER coupon_code,
  ADD COLUMN amount_paid    DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER total,
  ADD COLUMN amount_refunded DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER amount_paid,
  ADD COLUMN confirmed_at   DATETIME NULL AFTER placed_at,
  ADD COLUMN completed_at   DATETIME NULL AFTER confirmed_at,
  ADD COLUMN refunded_at    DATETIME NULL AFTER cancelled_at,
  ADD COLUMN cancel_reason  VARCHAR(255) NULL AFTER refunded_at,
  ADD COLUMN created_by     BIGINT UNSIGNED NULL AFTER notes,
  ADD COLUMN updated_by     BIGINT UNSIGNED NULL AFTER created_by,
  ADD KEY idx_orders_placed (placed_at),
  ADD KEY idx_orders_payment_status (payment_status),
  ADD KEY idx_orders_source (source),
  ADD CONSTRAINT fk_orders_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_orders_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_orders_amounts CHECK (subtotal >= 0 AND discount >= 0 AND tax >= 0 AND total >= 0
                                           AND amount_paid >= 0 AND amount_refunded >= 0 AND amount_refunded <= amount_paid);

-- Items: the list price at the time, whether staff overrode it, and tax. Financial rows are
-- never removed with their order (RESTRICT instead of CASCADE).
ALTER TABLE order_items
  DROP FOREIGN KEY fk_order_items_order;

ALTER TABLE order_items
  ADD COLUMN list_price       DECIMAL(12,2) NULL AFTER course_id,
  ADD COLUMN price_overridden TINYINT(1) NOT NULL DEFAULT 0 AFTER unit_price,
  ADD COLUMN tax              DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER discount,
  ADD COLUMN updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_order_items_amounts CHECK (unit_price >= 0 AND quantity >= 1 AND discount >= 0 AND tax >= 0 AND total >= 0);

UPDATE order_items SET list_price = unit_price, updated_at = created_at WHERE list_price IS NULL;

-- Payments ledger: payments and refunds (type), refunds point at the payment they return.
ALTER TABLE payments
  MODIFY COLUMN method ENUM('jazzcash','easypaisa','bank_transfer','card','cash') NOT NULL,
  MODIFY COLUMN status ENUM('pending','paid','failed','refunded','partially_refunded','cancelled') NOT NULL DEFAULT 'pending',
  ADD COLUMN type            ENUM('payment','refund') NOT NULL DEFAULT 'payment' AFTER order_id,
  ADD COLUMN parent_id       BIGINT UNSIGNED NULL AFTER type,
  ADD COLUMN refunded_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER amount,
  ADD COLUMN reason          VARCHAR(255) NULL AFTER failure_reason,
  ADD COLUMN notes           VARCHAR(500) NULL AFTER reason,
  ADD COLUMN created_by      BIGINT UNSIGNED NULL AFTER metadata,
  ADD COLUMN updated_by      BIGINT UNSIGNED NULL AFTER created_by,
  ADD KEY idx_payments_type (order_id, type, status),
  ADD CONSTRAINT fk_payments_parent FOREIGN KEY (parent_id) REFERENCES payments (id),
  ADD CONSTRAINT fk_payments_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_payments_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_payments_amounts CHECK (amount >= 0 AND refunded_amount >= 0 AND refunded_amount <= amount);
