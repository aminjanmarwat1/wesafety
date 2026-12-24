for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for the Courses module (Super Admin /courses and Admin /admin/courses)
// against the isolated test environment. Run after a fresh seed of the TEST database.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db)) throw new Error("stcourses-db.mjs only runs against a *_test database");
const out = path.resolve("stcourses-db");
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

const png = path.join(out, "cover.png");
writeFileSync(
  png,
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const fakePng = path.join(out, "fake.png");
writeFileSync(fakePng, "<?php echo 1; ?>");

async function fresh(width = 1440) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(120000);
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
const rows = (page) => page.locator("main table tbody tr");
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
  await page.waitForURL("**/admin/**", { timeout: 120000 });
  return { ctx, page };
}

// ------------------------------------------------------------------ Super Admin
const { ctx: saCtx, page } = await superAdmin();

await step(
  "Super Admin: All Courses from the database",
  async () => {
    await page.goto(`${base}/courses`, { waitUntil: "networkidle" });
    await rows(page).first().waitFor();
    await idle(page);
    await settle(page);
    const main = flat(await page.locator("main").innerText());
    ok(
      /Total Courses\s*13/i.test(main) && /12 active in catalog/i.test(main),
      "KPI: 13 courses, 12 active",
      main.slice(0, 300),
    );
    ok((await rows(page).count()) === 10, "first page: 10 rows");
    ok(/of 13 records/.test(main) && /Page 1 of 2/.test(main), "server pagination footer");
    ok(
      /\b[a-z]+-[a-z0-9-]+\b/.test(main) &&
        /(Health & Safety|Technology|Design & Marketing)/.test(main),
      "codes + categories from MySQL",
    );
    await page.screenshot({ path: path.join(out, "1-sa-list.png"), fullPage: true });
  },
  page,
);

await step(
  "Super Admin: search, filters, sort, pagination (server-side)",
  async () => {
    await page.getByRole("textbox", { name: "Search records" }).fill("IOSH");
    await settle(page, 1200);
    await idle(page);
    ok((await rows(page).count()) === 2, "search 'IOSH' → 2", await rows(page).count());
    await page.getByRole("textbox", { name: "Search records" }).fill("");
    await settle(page, 1200);
    await idle(page);
    await pick(page, 'main [aria-label="Status"]', "Draft");
    await settle(page, 900);
    await idle(page);
    ok(
      (await rows(page).count()) === 1 &&
        /ISO 45001 Lead Auditor/.test(await rows(page).first().innerText()),
      "status filter → draft course",
    );
    await pick(page, 'main [aria-label="Status"]', "All statuses");
    await pick(page, 'main [aria-label="Category"]', "Technology");
    await settle(page, 900);
    await idle(page);
    ok((await rows(page).count()) === 2, "category filter → 2 technology courses");
    await pick(page, 'main [aria-label="Category"]', "All categories");
    await settle(page, 900);
    await idle(page);
    await page.locator("main table thead").getByRole("button", { name: /Price/ }).click();
    await settle(page, 900);
    await idle(page);
    await page.locator("main table thead").getByRole("button", { name: /Price/ }).click();
    await settle(page, 900);
    await idle(page);
    ok(
      /First Aid at Work/.test(await rows(page).first().innerText()),
      "sort by price asc (cheapest first)",
      flat(await rows(page).first().innerText()).slice(0, 80),
    );
    await page.getByRole("button", { name: /^Next/ }).click();
    await settle(page, 900);
    await idle(page);
    ok(
      (await rows(page).count()) === 3 &&
        /Page 2 of 2/.test(await page.locator("main").innerText()),
      "page 2 (3 rows)",
    );
  },
  page,
);

