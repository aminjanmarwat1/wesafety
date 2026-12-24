const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");

// Stage L6 — Moodle completion tracking & learner progress: the pure checks (moodle-progress.test.php) and scans
// proving the progress feature is read-only towards Moodle, Super Admin only, separate from platform progress and KPIs,
// stores the minimum, and that the browser never calls Moodle. Mocks only; no real Moodle, no database.
const PHP = process.env.TEST_PHP || "C:\\xampp\\php\\php.exe";
const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const code = (s) =>
  s
    .split(/\r?\n/)
    .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
    .join("\n");
const SVC = "api/app/Services/MoodleProgressService.php";
const PURE = "api/app/Services/Lms/Moodle/MoodleProgress.php";
const UI = ["src/components/admin/analytics/MoodleProgressSection.tsx", "src/api/moodle.ts", "src/hooks/useMoodle.ts"];

test("Moodle L6: progress states, identity, percentages, retry and stop rules (53 pure checks)", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(PHP, [path.join(__dirname, "moodle-progress.test.php")], { timeout: 15000 }, (error, stdout) =>
      error ? reject(new Error(stdout || error.message)) : resolve(stdout),
    ),
  );
  assert.match(output, /53 Moodle progress checks passed\./, output);
});

test("Moodle L6: every progress route is Super Admin only, and changes need the CSRF token", () => {
  const routes = read("api/routes/api.php")
    .split(/\r?\n/)
    .filter((l) => l.includes("'/api/lms/moodle/progress"));
  assert.equal(routes.length, 5, routes.join("\n"));
  for (const r of routes) {
    assert.match(r, /\['auth:super_admin'(, 'csrf')?\]\);$/, r);
    if (!r.startsWith("$router->get(")) assert.match(r, /'csrf'\]\);$/, r);
  }
  assert.ok(routes.some((r) => r.startsWith("$router->get('/api/lms/moodle/progress', ")));
  assert.ok(routes.some((r) => r.startsWith("$router->post('/api/lms/moodle/progress/sync', ")));
  assert.ok(routes.some((r) => r.startsWith("$router->delete('/api/lms/moodle/progress/links/{id}', ")));
});

