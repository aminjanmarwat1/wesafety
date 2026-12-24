# TST Education Partner & Commission Platform

A production-oriented partner, affiliate, sales, student, enrollment, payment, commission, loyalty, reporting, and support platform for TST Education.

The platform provides the commercial and operational layer around TST's education business while integrating with an external LMS for course delivery.

---

## Overview

The TST Education Partner & Commission Platform manages the complete commercial lifecycle of learners, partners, sales agents, enrollments, payments, commissions, wallets, payouts, loyalty, reporting, and support.

The platform is designed around a clear separation of responsibilities:

### TST Platform

TST is responsible for:

- Student management
- Course catalogue and commercial metadata
- Partner and affiliate management
- Referral attribution
- Sales leads and sales agents
- Orders
- Payments
- Enrollments
- Commissions
- Wallets
- Payouts
- Loyalty and rewards
- Transactions
- Reports
- Analytics
- Notifications
- Activity and audit logs
- Learner account management
- Support requests
- Account and platform settings

### External LMS

The external LMS is the authoritative system for:

- Course content
- Lessons
- Videos
- Documents
- Quizzes
- Assessments
- Learning progress
- Learning completion
- LMS-side certificates and learning records

The TST platform does **not** attempt to duplicate the LMS.

---

# Architecture

```text
                         TST PLATFORM
                              │
        ┌─────────────────────┼─────────────────────┐
        │                     │                     │
        ▼                     ▼                     ▼
   Commerce Layer       Partner Layer         Learner Layer
        │                     │                     │
        ├── Orders            ├── Affiliates        ├── Students
        ├── Payments          ├── Referrals        ├── Enrollments
        ├── Enrollments       ├── Sales Agents     ├── My Courses
        ├── Commissions       ├── Wallets          ├── Payments
        └── Payouts           └── Payouts           └── Profile
        │
        ▼
   Reports / Analytics / Notifications / Audit
        │
        ▼
                EXTERNAL LMS API
                       │
                       ▼
              Course Delivery System
```

---

# Technology Stack

## Frontend

- React
- Vite
- TypeScript
- Tailwind CSS
- React Router
- Lucide icons
- Reusable component architecture

## Backend

- PHP 8+
- Native PHP REST API
- PDO
- MySQL
- Server-side authentication and authorization

The backend does not depend on Laravel or another PHP framework.

## Database

- MySQL
- Versioned SQL migrations
- Foreign-key constraints
- Database-level validation where appropriate
- Transactional financial operations
- Append-only financial and loyalty ledgers

## External Integrations

- External LMS through a server-side API integration layer
- Provider abstraction for LMS integrations
- Secure server-side credential storage

---

# User Roles

The platform supports the following primary roles:

## Super Admin

Full platform access, including:

- Platform configuration
- Team management
- Roles and permissions
- Students
- Courses
- Orders
- Payments
- Affiliates
- Referrals
- Sales agents
- Commissions
- Wallets
- Payouts
- Loyalty
- Reports
- Analytics
- Transactions
- Notifications
- Activity
- LMS integration
- Support
- Security and account administration

## Admin / Manager

Access is permission-controlled and may include:

- Students
- Courses
- Enrollments
- Orders
- Payments
- Affiliates
- Referrals
- Sales
- Commissions
- Wallets
- Payouts
- Loyalty
- Reports
- Analytics
- Transactions
- Support

## Affiliate

Affiliates can access their own:

- Referral links
- Referral activity
- Attributed orders
- Commissions
- Wallet
- Payouts
- Transactions
- Profile
- Account settings
- Notifications
- Support

Affiliates cannot access other partners' financial or learner information.

## Sales Agent

Sales agents can manage their authorized:

- Leads
- Follow-ups
- Customers
- Sales orders
- Sales commissions
- Wallet
- Payouts
- Performance
- Targets
- Account settings
- Notifications
- Support

Sales agents cannot access unrestricted platform financial or enrollment data.

## Student / Learner

Learners can access their own:

- Dashboard
- Courses
- Enrollments
- Orders
- Payments
- Certificates recorded by TST
- Profile
- Notifications
- Activity
- Referral information
- Loyalty
- Support