await step(
  "Super Admin: add course (validation, then MySQL)",
  async () => {
    await page.getByRole("button", { name: "New Course" }).click();
    await page.locator("#courseTitle").waitFor();
    await settle(page, 1200);
    await page.fill("#courseTitle", "Cy");
    await page.fill("#duration", "a while");
    await page.getByRole("button", { name: /Publish Course to Catalog/ }).click();
    await settle(page, 400);
    const errs = flat(await page.locator("main").innerText());
    ok(
      /at least 5 characters/.test(errs) &&
        /Use a format like 8 Weeks/.test(errs) &&
        /brief summary is required/.test(errs),
      "client validation",
      errs.slice(0, 200),
    );
    await page.fill("#courseTitle", "Cyber Security Fundamentals");
    await page.fill("#courseCode", "iosh-ms");
    await page.fill("#duration", "6 Weeks (48 Hours)");
    await page.fill("#shortDescription", "Protect systems, networks and data from attacks.");
    await page.fill(
      "#description",
      "Threat modelling, network defence, identity, incident response and hands-on labs every week.",
    );
    await pick(page, "#category", "Technology");
    await page.getByRole("button", { name: /Publish Course to Catalog/ }).click();
    await page
      .locator("p.text-destructive")
      .filter({ hasText: /already uses this code/ })
      .waitFor({ timeout: 10000 });
    ok(true, "duplicate code rejected by the API, shown on the field");
    await page.fill("#courseCode", "cyb-101");
    await page.getByRole("button", { name: /Publish Course to Catalog/ }).click();
    ok(/Course published successfully/.test(await toastText(page, /published/)), "success toast");
    const row = sql(
      "SELECT CONCAT_WS('|', code, status, delivery_mode, duration_value, duration_unit, duration_hours, price, IFNULL(sale_price,'-'), commission_rate) FROM courses WHERE title = 'Cyber Security Fundamentals'",
    );
    ok(
      row === "CYB-101|active|live_virtual|6|weeks|48|80000.00|65000.00|12.00",
      "row in MySQL (code, status, duration, price/sale, commission)",
      row,
    );
    await rows(page).first().waitFor();
    await settle(page, 800);
    ok(
      /Total Courses\s*14/i.test(flat(await page.locator("main").innerText())),
      "back on the list, KPI updated",
    );
  },
  page,
);

await step(
  "Super Admin: edit course (protected code, saved to MySQL)",
  async () => {
    await page.getByRole("textbox", { name: "Search records" }).fill("Cyber Security");
    await settle(page, 1200);
    await idle(page);
    await rows(page).first().getByRole("button", { name: "Edit", exact: true }).click();
    await page.locator("#courseTitle").waitFor();
    await settle(page, 1200);
    ok(
      (await page.locator("#courseCode").isDisabled()) &&
        (await page.inputValue("#courseCode")) === "CYB-101",
      "code shown but not editable",
    );
    ok((await page.inputValue("#duration")) === "6 Weeks (48 Hours)", "duration loaded from MySQL");
    await page.fill("#courseTitle", "Cyber Security Fundamentals (2026)");
    await page.getByRole("button", { name: /Save Course Changes/ }).click();
    ok(/Course updated successfully/.test(await toastText(page, /updated/)), "update toast");
    ok(
      sql(
        "SELECT COUNT(*) FROM courses WHERE title = 'Cyber Security Fundamentals (2026)' AND code = 'CYB-101' AND sale_price = 65000",
      ) === "1",
      "updated in MySQL, other fields kept",
    );
  },
  page,
);

await step(
  "Super Admin: deactivate / activate / archive, delete safety",
  async () => {
    await page.getByRole("textbox", { name: "Search records" }).fill("IOSH Working");
    await settle(page, 1200);
    await idle(page);
    const more = () => rows(page).first().getByRole("button", { name: "More course actions" });
    await more().click();
    await page.getByRole("menuitem", { name: "Deactivate" }).click();
    await toastText(page, /deactivated/);
    ok(
      sql("SELECT status FROM courses WHERE code = 'iosh-ws'") === "inactive",
      "deactivated in MySQL",
    );
    await settle(page, 600);
    await more().click();
    await page.getByRole("menuitem", { name: "Activate" }).click();
    await toastText(page, /is now active/);
    ok(sql("SELECT status FROM courses WHERE code = 'iosh-ws'") === "active", "activated again");
    await settle(page, 600);
    await more().click();
    await page.getByRole("menuitem", { name: "Delete Course" }).click();
    await page.getByRole("button", { name: "Yes, Delete Course" }).click();
    ok(
      /can't be deleted/.test(await toastText(page, /can't be deleted/)),
      "course with enrollments can't be deleted",
    );
    ok(sql("SELECT COUNT(*) FROM courses WHERE code = 'iosh-ws'") === "1", "still in MySQL");
    await settle(page, 600);
    await more().click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await toastText(page, /archived/);
    ok(
      sql("SELECT status FROM courses WHERE code = 'iosh-ws'") === "archived" &&
        Number(
          sql(
            "SELECT COUNT(*) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.code = 'iosh-ws'",
          ),
        ) > 0,
      "archived, enrollments kept",
    );
    await page.screenshot({ path: path.join(out, "2-sa-actions.png"), fullPage: true });
  },
  page,
);

