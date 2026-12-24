<?php

declare(strict_types=1);

use App\Controllers\AccountController;
use App\Controllers\AffiliateController;
use App\Controllers\AnalyticsController;
use App\Controllers\AffiliateLinkController;
use App\Controllers\ApplicationController;
use App\Controllers\AuthController;
use App\Controllers\CommissionController;
use App\Controllers\CommissionRuleController;
use App\Controllers\CourseController;
use App\Controllers\EnrollmentController;
use App\Controllers\LearnerController;
use App\Controllers\LmsController;
use App\Controllers\MoodleController;
use App\Controllers\LoyaltyController;
use App\Controllers\MailController;
use App\Controllers\NotificationController;
use App\Controllers\OrderController;
use App\Controllers\PaymentController;
use App\Controllers\PayoutController;
use App\Controllers\ReferralController;
use App\Controllers\SupportController;
use App\Controllers\ReportController;
use App\Controllers\RoleController;
use App\Controllers\SalesAgentController;
use App\Controllers\SalesController;
use App\Controllers\StudentController;
use App\Controllers\StudentGroupController;
use App\Controllers\SystemController;
use App\Controllers\TeamController;
use App\Controllers\TransactionController;
use App\Controllers\WalletController;
use App\Core\Router;
use App\Controllers\AnnouncementController;
use App\Controllers\CampaignController;
use App\Controllers\MaterialController;
use App\Controllers\MfaController;
use App\Controllers\EnquiryController;
use App\Controllers\PublicEnquiryController;

/** @var Router $router */

// Super Admin–only area: role + Super Admin sign-in, then the specific permission, then CSRF.
$sa = static fn (string $permission, bool $write = false): array => array_values(array_filter([
    'auth:super_admin',
    "can:{$permission}",
    $write ? 'csrf' : null,
]));

// ---------------------------------------------------------------- System
$router->get('/api/health', [SystemController::class, 'health']);
$router->get('/api/departments', [SystemController::class, 'departments'], ['auth']);
$router->get('/api/announcements', [AnnouncementController::class, 'index'], ['auth']);
$router->post('/api/announcements', [AnnouncementController::class, 'store'], ['auth', 'can:announcements.create', 'csrf']);
$router->put('/api/announcements/{id}', [AnnouncementController::class, 'update'], ['auth', 'can:announcements.edit', 'csrf']);
$router->get('/api/campaigns', [CampaignController::class, 'index'], ['auth']);
$router->post('/api/campaigns', [CampaignController::class, 'store'], ['auth', 'csrf']);
$router->put('/api/campaigns/{id}', [CampaignController::class, 'update'], ['auth', 'csrf']);
$router->get('/api/materials', [MaterialController::class, 'index'], ['auth']);
$router->post('/api/materials', [MaterialController::class, 'store'], ['auth', 'can:materials.create', 'csrf']);
$router->put('/api/materials/{id}', [MaterialController::class, 'update'], ['auth', 'can:materials.edit', 'csrf']);
$router->get('/api/materials/{id}/download', [MaterialController::class, 'download'], ['auth']);
$router->get('/api/files/avatars/{file}', [SystemController::class, 'avatar'], ['auth']);

// ---------------------------------------------------------------- Auth
$router->post('/api/auth/login', [AuthController::class, 'login']);
$router->post('/api/auth/admin-login', [AuthController::class, 'adminLogin']);
$router->post('/api/auth/register', [AuthController::class, 'register']);
$router->post('/api/auth/logout', [AuthController::class, 'logout'], ['auth', 'csrf']);
$router->post('/api/auth/change-password', [AuthController::class, 'changePassword'], ['auth', 'csrf']);
$router->post('/api/auth/verify-password', [AuthController::class, 'verifyPassword'], ['auth', 'csrf']);
$router->get('/api/auth/password-policy', [AuthController::class, 'passwordPolicy']);
// Forgot password by email (PasswordResetService): same answer whether or not the account exists.
$router->post('/api/auth/forgot-password', [AuthController::class, 'forgotPassword']);
$router->post('/api/auth/reset-password', [AuthController::class, 'resetPassword']);
$router->get('/api/auth/me', [AuthController::class, 'me'], ['auth']);
$router->get('/api/auth/mfa', [MfaController::class, 'state'], ['auth']);
$router->post('/api/auth/mfa/enroll', [MfaController::class, 'begin'], ['auth', 'csrf']);
$router->post('/api/auth/mfa/confirm', [MfaController::class, 'confirm'], ['auth', 'csrf']);
$router->post('/api/auth/mfa/cancel', [MfaController::class, 'cancel'], ['auth', 'csrf']);
$router->post('/api/auth/mfa/disable', [MfaController::class, 'disable'], ['auth', 'csrf']);
$router->post('/api/auth/mfa/recovery-codes', [MfaController::class, 'recovery'], ['auth', 'csrf']);

// ---------------------------------------------------------------- Account settings (every portal)
// The signed-in user's own security, sessions, preferences and (staff) profile — from the session only.
// The password is changed through /api/auth/change-password; notification preferences live under /api/notifications.
$router->get('/api/account/security', [AccountController::class, 'security'], ['auth']);
$router->post('/api/account/sessions/revoke', [AccountController::class, 'revokeSessions'], ['auth', 'csrf']);
$router->get('/api/account/preferences', [AccountController::class, 'preferences'], ['auth']);
$router->put('/api/account/preferences', [AccountController::class, 'savePreferences'], ['auth', 'csrf']);
$router->get('/api/account/profile', [AccountController::class, 'profile'], ['auth']);
$router->put('/api/account/profile', [AccountController::class, 'updateProfile'], ['auth', 'csrf']);
$router->put('/api/account/profile/photo', [AccountController::class, 'photo'], ['auth', 'csrf']);
$router->get('/api/settings/platform', [AccountController::class, 'platform'], ['auth']);
// Super Admin only: password / session / sign-in policy, registration switches, identity (PlatformSettingsService).
$router->put('/api/settings/platform', [AccountController::class, 'savePlatform'], ['auth:super_admin', 'csrf']);
// Public: platform name and whether sign-up / partner applications are open (sign-in pages).
$router->get('/api/settings/public', [AccountController::class, 'publicSettings']);
$router->get('/api/settings/programme', [AccountController::class, 'programme'], ['auth']);
// Super Admin only: the SMTP connection, tests and the delivery log (App\Services\Mail). Never returns the password.
$router->get('/api/settings/mail', [MailController::class, 'show'], ['auth:super_admin']);
$router->put('/api/settings/mail', [MailController::class, 'save'], ['auth:super_admin', 'csrf']);
$router->post('/api/settings/mail/test-connection', [MailController::class, 'testConnection'], ['auth:super_admin', 'csrf']);
$router->post('/api/settings/mail/test-email', [MailController::class, 'testEmail'], ['auth:super_admin', 'csrf']);
$router->get('/api/settings/mail/deliveries', [MailController::class, 'deliveries'], ['auth:super_admin']);
$router->post('/api/settings/mail/deliveries/{id}/retry', [MailController::class, 'retry'], ['auth:super_admin', 'csrf']);


