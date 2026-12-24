const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");

// Stage L4 — Moodle course catalogue, course mapping and read-only enrolment inspection: the pure checks
// (moodle-courses.test.php) and scans proving the browser never calls Moodle, the routes are Super Admin only, and
// nothing reachable over HTTP enrols anyone or records enrolment ownership. Mocks only; no real Moodle, no database.
const PHP = process.env.TEST_PHP || "C:\\xampp\\php\\php.exe";
const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const L4_UI = ["src/components/admin/lms/MoodleCoursesTab.tsx", "src/api/moodle.ts", "src/hooks/useMoodle.ts"];

test("Moodle L4: catalogue validation, participant list reading, EXISTING / NOT_FOUND / UNKNOWN (52 pure checks)", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(PHP, [path.join(__dirname, "moodle-courses.test.php")], { timeout: 15000 }, (error, stdout) =>
      error ? reject(new Error(stdout || error.message)) : resolve(stdout),
    ),
  );
  assert.match(output, /52 Moodle course checks passed\./, output);
});

test("Moodle L4: the Moodle courses UI talks only to the platform API, never to Moodle", () => {
  for (const f of L4_UI) {
    const s = read(f);
    assert.doesNotMatch(s, /webservice\/rest|wstoken|wsfunction|moodlewsrestformat|core_enrol_|core_course_|enrol_manual/, f);
    assert.doesNotMatch(s, /https?:\/\//, `${f} must not hold an absolute URL`);
  }
  const api = read("src/api/moodle.ts");
  for (const p of ["/api/lms/moodle/courses", "/api/lms/moodle/courses/catalogue/refresh", "/api/lms/moodle/courses/inspect"]) {
    assert.ok(api.includes(`"${p}"`), p);
  }
});

test("Moodle L4: the Moodle courses tab is offered in the Super Admin portal only", () => {
  const page = read("src/components/admin/lms/LmsIntegrationPage.tsx");
  assert.match(page, /portal === "sa" \? <TabsTrigger value="moodle-courses">/);
  assert.match(page, /portal === "sa" \? \(\s*<TabsContent value="moodle-courses"/);
  assert.match(read("src/routes/admin._shell.lms.tsx"), /portal="admin"/);
  assert.match(read("src/routes/_shell.lms.tsx"), /portal="sa"/);
});

test("Moodle L4: every new route is Super Admin only (csrf on changes) and none enrols or records ownership", () => {
  const routes = read("api/routes/api.php").split(/\r?\n/).filter((l) => l.includes("'/api/lms/moodle/courses"));
  assert.equal(routes.length, 8, routes.join("\n"));
  for (const r of routes) {
    assert.match(r, /\['auth:super_admin'(, 'csrf')?\]\);$/, r);
    if (!/\$router->get\(/.test(r)) assert.match(r, /'csrf'/, r);
    assert.doesNotMatch(r, /enrol(?!ment)|unenrol|ownership/i, r);
  }
  for (const f of ["api/app/Controllers/MoodleController.php", "api/app/Services/MoodleCourseService.php"]) {
    assert.doesNotMatch(read(f), /Ownership::record\(|MoodleEnrolmentOwnership::record\(/, f);
  }
  // The client still refuses every enrolment and account function (Stage L1 list unchanged).
  assert.match(read("api/app/Services/Lms/Moodle/MoodleClient.php"), /public const FORBIDDEN = \[\s*'core_user_create_users', 'core_user_update_users', 'core_user_delete_users',\s*'enrol_manual_enrol_users', 'enrol_manual_unenrol_users',\s*\];/);
});
