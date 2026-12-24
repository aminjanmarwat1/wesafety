import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Demo-record cleanup acceptance on the guarded disposable database only: fingerprint the fresh seed, add
// genuine records through the real API, then plan → refusals → dry run → commit → readback.
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Guarded isolated API runner required");
process.env.DB_DATABASE = "tst_partner_platform_test";
const ROOT = "C:/xampp/htdocs/nexus-tst-loyalty-main";
const PHP = "C:/xampp/php/php.exe";
let passed = 0;
const check = (value, label, extra) => {
  assert.ok(
    value,
    `${label}${extra === undefined ? "" : " " + JSON.stringify(extra).slice(0, 600)}`,
  );
  passed++;
  console.log("PASS " + label);
};
const sql = (q) =>
  execFileSync(
    "C:/xampp/mysql/bin/mysql.exe",
    [
      "--protocol=TCP",
      "--host=127.0.0.1",
      "--port=3306",
      "--user=root",
      "--batch",
      "--skip-column-names",
      "tst_partner_platform_test",
      "-e",
      q,
    ],
    { encoding: "utf8" },
  ).trim();
const tool = (args, env = {}) =>
  spawnSync(PHP, [`${ROOT}/api/database/demo-cleanup.php`, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 300000,
  });
function client() {
  const jar = {};
  return async (method, p, body) => {
    const headers = {
      Origin: "http://localhost:2027",
      "Content-Type": "application/json",
      Cookie: Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join("; "),
    };
    if (jar.tst_csrf && method !== "GET") headers["X-CSRF-Token"] = jar.tst_csrf;
    const response = await fetch(process.env.API + p, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [key, value] = cookie.split(";")[0].split("=");
      jar[key] = value;
    }
    return { status: response.status, ...(await response.json().catch(() => ({}))) };
  };
}

// 1. Fingerprint the fresh seed (the runner reset and seeded just before this suite).
const fp = execFileSync(PHP, [`${ROOT}/audit/seed-fingerprint.php`], { encoding: "utf8" });
check(/1 passed, 0 failed/.test(fp), "seed fingerprint recorded from a fresh disposable seed", fp);
const fingerprint = JSON.parse(
  fs.readFileSync(`${ROOT}/api/database/seed-fingerprint.json`, "utf8"),
);
check(
  fingerprint.users.length >= 25 &&
    fingerprint.students.length >= 45 &&
    fingerprint.courses.length >= 13 &&
    !fingerprint.users.some((u) => u.role === "super_admin") &&
    !/password|\$2y\$/i.test(JSON.stringify(fingerprint)),
  "fingerprint covers demo staff, students and courses; no owner account and no credentials",
);

// 2. Genuine records created through the real API.
const sa = client();
let r = await sa("POST", "/api/auth/admin-login", {
  email: "admin@tstpartner.com",
  password: "Admin@123",
});
assert.equal(r.status, 200);
r = await sa("POST", "/api/team", {
  name: "Real Staff Member",
  email: "real.staff@tstpartner.com",
  phone: "+92 300 7654321",
  department: "Sales",
  jobTitle: "Sales Coordinator",
  role: "sales_agent",
  status: "active",
  username: "real_staff",
  password: "Strong@Pass123",
});
check(r.status === 201, "genuine staff member created", r);
const student = (first, email, enrollments) => ({
  firstName: first,
  lastName: "Genuine",
  email,
  phone: "+92 300 4455" + String(Math.floor(Math.random() * 900) + 100),
  dateOfBirth: "1999-04-02",
  gender: "female",
  address: {
    line1: "House 5",
    line2: "",
    city: "Lahore",
    province: "Punjab",
    postalCode: "54000",
    country: "Pakistan",
  },
  status: "active",
  studentType: "individual",
  enrollments,
  notes: "",
  temporaryPassword: `${first}#Temp2026`,
});
r = await sa(
  "POST",
  "/api/students",
  student("Rida", "rida.genuine@tstlearners.pk", [{ courseId: "iosh-ws", intake: "2026-10" }]),
);
check(r.status === 201, "genuine student enrolled in a demo course", r);
const genuineEnrolled = r.data.id;
r = await sa("POST", "/api/students", student("Sana", "sana.genuine@tstlearners.pk", []));
check(r.status === 201, "genuine standalone student created", r);
const genuineSolo = r.data.id;
// A staff-made rule for a demo course: the course cascade would delete it, so the course must wait for review.
sql(
  "INSERT INTO commission_rules (name, applies_to, course_id, rate_type, rate, status, priority) VALUES ('Genuine staff rule for First Aid', 'affiliate', (SELECT id FROM courses WHERE code='first-aid'), 'percent', 9.00, 'active', 0)",
);

const appendOnly = [
  "wallets",
  "wallet_transactions",
  "payout_requests",
  "payout_transactions",
  "loyalty_transactions",
  "loyalty_redemptions",
  "sales_orders",
  "sales_lead_activities",
  "sales_follow_ups",
];
const counts = () =>
  Object.fromEntries(appendOnly.map((t) => [t, Number(sql(`SELECT COUNT(*) FROM ${t}`))]));
