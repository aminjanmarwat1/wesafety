# TST Partner Platform — Core PHP API

Plain PHP 8.1+ (no framework, no Composer), MySQL/MariaDB through PDO, JSON over REST.

## Local setup (XAMPP)

```powershell
copy api\.env.example api\.env          # then fill in DB_* / FRONTEND_ORIGINS, COOKIE_SECURE=false for http
C:\xampp\php\php.exe api\database\migrate.php --seed            # create DB + app user, migrate, seed
C:\xampp\php\php.exe -S 127.0.0.1:8000 -t api/public api/public/index.php
npm run dev                                                    # Vite proxies /api → 127.0.0.1:8000
```

`--fresh` drops and rebuilds a database, and is only allowed for the automated-test database:
`DB_DATABASE` and `MIGRATE_FRESH_CONFIRM` must both be `tst_partner_platform_test` in the process
environment and the server must be local (`App\Helpers\FreshResetGuard`). It is refused for any
other name, when the name comes only from `api/.env` or the default, and when `APP_ENV=production`.
The API connects as a least-privilege user (SELECT/INSERT/UPDATE/DELETE only); migrations
run with `DB_ROOT_*`.

Development demo accounts (not created in production):

| Sign-in page           | Email                    | Password        |
| ---------------------- | ------------------------ | --------------- |
| `/admin`               | admin@tstpartner.com     | Admin@123       |
| `/login`               | manager@tstpartner.com   | Manager@123     |
| `/login`               | sales@example.com        | Sales@123       |
| `/login`               | affiliate@tstpartner.com | Affiliate@123   |
| `/login`               | student@example.com      | Student@123     |
| team members           | `<first>.<last>@tstpartner.com` | `SEED_TEAM_PASSWORD` |

In production set `SEED_SUPER_ADMIN_PASSWORD` before seeding, and `COOKIE_SECURE=true`. With
`APP_ENV=production` the seed creates only roles, permissions, departments and the Super Admin
(no demo accounts, sample courses or demo activity). Deployment, scheduled jobs (Linux cron and
Windows Task Scheduler), backups and restore, migration rollback, LMS recovery and the
reconciliation procedure are in [deploy/README.md](deploy/README.md).

## Layout

```
api/
  public/index.php     front controller (+ .htaccess); point DocumentRoot here
  bootstrap.php        autoload, .env, UTC, error handling
  config/              app.php, database.php
  routes/api.php       every endpoint and its middleware
  app/Core/            Env, Config, Database (PDO), Request, Router, HttpException
  app/Middleware/      Cors, Auth (session + status + role), Permission, Csrf
  app/Controllers/     Auth, Team, Role, Student, StudentGroup, Course, Enrollment, Order, Payment,
                       Affiliate, AffiliateLink, Referral, Commission, CommissionRule, System
  app/Services/        Auth, Team, Role, Student*, Course, CourseCategory, CourseInstructor, Enrollment,
                       Order (orders + payments), Affiliate, AffiliateLink, Referral (attribution),
                       Commission (generation, reversals, validation), CommissionRule (rules + resolver),
                       ActivityLogger, PhotoStorage
  app/Models/          User, Role, Permission, Department, Session, LoginAttempt, ActivityLog
  app/Helpers/         Validator, Str, Cookie, Dates, Money (bcmath, decimal-safe)
  app/Responses/       ApiResponse — {success, message, data} / {success:false, message, errors}
  database/            migrations/*.sql, seeds/DatabaseSeeder.php, migrate.php
  storage/             logs/, uploads/avatars/, uploads/courses/ (not web-accessible)
```

## Student Management

Reuses the existing `students`, `enrollments`, `courses`, `loyalty_accounts`, `orders` tables;
migration `003_student_management.sql` extends `students` (names, contact, address, type,
source, photo, notes, `deleted_at`, `pending` status), adds `enrollments.intake`,
`courses.short_title`, and the `student_groups` / `student_group_members` tables.

| Endpoint | Permission |
| --- | --- |
| `GET /api/students` (q, status, course, group, enrollments, enrollment_status, registered, registered_from/to, sort, dir, page, per_page) | students.view |
| `GET /api/students/options` · `GET /api/students/{learnerNo}` | students.view |
| `POST /api/students` | students.create |
| `PUT /api/students/{id}` · `POST …/activate · /deactivate · /suspend · /enroll` | students.edit |
| `DELETE /api/students/{id}` (archive — soft delete, linked records kept) | students.delete |
| `POST /api/students/bulk` (activate/deactivate/suspend/pending → edit, archive → delete, assign_group → groups) | per action |
| `POST /api/students/import` (`csv`, `mapping`, `dryRun`) — server-side parse + validation, 1 MB / 2,000 rows | students.import |
| `GET /api/student-groups` · `GET /api/student-groups/{id}` | students.view |
| `POST/PUT/DELETE /api/student-groups[/{id}]` · `POST …/members` · `DELETE …/members/{learnerNo}` | students.groups |

Every student has a linked login account (`users`, role `student`) whose status mirrors the
student's; inactive/suspended/pending learners can't sign in and are signed out on change.

## Courses

Reuses the existing `courses` and `course_categories` tables; migration `004_courses.sql` adds
the catalogue fields both Courses pages edit (short description, learning outcomes, syllabus
modules, level, delivery mode, duration value/unit, language, intakes, certificate, sale price,
installments, commission rate, loyalty points, featured, cover colour, image path, sort order,
published/archived dates, created/updated by), category description/colour/order with unique
names, and `course_instructors` (linked by `courses.instructor_id`). Statuses are
`draft | active | inactive | archived` (old `published` rows became `active`); only active courses
take new enrollments, archived ones stay valid for history. The course code is set once (or
auto-assigned `CRS-###`) and can't be changed; everything references courses by id.

| Endpoint | Permission |
| --- | --- |
| `GET /api/courses` (q, status, category, instructor, delivery_mode, level, featured, price_min/max, sort, dir, page, per_page) | courses.view |
| `GET /api/courses/{id}` (course + enrollments, sales, affiliates, activity) | courses.view |
| `POST /api/courses` · `POST /api/courses/{id}/duplicate` | courses.create |
| `PUT /api/courses/{id}` (partial; code/id/uuid protected; commission rate Super Admin only) | courses.edit |
| `POST /api/courses/{id}/activate` · `/deactivate` · `POST/DELETE /api/courses/{id}/image` | courses.edit |
| `POST /api/courses/{id}/archive` (also `status: archived` through PUT) | courses.archive |
| `DELETE /api/courses/{id}` — only when no enrollments, orders, links, rules or leads refer to it (else 409) | courses.delete |
| `GET /api/course-categories` · `GET /api/course-instructors` | courses.view |
| `POST/PUT /api/course-categories[/{id}]` · `POST/PUT /api/course-instructors[/{id}]` | courses.edit |
| `DELETE /api/course-categories/{id}?move_to=` · `DELETE /api/course-instructors/{id}` | courses.delete |
| `GET /api/files/courses/{file}` — course images, signed-in users only | auth |

Images are sent as data URLs, checked by their contents (`getimagesizefromstring`, JPG/PNG/WebP,
declared type must match, ≤ 2 MB), stored under `storage/uploads/courses` with random names;
only the relative path is saved in MySQL.

## Enrollments

Reuses the existing `enrollments` table (student ↔ course, linked by id); migration
`005_enrollments.sql` adds a UUID, the `suspended` status, `source`, the assigned trainer
(`instructor_id`), `expected_end_at`, `suspended_at` / `cancelled_at` / `cancel_reason`, notes and
`created_by` / `updated_by`. The public id is the enrollment number (`ENR-000123`; UUIDs work too).
`EnrollmentService` is the only code that creates or changes enrollments — the Student form, CSV
import and `POST /api/students/{id}/enroll` all go through `EnrollmentService::enroll()`.

Rules: only **active** courses take new enrollments; a student can have one current
(pending/active/suspended) enrollment per course; transitions are pending → active →
completed, active ⇄ suspended, pending/active/suspended → cancelled (reason required), cancelled →
active (reactivation, checked like a new enrollment). Completed enrollments are final; progress
(0–100) is recorded by staff, only changes while active or suspended and is set to 100 on completion
(learning progress itself lives in the external LMS — see External LMS integration). No certificates
are generated; existing `certificate_code` and `order_item_id` links are reported, not managed.

| Endpoint | Permission |
| --- | --- |
| `GET /api/enrollments` (q, student, course, status, intake, source, instructor, category, completion, enrolled_from/to, progress_min/max, sort, dir, page, per_page) | enrollments.view |
| `GET /api/enrollments/options` · `GET /api/enrollments/{id}` | enrollments.view |
| `GET /api/enrollments/student-options?q=` · `POST /api/enrollments` | enrollments.create |
| `PUT /api/enrollments/{id}` (dates, intake, trainer, notes, progress, status) · `POST …/activate` · `…/suspend` | enrollments.edit |
| `POST /api/enrollments/{id}/complete` (also needed to create as completed) | enrollments.complete |
| `POST /api/enrollments/{id}/cancel` `{reason}` | enrollments.cancel |

## Orders & Payments

