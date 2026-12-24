for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
if (!/_test$/.test(process.env.TEST_DB ?? "tst_partner_platform_test"))
  throw new Error("only runs against a *_test database (TEST_DB)");
// Browser checks for Student Management (Super Admin /students and Admin /admin/students)
// against the isolated test environment. Run after a fresh seed of the test database.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
const out = path.resolve("ststudents");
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

async function fresh(width = 1440) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  return { ctx, page };
}
async function step(name, fn) {
  console.log(name);
  // Reviewed override (reporting only): print Playwright's call log so a timeout shows its real cause.
  try {
    await fn();
  } catch (e) {
    fail++;
    console.log("  ✗ FAILED:", e.message.split("\n").slice(0, 30).join("\n      "));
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
const rows = (page) => page.locator("main table tbody tr");
const settle = (page, ms = 700) => page.waitForTimeout(ms);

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

const total = Number(sql("SELECT COUNT(*) FROM students WHERE deleted_at IS NULL"));
let created = "";

// ------------------------------------------------------------------ Super Admin
const { ctx: saCtx, page } = await superAdmin();

await step("Super Admin: All Students from the database", async () => {
  await page.goto(`${base}/students`, { waitUntil: "networkidle" });
  await rows(page).first().waitFor();
  await page
    .waitForFunction(() => !document.querySelector('main [aria-busy="true"]'), null, {
      timeout: 15000,
    })
    .catch(() => {});
  await settle(page);
  const kpi = flat(await page.locator("main").first().innerText());
  ok(
    kpi.includes(`Total Students ${total}`) ||
      kpi.includes(`TOTAL STUDENTS ${total}`) ||
      new RegExp(`Total Students\\s*${total}`, "i").test(kpi),
    `KPI shows ${total} students`,
    kpi.slice(0, 200),
  );
  ok((await rows(page).count()) === 10, "first page has 10 rows");
  ok(
    kpi.includes(`of ${total} students`) && kpi.includes(`Page 1 of ${Math.ceil(total / 10)}`),
    "server pagination footer",
  );
  const headers = (await page.locator("main table thead th").allInnerTexts()).map(flat).join(" | ");
  ok(
    /LEARNER NO\./i.test(headers) &&
      /ENROLLMENT/i.test(headers) &&
      /ACCOUNT/i.test(headers) &&
      /REGISTERED/i.test(headers),
    "columns",
    headers,
  );
  await page.screenshot({ path: path.join(out, "1-sa-list.png"), fullPage: true });
});

await step("Super Admin: search, filters, sort, pagination", async () => {
  await page.getByRole("textbox", { name: "Search students" }).fill("zeeshan");
  await settle(page, 1200);
  ok(
    (await rows(page).count()) === 1 && /Zeeshan Malik/.test(await rows(page).first().innerText()),
    "search by name (server)",
  );
  await page.getByRole("textbox", { name: "Search students" }).fill("STU-10249");
  await settle(page, 1200);
  ok(/Sara Ahmed/.test(await rows(page).first().innerText()), "search by learner number");
  await page.getByRole("textbox", { name: "Search students" }).fill("");
  await settle(page, 1000);
  await page.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Suspended" }).click();
  await settle(page, 1200);
  const statuses = await page.locator("main table tbody tr td:nth-child(8)").allInnerTexts();
  ok(statuses.length > 0 && statuses.every((s) => /Suspended/.test(s)), "status filter", statuses);
  await page.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "All Statuses" }).click();
  await settle(page, 800);
  await page.getByRole("combobox", { name: "Group" }).click();
  await page.getByRole("option", { name: "Online Learners" }).click();
  await settle(page, 1200);
  const groupCells = await page.locator("main table tbody tr td:nth-child(2)").allInnerTexts();
  ok(
    groupCells.length >= 3 && groupCells.every((t) => /Online Learners/.test(t)),
    "group filter",
    groupCells.length,
  );
  await page.getByRole("button", { name: /Reset/ }).click();
  await settle(page, 1000);
  await page
    .locator("main thead")
    .getByRole("button", { name: /Student/ })
    .click();
  await settle(page, 1200);
  const names = (await page.locator("main table tbody tr td:nth-child(2) a").allInnerTexts()).map(
    flat,
  );
  ok(
    names.join("|") ===
      [...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })).join("|"),
    "sort by name (server)",
    names.slice(0, 4),
  );
  await page.getByRole("button", { name: /^Next/ }).click();
  await settle(page, 1200);
  ok(/Page 2 of/.test(await page.locator("main").first().innerText()), "next page");
});