// ---------------------------------------------------------------- Team
$router->get('/api/team', [TeamController::class, 'index'], $sa('team.view'));
$router->post('/api/team', [TeamController::class, 'store'], $sa('team.create', true));
$router->get('/api/team/{id}', [TeamController::class, 'show'], $sa('team.view'));
$router->put('/api/team/{id}', [TeamController::class, 'update'], $sa('team.edit', true));
$router->delete('/api/team/{id}', [TeamController::class, 'destroy'], $sa('team.delete', true));
$router->post('/api/team/{id}/restore', [TeamController::class, 'restore'], $sa('team.delete', true));
$router->post('/api/team/{id}/activate', [TeamController::class, 'activate'], $sa('team.edit', true));
$router->post('/api/team/{id}/deactivate', [TeamController::class, 'deactivate'], $sa('team.edit', true));
$router->post('/api/team/{id}/reset-password', [TeamController::class, 'resetPassword'], $sa('team.edit', true));
// Additional roles per member (Stage 1.3.2) — Super Admin only, like the rest of Team.
$router->get('/api/team/{id}/roles', [TeamController::class, 'roles'], $sa('team.view'));
$router->post('/api/team/{id}/roles', [TeamController::class, 'grantRole'], $sa('team.edit', true));
$router->delete('/api/team/{id}/roles/{role}', [TeamController::class, 'revokeRole'], $sa('team.edit', true));
// Application access (Stage 1.3.3) — Super Admin only; any account but a protected one.
$router->get('/api/applications', [ApplicationController::class, 'index'], ['auth:super_admin']);
$router->get('/api/applications/users', [ApplicationController::class, 'users'], ['auth:super_admin']);
$router->get('/api/users/{id}/applications', [ApplicationController::class, 'show'], ['auth:super_admin']);
$router->put('/api/users/{id}/applications/{app}', [ApplicationController::class, 'update'], ['auth:super_admin', 'csrf']);

// ---------------------------------------------------------------- Students
// Any signed-in staff role with the permission (Super Admin passes every check).
$can = static fn (string $permission, bool $write = false): array => array_values(array_filter([
    'auth',
    "can:{$permission}",
    $write ? 'csrf' : null,
]));
$router->get('/api/students', [StudentController::class, 'index'], $can('students.view'));
$router->get('/api/students/options', [StudentController::class, 'options'], $can('students.view'));
$router->post('/api/students/bulk', [StudentController::class, 'bulk'], $can('students.view', true));
$router->post('/api/students/import', [StudentController::class, 'import'], $can('students.import', true));
$router->post('/api/students', [StudentController::class, 'store'], $can('students.create', true));
$router->get('/api/students/{id}', [StudentController::class, 'show'], $can('students.view'));
$router->put('/api/students/{id}', [StudentController::class, 'update'], $can('students.edit', true));
$router->delete('/api/students/{id}', [StudentController::class, 'destroy'], $can('students.delete', true));
$router->post('/api/students/{id}/activate', [StudentController::class, 'activate'], $can('students.edit', true));
$router->post('/api/students/{id}/deactivate', [StudentController::class, 'deactivate'], $can('students.edit', true));
$router->post('/api/students/{id}/suspend', [StudentController::class, 'suspend'], $can('students.edit', true));
$router->post('/api/students/{id}/enroll', [StudentController::class, 'enroll'], $can('students.edit', true));

$router->get('/api/student-groups', [StudentGroupController::class, 'index'], $can('students.view'));
$router->post('/api/student-groups', [StudentGroupController::class, 'store'], $can('students.groups', true));
$router->get('/api/student-groups/{id}', [StudentGroupController::class, 'show'], $can('students.view'));
$router->put('/api/student-groups/{id}', [StudentGroupController::class, 'update'], $can('students.groups', true));
$router->delete('/api/student-groups/{id}', [StudentGroupController::class, 'destroy'], $can('students.groups', true));
$router->post('/api/student-groups/{id}/members', [StudentGroupController::class, 'addMembers'], $can('students.groups', true));
$router->delete('/api/student-groups/{id}/members/{studentId}', [StudentGroupController::class, 'removeMember'], $can('students.groups', true));

// ---------------------------------------------------------------- Courses
$router->get('/api/courses', [CourseController::class, 'index'], $can('courses.view'));
$router->post('/api/courses', [CourseController::class, 'store'], $can('courses.create', true));
$router->get('/api/courses/{id}', [CourseController::class, 'show'], $can('courses.view'));
$router->put('/api/courses/{id}', [CourseController::class, 'update'], $can('courses.edit', true));
$router->delete('/api/courses/{id}', [CourseController::class, 'destroy'], $can('courses.delete', true));
$router->post('/api/courses/{id}/activate', [CourseController::class, 'activate'], $can('courses.edit', true));
$router->post('/api/courses/{id}/deactivate', [CourseController::class, 'deactivate'], $can('courses.edit', true));
$router->post('/api/courses/{id}/archive', [CourseController::class, 'archive'], $can('courses.archive', true));
$router->post('/api/courses/{id}/duplicate', [CourseController::class, 'duplicate'], $can('courses.create', true));
$router->post('/api/courses/{id}/image', [CourseController::class, 'uploadImage'], $can('courses.edit', true));
$router->delete('/api/courses/{id}/image', [CourseController::class, 'removeImage'], $can('courses.edit', true));
$router->get('/api/files/courses/{file}', [SystemController::class, 'courseImage'], ['auth']);

$router->get('/api/course-categories', [CourseController::class, 'categories'], $can('courses.view'));
$router->post('/api/course-categories', [CourseController::class, 'storeCategory'], $can('courses.edit', true));
$router->put('/api/course-categories/{id}', [CourseController::class, 'updateCategory'], $can('courses.edit', true));
$router->delete('/api/course-categories/{id}', [CourseController::class, 'destroyCategory'], $can('courses.delete', true));