Reuses the existing `orders`, `order_items` and `payments` tables; migration
`006_orders_payments.sql` adds the order header fields (payment status, method, source, tax,
coupon, `amount_paid` / `amount_refunded`, lifecycle dates, cancel reason, created/updated by),
price snapshots on items (`list_price`, `price_overridden`, tax; FK `ON DELETE RESTRICT`) and turns
`payments` into a ledger: `type` payment | refund, `parent_id` (refund → payment), `refunded_amount`,
reason/notes, created/updated by, plus `CHECK`s so refunds never exceed payments. The public id is
the order number (`ORD-10001`; UUIDs work too); a payment is identified by its transaction reference
(unique — the same transaction can't be recorded twice).

`OrderService` owns every amount. Item prices come from the course (sale price when lower) when
the order is created; React-supplied prices, totals, statuses and refund amounts are ignored —
only users with `orders.override_price` may set a unit price or discount. Order status:
pending → confirmed (paid in full, automatic) → completed (manual); pending/confirmed → cancelled
(only while nothing net has been paid; pending payments are cancelled too); → refunded
(automatic when everything paid has been refunded). Payment status is derived from the ledger:
unpaid / partially_paid / paid / partially_refunded / refunded. Payments can't exceed the balance
due (checked under `SELECT … FOR UPDATE`); refunds are new rows, never above what is refundable,
and the original payment is kept. Admins can refund up to `ADMIN_REFUND_LIMIT` (PKR 50,000) per
refund; Super Admins have no limit. Paying does **not** enroll — "Enroll" on an item calls
`EnrollmentService::enrollFromOrderItem()` (links an existing current enrollment or creates one,
via `enrollments.order_item_id`). Card numbers are rejected in references and notes; nothing about
cards is stored or logged. Orders are never deleted (there is no delete endpoint, and
`orders.delete` is unused). Commissions are not calculated here; the affiliate / sales-agent
attribution stays on the order for the Commissions module. Affiliate attribution is never taken
from the request — see Affiliates & Referrals.

| Endpoint | Permission |
| --- | --- |
| `GET /api/orders` (search, status, payment_status, student_id, course_id, payment_method, source, affiliate, sales_agent, date_from/to, sort, direction, page, per_page) | orders.view |
| `GET /api/orders/options` · `GET /api/orders/{id}` (payments only with payments.view) | orders.view |
| `GET /api/orders/student-options?q=` · `POST /api/orders` (optional first `payment`) | orders.create |
| `PUT /api/orders/{id}` (method, source, coupon, notes; items only while unpaid; source locked once attributed) · `POST …/complete` · `POST …/items/{itemId}/enroll` | orders.edit |
| `POST /api/orders/{id}/cancel` `{reason}` | orders.cancel |
| `POST /api/orders/{id}/refund` `{amount, reason, note?, paymentId?, cancelEnrollments?}` | orders.refund |
| `POST /api/orders/{id}/payments` `{amount, method, status: paid\|pending\|failed, reference?, paidAt?}` | payments.create |
| `POST /api/payments/{ref}/confirm` · `/fail` `{reason}` · `/cancel` `{reason}` | payments.create |
| `POST /api/payments/{ref}/refund` `{amount, reason}` | payments.refund |

Settings: `ORDER_TAX_RATE` (percent, default 0) and `ADMIN_REFUND_LIMIT` (default 50000) in `.env`.

Dates staff pick (enrolled / completed / paid on) are calendar days in `APP_TIMEZONE`
(default `Asia/Karachi`); "can't be in the future" is checked against that day, and picking today
stores the current UTC time (`App\Helpers\Dates`). All timestamps are stored in UTC.

## Affiliates & Referrals

Reuses `affiliates` (one per `users` row with role `affiliate` — no second login),
`affiliate_links`, `referrals`, `referral_clicks` and `orders.affiliate_id`; migration
`007_affiliates_referrals.sql` adds the `inactive` status, partner type, contact person, website,
pitch, notes, status reason, payout method/bank/title/account and lifecycle dates to `affiliates`;
the landing page and default flag to links; the referral lifecycle
(`clicked → registered → qualified → converted`, plus `rejected` / `expired`) with the link,
learner (`student_id`), hashed visitor id, source and stage dates to `referrals` (a generated
`active_student_id` + unique index allows one live referral per learner); hashed visitor/referral
ids to clicks; and `referral_id` / `attributed_at` to `orders`. Public ids: `AFF-0001` (the partner
code works too), `REF-000123`, and the link code.

Affiliate statuses: pending → active (approve) | rejected (reject, reason); active ⇄ suspended
(suspend with reason / activate); pending/active/suspended → inactive (deactivate) → active
(activate). Only staff change status. Pending, rejected and inactive affiliates can't sign in
(rejected/inactive are signed out); suspended ones can, but their links stop attributing and they
can't create links. Affiliates only ever see their own record, links and referrals — another
affiliate's id returns 404 — and never learners' emails.

Attribution (decided server-side; the browser only holds a random HttpOnly visitor cookie
`tst_vid`, stored as a SHA-256 hash): opening any page with `?ref=CODE` posts the click to
`/api/referrals/track`. A valid code (active link of an active affiliate, or a partner code → its
default link) opens or refreshes a `clicked` referral for that affiliate × visitor, expiring after
`REFERRAL_ATTRIBUTION_DAYS`. Clicks are de-duplicated per link × visitor for
`REFERRAL_CLICK_DEDUPE_MINUTES`, capped at 20 counted clicks per link per network per day
(daily-salted IP hash, no raw IP), and an affiliate's own clicks never count. At sign-up the code on
the form and the cookie are both resolved — the newest valid one wins and other open referrals for
that visitor expire; an existing learner without a referral is attributed when they sign in.
Self-referrals (learner email or phone matches the affiliate) are rejected automatically; a live
attribution is never overwritten. Orders created inside the window for a learner with a live
referral (affiliate still active) get `affiliate_id`, `referral_id`, `attributed_at` and source
`affiliate`; `affiliateId` from React is refused and the source is locked. Paid orders convert the
referral, unpaid ones qualify it, and cancelled/refunded orders never count. Orders keep their
attribution forever, even if the affiliate is later suspended or the referral is rejected (a
rejected referral's revenue stops counting for the affiliate).

The affiliate's commission rate is a base rate used by the commission engine (Admins up to
`ADMIN_MAX_COMMISSION_RATE`, Super Admins up to 100%) — see Commission Management. Payout account
numbers are only returned masked and never logged.

| Endpoint | Permission |
| --- | --- |
| `POST /api/affiliates/register` (public application → pending) · `POST /api/referrals/track` · `GET /api/referrals/lookup?code=` | public |
| `GET /api/affiliates` (search, status, type, date_from/to, period, sort, direction, page, per_page) · `GET /api/affiliates/{id}` · `GET /api/affiliates/performance` | affiliates.view |
| `POST /api/affiliates` (status active needs affiliates.approve) | affiliates.create |
| `PUT /api/affiliates/{id}` (code and status protected) | affiliates.edit |
| `POST /api/affiliates/{id}/approve` · `/reject` `{reason}` | affiliates.approve |
| `POST /api/affiliates/{id}/suspend` `{reason}` · `/activate` | affiliates.suspend |
| `POST /api/affiliates/{id}/deactivate` | affiliates.delete |
| `GET/PUT /api/affiliates/me` · `GET /api/affiliates/me/performance` | the affiliate |
| `GET/POST /api/affiliate-links` · `GET/PUT /api/affiliate-links/{code}` · `POST …/activate` · `/deactivate` | own links, or affiliate_links.view/create/edit |
| `GET /api/referrals` (search, status incl. pending/learners, source, affiliate, link, date_from/to, sort) · `GET /api/referrals/{id}` | own, or referrals.view |
| `POST /api/referrals/{id}/reject` `{reason}` · `/restore` | referrals.edit |
| `GET /api/referrals/rewards` (search, status pending/available/paid/cancelled/reversed/awaiting, page, per_page) | referrals.view + commissions.view |
| `GET /api/learner/referral` — how the signed-in learner joined (partner, code, link/code, date) | the learner (own only) |

Referrals reward **affiliates only** (commission). Learners have no referral codes and earn no
loyalty points or discounts for referrals; the learner Referrals page shows only how they joined
(their live attribution, else an expired one — never a rejected one such as a self-referral) and
links to the affiliate application. **Referral rewards** (`ReferralRewardService`, read-only) are the
commissions whose `referral_id` is set: totals (generated, awaiting payout, paid, cancelled/reversed —
the Commissions page's figures), the list (commission, referral, affiliate, learner, course, order)
and the top referrers by converted referrals. The staff student detail (`GET /api/students/{id}`)
includes the learner's referral (id, status, affiliate, how, when). No migration.

Settings: `REFERRAL_ATTRIBUTION_DAYS` (30), `REFERRAL_CLICK_DEDUPE_MINUTES` (1440),
`REFERRAL_VISITOR_COOKIE` (`tst_vid`) and `ADMIN_MAX_COMMISSION_RATE` (15) in `.env`.
## Commission Management

Reuses `commissions` and `commission_rules`; migration `008_commissions.sql` extends `commissions`
with the affiliate, referral, order item, student and course (FKs), a UUID, the rule snapshot
(`rule_source`, `rule_name`, `rate_type`, `rate`), `reversed_amount`, currency, status reason /
void source, `earned_at`, the validation period (`validation_days`, `validation_ends_at`),
`approved_at`/`approved_by`, `cancelled_at`, `reversed_at`, notes and audit columns. Statuses are
`pending → available → paid` plus `cancelled` / `reversed` (the old `rejected` value became
`cancelled`). `UNIQUE (order_item_id, source_type)` makes generation idempotent, and
`CHECK`s keep amounts non-negative and reversals within the original amount. The only new table,
`commission_adjustments`, is the append-only audit trail of reversals. `commission_rules` gains
affiliate / category / partner-type scope, `priority`, notes and audit columns. Public ids:
`COM-000123`, `RULE-0001`.

**Generation (backend only).** Every financial change of an order (payment confirmed, refund,
cancellation, completion) ends in `OrderService::afterFinancialChange()`, which re-derives the
referral stage and calls `CommissionService::syncOrder()` in the same transaction. A paid
(confirmed/completed) order with affiliate attribution earns one commission per order item when
the referral is live and belongs to the same affiliate and learner, the affiliate is active or
suspended (historical attribution stays valid; inactive/rejected accounts earn nothing new), and
the learner isn't the affiliate (self-referral). Basis = the item's historical unit price ×
quantity − discount (excluding tax), never the current course price. React can't create
commissions or send amounts or statuses.

**Rule selection** (`CommissionRuleService::resolve`, on the business day the order was paid):
the most specific active custom rule — affiliate (8) + course (4) + category (2) + partner type (1)
— then the higher `priority`; two matches with the same specificity and priority are a
configuration error (no commission is created and `commissions.rule_conflict` is logged; saving
such a rule is refused). Without a custom rule: the affiliate's own rate, then the course rate,
then `COMMISSION_DEFAULT_RATE`. Percent = basis × rate; fixed = amount × quantity, capped at the
basis. Rules can't be backdated; earned commissions keep their snapshot when a rule changes; a
rule that set commissions can only be made inactive. Admins are capped at
`ADMIN_MAX_COMMISSION_RATE` % and `COMMISSION_ADMIN_MAX_FIXED`.

**Lifecycle.** New commissions are `pending` until `validation_ends_at` (the start of the business
day `COMMISSION_VALIDATION_DAYS` after payment, Asia/Karachi), then become `available`
automatically (swept on API reads, logged as the system). `commissions.edit` may approve early.
Refunds reduce the commission pro rata to what's left of the order's payments (bcmath, half-up to
2 decimals) and add an adjustment row; a full refund reverses it; a cancelled order voids it. A
rejected referral cancels its pending commissions and reverses available ones (restoring the
referral reinstates them and creates any that were missed). Staff with `commissions.reverse`
cancel (pending) or reverse (available; paid only by a Super Admin) with a reason, and can restore
staff/referral voids — never refund reversals. Nothing becomes `paid` until the Payouts module
pays it; no payout records are written. Every change also updates the affiliate's wallet (see
Wallet Management).

| Endpoint | Permission |
| --- | --- |
| `GET /api/commissions` (search, status, affiliate, student, course, order, date_from/to, sort, direction, page, per_page) · `GET /api/commissions/stats` · `/options` · `/{id}` | commissions.view (sales agents see only their own) |
| `POST /api/commissions/{id}/approve` | commissions.edit |
| `POST /api/commissions/{id}/reverse` `{reason}` · `/restore` | commissions.reverse |
| `GET /api/affiliates/me/commissions` (also `/api/affiliate/me/commissions`) · `…/{id}` | the affiliate (own only) |
| `GET /api/commission-rules` · `/preview?affiliate=&course=` · `/{id}` | commission_rules.view |
| `POST /api/commission-rules` | commission_rules.create |
| `PUT /api/commission-rules/{id}` · `POST …/activate` · `/deactivate` | commission_rules.edit |
| `DELETE /api/commission-rules/{id}` (unused rules only) | commission_rules.delete |

Settings: `COMMISSION_VALIDATION_DAYS` (14), `COMMISSION_DEFAULT_RATE` (10) and
`COMMISSION_ADMIN_MAX_FIXED` (50000) in `.env`.

## Wallet Management

Reuses `wallets` and `wallet_transactions` from 002 — no new wallet tables. Migration
`009_wallets.sql` adds to `wallets` a UUID, `affiliate_id` (unique FK — one wallet per affiliate),
`lifetime_reversed`, `lifetime_paid`, `amount_owed`, `status` (`active` / `on_hold` / `closed`)
with reason and who/when, `last_transaction_at` and audit columns; and to `wallet_transactions` a
UUID, `affiliate_id`, currency, `balance_before`, `owed_before`/`owed_after`, `commission_id`,
`commission_adjustment_id` (unique), `payout_id`, a unique deterministic `reference`,
`reason`, staff-only `notes` and `created_by`. `CHECK`s keep every balance ≥ 0, never an available
balance and an amount owed at once, every row's arithmetic exact (after − owed = before − owed ±
amount) and each type's direction fixed; database triggers refuse `UPDATE`/`DELETE` on the ledger
and `DELETE` on wallets. Admin is granted `wallets.view` once. Public ids: `WAL-00012`, `WTX-000123`.