Learners cannot access staff, partner, financial administration, or other learner data.

## Finance / Other Limited Roles

Additional roles and permissions can exist within the RBAC system.

Roles without an implemented portal receive an appropriate access restriction rather than being shown fabricated functionality.

---

# Core Modules

## Authentication & Security

The authentication system includes:

- Session-based authentication
- Secure session storage
- HttpOnly cookies
- Remember-me sessions
- Idle session timeout
- Password changes
- Password reset flows
- Forced password changes
- Login rate limiting
- CSRF protection
- Role-based access control
- Permission checks
- Security activity logging
- Cross-user ownership protection

Sensitive account operations are resolved from the authenticated session rather than trusting user IDs supplied by the frontend.

---

# Team & Permissions

The platform provides:

- Team member management
- Role management
- Permission management
- Account activation
- Password management
- Session management
- Activity history

Protected roles and the primary Super Admin account cannot be arbitrarily deleted or disabled.

---

# Student Management

Student management includes:

- Student creation
- Student profiles
- Student status
- Student groups
- Enrollment history
- Orders
- Payments
- Referrals
- Loyalty
- Activity
- CSV import
- Bulk operations
- Archive functionality

Financial and historical records are preserved when a student is archived.

---

# Course Management

Courses contain commercial and catalogue information required by the TST platform.

Supported functionality includes:

- Course creation
- Course editing
- Categories
- Instructors
- Pricing
- Status
- Course images
- Course descriptions
- Course lifecycle
- Course duplication
- Archive/delete restrictions
- LMS course mapping

The TST course record does **not** contain the external LMS's lessons, videos, quizzes, or learning content.

---

# Enrollments

Enrollments are managed through the platform's enrollment lifecycle.

Supported statuses include:

- Pending
- Active
- Suspended
- Completed
- Cancelled

Enrollment operations are centralized through the enrollment service to ensure consistent business rules.

Payment confirmation and enrollment state are handled independently from the external LMS synchronization.

---

# Orders & Payments

The order and payment system supports:

- Orders
- Order items
- Price snapshots
- Payments
- Partial payments
- Refunds
- Multiple payments
- Payment status
- Refund processing
- Financial audit history

Prices and financial totals are calculated server-side.

The frontend is never treated as authoritative for financial values.

Financial operations use transactions and decimal-safe calculations.

---

# Affiliates & Referrals

The affiliate system supports:

- Public affiliate applications
- Affiliate accounts
- Affiliate links
- Referral clicks
- Signup attribution
- Order attribution
- Conversion tracking
- Affiliate analytics
- Referral reporting

Referral attribution uses the configured attribution window.

The platform protects against:

- Self-referrals
- Duplicate attribution
- Unauthorized ownership access
- Cross-affiliate data access

Referral activity contributes to commissions where applicable.

Learner accounts do not receive referral commissions or referral loyalty points.

---

# Sales Agents

The sales system supports:

- Sales agents
- Leads
- Lead ownership
- Lead activities
- Follow-ups
- Sales targets
- Customer conversion
- Sales orders
- Agent commissions
- Wallets
- Payouts
- Performance reporting

Sales orders use the authoritative order and pricing services.

Sales agents do not create affiliate referrals.

Affiliate attribution may coexist with a sales order where applicable.

---

# Commissions

The commission system provides:

- Commission calculation
- Commission rules
- Course-based rules
- Category rules
- Affiliate rules
- Partner-type rules
- Historical rate snapshots
- Pending commissions
- Available commissions
- Paid commission lifecycle
- Reversals
- Refund adjustments

Commission calculations use the authoritative order-item financial basis.

Commission records are not deleted to hide financial history.

Refunds and reversals are recorded as financial adjustments.

---

# Wallets

Wallets use an append-only ledger model.

The wallet system tracks:

- Available balance
- Pending balance
- Reserved balance
- Amount owed
- Credits
- Debits
- Adjustments
- Reversals
- Transactions

Wallet balances are derived from financial ledger activity rather than being treated as arbitrary frontend values.

Negative-balance handling is supported through the wallet rules.

---

# Payouts

The payout system supports:

