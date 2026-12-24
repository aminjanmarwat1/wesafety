-- =============================================================================
-- 007 — Affiliates & referrals: extends the existing `affiliates`, `affiliate_links`,
-- `referral_clicks`, `referrals` and `orders` tables (no new tables).
--   affiliate (users → affiliates) → link → click → referral → student → order
-- Commissions are NOT calculated here; this only records who referred whom.
-- =============================================================================

-- Affiliates: profile, payout details (private), lifecycle dates and audit columns.
-- commission_rate becomes optional (NULL = each course's own rate); it is configuration only.
ALTER TABLE affiliates
  MODIFY COLUMN status ENUM('pending','active','suspended','rejected','inactive') NOT NULL DEFAULT 'pending',
  MODIFY COLUMN commission_rate DECIMAL(5,2) NULL DEFAULT NULL,
  ADD COLUMN partner_type   ENUM('individual','influencer','agency','corporate') NOT NULL DEFAULT 'individual' AFTER partner_code,
  ADD COLUMN contact_person VARCHAR(120) NULL AFTER partner_type,
  ADD COLUMN website        VARCHAR(255) NULL AFTER contact_person,
  ADD COLUMN pitch          TEXT NULL AFTER website,
  ADD COLUMN notes          TEXT NULL AFTER pitch,
  ADD COLUMN status_reason  VARCHAR(255) NULL AFTER status,
  ADD COLUMN payout_method  ENUM('bank_transfer','jazzcash','easypaisa') NULL AFTER commission_rate,
  ADD COLUMN payout_bank    VARCHAR(80) NULL AFTER payout_method,
  ADD COLUMN payout_account_title VARCHAR(120) NULL AFTER payout_bank,
  ADD COLUMN payout_account VARCHAR(60) NULL AFTER payout_account_title,
  ADD COLUMN suspended_at   DATETIME NULL AFTER approved_by,
  ADD COLUMN rejected_at    DATETIME NULL AFTER suspended_at,
  ADD COLUMN created_by     BIGINT UNSIGNED NULL AFTER rejected_at,
  ADD COLUMN updated_by     BIGINT UNSIGNED NULL AFTER created_by,
  ADD KEY idx_affiliates_created (created_at),
  ADD CONSTRAINT fk_affiliates_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_affiliates_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT chk_affiliates_rate CHECK (commission_rate IS NULL OR (commission_rate >= 0 AND commission_rate <= 100));

-- Links: where the link lands, and the affiliate's default link (used for the partner code).
ALTER TABLE affiliate_links
  ADD COLUMN landing    ENUM('register','login') NOT NULL DEFAULT 'register' AFTER target_url,
  ADD COLUMN is_default TINYINT(1) NOT NULL DEFAULT 0 AFTER landing,
  ADD COLUMN created_by BIGINT UNSIGNED NULL AFTER status,
  ADD COLUMN updated_by BIGINT UNSIGNED NULL AFTER created_by,
  ADD CONSTRAINT fk_affiliate_links_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_affiliate_links_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL;

-- Referrals: one row per affiliate × visitor/learner, from the click to the converting order.
-- clicked → registered → qualified (order placed) → converted (order paid); rejected; expired.
ALTER TABLE referrals
  MODIFY COLUMN status ENUM('pending','clicked','registered','qualified','converted','rejected','expired') NOT NULL DEFAULT 'clicked';

UPDATE referrals SET status = IF(referred_user_id IS NULL, 'clicked', 'registered'), updated_at = updated_at WHERE status = 'pending';

ALTER TABLE referrals
  MODIFY COLUMN status ENUM('clicked','registered','qualified','converted','rejected','expired') NOT NULL DEFAULT 'clicked',
  ADD COLUMN affiliate_link_id BIGINT UNSIGNED NULL AFTER affiliate_id,
  ADD COLUMN student_id        BIGINT UNSIGNED NULL AFTER referred_user_id,
  ADD COLUMN visitor_hash      CHAR(64) NULL AFTER student_id,
  ADD COLUMN source            ENUM('link','code','manual') NOT NULL DEFAULT 'link' AFTER visitor_hash,
  ADD COLUMN landing_page      VARCHAR(255) NULL AFTER source,
  ADD COLUMN clicked_at        DATETIME NULL AFTER reason,
  ADD COLUMN registered_at     DATETIME NULL AFTER clicked_at,
  ADD COLUMN qualified_at      DATETIME NULL AFTER registered_at,
  ADD COLUMN rejected_at       DATETIME NULL AFTER converted_at,
  ADD COLUMN expires_at        DATETIME NULL AFTER rejected_at,
  ADD COLUMN updated_by        BIGINT UNSIGNED NULL AFTER expires_at,
  -- A learner can have only one live referral (registered, qualified or converted).
  ADD COLUMN active_student_id BIGINT UNSIGNED AS (IF(status IN ('registered','qualified','converted'), student_id, NULL)) PERSISTENT,
  ADD UNIQUE KEY uq_referrals_active_student (active_student_id),
  ADD KEY idx_referrals_visitor (visitor_hash, status),
  ADD KEY idx_referrals_student (student_id),
  ADD KEY idx_referrals_created (created_at),
  ADD CONSTRAINT fk_referrals_link FOREIGN KEY (affiliate_link_id) REFERENCES affiliate_links (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_referrals_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_referrals_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL;

UPDATE referrals r JOIN students s ON s.user_id = r.referred_user_id
   SET r.student_id = s.id,
       r.source = 'code',
       r.registered_at = COALESCE(r.registered_at, r.created_at),
       r.expires_at = COALESCE(r.expires_at, r.created_at + INTERVAL 30 DAY),
       r.updated_at = r.updated_at
 WHERE r.student_id IS NULL;

-- Clicks: who (anonymously) and where, linked to the referral they created or refreshed.
ALTER TABLE referral_clicks
  ADD COLUMN referral_id  BIGINT UNSIGNED NULL AFTER affiliate_link_id,
  ADD COLUMN visitor_hash CHAR(64) NULL AFTER ip_hash,
  ADD COLUMN user_id      BIGINT UNSIGNED NULL AFTER visitor_hash,
  ADD COLUMN landing_page VARCHAR(255) NULL AFTER referer,
  ADD KEY idx_referral_clicks_visitor (affiliate_link_id, visitor_hash, created_at),
  ADD KEY idx_referral_clicks_created (created_at),
  ADD CONSTRAINT fk_referral_clicks_referral FOREIGN KEY (referral_id) REFERENCES referrals (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_referral_clicks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL;

-- Orders keep the referral they were attributed to (never re-attributed later).
ALTER TABLE orders
  ADD COLUMN referral_id   BIGINT UNSIGNED NULL AFTER affiliate_id,
  ADD COLUMN attributed_at DATETIME NULL AFTER referral_id,
  ADD KEY idx_orders_referral (referral_id),
  ADD CONSTRAINT fk_orders_referral FOREIGN KEY (referral_id) REFERENCES referrals (id) ON DELETE RESTRICT;

-- Admins work the Admin portal's Referrals pages (view + review). Existing databases get the
-- grants once here; fresh databases get them from the seeder's defaults.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.name IN ('referrals.view', 'referrals.edit') WHERE r.slug = 'admin';