**Ledger types.** `commission_available` (credit, once per commission), `commission_reversal`
(debit: refund, cancellation, rejected referral, staff reversal), `commission_reinstatement`
(credit: a reversal undone by a restore), `manual_adjustment` (Super Admin, either direction),
`payout` (debit: money reserved by a payout request) / `payout_reversal` (credit: a rejected,
cancelled or failed payout returned) — written only by `PayoutService`.

**Commission → wallet.** `CommissionService` calls `WalletService::syncCommission()` after every
change (order sync, validation sweep, approve, reverse, restore, referral reject/restore) in the
same transaction. It locks the wallet row and posts only the difference between what the
commission is worth now (available/paid: amount − reversed; otherwise 0) and what the ledger holds
for it, so repeated sweeps, reloads, double approvals and re-run backfills post nothing; the unique
`reference` (`commission_available:{commission uuid}`,
`commission_reversal:{commission uuid}:adjustment:{id}`, …) is the database-level guard. Pending
commissions only move `pending_balance` (refreshed from the commissions table). A refund on an
available commission debits exactly the refunded share and is booked against its
`commission_adjustments` row.

**Negative balances.** A reversal larger than the available balance (money already adjusted away
— or, later, paid out) takes `available_balance` to 0 and records the rest as `amount_owed`
(`wallets.shortfall` is logged); the next credits repay it before anything becomes available. The
reversal row keeps the full amount, so available − owed always equals credits − debits. Manual
debits can't exceed the available balance.

**Adjustments** (`wallets.adjust`, Super Admin only by default): direction, amount (> 0, 2 dp, ≤
`WALLET_ADJUSTMENT_MAX`), a reason from a fixed list per direction and notes (5–500 chars). The
backend computes the balances; an optional `idempotencyKey` (UUID) makes a double submit return the
first transaction. Holds (`wallets.edit`) block future payouts, not credits.

**Reconciliation** (`WalletReconciliationService`; `GET /api/wallets/reconciliation`, or
`php api/database/reconcile-wallets.php`, exit 1 on a mismatch) proves each wallet from its
ledger — balance chain, credits − debits = available − owed, lifetime totals, earned − reversed −
paid − reserved + adjustments, pending balance, every commission's ledger total and every payout. It reports and logs
mismatches (`wallets.reconciliation_mismatch`) and never changes a balance. `migrate.php --seed`
runs `WalletService::syncAll()` (opens missing wallets, brings commissions in line; idempotent).

| Endpoint | Permission |
| --- | --- |
| `GET /api/wallet` · `/api/wallet/stats` · `/api/wallet/transactions` (also `/api/affiliates/me/wallet`, `…/transactions`) | the affiliate (own only; sales agents and learners 403) |
| `GET /api/wallet/{id}` | own wallet for affiliates (others 404); any for wallets.view |
| `GET /api/wallets` (search, affiliate, status, currency, balance, date_from/to = last transaction, sort, direction, page, per_page) · `/stats` · `/{id}` | wallets.view |
| `GET /api/wallets/transactions` · `/api/wallets/{id}/transactions` (type, flow = credit/debit, wallet, affiliate, date_from/to, search, sort, page, per_page) | wallets.view |
| `GET /api/wallets/reconciliation` | wallets.view |
| `POST /api/wallets/{id}/adjustments` `{direction, amount, reason, notes, idempotencyKey?}` | wallets.adjust |
| `POST /api/wallets/{id}/status` `{status: on_hold\|active, reason}` | wallets.edit |

Settings: `WALLET_CURRENCY` (PKR) and `WALLET_ADJUSTMENT_MAX` (1000000) in `.env`.

## Payout Management

Reuses `payout_requests` and `payout_transactions` from 002 — no new tables. Migration
`010_payouts.sql` adds `wallets.reserved_balance`; to `payout_requests` a UUID, `affiliate_id`,
currency, `account_masked`, `source` (affiliate / staff), `request_key` (idempotency, unique per
wallet), notes, staff note, who/when for every step (reviewed, approved, processed + batch
reference, paid + transaction reference, rejected, cancelled + reason, failed + reason) and audit
columns; and to `payout_transactions` (the payout ledger) a UUID, `type` (`reserve` / `paid` /
`reversal`, one each per payout), wallet, affiliate, currency, the wallet ledger row it belongs to
and available / reserved / lifetime-paid before and after. `CHECK`s fix each type's arithmetic; triggers make
`payout_transactions` append-only, refuse `DELETE` on `payout_requests` and freeze a request's
amount, wallet, owner and currency. Admin is granted `payouts.view` once. Public id: `PAY-000123`.

**Lifecycle** (`PayoutService`, the only code that moves payout money):