```text
Pending
   ↓
Under Review
   ↓
Approved
   ↓
Processing
   ↓
Paid
```

Failure paths can return reserved funds to the available balance.

Payout records include appropriate financial references and audit information.

Payout completion requires the appropriate payment reference and paid date.

---

# Loyalty & Rewards

The loyalty system is separate from financial commissions and wallets.

It supports:

- Loyalty accounts
- Points earning
- Point redemption
- Rewards
- Reward stock
- Loyalty tiers
- Expiry
- Adjustments
- Refund reversals
- Redemption history

Default loyalty tiers include:

| Tier | Required Points |
|---|---:|
| Bronze | 0 |
| Silver | 1,000 |
| Gold | 3,000 |
| Platinum | 6,000 |

Loyalty points are never treated as money.

Loyalty does not directly modify:

- Orders
- Payments
- Commissions
- Wallets
- Payouts

---

# Transactions

The Transactions module provides a unified read-only financial view across relevant records.

Sources can include:

- Payments
- Refunds
- Commissions
- Payouts
- Wallet transactions
- Loyalty transactions

Transaction data is generated from the original authoritative records rather than copied into another financial table.

Server-side exports support appropriate formats and access restrictions.

---

# Reports & Analytics

The reporting system provides server-generated:

- KPI reports
- Revenue analysis
- Order analysis
- Payment analysis
- Commission reporting
- Affiliate reporting
- Sales-agent reporting
- Course performance
- Channel performance
- Time-series analysis
- Comparison periods
- Financial reconciliation

Financial definitions are centralized to maintain consistency across dashboards and reports.

Example revenue definition:

```text
Net Revenue = Paid Revenue - Refunds
```

The platform also provides reconciliation checks across:

- Orders
- Payments
- Refunds
- Commissions
- Wallets
- Payouts
- Sales
- Loyalty

---

# Notifications & Activity

Notifications are generated from real business events.

The notification system supports:

- Unread notifications
- Read/unread state
- Read all
- Notification preferences
- Notification deletion/restoration
- Entity-linked notifications

The Activity Center uses the authoritative audit log.

Activity visibility is permission- and ownership-controlled.

Sensitive information is not exposed to unauthorized users.

---

# Learner Portal

The learner portal provides:

- Dashboard
- My Courses
- Enrollments
- Orders
- Payments
- Certificates
- Profile
- Activity
- Loyalty
- Referral information
- Notifications
- Support

The learner portal does not implement an LMS course player.

---

# External LMS Integration

The external LMS is the authoritative learning system.

The platform contains an LMS integration framework designed to communicate with the external LMS through a secure server-side API.

## Integration architecture

```text
React
  ↓
TST PHP API
  ↓
LMSIntegrationService
  ↓
LMS Provider
  ↓
External LMS
```

The LMS API key is never exposed to React.

---

## LMS responsibilities

The integration is designed to support:

- LMS connection testing
- LMS course retrieval
- Course mapping
- LMS user mapping
- LMS user creation where supported
- LMS enrollment
- LMS unenrollment where supported
- Course URL retrieval
- Enrollment synchronization
- Retry handling
- Synchronization logging

---

## Course mapping

TST stores the relationship between a TST course and the corresponding LMS course.

TST does not copy the LMS course content.

The LMS remains responsible for:

- Lessons
- Videos
- Modules
- Quizzes
- Assessments
- Learning progress

---

## Enrollment synchronization

The intended flow is:

```text
TST Payment Confirmed
        ↓
TST Enrollment Active
        ↓
LMS Integration Service
        ↓
Find/Create LMS User
        ↓
Enroll LMS User
        ↓
Learner starts course in LMS
```

An LMS failure does not roll back a successful TST payment or commercial enrollment.

Instead, the LMS synchronization is recorded as failed and can be retried.

---

## Idempotency

LMS enrollment synchronization is designed to prevent duplicate enrollments.

Repeated:

- Payment events
- Enrollment events
- Retry operations
- Administrative retries

must not create duplicate LMS enrollments.

---

## Current LMS status

The LMS integration framework is implemented, but the actual provider adapter requires the external LMS vendor's API documentation.

The integration should remain disabled until the actual:

