-- =============================================================================
-- 002 — Platform modules (structure only; business logic arrives module by module).
-- Students · Courses · Enrollments · Orders · Payments · Affiliates · Sales ·
-- Commissions · Wallets · Payouts · Loyalty · Notifications · Campaigns
-- =============================================================================

-- ---------------------------------------------------------------- Students
CREATE TABLE students (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id          BIGINT UNSIGNED NULL,          -- learner account (null for offline-only records)
  student_code     VARCHAR(20)  NOT NULL,         -- e.g. STU-10482
  full_name        VARCHAR(120) NOT NULL,
  email            VARCHAR(190) NULL,
  phone            VARCHAR(30)  NULL,
  date_of_birth    DATE NULL,
  gender           ENUM('male','female','prefer_not_to_say') NULL,
  address          VARCHAR(255) NULL,
  city             VARCHAR(80)  NULL,
  country          VARCHAR(80)  NULL,
  status           ENUM('active','inactive','graduated','suspended') NOT NULL DEFAULT 'active',
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_code (student_code),
  UNIQUE KEY uq_students_user (user_id),
  KEY idx_students_email (email),
  KEY idx_students_status (status),
  CONSTRAINT fk_students_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Courses
CREATE TABLE course_categories (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(100) NOT NULL,
  slug        VARCHAR(100) NOT NULL,
  status      ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_course_categories_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE courses (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid            CHAR(36)      NOT NULL,
  code            VARCHAR(30)   NOT NULL,
  title           VARCHAR(200)  NOT NULL,
  slug            VARCHAR(200)  NOT NULL,
  category_id     BIGINT UNSIGNED NULL,
  awarding_body   VARCHAR(120)  NULL,
  description     TEXT NULL,
  price           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  currency        CHAR(3)       NOT NULL DEFAULT 'PKR',
  duration_hours  SMALLINT UNSIGNED NULL,
  lessons_count   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  status          ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_courses_uuid (uuid),
  UNIQUE KEY uq_courses_code (code),
  UNIQUE KEY uq_courses_slug (slug),
  KEY idx_courses_category (category_id),
  KEY idx_courses_status (status),
  CONSTRAINT fk_courses_category FOREIGN KEY (category_id) REFERENCES course_categories (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Affiliates (before orders: orders reference them)
CREATE TABLE affiliates (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id          BIGINT UNSIGNED NOT NULL,
  partner_code     VARCHAR(30)  NOT NULL,     -- e.g. KAMRAN31, used in referral links
  tier             VARCHAR(40)  NULL,
  commission_rate  DECIMAL(5,2) NOT NULL DEFAULT 10.00,
  status           ENUM('pending','active','suspended','rejected') NOT NULL DEFAULT 'pending',
  approved_at      DATETIME NULL,
  approved_by      BIGINT UNSIGNED NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_affiliates_user (user_id),
  UNIQUE KEY uq_affiliates_code (partner_code),
  KEY idx_affiliates_status (status),
  CONSTRAINT fk_affiliates_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_affiliates_approved_by FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE campaigns (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  affiliate_id  BIGINT UNSIGNED NULL,          -- null = platform-wide campaign
  name          VARCHAR(150) NOT NULL,
  slug          VARCHAR(150) NOT NULL,
  channel       VARCHAR(50)  NULL,
  starts_at     DATETIME NULL,
  ends_at       DATETIME NULL,
  budget        DECIMAL(12,2) NULL,
  status        ENUM('draft','active','paused','ended') NOT NULL DEFAULT 'draft',
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_campaigns_slug (slug),
  KEY idx_campaigns_affiliate (affiliate_id),
  KEY idx_campaigns_status (status),
  CONSTRAINT fk_campaigns_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE affiliate_links (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  affiliate_id  BIGINT UNSIGNED NOT NULL,
  campaign_id   BIGINT UNSIGNED NULL,
  course_id     BIGINT UNSIGNED NULL,
  name          VARCHAR(120) NOT NULL,
  code          VARCHAR(40)  NOT NULL,
  target_url    VARCHAR(500) NOT NULL,
  status        ENUM('active','disabled') NOT NULL DEFAULT 'active',
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_affiliate_links_code (code),
  KEY idx_affiliate_links_affiliate (affiliate_id),
  CONSTRAINT fk_affiliate_links_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id) ON DELETE CASCADE,
  CONSTRAINT fk_affiliate_links_campaign FOREIGN KEY (campaign_id) REFERENCES campaigns (id) ON DELETE SET NULL,
  CONSTRAINT fk_affiliate_links_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE referral_clicks (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  affiliate_link_id  BIGINT UNSIGNED NOT NULL,
  ip_hash            CHAR(64)     NULL,        -- hashed, not the raw IP
  user_agent         VARCHAR(255) NULL,
  referer            VARCHAR(500) NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_referral_clicks_link (affiliate_link_id, created_at),
  CONSTRAINT fk_referral_clicks_link FOREIGN KEY (affiliate_link_id) REFERENCES affiliate_links (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Sales
CREATE TABLE customers (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sales_agent_id  BIGINT UNSIGNED NULL,         -- users.id of the owning agent
  student_id      BIGINT UNSIGNED NULL,         -- once they become a learner
  full_name       VARCHAR(120) NOT NULL,
  email           VARCHAR(190) NULL,
  phone           VARCHAR(30)  NULL,
  city            VARCHAR(80)  NULL,
  source          VARCHAR(50)  NULL,
  status          ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_customers_agent (sales_agent_id),
  KEY idx_customers_student (student_id),
  KEY idx_customers_phone (phone),
  CONSTRAINT fk_customers_agent FOREIGN KEY (sales_agent_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_customers_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sales_leads (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sales_agent_id     BIGINT UNSIGNED NULL,
  customer_id        BIGINT UNSIGNED NULL,
  course_id          BIGINT UNSIGNED NULL,
  full_name          VARCHAR(120) NOT NULL,
  email              VARCHAR(190) NULL,
  phone              VARCHAR(30)  NULL,
  source             VARCHAR(50)  NULL,
  priority           ENUM('low','medium','high') NOT NULL DEFAULT 'medium',
  stage              ENUM('new','contacted','qualified','proposal','won','lost') NOT NULL DEFAULT 'new',
  next_follow_up_at  DATETIME NULL,
  notes              TEXT NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sales_leads_agent (sales_agent_id, stage),
  KEY idx_sales_leads_follow_up (next_follow_up_at),
  CONSTRAINT fk_sales_leads_agent FOREIGN KEY (sales_agent_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_leads_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_leads_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Orders & payments
CREATE TABLE orders (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid            CHAR(36)      NOT NULL,
  order_number    VARCHAR(30)   NOT NULL,       -- e.g. ORD-26-1482
  student_id      BIGINT UNSIGNED NULL,
  customer_id     BIGINT UNSIGNED NULL,
  affiliate_id    BIGINT UNSIGNED NULL,         -- referral attribution
  subtotal        DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  discount        DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  total           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  currency        CHAR(3)       NOT NULL DEFAULT 'PKR',
  status          ENUM('pending','paid','refunded','cancelled') NOT NULL DEFAULT 'pending',
  placed_at       DATETIME NOT NULL,
  cancelled_at    DATETIME NULL,
  notes           VARCHAR(500) NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_orders_uuid (uuid),
  UNIQUE KEY uq_orders_number (order_number),
  KEY idx_orders_student (student_id),
  KEY idx_orders_customer (customer_id),
  KEY idx_orders_affiliate (affiliate_id),
  KEY idx_orders_status_placed (status, placed_at),
  CONSTRAINT fk_orders_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE order_items (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id    BIGINT UNSIGNED NOT NULL,
  course_id   BIGINT UNSIGNED NOT NULL,
  unit_price  DECIMAL(12,2) NOT NULL,
  quantity    SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  discount    DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  total       DECIMAL(12,2) NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_order_items_order (order_id),
  KEY idx_order_items_course (course_id),
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payments (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id         BIGINT UNSIGNED NOT NULL,
  transaction_ref  VARCHAR(40)  NOT NULL,      -- e.g. TXN-2614827
  method           ENUM('jazzcash','easypaisa','bank_transfer','card') NOT NULL,
  gateway_ref      VARCHAR(100) NULL,
  amount           DECIMAL(12,2) NOT NULL,
  currency         CHAR(3) NOT NULL DEFAULT 'PKR',
  status           ENUM('pending','paid','failed','refunded') NOT NULL DEFAULT 'pending',
  failure_reason   VARCHAR(255) NULL,
  paid_at          DATETIME NULL,
  refunded_at      DATETIME NULL,
  metadata         LONGTEXT NULL CHECK (metadata IS NULL OR JSON_VALID(metadata)),
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_ref (transaction_ref),
  KEY idx_payments_order (order_id),
  KEY idx_payments_status (status, created_at),
  CONSTRAINT fk_payments_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Which sales agent (and lead) an order is credited to.
CREATE TABLE sales_orders (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id        BIGINT UNSIGNED NOT NULL,
  sales_agent_id  BIGINT UNSIGNED NOT NULL,
  customer_id     BIGINT UNSIGNED NULL,
  lead_id         BIGINT UNSIGNED NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sales_orders_order (order_id),
  KEY idx_sales_orders_agent (sales_agent_id, created_at),
  CONSTRAINT fk_sales_orders_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_sales_orders_agent FOREIGN KEY (sales_agent_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_sales_orders_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_sales_orders_lead FOREIGN KEY (lead_id) REFERENCES sales_leads (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE referrals (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  affiliate_id      BIGINT UNSIGNED NOT NULL,
  referred_user_id  BIGINT UNSIGNED NULL,
  order_id          BIGINT UNSIGNED NULL,
  status            ENUM('pending','converted','rejected') NOT NULL DEFAULT 'pending',
  reason            VARCHAR(255) NULL,
  converted_at      DATETIME NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_referrals_affiliate (affiliate_id, status),
  KEY idx_referrals_order (order_id),
  CONSTRAINT fk_referrals_affiliate FOREIGN KEY (affiliate_id) REFERENCES affiliates (id) ON DELETE CASCADE,
  CONSTRAINT fk_referrals_user FOREIGN KEY (referred_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_referrals_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Enrollments
CREATE TABLE enrollments (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_code  VARCHAR(30)  NOT NULL,      -- e.g. ENR-26-0433
  student_id       BIGINT UNSIGNED NOT NULL,
  course_id        BIGINT UNSIGNED NOT NULL,
  order_item_id    BIGINT UNSIGNED NULL,
  status           ENUM('pending','active','completed','cancelled') NOT NULL DEFAULT 'pending',
  progress         TINYINT UNSIGNED NOT NULL DEFAULT 0,
  enrolled_at      DATETIME NOT NULL,
  starts_at        DATETIME NULL,
  completed_at     DATETIME NULL,
  certificate_code VARCHAR(30) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_enrollments_code (enrollment_code),
  UNIQUE KEY uq_enrollments_certificate (certificate_code),
  KEY idx_enrollments_student (student_id, status),
  KEY idx_enrollments_course (course_id),
  CONSTRAINT fk_enrollments_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE RESTRICT,
  CONSTRAINT fk_enrollments_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_enrollments_order_item FOREIGN KEY (order_item_id) REFERENCES order_items (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Commissions
CREATE TABLE commission_rules (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(120) NOT NULL,
  applies_to  ENUM('affiliate','sales_agent') NOT NULL,
  course_id   BIGINT UNSIGNED NULL,           -- null = all courses
  rate_type   ENUM('percent','fixed') NOT NULL DEFAULT 'percent',
  rate        DECIMAL(10,2) NOT NULL,
  valid_from  DATE NULL,
  valid_to    DATE NULL,
  status      ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_commission_rules_scope (applies_to, status),
  CONSTRAINT fk_commission_rules_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE commissions (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  beneficiary_user_id  BIGINT UNSIGNED NOT NULL,
  source_type          ENUM('affiliate','sales_agent') NOT NULL,
  order_id             BIGINT UNSIGNED NOT NULL,
  commission_rule_id   BIGINT UNSIGNED NULL,
  base_amount          DECIMAL(12,2) NOT NULL,
  rate                 DECIMAL(10,2) NOT NULL,
  amount               DECIMAL(12,2) NOT NULL,
  status               ENUM('pending','available','paid','rejected','reversed') NOT NULL DEFAULT 'pending',
  available_at         DATETIME NULL,
  paid_at              DATETIME NULL,
  created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_commissions_order_beneficiary (order_id, beneficiary_user_id, source_type),
  KEY idx_commissions_beneficiary (beneficiary_user_id, status),
  CONSTRAINT fk_commissions_user FOREIGN KEY (beneficiary_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_commissions_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE RESTRICT,
  CONSTRAINT fk_commissions_rule FOREIGN KEY (commission_rule_id) REFERENCES commission_rules (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Wallets & payouts
CREATE TABLE wallets (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id            BIGINT UNSIGNED NOT NULL,
  currency           CHAR(3) NOT NULL DEFAULT 'PKR',
  available_balance  DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  pending_balance    DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  lifetime_earned    DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wallets_user (user_id),
  CONSTRAINT fk_wallets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE wallet_transactions (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  wallet_id       BIGINT UNSIGNED NOT NULL,
  type            ENUM('commission','payout','refund','adjustment','reward','reversal') NOT NULL,
  direction       ENUM('credit','debit') NOT NULL,
  amount          DECIMAL(12,2) NOT NULL,
  balance_after   DECIMAL(12,2) NOT NULL,
  reference_type  VARCHAR(50) NULL,
  reference_id    BIGINT UNSIGNED NULL,
  description     VARCHAR(255) NULL,
  status          ENUM('pending','completed','failed') NOT NULL DEFAULT 'completed',
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_wallet_transactions_wallet (wallet_id, created_at),
  KEY idx_wallet_transactions_reference (reference_type, reference_id),
  CONSTRAINT fk_wallet_transactions_wallet FOREIGN KEY (wallet_id) REFERENCES wallets (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payout_requests (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  wallet_id         BIGINT UNSIGNED NOT NULL,
  user_id           BIGINT UNSIGNED NOT NULL,
  amount            DECIMAL(12,2) NOT NULL,
  method            ENUM('bank_transfer','jazzcash','easypaisa') NOT NULL,
  account_details   LONGTEXT NULL CHECK (account_details IS NULL OR JSON_VALID(account_details)),
  status            ENUM('pending','processing','approved','paid','rejected','cancelled') NOT NULL DEFAULT 'pending',
  requested_at      DATETIME NOT NULL,
  processed_by      BIGINT UNSIGNED NULL,
  processed_at      DATETIME NULL,
  rejection_reason  VARCHAR(255) NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_payout_requests_user (user_id, status),
  KEY idx_payout_requests_status (status, requested_at),
  CONSTRAINT fk_payout_requests_wallet FOREIGN KEY (wallet_id) REFERENCES wallets (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payout_requests_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_payout_requests_processed_by FOREIGN KEY (processed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payout_transactions (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payout_request_id  BIGINT UNSIGNED NOT NULL,
  transaction_ref    VARCHAR(60) NOT NULL,
  amount             DECIMAL(12,2) NOT NULL,
  method             ENUM('bank_transfer','jazzcash','easypaisa') NOT NULL,
  status             ENUM('pending','completed','failed') NOT NULL DEFAULT 'pending',
  paid_at            DATETIME NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payout_transactions_ref (transaction_ref),
  KEY idx_payout_transactions_request (payout_request_id),
  CONSTRAINT fk_payout_transactions_request FOREIGN KEY (payout_request_id) REFERENCES payout_requests (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Loyalty
CREATE TABLE loyalty_accounts (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id          BIGINT UNSIGNED NOT NULL,
  points_balance   INT NOT NULL DEFAULT 0,
  lifetime_points  INT NOT NULL DEFAULT 0,
  tier             VARCHAR(30) NOT NULL DEFAULT 'Silver',
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_loyalty_accounts_user (user_id),
  CONSTRAINT fk_loyalty_accounts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE loyalty_rewards (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name         VARCHAR(120) NOT NULL,
  slug         VARCHAR(120) NOT NULL,
  description  VARCHAR(255) NULL,
  points_cost  INT UNSIGNED NOT NULL,
  status       ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_loyalty_rewards_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE loyalty_transactions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  loyalty_account_id  BIGINT UNSIGNED NOT NULL,
  type                ENUM('earned','redeemed','expired','adjusted') NOT NULL,
  points              INT NOT NULL,                 -- signed
  source              VARCHAR(50) NULL,             -- lesson, course, referral, checkout…
  loyalty_reward_id   BIGINT UNSIGNED NULL,
  reference_type      VARCHAR(50) NULL,
  reference_id        BIGINT UNSIGNED NULL,
  description         VARCHAR(255) NULL,
  expires_at          DATETIME NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_loyalty_transactions_account (loyalty_account_id, created_at),
  CONSTRAINT fk_loyalty_transactions_account FOREIGN KEY (loyalty_account_id) REFERENCES loyalty_accounts (id) ON DELETE CASCADE,
  CONSTRAINT fk_loyalty_transactions_reward FOREIGN KEY (loyalty_reward_id) REFERENCES loyalty_rewards (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- Notifications
CREATE TABLE notifications (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  category    VARCHAR(30)  NOT NULL,        -- course, order, certificate, reward, announcement…
  type        VARCHAR(50)  NOT NULL,
  title       VARCHAR(150) NOT NULL,
  body        VARCHAR(500) NULL,
  link_url    VARCHAR(255) NULL,
  read_at     DATETIME NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user (user_id, read_at, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