$router->get('/api/course-instructors', [CourseController::class, 'instructors'], $can('courses.view'));
$router->post('/api/course-instructors', [CourseController::class, 'storeInstructor'], $can('courses.edit', true));
$router->put('/api/course-instructors/{id}', [CourseController::class, 'updateInstructor'], $can('courses.edit', true));
$router->delete('/api/course-instructors/{id}', [CourseController::class, 'destroyInstructor'], $can('courses.delete', true));

// ---------------------------------------------------------------- Enrollments
$router->get('/api/enrollments', [EnrollmentController::class, 'index'], $can('enrollments.view'));
$router->get('/api/enrollments/options', [EnrollmentController::class, 'options'], $can('enrollments.view'));
$router->get('/api/enrollments/student-options', [EnrollmentController::class, 'studentOptions'], $can('enrollments.create'));
$router->post('/api/enrollments', [EnrollmentController::class, 'store'], $can('enrollments.create', true));
$router->get('/api/enrollments/{id}', [EnrollmentController::class, 'show'], $can('enrollments.view'));
$router->put('/api/enrollments/{id}', [EnrollmentController::class, 'update'], $can('enrollments.edit', true));
$router->post('/api/enrollments/{id}/activate', [EnrollmentController::class, 'activate'], $can('enrollments.edit', true));
$router->post('/api/enrollments/{id}/suspend', [EnrollmentController::class, 'suspend'], $can('enrollments.edit', true));
$router->post('/api/enrollments/{id}/complete', [EnrollmentController::class, 'complete'], $can('enrollments.complete', true));
$router->post('/api/enrollments/{id}/cancel', [EnrollmentController::class, 'cancel'], $can('enrollments.cancel', true));

// ---------------------------------------------------------------- Orders & payments
$router->get('/api/orders', [OrderController::class, 'index'], $can('orders.view'));
$router->get('/api/orders/options', [OrderController::class, 'options'], $can('orders.view'));
$router->get('/api/orders/student-options', [OrderController::class, 'studentOptions'], $can('orders.create'));
$router->post('/api/orders', [OrderController::class, 'store'], $can('orders.create', true));
$router->get('/api/orders/{id}', [OrderController::class, 'show'], $can('orders.view'));
$router->put('/api/orders/{id}', [OrderController::class, 'update'], $can('orders.edit', true));
$router->post('/api/orders/{id}/cancel', [OrderController::class, 'cancel'], $can('orders.cancel', true));
$router->post('/api/orders/{id}/complete', [OrderController::class, 'complete'], $can('orders.edit', true));
$router->post('/api/orders/{id}/refund', [OrderController::class, 'refund'], $can('orders.refund', true));
$router->post('/api/orders/{id}/payments', [OrderController::class, 'addPayment'], $can('payments.create', true));
$router->post('/api/orders/{id}/items/{itemId}/enroll', [OrderController::class, 'enrollItem'], $can('orders.edit', true));
$router->post('/api/payments/{id}/confirm', [PaymentController::class, 'confirm'], $can('payments.create', true));
$router->post('/api/payments/{id}/fail', [PaymentController::class, 'fail'], $can('payments.create', true));
$router->post('/api/payments/{id}/cancel', [PaymentController::class, 'cancel'], $can('payments.create', true));
$router->post('/api/payments/{id}/refund', [PaymentController::class, 'refund'], $can('payments.refund', true));

// ---------------------------------------------------------------- Affiliates, links & referrals
// Public: affiliate applications, referral click tracking and code lookups (origin-checked, no session).
$router->post('/api/affiliates/register', [AffiliateController::class, 'register']);
$router->post('/api/referrals/track', [ReferralController::class, 'track']);
$router->get('/api/referrals/lookup', [ReferralController::class, 'lookup']);
// The signed-in affiliate's own profile and performance (role checked in the service).
$router->get('/api/affiliates/me', [AffiliateController::class, 'me'], ['auth']);
$router->put('/api/affiliates/me', [AffiliateController::class, 'updateMe'], ['auth', 'csrf']);
$router->get('/api/affiliates/me/performance', [AffiliateController::class, 'myPerformance'], ['auth']);
// The signed-in affiliate's own commissions (ownership enforced in the controller; no ?affiliate= override).
$router->get('/api/affiliates/me/commissions', [CommissionController::class, 'mine'], ['auth']);
$router->get('/api/affiliates/me/commissions/{id}', [CommissionController::class, 'mineShow'], ['auth']);
$router->get('/api/affiliate/me/commissions', [CommissionController::class, 'mine'], ['auth']);
$router->get('/api/affiliate/me/commissions/{id}', [CommissionController::class, 'mineShow'], ['auth']);
// The signed-in affiliate's own wallet (role and ownership enforced in WalletService; no id/affiliate override).
$router->get('/api/affiliates/me/wallet', [WalletController::class, 'mine'], ['auth']);
$router->get('/api/affiliates/me/wallet/transactions', [WalletController::class, 'mineTransactions'], ['auth']);
// Staff.
$router->get('/api/affiliates', [AffiliateController::class, 'index'], $can('affiliates.view'));
$router->get('/api/affiliates/performance', [AffiliateController::class, 'performance'], $can('affiliates.view'));
$router->post('/api/affiliates', [AffiliateController::class, 'store'], $can('affiliates.create', true));
$router->get('/api/affiliates/{id}', [AffiliateController::class, 'show'], $can('affiliates.view'));
$router->put('/api/affiliates/{id}', [AffiliateController::class, 'update'], $can('affiliates.edit', true));
$router->post('/api/affiliates/{id}/approve', [AffiliateController::class, 'approve'], $can('affiliates.approve', true));
$router->post('/api/affiliates/{id}/reject', [AffiliateController::class, 'reject'], $can('affiliates.approve', true));
$router->post('/api/affiliates/{id}/suspend', [AffiliateController::class, 'suspend'], $can('affiliates.suspend', true));
$router->post('/api/affiliates/{id}/activate', [AffiliateController::class, 'activate'], $can('affiliates.suspend', true));
$router->post('/api/affiliates/{id}/deactivate', [AffiliateController::class, 'deactivate'], $can('affiliates.delete', true));
// Links and referrals: an affiliate gets their own; staff are checked against affiliate_links.* / referrals.*.
$router->get('/api/affiliate-links', [AffiliateLinkController::class, 'index'], ['auth']);
$router->post('/api/affiliate-links', [AffiliateLinkController::class, 'store'], ['auth', 'csrf']);
$router->get('/api/affiliate-links/{id}', [AffiliateLinkController::class, 'show'], ['auth']);
$router->put('/api/affiliate-links/{id}', [AffiliateLinkController::class, 'update'], ['auth', 'csrf']);
$router->post('/api/affiliate-links/{id}/activate', [AffiliateLinkController::class, 'activate'], ['auth', 'csrf']);
$router->post('/api/affiliate-links/{id}/deactivate', [AffiliateLinkController::class, 'deactivate'], ['auth', 'csrf']);
$router->get('/api/referrals', [ReferralController::class, 'index'], ['auth']);
// Before /{id}: the commissions earned through referrals (staff; commissions.view checked in the service).
$router->get('/api/referrals/rewards', [ReferralController::class, 'rewards'], $can('referrals.view'));
$router->get('/api/referrals/{id}', [ReferralController::class, 'show'], ['auth']);
$router->post('/api/referrals/{id}/reject', [ReferralController::class, 'reject'], $can('referrals.edit', true));
$router->post('/api/referrals/{id}/restore', [ReferralController::class, 'restore'], $can('referrals.edit', true));