test("Moodle L6: read-only towards Moodle — only the two verified read functions, never a write or completion-status call", () => {
  const svc = code(read(SVC));
  const pure = code(read(PURE));
  // The service asks for a client limited to the two functions, never an enrolment client.
  assert.match(svc, /Moodle::clientFor\(self::CAPABILITY, Progress::REQUIRED_FUNCTIONS\)/);
  assert.doesNotMatch(svc, /clientFor\([^)]*,\s*true\)|->enrolOne\(|ENROL_FUNCTION/);
  assert.match(pure, /public const REQUIRED_FUNCTIONS = \[self::IDENTITY_FUNCTION, self::FUNCTION\];/);
  const calls = [...svc.matchAll(/\$client->call\(|self::read\(\$client, ([\w:]+)/g)].map((m) => m[1]).filter(Boolean);
  assert.deepEqual([...new Set(calls)].sort(), ["Progress::FUNCTION", "Progress::IDENTITY_FUNCTION"]);
  for (const s of [svc, pure]) {
    assert.doesNotMatch(
      s,
      /core_completion_get_course_completion_status|core_completion_get_activities_completion_status|core_grades|gradereport|core_user_create|core_user_update|core_user_delete|enrol_manual|core_completion_mark|core_completion_update|core_message/,
    );
  }
  // No grade, answer, message or last-access field is read from Moodle's answer.
  assert.doesNotMatch(pure, /\$c\[\s*'(grade|grades|lastaccess|answers?|messages?)'/);
  assert.doesNotMatch(pure, /'(lastaccess|grade|grades)'/);
});

test("Moodle L6/L7: gated on the Progress tracking capability (D9), a fresh connection test and both functions", () => {
  const svc = read(SVC);
  assert.match(svc, /public const CAPABILITY = 'progress_tracking';/);
  assert.match(svc, /Moodle::canUse\(self::CAPABILITY\)[\s\S]{0,200}'capability_unusable'/);
  assert.match(svc, /Moodle::connectionTest\(\);\s*if \(!\$ct\['ok'\] \|\| !\$ct\['fresh'\]\)/);
  assert.match(svc, /array_diff\(Progress::REQUIRED_FUNCTIONS, Moodle::testedFunctions\(self::CAPABILITY\)\)/);
  // A refused sync answers 409 before any client is built for traffic, and says nothing was sent.
  assert.match(svc, /Nothing was sent to Moodle\.'[\s\S]{0,400}throw new HttpException\(409, \$msg, null, \$code\);/);
  // One sync at a time.
  assert.match(svc, /'sync_running'\);/);
  assert.match(read("api/database/migrations/038_lms_moodle_progress.sql"), /UNIQUE KEY uq_lms_moodle_progress_syncs_running \(running_slot\)/);
});

test("Moodle L6: a failed read keeps the previous result; identity or mapping failures are unknown", () => {
  const svc = read(SVC);
  assert.match(svc, /private static function saveFailure\([\s\S]*?\$same = [\s\S]*?UPDATE lms_moodle_progress SET enrollment_id = \?, mapping_id = \?, last_error = \?, last_error_at = \?, checked_at = \? WHERE id = \?/);
  assert.match(svc, /'reason' => 'identity_unverified'/);
  for (const r of ["no_link", "link_unreadable", "not_mapped", "mapping_unverified"]) assert.ok(svc.includes(`['${r}', `), r);
  assert.match(svc, /private const UNUSABLE = \['invalid_answer', 'incomplete_answer'\];/);
});

test("Moodle L6: stores the minimum — no email, name, grade, answer or completion date column", () => {
  const up = read("api/database/migrations/038_lms_moodle_progress.sql");
  const columns = code(up).replace(/--.*$/gm, "");
  assert.doesNotMatch(columns, /\b(email|full_?name|first_?name|last_?name|grade|answer|message_body|lastaccess|last_access|completion_date|completed_at|token)\b/i);
  assert.match(up, /CHECK \(percentage IS NULL OR \(percentage >= 0 AND percentage <= 100 AND state IN \('complete', 'incomplete'\)\)\)/);
  assert.match(up, /CHECK \(state IN \('complete', 'incomplete', 'unavailable', 'unknown'\)\)/);
  assert.match(up, /UNIQUE KEY uq_lms_moodle_progress_pair \(student_id, platform_course_id\)/);
  assert.match(up, /retention_days BETWEEN 30 AND 1825/);
  // The service never selects or returns the learner's email except to compare it in memory.
  const svc = code(read(SVC));
  assert.equal((svc.match(/s\.email/g) || []).length, 1);
  // Kept in memory only, for the identity comparison: never in a stored row or a response.
  assert.deepEqual(svc.match(/'email' =>[^,]*/g), ["'email' => $r['email']"]);
  assert.match(svc, /\$byUser\[\$uid\] \?\?= \['email' => \$r\['email'\]/);
});

test("Moodle L6: views, syncs, links and retention changes are audited (counts only, no learner data)", () => {
  const svc = read(SVC);
  for (const a of ["lms.moodle_progress_viewed", "lms.moodle_progress_sync", "lms.moodle_progress_link_created", "lms.moodle_progress_link_deleted", "lms.moodle_progress_settings_updated"]) {
    assert.ok(svc.includes(`'${a}'`), a);
  }
  assert.match(svc, /'lms\.moodle_progress_viewed', [^;]*\['rows' => count\(\$rows\), 'filter' => \$filter\]\);/);
  assert.match(svc, /'lms\.moodle_progress_link_created', [^;]*\['linkId' => \$id\]\);/);
});

test("Moodle L6: kept apart from platform progress and KPIs; nothing goes to WeSafety", () => {
  const svc = code(read(SVC));
  assert.doesNotMatch(svc, /UPDATE enrollments|INSERT INTO enrollments|e\.progress|enrollments\.progress|kpi|wesafety/i);
  for (const f of ["api/app/Services/AnalyticsService.php", "api/app/Services/DashboardService.php", "api/app/Services/ReportService.php"]) {
    assert.doesNotMatch(read(f), /lms_moodle_progress/, f);
  }
  assert.doesNotMatch(read("../wesafety/public/tst-kpi-module.js"), /moodle_progress|moodle\/progress/i);
});

test("Moodle L6: the progress UI talks only to the platform API, never to Moodle", () => {
  for (const f of UI) {
    const s = read(f);
    assert.doesNotMatch(s, /webservice\/rest|wstoken|wsfunction|moodlewsrestformat|core_enrol_|core_course_|core_user_|core_completion_|enrol_manual/, f);
    assert.doesNotMatch(s, /https?:\/\//, `${f} must not hold an absolute URL`);
  }
  const api = read("src/api/moodle.ts");
  for (const p of ["/api/lms/moodle/progress", "/api/lms/moodle/progress/sync", "/api/lms/moodle/progress/settings", "/api/lms/moodle/progress/links"]) {
    assert.ok(api.includes(`"${p}"`), p);
  }
  const ui = read("src/components/admin/analytics/MoodleProgressSection.tsx");
  assert.match(ui, /Source: \$\{d\.source\.label\}/);
  assert.match(ui, /Not provided by Moodle/);
});

test("Moodle L6: the Moodle Progress section is offered in the Super Admin portal only", () => {
  const page = read("src/components/admin/analytics/AnalyticsPage.tsx");
  assert.match(page, /const tabs = \(moodle \? \[\.\.\.SECTIONS, MOODLE_SECTION\] : SECTIONS\)\.concat\(\s*moodle \? \[MOODLE_PROGRESS_SECTION\] : \[\],?\s*\);/);
  assert.match(read("src/routes/_shell.analytics.index.tsx"), /moodle/);
  assert.doesNotMatch(read("src/routes/admin._shell.analytics.index.tsx"), /moodle/);
  const meta = read("src/components/admin/analytics/analyticsMeta.ts");
  assert.match(meta, /id: "moodle-progress",\s*label: "Moodle Progress",/);
});

test("Moodle L6: migration 038 is additive and its rollback removes only the L6 tables", () => {
  const up = read("api/database/migrations/038_lms_moodle_progress.sql");
  assert.doesNotMatch(up, /^\s*(DROP|ALTER|TRUNCATE|DELETE|UPDATE|RENAME)\b/im);
  assert.equal((up.match(/CREATE TABLE IF NOT EXISTS/g) || []).length, 4);
  const down = read("api/database/rollbacks/038_lms_moodle_progress.rollback.sql");
  const drops = [...down.matchAll(/DROP TABLE IF EXISTS (\w+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(drops, ["lms_moodle_learner_links", "lms_moodle_progress", "lms_moodle_progress_settings", "lms_moodle_progress_syncs"]);
  const statements = down.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("--"));
  assert.equal(statements.length, 5, statements.join("\n"));
  assert.doesNotMatch(statements.join("\n"), /lms_operations|lms_moodle_enrolment|lms_moodle_course_map|orders|enrollments\b|students/i);
});

test("Moodle L6/L7: the sync is manual — no cron job, no scheduler; hard limits of 200 learners and 240 seconds (D13)", () => {
  assert.match(read("api/config/app.php"), /'progress_max_learners' => max\(1, min\(200, Env::int\('LMS_PROGRESS_MAX_LEARNERS', 200\)\)\)/);
  assert.match(read("api/config/app.php"), /'progress_time_limit_seconds' => max\(5, min\(240, Env::int\('LMS_PROGRESS_TIME_LIMIT_SECONDS', 240\)\)\)/);
  assert.match(read("api/.env.example"), /^LMS_PROGRESS_MAX_LEARNERS=200$/m);
  assert.match(read("api/.env.example"), /^LMS_PROGRESS_TIME_LIMIT_SECONDS=240$/m);
  const svc = read(SVC);
  // The service clamps again (configuration may only lower the limits)...
  assert.match(svc, /public const HARD_MAX_LEARNERS = 200;/);
  assert.match(svc, /public const HARD_MAX_SECONDS = 240;/);
  assert.match(svc, /min\(self::HARD_MAX_LEARNERS, \(int\) Config::get\('app\.lms\.progress_max_learners'/);
  assert.match(svc, /min\(self::HARD_MAX_SECONDS, \(int\) Config::get\('app\.lms\.progress_time_limit_seconds'/);
  // ...and starts no read that could end after the limit (the worst case of a read with its retries is reserved).
  assert.match(svc, /\$deadline = \$t0 \+ self::timeLimitSeconds\(\) \* 1_000_000_000 - self::worstReadNs\(\);/);
  assert.equal((svc.match(/if \(hrtime\(true\) > \$deadline\) \{/g) || []).length, 2);
  assert.match(read("api/database/lms-retention.php"), /MoodleProgressService::purgeOld\(\)/);
  for (const f of fs.readdirSync(path.join(ROOT, "api/database")).filter((f) => f.endsWith(".php"))) {
    if (f === "lms-retention.php") continue;
    assert.doesNotMatch(read(`api/database/${f}`), /MoodleProgressService::sync/, f);
  }
});