const ledgerBefore = counts();
const all = () =>
  sql(
    "SELECT (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM students),(SELECT COUNT(*) FROM courses),(SELECT COUNT(*) FROM enrollments),(SELECT COUNT(*) FROM orders)",
  );
const owner = () =>
  sql(
    "SELECT CONCAT(id,'/',status,'/',IFNULL(deleted_at,'-'),'/',is_protected) FROM users WHERE email='admin@tstpartner.com'",
  );
const ownerBefore = owner();

// 3. Plan (read only).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "demo-cleanup-"));
const planFile = path.join(dir, "plan.json");
const beforePlan = all();
let run = tool(["--make-plan", `--out=${planFile}`]);
check(run.status === 0, "plan made", run.stderr);
check(all() === beforePlan, "planning wrote nothing");
const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
const find = (table, label) => plan.candidates.find((c) => c.table === table && c.label === label);
check(
  !plan.candidates.some((c) => c.table === "users" && /super_admin/.test(c.label)),
  "super admin is never a candidate",
);
check(
  !find("students", genuineEnrolled) && !find("students", genuineSolo),
  "genuine students are not candidates",
);
check(
  !plan.candidates.some(
    (c) =>
      c.table === "users" &&
      c.id === Number(sql("SELECT id FROM users WHERE email='real.staff@tstpartner.com'")),
  ),
  "genuine staff member is not a candidate",
);
check(
  /conflict/.test(find("courses", "iosh-ws")?.action ?? ""),
  "demo course with a genuine enrollment is held for review",
  find("courses", "iosh-ws"),
);
check(
  /conflict/.test(find("courses", "first-aid")?.action ?? ""),
  "demo course whose cascade would take a staff-made rule is held for review",
  find("courses", "first-aid"),
);
check(
  plan.candidates.filter((c) => c.table === "commission_rules" && c.match === "confirmed")
    .length === 5,
  "seeded commission rules are confirmed by name, rate and notes together",
  plan.summary.commission_rules,
);
check(
  plan.candidates.filter((c) => c.match === "confirmed").length >= 70 &&
    plan.candidates.some((c) => c.action === "hard_delete") &&
    plan.candidates.some((c) => c.action === "soft_remove"),
  "confirmed demo records get hard-delete or soft-remove actions",
  plan.summary,
);
check(
  plan.candidates
    .filter((c) => c.action === "soft_remove")
    .every((c) => Object.keys(c.appendOnlyRows).length + Object.keys(c.historyRows).length > 0) &&
    plan.candidates
      .filter((c) => c.action === "hard_delete")
      .every((c) => Object.keys(c.appendOnlyRows).length + Object.keys(c.historyRows).length === 0),
  "soft removal exactly where append-only ledgers or audit history name the record; hard delete only without them",
);
const planText = fs.readFileSync(planFile, "utf8");
check(
  !/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z.]{2,}/i.test(planText) &&
    !/\$2y\$|password_hash|full_name/.test(planText),
  "plan exports no emails, names or credentials",
);

// 4. Refusals and dry run.
run = tool([`--apply-plan=${planFile}`]);
check(
  run.status === 1 && /backup/.test(run.stderr),
  "apply without a backup is refused",
  run.stderr,
);
const backup = path.join(dir, "backup.sql");
fs.writeFileSync(
  backup,
  execFileSync("C:/xampp/mysql/bin/mysqldump.exe", [
    "--protocol=TCP",
    "--host=127.0.0.1",
    "--port=3306",
    "--user=root",
    "--single-transaction",
    "--routines",
    "--triggers",
    "tst_partner_platform_test",
  ]),
);
run = tool([`--apply-plan=${planFile}`, `--backup=${backup}`, "--commit"], {
  APP_ENV: "production",
});
check(
  run.status === 1 && /production/.test(run.stderr),
  "apply is refused with APP_ENV=production",
  run.stderr,
);
run = tool([`--apply-plan=${planFile}`, `--backup=${backup}`]);
check(
  run.status === 0 && /DRY RUN/.test(run.stdout),
  "dry run reports and rolls back",
  run.stdout + run.stderr,
);
check(
  all() === beforePlan && JSON.stringify(counts()) === JSON.stringify(ledgerBefore),
  "dry run changed nothing",
);
// Someone edits a demo staff record after the plan was reviewed: it is no longer a full seed match.
sql(
  "UPDATE users SET job_title='Support Specialist (kept)' WHERE email='hina.malik@tstpartner.com'",
);
const stale = tool([`--apply-plan=${planFile}`, `--backup=${backup}`, "--commit"]);
check(
  stale.status === 1 && /changed since/.test(stale.stderr),
  "a stale plan is refused: the database changed after review",
  stale.stderr,
);
check(all() === beforePlan, "the refused apply changed nothing");