| Step | Status | Money |
| --- | --- | --- |
| request (affiliate own, or staff `payouts.create`) | pending | available → reserved: wallet `payout` debit + ledger `reserve` (`payout:{uuid}:reserve`) |
| review (`payouts.edit`) | under_review | — |
| approve (`payouts.approve`) | approved | — (affiliate, wallet and reservation re-checked) |
| process (`payouts.process`, optional batch reference) | processing | — |
| complete (`payouts.process`, bank reference required) | paid | reserved → lifetime_paid: ledger `paid` (`payout:{uuid}:paid`), once |
| reject (`payouts.approve`, from pending / under review) · cancel (`payouts.cancel` up to approved; the affiliate while pending) · fail (`payouts.process`, from processing) | rejected / cancelled / failed | reserved → available: wallet `payout_reversal` credit + ledger `reversal` (`payout:{uuid}:reversal`) |

A request needs an active affiliate, an active wallet (not on hold), payout details and
`MIN_PAYOUT_AMOUNT` ≤ amount ≤ min(available, `MAX_PAYOUT_AMOUNT`). Every step runs in one
transaction with the payout row and then the wallet row locked `FOR UPDATE`, so parallel requests
can never reserve more than is available; repeating a step that already happened changes nothing.
Amounts are `DECIMAL(12,2)` computed with bcmath. Payouts never change commissions (no commission is
marked paid). The account number is stored once (to send the money), shown in full only to staff
with `payouts.process`, masked everywhere else, and never logged or put in an error.

Reconciliation also proves payouts: payout debits − reversals = reserved + lifetime paid, reserved =
open payout requests, lifetime paid = paid requests, and every payout has exactly the wallet and
payout ledger rows its status requires.

| Endpoint | Permission |
| --- | --- |
| `GET /api/affiliates/me/payouts` (status, method, date_from/to, amount_min/max, page, per_page; with summary + eligibility) · `/{id}` | the affiliate (own only; others 404; sales agents and learners 403) |
| `POST /api/affiliates/me/payouts` `{amount, notes?, idempotencyKey?, payout?}` · `POST …/{id}/cancel` | the affiliate |
| `GET /api/payouts/options` | affiliates (limits + eligibility) or payouts.view (limits + what this user may do) |
| `GET /api/payouts` (search, status = comma list, method, affiliate, source, date_from/to, amount_min/max, sort, direction, page, per_page) · `/stats` · `/{id}` | payouts.view |
| `POST /api/payouts` `{affiliate, amount, notes?, idempotencyKey?}` | payouts.create |
| `POST /api/payouts/{id}/review` | payouts.edit |
| `POST /api/payouts/{id}/approve` `{note?}` · `/reject` `{reason}` | payouts.approve |
| `POST /api/payouts/{id}/cancel` `{reason}` | payouts.cancel |
| `POST /api/payouts/{id}/process` `{reference?}` · `/complete` `{reference}` · `/fail` `{reason}` | payouts.process |

Finance holds payouts view/create/edit/approve/process/cancel; Admin view only; Super Admin all.
Settings: `MIN_PAYOUT_AMOUNT` (5000) and `MAX_PAYOUT_AMOUNT` (1000000) in `.env`.
## Loyalty & Rewards

Reuses `loyalty_accounts`, `loyalty_transactions` and `loyalty_rewards` from 002. Migration
`011_loyalty.sql` extends them and adds what the existing programme needs and 002 lacked:
`loyalty_redemptions` (reward requests), `loyalty_earning_rules` (versioned rules) and
`loyalty_settings` (one row of redemption settings). Members are students with a login — one account
each (`loyalty_accounts.user_id`, opened by `LoyaltyService::openAccount` wherever a student login
is created). Points are integers and never cash: loyalty never touches orders, payments,
commissions, wallets or payouts.

- **Account:** `points_balance` (spendable), `reserved_points` (in open redemptions), `lifetime_points`
  (earned − reversed + added points — decides the tier), `lifetime_redeemed`, `lifetime_expired`,
  `tier` (Bronze 0 · Silver 1,000 · Gold 3,000 · Platinum 6,000), `status`, `last_activity_at`.
- **Ledger** (`loyalty_transactions`, append-only by trigger): `earned`, `reversed`, `adjusted`,
  `redeemed`, `returned`, `expired`, each with direction, balance before/after, source, source id,
  a unique deterministic `reference`, description, reason/notes (adjustments) and `created_by`.
  `CHECK`s keep every balance ≥ 0 and each row's arithmetic exact.

**Earning** (server-side only, from real events, each in the same transaction as the event):

| Source | When | Points | Reference |
| --- | --- | --- | --- |
| purchase | an order becomes paid (OrderService) | ⌊net paid ÷ 100 × rate⌋, rate in force when it became fully paid; refunds / reversed payments take points back (`reversed`) | `order_reward:{order uuid}` |
| completion | an enrollment is completed (EnrollmentService) | the course's own `loyalty_points` when set, otherwise the rule value (only while the rule is active) | `completion:{enrollment uuid}` |
| welcome | a learner registers themselves (AuthService) | the rule value, once | `welcome:user:{id}` |

Each hook posts only the difference between what the event is worth now and what the ledger holds
for it, so repeats never post twice. Rules are versioned: a change applies from now on, past points
never change (the launch values — 1 per PKR 100, 100, 50 — apply from the migration time; nothing
earlier earns retroactively). Taking points back never goes below a zero balance (points already
spent are logged as `loyalty.reversal_shortfall`, not recovered). Learner-to-learner referral
points are not implemented: referrals are affiliate-only and earn commission, not points.

**Spending:** a learner redeems an active catalogue reward (`POST /api/me/loyalty/redemptions`):
account active, tier ≥ the reward's minimum, balance ≥ the minimum balance setting and ≥ the cost,
monthly limit, per-member limit and stock (reward row locked). The points move to reserved
(`redeemed` debit). Digital rewards up to `auto_approve_up_to` are issued at once with a voucher
code; others wait for staff: approve (digital → completed with a code, physical → approved),
complete (delivered) or reject — rejected / cancelled requests return the points (`returned`).
**Adjustments** (`loyalty.adjust`): add / remove, reason from a list, notes; removal never exceeds
the balance; staff other than the Super Admin up to `LOYALTY_ADMIN_ADJUST_LIMIT`; added points count
towards the tier, removed points don't lower it. **Expiry:** `php api/database/expire-loyalty.php`
(schedule daily) expires the spendable balance of accounts with no activity for
`LOYALTY_EXPIRY_MONTHS` (24) as an `expired` row; reruns expire nothing twice.

**Reconciliation** (`LoyaltyReconciliationService`; `GET /api/loyalty/reconciliation` or
`php api/database/reconcile-loyalty.php`, exit 1 on a mismatch, read-only): earned − reversed ±
adjustments − redeemed + returned − expired = balance, the balance chain, redeemed − returned =
reserved + lifetime redeemed, reserved / redeemed = open / completed redemptions, lifetime points,
expired and tier, and every redemption's ledger rows.

| Endpoint | Permission |
| --- | --- |
| `GET /api/me/loyalty` · `/transactions` (type, date_from/to, page, per_page) · `/redemptions/{id}` | the learner (own only; others 404; affiliates, sales agents and staff 403) |
| `POST /api/me/loyalty/redemptions` `{reward, idempotencyKey?}` · `POST …/{id}/cancel` | the learner |
| `GET /api/loyalty/stats` · `/options` · `/reconciliation` · `/members` (search, tier, status, balance_min/max, date_from/to, sort, page) · `/members/{student}` · `/transactions` (search, type, source, tier, member, date_from/to, sort, page) · `/rules` · `/settings` · `/rewards` · `/rewards/{id}` · `/redemptions` · `/redemptions/{id}` | loyalty.view |
| `POST /api/loyalty/members/{student}/adjustments` `{direction, points, reason, notes, idempotencyKey?}` | loyalty.adjust |
| `POST /api/loyalty/rewards` | loyalty.create |
| `PUT /api/loyalty/rewards/{id}` · `POST /api/loyalty/rewards/{id}/status` · `PUT /api/loyalty/rules/{key}` · `PUT /api/loyalty/settings` | loyalty.edit |
| `DELETE /api/loyalty/rewards/{id}` (never-redeemed drafts only) | loyalty.delete |
| `POST /api/loyalty/redemptions/{id}/approve` · `/complete` · `/reject` | loyalty.redemptions |

Admin gets `loyalty.view` once; everything else is Super Admin until granted. Settings:
`LOYALTY_EXPIRY_MONTHS`, `LOYALTY_POINT_VALUE_PKR`, `LOYALTY_ADMIN_ADJUST_LIMIT`,
`LOYALTY_ADMIN_REWARD_LIMIT` in `.env`.

## Sales & Sales Agents

Sales Agent → Lead → Customer (student) → Order → Payment → Enrollment → Sales commission →
Wallet → Payout. A sales agent is a Team user with the `sales_agent` role. Migration
`012_sales.sql` extends the 002 sales tables and generalises the shared money tables; it creates no
customer copy, no second order / commission / wallet / payout system.

- **`sales_agent_profiles`** (one per agent user): agent code `AGT-0003`, region, manager,
  commission rate (NULL = `SALES_DEFAULT_COMMISSION_RATE`), availability (active / on leave), payout
  account (method, bank, title, account — shown masked, never logged).
- **`sales_leads`** (extended): owner `sales_agent_id` (always from the session for agents, or a
  staff assignment), pipeline `status` new · contacted · interested · follow_up · qualified ·
  converted · lost, `funnel_stage` 0–3, `expected_value`, `lost_reason`, `last_contact_at`,
  `next_follow_up_at`, `student_id` (the customer once converted), `phone_key` (duplicate check).
- **`sales_lead_activities`** (append-only by trigger) and **`sales_follow_ups`** (due → done /
  cancelled; never deleted or rewritten).