// ---------------------------------------------------------------- Commissions
// Created by the backend when attributed orders are paid — there is no create endpoint, and
// amounts can't be submitted. Staff approve early, void (reverse) or restore.
$router->get('/api/commissions', [CommissionController::class, 'index'], $can('commissions.view'));
$router->get('/api/commissions/stats', [CommissionController::class, 'stats'], $can('commissions.view'));
$router->get('/api/commissions/options', [CommissionController::class, 'options'], $can('commissions.view'));
$router->get('/api/commissions/{id}', [CommissionController::class, 'show'], $can('commissions.view'));
$router->post('/api/commissions/{id}/approve', [CommissionController::class, 'approve'], $can('commissions.edit', true));
$router->post('/api/commissions/{id}/reverse', [CommissionController::class, 'reverse'], $can('commissions.reverse', true));
$router->post('/api/commissions/{id}/restore', [CommissionController::class, 'restore'], $can('commissions.reverse', true));
$router->get('/api/commission-rules', [CommissionRuleController::class, 'index'], $can('commission_rules.view'));
$router->get('/api/commission-rules/preview', [CommissionRuleController::class, 'preview'], $can('commission_rules.view'));
$router->get('/api/commission-rules/{id}', [CommissionRuleController::class, 'show'], $can('commission_rules.view'));
$router->post('/api/commission-rules', [CommissionRuleController::class, 'store'], $can('commission_rules.create', true));
$router->put('/api/commission-rules/{id}', [CommissionRuleController::class, 'update'], $can('commission_rules.edit', true));
$router->post('/api/commission-rules/{id}/activate', [CommissionRuleController::class, 'activate'], $can('commission_rules.edit', true));
$router->post('/api/commission-rules/{id}/deactivate', [CommissionRuleController::class, 'deactivate'], $can('commission_rules.edit', true));
$router->delete('/api/commission-rules/{id}', [CommissionRuleController::class, 'destroy'], $can('commission_rules.delete', true));

// ---------------------------------------------------------------- Wallets
// Balances only change through commission events (WalletService) and Super Admin adjustments —
// there is no endpoint that sets a balance. /api/wallet* is the signed-in user's own wallet
// (affiliates only); /api/wallets* is staff (wallets.view; adjustments wallets.adjust; holds wallets.edit).
$router->get('/api/wallet', [WalletController::class, 'mine'], ['auth']);
$router->get('/api/wallet/stats', [WalletController::class, 'mineStats'], ['auth']);
$router->get('/api/wallet/transactions', [WalletController::class, 'mineTransactions'], ['auth']);
$router->get('/api/wallet/{id}', [WalletController::class, 'find'], ['auth']);
$router->get('/api/wallets', [WalletController::class, 'index'], $can('wallets.view'));
$router->get('/api/wallets/stats', [WalletController::class, 'stats'], $can('wallets.view'));
$router->get('/api/wallets/transactions', [WalletController::class, 'transactions'], $can('wallets.view'));
$router->get('/api/wallets/reconciliation', [WalletController::class, 'reconciliation'], $can('wallets.view'));
$router->get('/api/wallets/{id}', [WalletController::class, 'show'], $can('wallets.view'));
$router->get('/api/wallets/{id}/transactions', [WalletController::class, 'walletTransactions'], $can('wallets.view'));
$router->post('/api/wallets/{id}/adjustments', [WalletController::class, 'adjust'], $can('wallets.adjust', true));
$router->post('/api/wallets/{id}/status', [WalletController::class, 'status'], $can('wallets.edit', true));

// ---------------------------------------------------------------- Payouts
// Money only moves through PayoutService (reserve on request, release on reject / cancel / fail,
// lifetime paid on complete). /api/affiliates/me/payouts* is the signed-in affiliate's own;
// /api/payouts* is staff: payouts.view, create (for an affiliate), edit (review), approve
// (approve / reject), process (processing / paid / failed), cancel.
$router->get('/api/affiliates/me/payouts', [PayoutController::class, 'mine'], ['auth']);
$router->post('/api/affiliates/me/payouts', [PayoutController::class, 'request'], ['auth', 'csrf']);
$router->get('/api/affiliates/me/payouts/{id}', [PayoutController::class, 'mineShow'], ['auth']);
$router->post('/api/affiliates/me/payouts/{id}/cancel', [PayoutController::class, 'mineCancel'], ['auth', 'csrf']);
$router->get('/api/payouts', [PayoutController::class, 'index'], $can('payouts.view'));
$router->get('/api/payouts/stats', [PayoutController::class, 'stats'], $can('payouts.view'));
$router->get('/api/payouts/options', [PayoutController::class, 'options'], ['auth']);
$router->post('/api/payouts', [PayoutController::class, 'store'], $can('payouts.create', true));
$router->get('/api/payouts/{id}', [PayoutController::class, 'show'], $can('payouts.view'));
$router->post('/api/payouts/{id}/review', [PayoutController::class, 'review'], $can('payouts.edit', true));
$router->post('/api/payouts/{id}/approve', [PayoutController::class, 'approve'], $can('payouts.approve', true));
$router->post('/api/payouts/{id}/reject', [PayoutController::class, 'reject'], $can('payouts.approve', true));
$router->post('/api/payouts/{id}/cancel', [PayoutController::class, 'cancel'], $can('payouts.cancel', true));
$router->post('/api/payouts/{id}/process', [PayoutController::class, 'process'], $can('payouts.process', true));
$router->post('/api/payouts/{id}/complete', [PayoutController::class, 'complete'], $can('payouts.process', true));
$router->post('/api/payouts/{id}/fail', [PayoutController::class, 'fail'], $can('payouts.process', true));