- Authentication
- Course
- User
- Enrollment
- Course URL

API contract is available and tested against a non-production LMS environment.

No undocumented LMS endpoints should be invented.

---

# Account & Settings

Account management supports:

- Profile information
- Password changes
- Session management
- Sign-in history
- Notification preferences
- Display preferences
- Role-based capability information

Settings that the platform does not currently support are explicitly shown as unavailable rather than pretending to save them.

Examples include unsupported:

- Two-factor authentication
- Email/SMS delivery
- White-label branding
- Maintenance mode
- Additional currencies
- Additional languages

---

# Help & Support

The support system provides:

- Support requests
- Request conversations
- Follow-up messages
- Status management
- Internal staff notes
- Attachments
- Notifications
- Audit history
- Staff inbox
- Ownership restrictions

Requesters can only see their own support requests.

Staff can manage requests according to their support permissions.

Support attachments are stored privately and must not be committed to the source repository.

Email delivery is not currently configured; support communication is available through the application and notification system.

---

# Security

Security is a core requirement of the platform.

The application includes protection against:

- Broken authentication
- Session abuse
- CSRF
- IDOR / cross-owner access
- SQL injection
- XSS
- Unsafe uploads
- Secret exposure
- Unauthorized financial access
- Unauthorized student access

Security testing covers forged identifiers for:

- Users
- Students
- Affiliates
- Sales agents
- Orders
- Enrollments
- Payouts
- Commissions
- Wallets

---

# Session Security

Sessions use secure server-side storage.

Session tokens are not exposed to frontend API consumers.

The system supports:

- Session expiration
- Idle timeout
- Remember-me sessions
- Current-session protection
- Remote session revocation

---

# Environment Configuration

The application uses environment-based configuration.

Sensitive configuration belongs in:

```text
.env
```

or:

```text
api/.env
```

depending on the application component.

Never commit real environment files to Git.

Use:

```text
.env.example
```

as the safe configuration template.

---

# Important Environment Variables

Actual production configuration should include appropriate values for:

```env
APP_ENV=production
APP_TIMEZONE=Asia/Karachi

FRONTEND_ORIGINS=

COOKIE_SECURE=true

TRUSTED_PROXY=

LMS_ENCRYPTION_KEY=
LMS_TIMEOUT_SECONDS=10

SEED_SUPER_ADMIN_NAME=
SEED_SUPER_ADMIN_EMAIL=
SEED_SUPER_ADMIN_PASSWORD=

SUPPORT_EMAIL=
SUPPORT_PHONE=
SUPPORT_WHATSAPP=
SUPPORT_HOURS=
```

Do not commit real values.

Production secrets must be generated and managed outside Git.

---

# Database

The application uses MySQL with versioned migrations.

Migrations should be executed through the project's migration system.

Never use a development database as the production database.

## Production database rule

Production must start with a **new empty database**.

Do not copy the working development database.

The production setup should:

1. Create a new empty database.
2. Configure production environment variables.
3. Run the production migration/seed process.
4. Verify roles and permissions.
5. Configure the initial Super Admin.
6. Remove temporary setup credentials where required.
7. Run reconciliation checks.

---

# Database Safety

Never use destructive commands against a production database.

Do not use:

```text
migrate --fresh
DROP DATABASE
TRUNCATE
```

unless a controlled development/test environment explicitly requires them.

Database changes should always be:

1. Backed up where appropriate.
2. Rehearsed against a throwaway database.
3. Applied using a controlled migration.
4. Verified afterward.

---

# Development Setup

## Requirements

Recommended development environment:

- Node.js
- npm
- PHP 8+
- MySQL
- Apache or another PHP-capable web server

XAMPP can be used for local Windows development.

---

## Clone the repository

```bash
git clone https://github.com/amin2-eng/tstcommissionapp.git
cd tstcommissionapp
```

---

## Install frontend dependencies

```bash
npm install
```

---

## Configure environment

Create the appropriate local environment files from the provided examples.

Do not commit local environment files.

---

## Start frontend development server

```bash
npm run dev
```

The PHP API should be configured separately according to the API deployment documentation.

---

# Backend Development

The backend is a native PHP REST API.

The backend uses:

