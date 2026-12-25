// Stage L7 — final verification and operational readiness of the Moodle integration
// (docs/architecture/PHASE_L7_IMPLEMENTATION_REPORT.md): the 16 pure checks, plus static checks of the owner
// decisions D7, D9–D13, the status screen (READY only after staging sign-off) and migration 039.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { execFile } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const code = (s) =>
  s
    .split(/\r?\n/)
    .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
    .join("\n");
const STATUS = "api/app/Services/MoodleStatusService.php";
const PROGRESS = "api/app/Services/MoodleProgressService.php";

test("Moodle L7: lookup hash, last-access scrubbing, Progress tracking capability, D7 (16 pure checks)", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "moodle-final.test.php")],
      { timeout: 20000 },
      (error, stdout) => (error ? reject(new Error(stdout || error.message)) : resolve(stdout)),
    ),
  );
  assert.match(output, /16 Moodle final checks passed\./, output);
});

test("Moodle L7 (D9): Progress tracking never uses the connection token — enable, use and test all refuse", () => {
  const svc = read("api/app/Services/MoodleIntegrationService.php");
  assert.equal((svc.match(/\$c\['ownToken'\] && \$row\['token_encrypted'\] === null => \[false, /g) || []).length, 2, "canEnable and canUse");
  assert.match(svc, /if \(\$row !== null && Caps::get\(\$target\)\['ownToken'\] && !\$ownToken\) \{[\s\S]{0,200}'sent' => false\];/);
  // The connection test never re-evaluates an own-token capability with the connection token.
  assert.match(svc, /\|\| !Caps::get\(\$key\)\['testable'\] \|\| Caps::get\(\$key\)\['ownToken'\]\) \{\s*continue;/);
  assert.match(read(PROGRESS), /public const CAPABILITY = 'progress_tracking';/);
  assert.match(read("api/database/migrations/039_lms_moodle_progress_tracking.sql"), /INSERT IGNORE INTO lms_moodle_capabilities \(capability, enabled\) VALUES \('progress_tracking', 0\);/);
});

test("Moodle L7 (D10): Moodle user IDs are stored only encrypted, with a keyed lookup hash", () => {
  const svc = code(read(PROGRESS));
  assert.doesNotMatch(svc, /moodle_user_id/);
  assert.match(svc, /INSERT INTO lms_moodle_learner_links \(student_id, moodle_user_enc, moodle_user_hash, /);
  assert.match(svc, /LmsCrypto::encrypt\(\(string\) \$uid\), \$hash/);
  assert.match(svc, /\$hash = LmsCrypto::lookupHash\(self::LINK_HASH, \(string\) \$uid\);/);
  const up = read("api/database/migrations/039_lms_moodle_progress_tracking.sql");
  assert.match(up, /DROP COLUMN moodle_user_id,/);
  assert.match(up, /ADD UNIQUE KEY uq_lms_moodle_learner_links_moodle_user \(moodle_user_hash\)/);
  // The CHECKs make the single ALTER fail (nothing changed) while any plain-ID link exists.
  assert.match(up, /CHECK \(moodle_user_hash REGEXP '\^\[0-9a-f\]\{64\}\$'\)/);
  assert.match(up, /CHECK \(moodle_user_enc LIKE 'v1:%' AND CHAR_LENGTH\(moodle_user_enc\) >= 40\)/);
  const statements = code(up).replace(/--.*$/gm, "").split(/;\s*(?:\r?\n|$)/).map((x) => x.trim()).filter(Boolean);
  assert.equal(statements.filter((x) => /^ALTER TABLE/i.test(x)).length, 1);
  assert.doesNotMatch(up, /029_|031_|DROP TABLE|TRUNCATE|DELETE FROM/i);
  const down = read("api/database/rollbacks/039_lms_moodle_progress_tracking.rollback.sql");
  assert.match(down, /DELETE FROM lms_moodle_capabilities WHERE capability = 'progress_tracking';/);
  assert.match(down, /DELETE FROM schema_migrations WHERE migration = '039_lms_moodle_progress_tracking\.sql';/);
});

test("Moodle L7 (D11, D12): last-access dates scrubbed in the client; the L3 test ignores only minutesAgo", () => {
  const c = read("api/app/Services/Lms/Moodle/MoodleClient.php");
  assert.match(c, /return self::scrub\(\$this->send\(\$function, \$params\)\);/);
  assert.match(c, /public const DISCARDED_FIELDS = \['firstaccess', 'lastaccess', 'lastlogin', 'currentlogin', 'lastcourseaccess', 'lastip'\];/);
  const l3 = fs.readFileSync(path.join(ROOT, "..", "..", "scripts", "test-moodle-reporting-l3.cjs"), "utf8");
  assert.match(l3, /\/\^\(generatedAt\|asOf\|serverTime\|now\|minutesAgo\)\$\/i/);
  // The comparison itself is still there and still covers both answers.
  assert.match(l3, /JSON\.stringify\(stripVolatile\(analyticsBefore\.json\)\) === JSON\.stringify\(stripVolatile\(analyticsAfter\.json\)\) && JSON\.stringify\(stripVolatile\(dashBefore\.json\)\) === JSON\.stringify\(stripVolatile\(dashAfter\.json\)\)/);
});

test("Moodle L7: the status screen is Super Admin only, read-only, and never READY before staging sign-off", () => {
  const routes = read("api/routes/api.php");
  assert.match(routes, /\$router->get\('\/api\/lms\/moodle\/status', \[MoodleController::class, 'status'\], \['auth:super_admin'\]\);/);
  const svc = code(read(STATUS));
  // Never contacts Moodle and never returns a token, Moodle user ID or learner data.
  assert.doesNotMatch(svc, /clientFor\(|->call\(|runTest|testConnection|testCapability|LmsCrypto::decrypt|moodle_user|token_encrypted|s\.email|full_name AS student/);
  // READY only when nothing blocks or warns AND the area is listed in LMS_STAGING_VERIFIED.
  assert.match(svc, /in_array\(self::BLOCKED, \$statuses, true\) => self::BLOCKED,\s*in_array\(self::WARNING, \$statuses, true\) => self::WARNING,\s*!\$verified => self::NOT_VERIFIED,\s*default => self::READY,/);
  assert.match(read("api/config/app.php"), /'staging_verified' => array_values\(array_filter\(array_map\('trim', explode\(',', \(string\) Env::get\('LMS_STAGING_VERIFIED', ''\)\)\)\)\),/);
  assert.match(read("api/.env.example"), /^LMS_STAGING_VERIFIED=$/m);
  // D7 is always a blocker for enrolment; unverified areas are listed as a blocker to production activation.
  assert.match(svc, /: self::check\('Atomic enrol function', self::BLOCKED, MoodleEnrolmentService::ATOMIC_BLOCKED\);/);
  assert.match(svc, /'label' => 'Staging validation', 'message' => 'Not signed off for: '/);
  // The browser shows the four statuses and talks only to the platform API.
  const tab = read("src/components/admin/lms/MoodleStatusTab.tsx");
  for (const label of ['"READY"', '"WARNING"', '"BLOCKED"', '"NOT VERIFIED"']) assert.ok(tab.includes(`label: ${label}`), label);
  assert.doesNotMatch(tab, /webservice\/rest|wstoken|wsfunction|fetch\(|https?:\/\//);
  assert.match(read("src/api/moodle.ts"), /status: \(\) => http\.get<MoodleStatus>\("\/api\/lms\/moodle\/status"\)/);
  assert.match(read("src/components/admin/lms/LmsIntegrationPage.tsx"), /\{portal === "sa" \? <TabsTrigger value="moodle-status">Moodle status<\/TabsTrigger> : null\}/);
});

test("Moodle L7: no cron job is installed; the operations guide gives examples only", () => {
  const ops = fs.readFileSync(path.join(ROOT, "..", "..", "docs", "architecture", "MOODLE_INTEGRATION_OPERATIONS.md"), "utf8");
  for (const topic of ["Health status", "Token rotation", "Credential expiry and revocation", "Backup and recovery", "Retention and cleanup", "Audit log review", "Failed and uncertain operations"]) {
    assert.ok(ops.includes(topic), topic);
  }
  assert.match(ops, /not installed/i);
  for (const f of fs.readdirSync(path.join(ROOT, "api", "database")).filter((f) => f.endsWith(".php"))) {
    assert.doesNotMatch(read(`api/database/${f}`), /MoodleProgressService::sync|MoodleEnrolmentService::execute|crontab/, f);
  }
});