// 5. Commit a fresh, reviewed plan (the edited staff record is now a review item and stays).
run = tool(["--make-plan", `--out=${planFile}`]);
assert.equal(run.status, 0, run.stderr);
const committedPlan = JSON.parse(fs.readFileSync(planFile, "utf8"));
run = tool([`--apply-plan=${planFile}`, `--backup=${backup}`, "--commit"]);
check(
  run.status === 0 && /COMMITTED/.test(run.stdout),
  "approved plan committed in one transaction",
  run.stdout + run.stderr,
);
const report = JSON.parse(run.stdout);
// Sample record-level inventory from an identically seeded disposable database (no names, emails or balances).
fs.writeFileSync(
  `${ROOT}/audit/demo-cleanup-disposable-plan.json`,
  JSON.stringify(
    {
      note: "Disposable test database, not the working database",
      plan: committedPlan,
      applyReport: report,
    },
    null,
    2,
  ) + "\n",
);
console.log("plan summary", JSON.stringify(committedPlan.summary));
console.log(
  "apply report",
  JSON.stringify({ hardDeletedRows: report.hardDeletedRows, softRemoved: report.softRemoved }),
);
check(report.problems.length === 0, "post-checks passed", report.problems);
check(JSON.stringify(counts()) === JSON.stringify(ledgerBefore), "append-only ledgers untouched");
check(owner() === ownerBefore, "owner Super Admin untouched");
check(
  sql(
    "SELECT COUNT(*) FROM users WHERE email='hina.malik@tstpartner.com' AND deleted_at IS NULL",
  ) === "1",
  "a record that no longer fully matches the seed is kept for review, not removed",
);
r = await client()("POST", "/api/auth/admin-login", {
  email: "admin@tstpartner.com",
  password: "Admin@123",
});
check(r.status === 200, "owner Super Admin can still sign in");
r = await client()("POST", "/api/auth/login", {
  email: "manager@tstpartner.com",
  password: "Manager@123",
});
check(r.status !== 200, "a removed demo staff account can no longer sign in", r.status);
check(
  sql(
    `SELECT COUNT(*) FROM students WHERE student_code IN ('${genuineEnrolled}','${genuineSolo}') AND deleted_at IS NULL`,
  ) === "2" &&
    sql(
      `SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id=e.student_id WHERE s.student_code='${genuineEnrolled}'`,
    ) === "1" &&
    sql(
      "SELECT COUNT(*) FROM users WHERE email='real.staff@tstpartner.com' AND deleted_at IS NULL",
    ) === "1",
  "genuine staff, students and the genuine enrollment are preserved",
);
const confirmedStudents = committedPlan.candidates.filter(
  (c) =>
    c.table === "students" &&
    c.match === "confirmed" &&
    c.action !== "none (conflict with genuine records — review)",
);
check(
  confirmedStudents.length >= 45 &&
    sql(
      `SELECT COUNT(*) FROM students WHERE deleted_at IS NULL AND student_code IN (${confirmedStudents.map((c) => `'${c.label}'`).join(",")})`,
    ) === "0",
  "every actioned demo student is gone or archived",
);

// 6. Application flows after cleanup.
r = await sa("GET", "/api/students?per_page=100");
const listed = (r.data?.items ?? r.data?.data ?? []).map((s) => s.id);
check(
  r.status === 200 &&
    listed.includes(genuineEnrolled) &&
    listed.includes(genuineSolo) &&
    !listed.some((id) => confirmedStudents.some((c) => c.label === id)),
  "student list shows genuine learners only",
  listed,
);
r = await sa("GET", "/api/team?per_page=100");
const team = JSON.stringify(r.data);
const managerPlan = committedPlan.candidates.find(
  (c) =>
    c.table === "users" &&
    c.id === Number(sql("SELECT id FROM users WHERE email='manager@tstpartner.com'")),
);
check(
  r.status === 200 &&
    team.includes("real.staff@tstpartner.com") &&
    !team.includes("manager@tstpartner.com") &&
    !team.includes("ahmed.khan@tstpartner.com"),
  "team list shows genuine staff only",
  {
    status: r.status,
    keys: Object.keys(r.data ?? {}),
    team: team.slice(0, 400),
    managerPlan,
    managerRow: sql(
      "SELECT CONCAT(status,'/',IFNULL(deleted_at,'-')) FROM users WHERE email='manager@tstpartner.com'",
    ),
  },
);
r = await sa("GET", "/api/courses?per_page=100&status=all");
const liveCourses = (r.data?.items ?? []).filter((c) => c.status !== "archived").map((c) => c.code);
check(
  r.status === 200 &&
    liveCourses.length === 2 &&
    liveCourses.includes("iosh-ws") &&
    liveCourses.includes("first-aid"),
  "only the demo courses held for review are still live",
  liveCourses,
);
check(
  sql("SELECT COUNT(*) FROM commission_rules WHERE name='Genuine staff rule for First Aid'") ===
    "1",
  "the staff-made rule survives",
);
run = tool(["--make-plan", `--out=${planFile}`]);
const replan = JSON.parse(fs.readFileSync(planFile, "utf8"));
check(
  !replan.candidates.some((c) => c.action === "hard_delete"),
  "re-planning finds nothing left to delete",
);
fs.rmSync(dir, { recursive: true, force: true });
console.log(`${passed} passed, 0 failed`);