- Controllers
- Services
- Middleware
- PDO
- Prepared statements
- Authentication
- Authorization
- Database transactions

Frontend components should communicate through the centralized API layer.

Do not add direct external LMS requests to React components.

---

# API Architecture

The general request flow is:

```text
React Component
      ↓
React API Layer
      ↓
TST PHP REST API
      ↓
Authentication / Authorization
      ↓
Controller
      ↓
Service
      ↓
PDO / MySQL
```

For LMS operations:

```text
React
  ↓
TST API
  ↓
LMSIntegrationService
  ↓
LMS Provider
  ↓
External LMS
```

---

# Frontend API Rule

Frontend components should not directly use arbitrary `fetch()` calls for platform APIs.

Use the centralized API modules under:

```text
src/api/
```

where applicable.

This keeps authentication, error handling, API contracts, and future maintenance centralized.

---

# Testing

The platform contains automated API and database/browser regression suites.

Tests cover:

- Authentication
- Team
- Students
- Courses
- Enrollments
- Orders
- Payments
- Affiliates
- Referrals
- Commissions
- Wallets
- Payouts
- Loyalty
- Sales
- Reports
- Analytics
- Transactions
- Notifications
- Learner Portal
- Settings
- LMS
- Support
- Security

The project should be tested after significant changes.

---

# Current Regression Baseline

The latest production-readiness pass reported:

```text
API checks:       2,385 / 2,385
Browser checks:     870 / 870
Portal smoke:        81 / 81
PHP lint:            125 files / 0 errors
ESLint:              Clean
Build:               Passing
```

These figures represent the documented development/test environment at the time of the production-readiness review and should not be treated as a permanent test count after future changes.

---

# Build

Create a production frontend build with:

```bash
npm run build
```

The production build should complete without errors before deployment.

---

# Production Deployment

The detailed deployment documentation is maintained under:

```text
api/deploy/README.md
```

The production deployment process includes:

1. Create a new empty production database.
2. Configure production environment variables.
3. Configure the API document root.
4. Configure PHP and web-server settings.
5. Configure frontend origins.
6. Enable secure cookies.
7. Configure trusted proxy settings where applicable.
8. Configure production secrets.
9. Install scheduled jobs.
10. Configure database backups.
11. Deploy the application.
12. Run reconciliation.
13. Verify authentication and core workflows.
14. Enable external LMS integration only after adapter validation.

---

# Web Server

The PHP API should be served from the appropriate public API document root.

The deployment configuration should ensure:

- API routes are correctly rewritten
- sensitive files are not publicly accessible
- environment files are outside public access
- uploads are protected
- HTTPS is enabled
- secure cookies are used in production

---

# Scheduled Jobs

The platform contains scheduled jobs for operational tasks such as:

- LMS synchronization
- Loyalty point expiry
- Notification due processing
- Other periodic maintenance

Use the deployment documentation to configure the appropriate scheduler.

Only one supported scheduler configuration should be used for a given environment.

---

# Backups

Production backups should include:

- MySQL database
- Required application configuration
- Private support uploads where required

Backups must be stored separately from the application repository.

Database backups must never be committed to Git.

A backup restoration process should be tested periodically.

---

# Git & Repository Rules

The repository is hosted at:

https://github.com/amin2-eng/tstcommissionapp

The main branch is:

```text
main
```

Before committing:

```bash
git status
```

After making a change:

```bash
git add .
git commit -m "Describe the change"
git push
```

---

# Files That Must Never Be Committed

Do not commit:

```text
.env
api/.env
.env.local
.env.production

*.sql
*.sql.gz
backups/

node_modules/
dist/
build/

api/storage/uploads/
api/storage/logs/
api/storage/cache/

private keys
certificates
API keys
LMS encryption keys
database passwords
production credentials
runtime logs
```

Migration SQL files under the application's migration directory are source code and should remain version-controlled.

---

# External LMS Security

The LMS API key must:

- Remain server-side
- Never be exposed to React
- Never be stored in localStorage
- Never appear in browser responses
- Never appear in logs
- Never appear in activity details
- Never be committed to Git

The LMS encryption key must also remain outside source control.

---

# Data Ownership

