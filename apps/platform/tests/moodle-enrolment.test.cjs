const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");

// Stage L5 — controlled Moodle enrolment execution: the pure checks (moodle-enrolment.test.php) and scans proving the
// routes are Super Admin only, the execution switch is off by default and never settable from the browser, the client
// sends only roleid/userid/courseid through one guarded method, the browser never calls Moodle, and only the L5
// service records ownership. Mocks only; no real Moodle, no database.
const PHP = process.env.TEST_PHP || "C:\\xampp\\php\\php.exe";
const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const L5_UI = [
  "src/components/admin/lms/MoodleEnrolmentsTab.tsx",
  "src/api/moodle.ts",
  "src/hooks/useMoodle.ts",
];

test("Moodle L5: eligibility, identity, decision, failure handling and enrolOne (46 pure checks; enrolOne blocked by D7)", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(PHP, [path.join(__dirname, "moodle-enrolment.test.php")], { timeout: 15000 }, (error, stdout) =>
      error ? reject(new Error(stdout || error.message)) : resolve(stdout),
    ),
  );
  assert.match(output, /46 Moodle enrolment checks passed\./, output);
});

test("Moodle L5: every enrolment route is Super Admin only, csrf on changes", () => {
  const routes = read("api/routes/api.php")
    .split(/\r?\n/)
    .filter((l) => l.includes("'/api/lms/moodle/enrolments"));
  assert.equal(routes.length, 6, routes.join("\n"));
  for (const r of routes) {
    assert.match(r, /\['auth:super_admin'(, 'csrf')?\]\);$/, r);
    if (!/\$router->get\(/.test(r)) assert.match(r, /'csrf'/, r);
    assert.doesNotMatch(r, /unenrol|delete|users/i, r);
  }
  // No route of any kind changes or removes an enrolment or account.
  assert.doesNotMatch(read("api/routes/api.php"), /'\/api\/lms\/moodle[^']*(unenrol|suspend|reactivate)/i);
});