// ---------------------------------------------------------------- Loyalty & Rewards
// Points only move through LoyaltyService (order / completion / welcome hooks, redemptions,
// adjustments, expiry). /api/me/loyalty* is the signed-in learner's own account; /api/loyalty*
// is staff: loyalty.view, create / edit / delete (rewards, rules, settings), adjust, redemptions.
$router->get('/api/me/loyalty', [LoyaltyController::class, 'mine'], ['auth']);
$router->get('/api/me/loyalty/transactions', [LoyaltyController::class, 'mineTransactions'], ['auth']);
$router->post('/api/me/loyalty/redemptions', [LoyaltyController::class, 'redeem'], ['auth', 'csrf']);
$router->get('/api/me/loyalty/redemptions/{id}', [LoyaltyController::class, 'mineRedemption'], ['auth']);
$router->post('/api/me/loyalty/redemptions/{id}/cancel', [LoyaltyController::class, 'cancelOwn'], ['auth', 'csrf']);
$router->get('/api/loyalty/stats', [LoyaltyController::class, 'stats'], $can('loyalty.view'));
$router->get('/api/loyalty/options', [LoyaltyController::class, 'options'], $can('loyalty.view'));
$router->get('/api/loyalty/reconciliation', [LoyaltyController::class, 'reconciliation'], $can('loyalty.view'));
$router->get('/api/loyalty/members', [LoyaltyController::class, 'members'], $can('loyalty.view'));
$router->get('/api/loyalty/members/{id}', [LoyaltyController::class, 'member'], $can('loyalty.view'));
$router->post('/api/loyalty/members/{id}/adjustments', [LoyaltyController::class, 'adjust'], $can('loyalty.adjust', true));
$router->get('/api/loyalty/transactions', [LoyaltyController::class, 'transactions'], $can('loyalty.view'));
$router->get('/api/loyalty/rules', [LoyaltyController::class, 'rules'], $can('loyalty.view'));
$router->put('/api/loyalty/rules/{key}', [LoyaltyController::class, 'updateRule'], $can('loyalty.edit', true));
$router->get('/api/loyalty/settings', [LoyaltyController::class, 'settings'], $can('loyalty.view'));
$router->put('/api/loyalty/settings', [LoyaltyController::class, 'saveSettings'], $can('loyalty.edit', true));
$router->get('/api/loyalty/rewards', [LoyaltyController::class, 'rewards'], $can('loyalty.view'));
$router->post('/api/loyalty/rewards', [LoyaltyController::class, 'createReward'], $can('loyalty.create', true));
$router->get('/api/loyalty/rewards/{id}', [LoyaltyController::class, 'reward'], $can('loyalty.view'));
$router->put('/api/loyalty/rewards/{id}', [LoyaltyController::class, 'updateReward'], $can('loyalty.edit', true));
$router->post('/api/loyalty/rewards/{id}/status', [LoyaltyController::class, 'rewardStatus'], $can('loyalty.edit', true));
$router->delete('/api/loyalty/rewards/{id}', [LoyaltyController::class, 'deleteReward'], $can('loyalty.delete', true));
$router->get('/api/loyalty/redemptions', [LoyaltyController::class, 'redemptions'], $can('loyalty.view'));
$router->get('/api/loyalty/redemptions/{id}', [LoyaltyController::class, 'redemption'], $can('loyalty.view'));
$router->post('/api/loyalty/redemptions/{id}/approve', [LoyaltyController::class, 'approve'], $can('loyalty.redemptions', true));
$router->post('/api/loyalty/redemptions/{id}/complete', [LoyaltyController::class, 'complete'], $can('loyalty.redemptions', true));
$router->post('/api/loyalty/redemptions/{id}/reject', [LoyaltyController::class, 'reject'], $can('loyalty.redemptions', true));

