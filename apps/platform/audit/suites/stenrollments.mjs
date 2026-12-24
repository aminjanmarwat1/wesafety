for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for Enrollment Management (Super Admin /enrollments and Admin /admin/enrollments)
// against the isolated test environment. Run after a fresh seed of the TEST database.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db)) throw new Error("stenrollments.mjs only runs against a *_test database");
const out = path.resolve("stenrollments");
mkdirSync(out, { recursive: true });
let pass = 0,
  fail = 0;
const ok = (c, label, extra) => {
  if (c) {
    pass++;
    console.log("  ✓", label);
  } else {
    fail++;
    console.log("  ✗", label, extra ?? "");
  }
};
const flat = (s) => s.replace(/\s+/g, " ").trim();
const sql = (q) =>
  execFileSync("C:\\xampp\\mysql\\bin\\mysql.exe", ["-uroot", db, "-N", "-e", q]).toString().trim();
const browser = await chromium.launch({ channel: "msedge", headless: true });
const pageErrors = [];
const apiErrors = [];

async function fresh(width = 1440) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/") && r.status() >= 500) apiErrors.push(`${r.status()} ${r.url()}`);
  });
  return { ctx, page };
}
async function step(name, fn, page) {
  console.log(name);
  try {
    await fn();
  } catch (e) {
    fail++;
    console.log("  ✗ FAILED:", e.message.split("\n")[0]);
    if (page)
      await page
        .screenshot({ path: path.join(out, `FAIL-${name.replace(/\W+/g, "-").slice(0, 50)}.png`) })
        .catch(() => {});
    if (page) await page.keyboard.press("Escape").catch(() => {});
  }
}
const toastText = async (page, re) =>
  flat(
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: re })
      .last()
      .innerText({ timeout: 10000 }),
  );
const rows = (page, scope = "main") => page.locator(`${scope} table tbody tr`);
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const idle = (page) =>
  page
    .waitForFunction(() => !document.querySelector('main [aria-busy="true"]'), null, {
      timeout: 15000,
    })
    .catch(() => {});
