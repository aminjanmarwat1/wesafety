<?php

declare(strict_types=1);

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\Env;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Str;
use App\Services\CommissionService;
use App\Services\LoyaltyService;
use App\Services\NotificationService;
use App\Services\PermissionCatalogue;
use App\Services\SalesAgentService;
use App\Services\WalletService;

// Stage 1.3.4: the permission catalogue is plain PHP with no dependencies. Load it directly when this file
// runs without the app's autoloader (tests/production-seeder.test.php requires the seeder on its own).
if (!class_exists(PermissionCatalogue::class)) {
    require_once dirname(__DIR__, 2) . '/app/Services/PermissionCatalogue.php';
}

/**
 * Reference data (roles, permissions, departments) is always seeded and kept in sync.
 * Accounts: the primary Super Admin always; demo accounts, the sample team, the sample course
 * catalogue and all demo activity only outside production. Safe to run more than once.
 */
final class DatabaseSeeder
{
    /** slug => [name, description, is_protected, is_assignable (Team), portal] */
    private const ROLES = [
        'super_admin' => ['Super Admin', 'Full access to every module. A separate, protected account.', 1, 0, 'super_admin'],
        'admin' => ['Admin / Manager', 'Runs day-to-day operations across the platform.', 0, 1, 'admin'],
        'sales_agent' => ['Sales Agent', 'Works leads and customers, and places orders.', 0, 1, 'sales_agent'],
        'affiliate' => ['Affiliate', 'Partner who refers learners through referral links.', 0, 0, 'affiliate'],
        'student' => ['Student / Learner', 'Learner enrolled in courses.', 0, 0, 'student'],
        'support' => ['Support', 'Helps learners with accounts, orders and enrollments.', 0, 1, 'staff'],
        'finance' => ['Finance', 'Handles commissions, wallets, payouts and reporting.', 0, 1, 'staff'],
        'marketing' => ['Marketing', 'Manages affiliates, referrals and campaigns.', 0, 1, 'staff'],
    ];

    // Permissions, their labels, scope and first-time role defaults: App\Services\PermissionCatalogue (Stage 1.3.4).

    private const DEPARTMENTS = [
        'management' => 'Management', 'sales' => 'Sales', 'support' => 'Customer Support',
        'finance' => 'Finance', 'marketing' => 'Marketing', 'operations' => 'Operations',
    ];

    /** [name, role, department slug, job title, status, joined days ago, last login hours ago|null, phone] */
    private const TEAM = [
        ['Ahmed Khan', 'admin', 'management', 'Admin Manager', 'active', 610, 1.5, '+92 300 1112233'],
        ['Sara Ali', 'admin', 'sales', 'Sales Manager', 'active', 540, 3, '+92 321 4455667'],
        ['Usman Shah', 'sales_agent', 'sales', 'Sales Agent', 'active', 402, 6, '+92 333 2211009'],
        ['Hina Malik', 'support', 'support', 'Support Specialist', 'active', 388, 0.4, '+92 345 7788990'],
        ['Bilal Ahmed', 'finance', 'finance', 'Finance Officer', 'active', 365, 20, '+92 301 5566778'],
        ['Ayesha Noor', 'marketing', 'marketing', 'Marketing Lead', 'active', 344, 9, '+92 322 9988776'],
        ['Fahad Iqbal', 'sales_agent', 'sales', 'Senior Sales Agent', 'active', 330, 30, '+92 300 6677889'],
        ['Mariam Siddiqui', 'support', 'support', 'Support Lead', 'active', 301, 2, '+92 334 1234098'],
        ['Hamza Raza', 'sales_agent', 'sales', 'Sales Agent', 'inactive', 290, 1100, '+92 312 7654321'],
        ['Zainab Qureshi', 'finance', 'finance', 'Accounts Executive', 'active', 276, 50, '+92 300 2345678'],
        ['Omar Farooq', 'admin', 'operations', 'Operations Manager', 'active', 255, 12, '+92 321 8765432'],
        ['Sana Javed', 'marketing', 'marketing', 'Content Specialist', 'active', 240, 70, '+92 333 3456789'],
        ['Kashif Mehmood', 'sales_agent', 'sales', 'Sales Agent', 'active', 221, 4, '+92 345 2223344'],
        ['Nimra Aslam', 'support', 'support', 'Support Specialist', 'inactive', 205, 2400, '+92 301 9090901'],
        ['Imran Haider', 'finance', 'finance', 'Payouts Analyst', 'active', 188, 26, '+92 322 1010102'],
        ['Rabia Tariq', 'marketing', 'marketing', 'Affiliate Manager', 'active', 172, 8, '+92 334 5656565'],
        ['Danish Akhtar', 'sales_agent', 'sales', 'Sales Agent', 'active', 150, 15, '+92 312 3434343'],
        ['Mehwish Abbas', 'admin', 'management', 'Training Coordinator', 'active', 133, 5, '+92 300 7878787'],
        ['Waqas Butt', 'support', 'support', 'Support Specialist', 'active', 98, 40, '+92 321 1213141'],
        ['Iqra Hussain', 'sales_agent', 'sales', 'Sales Agent', 'pending', 6, null, '+92 333 5161718'],
        ['Shoaib Anwar', 'finance', 'finance', 'Finance Intern', 'pending', 3, null, '+92 345 9192021'],
        ['Laiba Kamran', 'marketing', 'marketing', 'Social Media Executive', 'pending', 2, null, '+92 301 2223242'],
        ['Asad Mirza', 'sales_agent', 'sales', 'Sales Agent', 'inactive', 420, 3300, '+92 322 2526272'],
        ['Hira Saleem', 'support', 'support', 'Support Specialist', 'active', 61, 1, '+92 334 2829303'],
    ];

    /**
     * Demo accounts, the sample catalogue, demo activity and the default development credential are
     * for local development and automated tests only. Every other environment (production, staging, an
     * unset or unknown APP_ENV) initializes like production: reference data and the owner account.
     */
    public static function demoAllowed(): bool
    {
        return in_array(Config::get('app.env', 'production'), ['local', 'testing'], true);
    }