The platform follows strict ownership rules.

Users should only receive data they are authorized to access.

Examples:

```text
Learner → own records
Affiliate → own partner records
Sales Agent → own sales records
Staff → permission-scoped records
Super Admin → full authorized access
```

Frontend-supplied IDs must never override server-side ownership checks.

---

# Financial Integrity

Financial data is treated as authoritative server-side data.

The frontend must never determine:

- Payment totals
- Commission amounts
- Wallet balances
- Payout amounts
- Refund values
- Order totals

Financial calculations use server-side services and database transactions.

---

# LMS Integration Status

The LMS integration framework is ready, but the provider-specific adapter is dependent on the external LMS vendor's API documentation.

The integration should not be enabled until the following are documented and tested:

- Authentication
- Course API
- User API
- Enrollment API
- Enrollment status
- Course URL / launch URL

The application must never guess undocumented LMS endpoints.

---

# Known Product Limitations

The following functionality is intentionally limited or not currently available:

- External LMS provider adapter requires vendor API documentation.
- Email delivery is not currently configured.
- Finance users do not currently have a dedicated portal.
- Learner self-service course catalogue is not currently implemented.
- Intakes currently require configuration/code updates.
- Unsupported platform features are displayed as unavailable rather than simulated.
- LMS progress and completion remain owned by the external LMS.

---

# Design Principles

The application follows a professional SaaS design language:

- Clean interface
- White and neutral backgrounds
- Professional blue primary color
- Inter typography
- Consistent spacing
- Subtle borders
- Moderate rounded corners
- Minimal shadows
- Clear financial hierarchy
- Responsive layouts
- Accessible controls
- Minimal unnecessary animation

The application should feel like a modern commercial SaaS product rather than a generic administration template.

---

# Development Principles

When extending the platform:

1. Preserve existing working modules.
2. Do not introduce mock data into production workflows.
3. Keep financial calculations server-side.
4. Enforce ownership server-side.
5. Use existing services before creating duplicate business logic.
6. Use migrations for database changes.
7. Never rewrite historical migrations.
8. Test database changes on a throwaway database first.
9. Do not expose secrets to the frontend.
10. Do not duplicate LMS functionality.
11. Maintain API and browser regression coverage.
12. Preserve the existing design system.
13. Avoid unnecessary dependencies.
14. Keep modules isolated and maintainable.
15. Document important architectural changes.

---

# Project Structure

The exact structure may evolve, but the application is generally organized around:

```text
/
├── src/
│   ├── api/
│   ├── components/
│   ├── hooks/
│   ├── pages/
│   ├── routes/
│   └── ...
│
├── api/
│   ├── controllers/
│   ├── services/
│   ├── middleware/
│   ├── migrations/
│   ├── tests/
│   ├── public/
│   ├── deploy/
│   └── ...
│
├── public/
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

Refer to the actual source tree for the current implementation.

---

# Production Readiness

The platform has completed a production hardening and regression pass.

The application is considered ready for production deployment provided that:

- The production database is created fresh.
- Production environment variables are configured correctly.
- Secrets are generated and stored securely.
- Scheduled jobs are configured.
- Database backups are configured.
- The deployment checklist is completed.
- The external LMS remains disabled until its real provider adapter is implemented and tested.
- Post-deployment reconciliation is performed.

---

# Support

For platform support, use the application's built-in Support Requests system.

Support channels are environment-configured and are only displayed when configured.

---

# License

This project is proprietary software belonging to TST Education.

Unauthorized copying, redistribution, resale, or commercial use is not permitted unless explicitly authorized by the project owner.

---

# Repository

GitHub:

https://github.com/amin2-eng/tstcommissionapp

Main branch:

```text
main
```

---

## Status

**TST Education Partner & Commission Platform**

Production-oriented commercial platform with:

- Partner management
- Affiliate/referral management
- Sales management
- Student management
- Course management
- Enrollment management
- Orders & payments
- Commissions
- Wallets
- Payouts
- Loyalty
- Reports & analytics
- Transactions
- Notifications
- Learner portal
- Settings
- Help & Support
- External LMS integration framework

The external LMS remains the authoritative learning-delivery system.