// ---------------------------------------------------------------- Sales & Sales Agents
// /api/sales/* is the signed-in sales agent's own portal: the service scopes every query to the
// session's user (another agent's record is a 404) and refuses other roles. Orders go through
// OrderService; commissions, wallet and payouts through the shared financial services.
$router->get('/api/sales/meta', [SalesController::class, 'meta'], $can('leads.view'));
$router->get('/api/sales/dashboard', [SalesController::class, 'dashboard'], $can('leads.view'));
$router->get('/api/sales/leads', [SalesController::class, 'leads'], $can('leads.view'));
$router->get('/api/sales/leads/options', [SalesController::class, 'leadOptions'], $can('leads.view'));
$router->post('/api/sales/leads', [SalesController::class, 'createLead'], $can('leads.create', true));
$router->get('/api/sales/leads/{id}', [SalesController::class, 'lead'], $can('leads.view'));
$router->put('/api/sales/leads/{id}', [SalesController::class, 'updateLead'], $can('leads.edit', true));
$router->post('/api/sales/leads/{id}/move', [SalesController::class, 'moveLead'], $can('leads.edit', true));
$router->post('/api/sales/leads/{id}/contact', [SalesController::class, 'logContact'], $can('leads.edit', true));
$router->post('/api/sales/leads/{id}/lost', [SalesController::class, 'markLost'], $can('leads.edit', true));
$router->post('/api/sales/leads/{id}/convert', [SalesController::class, 'convertLead'], $can('orders.create', true));
$router->post('/api/sales/follow-ups', [SalesController::class, 'recordFollowUp'], $can('leads.edit', true));
$router->post('/api/sales/follow-ups/{id}/complete', [SalesController::class, 'completeFollowUp'], $can('leads.edit', true));
$router->get('/api/sales/customers', [SalesController::class, 'customers'], $can('customers.view'));
$router->post('/api/sales/customers', [SalesController::class, 'addCustomer'], $can('customers.create', true));
$router->get('/api/sales/customers/{id}', [SalesController::class, 'customer'], $can('customers.view'));
$router->put('/api/sales/customers/{id}', [SalesController::class, 'updateCustomer'], $can('customers.edit', true));
$router->post('/api/sales/customers/{id}/enroll', [SalesController::class, 'enroll'], $can('enrollments.create', true));
$router->get('/api/sales/orders', [SalesController::class, 'orders'], $can('orders.view'));
$router->get('/api/sales/orders/parties', [SalesController::class, 'orderParties'], $can('orders.create'));
$router->post('/api/sales/orders', [SalesController::class, 'createOrder'], $can('orders.create', true));
$router->get('/api/sales/orders/{id}', [SalesController::class, 'order'], $can('orders.view'));
$router->post('/api/sales/orders/{id}/mark-paid', [SalesController::class, 'markPaid'], $can('orders.create', true));
$router->get('/api/sales/enrollments', [SalesController::class, 'enrollments'], $can('enrollments.view'));
$router->get('/api/sales/enrollments/{id}', [SalesController::class, 'enrollment'], $can('enrollments.view'));
$router->get('/api/sales/performance', [SalesController::class, 'performance'], $can('performance.view'));
$router->get('/api/sales/targets', [SalesController::class, 'targets'], $can('performance.view'));
$router->get('/api/sales/commissions', [SalesController::class, 'commissions'], $can('commissions.view'));
$router->get('/api/sales/commissions/{id}', [SalesController::class, 'commission'], $can('commissions.view'));
$router->get('/api/sales/wallet', [SalesController::class, 'wallet'], $can('commissions.view'));
$router->get('/api/sales/transactions', [SalesController::class, 'transactions'], $can('commissions.view'));
$router->get('/api/sales/transactions/{id}', [SalesController::class, 'transaction'], $can('commissions.view'));
$router->get('/api/sales/payouts', [SalesController::class, 'payouts'], $can('commissions.view'));
$router->post('/api/sales/payouts', [SalesController::class, 'requestPayout'], $can('sales_payouts.request', true));
$router->get('/api/sales/payouts/{id}', [SalesController::class, 'payout'], $can('commissions.view'));
$router->post('/api/sales/payouts/{id}/cancel', [SalesController::class, 'cancelPayout'], $can('sales_payouts.request', true));
$router->get('/api/sales/profile', [SalesController::class, 'profile'], ['auth']);
$router->put('/api/sales/profile', [SalesController::class, 'updateProfile'], ['auth', 'csrf']);
$router->post('/api/sales/profile/sessions/revoke', [SalesController::class, 'revokeSessions'], ['auth', 'csrf']);
// Staff: the roster and team reports (sales_agents.*), assigning leads (leads.assign).
$router->get('/api/sales-agents', [SalesAgentController::class, 'index'], $can('sales_agents.view'));
$router->get('/api/sales-agents/team', [SalesAgentController::class, 'team'], $can('sales_agents.view'));
$router->get('/api/sales-agents/commissions', [SalesAgentController::class, 'commissions'], $can('sales_agents.view'));
$router->get('/api/sales-agents/options', [SalesAgentController::class, 'options'], $can('sales_agents.view'));
$router->post('/api/sales-agents', [SalesAgentController::class, 'store'], $can('sales_agents.create', true));
$router->get('/api/sales-agents/{id}', [SalesAgentController::class, 'show'], $can('sales_agents.view'));
$router->put('/api/sales-agents/{id}', [SalesAgentController::class, 'update'], $can('sales_agents.edit', true));
$router->post('/api/sales-agents/{id}/status', [SalesAgentController::class, 'setStatus'], $can('sales_agents.edit', true));
$router->post('/api/sales-agents/{id}/target', [SalesAgentController::class, 'setTarget'], $can('sales_agents.edit', true));
$router->post('/api/sales-agents/{id}/rate', [SalesAgentController::class, 'setRate'], $can('sales_agents.edit', true));
$router->post('/api/sales-agents/{id}/leads', [SalesAgentController::class, 'addLead'], $can('leads.assign', true));
$router->post('/api/sales-agents/{id}/leads/{leadId}/stage', [SalesAgentController::class, 'setLeadStage'], $can('sales_agents.edit', true));
$router->post('/api/sales-leads/{id}/assign', [SalesAgentController::class, 'assignLead'], $can('leads.assign', true));

// ---------------------------------------------------------------- Reports & Analytics
// Read-only. ReportContext decides access: staff need reports.view (financial_reports.view also
// opens the money reports) plus the module's view permission; sales agents and affiliates get
// their own records only (ownership comes from the session, never the query); learners get none.
// Specific paths come before /api/reports/{type}.
$router->get('/api/reports/options', [ReportController::class, 'options'], ['auth']);
$router->get('/api/reports/overview', [ReportController::class, 'overview'], ['auth']);
$router->get('/api/reports/exports', [ReportController::class, 'exports'], ['auth']);
$router->get('/api/reports/reconciliation', [ReportController::class, 'reconciliation'], $sa('reports.view'));
$router->get('/api/reports/{type}', [ReportController::class, 'show'], ['auth']);
$router->get('/api/reports/{type}/export', [ReportController::class, 'export'], ['auth']);
$router->get('/api/reports/{type}/tables/{table}', [ReportController::class, 'table'], ['auth']);
$router->get('/api/reports/{type}/tables/{table}/export', [ReportController::class, 'exportTable'], ['auth']);
$router->get('/api/analytics', [AnalyticsController::class, 'index'], $can('reports.view'));
$router->get('/api/analytics/options', [AnalyticsController::class, 'options'], $can('reports.view'));
$router->get('/api/analytics/timeseries', [AnalyticsController::class, 'timeseries'], $can('reports.view'));
$router->get('/api/analytics/overview', [AnalyticsController::class, 'overview'], $can('reports.view'));
// The Admin dashboard: any staff account; each widget checks its module's permission.
$router->get('/api/analytics/dashboard', [AnalyticsController::class, 'dashboard'], ['auth']);

// ---------------------------------------------------------------- Notifications & Activity
// Every signed-in user reads and manages only their own notifications (another user's id is a
// 404). Notifications are created by backend events only — there is no create endpoint.
$router->get('/api/notifications', [NotificationController::class, 'index'], ['auth']);
$router->get('/api/notifications/unread-count', [NotificationController::class, 'unreadCount'], ['auth']);
$router->get('/api/notifications/preferences', [NotificationController::class, 'preferences'], ['auth']);
$router->put('/api/notifications/preferences', [NotificationController::class, 'savePreferences'], ['auth', 'csrf']);
$router->post('/api/notifications/read', [NotificationController::class, 'readMany'], ['auth', 'csrf']);
$router->post('/api/notifications/read-all', [NotificationController::class, 'readAll'], ['auth', 'csrf']);
$router->post('/api/notifications/delete', [NotificationController::class, 'destroyMany'], ['auth', 'csrf']);
$router->post('/api/notifications/restore', [NotificationController::class, 'restore'], ['auth', 'csrf']);
$router->get('/api/notifications/{id}', [NotificationController::class, 'show'], ['auth']);
$router->post('/api/notifications/{id}/read', [NotificationController::class, 'read'], ['auth', 'csrf']);
$router->delete('/api/notifications/{id}', [NotificationController::class, 'destroy'], ['auth', 'csrf']);
// The audit trail as a feed: staff by module permission, everyone else their own actions.
$router->get('/api/activity', [NotificationController::class, 'activity'], ['auth']);