test("Moodle L5: the execution switch is a server setting, off by default, never written by the API", () => {
  assert.match(read("api/config/app.php"), /'enrolment_execution_allowed' => Env::bool\('LMS_ENROLMENT_EXECUTION_ALLOWED', false\)/);
  assert.match(read("api/.env.example"), /^LMS_ENROLMENT_EXECUTION_ALLOWED=false$/m);
  assert.match(read("api/.env.example"), /^LMS_INTEGRATION_ALLOWED=false$/m);
  const svc = read("api/app/Services/MoodleEnrolmentService.php");
  assert.match(svc, /Config::get\('app\.lms\.enrolment_execution_allowed', false\) === true/);
  assert.doesNotMatch(svc, /enrolment_execution_allowed'\s*=>|putenv|\$_ENV\[/);
  assert.doesNotMatch(read("api/database/migrations/037_lms_moodle_enrolment_requests.sql"), /execution_allowed/);
  // Execute refuses (409) before anything else while the switch is off.
  assert.match(svc, /if \(!self::executionAllowed\(\)\) \{[\s\S]{0,900}?'execution_off'\);/);
});

test("Moodle L7 (D7): sending is blocked until an atomic enrol function is verified — in the client and the service", () => {
  const c = read("api/app/Services/Lms/Moodle/MoodleClient.php");
  assert.match(c, /public const ATOMIC_ENROL_FUNCTION = null;/);
  // enrolOne() refuses first, before the switch, the client check or anything sent.
  assert.match(c, /public function enrolOne\([^)]*\): void\s*\{\s*\$this->meta = [^;]+;\s*if \(self::ATOMIC_ENROL_FUNCTION === null\) \{\s*throw new MoodleException\([\s\S]{0,400}?'atomic_function_required'\);/);
  const svc = read("api/app/Services/MoodleEnrolmentService.php");
  // execute(): switch check, then the D7 refusal — before assertSendable, the lock, re-validation, the claim and the send.
  const exec = svc.slice(svc.indexOf("public static function execute("), svc.indexOf("private static function assertSendable("));
  const d7 = exec.indexOf("if (!self::atomicAvailable()) {");
  assert.ok(d7 > exec.indexOf("if (!self::executionAllowed()) {") && d7 < exec.indexOf("self::assertSendable($r);"), "D7 refusal must come right after the switch check");
  assert.match(exec, /if \(!self::atomicAvailable\(\)\) \{[\s\S]{0,900}?'atomic_function_required'\);/);
  assert.match(svc, /'canExecute' => in_array\(\$r\['state'\], self::OPEN, true\) && self::executionAllowed\(\) && self::atomicAvailable\(\),/);
  // Existing-enrolment inspection is still a mandatory check, never bypassed.
  assert.match(svc, /\$add\('inspection', 'Existing Moodle enrolment', \$notFound,/);
});

test("Moodle L5: the client sends the enrol function only through enrolOne, with roleid/userid/courseid only", () => {
  const c = read("api/app/Services/Lms/Moodle/MoodleClient.php");
  assert.match(
    c,
    /public const FORBIDDEN = \[\s*'core_user_create_users', 'core_user_update_users', 'core_user_delete_users',\s*'enrol_manual_enrol_users', 'enrol_manual_unenrol_users',\s*\];/,
  );
  assert.match(c, /\['enrolments' => \[0 => \['roleid' => \$roleId, 'userid' => \$moodleUserId, 'courseid' => \$moodleCourseId\]\]\]/);
  const code = c
    .split(/\r?\n/)
    .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
    .join("\n");
  assert.doesNotMatch(code, /timestart|timeend|'suspend'/);
  assert.doesNotMatch(c, /enrol_manual_unenrol_users'\s*,\s*\$|core_user_create_users'\s*,\s*\$/);
  // Only the L5 service asks for an enrolment client, and the enrol function is added only for course_enrolment.
  const integration = read("api/app/Services/MoodleIntegrationService.php");
  assert.match(integration, /if \(\$enrol && \$key === 'course_enrolment'\) \{\s*\$allowed\[\] = MoodleClient::ENROL_FUNCTION;/);
  const callers = [];
  for (const dir of ["api/app/Services", "api/app/Controllers"]) {
    const walk = (d) =>
      fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach((e) => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith(".php") && /clientFor\([^)]*,\s*true\)|->enrolOne\(/.test(read(p))) callers.push(p.replace(/\\/g, "/"));
      });
    walk(dir);
  }
  assert.deepEqual(callers, ["api/app/Services/MoodleEnrolmentService.php"]);
});

test("Moodle L5: ownership is recorded only by the L5 service, after a confirmed success", () => {
  for (const f of ["api/app/Controllers/MoodleController.php", "api/app/Services/MoodleCourseService.php"]) {
    assert.doesNotMatch(read(f), /Ownership::record\(|MoodleEnrolmentOwnership::record\(/, f);
  }
  const svc = read("api/app/Services/MoodleEnrolmentService.php");
  assert.equal((svc.match(/Ownership::record\(/g) || []).length, 1);
  // record() is reached only from succeed(), which first marks the ledger and the request succeeded.
  assert.match(svc, /private static function succeed\([\s\S]*?status = 'succeeded'[\s\S]*?self::finish\(\$id, 'succeeded'[\s\S]*?Ownership::record\(/);
  // An existing enrolment found by reconciliation without Moodle's confirmation is never owned.
  assert.match(svc, /\$ins\['status'\] === Inspect::EXISTING && \$confirmed && \$ins\['state'\] === 'active'/);
});

test("Moodle L5: the enrolments UI talks only to the platform API, never to Moodle", () => {
  for (const f of L5_UI) {
    const s = read(f);
    assert.doesNotMatch(s, /webservice\/rest|wstoken|wsfunction|moodlewsrestformat|core_enrol_|core_course_|core_user_|enrol_manual/, f);
    assert.doesNotMatch(s, /https?:\/\//, `${f} must not hold an absolute URL`);
  }
  const ui = read("src/components/admin/lms/MoodleEnrolmentsTab.tsx");
  assert.doesNotMatch(ui, /executionAllowed\s*[:=]|setExecution|LMS_ENROLMENT_EXECUTION_ALLOWED=/);
  const api = read("src/api/moodle.ts");
  for (const p of ["/api/lms/moodle/enrolments", "/api/lms/moodle/enrolments/settings"]) assert.ok(api.includes(`"${p}"`), p);
  for (const p of ["validate", "execute", "reconcile"]) assert.ok(api.includes(`/api/lms/moodle/enrolments/\${id}/${p}`), p);
});

test("Moodle L5: the Moodle enrolments tab is offered in the Super Admin portal only", () => {
  const page = read("src/components/admin/lms/LmsIntegrationPage.tsx");
  assert.match(page, /portal === "sa" \? <TabsTrigger value="moodle-enrolments">Moodle enrolments<\/TabsTrigger> : null/);
  assert.match(page, /portal === "sa" \? \(\s*<TabsContent value="moodle-enrolments"/);
  // The import line (name + file) and the one use inside the Super Admin-only TabsContent.
  assert.equal((page.match(/<MoodleEnrolmentsTab \/>/g) || []).length, 1);
});

test("Moodle L5: migration 037 is additive and its rollback removes only the L5 tables", () => {
  const up = read("api/database/migrations/037_lms_moodle_enrolment_requests.sql");
  assert.doesNotMatch(up, /^\s*(DROP|ALTER|TRUNCATE|DELETE|UPDATE|RENAME)\b/im);
  assert.equal((up.match(/CREATE TABLE IF NOT EXISTS/g) || []).length, 3);
  assert.match(up, /UNIQUE KEY uq_lms_moodle_enrolment_requests_key \(operation_key\)/);
  assert.match(up, /UNIQUE KEY uq_lms_moodle_enrolment_requests_live \(live_pair\)/);
  const down = read("api/database/rollbacks/037_lms_moodle_enrolment_requests.rollback.sql");
  const drops = [...down.matchAll(/DROP TABLE IF EXISTS (\w+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(drops, ["lms_moodle_enrolment_request_events", "lms_moodle_enrolment_requests", "lms_moodle_enrolment_settings"]);
  const statements = down
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith("--"));
  assert.equal(statements.length, 4, statements.join("\n"));
  assert.doesNotMatch(statements.join("\n"), /lms_operations|lms_moodle_enrolment_ownership|orders|enrollments\b|students/i);
});