    public function run(): void
    {
        // Fail before writing any reference records if production bootstrap credentials are missing.
        if (!self::demoAllowed()) {
            $email = trim((string) Env::get('SEED_SUPER_ADMIN_EMAIL', ''));
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                throw new RuntimeException('Set a valid SEED_SUPER_ADMIN_EMAIL for production initialization.');
            }
            $password = (string) Env::get('SEED_SUPER_ADMIN_PASSWORD', '');
            if (strlen($password) < 12) {
                throw new RuntimeException('Set SEED_SUPER_ADMIN_PASSWORD to a unique password of at least 12 characters.');
            }
        }
        // Seeding and back-fills replay past events: they never notify anyone.
        NotificationService::muted(fn () => $this->seed());
        echo "Seeding complete\n";
    }

    private function seed(): void
    {
        DB::transaction(function (): void {
            $this->roles();
            $this->permissions();
            $this->applicationDefaults();
            $this->departments();
            $superAdminId = $this->superAdmin();
            // Production-style initialization is reference data + the owner account only. Never run
            // operational backfills (commissions, wallets, loyalty or student updates) here.
            if (!self::demoAllowed()) {
                return;
            }
            // The sample catalogue (categories, instructors, courses) is development data too:
            // a live platform starts empty and staff add the real catalogue in Courses.
            $this->courses();
            // Demo affiliate traffic only goes into a database that is getting the demo students
            // for the first time (a fresh/test database) — never into an existing one.
            $freshDemo = !DB::value("SELECT 1 FROM students WHERE student_code = 'STU-10300'");
            $this->demoAccounts($superAdminId);
            $this->team($superAdminId);
            if ($freshDemo) {
                $this->demoAffiliates($superAdminId);
            }
            $this->studentModule($superAdminId);
            if ($freshDemo) {
                $this->demoReferralTraffic();
                $this->demoCommissionRules($superAdminId);
                $this->demoLoyaltyRewards($superAdminId);
            }
            // Every sales agent user has a profile (agent code; default rate; no targets or money).
            $profiles = SalesAgentService::ensureProfiles();
            echo "  sales agent profiles: {$profiles} created\n";
            // Commissions for paid, attributed orders that don't have one yet (idempotent backfill).
            $created = CommissionService::syncAll(Request::capture());
            echo "  commissions: {$created} created\n";
            // One wallet per affiliate, and available commissions credited to it (idempotent backfill).
            $wallets = WalletService::syncAll(Request::capture());
            echo "  wallets: {$wallets['created']} opened, {$wallets['transactions']} ledger entries\n";
            // One loyalty account per student login; tiers from lifetime points (awards nothing).
            $tiers = LoyaltyService::syncAll();
            echo '  loyalty accounts: ' . DB::value('SELECT COUNT(*) FROM loyalty_accounts') . " ($tiers tier(s) corrected)\n";
            // Students created before migration 003 only had full_name.
            DB::query(
                "UPDATE students SET first_name = SUBSTRING_INDEX(full_name, ' ', 1),
                        last_name = TRIM(SUBSTRING(full_name, LENGTH(SUBSTRING_INDEX(full_name, ' ', 1)) + 1))
                  WHERE first_name = ''",
            );
        });
    }

    private function roles(): void
    {
        foreach (self::ROLES as $slug => [$name, $description, $protected, $assignable, $portal]) {
            DB::query(
                'INSERT INTO roles (name, slug, description, is_system_role, is_protected, is_assignable, portal)
                 VALUES (?, ?, ?, 1, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), is_system_role = 1,
                    is_protected = VALUES(is_protected), is_assignable = VALUES(is_assignable), portal = VALUES(portal)',
                [$name, $slug, $description, $protected, $assignable, $portal],
            );
        }
        echo '  roles: ' . count(self::ROLES) . "\n";
    }

    private function permissions(): void
    {
        $roleId = static fn (string $slug): int => (int) DB::value('SELECT id FROM roles WHERE slug = ?', [$slug]);
        $permId = static fn (string $name): int => (int) DB::value('SELECT id FROM permissions WHERE name = ?', [$name]);

        // Every permission of the catalogue. A permission created for the first time here is granted to the
        // roles it lists (existing databases get it on --seed too).
        $n = 0;
        $newGrants = [];
        foreach (PermissionCatalogue::all() as $name => $p) {
            if ($p['initialRoles'] && !DB::value('SELECT 1 FROM permissions WHERE name = ?', [$name])) {
                $newGrants[$name] = $p['initialRoles'];
            }
            DB::query(
                'INSERT INTO permissions (module, action, name, description) VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE description = VALUES(description)',
                [$p['module'], $p['action'], $name, $p['description']],
            );
            $n++;
        }

        // Super Admin: every permission, always.
        DB::query(
            'INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions',
            [$roleId('super_admin')],
        );
        // Other roles: defaults only the first time, so later edits from the UI are kept.
        foreach (PermissionCatalogue::defaultSpecs() as $role => $grants) {
            $rid = $roleId($role);
            if ((int) DB::value('SELECT COUNT(*) FROM role_permissions WHERE role_id = ?', [$rid]) > 0) {
                continue;
            }
            $map = ['v' => 'view', 'c' => 'create', 'e' => 'edit', 'd' => 'delete'];
            foreach ($grants as $module => $spec) {
                foreach (str_split($spec) as $ch) {
                    DB::query('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [$rid, $permId("{$module}.{$map[$ch]}")]);
                }
            }
        }
        // Newly added permissions go to their default roles once (after the defaults, so a fresh database
        // still gets every role's full default set).
        foreach ($newGrants as $name => $grantTo) {
            foreach ($grantTo as $role) {
                DB::query('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [$roleId($role), $permId($name)]);
            }
        }
        echo "  permissions: {$n}\n";
    }

    /**
     * Stage 1.3.3: the application each role opens by default (role_applications), the same rows as
     * migration 029. On a fresh database the migrations run before the roles exist, so they are added here.
     * Only for roles without any default yet, so changes made later are kept (as for permissions).
     */
    private function applicationDefaults(): void
    {
        if (!DB::value("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'role_applications'")) {
            return;
        }
        $defaults = ['super_admin' => 'wesafety', 'admin' => 'admin', 'support' => 'admin', 'finance' => 'admin',
            'marketing' => 'admin', 'sales_agent' => 'sales_agent', 'affiliate' => 'affiliate', 'student' => 'learner'];
        $n = 0;
        foreach ($defaults as $role => $app) {
            $roleId = (int) DB::value('SELECT id FROM roles WHERE slug = ?', [$role]);
            if (!$roleId || DB::value('SELECT 1 FROM role_applications WHERE role_id = ?', [$roleId])) {
                continue;
            }
            DB::query('INSERT IGNORE INTO role_applications (role_id, application_id) SELECT ?, id FROM applications WHERE slug = ?', [$roleId, $app]);
            $n++;
        }
        echo "  application defaults: {$n}\n";
    }

    private function departments(): void
    {
        foreach (self::DEPARTMENTS as $slug => $name) {
            DB::query(
                'INSERT INTO departments (name, slug) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)',
                [$name, $slug],
            );
        }
        echo '  departments: ' . count(self::DEPARTMENTS) . "\n";
    }

    private function superAdmin(): int
    {
        $email = mb_strtolower(Env::get('SEED_SUPER_ADMIN_EMAIL', 'admin@tstpartner.com') ?? '');
        $existing = DB::value('SELECT id FROM users WHERE email = ?', [$email]);
        if ($existing) {
            DB::query('UPDATE users SET is_protected = 1 WHERE id = ?', [(int) $existing]);
            return (int) $existing;
        }
        $password = Env::get('SEED_SUPER_ADMIN_PASSWORD');
        if (!$password) {
            if (!self::demoAllowed()) {
                throw new RuntimeException('Set SEED_SUPER_ADMIN_PASSWORD in api/.env to create the Super Admin outside local development and tests.');
            }
            $password = 'Admin@123'; // local development / automated test credential only
        }
        $id = $this->user([
            'name' => 'TST Super Admin',
            'email' => $email,
            'username' => 'superadmin',
            'password' => $password,
            'role' => 'super_admin',
            'department' => 'management',
            'job_title' => 'Platform Owner',
            'protected' => 1,
        ]);
        echo "  super admin: {$email}\n";
        return $id;
    }

    private function demoAccounts(int $by): void
    {
        $accounts = [
            ['name' => 'Nadia Hussain', 'email' => 'manager@tstpartner.com', 'username' => 'nadia.manager', 'password' => 'Manager@123',
                'role' => 'admin', 'department' => 'management', 'job_title' => 'Platform Manager', 'phone' => '+92 300 4567812'],
            ['name' => 'Ali Raza', 'email' => 'sales@example.com', 'username' => 'ali_raza', 'password' => 'Sales@123',
                'role' => 'sales_agent', 'department' => 'sales', 'job_title' => 'Sales Agent', 'phone' => '+92 321 7654320',
                'employee_code' => 'AGT-2001', 'city' => 'Lahore'],
            ['name' => 'Kamran Ali', 'email' => 'affiliate@tstpartner.com', 'username' => 'kamran31', 'password' => 'Affiliate@123',
                'role' => 'affiliate', 'phone' => '+92 333 9876543', 'city' => 'Karachi',
                'affiliate' => ['KAMRAN31', 'Active Partner', 'active']],
            ['name' => 'Saad Rehman', 'email' => 'pending@tstpartner.com', 'username' => 'saad_pending', 'password' => 'Affiliate@123',
                'role' => 'affiliate', 'status' => 'pending', 'phone' => '+92 300 1239876',
                'affiliate' => ['SAAD26', null, 'pending']],
            ['name' => 'Muhammad Hassan', 'email' => 'student@example.com', 'username' => 'm_hassan', 'password' => 'Student@123',
                'role' => 'student', 'phone' => '+92 300 5550101', 'city' => 'Lahore',
                'student' => 'STU-10482'],
        ];
        foreach ($accounts as $a) {
            if (DB::value('SELECT id FROM users WHERE email = ?', [$a['email']])) {
                continue;
            }
            $id = $this->user($a + ['created_by' => $by]);
            if (isset($a['affiliate'])) {
                [$code, $tier, $status] = $a['affiliate'];
                DB::query(
                    'INSERT INTO affiliates (user_id, partner_code, tier, commission_rate, status, approved_at, approved_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [$id, $code, $tier, $status === 'active' ? 10 : null, $status, $status === 'active' ? DB::now() : null, $status === 'active' ? $by : null],
                );
                // Its wallet is opened by WalletService::syncAll() at the end of the run.
            }
            if (isset($a['student'])) {
                DB::query(
                    'INSERT INTO students (user_id, student_code, full_name, email, phone, city, country) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [$id, $a['student'], $a['name'], $a['email'], $a['phone'], $a['city'] ?? null, 'Pakistan'],
                );
                LoyaltyService::openAccount($id);
            }
            // Sales agents get wallets with the Sales module (not part of Wallet Management yet).
        }
        echo '  demo accounts: ' . count($accounts) . "\n";
    }

    private function team(int $by): void
    {
        $password = Env::get('SEED_TEAM_PASSWORD') ?: Str::temporaryPassword();
        $hash = password_hash($password, PASSWORD_DEFAULT);
        $now = time();
        $added = 0;
        foreach (self::TEAM as $i => [$name, $role, $dept, $title, $status, $joinedDays, $loginHours, $phone]) {
            $slug = strtolower((string) preg_replace('/[^a-z]+/i', '.', $name));
            $email = "{$slug}@tstpartner.com";
            if (DB::value('SELECT id FROM users WHERE email = ?', [$email])) {
                continue;
            }
            $created = gmdate('Y-m-d H:i:s', (int) ($now - $joinedDays * 86400 - ($i % 7) * 3600));
            $login = $loginHours === null ? null : gmdate('Y-m-d H:i:s', (int) ($now - $loginHours * 3600));
            $activity = $login ? gmdate('Y-m-d H:i:s', strtotime($login . ' UTC') + 25 * 60) : null;
            $id = $this->user([
                'name' => $name,
                'email' => $email,
                'username' => preg_replace('/\./', '_', $slug, 1),
                'password_hash' => $hash,
                'role' => $role,
                'department' => $dept,
                'job_title' => $title,
                'status' => $status,
                'phone' => $phone,
                'created_by' => $by,
                'created_at' => $created,
                'last_login_at' => $login,
                'last_activity_at' => $activity,
                'must_change_password' => $login ? 0 : 1,
            ]);
            $roleName = self::ROLES[$role][0];
            DB::query(
                "INSERT INTO user_activity_logs (user_id, action, module, description, target_type, target_id, metadata, created_at)
                 VALUES (?, 'team.member_created', 'team', ?, 'user', ?, ?, ?)",
                [$by, "Created {$name} as {$roleName}", $id, json_encode(['role' => $role, 'seeded' => true]), $created],
            );
            if ($login) {
                DB::query(
                    "INSERT INTO user_activity_logs (user_id, action, module, description, metadata, created_at)
                     VALUES (?, 'auth.login', 'auth', 'Signed in · Chrome on Windows', ?, ?)",
                    [$id, json_encode(['portal' => 'common', 'device' => 'Chrome on Windows', 'seeded' => true]), $login],
                );
            }
            if ($status === 'inactive') {
                $off = gmdate('Y-m-d H:i:s', strtotime(($login ?? $created) . ' UTC') + 86400);
                DB::query(
                    "INSERT INTO user_activity_logs (user_id, action, module, description, target_type, target_id, created_at)
                     VALUES (?, 'team.member_deactivated', 'team', ?, 'user', ?, ?)",
                    [$by, "Deactivated {$name}", $id, $off],
                );
            }
            $added++;
        }
        echo "  team members: {$added} added" . ($added && !Env::get('SEED_TEAM_PASSWORD') ? " (random password: {$password})" : '') . "\n";
    }

    /** slug => [name, colour, description] */
    private const COURSE_CATEGORIES = [
        'health-safety' => ['Health & Safety', 'emerald', 'NEBOSH, IOSH and OTHM occupational health and safety qualifications.'],
        'environment-quality' => ['Environment & Quality', 'cyan', 'ISO management systems, auditing and sustainability.'],
        'first-aid-emergency' => ['First Aid & Emergency', 'rose', 'First aid, fire safety and emergency response.'],
        'technology' => ['Technology', 'blue', 'Software development, data and cloud skills.'],
        'design-marketing' => ['Design & Marketing', 'violet', 'Graphic design, UX and digital marketing.'],
        'business-management' => ['Business & Management', 'amber', 'Analytics, office productivity and leadership.'],
    ];

    /** email => [name, title, bio] */
    private const INSTRUCTORS = [
        'farah.naz@tstpartner.com' => ['Dr. Farah Naz', 'CMIOSH, NEBOSH Diploma', '15 years leading HSE programmes in oil & gas and manufacturing.'],
        'asad.rehman@tstpartner.com' => ['Engr. Asad Rehman', 'IOSH Approved Trainer', 'Safety engineer and ISO 45001 lead auditor.'],
        'saima.qadir@tstpartner.com' => ['Saima Qadir', 'Environmental Consultant', 'ISO 14001 specialist and certified first aid instructor.'],
        'javed.iqbal@tstpartner.com' => ['Capt. (R) Javed Iqbal', 'Fire & Emergency Specialist', 'Former armed forces fire officer, now training industrial response teams.'],
        'usama.siddiqui@tstpartner.com' => ['Usama Siddiqui', 'Senior Full Stack Engineer', 'Builds production web apps with React and Node.js.'],
        'hina.baig@tstpartner.com' => ['Hina Baig', 'Data Scientist', 'Teaches Python, analytics and machine learning for business.'],
        'zeeshan.ali@tstpartner.com' => ['Zeeshan Ali', 'Design Lead', 'Brand and product designer for startups across the region.'],
    ];

    /** Catalogue copy per category, used for the seeded courses' descriptions. */
    private const CATEGORY_COPY = [
        'health-safety' => 'A recognised qualification covering how to identify hazards, assess risk and put effective controls in place, with a practical assessment based on a real workplace.',
        'environment-quality' => 'Learn the requirements of the standard, how to implement a management system and how to plan and lead audits against it.',
        'first-aid-emergency' => 'Hands-on training for workplace emergencies, with practical scenarios and assessment by a qualified instructor.',
        'technology' => 'Project-based learning with weekly assignments, code reviews and a capstone project for your portfolio.',
        'design-marketing' => 'Practical, portfolio-driven lessons with feedback on real briefs from industry mentors.',
        'business-management' => 'Short, practical sessions focused on everyday business tasks and reporting.',
    ];

    /**
     * code => [title, short title, category, instructor email, price, sale price, status, level,
     *          delivery mode, weeks, hours, awarding body, featured, cover]
     */
    private const COURSES = [
        'nebosh-igc' => ['NEBOSH International General Certificate', 'NEBOSH IGC', 'health-safety', 'farah.naz@tstpartner.com', 185000, null, 'active', 'intermediate', 'blended', 10, 120, 'NEBOSH', 1, 'emerald'],
        'iosh-ms' => ['IOSH Managing Safely', 'IOSH MS', 'health-safety', 'asad.rehman@tstpartner.com', 42000, null, 'active', 'beginner', 'online', 2, 24, 'IOSH', 0, 'emerald'],
        'othm-l6' => ['OTHM Level 6 Diploma in OHS', 'OTHM L6', 'health-safety', 'farah.naz@tstpartner.com', 240000, null, 'active', 'advanced', 'online', 36, 480, 'OTHM', 0, 'slate'],
        'fullstack' => ['Full Stack Web Development', 'Full Stack', 'technology', 'usama.siddiqui@tstpartner.com', 95000, 85000, 'active', 'intermediate', 'blended', 24, 260, 'TST Partner', 1, 'blue'],
        'python-ds' => ['Python for Data Science & AI', 'Python DS', 'technology', 'hina.baig@tstpartner.com', 78000, null, 'active', 'intermediate', 'online', 16, 160, 'TST Partner', 0, 'blue'],
        'graphic-design' => ['Graphic Design Pro', 'Graphic Design', 'design-marketing', 'zeeshan.ali@tstpartner.com', 56000, null, 'active', 'beginner', 'classroom', 12, 96, 'TST Partner', 0, 'violet'],
        'iosh-ws' => ['IOSH Working Safely', 'IOSH WS', 'health-safety', 'asad.rehman@tstpartner.com', 18000, null, 'active', 'beginner', 'online', 1, 8, 'IOSH', 0, 'emerald'],
        'nebosh-psm' => ['NEBOSH HSE Certificate in Process Safety Management', 'NEBOSH PSM', 'health-safety', 'farah.naz@tstpartner.com', 135000, null, 'active', 'advanced', 'blended', 6, 60, 'NEBOSH', 0, 'amber'],
        'first-aid' => ['First Aid at Work (Level 3)', 'First Aid L3', 'first-aid-emergency', 'saima.qadir@tstpartner.com', 15000, null, 'active', 'beginner', 'classroom', 1, 18, 'Qualsafe', 0, 'rose'],
        'fire-safety' => ['Fire Safety & Emergency Management', 'Fire Safety', 'first-aid-emergency', 'javed.iqbal@tstpartner.com', 22000, null, 'active', 'beginner', 'classroom', 1, 16, 'TST Partner', 0, 'rose'],
        'iso-14001' => ['ISO 14001 Environmental Management Systems', 'ISO 14001', 'environment-quality', 'saima.qadir@tstpartner.com', 65000, null, 'active', 'intermediate', 'online', 4, 40, 'IRCA', 0, 'cyan'],
        'digital-marketing' => ['Digital Marketing Mastery', 'Digital Marketing', 'design-marketing', 'zeeshan.ali@tstpartner.com', 48000, null, 'active', 'beginner', 'online', 8, 64, 'TST Partner', 0, 'violet'],
        'iso-45001' => ['ISO 45001 Lead Auditor', 'ISO 45001 LA', 'environment-quality', 'asad.rehman@tstpartner.com', 98000, null, 'draft', 'advanced', 'blended', 5, 40, 'IRCA', 0, 'cyan'],
    ];

    /**
     * Categories and instructors are added when missing (never overwritten). Seeded courses are
     * inserted when missing; rows created before migration 004 get their catalogue details
     * filled in once (only while they're still untouched: no category, instructor or description).
     */
    private function courses(): void
    {
        $sort = 0;
        foreach (self::COURSE_CATEGORIES as $slug => [$name, $color, $description]) {
            DB::query(
                'INSERT INTO course_categories (name, slug, description, color, sort_order) SELECT ?, ?, ?, ?, ? FROM DUAL
                  WHERE NOT EXISTS (SELECT 1 FROM course_categories WHERE slug = ? OR name = ?)',
                [$name, $slug, $description, $color, $sort += 10, $slug, $name],
            );
        }
        foreach (self::INSTRUCTORS as $email => [$name, $title, $bio]) {
            DB::query(
                'INSERT INTO course_instructors (name, title, email, bio) SELECT ?, ?, ?, ? FROM DUAL
                  WHERE NOT EXISTS (SELECT 1 FROM course_instructors WHERE email = ?)',
                [$name, $title, $email, $bio, $email],
            );
        }

        $intakes = json_encode(['2026-10', '2026-11', '2027-01']);
        $added = 0;
        foreach (self::COURSES as $code => $c) {
            [$title, $short, $category, $instructor, $price, $sale, $status, $level, $mode, $weeks, $hours, $body, $featured, $cover] = $c;
            $categoryId = DB::value('SELECT id FROM course_categories WHERE slug = ?', [$category]);
            $instructorId = DB::value('SELECT id FROM course_instructors WHERE email = ?', [$instructor]);
            $details = [
                $categoryId ?: null, $instructorId ?: null, self::CATEGORY_COPY[$category], $level, $mode, $weeks, $hours,
                $body, $status === 'active' ? $intakes : '[]', $price, $sale, $price >= 50000 ? 1 : 0,
                $category === 'health-safety' ? 12 : 10, $featured, $cover,
            ];
            $existing = DB::first('SELECT id, category_id, instructor_id, description FROM courses WHERE code = ?', [$code]);
            if (!$existing) {
                DB::query(
                    "INSERT INTO courses (uuid, code, title, short_title, slug, status, published_at,
                            category_id, instructor_id, description, level, delivery_mode, duration_value, duration_unit,
                            duration_hours, awarding_body, intakes, price, sale_price, installments, commission_rate, featured, cover_tone)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'weeks', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    [Str::uuid(), $code, $title, $short, $code, $status, $status === 'active' ? DB::now() : null, ...$details],
                );
                $added++;
            } elseif ($existing['category_id'] === null && $existing['instructor_id'] === null && $existing['description'] === null) {
                DB::query(
                    "UPDATE courses SET category_id = ?, instructor_id = ?, description = ?, level = ?, delivery_mode = ?,
                            duration_value = ?, duration_unit = 'weeks', duration_hours = ?, awarding_body = ?, intakes = ?,
                            price = ?, sale_price = ?, installments = ?, commission_rate = ?, featured = ?, cover_tone = ?
                      WHERE id = ?",
                    [...$details, (int) $existing['id']],
                );
            }
        }
        echo '  courses: ' . count(self::COURSES) . " seeded ({$added} added), "
            . count(self::COURSE_CATEGORIES) . ' categories, ' . count(self::INSTRUCTORS) . " instructors\n";
    }

    /** [name, color, intake, description] */
    private const GROUPS = [
        ['Corporate Safety Batch', 'blue', '2026-09', 'HSE officers from corporate partners on the safety track.'],
        ['September 2026 Intake', 'emerald', '2026-09', 'All learners who started in September 2026.'],
        ['International Students', 'violet', null, 'Learners studying from outside Pakistan.'],
        ['Corporate Partners', 'amber', null, 'Employees enrolled through corporate agreements.'],
        ['Online Learners', 'cyan', null, 'Self-paced online cohort.'],
        ['October 2026 Intake', 'emerald', '2026-10', 'All learners who start in October 2026.'],
        ['Weekend Batch', 'rose', '2026-10', 'Saturday and Sunday classroom sessions.'],
        ['Engro Fertilizers — Corporate', 'amber', '2026-10', 'Engro Fertilizers employee cohort.'],
        ['International Learners', 'violet', '2026-11', 'Gulf-based learners on the November intake.'],
    ];

    /** The Super Admin demo students: [code, name, email, phone, dob, gender, address, city, country, group, courses, active, completed, status, joined, bio] */
    private const DEMO_STUDENTS = [
        ['STU-10245', 'Muhammad Ali', 'm.ali@example.com', '+92 301 5543210', '1997-05-12', 'male', 'Block 4, Gulshan-e-Iqbal', 'Karachi', 'Pakistan', 'Corporate Safety Batch', 3, 3, 0, 'active', '2026-09-06', 'Senior HSE Officer pursuing advanced safety management certifications.'],
        ['STU-10246', 'Fatima Noor', 'fatima.noor@example.com', '+92 321 4455667', '1999-08-23', 'female', 'Sector F-7/2, Street 18', 'Islamabad', 'Pakistan', 'September 2026 Intake', 2, 2, 0, 'active', '2026-09-04', 'Civil engineer specializing in occupational workplace health and safety compliance.'],
        ['STU-10247', 'Zeeshan Malik', 'z.malik@contractor.pk', '+92 333 8899001', '1994-11-04', 'male', 'DHA Phase 5, Commercial Area', 'Lahore', 'Pakistan', 'Corporate Partners', 4, 1, 3, 'active', '2026-08-12', 'Project Manager with 8+ years experience managing multi-site industrial plant operations.'],
        ['STU-10248', 'Hamza Tariq', 'hamza.tariq@oilgas.org', '+92 345 7766554', '1996-02-18', 'male', 'G-11/3, Street 44', 'Islamabad', 'Pakistan', 'Corporate Safety Batch', 2, 0, 0, 'suspended', '2026-07-28', 'Drilling operations engineer currently reviewing compliance audit coursework.'],
        ['STU-10249', 'Sara Ahmed', 'sara.ahmed@healthsafe.ae', '+971 50 1234567', '1998-09-30', 'female', 'Al Barsha 1, Sheikh Zayed Road', 'Dubai', 'United Arab Emirates', 'International Students', 5, 3, 2, 'active', '2026-07-15', 'Regional HSE consultant for logistics and warehousing supply chain hubs.'],
        ['STU-10250', 'Bilal Khan', 'bilal.k@peshawartech.edu', '+92 312 9988776', '2000-04-14', 'male', 'University Town, Main Road', 'Peshawar', 'Pakistan', 'Online Learners', 1, 1, 0, 'active', '2026-09-01', 'Computer systems graduate venturing into industrial cybersecurity and risk modeling.'],
        ['STU-10251', 'Amina Farooq', 'amina.f@medicare.pk', '+92 300 3344556', '1995-12-08', 'female', 'Satellite Town, Block C', 'Rawalpindi', 'Pakistan', 'September 2026 Intake', 2, 1, 1, 'active', '2026-06-20', 'Clinical laboratory supervisor certified in biomedical waste hazard handling.'],
        ['STU-10252', 'Omer Sheikh', 'omer.sheikh@qatarpetro.qa', '+974 33 556677', '1992-07-21', 'male', 'West Bay Tower 3', 'Doha', 'Qatar', 'International Students', 3, 0, 0, 'inactive', '2026-05-10', 'Petrochemical process lead taking a sabbatical from certification exams.'],
        ['STU-10253', 'Zainab Bokhari', 'zainab.b@multanenergy.com', '+92 302 4433221', '1997-10-15', 'female', 'Cantt Avenue, House 12', 'Multan', 'Pakistan', 'Online Learners', 3, 2, 1, 'active', '2026-08-18', 'Renewable energy project analyst focusing on solar plant safety guidelines.'],
        ['STU-10254', 'Danish Qureshi', 'danish.q@indusmotors.pk', '+92 334 1122998', '1993-03-09', 'male', 'Port Qasim Industrial Zone', 'Karachi', 'Pakistan', 'Corporate Partners', 4, 2, 2, 'active', '2026-04-14', 'Automotive assembly line quality assurance and hazard prevention inspector.'],
        ['STU-10255', 'Hira Mansoor', 'hira.m@creativehub.com', '+92 315 6677889', '2001-06-25', 'female', 'Johar Town, Phase 2', 'Lahore', 'Pakistan', 'Online Learners', 1, 1, 0, 'active', '2026-09-05', 'Ergonomics and workplace wellness specialist for digital agency environments.'],
        ['STU-10256', 'Kamran Akram', 'kamran.akram@textilepk.org', '+92 300 7711223', '1991-01-19', 'male', 'Jaranwala Road, Mill Area', 'Faisalabad', 'Pakistan', 'Corporate Safety Batch', 3, 1, 1, 'active', '2026-06-22', 'Textile processing environmental compliance officer and wastewater auditor.'],
    ];

    /** Demo groups, students (with login accounts), memberships and enrollments. Idempotent. */
    private function studentModule(int $by): void
    {
        $groupIds = [];
        foreach (self::GROUPS as $i => [$name, $color, $intake, $description]) {
            $id = DB::value('SELECT id FROM student_groups WHERE name = ? AND deleted_at IS NULL', [$name]);
            if (!$id) {
                DB::query(
                    'INSERT INTO student_groups (code, name, description, color, intake, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    ['GRP-' . (1001 + $i), $name, $description, $color, $intake, $by, gmdate('Y-m-d H:i:s', time() - (200 - $i * 15) * 86400)],
                );
                $id = DB::lastId();
            }
            $groupIds[$name] = (int) $id;
        }

        $students = [];
        foreach (self::DEMO_STUDENTS as $d) {
            [$code, $name, $email, $phone, $dob, $gender, $address, $city, $country, $group, $courses, $active, $completed, $status, $joined, $bio] = $d;
            $students[] = compact('code', 'name', 'email', 'phone', 'dob', 'gender', 'address', 'city', 'country', 'group', 'courses', 'active', 'completed', 'status', 'joined', 'bio');
        }
        // A larger, deterministic set so search, filters and paging have something to work on.
        mt_srand(2026);
        $first = ['Ayesha', 'Usman', 'Maryam', 'Ali', 'Sana', 'Hassan', 'Noor', 'Imran', 'Rabia', 'Faisal', 'Hina', 'Saad', 'Iqra', 'Talha', 'Mehwish', 'Waleed', 'Areeba', 'Junaid', 'Komal', 'Shahid'];
        $last = ['Siddiqui', 'Butt', 'Chaudhry', 'Raza', 'Iqbal', 'Javed', 'Akhtar', 'Rehman', 'Shah', 'Aslam', 'Anwar', 'Latif', 'Mirza', 'Hussain', 'Qadri'];
        $cities = ['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi', 'Faisalabad', 'Multan', 'Peshawar', 'Quetta'];
        $groupNames = array_column(self::GROUPS, 0);
        for ($i = 0; $i < 33; $i++) {
            $fn = $first[$i % count($first)];
            $ln = $last[($i * 7) % count($last)];
            $daysAgo = mt_rand(2, 330);
            $courses = mt_rand(0, 3);
            $completed = $courses ? mt_rand(0, $courses - 1) : 0;
            $students[] = [
                'code' => 'STU-' . (10300 + $i),
                'name' => "{$fn} {$ln}",
                'email' => strtolower("{$fn}.{$ln}{$i}@example.com"),
                'phone' => sprintf('+92 3%02d %07d', mt_rand(0, 45), mt_rand(1000000, 9999999)),
                'dob' => sprintf('%d-%02d-%02d', mt_rand(1985, 2004), mt_rand(1, 12), mt_rand(1, 28)),
                'gender' => $i % 2 ? 'female' : 'male',
                'address' => 'House ' . mt_rand(1, 400) . ', Street ' . mt_rand(1, 60),
                'city' => $cities[$i % count($cities)],
                'country' => 'Pakistan',
                'group' => $i % 4 === 3 ? null : $groupNames[$i % count($groupNames)],
                'courses' => $courses,
                'active' => $courses - $completed,
                'completed' => $completed,
                'status' => ['active', 'active', 'active', 'active', 'inactive', 'pending', 'active', 'suspended'][$i % 8],
                'joined' => gmdate('Y-m-d', time() - $daysAgo * 86400),
                'bio' => '',
            ];
        }

        $catalog = DB::all("SELECT id, code FROM courses WHERE status = 'active' ORDER BY id");
        $added = 0;
        foreach ($students as $n => $s) {
            if (DB::value('SELECT 1 FROM students WHERE student_code = ? OR email = ?', [$s['code'], $s['email']])) {
                continue;
            }
            $created = $s['joined'] . ' 09:00:00';
            [$fn, $ln] = array_pad(explode(' ', $s['name'], 2), 2, '');
            $userId = $this->user([
                'name' => $s['name'], 'email' => $s['email'], 'phone' => $s['phone'], 'password' => 'Student@123',
                'role' => 'student', 'status' => $s['status'], 'city' => $s['city'], 'created_by' => $by, 'created_at' => $created,
            ]);
            DB::query(
                'INSERT INTO students (user_id, student_code, first_name, last_name, full_name, email, phone, date_of_birth, gender,
                                       address, city, country, student_type, source, notes, status, created_by, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $userId, $s['code'], $fn, $ln, $s['name'], $s['email'], $s['phone'], $s['dob'], $s['gender'], $s['address'],
                    $s['city'], $s['country'], str_contains((string) $s['group'], 'Corporate') ? 'corporate' : 'individual',
                    ['direct', 'admin', 'referral', 'sales', 'affiliate'][$n % 5], $s['bio'] ?: null, $s['status'], $by, $created,
                ],
            );
            $sid = DB::lastId();
            LoyaltyService::openAccount($userId);
            // Learners who came through an affiliate: click(s) → referral, later attributed to their orders.
            $referral = ['direct', 'admin', 'referral', 'sales', 'affiliate'][$n % 5] === 'affiliate' ? $this->demoReferral($sid, $userId, $s['email'], $created, $n) : null;
            if ($s['group']) {
                DB::query('INSERT INTO student_group_members (group_id, student_id, added_by, created_at) VALUES (?, ?, ?, ?)', [$groupIds[$s['group']], $sid, $by, $created]);
            }
            for ($c = 0; $c < $s['courses']; $c++) {
                $course = $catalog[($n * 3 + $c * 5) % count($catalog)];
                $isDone = $c < $s['completed'];
                $isActive = !$isDone && $c < $s['completed'] + $s['active'];
                $status = $isDone ? 'completed' : ($isActive ? 'active' : 'cancelled');
                $enrolled = gmdate('Y-m-d H:i:s', strtotime($created . ' UTC') + ($c + 1) * 86400);
                DB::query(
                    "INSERT INTO enrollments (uuid, enrollment_code, student_id, course_id, instructor_id, intake, status, source, progress,
                            enrolled_at, completed_at, cancelled_at, certificate_code)
                     VALUES (UUID(), CONCAT('TMP-', UUID_SHORT()), ?, ?, (SELECT instructor_id FROM courses WHERE id = ?), ?, ?,
                            (SELECT source FROM students WHERE id = ?), ?, ?, ?, ?, ?)",
                    [
                        $sid, (int) $course['id'], (int) $course['id'], ['2026-07', '2026-09', '2026-10'][$c % 3], $status, $sid,
                        $isDone ? 100 : ($isActive ? (($n * 17 + $c * 23) % 90) + 5 : 0), $enrolled,
                        $isDone ? gmdate('Y-m-d H:i:s', strtotime($enrolled . ' UTC') + 60 * 86400) : null,
                        $status === 'cancelled' ? gmdate('Y-m-d H:i:s', strtotime($enrolled . ' UTC') + 20 * 86400) : null,
                        $isDone ? sprintf('TST-CERT-%05d', $sid * 10 + $c) : null,
                    ],
                );
                $enrollmentId = DB::lastId();
                DB::query("UPDATE enrollments SET enrollment_code = CONCAT('ENR-', LPAD(id, 6, '0')) WHERE id = ?", [$enrollmentId]);
                $this->demoOrder($sid, (int) $course['id'], $enrollmentId, $status, $enrolled, $n, $c, ['direct', 'admin', 'referral', 'sales', 'affiliate'][$n % 5], $by, $referral);
            }
            if ($referral) {
                $this->syncDemoReferral($referral['id'], $s['courses'] === 0 && $n % 2 === 0);
            }
            DB::query(
                "INSERT INTO user_activity_logs (user_id, action, module, description, target_type, target_id, metadata, created_at)
                 VALUES (?, 'students.created', 'students', ?, 'student', ?, ?, ?)",
                [$by, "Created student {$s['name']} ({$s['code']})", $sid, json_encode(['seeded' => true]), $created],
            );
            $added++;
        }
        echo '  student groups: ' . count(self::GROUPS) . ", students: {$added} added\n";
    }

    /**
     * A demo order for a newly seeded enrollment (one course), with its payments, linked to the
     * enrollment through the order item. Only runs for demo students created in this seed, so
     * an existing database never gets demo orders added to it.
     */
    private function demoOrder(int $sid, int $courseId, int $enrollmentId, string $enrollment, string $enrolledAt, int $n, int $c, string $source, int $by, ?array $referral = null): void
    {
        $course = DB::first('SELECT price, sale_price FROM courses WHERE id = ?', [$courseId]);
        $list = (float) $course['price'];
        $price = $course['sale_price'] !== null && (float) $course['sale_price'] < $list ? (float) $course['sale_price'] : $list;
        $discount = ($n + $c) % 4 === 0 ? round($price * 0.10, 2) : 0.0;
        $total = round($price - $discount, 2);
        $method = ['bank_transfer', 'jazzcash', 'card', 'easypaisa'][($n + $c) % 4];
        $affiliateId = $referral['affiliate_id'] ?? null;
        $placed = gmdate('Y-m-d H:i:s', strtotime($enrolledAt . ' UTC') - 2 * 3600);
        $paidAt = gmdate('Y-m-d H:i:s', strtotime($enrolledAt . ' UTC') - 3600);
        $later = gmdate('Y-m-d H:i:s', strtotime($enrolledAt . ' UTC') + 20 * 86400);

        // Scenario per enrollment: completed/active → paid (a few pending or part-paid), cancelled → refunded or cancelled.
        $scenario = match (true) {
            $enrollment === 'completed' => 'completed',
            $enrollment === 'active' && $n % 7 === 0 => 'pending',
            $enrollment === 'active' && $n % 9 === 0 => 'partial',
            $enrollment === 'active' => 'confirmed',
            ($n + $c) % 2 === 0 => 'refunded',
            default => 'cancelled',
        };
        $paid = match ($scenario) { 'completed', 'confirmed', 'refunded' => $total, 'partial' => round($total / 2, 2), default => 0.0 };
        $refunded = $scenario === 'refunded' ? $total : 0.0;
        [$status, $paymentStatus] = match ($scenario) {
            'completed' => ['completed', 'paid'],
            'confirmed' => ['confirmed', 'paid'],
            'partial' => ['pending', 'partially_paid'],
            'refunded' => ['refunded', 'refunded'],
            'cancelled' => ['cancelled', 'unpaid'],
            default => ['pending', 'unpaid'],
        };

        DB::query(
            'INSERT INTO orders (uuid, order_number, student_id, affiliate_id, referral_id, attributed_at, subtotal, discount, coupon_code, tax, total, amount_paid,
                    amount_refunded, currency, status, payment_status, payment_method, source, placed_at, confirmed_at, completed_at,
                    cancelled_at, refunded_at, cancel_reason, created_by, updated_by, created_at)
             VALUES (UUID(), CONCAT(\'TMP-\', UUID_SHORT()), ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, \'PKR\', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $sid, $affiliateId, $referral['id'] ?? null, $referral ? $placed : null, $price, $discount, $discount > 0 ? 'EARLYBIRD10' : null, $total, $paid, $refunded,
                $status, $paymentStatus, $method, $source, $placed,
                in_array($scenario, ['completed', 'confirmed', 'refunded'], true) ? $paidAt : null,
                $scenario === 'completed' ? $enrolledAt : null,
                $scenario === 'cancelled' ? $later : null,
                $scenario === 'refunded' ? $later : null,
                $scenario === 'cancelled' ? 'Payment not received' : null,
                $by, $by, $placed,
            ],
        );
        $orderId = DB::lastId();
        DB::query("UPDATE orders SET order_number = CONCAT('ORD-', 10000 + id) WHERE id = ?", [$orderId]);
        DB::query(
            'INSERT INTO order_items (order_id, course_id, list_price, unit_price, quantity, discount, tax, total) VALUES (?, ?, ?, ?, 1, ?, 0, ?)',
            [$orderId, $courseId, $list, $price, $discount, $total],
        );
        DB::query('UPDATE enrollments SET order_item_id = ? WHERE id = ?', [DB::lastId(), $enrollmentId]);

        if ($scenario === 'cancelled') {
            return;
        }
        $paymentStatusRow = match ($scenario) { 'pending' => 'pending', 'refunded' => 'refunded', default => 'paid' };
        DB::query(
            'INSERT INTO payments (order_id, type, transaction_ref, method, amount, refunded_amount, currency, status, paid_at, refunded_at, created_by, created_at)
             VALUES (?, \'payment\', ?, ?, ?, ?, \'PKR\', ?, ?, ?, ?, ?)',
            [
                $orderId, sprintf('PAY-%05d-1', $orderId), $method, $scenario === 'pending' ? $total : $paid, $refunded,
                $paymentStatusRow, $scenario === 'pending' ? null : $paidAt, $scenario === 'refunded' ? $later : null, $by,
                $scenario === 'pending' ? $placed : $paidAt,
            ],
        );
        if ($scenario === 'refunded') {
            DB::query(
                'INSERT INTO payments (order_id, type, parent_id, transaction_ref, method, amount, currency, status, reason, paid_at, created_by, created_at)
                 VALUES (?, \'refund\', ?, ?, ?, ?, \'PKR\', \'paid\', \'Requested by student\', ?, ?, ?)',
                [$orderId, DB::lastId(), sprintf('RFD-%05d-1', $orderId), $method, $total, $later, $by, $later],
            );
        }
    }

    /** [name, email, code, type, status, tier, rate, city, website, contact, reason, joined days ago, pitch] */
    private const DEMO_AFFILIATES = [
        ['Safety First Academy', 'partners@safetyfirst.pk', 'SAFE18', 'agency', 'active', 'Gold', null, 'Lahore', 'safetyfirst.pk', 'Imran Qureshi', null, 420,
            'Training institute in Lahore with a 12,000-subscriber HSE newsletter.'],
        ['Nadia Rahman', 'nadia.rahman@example.com', 'NADIA42', 'influencer', 'active', 'Silver', 12, 'Karachi', 'instagram.com/nadia.hse', null, null, 300,
            'HSE consultant sharing safety tips with 38k Instagram followers.'],
        ['Bilal Media House', 'bilal@bilalmedia.pk', 'BILAL55', 'agency', 'suspended', null, 10, 'Islamabad', 'bilalmedia.pk', 'Bilal Khan', 'Misleading ad copy under review', 200,
            'Digital agency running paid campaigns for training providers.'],
        ['Zara Consulting', 'hello@zaraconsulting.pk', 'ZARA19', 'corporate', 'rejected', null, null, 'Lahore', 'zaraconsulting.pk', 'Zara Ahmed', "Audience doesn't match our courses", 40,
            'HR consultancy for retail chains.'],
        ['Hamid Traders', 'hamid.traders@example.com', 'HAMID07', 'individual', 'inactive', null, null, 'Multan', null, null, 'Partnership ended', 500,
            'Shop owner referring walk-in customers.'],
        ['Fatima Sheikh', 'fatima.sheikh@example.com', 'FATIMA88', 'individual', 'pending', null, null, 'Peshawar', 'linkedin.com/in/fatimasheikh', null, null, 3,
            'University lecturer who advises engineering graduates on safety certifications.'],
    ];

    /** [affiliate code, link code, name, course code|null, status, is_default] */
    private const DEMO_LINKS = [
        ['KAMRAN31', 'AFF-KMR031', 'Default link', null, 'active', 1],
        ['KAMRAN31', 'AFF-KMRNEB', 'NEBOSH IGC promo', 'nebosh-igc', 'active', 0],
        ['KAMRAN31', 'AFF-KMRIG2', 'Instagram bio', null, 'active', 0],
        ['KAMRAN31', 'AFF-KMRFB1', 'Old Facebook post', null, 'disabled', 0],
        ['SAFE18', 'AFF-SF1801', 'Default link', null, 'active', 1],
        ['SAFE18', 'AFF-SFIOSH', 'IOSH Managing Safely newsletter', 'iosh-ms', 'active', 0],
        ['NADIA42', 'AFF-NDA042', 'Default link', null, 'active', 1],
        ['NADIA42', 'AFF-NDAIWS', 'IOSH Working Safely reel', 'iosh-ws', 'active', 0],
        ['BILAL55', 'AFF-BLM055', 'Default link', null, 'active', 1],
        ['HAMID07', 'AFF-HMD007', 'Default link', null, 'active', 1],
    ];

    /** Demo affiliates in every status, with links. Fresh databases only (see run()). */
    private function demoAffiliates(int $by): void
    {
        // Kamran (from the demo accounts) gets a realistic history.
        DB::query(
            "UPDATE affiliates a JOIN users u ON u.id = a.user_id
                SET a.partner_type = 'individual', a.website = 'facebook.com/kamran.safety', a.commission_rate = 10,
                    a.pitch = 'Safety officer in Karachi with an active Facebook study group.',
                    a.created_at = ?, a.approved_at = ?, u.created_at = ?
              WHERE a.partner_code = 'KAMRAN31'",
            [gmdate('Y-m-d H:i:s', time() - 460 * 86400), gmdate('Y-m-d H:i:s', time() - 458 * 86400), gmdate('Y-m-d H:i:s', time() - 460 * 86400)],
        );
        foreach (self::DEMO_AFFILIATES as [$name, $email, $code, $type, $status, $tier, $rate, $city, $website, $contact, $reason, $days, $pitch]) {
            if (DB::value('SELECT 1 FROM users WHERE email = ?', [$email])) {
                continue;
            }
            $joined = gmdate('Y-m-d H:i:s', time() - $days * 86400);
            $userId = $this->user([
                'name' => $name, 'email' => $email, 'password' => 'Affiliate@123', 'role' => 'affiliate', 'city' => $city,
                'phone' => sprintf('+92 3%02d %07d', $days % 46, 1000000 + $days * 1371), 'created_by' => $by, 'created_at' => $joined,
                'status' => match ($status) { 'active', 'suspended' => 'active', 'inactive' => 'inactive', default => 'pending' },
            ]);
            $approved = in_array($status, ['active', 'suspended', 'inactive'], true) ? gmdate('Y-m-d H:i:s', time() - ($days - 2) * 86400) : null;
            DB::query(
                'INSERT INTO affiliates (user_id, partner_code, partner_type, contact_person, website, pitch, tier, commission_rate, status, status_reason,
                        payout_method, payout_bank, payout_account_title, payout_account, approved_at, approved_by, suspended_at, rejected_at, created_by, updated_by, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$userId, $code, $type, $contact, $website, $pitch, $tier, $rate, $status, $reason,
                    $approved ? 'bank_transfer' : null, $approved ? 'Meezan Bank' : null, $approved ? $name : null, $approved ? sprintf('PK36MEZN%016d', $days * 7919) : null,
                    $approved, $approved ? $by : null, $status === 'suspended' ? gmdate('Y-m-d H:i:s', time() - 20 * 86400) : null,
                    $status === 'rejected' ? gmdate('Y-m-d H:i:s', time() - 38 * 86400) : null, $by, $by, $joined],
            );
            $aid = DB::lastId();
            DB::query(
                "INSERT INTO user_activity_logs (user_id, action, module, description, target_type, target_id, created_at) VALUES (?, 'affiliates.created', 'affiliates', ?, 'affiliate', ?, ?)",
                [$by, "Created affiliate {$name} ({$code})", $aid, $joined],
            );
            if ($approved) {
                DB::query(
                    "INSERT INTO user_activity_logs (user_id, action, module, description, target_type, target_id, created_at) VALUES (?, 'affiliates.approved', 'affiliates', ?, 'affiliate', ?, ?)",
                    [$by, "Approved affiliate {$name} ({$code})", $aid, $approved],
                );
            }
        }
        foreach (self::DEMO_LINKS as [$affCode, $code, $name, $course, $status, $default]) {
            $affiliate = DB::first('SELECT id, created_at FROM affiliates WHERE partner_code = ?', [$affCode]);
            if (!$affiliate || DB::value('SELECT 1 FROM affiliate_links WHERE code = ?', [$code])) {
                continue;
            }
            DB::query(
                "INSERT INTO affiliate_links (affiliate_id, course_id, name, code, target_url, landing, is_default, status, created_at)
                 VALUES (?, (SELECT id FROM courses WHERE code = ?), ?, ?, '/student/register', 'register', ?, ?, ?)",
                [(int) $affiliate['id'], $course, $name, $code, $default, $status, gmdate('Y-m-d H:i:s', strtotime($affiliate['created_at'] . ' UTC') + 3 * 86400)],
            );
        }
        echo '  demo affiliates: ' . (count(self::DEMO_AFFILIATES) + 2) . ', links: ' . count(self::DEMO_LINKS) . "\n";
    }

    /**
     * A demo learner who signed up through an affiliate link: 1–3 clicks the day before, then a
     * registered referral (stage set later from their orders). @return array{id: int, affiliate_id: int}|null
     */
    private function demoReferral(int $sid, int $userId, string $email, string $created, int $n): ?array
    {
        $registered = strtotime($created . ' UTC');
        $links = DB::all(
            "SELECT l.id, l.affiliate_id, l.code FROM affiliate_links l JOIN affiliates a ON a.id = l.affiliate_id
              WHERE a.status = 'active' AND l.status = 'active' AND l.created_at <= ? ORDER BY l.id",
            [gmdate('Y-m-d H:i:s', $registered - 2 * 86400)],
        );
        if (!$links) {
            return null;
        }
        $link = $links[$n % count($links)];
        $vhash = hash('sha256', "seed-visitor-{$sid}");
        DB::query(
            "INSERT INTO referrals (affiliate_id, affiliate_link_id, referred_user_id, student_id, visitor_hash, source, landing_page, status,
                                    clicked_at, registered_at, expires_at, created_at)
             VALUES (?, ?, ?, ?, ?, 'link', ?, 'registered', ?, ?, ?, ?)",
            [(int) $link['affiliate_id'], (int) $link['id'], $userId, $sid, $vhash, "/student/register?ref={$link['code']}",
                gmdate('Y-m-d H:i:s', $registered - 86400), gmdate('Y-m-d H:i:s', $registered), gmdate('Y-m-d H:i:s', $registered + 30 * 86400),
                gmdate('Y-m-d H:i:s', $registered - 86400)],
        );
        $refId = DB::lastId();
        for ($k = 0; $k < 1 + $n % 3; $k++) {
            DB::query(
                'INSERT INTO referral_clicks (affiliate_link_id, referral_id, ip_hash, visitor_hash, user_agent, landing_page, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [(int) $link['id'], $refId, hash('sha256', "seed-ip-{$sid}"), $vhash, 'Mozilla/5.0 (Linux; Android 14) Chrome/128.0 Mobile',
                    "/student/register?ref={$link['code']}", gmdate('Y-m-d H:i:s', $registered - 86400 + $k * 7200)],
            );
        }
        DB::query(
            "INSERT INTO user_activity_logs (user_id, action, module, description, target_type, target_id, created_at) VALUES (?, 'referrals.attributed', 'referrals', ?, 'referral', ?, ?)",
            [$userId, sprintf('Referral REF-%06d attributed — %s signed up', $refId, $email), $refId, gmdate('Y-m-d H:i:s', $registered)],
        );
        return ['id' => $refId, 'affiliate_id' => (int) $link['affiliate_id']];
    }

    /** Same rules as ReferralService::syncReferral, applied to a seeded referral. */
    private function syncDemoReferral(int $refId, bool $reject): void
    {
        if ($reject) {
            DB::query("UPDATE referrals SET status = 'rejected', reason = 'Duplicate sign-up from the same household', rejected_at = registered_at + INTERVAL 2 DAY WHERE id = ?", [$refId]);
            return;
        }
        $orders = DB::all('SELECT id, status, placed_at, confirmed_at FROM orders WHERE referral_id = ? ORDER BY placed_at, id', [$refId]);
        $paid = null;
        $open = false;
        foreach ($orders as $o) {
            if (in_array($o['status'], ['confirmed', 'completed'], true) && $paid === null) {
                $paid = $o;
            }
            $open = $open || $o['status'] === 'pending';
        }
        $expires = (string) DB::value('SELECT expires_at FROM referrals WHERE id = ?', [$refId]);
        $status = $paid ? 'converted' : ($open ? 'qualified' : ($expires < gmdate('Y-m-d H:i:s') ? 'expired' : 'registered'));
        DB::query(
            'UPDATE referrals SET status = ?, qualified_at = ?, converted_at = ?, order_id = ? WHERE id = ?',
            [$status, $orders[0]['placed_at'] ?? null, $paid['confirmed_at'] ?? null, $paid ? (int) $paid['id'] : null, $refId],
        );
    }

    /** Visitors who clicked an affiliate link but never signed up (clicked, or expired after 30 days). */
    private function demoReferralTraffic(): void
    {
        mt_srand(31);
        $links = DB::all("SELECT l.id, l.affiliate_id, l.code, l.status FROM affiliate_links l JOIN affiliates a ON a.id = l.affiliate_id
                           WHERE a.partner_code IN ('KAMRAN31', 'SAFE18', 'NADIA42', 'BILAL55') ORDER BY l.id");
        $visitors = 0;
        foreach ($links as $i => $link) {
            $count = $link['status'] === 'disabled' ? 3 : 4 + ($i * 3) % 9;
            for ($v = 0; $v < $count; $v++) {
                // Disabled / suspended traffic is old; everything else spreads over the last 75 days.
                $daysAgo = $link['status'] === 'disabled' ? 90 + $v * 5 : mt_rand(0, 75);
                $at = time() - $daysAgo * 86400 - mt_rand(0, 80000);
                $vhash = hash('sha256', "seed-anon-{$link['id']}-{$v}");
                $clicked = gmdate('Y-m-d H:i:s', $at);
                DB::query(
                    'INSERT INTO referrals (affiliate_id, affiliate_link_id, visitor_hash, source, landing_page, status, clicked_at, expires_at, created_at)
                     VALUES (?, ?, ?, \'link\', ?, ?, ?, ?, ?)',
                    [(int) $link['affiliate_id'], (int) $link['id'], $vhash, "/student/register?ref={$link['code']}",
                        $daysAgo >= 30 ? 'expired' : 'clicked', $clicked, gmdate('Y-m-d H:i:s', $at + 30 * 86400), $clicked],
                );
                $refId = DB::lastId();
                for ($k = 0; $k < 1 + ($v % 2); $k++) {
                    DB::query(
                        'INSERT INTO referral_clicks (affiliate_link_id, referral_id, ip_hash, visitor_hash, user_agent, landing_page, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                        [(int) $link['id'], $refId, hash('sha256', "seed-anon-ip-{$v}"), $vhash, 'Mozilla/5.0 (Windows NT 10.0) Chrome/128.0',
                            "/student/register?ref={$link['code']}", gmdate('Y-m-d H:i:s', min($at + $k * 2 * 86400, time() - 60))],
                    );
                }
                $visitors++;
            }
        }
        echo "  referral visitors: {$visitors}\n";
    }

    /** @param array<string, mixed> $u */
    /** Demo commission rules (fresh databases only), dated so they apply to the demo orders. */
    private function demoCommissionRules(int $by): void
    {
        $course = static fn (string $code): ?int => ($id = DB::value('SELECT id FROM courses WHERE code = ?', [$code])) ? (int) $id : null;
        $aff = static fn (string $code): ?int => ($id = DB::value('SELECT id FROM affiliates WHERE partner_code = ?', [$code])) ? (int) $id : null;
        $cat = static fn (string $name): ?int => ($id = DB::value('SELECT id FROM course_categories WHERE name = ?', [$name])) ? (int) $id : null;
        $today = Dates::today();
        $rules = [
            ['Safety First Academy — IOSH Managing Safely deal', $aff('SAFE18'), $course('iosh-ms'), null, null, 'percent', '14.00', 0, '2025-01-01', null, 'active', 'Negotiated rate for their IOSH cohorts.'],
            ['First Aid flat referral fee', null, $course('first-aid'), null, null, 'fixed', '1500.00', 0, '2025-01-01', null, 'active', 'Flat fee so low-priced first aid courses are worth promoting.'],
            ['Agency partners — Design & Marketing courses', null, null, $cat('Design & Marketing'), 'agency', 'percent', '13.00', 0, '2025-01-01', null, 'active', 'Agencies running creative-skills campaigns.'],
            ['Summer 2025 affiliate promo', null, null, null, null, 'percent', '15.00', 0, '2025-06-01', '2025-08-31', 'inactive', 'Ended — kept for reference.'],
            ['NEBOSH IGC launch bonus', null, $course('nebosh-igc'), null, null, 'percent', '13.00', 0, Dates::addDays($today, 14), Dates::addDays($today, 74), 'active', 'Starts with the next intake.'],
        ];
        foreach ($rules as [$name, $affiliateId, $courseId, $categoryId, $ptype, $type, $rate, $priority, $from, $to, $status, $notes]) {
            if (DB::value('SELECT 1 FROM commission_rules WHERE name = ?', [$name])) {
                continue;
            }
            DB::query(
                "INSERT INTO commission_rules (name, applies_to, affiliate_id, course_id, category_id, partner_type, rate_type, rate, priority, valid_from, valid_to, status, notes, created_by, updated_by)
                 VALUES (?, 'affiliate', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                [$name, $affiliateId, $courseId, $categoryId, $ptype, $type, $rate, $priority, $from, $to, $status, $notes, $by, $by],
            );
        }
        echo '  commission rules: ' . count($rules) . "\n";
    }

    /** [name, description, category, fulfilment, points, value PKR, stock, min tier, limit per member, status] */
    private const DEMO_REWARDS = [
        ['PKR 1,000 course voucher', 'PKR 1,000 off any course. The code works at checkout for 90 days.', 'discount', 'digital', 300, 1000, null, 'Bronze', null, 'active'],
        ['Exam fee discount', 'PKR 5,000 off a NEBOSH, IOSH or OTHM exam fee.', 'exam', 'digital', 1000, 5000, null, 'Bronze', 2, 'active'],
        ['Printed study guide', "A printed revision guide for the student's course, delivered to their address.", 'materials', 'physical', 450, null, 60, 'Bronze', 3, 'active'],
        ['Mock exam pack', 'Three timed mock exams with tutor marking and feedback.', 'exam', 'digital', 650, null, null, 'Bronze', null, 'active'],
        ['10% off your next course', "10% off the student's next course, up to PKR 15,000.", 'discount', 'digital', 800, 15000, null, 'Silver', 1, 'active'],
        ['1:1 tutor session', 'A 45-minute online session with a qualified tutor.', 'session', 'digital', 1200, null, null, 'Silver', null, 'active'],
        ['TST branded hoodie', 'Navy TST hoodie, delivered anywhere in Pakistan.', 'merchandise', 'physical', 1500, null, 40, 'Bronze', 1, 'active'],
        ['Free short course', 'Any short course (up to PKR 25,000) free of charge.', 'course', 'digital', 3000, 25000, null, 'Gold', 1, 'active'],
        ['Career coaching call', '30 minutes with our careers adviser on CVs and HSE job applications.', 'session', 'digital', 900, null, null, 'Silver', 1, 'draft'],
    ];

    /** The demo reward catalogue (fresh databases only — an existing database starts with an empty catalogue). */
    private function demoLoyaltyRewards(int $by): void
    {
        foreach (self::DEMO_REWARDS as [$name, $description, $category, $fulfilment, $points, $value, $stock, $tier, $limit, $status]) {
            $slug = trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($name)), '-');
            DB::query(
                'INSERT IGNORE INTO loyalty_rewards (name, slug, description, category, fulfilment, points_cost, value_pkr, stock, min_tier, limit_per_member, status, created_by, updated_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$name, $slug, $description, $category, $fulfilment, $points, $value, $stock, $tier, $limit, $status, $by, $by],
            );
        }
        echo '  loyalty rewards: ' . count(self::DEMO_REWARDS) . "\n";
    }

    private function user(array $u): int
    {
        DB::query(
            'INSERT INTO users (uuid, full_name, email, username, phone, password_hash, must_change_password, role_id,
                                department_id, job_title, employee_code, city, status, is_protected, last_login_at,
                                last_activity_at, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = ?),
                     (SELECT id FROM departments WHERE slug = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                Str::uuid(),
                $u['name'],
                $u['email'],
                $u['username'] ?? null,
                $u['phone'] ?? null,
                $u['password_hash'] ?? password_hash((string) $u['password'], PASSWORD_DEFAULT),
                $u['must_change_password'] ?? 0,
                $u['role'],
                $u['department'] ?? null,
                $u['job_title'] ?? null,
                $u['employee_code'] ?? null,
                $u['city'] ?? null,
                $u['status'] ?? 'active',
                $u['protected'] ?? 0,
                $u['last_login_at'] ?? null,
                $u['last_activity_at'] ?? null,
                $u['created_by'] ?? null,
                $u['created_at'] ?? DB::now(),
            ],
        );
        return DB::lastId();
    }
}