// ---------------------------------------------------------------- Learner portal
// The signed-in learner's own data (from the session — another learner's course is a 404).
// Course content is the course syllabus; a learner marks modules as studied (active enrollments).
$router->get('/api/learner/dashboard', [LearnerController::class, 'dashboard'], ['auth']);
$router->get('/api/learner/courses', [LearnerController::class, 'courses'], ['auth']);
$router->get('/api/learner/courses/{code}', [LearnerController::class, 'course'], ['auth']);
$router->get('/api/learner/courses/{code}/launch', [LearnerController::class, 'launch'], ['auth']);
$router->get('/api/learner/enrollments', [LearnerController::class, 'enrollments'], ['auth']);
$router->get('/api/learner/orders', [LearnerController::class, 'orders'], ['auth']);
$router->get('/api/learner/certificates', [LearnerController::class, 'certificates'], ['auth']);
$router->get('/api/learner/activity', [LearnerController::class, 'activity'], ['auth']);
$router->get('/api/learner/referral', [LearnerController::class, 'referral'], ['auth']);

// ---------------------------------------------------------------- Help & Support
// Help settings for the signed-in portal; own requests (learner / affiliate / sales agent / Admin —
// ownership from the session); the staff inbox (support.view, replies support.edit — checked in
// SupportService, which also limits Admins to non-Admin requests).
$router->get('/api/help', [SupportController::class, 'meta'], ['auth']);
$router->get('/api/support/requests', [SupportController::class, 'mine'], ['auth']);
$router->post('/api/support/requests', [SupportController::class, 'create'], ['auth', 'csrf']);
$router->get('/api/support/requests/{id}', [SupportController::class, 'show'], ['auth']);
$router->post('/api/support/requests/{id}/messages', [SupportController::class, 'followUp'], ['auth', 'csrf']);
$router->post('/api/support/requests/{id}/resolve', [SupportController::class, 'resolve'], ['auth', 'csrf']);
$router->post('/api/support/messages/{id}/attachments', [SupportController::class, 'attach'], ['auth', 'csrf']);
$router->get('/api/support/attachments/{id}', [SupportController::class, 'download'], ['auth']);
$router->get('/api/support/inbox', [SupportController::class, 'inbox'], $can('support.view'));
$router->get('/api/support/inbox/{id}', [SupportController::class, 'inboxShow'], $can('support.view'));
$router->post('/api/support/inbox/{id}/reply', [SupportController::class, 'reply'], $can('support.edit', true));
$router->post('/api/support/inbox/{id}/notes', [SupportController::class, 'note'], $can('support.edit', true));
$router->post('/api/support/inbox/{id}/status', [SupportController::class, 'status'], $can('support.edit', true));
$router->get('/api/learner/profile', [LearnerController::class, 'profile'], ['auth']);
$router->put('/api/learner/profile', [LearnerController::class, 'updateProfile'], ['auth', 'csrf']);
$router->put('/api/learner/profile/photo', [LearnerController::class, 'photo'], ['auth', 'csrf']);

