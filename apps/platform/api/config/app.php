<?php

declare(strict_types=1);

use App\Core\Env;

return [
    'env' => Env::get('APP_ENV', 'production'),
    'name' => Env::get('APP_NAME', 'TST Partner Platform API'),
    'maintenance' => ['enabled' => false],
    'mfa' => ['encryption_key' => Env::get('MFA_ENCRYPTION_KEY', ''), 'required_for_staff' => false],

    // Business timezone for calendar days staff pick ("enrolled on", "paid on"). Timestamps are
    // still stored in UTC; this only decides which day "today" is.
    'timezone' => Env::get('APP_TIMEZONE', 'Asia/Karachi'),

    // Path prefix to strip before routing when the API isn't served from the web root,
    // e.g. "/nexus-tst-loyalty-main" for http://localhost/nexus-tst-loyalty-main/api/…
    'base_path' => rtrim(Env::get('API_BASE_PATH', '') ?? '', '/'),

    // Exact origins allowed to call the API with credentials. Never "*".
    'frontend_origins' => array_values(array_filter(array_map(
        'trim',
        explode(',', Env::get('FRONTEND_ORIGINS', '') ?? ''),
    ))),

    'session' => [
        'cookie' => Env::get('SESSION_COOKIE', 'tst_session'),
        'csrf_cookie' => Env::get('CSRF_COOKIE', 'tst_csrf'),
        'lifetime_minutes' => Env::int('SESSION_LIFETIME_MINUTES', 480),     // 8 hours
        'remember_days' => Env::int('SESSION_REMEMBER_DAYS', 30),
        'idle_minutes' => Env::int('SESSION_IDLE_MINUTES', 120),             // ends unused non-remembered sessions
        // Always Secure in production, even if COOKIE_SECURE=false was copied from a dev .env.
        'secure' => Env::bool('COOKIE_SECURE', true) || strtolower((string) Env::get('APP_ENV', '')) === 'production',
        'same_site' => Env::get('COOKIE_SAMESITE', 'Lax'),
        'domain' => Env::get('COOKIE_DOMAIN', ''),
    ],

    // Portal routing (Phase 1.3.1, docs/architecture/PHASE_1_3_1_IMPLEMENTATION_REPORT.md).
    // A user's portal is decided by data: their role's `roles.portal` column. This map says which
    // application each roles.portal value signs in to; a value that maps to null (or isn't listed)
    // cannot sign in anywhere and is refused on every request (deny by default). Inside a portal,
    // every page and API call is still limited by the role's own permissions.
    'portals' => [
        'apps' => [
            'super_admin' => 'super_admin',
            'admin' => 'admin',
            // Support, Finance and Marketing (roles.portal = 'staff') use the Admin portal with their
            // own permissions. STAFF_PORTAL_ENABLED=false switches this off again (sign-in and sessions).
            'staff' => Env::bool('STAFF_PORTAL_ENABLED', true) ? 'admin' : null,
            'sales_agent' => 'sales_agent',
            'affiliate' => 'affiliate',
            'student' => 'student',
        ],
        // Where each portal lands after signing in (the Admin portal may use its own start page).
        'homes' => [
            'super_admin' => '/dashboard',
            'admin' => '/admin/dashboard',
            'sales_agent' => '/sales-agent/dashboard',
            'affiliate' => '/affiliate/dashboard',
            'student' => '/student/dashboard',
        ],
        // Which portals each sign-in page may open (POST /api/auth/login {entry}). 'common' is the
        // shared /login; 'admin' is the private Super Admin page at /admin.
        'entries' => [
            'common' => array_values(array_filter([
                Env::bool('SUPER_ADMIN_COMMON_SIGNIN', true) ? 'super_admin' : null,
                'admin', 'sales_agent', 'affiliate', 'student',
            ])),
            'admin' => ['super_admin'],
        ],
    ],

    // The one password policy: enforced by Validator::password(), published to React by
    // GET /api/auth/password-policy so the forms show the same rules.
    'password' => [
        'min_length' => Env::int('PASSWORD_MIN_LENGTH', 10),
        'max_length' => 128,
        'require_upper' => true,
        'require_lower' => true,
        'require_number' => true,
        'require_symbol' => true,
    ],

    'login_throttle' => [
        'max_per_email' => Env::int('LOGIN_MAX_ATTEMPTS', 5),
        'max_per_ip' => Env::int('LOGIN_MAX_ATTEMPTS_PER_IP', 20),
        'window_minutes' => Env::int('LOGIN_LOCKOUT_MINUTES', 15),
        // Successful public sign-ups (learner + affiliate) allowed per network per hour.
        'signups_per_ip_hour' => Env::int('SIGNUP_MAX_PER_IP_PER_HOUR', 20),
    ],

    'uploads' => [
        'avatars' => API_ROOT . '/storage/uploads/avatars',
        'max_avatar_bytes' => 2 * 1024 * 1024,
        'courses' => API_ROOT . '/storage/uploads/courses',
        'max_courses_bytes' => 2 * 1024 * 1024,
        // Support request attachments: private (served only through the API to whoever may see them).
        'support' => API_ROOT . '/storage/uploads/support',
    ],

    // Help & Support. Contact channels are shown only when set (nothing is invented); requests are
    // answered in the app. Attachment limits apply per message.
    // Email (Settings → Mail; App\Services\Mail). The SMTP connection itself is configured by the
    // Super Admin and stored in mail_settings; only server-side secrets and trusted URLs live here.
    'mail' => [
        // base64 of 32 random bytes; encrypts the SMTP password (separate from LMS_ENCRYPTION_KEY).
        'encryption_key' => Env::get('MAIL_ENCRYPTION_KEY', ''),
        // Absolute address of the web app for links in emails (never taken from the request's Host).
        // Falls back to the first FRONTEND_ORIGINS entry.
        'frontend_url' => rtrim((string) (Env::get('APP_FRONTEND_URL', '') ?: explode(',', Env::get('FRONTEND_ORIGINS', '') ?? '')[0]), '/'),
        'timeout_seconds' => max(5, min(60, Env::int('MAIL_TIMEOUT_SECONDS', 15))),
        // Optional CA bundle for a mail relay with a private certificate authority. Certificates are
        // always verified; this only adds trust in that CA.
        'ca_file' => Env::get('MAIL_CA_FILE', ''),
        'test_emails_per_hour' => 10,
        'reset_token_minutes' => max(10, min(120, Env::int('PASSWORD_RESET_MINUTES', 30))),
        'reset_requests_per_hour_per_email' => 3,
        'reset_requests_per_hour_per_ip' => 10,
        'batch_size' => 50,
    ],

    // Public sign-up switches (the Super Admin can change them in Settings — PlatformSettingsService).
    'registration' => [
        'learner' => Env::bool('LEARNER_REGISTRATION_OPEN', true),
        'affiliate' => Env::bool('AFFILIATE_APPLICATIONS_OPEN', true),
    ],

    // How the platform names itself on sign-in pages and in Settings (editable by the Super Admin).
    'identity' => [
        'platform_name' => Env::get('PLATFORM_NAME', 'TST Partner Education Platform'),
        'organization_name' => Env::get('ORGANIZATION_NAME', 'TST Education'),
    ],

    'support' => [
        'email' => Env::get('SUPPORT_EMAIL', ''),
        'phone' => Env::get('SUPPORT_PHONE', ''),
        'whatsapp' => Env::get('SUPPORT_WHATSAPP', ''),
        'hours' => Env::get('SUPPORT_HOURS', ''),
        'max_files' => max(1, Env::int('SUPPORT_MAX_FILES', 5)),
        'max_file_bytes' => max(102400, Env::int('SUPPORT_MAX_FILE_BYTES', 5 * 1024 * 1024)),
        // New requests per user per hour (abuse guard).
        'max_per_hour' => max(1, Env::int('SUPPORT_MAX_REQUESTS_PER_HOUR', 5)),
    ],

    // Orders: tax applied to each item (percent of the line after discount) and the largest
    // refund an Admin may issue in one go — bigger refunds need a Super Admin.
    'orders' => [
        'tax_rate' => (float) Env::get('ORDER_TAX_RATE', '0'),
        'admin_refund_limit' => (float) Env::get('ADMIN_REFUND_LIMIT', '50000'),
    ],

    // Referrals: last valid affiliate click wins. A click must lead to a sign-up, and a sign-up
    // to an order, within `attribution_days`. Repeat clicks by the same visitor on the same link
    // inside `click_dedupe_minutes` count once. The visitor cookie holds a random id only.
    'referrals' => [
        'attribution_days' => Env::int('REFERRAL_ATTRIBUTION_DAYS', 30),
        'click_dedupe_minutes' => Env::int('REFERRAL_CLICK_DEDUPE_MINUTES', 1440),
        'visitor_cookie' => Env::get('REFERRAL_VISITOR_COOKIE', 'tst_vid'),
        // Admins may set custom commission rates up to this (Super Admins up to 100).
        'admin_max_commission_rate' => (float) Env::get('ADMIN_MAX_COMMISSION_RATE', '15'),
    ],

    'commissions' => [
        // Days a new commission stays pending (refund window) before it becomes available.
        'validation_days' => max(0, Env::int('COMMISSION_VALIDATION_DAYS', 14)),
        // Programme default when no rule, affiliate rate or course rate applies (percent).
        'default_rate' => Env::get('COMMISSION_DEFAULT_RATE', '10'),
        // The largest fixed amount (PKR) an Admin may put in a rule; Super Admins have no cap.
        'admin_max_fixed' => Env::get('COMMISSION_ADMIN_MAX_FIXED', '50000'),
    ],

    'wallets' => [
        // Every wallet (and every ledger row) is in this currency; commissions in another are not credited.
        'currency' => strtoupper((string) Env::get('WALLET_CURRENCY', 'PKR')),
        // The largest single manual adjustment (PKR) a Super Admin can post — a guard against typos.
        'adjustment_max' => Env::get('WALLET_ADJUSTMENT_MAX', '1000000'),
    ],

    'loyalty' => [
        // Points expire after this many months without any loyalty activity (earning, redeeming, adjustment).
        'expiry_months' => max(1, Env::int('LOYALTY_EXPIRY_MONTHS', 24)),
        // Display value of one point (outstanding balance valuation only — points are never cash).
        'point_value_pkr' => Env::get('LOYALTY_POINT_VALUE_PKR', '1'),
        // Staff other than the Super Admin: largest single manual adjustment, and priciest reward they may create.
        'admin_adjust_limit' => max(1, Env::int('LOYALTY_ADMIN_ADJUST_LIMIT', 1000)),
        'admin_reward_limit' => max(50, Env::int('LOYALTY_ADMIN_REWARD_LIMIT', 5000)),
    ],

    'sales' => [
        // Commission % for an agent without their own rate, and the bounds staff may set
        // (Admins up to admin_max_rate; Super Admins up to max_rate).
        'default_rate' => Env::get('SALES_DEFAULT_COMMISSION_RATE', '5'),
        'min_rate' => Env::get('SALES_MIN_COMMISSION_RATE', '1'),
        'admin_max_rate' => Env::get('SALES_ADMIN_MAX_COMMISSION_RATE', '10'),
        'max_rate' => Env::get('SALES_MAX_COMMISSION_RATE', '30'),
        // A sales commission is pending for validation_days after the order is paid (the first
        // refund_window_days are the customer's refund window), then becomes available.
        'validation_days' => max(0, Env::int('SALES_COMMISSION_VALIDATION_DAYS', 7)),
        'refund_window_days' => max(0, Env::int('SALES_REFUND_WINDOW_DAYS', 5)),
        // Monthly revenue target bounds (PKR) staff may set.
        'min_target' => Env::int('SALES_MIN_TARGET', 10000),
        'max_target' => Env::int('SALES_MAX_TARGET', 5000000),
    ],

    // External LMS (learning happens there; TST hands paid learners over). The API key is stored
    // encrypted with `encryption_key` (base64 of 32 random bytes, e.g. `php -r "echo base64_encode(random_bytes(32));"`).
    // Without it the key can't be saved. Requests time out after `timeout_seconds` so a slow LMS
    // never holds up a payment or enrollment (the sync is recorded as failed and can be retried).
    'lms' => [
        'encryption_key' => Env::get('LMS_ENCRYPTION_KEY', ''),
        'timeout_seconds' => max(2, Env::int('LMS_TIMEOUT_SECONDS', 10)),
        // Stage L1 (Moodle): the server-wide switch for LMS traffic. OFF unless LMS_INTEGRATION_ALLOWED=true: while
        // off, nothing is sent to Moodle (not even a connection test) and no Moodle capability can be switched on.
        'integration_allowed' => Env::bool('LMS_INTEGRATION_ALLOWED', false),
        // Stage L3 (Moodle Analytics, manual sync): a report read with no answer or an HTTP 5xx is tried again, up to
        // `report_attempts` times (1–3) with `report_retry_delay_ms` between tries. A Moodle refusal is never retried.
        'report_attempts' => max(1, min(3, Env::int('LMS_REPORT_ATTEMPTS', 2))),
        'report_retry_delay_ms' => max(0, min(5000, Env::int('LMS_REPORT_RETRY_DELAY_MS', 500))),
        // Stage L4 (enrolment inspection): participants read per Moodle request (2–1000). The same attempts and delay
        // as above apply to every Stage L4 read (catalogue, course checks, participant lists).
        'inspect_page_size' => max(2, min(1000, Env::int('LMS_INSPECT_PAGE_SIZE', 500))),
        // Stage L5 (controlled enrolment): the separate server switch for real Moodle enrolment requests. OFF unless
        // LMS_ENROLMENT_EXECUTION_ALLOWED=true. While off, enrolments can be prepared and validated but nothing is
        // ever sent to Moodle's enrol function. It cannot be changed from the browser. The global switch and the
        // Course enrolment capability must also be on.
        'enrolment_execution_allowed' => Env::bool('LMS_ENROLMENT_EXECUTION_ALLOWED', false),
        // Stage L5: an enrolment whose outcome is uncertain (timeout or unclear answer after sending) can be checked
        // against Moodle only once the request's own timeout (timeout_seconds) plus this many seconds has passed since
        // it was sent, so a late write is seen before deciding (0-3600, default 120).
        'reconcile_delay_seconds' => max(0, min(3600, Env::int('LMS_RECONCILE_DELAY_SECONDS', 120))),
        // Stage L6/L7 (D13): most learners one manual Moodle progress sync requests — a hard limit of 200 (may be
        // lowered, never raised); the rest wait for the next sync.
        'progress_max_learners' => max(1, min(200, Env::int('LMS_PROGRESS_MAX_LEARNERS', 200))),
        // Stage L7 (D13): longest a progress sync may run — a hard limit of 240 seconds (5-240, may be lowered).
        'progress_time_limit_seconds' => max(5, min(240, Env::int('LMS_PROGRESS_TIME_LIMIT_SECONDS', 240))),
        // Stage L7: integration areas whose staging validation has been completed and signed off by the owner
        // (comma list of: connection, reporting, mapping, enrolment, progress). Until an area is listed the Moodle
        // status screen never shows it READY. Set by whoever deploys, never from the browser. Empty by default.
        'staging_verified' => array_values(array_filter(array_map('trim', explode(',', (string) Env::get('LMS_STAGING_VERIFIED', ''))))),
        // Stage L7: a Moodle token older than this many days is flagged for rotation on the status screen (30-730).
        'token_rotation_days' => max(30, min(730, Env::int('LMS_TOKEN_ROTATION_DAYS', 180))),
        // Retention (database/lms-retention.php): LMS sync log 365 days, Moodle health checks 90 days.
        'log_retention_days' => 365,
        'health_retention_days' => 90,
    ],

    'payouts' => [
        // The smallest and largest single payout an affiliate or sales agent can request (PKR).
        'min_amount' => Env::get('MIN_PAYOUT_AMOUNT', '5000'),
        'max_amount' => Env::get('MAX_PAYOUT_AMOUNT', '1000000'),
    ],

    // Public website enquiries (Stage 1.3.8): POST /api/public/enquiries, stored unassigned in
    // website_enquiries for the Super Admin to assign. OFF unless PUBLIC_ENQUIRIES_ENABLED=true, and even then
    // it answers 503 until the Turnstile secret, allowed hostnames, hash key and privacy-notice version are set
    // (App\Services\Enquiries\EnquirySettings::problems()). Stage 1.3.11: new, assigned, closed and reopened enquiries
    // notify the people concerned through the existing notification and email system (see 'notifications' below).
    'enquiries' => [
        'enabled' => Env::bool('PUBLIC_ENQUIRIES_ENABLED', false),
        // Keyed HMAC for IP hashes, duplicate fingerprints and rate-limit keys (at least 32 characters).
        'hash_key' => Env::get('ENQUIRY_HASH_KEY', ''),
        // The privacy-notice version the visitor consents to; stored with every enquiry.
        'privacy_notice_version' => Env::get('ENQUIRY_PRIVACY_NOTICE_VERSION', ''),
        // Largest accepted request body (bytes); larger requests get 413 before the body is read.
        'max_body_bytes' => max(2048, min(65536, Env::int('ENQUIRY_MAX_BODY_BYTES', 16384))),
        // Counted submission attempts per client IP per hour (mobile and office networks share IPs: keep it
        // generous), stored enquiries per email per day, and all stored enquiries per hour (a ceiling).
        'max_per_ip_hour' => max(1, Env::int('ENQUIRY_MAX_PER_IP_PER_HOUR', 20)),
        'max_per_email_day' => max(1, Env::int('ENQUIRY_MAX_PER_EMAIL_PER_DAY', 5)),
        'max_total_hour' => max(1, Env::int('ENQUIRY_MAX_TOTAL_PER_HOUR', 500)),
        // The same contact sending the same enquiry again within this window is not stored twice.
        'duplicate_window_minutes' => max(1, Env::int('ENQUIRY_DUPLICATE_WINDOW_MINUTES', 1440)),
        // Retention (database/purge-enquiries.php): enquiries never turned into a lead are deleted, and those
        // linked to a lead are anonymised (the lead keeps the CRM copy), after retention_days; spam after
        // spam_retention_days. Owner/legal to confirm the periods before go-live.
        'retention_days' => max(30, Env::int('ENQUIRY_RETENTION_DAYS', 365)),
        'spam_retention_days' => max(1, Env::int('ENQUIRY_SPAM_RETENTION_DAYS', 30)),
        // Extra origins (the public website's, if it is not served from the API's origin) allowed to send
        // enquiries cross-origin — for this one endpoint only and WITHOUT credentials. Never "*".
        'allowed_origins' => array_values(array_filter(array_map(
            'trim',
            explode(',', Env::get('ENQUIRY_ALLOWED_ORIGINS', '') ?? ''),
        ), static fn (string $o) => $o !== '' && $o !== '*')),
        // Regional markets: which currencies a visitor may ask for, and the default. Not tied to the
        // platform's PKR defaults (orders, wallets), which are unchanged.
        // Stage 1.3.11 (staff notifications, never shown to visitors):
        //   timezone        local time shown in enquiry emails;
        //   email_language  language of the enquiry emails for this market's enquiries (en | vi);
        //   notify          optional regional team: the Super Admins (by account email) who hear about this market's
        //                   enquiries. Only ACTIVE SUPER ADMIN accounts count; any other address is ignored. Empty, or
        //                   no listed address matching an active Super Admin, means every active Super Admin.
        'markets' => [
            'vn' => ['label' => 'Vietnam', 'currencies' => ['VND', 'USD'], 'default_currency' => 'VND', 'default_language' => 'vi',
                'timezone' => 'Asia/Ho_Chi_Minh', 'email_language' => Env::get('ENQUIRY_EMAIL_LANGUAGE_VN', 'en'),
                'notify' => array_values(array_filter(array_map('trim', explode(',', Env::get('ENQUIRY_NOTIFY_VN', '') ?? ''))))],
            'pk' => ['label' => 'Pakistan', 'currencies' => ['PKR'], 'default_currency' => 'PKR', 'default_language' => 'en',
                'timezone' => 'Asia/Karachi', 'email_language' => Env::get('ENQUIRY_EMAIL_LANGUAGE_PK', 'en'),
                'notify' => array_values(array_filter(array_map('trim', explode(',', Env::get('ENQUIRY_NOTIFY_PK', '') ?? ''))))],
        ],
        // Stage 1.3.11: enquiry notifications. In-app notifications always follow the recipient's in-app settings;
        // emails go through the existing outbox (mail_outbox, api/database/send-mail.php) only while email delivery
        // is on in Settings → Mail and the recipient's own email switch allows it.
        'notifications' => [
            // Which events also send an email (in-app notifications are sent for all four).
            'email_events' => array_values(array_intersect(
                ['received', 'assigned', 'closed', 'reopened'],
                array_map('trim', explode(',', Env::get('ENQUIRY_EMAIL_EVENTS', 'received,assigned,closed,reopened') ?? '')),
            )),
            // At most this many "new enquiry" emails per Super Admin per hour (a burst of enquiries still creates
            // every in-app notification; only the extra emails are left out).
            'max_received_emails_per_hour' => max(1, Env::int('ENQUIRY_EMAIL_MAX_PER_HOUR', 30)),
        ],
        // Cloudflare Turnstile, verified on the server for every enquiry (fails closed).
        'turnstile' => [
            'secret' => Env::get('TURNSTILE_SECRET_KEY', ''),
            // Public site key, for the website widget later (not secret).
            'site_key' => Env::get('TURNSTILE_SITE_KEY', ''),
            // The hostnames the widget runs on; a token solved anywhere else is refused.
            'allowed_hostnames' => array_values(array_filter(array_map(
                static fn (string $h) => strtolower(trim($h)),
                explode(',', Env::get('TURNSTILE_ALLOWED_HOSTNAMES', '') ?? ''),
            ))),
            // The widget's data-action; a token issued for another action is refused.
            'expected_action' => Env::get('TURNSTILE_EXPECTED_ACTION', 'enquiry'),
            'timeout_seconds' => max(2, min(15, Env::int('TURNSTILE_TIMEOUT_SECONDS', 5))),
            // Automated tests only: honoured when APP_ENV is testing or local, ignored everywhere else.
            'verify_url' => Env::get('TURNSTILE_VERIFY_URL', ''),
        ],
    ],
];