await step(
  "Super Admin: categories tab (MySQL)",
  async () => {
    await page.getByRole("tab", { name: "Categories" }).click();
    await settle(page, 1000);
    ok(
      /Health & Safety/.test(await page.locator("main").innerText()) &&
        (await page.getByText("View Courses").count()) === 6,
      "6 categories from MySQL",
    );
    await page.getByRole("button", { name: "Add Category" }).first().click();
    await page.fill("#catAddName", "Technology");
    await page.getByRole("dialog").getByRole("button", { name: "Add Category" }).click();
    await page
      .getByRole("dialog")
      .getByText(/already exists/)
      .first()
      .waitFor({ timeout: 8000 });
    ok(true, "duplicate category name rejected");
    await page.fill("#catAddName", "Cloud & DevOps");
    await page.fill("#catAddDesc", "AWS, Azure, CI/CD.");
    await page.getByRole("dialog").getByRole("button", { name: "Add Category" }).click();
    await toastText(page, /Category added/);
    ok(
      sql(
        "SELECT COUNT(*) FROM course_categories WHERE name = 'Cloud & DevOps' AND description = 'AWS, Azure, CI/CD.'",
      ) === "1",
      "category created in MySQL",
    );
    const card = (name) =>
      page
        .locator("main div.rounded-xl")
        .filter({ has: page.getByRole("heading", { name, exact: true }) })
        .last();
    await card("Cloud & DevOps").getByRole("button", { name: "Edit", exact: true }).click();
    await page.fill("#catEditName", "Cloud & DevOps Engineering");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await toastText(page, /Category updated/);
    ok(
      sql("SELECT COUNT(*) FROM course_categories WHERE name = 'Cloud & DevOps Engineering'") ===
        "1",
      "category renamed",
    );
    await card("Technology").getByRole("button", { name: "Category actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await pick(page, "#catMoveTo", "Cloud & DevOps Engineering");
    await page.getByRole("button", { name: "Yes, Delete Category" }).click();
    await toastText(page, /Category deleted/);
    ok(
      sql("SELECT COUNT(*) FROM course_categories WHERE name = 'Technology'") === "0" &&
        sql(
          "SELECT COUNT(*) FROM courses c JOIN course_categories k ON k.id = c.category_id WHERE k.name = 'Cloud & DevOps Engineering'",
        ) === "3",
      "category deleted, its 3 courses moved",
    );
  },
  page,
);

await step(
  "Super Admin: instructors tab (MySQL)",
  async () => {
    await page.getByRole("tab", { name: "Instructors" }).click();
    await settle(page, 1000);
    ok(/Dr\. Farah Naz/.test(await page.locator("main").innerText()), "instructors from MySQL");
    await page.getByRole("button", { name: "Add Instructor" }).click();
    await page.fill("#addName", "Engr. Hamza Rashid");
    await page.fill("#addRole", "Process Safety Lead");
    await page.fill("#addRating", "4.7");
    await page.getByRole("dialog").getByRole("button", { name: "Add Instructor" }).click();
    await toastText(page, /Instructor added/);
    ok(
      sql(
        "SELECT CONCAT(title, '|', rating, '|', status) FROM course_instructors WHERE name = 'Engr. Hamza Rashid'",
      ) === "Process Safety Lead|4.7|active",
      "instructor created in MySQL",
    );
    const farah = page
      .locator("main div.rounded-xl")
      .filter({ has: page.getByRole("heading", { name: "Dr. Farah Naz", exact: true }) })
      .last();
    await farah.locator("button[aria-haspopup='menu']").first().click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Yes, Remove Instructor" }).click();
    ok(/teaches/.test(await toastText(page, /teaches/)), "assigned instructor can't be removed");
    await page.screenshot({ path: path.join(out, "3-sa-instructors.png"), fullPage: true });
  },
  page,
);
await saCtx.close();

// ------------------------------------------------------------------ Admin / Manager
let { ctx: mCtx, page: m } = await manager();
let createdId = "";

await step(
  "Admin: courses list from MySQL",
  async () => {
    await m.goto(`${base}/admin/courses`, { waitUntil: "networkidle" });
    await rows(m).first().waitFor();
    await idle(m);
    await settle(m);
    const main = flat(await m.locator("main").innerText());
    ok(
      /Total Courses\s*14/i.test(main) &&
        /Active\s*12/i.test(main) &&
        /Draft\s*1/i.test(main) &&
        /Archived\s*1/i.test(main),
      "KPIs from MySQL",
      main.slice(0, 260),
    );
    ok((await rows(m).count()) === 10, "10 rows per page");
    await m.getByRole("textbox", { name: "Search courses" }).fill("farah");
    await settle(m, 1200);
    await idle(m);
    ok((await rows(m).count()) === 3, "search by instructor (server)", await rows(m).count());
    await m.getByRole("textbox", { name: "Search courses" }).fill("");
    await settle(m, 1200);
    await idle(m);
    await pick(m, 'main [aria-label="Status"]', "Archived");
    await settle(m, 1000);
    await idle(m);
    ok(
      (await rows(m).count()) === 1 &&
        /IOSH Working Safely/.test(await rows(m).first().innerText()) &&
        /status=archived/.test(m.url()),
      "status filter in URL",
    );
    await m.goto(`${base}/admin/courses?mock=error`, { waitUntil: "networkidle" });
    await settle(m, 800);
    ok(/couldn't load courses/i.test(await m.locator("main").innerText()), "error state");
    await m.goto(`${base}/admin/courses`, { waitUntil: "networkidle" });
    await rows(m).first().waitFor();
    await settle(m, 600);
    await m.screenshot({ path: path.join(out, "4-admin-list.png"), fullPage: true });
  },
  m,
);

await step(
  "Admin: add course with image (validation, API errors, MySQL)",
  async () => {
    await m.goto(`${base}/admin/courses/add`, { waitUntil: "networkidle" });
    await m.locator("#cf-title").waitFor();
    await settle(m, 800);
    await m.getByRole("radio", { name: /^Active/ }).click();
    await m.getByRole("button", { name: /Create active course/ }).click();
    await settle(m, 400);
    const errs = flat(await m.locator("form").innerText());
    ok(
      /Course title is required/.test(errs) &&
        /at least 40 characters/.test(errs) &&
        /Choose a category/.test(errs),
      "client validation",
      errs.slice(0, 200),
    );
    await m.fill("#cf-title", "IOSH Managing Safely");
    await m.fill(
      "#cf-description",
      "A practical, recognised course for managers who need to run safety in their teams.",
    );
    await pick(m, "#cf-categoryId", "Health & Safety");
    await pick(m, "#cf-instructorId", "Saima Qadir");
    await pick(m, "#cf-deliveryMode", "Live online");
    await m.fill("#cf-price", "30000");
    await m.locator("#cf-intakes-2026-11").click();
    await m.getByRole("button", { name: /Create active course/ }).click();
    await m
      .getByText("Another course already uses this title.")
      .first()
      .waitFor({ timeout: 10000 });
    ok(true, "duplicate title from the API shown on the field");
    await m.fill("#cf-title", "Leading Safety Culture");
    await m.locator("#cf-image").setInputFiles(png);
    await settle(m, 300);
    await m.getByRole("button", { name: /Create active course/ }).click();
    await m.waitForURL(/\/admin\/courses\/\d+$/, { timeout: 15000 });
    createdId = m.url().split("/").pop();
    ok(/created and is active/.test(await toastText(m, /created/)), "created toast");
    const row = sql(
      `SELECT CONCAT_WS('|', code, status, delivery_mode, price, JSON_UNQUOTE(JSON_EXTRACT(intakes, '$[0]')), image_path REGEXP '^courses/[a-f0-9]{32}[.]png$', commission_rate) FROM courses WHERE id = ${createdId}`,
    );
    ok(
      row === `CRS-${100 + Number(createdId)}|active|live_virtual|30000.00|2026-11|1|10.00`,
      "row + image path in MySQL",
      row,
    );
    await m.locator("main img").first().waitFor({ timeout: 8000 });
    await settle(m, 600);
    const info = await m
      .locator("main img")
      .evaluateAll((imgs) =>
        imgs.map((i) => ({ src: i.getAttribute("src"), w: i.naturalWidth, done: i.complete })),
      );
    const loaded = info.some((i) => i.src?.includes("/api/files/courses/") && i.w > 0);
    ok(loaded, "uploaded image served through the API", JSON.stringify(info));
    await m.screenshot({ path: path.join(out, "5-admin-profile.png"), fullPage: true });
  },
  m,
);

await step(
  "Admin: edit, bad image, status actions",
  async () => {
    await m.goto(`${base}/admin/courses/${createdId}/edit`, { waitUntil: "networkidle" });
    await m.locator("#cf-title").waitFor();
    await settle(m, 800);
    ok(
      (await m.inputValue("#cf-title")) === "Leading Safety Culture",
      "edit form loaded from MySQL",
    );
    await m.fill("#cf-price", "32000");
    await m.locator("#cf-image").setInputFiles(fakePng);
    await settle(m, 300);
    // A PHP file named .png passes the browser's type check; the API reads the contents and refuses it.
    const before = sql(`SELECT image_path FROM courses WHERE id = ${createdId}`);
    await m.getByRole("button", { name: /Save changes/ }).click();
    await m.waitForURL(new RegExp(`/admin/courses/${createdId}$`), { timeout: 15000 });
    ok(
      /image wasn't/.test(await toastText(m, /image wasn't/)),
      "disguised file rejected by the API, course still saved",
    );
    ok(
      sql(`SELECT price FROM courses WHERE id = ${createdId}`) === "32000.00" &&
        sql(`SELECT image_path FROM courses WHERE id = ${createdId}`) === before,
      "price saved, image unchanged",
    );
    await settle(m, 600);
    await m.getByRole("button", { name: "More actions" }).click();
    await m.getByRole("menuitem", { name: "Deactivate" }).click();
    await m
      .getByRole("alertdialog")
      .getByRole("button", { name: "Deactivate" })
      .or(m.getByRole("dialog").getByRole("button", { name: "Deactivate" }))
      .first()
      .click();
    await toastText(m, /deactivated/);
    ok(sql(`SELECT status FROM courses WHERE id = ${createdId}`) === "inactive", "deactivated");
    await m.getByRole("button", { name: "Activate", exact: true }).click();
    await toastText(m, /is now active/);
    ok(sql(`SELECT status FROM courses WHERE id = ${createdId}`) === "active", "activated");
    await settle(m, 500);
    await m.getByRole("button", { name: "More actions" }).click();
    await m.getByRole("menuitem", { name: "Archive" }).click();
    await m.getByRole("button", { name: "Archive course" }).click();
    await toastText(m, /archived/);
    ok(sql(`SELECT status FROM courses WHERE id = ${createdId}`) === "archived", "archived");
    await m.getByRole("tab", { name: "Activity" }).click();
    await settle(m, 500);
    const act = flat(await m.locator("main").innerText());
    ok(
      /Archived course/.test(act) &&
        /Activated course/.test(act) &&
        /Updated the image/.test(act) &&
        /Updated course/.test(act),
      "activity from user_activity_logs",
      act.slice(-300),
    );
  },
  m,
);

await step(
  "Admin: categories page",
  async () => {
    await m.goto(`${base}/admin/courses/categories`, { waitUntil: "networkidle" });
    await rows(m).first().waitFor();
    await settle(m);
    ok(
      (await rows(m).count()) === 6,
      "6 categories (after the Super Admin changes)",
      await rows(m).count(),
    );
    await m.getByRole("button", { name: "New category" }).click();
    await m.fill("#category-name", "health & safety");
    await m.getByRole("dialog").locator("button[type=submit]").click();
    await m
      .getByRole("dialog")
      .getByText(/already exists/)
      .first()
      .waitFor({ timeout: 8000 });
    ok(true, "duplicate name rejected");
    await m.keyboard.press("Escape");
  },
  m,
);

await step(
  "Admin: permissions hide actions; API still enforces",
  async () => {
    const role = sql("SELECT id FROM roles WHERE slug = 'admin'");
    sql(
      `DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ${role} AND p.name IN ('courses.archive','courses.create','courses.delete')`,
    );
    await mCtx.close();
    ({ ctx: mCtx, page: m } = await manager());
    await m.goto(`${base}/admin/courses`, { waitUntil: "networkidle" });
    await rows(m).first().waitFor();
    await settle(m, 1000);
    ok(
      (await m.getByRole("link", { name: "Add course" }).count()) === 0,
      "no Add course without courses.create",
    );
    await rows(m)
      .first()
      .getByRole("button", { name: /Actions for/ })
      .click();
    const items = (await m.getByRole("menuitem").allInnerTexts()).map(flat).join(",");
    ok(
      !/Archive|Delete|Duplicate/.test(items) && /Edit/.test(items),
      "row menu shows only allowed actions",
      items,
    );
    await m.keyboard.press("Escape");
    ok(
      (await m.getByRole("link", { name: "Add Course", exact: true }).count()) === 0,
      "Add Course tab hidden",
    );
    sql(
      `INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ${role}, id FROM permissions WHERE name IN ('courses.archive','courses.create','courses.delete')`,
    );
  },
  m,
);

await step(
  "Admin: session expiry → sign-in",
  async () => {
    sql(
      "DELETE s FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE u.email = 'manager@tstpartner.com'",
    );
    await m.goto(`${base}/admin/courses`, { waitUntil: "networkidle" });
    await settle(m, 1500);
    ok(/\/login/.test(m.url()), "redirected to /login", m.url());
  },
  m,
);
await mCtx.close();

await step("Responsive: Admin + Super Admin lists at 390px", async () => {
  for (const [who, url] of [
    ["sa", "/courses"],
    ["admin", "/admin/courses"],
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