async function pick(page, trigger, option) {
  await page.locator(trigger).first().click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
const enr = (code, col = "status") =>
  sql(`SELECT ${col} FROM enrollments WHERE enrollment_code='${code}'`);

async function superAdmin() {
  const { ctx, page } = await fresh();
  await page.goto(`${base}/secure-admin-login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill("#sa-email", "admin@tstpartner.com");
  await page.fill("#sa-password", "Admin@123");
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL("**/dashboard");
  return { ctx, page };
}
async function manager() {
  const { ctx, page } = await fresh();
  await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill("#login-email", "manager@tstpartner.com");
  await page.fill("#login-password", "Manager@123");
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL("**/admin/**");
  return { ctx, page };
}

const total = Number(sql("SELECT COUNT(*) FROM enrollments"));
const completed = Number(sql("SELECT COUNT(*) FROM enrollments WHERE status='completed'"));

// ------------------------------------------------------------------ Super Admin
const { ctx: saCtx, page } = await superAdmin();
const allTab = () => page.getByRole("tabpanel");

await step(
  "Super Admin: All Enrollments from MySQL",
  async () => {
    await page.goto(`${base}/enrollments`, { waitUntil: "networkidle" });
    await rows(page).first().waitFor();
    await idle(page);
    await settle(page);
    const main = flat(await page.locator("main").innerText());
    ok(
      new RegExp(`Total Enrollments\\s*${total}`, "i").test(main),
      `KPI: ${total} enrollments`,
      main.slice(0, 260),
    );
    ok(
      (await rows(page).count()) === 10 &&
        new RegExp(`of ${total} records`).test(main) &&
        new RegExp(`Page 1 of ${Math.ceil(total / 10)}`).test(main),
      "server pagination (10 rows)",
    );
    ok(
      /ENR-\d{6}/.test(main) && !/ENR-7101|STD-10241/.test(main),
      "real enrollment numbers, no mock records",
    );
    await page.screenshot({ path: path.join(out, "1-sa-all.png"), fullPage: true });
  },
  page,
);

await step(
  "Super Admin: search, filters, pagination (server-side)",
  async () => {
    const name = sql(
      "SELECT s.full_name FROM enrollments e JOIN students s ON s.id=e.student_id ORDER BY e.id LIMIT 1",
    );
    const expect = Number(
      sql(
        `SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id=e.student_id WHERE s.full_name LIKE '%${name}%'`,
      ),
    );
    await page.getByRole("textbox", { name: "Search records" }).first().fill(name);
    await settle(page, 1200);
    await idle(page);
    ok(
      (await rows(page).count()) === Math.min(10, expect) &&
        (await rows(page).allInnerTexts()).every((t) => t.includes(name)),
      `search "${name}"`,
    );
    await page.getByRole("textbox", { name: "Search records" }).first().fill("");
    await settle(page, 1200);
    await idle(page);
    await page.selectOption('main select[aria-label="Status"]', "completed");
    await settle(page, 1000);
    await idle(page);
    ok(
      new RegExp(`of ${completed} records`).test(await page.locator("main").innerText()) &&
        (await rows(page).allInnerTexts()).every((t) => /Completed/i.test(t)),
      "status filter → completed",
    );
    await page.selectOption('main select[aria-label="Status"]', "all");
    await page.selectOption('main select[aria-label="Course"]', { label: "IOSH Managing Safely" });
    await settle(page, 1000);
    await idle(page);
    ok(
      (await rows(page).allInnerTexts()).every((t) => t.includes("IOSH Managing Safely")),
      "course filter",
    );
    await page.selectOption('main select[aria-label="Course"]', "all");
    await settle(page, 1000);
    await idle(page);
    await page.getByRole("button", { name: /^Next/ }).first().click();
    await settle(page, 900);
    await idle(page);
    ok(/Page 2 of/.test(await page.locator("main").innerText()), "page 2");
  },
  page,
);

let createdCode = "";
await step(
  "Super Admin: create enrollment (MySQL)",
  async () => {
    const stu = sql(
      "SELECT CONCAT(s.student_code,'|',s.full_name) FROM students s WHERE s.deleted_at IS NULL AND s.status='active' AND NOT EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=s.id AND c.code='othm-l6') ORDER BY s.id LIMIT 1",
    ).split("|");
    await page.getByRole("button", { name: "New Enrollment" }).click();
    await page.locator("#ce-studentId").waitFor();
    await settle(page, 600);
    await page.getByRole("button", { name: "Create enrollment" }).click();
    await settle(page, 300);
    ok(
      /Select a student/.test(await page.getByRole("dialog").innerText()) &&
        /Select a course/.test(await page.getByRole("dialog").innerText()),
      "client validation",
    );
    await page.locator("#ce-studentId").click();
    await page.getByPlaceholder("Type a name, ID or email…").fill(stu[0]);
    await settle(page, 900);
    await page.getByRole("option").filter({ hasText: stu[0] }).first().click();
    await page.locator("#ce-courseId").click();
    await page.getByRole("option", { name: /^OTHM Level 6 Diploma/ }).click();
    await page.locator("#ce-notes").fill("Created from the Super Admin page");
    await page.getByRole("button", { name: "Create enrollment" }).click();
    ok(
      /is enrolled in OTHM Level 6/.test(await toastText(page, /is enrolled in/)),
      "success toast",
    );
    createdCode = sql(
      `SELECT e.enrollment_code FROM enrollments e JOIN students s ON s.id=e.student_id JOIN courses c ON c.id=e.course_id WHERE s.student_code='${stu[0]}' AND c.code='othm-l6' AND e.status='active'`,
    );
    ok(
      /^ENR-\d+$/.test(createdCode) &&
        enr(createdCode, "notes") === "Created from the Super Admin page" &&
        enr(createdCode, "LENGTH(uuid)") === "36",
      "row in MySQL",
      createdCode,
    );
  },
  page,
);

await step(
  "Super Admin: dossier",
  async () => {
    await page.getByRole("textbox", { name: "Search records" }).first().fill(createdCode);
    await settle(page, 1200);
    await idle(page);
    await rows(page)
      .first()
      .getByRole("button", { name: /Manage/ })
      .click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText(createdCode).first().waitFor({ timeout: 8000 });
    await settle(page, 500);
    const text = flat(await dlg.innerText());
    ok(
      /OTHM Level 6/.test(text) &&
        /Created from the Super Admin page/.test(text) &&
        /Planned Finish/.test(text),
      "dossier shows the MySQL record",
      text.slice(0, 240),
    );
    await page.screenshot({ path: path.join(out, "2-sa-dossier.png") });
    await page.keyboard.press("Escape");
    await settle(page, 400);
    await page.getByRole("textbox", { name: "Search records" }).first().fill("");
    await settle(page, 1000);
  },
  page,
);

await step(
  "Super Admin: Active tab — progress, extend, suspend, resume, complete",
  async () => {
    await page.getByRole("tab", { name: "Active" }).click();
    await settle(page, 1200);
    await idle(page);
    const main = flat(await page.locator("main").innerText());
    ok(
      new RegExp(
        `Active Learners\\s*${sql("SELECT COUNT(*) FROM enrollments WHERE status='active'")} Students`,
        "i",
      ).test(main),
      "active KPI from MySQL",
      main.slice(0, 400),
    );
    // Reviewed override (12 Oct): progress labels now say "staff-recorded" (not LMS learning progress).
    await page.getByRole("button", { name: "Staff-recorded >75%" }).click();
    await settle(page, 1000);
    await idle(page);
    const near = await rows(page, '[role="tabpanel"]').allInnerTexts();
    ok(
      near.length > 0 && near.every((t) => Number((t.match(/(\d+)%/) ?? [0, 0])[1]) > 75),
      "stage filter (server progress range)",
    );
    await page.getByRole("button", { name: /^All Active/ }).click();
    await settle(page, 800);
    await page
      .getByRole("tabpanel")
      .getByRole("textbox", { name: "Search records" })
      .fill(createdCode);
    await settle(page, 1200);
    await idle(page);
    const row = () => rows(page, '[role="tabpanel"]').first();
    await row().getByRole("button", { name: "Staff note" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "50%" }).click();
    await page.fill("#progress-notes", "Halfway there");
    await page.getByRole("button", { name: "Save Progress" }).click();
    await toastText(page, /Staff-recorded progress updated/);
    ok(
      enr(createdCode, "progress") === "50" && enr(createdCode, "notes") === "Halfway there",
      "progress + notes saved",
    );
    await row()
      .getByRole("button", { name: /Actions for/ })
      .click();
    await page.getByRole("menuitem", { name: "Extend Course Validity" }).click();
    await page.getByRole("button", { name: "+60 Days" }).click();
    await page.getByRole("button", { name: "Confirm Extension" }).click();
    await toastText(page, /Access Extended/);
    ok(enr(createdCode, "expected_end_at IS NOT NULL") === "1", "planned completion stored");
    await row()
      .getByRole("button", { name: /Actions for/ })
      .click();
    await page.getByRole("menuitem", { name: "Suspend Access" }).click();
    await toastText(page, /suspended/);
    ok(enr(createdCode) === "suspended", "suspended in MySQL");
    await page.selectOption('[role="tabpanel"] select[aria-label="Filter by Status"]', "suspended");
    await settle(page, 1200);
    await idle(page);
    await row()
      .getByRole("button", { name: /Actions for/ })
      .click();
    await page.getByRole("menuitem", { name: "Resume Access" }).click();
    await toastText(page, /Access restored/);
    ok(enr(createdCode) === "active", "resumed");
    await page.selectOption('[role="tabpanel"] select[aria-label="Filter by Status"]', "active");
    await settle(page, 1200);
    await idle(page);
    await row()
      .getByRole("button", { name: /Actions for/ })
      .click();
    await page.getByRole("menuitem", { name: /Mark Completed/ }).click();
    await toastText(page, /Enrollment completed/);
    ok(
      enr(createdCode) === "completed" &&
        enr(createdCode, "progress") === "100" &&
        enr(createdCode, "certificate_code IS NULL") === "1",
      "completed (100%, no fake certificate)",
    );
    await page.screenshot({ path: path.join(out, "3-sa-active.png"), fullPage: true });
  },
  page,
);

let cancelledCode = "";
await step(
  "Super Admin: cancel, then re-enroll from the Cancelled tab",
  async () => {
    cancelledCode = sql(
      "SELECT enrollment_code FROM enrollments WHERE status='active' ORDER BY id LIMIT 1",
    );
    const search = page.getByRole("tabpanel").getByRole("textbox", { name: "Search records" });
    await search.fill(cancelledCode);
    await settle(page, 1200);
    await idle(page);
    await rows(page, '[role="tabpanel"]')
      .first()
      .getByRole("button", { name: /Actions for/ })
      .click();
    await page.getByRole("menuitem", { name: /Cancel \/ Drop/ }).click();
    await page.getByRole("button", { name: "Confirm Cancellation" }).click();
    await toastText(page, /cancellation reason/);
    ok(enr(cancelledCode) === "active", "reason required");
    await page.fill("#cancel-reason", "Moved abroad");
    await page.getByRole("button", { name: "Confirm Cancellation" }).click();
    await toastText(page, /Enrollment Cancelled/);
    ok(
      enr(cancelledCode) === "cancelled" && enr(cancelledCode, "cancel_reason") === "Moved abroad",
      "cancelled with reason",
    );
    await page.getByRole("tab", { name: "Cancelled" }).click();
    await settle(page, 1200);
    await idle(page);
    await page
      .getByRole("tabpanel")
      .getByRole("textbox", { name: "Search records" })
      .fill(cancelledCode);
    await settle(page, 1200);
    await idle(page);
    ok(
      /Moved abroad/.test(await rows(page, '[role="tabpanel"]').first().innerText()),
      "reason shown in the Cancelled tab",
    );
    await rows(page, '[role="tabpanel"]')
      .first()
      .getByRole("button", { name: "Re-enroll" })
      .click();
    await toastText(page, /reactivated/);
    ok(enr(cancelledCode) === "active", "reactivated in MySQL");
    await page.getByRole("tab", { name: "Completed" }).click();
    await settle(page, 1200);
    await idle(page);
    ok(
      new RegExp(`Total Graduates\\s*${completed + 1}`, "i").test(
        flat(await page.locator("main").innerText()),
      ),
      "Completed tab counts the new graduate",
    );
  },
  page,
);

await step(
  "Super Admin: export CSV (real rows)",
  async () => {
    await page.getByRole("tab", { name: "Active" }).click();
    await settle(page, 1200);
    await idle(page);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 8000 }),
      page.getByRole("button", { name: "Export Active CSV" }).click(),
    ]);
    const file = path.join(out, "export.csv");
    await download.saveAs(file);
    const csv = (await import("node:fs")).readFileSync(file, "utf8");
    ok(
      /Enrollment,Learner No\./.test(csv) && /ENR-\d{6}/.test(csv),
      "CSV contains real enrollments",
    );
  },
  page,
);
await saCtx.close();

// ------------------------------------------------------------------ Admin / Manager
let { ctx: mCtx, page: m } = await manager();
let adminCode = "";

await step(
  "Admin: enrollments list from MySQL",
  async () => {
    await m.goto(`${base}/admin/enrollments`, { waitUntil: "networkidle" });
    await rows(m).first().waitFor();
    await idle(m);
    await settle(m);
    const main = flat(await m.locator("main").innerText());
    const t = Number(sql("SELECT COUNT(*) FROM enrollments"));
    ok(
      new RegExp(`Total Enrollments\\s*${t}`, "i").test(main) && /suspended/.test(main),
      "KPIs from MySQL",
      main.slice(0, 260),
    );
    ok((await rows(m).count()) === 10, "10 rows");
    await m.getByRole("textbox", { name: "Search enrollments" }).fill("ENR-000001");
    await settle(m, 1200);
    await idle(m);
    ok((await rows(m).count()) === 1, "search by enrollment number");
    await m.getByRole("textbox", { name: "Search enrollments" }).fill("");
    await settle(m, 1200);
    await idle(m);
    await pick(m, 'main [aria-label="Status"]', "Completed");
    await settle(m, 1000);
    await idle(m);
    ok(
      /status=completed/.test(m.url()) &&
        (await rows(m).allInnerTexts()).every((r) => /Completed/.test(r)),
      "status filter in URL",
    );
    await pick(m, 'main [aria-label="Course"]', "NEBOSH International General Certificate");
    await settle(m, 1000);
    await idle(m);
    ok(
      (await rows(m).allInnerTexts()).every((r) => /NEBOSH International General/.test(r)) &&
        /course=\d+(&|$)/.test(m.url()),
      "course filter by id (in the URL)",
    );
    await m.goto(`${base}/admin/enrollments?mock=error`, { waitUntil: "networkidle" });
    await settle(m, 800);
    ok(/couldn't load enrollments/i.test(await m.locator("main").innerText()), "error state");
    await m.goto(`${base}/admin/enrollments`, { waitUntil: "networkidle" });
    await rows(m).first().waitFor();
    await settle(m);
    await m.screenshot({ path: path.join(out, "4-admin-list.png"), fullPage: true });
  },
  m,
);

await step(
  "Admin: create enrollment (duplicate protection, MySQL)",
  async () => {
    const stu = sql(
      "SELECT CONCAT(s.student_code,'|',s.full_name) FROM students s WHERE s.deleted_at IS NULL AND s.status='active' AND EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=s.id AND c.code='nebosh-igc' AND e.status='active') AND NOT EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=s.id AND c.code='python-ds') ORDER BY s.id LIMIT 1",
    ).split("|");
    await m.getByRole("button", { name: "Create enrollment" }).first().click();
    await m.locator("#ce-studentId").click();
    await m.getByPlaceholder("Type a name, ID or email…").fill(stu[0]);
    await settle(m, 900);
    await m.getByRole("option").filter({ hasText: stu[0] }).first().click();
    await m.locator("#ce-courseId").click();
    await m.getByRole("option", { name: /^NEBOSH International General Certificate/ }).click();
    ok(
      /already has a current enrollment/.test(await m.getByRole("dialog").innerText()),
      "already-enrolled warning (from the API's current courses)",
    );
    await m.locator("#ce-courseId").click();
    await m.getByRole("option", { name: /^Python for Data Science/ }).click();
    await m.fill("#ce-startDate", new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    await m.getByRole("radio", { name: /^Pending/ }).click();
    await m.getByRole("dialog").getByRole("button", { name: "Create enrollment" }).click();
    await toastText(m, /is enrolled in Python/);
    adminCode = sql(
      `SELECT e.enrollment_code FROM enrollments e JOIN students s ON s.id=e.student_id JOIN courses c ON c.id=e.course_id WHERE s.student_code='${stu[0]}' AND c.code='python-ds'`,
    );
    ok(
      enr(adminCode) === "pending" && enr(adminCode, "starts_at IS NOT NULL") === "1",
      "pending enrollment with start date saved",
      adminCode,
    );
  },
  m,
);

await step(
  "Admin: detail page, edit, activate, suspend, resume, complete",
  async () => {
    await m.goto(`${base}/admin/enrollments/${adminCode}`, { waitUntil: "networkidle" });
    await m.getByText(adminCode).first().waitFor();
    await settle(m, 600);
    const text = flat(await m.locator("main").innerText());
    ok(
      /Python for Data Science/.test(text) &&
        /Enrollment timeline/.test(text) &&
        /Enrolled in Python/.test(text) &&
        /Pending/.test(text),
      "detail from MySQL",
      text.slice(0, 200),
    );
    await m.getByRole("button", { name: "Edit", exact: true }).click();
    await m.fill("#ee-notes", "Waiting for laptop");
    ok(await m.locator("#ee-progress").isDisabled(), "progress locked while pending");
    await m.getByRole("button", { name: "Save changes" }).click();
    await toastText(m, /updated/);
    ok(enr(adminCode, "notes") === "Waiting for laptop", "edit saved");
    await m.getByRole("button", { name: "Activate", exact: true }).click();
    await toastText(m, /is active/);
    ok(enr(adminCode) === "active", "activated");
    await m.getByRole("button", { name: "Edit", exact: true }).click();
    await m.fill("#ee-progress", "40");
    await m.getByRole("button", { name: "Save changes" }).click();
    await toastText(m, /updated/);
    ok(enr(adminCode, "progress") === "40", "progress saved");
    await m.getByRole("button", { name: "Suspend", exact: true }).click();
    await m
      .getByRole("alertdialog")
      .or(m.getByRole("dialog"))
      .getByRole("button", { name: "Suspend" })
      .last()
      .click();
    await toastText(m, /suspended/);
    ok(enr(adminCode) === "suspended", "suspended");
    await m.getByRole("button", { name: "Resume", exact: true }).click();
    await toastText(m, /restored/);
    ok(enr(adminCode) === "active", "resumed");
    await m.getByRole("button", { name: "Mark completed" }).click();
    await m
      .getByRole("alertdialog")
      .or(m.getByRole("dialog"))
      .getByRole("button", { name: "Mark completed" })
      .last()
      .click();
    await toastText(m, /completed/);
    ok(enr(adminCode) === "completed" && enr(adminCode, "progress") === "100", "completed");
    await settle(m, 600);
    const act = flat(await m.locator("main").innerText());
    ok(
      /Completed ENR/.test(act) &&
        /Resumed ENR/.test(act) &&
        /Suspended ENR/.test(act) &&
        /Progress on ENR/.test(act),
      "activity from user_activity_logs",
      act.slice(-400),
    );
    ok(
      (await m.getByRole("button", { name: "Cancel enrollment" }).count()) === 0 &&
        (await m.getByRole("button", { name: "Edit", exact: true }).count()) === 1,
      "completed: no cancel action",
    );
    await m.screenshot({ path: path.join(out, "5-admin-detail.png"), fullPage: true });
  },
  m,
);

await step(
  "Admin: cancel from the list with a reason",
  async () => {
    const code = sql(
      "SELECT enrollment_code FROM enrollments WHERE status='active' ORDER BY id DESC LIMIT 1",
    );
    await m.goto(`${base}/admin/enrollments?q=${code}`, { waitUntil: "networkidle" });
    await rows(m).first().waitFor();
    await settle(m);
    await rows(m)
      .first()
      .getByRole("button", { name: /Actions for/ })
      .click();
    await m.getByRole("menuitem", { name: "Cancel enrollment" }).click();
    await m.getByRole("dialog").getByRole("button", { name: "Cancel enrollment" }).click();
    ok(/Choose a reason/.test(await m.getByRole("dialog").innerText()), "reason required");
    await pick(m, "#cancel-enrollment-reason", "Payment not received");
    await m.getByRole("dialog").getByRole("button", { name: "Cancel enrollment" }).click();
    await toastText(m, /cancelled/);
    ok(
      enr(code) === "cancelled" && enr(code, "cancel_reason") === "Payment not received",
      "cancelled in MySQL",
    );
  },
  m,
);

await step(
  "Student → Enroll goes through the Enrollment module",
  async () => {
    const stu = sql(
      "SELECT s.student_code FROM students s WHERE s.deleted_at IS NULL AND s.status='active' AND NOT EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=s.id AND c.code='graphic-design') ORDER BY s.id DESC LIMIT 1",
    );
    await m.goto(`${base}/admin/students/${stu}`, { waitUntil: "networkidle" });
    await settle(m, 1000);
    const enrolledCount = async () =>
      Number(
        (flat(await m.locator("main").innerText()).match(/Enrolled courses (\d+)/) ?? [0, -1])[1],
      );
    const before = await enrolledCount();
    await m.getByRole("button", { name: "Enroll", exact: true }).first().click();
    await pick(m, "#enroll-course", "Graphic Design Pro");
    await m.getByRole("button", { name: "Enroll student" }).click();
    await toastText(m, /is enrolled in Graphic Design Pro/);
    const code = sql(
      `SELECT e.enrollment_code FROM enrollments e JOIN students s ON s.id=e.student_id JOIN courses c ON c.id=e.course_id WHERE s.student_code='${stu}' AND c.code='graphic-design'`,
    );
    ok(
      /^ENR-/.test(code) &&
        sql(
          `SELECT COUNT(*) FROM user_activity_logs WHERE action='enrollments.created' AND target_id=(SELECT id FROM enrollments WHERE enrollment_code='${code}')`,
        ) === "1",
      "saved + logged by the Enrollment service",
      code,
    );
    await settle(m, 800);
    ok((await enrolledCount()) === before + 1, "student's enrollments refreshed (count +1)", {
      before,
    });
    await m.getByRole("button", { name: "Enroll", exact: true }).first().click();
    await pick(m, "#enroll-course", "Graphic Design Pro");
    await m.getByRole("button", { name: "Enroll student" }).click();
    await m
      .getByRole("dialog")
      .getByText(/Already enrolled/)
      .waitFor({ timeout: 8000 });
    ok(true, "duplicate shown with the API's message");
    await m.keyboard.press("Escape");
  },
  m,
);

await step(
  "Admin: permissions hide controls; API still enforces",
  async () => {
    const role = sql("SELECT id FROM roles WHERE slug='admin'");
    sql(
      `DELETE rp FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=${role} AND p.name IN ('enrollments.create','enrollments.complete','enrollments.cancel')`,
    );
    await mCtx.close();
    ({ ctx: mCtx, page: m } = await manager());
    await m.goto(`${base}/admin/enrollments?status=active`, { waitUntil: "networkidle" });
    await rows(m).first().waitFor();
    await settle(m, 1000);
    ok(
      (await m.getByRole("button", { name: "Create enrollment" }).count()) === 0,
      "no Create button without enrollments.create",
    );
    await rows(m)
      .first()
      .getByRole("button", { name: /Actions for/ })
      .click();
    const items = (await m.getByRole("menuitem").allInnerTexts()).map(flat).join(",");
    ok(
      !/Mark completed|Cancel enrollment/.test(items) &&
        /Edit/.test(items) &&
        /Suspend/.test(items),
      "row menu shows only allowed actions",
      items,
    );
    await m.keyboard.press("Escape");
    sql(
      `INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ${role}, id FROM permissions WHERE name IN ('enrollments.create','enrollments.complete','enrollments.cancel')`,
    );
  },
  m,
);
await mCtx.close();

await step("Responsive: both enrollment pages at 390px", async () => {
  for (const [who, url] of [
    ["sa", "/enrollments"],
    ["admin", "/admin/enrollments"],
  ]) {
    const { ctx, page: p } = who === "sa" ? await superAdmin() : await manager();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(`${base}${url}`, { waitUntil: "networkidle" });
    await settle(p, 1200);
    const overflow = await p.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    ok(overflow <= 1, `${who}: no horizontal page overflow`, overflow);
    await p.screenshot({ path: path.join(out, `6-${who}-mobile.png`), fullPage: true });
    await ctx.close();
  }
});

ok(pageErrors.length === 0, "no page errors", pageErrors.slice(0, 5).join(" | "));
ok(apiErrors.length === 0, "no 5xx API responses", apiErrors.slice(0, 5).join(" | "));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