- **`sales_targets`**: monthly targets per agent and metric (revenue · orders · customers ·
  conversions); a month without a row uses the latest earlier one. Achievement is always computed.
- **`sales_orders`** (the attribution, set once — no update / delete triggers): order, agent, lead,
  the agent's `commission_rate` at the time of sale, `request_key` (idempotent order creation).
- **Owner type** on `wallets`, `wallet_transactions`, `payout_requests`, `payout_transactions`:
  `affiliate` (with `affiliate_id`) or `sales_agent` (`affiliate_id` NULL), enforced by CHECKs.
  `commissions` with `source_type = 'sales_agent'` never carry `affiliate_id` / `referral_id`.

**Flow** (all server-side, each step in one transaction):

1. Leads: create / edit / move / log contact / follow-ups / mark lost. Another agent's lead is a 404.
2. Converting (order, or "Add customer"): the lead's email, then phone, matches an existing student;
   otherwise `StudentService::insertStudent` creates one (source `sales`; an email is required).
3. Order: `OrderService::createForSales` — price, tax and total from the course (the browser's
   amount is ignored; a discount needs `orders.override_price`), the learner's live affiliate
   referral still attributes the order (both attributions coexist; no referral is ever created by
   sales), the `sales_orders` row, and a **pending enrollment** for the seat. A payment the agent
   records is always `pending` (awaiting verification by staff with `payments.create`).
4. Payment verified → order confirmed → `SalesCommissionService::syncOrder` (from
   `OrderService::afterFinancialChange`) creates one commission per item: basis = unit price ×
   quantity − discount, rate = the sale's snapshot, status `pending` for `SALES_COMMISSION_VALIDATION_DAYS`
   (first `SALES_REFUND_WINDOW_DAYS` are the refund window); the seat becomes active.
   `uq_commissions_item (order_item_id, source_type)` makes repeats and concurrent confirmations
   create exactly one. Refunds reduce it pro rata; a full refund / cancellation reverses it.
5. `CommissionService::releaseDue` → available → `WalletService::syncCommission` credits the agent's
   wallet (created on first need, `commission_available:{uuid}` reference); reversals debit it.
   Commissions are never marked paid automatically.
6. Payouts: `POST /api/sales/payouts` → `PayoutService::requestForSalesAgent` — the same reservation,
   limits (`MIN/MAX_PAYOUT_AMOUNT`), wallet row lock and ledgers as affiliate payouts; Finance
   reviews / approves / processes / completes it in the normal payout queue (`?owner=sales_agent`).

Generic endpoints are scoped for sales agents: `GET /api/orders` and `/api/enrollments` return only
what they sold, `GET /api/orders/{id}` / `/api/enrollments/{id}` of anything else is a 404, and
`POST /api/orders`, `/api/enrollments` and the student search are 403 (the Sales portal is the way in).

| Endpoint | Permission |
| --- | --- |
| `GET /api/sales/meta` · `/dashboard` (preset, from, to) · `/leads` (view, q, course, status, source, priority, date, page, page_size) · `/leads/options` · `/leads/{LD-…}` | leads.view (sales agents only — other roles 403) |
| `POST /api/sales/leads` | leads.create |
| `PUT /api/sales/leads/{id}` · `POST …/move` · `…/contact` · `…/lost` · `POST /api/sales/follow-ups` · `…/follow-ups/{FU-…}/complete` | leads.edit |
| `POST /api/sales/leads/{id}/convert` · `POST /api/sales/orders` `{leadId, course, payment, method, discount?, notes?, idempotencyKey?}` · `GET /api/sales/orders/parties` · `POST /api/sales/orders/{id}/mark-paid` | orders.create |
| `GET /api/sales/orders` · `/orders/{ORD-…}` | orders.view |
| `GET /api/sales/customers` · `/customers/{STU-…}` · `POST /api/sales/customers` · `PUT /api/sales/customers/{LD-…}` | customers.view / create / edit |
| `GET /api/sales/enrollments` · `/enrollments/{ENR-…}` · `POST /api/sales/customers/{LD-…}/enroll` `{course, batch, payment?}` | enrollments.view / create |
| `GET /api/sales/performance` · `/targets` | performance.view |
| `GET /api/sales/commissions` · `/commissions/{COM-…}` · `/wallet` · `/transactions` · `/transactions/{id}` · `/payouts` · `/payouts/{PAY-…}` | commissions.view |
| `POST /api/sales/payouts` `{amount, method?, note?, idempotencyKey?}` · `POST /api/sales/payouts/{id}/cancel` | sales_payouts.request |
| `GET /api/sales/profile` · `PUT /api/sales/profile` `{phone?, photo?}` · `POST /api/sales/profile/sessions/revoke` | the agent |
| `GET /api/sales-agents` (search, status, region, period, sort, dir, page) · `/team` · `/commissions` · `/options` · `/{AGT-…}` | sales_agents.view |
| `POST /api/sales-agents` `{name, email, phone, region, target, rate, status, password}` | sales_agents.create |
| `PUT /api/sales-agents/{id}` `{region?, phone?, payout?}` · `POST …/status` · `…/target` · `…/rate` · `…/leads/{LD-…}/stage` | sales_agents.edit (Admins rate ≤ `SALES_ADMIN_MAX_COMMISSION_RATE`) |
| `POST /api/sales-agents/{id}/leads` · `POST /api/sales-leads/{LD-…}/assign {agent}` | leads.assign |

`leads.assign` (Admin) and `sales_payouts.request` (Sales Agent) are seeder extra permissions,
granted once when first created. Reconciliation (`reconcile-wallets.php`) covers sales agent wallets
too. Settings: `SALES_DEFAULT_COMMISSION_RATE`, `SALES_MIN_COMMISSION_RATE`,
`SALES_ADMIN_MAX_COMMISSION_RATE`, `SALES_MAX_COMMISSION_RATE`, `SALES_COMMISSION_VALIDATION_DAYS`,
`SALES_REFUND_WINDOW_DAYS`, `SALES_MIN_TARGET`, `SALES_MAX_TARGET`.

## Reports & Analytics

Read-only aggregation over the module tables (no schema of its own, no seeded figures, no cache).
`ReportService` (5 reports), `AnalyticsService` (analytics + time series), `DashboardService`
(Admin dashboard, Super Admin dashboard widgets), `ReportExportService` (CSV / Excel / PDF) and
`ReconciliationReportService`. Nothing here writes business data — the only write is the
`reports.exported` activity-log entry per export.

**Financial definitions** (one set, used everywhere — reports, analytics, dashboards, exports):