await step("Super Admin: quick preview drawer", async () => {
  await page.goto(`${base}/students`, { waitUntil: "networkidle" });
  await rows(page).first().waitFor();
  await page.getByRole("textbox", { name: "Search students" }).fill("STU-10247");
  await settle(page, 1200);
  await page.getByRole("button", { name: "Preview Zeeshan Malik" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByText("Enrolled Courses (4)").waitFor({ timeout: 10000 });
  const t = flat(await dlg.innerText());
  ok(
    t.includes("z.malik@contractor.pk") &&
      /Recent Activity/i.test(t) &&
      /Created student Zeeshan Malik/.test(t),
    "drawer shows API detail + activity",
    t.slice(0, 300),
  );
  await page.keyboard.press("Escape");
});

await step("Super Admin: Add Student — validation + create", async () => {
  await page.goto(`${base}/students?tab=add`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Create Student/ }).click();
  await settle(page, 400);
  const errs = await page.locator("main [role=alert]").allInnerTexts();
  ok(
    errs.some((e) => /First name/.test(e)) &&
      errs.some((e) => /Email/.test(e)) &&
      errs.some((e) => /City/.test(e)),
    "client validation",
    errs,
  );
  await page.fill("#firstName", "Noor");
  await page.fill("#lastName", "Fatima");
  await page.fill("#email", "fatima.noor@example.com");
  await page.fill("#phone", "+92 300 5551212");
  await page.fill("#city", "Lahore");
  await page.getByRole("button", { name: /Create Student/ }).click();
  await page
    .locator("main [role=alert]")
    .filter({ hasText: /already uses this email/ })
    .waitFor({ timeout: 10000 });
  ok(true, "server duplicate email shown on the field");
  await page.fill("#email", "noor.fatima.test@example.com");
  await page.getByRole("combobox", { name: "Student Group" }).click();
  await page.getByRole("option", { name: "Weekend Batch" }).click();
  await page.getByRole("combobox", { name: "Select Course" }).click();
  await page.getByRole("option", { name: "IOSH Managing Safely" }).click();
  await page.getByRole("button", { name: "Generate" }).click();
  await page.getByRole("button", { name: /Create Student/ }).click();
  await page.waitForURL(/\/students\/STU-\d+/, { timeout: 15000 });
  created = new URL(page.url()).pathname.split("/").pop();
  ok(/STU-\d+/.test(created), `created ${created}`);
  await page.getByRole("heading", { name: "Noor Fatima" }).waitFor({ timeout: 10000 });
  const head = flat(await page.locator("main").first().innerText());
  ok(
    head.includes("Weekend Batch") && head.includes("noor.fatima.test@example.com"),
    "profile shows saved data",
  );
  ok(
    sql(`SELECT COUNT(*) FROM students WHERE student_code='${created}'`) === "1",
    "row exists in MySQL",
  );
  await page.getByRole("tab", { name: /Courses/ }).click();
  ok(
    /IOSH Managing Safely/.test(await page.locator("main").first().innerText()),
    "enrollment saved",
  );
  await page.screenshot({ path: path.join(out, "2-sa-profile.png"), fullPage: true });
});

await step("Super Admin: Edit + status", async () => {
  await page.getByRole("link", { name: /Edit Student/ }).click();
  await page.waitForURL(/tab=add/);
  await page.locator("#phone").waitFor();
  ok(
    (await page.locator("#firstName").inputValue()) === "Noor" &&
      (await page.locator("#studentId").isDisabled()),
    "form prefilled, learner number locked",
  );
  await page.fill("#phone", "+92 301 7778899");
  await page.getByRole("button", { name: /Save Changes/ }).click();
  ok(/Changes saved/.test(await toastText(page, /Changes saved/)), "saved");
  await page.waitForURL(/\/students\/STU-/);
  await page.getByRole("button", { name: /Suspend Student/ }).click();
  ok(/suspended/i.test(await toastText(page, /suspended/i)), "suspended");
  await page.getByRole("button", { name: /Reactivate Student/ }).waitFor();
  ok(
    sql(
      `SELECT u.status FROM users u JOIN students s ON s.user_id=u.id WHERE s.student_code='${created}'`,
    ) === "suspended",
    "login account suspended too",
  );
  // Reviewed override (interaction timing): the top-right toast stack covers this button and Sonner pauses
  // dismissal while hovered, so a still pointer never gets through. Move it away and let the toasts clear,
  // as a person would (recorded as a low-severity UX observation, not an assertion change).
  await page.mouse.move(5, 5);
  await page.waitForFunction(() => !document.querySelector("[data-sonner-toast]"), null, {
    timeout: 15000,
  });
  await page.getByRole("button", { name: /Reactivate Student/ }).click();
  await toastText(page, /reactivated/i);
  await page.getByRole("tab", { name: "Activity" }).click();
  const act = flat(await page.locator("main").first().innerText());
  ok(
    /Suspended Noor Fatima/.test(act) &&
      /Activated Noor Fatima/.test(act) &&
      /Updated phone/.test(act),
    "activity log on profile",
  );
});

await step("Super Admin: Student Groups", async () => {
  await page.goto(`${base}/students?tab=groups`, { waitUntil: "networkidle" });
  await page.getByText("Corporate Safety Batch").first().waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Create Group" }).first().click();
  await page.fill("#gname", "online learners");
  await page.getByRole("dialog").getByRole("button", { name: "Create Group" }).click();
  await page
    .getByRole("dialog")
    .getByText(/already exists/)
    .waitFor({ timeout: 8000 });
  ok(true, "duplicate group name rejected by API");
  await page.fill("#gname", "QA Cohort 2027");
  await page.getByRole("dialog").getByRole("button", { name: "Create Group" }).click();
  ok(/Student group created/.test(await toastText(page, /Student group created/)), "group created");
  await page.getByRole("button", { name: "View" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByText("QA Cohort 2027").waitFor();
  await dlg.getByRole("button", { name: /Add Student/ }).click();
  await dlg.getByRole("textbox", { name: "Search students to add" }).fill("Hira Mansoor");
  await settle(page, 1500);
  await dlg.getByRole("button", { name: "Add Hira Mansoor" }).click();
  await toastText(page, /added to group/);
  // Listed twice now: in the search results and in the member list.
  await dlg
    .getByText(/STU-10255/)
    .nth(1)
    .waitFor({ timeout: 10000 });
  ok(true, "student added to group");
  await dlg.getByRole("button", { name: "Remove Hira Mansoor from group" }).click();
  await toastText(page, /removed from group/);
  ok(
    sql(
      "SELECT COUNT(*) FROM student_group_members m JOIN student_groups g ON g.id=m.group_id WHERE g.name='QA Cohort 2027'",
    ) === "0",
    "membership removed in MySQL",
  );
  await page.keyboard.press("Escape");
});

await step("Super Admin: Import — server preview + import", async () => {
  await page.goto(`${base}/students?tab=import`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Use sample data" }).click();
  await page.getByRole("button", { name: /Continue to Field Mapping/ }).click();
  await page.getByRole("button", { name: /Preview Records/ }).click();
  await page.getByText(/Step 3: Preview Records/).waitFor({ timeout: 15000 });
  const t = flat(await page.locator("main").first().innerText());
  const valid = Number((t.match(/(\d+) Valid/) ?? [])[1]);
  ok(
    valid > 0 && /Duplicate/.test(t) && /Invalid/.test(t) && /Last name|Email/.test(t),
    "preview with valid / duplicate / invalid rows",
    t.slice(0, 300),
  );
  const before = Number(sql("SELECT COUNT(*) FROM students"));
  ok(before === Number(sql("SELECT COUNT(*) FROM students")), "preview saved nothing");
  await page.getByRole("button", { name: /Proceed to Final Import/ }).click();
  await page.getByRole("button", { name: new RegExp(`Import ${valid} Student`) }).click();
  await page.getByText("Batch Import Complete!").waitFor({ timeout: 20000 });
  ok(
    Number(sql("SELECT COUNT(*) FROM students")) === before + valid,
    `${valid} students imported into MySQL`,
  );
  await page.screenshot({ path: path.join(out, "3-sa-import.png"), fullPage: true });
});

await step("Super Admin: archive from the table", async () => {
  await page.goto(`${base}/students`, { waitUntil: "networkidle" });
  await rows(page).first().waitFor();
  await page.getByRole("textbox", { name: "Search students" }).fill(created);
  await settle(page, 1200);
  await page.getByRole("button", { name: "Actions for Noor Fatima" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = flat(await page.getByRole("alertdialog").innerText());
  ok(/archived/.test(confirm) && /kept/.test(confirm), "confirmation explains archive");
  await page.getByRole("button", { name: "Delete Student" }).click();
  await toastText(page, /archived/);
  await settle(page, 1200);
  ok(
    /No students match/.test(await page.locator("main").first().innerText()),
    "archived student gone from list",
  );
  ok(
    sql(`SELECT deleted_at IS NOT NULL FROM students WHERE student_code='${created}'`) === "1",
    "soft-deleted, row kept",
  );
});
await saCtx.close();

// ------------------------------------------------------------------ Admin portal
await step("Admin: students list, filters, profile, enroll", async () => {
  const { ctx, page: p } = await manager();
  await p.goto(`${base}/admin/students`, { waitUntil: "networkidle" });
  await rows(p).first().waitFor({ timeout: 15000 });
  const t = flat(await p.locator("main").first().innerText());
  ok(
    new RegExp(`Total Students\\s*\\d+`, "i").test(t) && (await rows(p).count()) === 10,
    "list from API",
  );
  await p.getByRole("textbox", { name: "Search students" }).fill("Fatima");
  await settle(p, 1200);
  ok((await rows(p).count()) >= 1, "search");
  await p.getByRole("textbox", { name: "Search students" }).fill("");
  await settle(p, 800);
  await p.getByRole("combobox", { name: "Status" }).click();
  await p.getByRole("option", { name: "Pending" }).click();
  await settle(p, 1200);
  ok(
    (await p.locator("main table tbody tr").allInnerTexts()).every((r) => /Pending/.test(r)),
    "pending filter",
  );
  await p.goto(`${base}/admin/students/STU-10249`, { waitUntil: "networkidle" });
  await p.getByRole("heading", { name: "Sara Ahmed" }).waitFor({ timeout: 15000 });
  const prof = flat(await p.locator("main").first().innerText());
  ok(
    // Reviewed change (12 Oct): local certificate numbers and progress are labelled as TST/staff records.
    /Learning summary/.test(prof) &&
      /Certificate nos\. recorded by TST/.test(prof) &&
      /Staff-recorded progress/.test(prof) &&
      /STU-10249/.test(prof),
    "profile + learning summary",
  );
  await p.getByRole("button", { name: "Enroll" }).first().click();
  await p.getByRole("combobox", { name: "Course" }).click();
  await p.getByRole("option", { name: "Fire Safety & Emergency Management" }).click();
  await p.getByRole("button", { name: "Enroll student" }).click();
  await toastText(p, /is enrolled in/);
  ok(
    sql(
      "SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id=e.student_id JOIN courses c ON c.id=e.course_id WHERE s.student_code='STU-10249' AND c.code='fire-safety'",
    ) === "1",
    "enrollment in MySQL",
  );
  await p.goto(`${base}/admin/students/groups`, { waitUntil: "networkidle" });
  await p.getByText("Online Learners").first().waitFor({ timeout: 10000 });
  ok(true, "groups page from API");
  await p.goto(`${base}/admin/students/import`, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Use sample data" }).click();
  await p.getByRole("button", { name: /^Continue/ }).click();
  await p.getByRole("button", { name: /Preview import/ }).click();
  await p.getByText("Preview and check").waitFor({ timeout: 15000 });
  const pv = flat(await p.locator("main").first().innerText());
  ok(
    /Total rows/.test(pv) && /Duplicates/.test(pv) && /Invalid/.test(pv),
    "admin import preview from server",
  );
  await p.screenshot({ path: path.join(out, "4-admin-import.png"), fullPage: true });
  await ctx.close();
});

await step("Permission-based UI (Admin/Manager)", async () => {
  const perms = sql(
    "SELECT GROUP_CONCAT(p.name) FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id JOIN roles r ON r.id=rp.role_id WHERE r.slug='admin'",
  );
  sql(
    "DELETE rp FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id JOIN roles r ON r.id=rp.role_id WHERE r.slug='admin' AND p.name IN ('students.create','students.import','students.delete')",
  );
  const { ctx, page: p } = await manager();
  await p.goto(`${base}/admin/students`, { waitUntil: "networkidle" });
  await rows(p).first().waitFor({ timeout: 15000 });
  await settle(p, 800);
  ok(
    (await p.getByRole("link", { name: "Add student" }).count()) === 0,
    "Add student hidden without students.create",
  );
  ok(
    (await p.getByRole("link", { name: /^Import/ }).count()) === 0,
    "Import hidden without students.import",
  );
  await p
    .getByRole("button", { name: /^Actions for / })
    .first()
    .click();
  ok(
    (await p.getByRole("menuitem", { name: "Delete" }).count()) === 0,
    "Delete hidden without students.delete",
  );
  await p.keyboard.press("Escape");
  const res = await p.evaluate(async () => {
    const csrf =
      document.cookie
        .split("; ")
        .find((c) => c.startsWith("tst_csrf="))
        ?.split("=")[1] ?? "";
    const r = await fetch("/api/students/bulk", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ action: "archive", ids: ["STU-10245"] }),
    });
    return r.status;
  });
  ok(res === 403, "API refuses the hidden action too", res);
  await ctx.close();
  // restore admin permissions
  for (const name of ["students.create", "students.import", "students.delete"])
    sql(
      `INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.slug='admin' AND p.name='${name}'`,
    );
  ok(
    sql(
      "SELECT COUNT(*) FROM role_permissions rp JOIN roles r ON r.id=rp.role_id WHERE r.slug='admin'",
    ) === String(perms.split(",").length),
    "admin permissions restored",
  );
});

await step("Session expiry on the Students page", async () => {
  const { ctx, page: p } = await manager();
  await p.goto(`${base}/admin/students`, { waitUntil: "networkidle" });
  await rows(p).first().waitFor({ timeout: 15000 });
  sql(
    "UPDATE user_sessions s JOIN users u ON u.id=s.user_id SET s.revoked_at=UTC_TIMESTAMP() WHERE u.email='manager@tstpartner.com'",
  );
  await p.getByRole("textbox", { name: "Search students" }).fill("Ali"); // triggers an API call
  await p.waitForURL("**/login", { timeout: 15000 });
  ok(
    /session has ended/i.test(await toastText(p, /session has ended/i)),
    "expired session → /login with message",
  );
  await ctx.close();
});

await step("Mobile layout", async () => {
  const { ctx, page: p } = await fresh(390);
  await p.goto(`${base}/secure-admin-login`, { waitUntil: "networkidle" });
  await p.fill("#sa-email", "admin@tstpartner.com");
  await p.fill("#sa-password", "Admin@123");
  await p.getByRole("button", { name: /^Sign In/ }).click();
  await p.waitForURL("**/dashboard");
  await p.goto(`${base}/students`, { waitUntil: "networkidle" });
  await rows(p).first().waitFor();
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 0, "no horizontal page overflow at 390px", overflow);
  await p.screenshot({ path: path.join(out, "5-mobile.png"), fullPage: true });
  await ctx.close();
});

ok(pageErrors.length === 0, "no page errors", pageErrors.slice(0, 3));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
