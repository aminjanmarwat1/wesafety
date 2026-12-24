const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");

// Stage L3 — Moodle read-only reporting: the pure validation and consistency checks (moodle-reporting.test.php), and
// scans proving the Moodle Analytics code never calls Moodle from the browser and never fills in a missing figure.
// Mocks only; no real Moodle, no database.
const PHP = process.env.TEST_PHP || "C:\\xampp\\php\\php.exe";
const SRC = path.join(__dirname, "..", "src");
const read = (p) => fs.readFileSync(path.join(SRC, p), "utf8");
const L3_UI = [
  "components/admin/analytics/MoodleAnalyticsSection.tsx",
  "components/admin/lms/MoodleReportingCard.tsx",
  "api/moodle.ts",
  "hooks/useMoodle.ts",
];

test("Moodle L3: report validation, zero vs unavailable, consistency, retry and stop rules (53 pure checks)", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(PHP, [path.join(__dirname, "moodle-reporting.test.php")], { timeout: 15000 }, (error, stdout) =>
      error ? reject(new Error(stdout || error.message)) : resolve(stdout),
    ),
  );
  assert.match(output, /53 Moodle reporting checks passed\./, output);
});

test("Moodle L3: the Analytics code talks only to the platform API, never to Moodle", () => {
  for (const f of L3_UI) {
    const s = read(f);
    assert.doesNotMatch(s, /webservice\/rest|wstoken|wsfunction|moodlewsrestformat|core_reportbuilder/, f);
    assert.doesNotMatch(s, /https?:\/\//, `${f} must not hold an absolute URL`);
  }
  assert.match(read("api/moodle.ts"), /"\/api\/lms\/moodle\/reporting"/);
  assert.match(read("api/moodle.ts"), /"\/api\/lms\/moodle\/reporting\/sync"/);
});

test("Moodle L3: a missing Moodle figure is never shown as 0 (no ?? 0 / || 0 fallbacks)", () => {
  const s = read("components/admin/analytics/MoodleAnalyticsSection.tsx");
  assert.doesNotMatch(s, /\?\?\s*0\b|\|\|\s*0\b/);
  assert.match(s, /Unavailable/);
  assert.match(s, /Source: \$\{r\.source\.label\}/);
});

test("Moodle L3: the Moodle section is offered by the Super Admin analytics route only", () => {
  const sa = read("routes/_shell.analytics.index.tsx");
  const admin = read("routes/admin._shell.analytics.index.tsx");
  assert.match(sa, /\bmoodle\s*\n?\s*\/>/);
  assert.doesNotMatch(admin, /moodle/i);
  const page = read("components/admin/analytics/AnalyticsPage.tsx");
  assert.match(page, /moodle = false/);
  assert.match(page, /moodle \? \[\.\.\.SECTIONS, MOODLE_SECTION\] : SECTIONS/);
});