| Figure | Definition |
| --- | --- |
| Paid (gross cash) | `payments` of type `payment` with status `paid` / `partially_refunded` / `refunded`, on `paid_at`. Pending, failed and cancelled payments never count. |
| Refunds | `payments` of type `refund` with status `paid`, on their own `paid_at` (the parent's `refunded_amount` is not added again). |
| Net revenue | Paid − Refunds. |
| Order value | `orders.total` of orders placed (cancelled excluded) — booked, never treated as cash. |
| Paid orders | Distinct orders with a successful payment in the period. |
| Commission | Stored snapshots only: `amount − reversed_amount` for pending / available / paid (cancelled / reversed = 0). Never recalculated from today's rates. |
| Payouts | `payout_requests` (paid on `paid_at`; in progress = pending / under review / approved / processing), split by `owner_type`. |
| Loyalty | Points issued = `earned` + positive `adjusted` transactions; redeemed = approved / completed redemptions. Points are never money. |
| Channel | Sales agent (a `sales_orders` row) → Affiliate (`orders.affiliate_id`) → Direct. Each order counts once; an agent sale to a referred learner is "Sales agent" in the split, and still referred revenue in the affiliate report (attribution is reported separately). |
| Course split | A multi-course order is split by each line's share of the order (`order_items.total`). |

Money is summed in SQL (`DECIMAL`) and combined with bcmath; JSON carries numbers rounded to 2 dp.

**Dates**: one engine (`App\Helpers\Period`) in the business timezone (`APP_TIMEZONE`, Asia/Karachi):
presets `all`, `today`, `yesterday`, `7d`, `30d`, `90d`, `6m`, `12m`, `month`, `last_month`, `quarter`,
`year`, `custom` (`from` / `to` as `YYYY-MM-DD`, ≤ 10 years). Comparisons: rolling presets use the
same number of days just before; calendar presets the same span a month / quarter / year earlier;
`compare=last_year` the same days a year earlier. KPIs carry `value`, `previous`, `change` (= `changePercent`,
percent), `delta` and `trend` (`up` / `down` / `flat` / `new`); a previous value of 0 gives `change: null`,
`trend: "new"` (0 → 0 is `flat`, 0 %) — never NaN or Infinity. Series are zero-filled per bucket
(day ≤ 31 days, week ≤ 120, month beyond; all time = the last 12 months).

**Access** (`ReportContext`): staff need `reports.view` (or `financial_reports.view` for the sales,
commission and payout reports) plus the view permission of the module behind the report
(`orders` / `affiliates` / `commissions` / `payouts` / `loyalty`). Sales agents may open the sales,
commission and payout reports and affiliates the affiliate, commission and payout reports — always
their own records (any `agent` / `affiliate` query value is ignored; the owner comes from the
session); affiliate payloads carry no learner e-mails, rule names or staff notes. Learners: 403.
Analytics needs `reports.view`; the Admin dashboard is open to staff, each widget only when the user
may see its module.

| Endpoint | Notes |
| --- | --- |
| `GET /api/reports/options` | courses / affiliates / agents / statuses this user may filter by, `types`, `scope` |
| `GET /api/reports/overview` (`date`, `from`, `to`, `course`, `affiliate`, `agent`) | headline + secondary KPI and a 12-point sparkline per report |
| `GET /api/reports/{sales\|affiliates\|commissions\|payouts\|loyalty}` (+ `status`) | KPIs with comparison, trend, breakdowns, first page of each table (`total`, `totalPages`) |
| `GET /api/reports/{type}/tables/{table}` (`page`, `pageSize` 10/25/50/100, `sort`, `dir`) | `{items, page, pageSize, total, totalPages, sort, dir}` — sorted and paged in SQL |
| `GET /api/reports/{type}/export?format=csv\|xlsx\|pdf` · `/tables/{table}/export` | the same filters and scope, every row (never truncated); logged as `reports.exported` |
| `GET /api/reports/exports` | latest exports (staff: the team's; owners: their own) |
| `GET /api/reports/reconciliation` | Super Admin; read-only checks: orders vs items, amount paid / refunded vs payments, refunds vs parents, commission amounts, live commission on cancelled / refunded orders, paid payouts vs payout transactions, reserved balance vs open payouts, agent orders' source, paid agent orders vs commissions, wallet and loyalty ledgers |
| `GET /api/analytics` (`period` default 90d, `from`, `to`, `compare` previous/last_year/none, `course`, `affiliate`, `agent`, `channel`) | revenue, students, courses, orders, affiliates, agents, commissions |
| `GET /api/analytics/options` · `/timeseries?metric=revenue\|refunds\|orders\|students\|enrollments\|commissions&granularity=day\|week\|month` | reports.view |
| `GET /api/analytics/dashboard?range=today\|7d\|30d\|custom` | Admin dashboard (hourly for today); tasks from the real queues (pending enrollments, payments to verify, affiliate applications, payout requests). Support tickets are not tracked, so there are no ticket figures. |
| `GET /api/analytics/overview` | Super Admin dashboard widgets (30 days; 12-month trend) — reports.view |

Excel files are minimal SpreadsheetML workbooks in an uncompressed ZIP and PDFs come from a small
built-in writer (Helvetica, A4 landscape) — no PHP extension or library is needed.

## Notifications & Activity

`user_activity_logs` stays the audit trail; notifications are the user-facing delivery layer on top
of it (migration `013_notifications.sql` extends the 002 `notifications` table and adds
`notification_preferences`):

```
business event → user_activity_logs (ActivityLog::insert) → NotificationService::fromActivity → notifications (one row per recipient)
```

Every service already writes its audit row inside its own transaction, so notifications are created
in that same transaction — a rolled-back operation leaves none behind — and **never break it**: any
notification error is logged and skipped (only a deadlock, which already rolled the transaction
back, propagates). No financial service was changed; the one extra hook is loyalty points earned
(`LoyaltyService::post`), which has no audit row of its own. Seeding and back-fills run muted.

- **Idempotent**: deterministic `event_key` per business event (`order-paid:{order}`,
  `commission-available:{commission}`, `payout-approved:{payout}`, `enrollment-activated:{enrollment}`,
  repeatable events keyed by their audit row), enforced by `UNIQUE (user_id, event_key)`.
- **Recipients** come from the record (the learner of an order, a commission's beneficiary, a payout's
  owner, the agent a lead was assigned to…) or, for staff work queues, from permissions: Super Admins
  always, other staff only with the module permission (`payments.create` for payments to verify,
  `payouts.approve` for payout requests, `affiliates.approve` for applications, `students.view` for new
  learners, `loyalty.redemptions` for rewards to approve). The person who did something is never notified
  about it. Integrity alerts (reconciliation mismatches, shortfalls, rule conflicts) go to Super Admins.
- **Content**: a title, a short message, a link inside the recipient's own portal and an entity reference
  — never account numbers, card data, secrets, staff notes or other users' data.
- **Categories** are the recipient portal's tabs (Super Admin payout/order/partner/system · Admin
  orders/students/affiliates/financial/system · affiliate commissions/referrals/payouts/system · agent
  leads/sales/commissions/payouts/system · learner course/order/certificate/reward/announcement).
- **Preferences** (Settings → Notifications in each portal) switch categories off in-app; security and
  system notices always arrive. E-mail switches decide which notifications are also emailed (see Email).
- **Follow-up reminders**: `php api/database/notify-due.php` (schedule every 15 minutes) notifies agents of
  follow-ups due within the hour, once per follow-up.
- **Retention**: nothing is purged; a recipient's delete is a soft delete (restorable with Undo).

| Endpoint | Notes |
| --- | --- |
| `GET /api/notifications` (`tab`, `search`, `priority`, `date` today/7d/30d, `page`, `pageSize`) | own only, newest first: `{items, page, pageSize, total, totalPages, unreadCount, counts, tabs}` |
| `GET /api/notifications/unread-count` (`latest`) | the bell: `{unreadCount, latest}` (polled every minute by the UI) |
| `GET /api/notifications/{id}` · `POST /api/notifications/{id}/read {read?}` · `DELETE /api/notifications/{id}` | UUID ids; another user's notification is a 404; marking read is idempotent |
| `POST /api/notifications/read {ids, read}` · `POST /api/notifications/read-all {tab?, …filters}` · `POST /api/notifications/delete {ids}` · `POST /api/notifications/restore {ids}` | bulk, own ids only (others are ignored) |
| `GET` / `PUT /api/notifications/preferences` | validated against the user's portal shape |
| `GET /api/activity` (`search`, `type`, `user`, `status`, `category` financial/security/staff/system, `range`, `from`, `to`, `page`, `pageSize`) | the audit trail as a feed with KPIs; staff by module permission (Super Admin also sees sign-ins, team / role changes and IP addresses); everyone else only their own actions |

There is no endpoint that creates a notification: they only come from backend events.

## Transactions

A read-only view over the financial records the other modules own — **no migration, no
`transactions` table**. Each row is normalised on the fly (SQL `UNION ALL`, filtered, sorted and
paginated in SQL) from its source record, so nothing is copied and totals always match the modules:

| Type | Source | Transaction ID |
| --- | --- | --- |
| Course Payment / Refund | `payments` (type `payment` / `refund`) | `PMT-000123` / `RFD-000124` (the payment's own reference is a field) |
| Commission | `commissions` — amount − reversed while live, the original amount once cancelled / reversed | `COM-000123` |
| Payout | `payout_requests` | `PAY-000123` |
| Wallet Credit / Wallet Debit | `wallet_transactions` of type `manual_adjustment` | `WTX-000123` |
| Loyalty Reward / Adjustment | `loyalty_transactions` — **points, never money** (unit `points`, excluded from PKR totals) | `LTX-000123` |

Commission credits, reversals and payout movements inside a wallet are not repeated as rows of their
own (the commission and payout rows are those events). Statuses map to completed / pending /
processing / failed / reversed / cancelled, and every row also carries its source status (e.g.
"Partially refunded", "Under review", "Available"). Summary cards use the Reports definitions:
Course Payments = successful payments (paid / partially refunded / refunded), Refunds = paid refund
rows, Commissions = amount − reversed of pending / available / paid, Payouts = paid payouts.

**Scope comes from the session only** (`TransactionService::scope`):

- Super Admin and staff with `transactions.view` — every source. Other staff see the sources their
  view permissions open (`payments.view` → payments & refunds, `commissions.view`, `payouts.view`,
  `wallets.view` → adjustments, `loyalty.view` → points); none of them → 403. Cards outside the access
  are `null`.
- Affiliates and sales agents — their own wallet statement (`PartnerLedgerService`): every entry of
  their own wallet with the balance before / after, plus their commissions still in validation.
- Learners — their own payments and refunds.

`user` / `role` filters only narrow a staff member's view; `user_id`, `affiliate_id`, `owner`… in the
query string are ignored. Another owner's transaction is a 404. Internal staff notes (payment notes,
payout staff notes, wallet adjustment notes) and full account numbers are never returned or exported.

| Endpoint | Notes |
| --- | --- |
| `GET /api/transactions` (`view` all/course/commission/wallet, `type`, `status`, `role`, `user`, `direction`, `search`, `date` + `from`/`to`, `sort` date/amount/type/status/reference, `dir`, `page`, `pageSize` 10/20/25/50/100) | staff / learner: `{items, page, pageSize, total, totalPages, summary, stats, typeCounts, users, types, period, scope}`; partners (`type`, `status`, `search`, `date`, paging): `{items, …, summary {moneyIn, moneyOut, pending}, balance, all}` |
| `GET /api/transactions/stats` | the summary cards (staff / learner) |
| `GET /api/transactions/{id}` | one row + fields, timeline, related records and a note |
| `GET /api/transactions/export?format=csv\|xlsx\|pdf` (+ the list filters) | every matching row (up to 50,000) in the same scope; logged as `transactions.exported` |

## Learner portal

`/api/learner/*` is the signed-in learner's own data (`LearnerPortalService`, `LearnerProfileService`).
**Who the learner is comes from the session only** (`users` → `students.user_id`); ids in the URL,
query or body are never used for ownership. Another learner's course looks exactly like a course that
doesn't exist (404). Staff, affiliates and agents get 403.

**Learning happens in the external LMS** (content, lessons, progress, completion — see External LMS
integration). The course page shows the enrollment, whether the learner's LMS access is ready
(`lms.state`: ready / no_url / setting_up / unavailable / locked, with learner-facing wording only)
and the catalogue outline staff keep in `courses.modules` (no progress). **Start Course** calls
`GET /api/learner/courses/{code}/launch`, which returns the LMS course URL only when the enrollment is
open and its LMS counterpart is enrolled (409 otherwise) — TST never builds LMS URLs itself. The
local module progress of migration 014 (`enrollment_module_progress`, Mark as Studied) is retired:
migration 017 drops the table when it is empty (it was, on every database), and its code is removed.
Completion stays a staff action (`POST /api/enrollments/{id}/complete`).
Course ids in the portal are course codes (`iosh-ws`); a course shows its current enrollment
(active > suspended > pending > completed > cancelled). Activity is built from `user_activity_logs`
(own sign-ins / profile / reward requests, plus events on the learner's own enrollments and orders)
with titles written by the server — staff names, reasons, notes, IPs and raw descriptions are never
returned. Learner payments come from `GET /api/transactions` (learner scope).

| Endpoint | Notes |
| --- | --- |
| `GET /api/learner/dashboard` | KPIs, Continue Learning, LMS access summary, recent activity |
| `GET /api/learner/courses` · `GET /api/learner/courses/{code}` | course cards · the course page (LMS access, outline, course facts) |
| `GET /api/learner/courses/{code}/launch` | `{url}` of the LMS course when access is ready (409 with a learner-facing note otherwise) |
| `GET /api/learner/enrollments` · `/orders` · `/certificates` | with learner-facing notes; certificates = completed courses (issued, or awaiting issue) |
| `GET /api/learner/activity?page=&pageSize=5\|10\|20\|50` | learner-safe activity feed |
| `GET /api/learner/profile` · `PUT /api/learner/profile` · `PUT /api/learner/profile/photo` | contact details only (phone, date of birth, gender, country, city, address) and photo; name, email, student ID and status stay staff-managed |

## External LMS integration

The external LMS is authoritative for course content, lessons, assessments, learning progress and
completion. TST stays the commerce / enrollment system: it maps its courses to LMS courses and keeps
each paid enrollment's LMS counterpart in step (`LmsIntegrationService`, adapters in `app/Services/Lms`).

- **Provider abstraction** — `LmsProvider` (testConnection, listCourses, getCourse, findUser,
  createUser, enrollUser, unenrollUser, getEnrollment, getCourseUrl); each adapter implements only what
  its LMS API offers (`supports()`). `custom` = the TST LMS: credentials can be stored, but it has **no
  adapter until its API documentation is available** (nothing is guessed), so it can't be switched on.
  `mock` = the automated tests' fake LMS, never offered when `APP_ENV=production`.
- **Settings** (Super Admin only: `GET/PUT /api/lms/settings`, `POST /api/lms/test-connection`) — provider,
  base URL (https in production), API key and on/off in `lms_settings`. The key is encrypted with
  AES-256-GCM using `LMS_ENCRYPTION_KEY` from the server environment, is never returned (only
  `hasApiKey` and `••••last4`), and never appears in logs, activity or error messages. Requests time out
  after `LMS_TIMEOUT_SECONDS`.
- **Course mapping** (`courses.view` / `courses.edit`): `GET /api/lms/courses?search=` (live from the LMS),
  `GET /api/lms/mappings`, `PUT|DELETE /api/lms/courses/{course}/mapping` (an LMS course maps to one TST
  course; changing / removing a mapping that learners were enrolled through needs `confirm`),
  `POST /api/lms/courses/sync` (title, status, URL; missing courses flagged). Only mapping metadata is
  stored — no lessons, modules or content.
- **Enrollment sync** — when a TST enrollment becomes **active** (payment confirmed, staff activation;
  never while pending), an audit event queues a reconcile that runs **after the transaction commits**:
  find the learner's LMS user (`lms_user_map`, else by email, else create one — never duplicated) and
  enroll them with the reference `tst-enrollment-{id}` (an existing LMS enrollment is detected first).
  Suspended / cancelled → unenroll (when supported). One `lms_enrollments` row per enrollment, claimed
  atomically to prevent ordinary overlapping reconciliation. Provider lookup/idempotency support
  and handling ambiguous outcomes are still required; exactly-once provider effects are not guaranteed.
- **Failures never touch TST money or enrollments** — the counterpart is marked `failed` (or
  `not_mapped`) with a safe error; staff see it on the enrollment page and in `GET /api/lms/enrollments`
  (`enrollments.view`), and `POST /api/lms/enrollments/{id}/retry` / `POST /api/lms/enrollments/sync`
  (`enrollments.edit`) re-run the same idempotent reconcile. Learners see "setting up your access".
- **Only a confirmed LMS answer counts** — `enrolled` is recorded only when the adapter reports
  `active` / `enrolled`. An enroll request that may have been applied without confirmation (timeout
  after sending, 5xx, unconfirmed reply, interrupted attempt; `LmsException::$ambiguous`) becomes
  `failed` when the adapter has a reliable lookup, because every retry looks up first. Otherwise it
  becomes `unknown` (migration `022`, required before switching the integration on): events and Sync
  all never resend it, and Retry returns 409 `lms_verification_required` until staff confirm
  (`{confirm: true}`, logged) that the learner is not enrolled in the LMS. An LMS account already
  linked to another learner is a failure, never a shared or empty account.
- **Sync log** — `lms_sync_log` (operation, entity, status, safe message, actor), `GET /api/lms/log`.
## Email (SMTP)

Transactional email over SMTP using the vendored [PHPMailer](lib/PHPMailer) 7.1.1 (no Composer;
`bootstrap.php` maps its namespace). Migration `021_mail.sql` adds `mail_settings` (one row) and
`mail_outbox` (the queue and the delivery log). Services are in `app/Services/Mail`.

- **Settings** (Super Admin only; `GET` / `PUT /api/settings/mail`, `POST /api/settings/mail/test-connection`,
  `POST /api/settings/mail/test-email {to}`): on/off, host, port, encryption (`starttls` / `ssl`; `none`
  only for a relay on localhost), authentication, username, password, from address and name, reply-to,
  and whether notification emails follow people's preferences or only security emails go out. The
  password is encrypted with AES-256-GCM using `MAIL_ENCRYPTION_KEY` (separate from the LMS key), is
  never returned (only `passwordSet` and a mask), and a blank password keeps the stored one. Email can
  only be switched on with a complete configuration. Changing a connection field clears the last
  test result. Certificates are always verified (`MAIL_CA_FILE` adds a private CA); connections time
  out after `MAIL_TIMEOUT_SECONDS`. Saves log `mail.settings_updated` with field names only.
- **Test**: test connection (connect, TLS, sign in) and send a test email to an address the Super
  Admin types, at most 10 an hour. Errors are reduced to a category (`tls`, `auth`, `connect`,
  `timeout`, `recipient`, `rejected`, `deferred`…) and a safe sentence; server replies, usernames and
  passwords never reach the browser or the logs.
- **Queue** (`MailOutbox`): every email is a `mail_outbox` row with a unique `event_key`, so a repeated
  event queues at most one row. This is not exactly-once SMTP delivery. Rows are only queued while email is on. `php api/database/send-mail.php`
  (every minute) claims due rows, sends them and records `sent` (accepted by the mail server — not
  proof of delivery), or schedules a retry after 1, 5, 15 then 60 minutes, up to 5 automatic attempts.
  Stale claims and ambiguous acceptance stop as `delivery_unknown` without automatic resend.
  A refused recipient fails at once. Queueing happens after the business transaction and never
  throws into it, so payments, enrollments and support replies never depend on email.
- **Delivery log** (`GET /api/settings/mail/deliveries?status=&page=`, Super Admin): recipient masked
  (`jo•••@example.com`), template, status, attempts, error category, timestamps.
  `POST /api/settings/mail/deliveries/{id}/retry` gives a failed email 3 more attempts.
- **What is emailed** (`EmailNotifier`):
  - *Security* — always: password reset link, password changed / reset by an administrator.
  - *Account* — always: welcome after sign-up, invitation for accounts created by staff (team member,
    sales agent, affiliate, learner with a password), affiliate application decisions and status
    changes, support request received.
  - *Notifications* — only when the mail mode is "follow preferences" and the person's email switch is
    on (staff: per category; others: their email setting): learners — order paid / refunded, payment
    failed, enrollment activated / completed / cancelled, support replies; affiliates and sales agents —
    payout approved / paid / rejected / failed, support replies; staff — their work queues (support,
    payouts to review, applications, payments to verify, system alerts).
  - Templates (`MailTemplates`) have HTML and text parts, escape every value, and only link to paths on
    `APP_FRONTEND_URL` (never the request's Host header).
- **Password reset** (`POST /api/auth/forgot-password {email}`, `POST /api/auth/reset-password {token,
  password, confirmPassword}`, page `/reset-password`): the answer is the same whether or not the address
  has an account. A request invalidates earlier links and stores only the SHA-256 of a random token in
  `password_reset_tokens`; links expire after `PASSWORD_RESET_MINUTES` (30) and work once. 3 requests an
  hour per address and 10 per network. The queued link is encrypted, removed once sent, and never sent
  after it expires. A reset applies the password policy, signs the user out everywhere and sends the
  "password changed" email. Tokens and email addresses are never written to the activity log. While
  email is off, `GET /api/settings/public` reports `passwordResetAvailable: false` and the sign-in pages
  say to ask an administrator.

## Help & Support

Real support requests (migration `018_support_requests.sql`): `support_requests` (subject, category,
priority, status open → in_progress / waiting → resolved), `support_request_messages` — an
**append-only** history (requester messages, staff replies, internal staff notes, status changes;
never updated or deleted; the database refuses requester-side notes) — and `support_attachments`.
No demo requests are seeded.

- **Who sees what** (`SupportService`, identity always from the session): learners, affiliates, sales
  agents and Admins send requests and see only their own (anyone else's → 404). Staff with
  `support.view` work the inbox; requests sent by **Admins go to the Super Admin only**, and nobody
  answers their own request. `support.edit` replies, adds internal notes and changes the status.
  Admins get `support.view` + `support.edit` by default (018 grants them on existing databases).
- **Requesters never see** internal notes or staff names (replies show as “TST Support”); message
  and note text never goes into the activity log or notifications (only the request number and
  subject). Replying to a waiting / resolved request reopens it; requesters can mark their own
  request resolved. At most `SUPPORT_MAX_REQUESTS_PER_HOUR` (5) new requests per user per hour.
- **Attachments**: uploaded right after a message is sent (multipart, field `file`, by the
  message's author, within 30 minutes, not on internal notes); up to `SUPPORT_MAX_FILES` (5) per
  message, `SUPPORT_MAX_FILE_BYTES` (5 MB) each; PNG/JPG/WebP/PDF/TXT/CSV/DOCX/XLSX with the type
  checked from the file's contents. Stored privately under `storage/uploads/support` with a random
  name and SHA-256; downloaded only by the requester (their own public messages) or inbox staff, as
  an attachment with `nosniff` and a sandbox CSP.
- **Notifications**: new requests / follow-ups → staff who can see them; replies and status changes →
  the requester (links open the request).
- **Help content** is static (FAQs, guides, Admin articles in `src/content/help`), with the real
  figures from `GET /api/help` (payout minimum, validation / attribution days, Admin limits, the
  partner's own rate and target). No SLAs or response-time promises; contact channels are shown only
  when `SUPPORT_EMAIL` / `SUPPORT_PHONE` / `SUPPORT_WHATSAPP` / `SUPPORT_HOURS` are set.

| Endpoint | Who |
| --- | --- |
| `GET /api/help` — categories, priorities, attachment rules, configured contacts, figures | any signed-in user |
| `GET/POST /api/support/requests` · `GET /api/support/requests/{SUP-…}` · `POST …/messages` · `POST …/resolve` | the requester (own only; not the Super Admin) |
| `POST /api/support/messages/{id}/attachments` (multipart) · `GET /api/support/attachments/{ATT-…}` | message author · requester or inbox staff |
| `GET /api/support/inbox` (status, portal, search, page) · `GET /api/support/inbox/{SUP-…}` | support.view |
| `POST /api/support/inbox/{SUP-…}/reply` `{message, status?}` · `/notes` `{note}` · `/status` `{status}` | support.edit |
## Settings & account

`AccountService` serves every portal's Settings page from the session's own account — nothing in a
URL or body can point at another user.

- **Security** — `GET /api/account/security`: password age (from the audit trail), the forced-change
  flag, the user's live sessions and the last 10 sign-ins / wrong passwords. Sessions carry an
  opaque reference derived one-way from the stored token hash (`SES-…`) plus browser, OS, device,
  signed-in / last-active times — never the token, its hash, the row id or the IP.
  `POST /api/account/sessions/revoke {ids | "others"}` signs out your own other sessions (the one in
  use can't be; references that aren't yours are ignored) and logs `auth.sessions_revoked`.
  `POST /api/sales/profile/sessions/revoke` uses the same code. The password is changed through the
  existing `/api/auth/change-password`. Two-factor authentication isn't supported (`twoFactor.available: false`).
- **Preferences** — migration `015_user_preferences.sql` adds `user_preferences` (one validated JSON
  document per user). Only preferences that change something are stored: Admin / Super Admin start
  page, unsaved-changes warning and display; Sales Agent lead priority, course order and display;
  learner course view and resume. `GET /api/account/preferences` returns them with defaults and
  `savedAt`; `PUT /api/account/preferences {section, value}` validates against the user's own portal
  (another portal's section, unknown options or missing fields → 422) and logs
  `account.preferences_updated` when something changed. Controls for things the platform can't do
  (other languages / currencies, video autoplay, learner visibility, SMS, auto-payouts, personal
  programme defaults) are shown disabled and nothing is saved for them.
- **Notification preferences** stay in `notification_preferences` (`/api/notifications/preferences`);
  `emailDelivery` is true only while email is on and set to follow preferences; otherwise the pages say
  no emails are sent.
- **Staff profile** — `GET /api/account/profile` (Super Admin / Admin): name, email, job title, role,
  department, permissions and own activity; `PUT /api/account/profile {phone, city}` and
  `PUT /api/account/profile/photo`. Name, email, job title, role and department stay with Team.
- **Platform values** — `GET /api/settings/platform` (staff): the configuration the API runs with
  (time zone, currency, password and session policy, commission / sales / loyalty / payout / refund
  limits, organisation identity) — no secrets. The Super Admin also gets an `editable` block.
- **Editable platform settings** (Super Admin; migration `020_platform_settings.sql`, one-row
  `platform_settings` JSON document; `PlatformSettingsService`). `PUT /api/settings/platform
  {section, value}` (`auth:super_admin` + CSRF; others 403) saves one whole section, every field
  validated server-side, unknown keys ignored: `password` (min length 8–64, upper / lower / number /
  symbol), `sessions` (1–24 h, 1–90 remembered days, 5–1440 idle minutes, idle ≤ session),
  `signIn` (3–20 attempts, capped by `LOGIN_MAX_ATTEMPTS_PER_IP`; 5–1440 lockout minutes),
  `registration` (learner self-registration, public partner applications), `identity` (platform
  and organisation names, support email / phone / WhatsApp / hours). Changes are audited as
  `settings.platform_updated` with old → new values. At the start of every request
  `PlatformSettingsService::apply()` writes the saved values over `config/app.php` (Config::set), so
  the code that already enforces each rule uses them: `Validator::password` and
  `/api/auth/password-policy`, session creation (new lengths apply from the next sign-in; existing
  sessions keep their expiry), the idle check in `AuthMiddleware` (applies at once to every
  non-remembered session), the sign-in throttle (at once), `POST /api/auth/register` →
  403 `registration_closed` and `POST /api/affiliates/register` → 403 `applications_closed` when
  switched off (staff-created learners and existing accounts are unaffected), Help contacts.
  Values never saved come from `.env`; an invalid hand-edited row is ignored (logged).
  `GET /api/settings/public` (no sign-in): platform / organisation name and the two registration
  switches for the sign-in and sign-up pages. `GET /api/settings/programme` (any signed-in user): the partner-facing
  subset (attribution window, validation period, payout limits).

## Tests (isolated environment)

Tests never touch the working database. They use `tst_partner_platform_test`, a second PHP
server and a second Vite server:

```powershell
$env:DB_DATABASE='tst_partner_platform_test'; $env:MIGRATE_FRESH_CONFIRM='tst_partner_platform_test'; php api\database\migrate.php --fresh --seed; Remove-Item Env:DB_DATABASE, Env:MIGRATE_FRESH_CONFIRM
$env:DB_DATABASE='tst_partner_platform_test'; $env:FRONTEND_ORIGINS='http://localhost:2027'; php -S 127.0.0.1:8001 -t api/public api/public/index.php
$env:API_PROXY_TARGET='http://127.0.0.1:8001'; node node_modules/vite/bin/vite.js dev --port 2027
```

## Security model

- Sessions: random 256-bit token in an HttpOnly, SameSite=Lax cookie; only its SHA-256 is stored
  (`user_sessions`). 8 h (30 days with "remember me"), 2 h idle timeout, revoked on logout,
  deactivation, deletion, role change and password reset.
- CSRF: double-submit — the `tst_csrf` cookie value must come back in `X-CSRF-Token`
  on every POST/PUT/DELETE; requests from origins not in `FRONTEND_ORIGINS` are refused.
- Every protected route re-checks session, account status, role and permission server-side.
  Team and Roles endpoints additionally require the super_admin role *and* a session created
  by the Super Admin login.
- Login throttling: 5 failures per email / 20 per IP per 15 minutes → 429 with Retry-After.
- Public sign-ups (learner and affiliate) share the per-IP failure limit, and one network can open at
  most `SIGNUP_MAX_PER_IP_PER_HOUR` (default 20) accounts an hour → 429.
- Passwords: `password_hash()` / `password_verify()`; hashes are never returned. One policy
  (`config/app.php` → `password`, served at `GET /api/auth/password-policy`): 10+ characters,
  upper, lower, number, symbol.
- Admin reset (`POST /api/team/{id}/reset-password` with `temporaryPassword`): the Super Admin
  chooses/generates the temporary password in the browser; the API stores only its hash, sets
  `must_change_password`, signs the member out everywhere, logs "Password reset by
  administrator" and returns no password.
- Forced change: while `must_change_password` is set, every protected endpoint answers
  403 `password_change_required` except `GET /api/auth/me`, `POST /api/auth/logout` and
  `POST /api/auth/change-password`. React sends the user to `/change-password`.
- `POST /api/auth/change-password` (`currentPassword`, `newPassword`, `confirmPassword`):
  checks the current password (rate-limited with sign-ins), policy and confirmation, clears
  the flag, signs out the user's other sessions (this one stays), logs "Password changed" or
  "Forced password change completed". `POST /api/auth/verify-password` re-confirms the
  password before sensitive actions. Passwords are never logged.
- Errors: details go to `storage/logs/php-error.log`; clients get a generic message and a reference id.