// ---------------------------------------------------------------- External LMS integration
// Learning (content, progress, completion) lives in the external LMS. Connection settings and the
// connection test: Super Admin only (the API key is stored encrypted and never returned). Course
// mapping / sync: courses permissions. Enrollment sync status and retries: enrollments permissions.
$router->get('/api/lms/settings', [LmsController::class, 'settings'], ['auth:super_admin']);
$router->put('/api/lms/settings', [LmsController::class, 'saveSettings'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/test-connection', [LmsController::class, 'testConnection'], ['auth:super_admin', 'csrf']);
$router->get('/api/lms/overview', [LmsController::class, 'overview'], $can('courses.view'));
$router->get('/api/lms/courses', [LmsController::class, 'courses'], $can('courses.view'));
$router->post('/api/lms/courses/sync', [LmsController::class, 'syncCourses'], $can('courses.edit', true));
$router->get('/api/lms/mappings', [LmsController::class, 'mappings'], $can('courses.view'));
$router->put('/api/lms/courses/{course}/mapping', [LmsController::class, 'map'], $can('courses.edit', true));
$router->delete('/api/lms/courses/{course}/mapping', [LmsController::class, 'unmap'], $can('courses.edit', true));
$router->get('/api/lms/enrollments', [LmsController::class, 'enrollments'], $can('enrollments.view'));
$router->post('/api/lms/enrollments/sync', [LmsController::class, 'syncEnrollments'], $can('enrollments.edit', true));
$router->post('/api/lms/enrollments/{id}/retry', [LmsController::class, 'retry'], $can('enrollments.edit', true));
$router->get('/api/lms/log', [LmsController::class, 'log'], $can('enrollments.view'));
// Moodle integration foundation (Stage L1): Super Admin only; tokens are write-only; every capability starts OFF and
// nothing is sent to Moodle unless LMS_INTEGRATION_ALLOWED=true.
$router->get('/api/lms/moodle', [MoodleController::class, 'show'], ['auth:super_admin']);
$router->put('/api/lms/moodle/connection', [MoodleController::class, 'saveConnection'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/test', [MoodleController::class, 'test'], ['auth:super_admin', 'csrf']);
$router->put('/api/lms/moodle/capabilities/{capability}', [MoodleController::class, 'saveCapability'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/capabilities/{capability}/test', [MoodleController::class, 'testCapability'], ['auth:super_admin', 'csrf']);
// Stage L3 — Moodle Analytics: read-only aggregate reporting (PHASE_L3_IMPLEMENTATION_REPORT.md). Super Admin only.
$router->get('/api/lms/moodle/reporting', [MoodleController::class, 'reporting'], ['auth:super_admin']);
$router->put('/api/lms/moodle/reporting/reports', [MoodleController::class, 'saveReporting'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/reporting/sync', [MoodleController::class, 'syncReporting'], ['auth:super_admin', 'csrf']);
// Stage L4 — Moodle courses: catalogue, course mapping and read-only enrolment inspection (PHASE_L4_IMPLEMENTATION_REPORT.md).
// Super Admin only; Sales Agents and staff get 403. Nothing here enrols, unenrols or changes a Moodle enrolment.
$router->get('/api/lms/moodle/courses', [MoodleController::class, 'courses'], ['auth:super_admin']);
$router->get('/api/lms/moodle/courses/catalogue', [MoodleController::class, 'catalogue'], ['auth:super_admin']);
$router->post('/api/lms/moodle/courses/catalogue/refresh', [MoodleController::class, 'refreshCatalogue'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/courses/catalogue/lookup', [MoodleController::class, 'lookupCourse'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/courses/mappings', [MoodleController::class, 'createMapping'], ['auth:super_admin', 'csrf']);
$router->put('/api/lms/moodle/courses/mappings/{id}', [MoodleController::class, 'updateMapping'], ['auth:super_admin', 'csrf']);
$router->put('/api/lms/moodle/courses/inspection', [MoodleController::class, 'saveInspection'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/courses/inspect', [MoodleController::class, 'inspect'], ['auth:super_admin', 'csrf']);
// Stage L5 — controlled Moodle enrolment execution (PHASE_L5_IMPLEMENTATION_REPORT.md). Super Admin only; Sales Agents
// and staff get 403. Nothing is sent to Moodle's enrol function unless LMS_ENROLMENT_EXECUTION_ALLOWED=true (off by
// default) and every pre-enrolment check passes; existing Moodle enrolments and accounts are never changed.
$router->get('/api/lms/moodle/enrolments', [MoodleController::class, 'enrolments'], ['auth:super_admin']);
$router->put('/api/lms/moodle/enrolments/settings', [MoodleController::class, 'saveEnrolmentSettings'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/enrolments', [MoodleController::class, 'prepareEnrolment'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/enrolments/{id}/validate', [MoodleController::class, 'validateEnrolment'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/enrolments/{id}/execute', [MoodleController::class, 'executeEnrolment'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/enrolments/{id}/reconcile', [MoodleController::class, 'reconcileEnrolment'], ['auth:super_admin', 'csrf']);
// Stage L6 — Moodle completion tracking & learner progress (PHASE_L6_IMPLEMENTATION_REPORT.md). Super Admin only; Sales
// Agents and staff get 403. Read-only towards Moodle (manual sync); learner links and retention are platform settings.
$router->get('/api/lms/moodle/progress', [MoodleController::class, 'progress'], ['auth:super_admin']);
$router->post('/api/lms/moodle/progress/sync', [MoodleController::class, 'syncProgress'], ['auth:super_admin', 'csrf']);
$router->put('/api/lms/moodle/progress/settings', [MoodleController::class, 'saveProgressSettings'], ['auth:super_admin', 'csrf']);
$router->post('/api/lms/moodle/progress/links', [MoodleController::class, 'createProgressLink'], ['auth:super_admin', 'csrf']);
$router->delete('/api/lms/moodle/progress/links/{id}', [MoodleController::class, 'deleteProgressLink'], ['auth:super_admin', 'csrf']);
// Stage L7: Moodle integration status and operational readiness (read-only; never contacts Moodle).
$router->get('/api/lms/moodle/status', [MoodleController::class, 'status'], ['auth:super_admin']);
// ---------------------------------------------------------------- Transactions
// Read-only view over payments, refunds, commissions, payouts, wallet adjustments and loyalty
// points. Scope comes from the session (TransactionService::scope): staff by the financial
// permissions they hold, learners their own payments, affiliates / sales agents their own wallet.
$router->get('/api/transactions', [TransactionController::class, 'index'], ['auth']);
$router->get('/api/transactions/stats', [TransactionController::class, 'stats'], ['auth']);
$router->get('/api/transactions/export', [TransactionController::class, 'export'], ['auth']);
$router->get('/api/transactions/{id}', [TransactionController::class, 'show'], ['auth']);

// ---------------------------------------------------------------- Roles & permissions
$router->get('/api/roles', [RoleController::class, 'index'], $sa('roles.view'));
$router->get('/api/roles/{id}', [RoleController::class, 'show'], $sa('roles.view'));
$router->get('/api/roles/{id}/permissions', [RoleController::class, 'permissions'], $sa('roles.view'));
$router->put('/api/roles/{id}/permissions', [RoleController::class, 'updatePermissions'], $sa('roles.edit', true));
// Stage 1.3.4: one permission at a time, the role's change history, and the central permission catalogue.
$router->post('/api/roles/{id}/permissions/{permission}', [RoleController::class, 'grant'], $sa('roles.edit', true));
$router->delete('/api/roles/{id}/permissions/{permission}', [RoleController::class, 'revoke'], $sa('roles.edit', true));
$router->get('/api/roles/{id}/history', [RoleController::class, 'history'], $sa('roles.view'));
$router->get('/api/permissions', [RoleController::class, 'allPermissions'], $sa('roles.view'));
$router->get('/api/permissions/catalogue', [RoleController::class, 'catalogue'], $sa('roles.view'));

// ---------------------------------------------------------------- Website enquiries (Stage 1.3.8)
// Public intake: no sign-in and no CSRF (no session is used); off unless PUBLIC_ENQUIRIES_ENABLED. Protected by
// Turnstile, a honeypot, rate limits, a body-size cap and validation (App\Services\Enquiries\EnquiryIntakeService).
$router->post('/api/public/enquiries', [PublicEnquiryController::class, 'store']);
// Stage 1.3.10: public, read-only form settings for the website (accepting yes/no; the Turnstile SITE key, widget
// action and privacy-notice version only while accepting). No stored data, no secret. See PHASE_1_3_10 report.
$router->get('/api/public/enquiries/config', [PublicEnquiryController::class, 'config']);
// The central enquiry inbox: Super Admin only (enquiries.* have no portal scope, so no other role can hold them).
$router->get('/api/enquiries', [EnquiryController::class, 'index'], $sa('enquiries.view'));
// Stage 1.3.9: eligible sales agents for assignment. Registered before /{id}, which would otherwise match "agents".
$router->get('/api/enquiries/agents', [EnquiryController::class, 'agents'], $sa('enquiries.assign'));
// Stage 1.3.12: the website course catalogue and its links to existing platform courses (no course is pre-linked or
// invented). The course reference goes in the body: references contain ":" and route parameters are not decoded.
$router->get('/api/enquiries/courses', [EnquiryController::class, 'courses'], $sa('enquiries.view'));
$router->put('/api/enquiries/courses', [EnquiryController::class, 'mapCourse'], $sa('enquiries.edit', true));
$router->get('/api/enquiries/{id}',[EnquiryController::class, 'show'], $sa('enquiries.view'));
$router->post('/api/enquiries/{id}/assign', [EnquiryController::class, 'assign'], $sa('enquiries.assign', true));
$router->post('/api/enquiries/{id}/status', [EnquiryController::class, 'status'], $sa('enquiries.edit', true));
