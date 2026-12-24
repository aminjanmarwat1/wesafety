for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for Orders & Payments (Super Admin /orders and Admin /admin/orders)
// against the isolated test environment. Run after a fresh seed of the TEST database.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync, readFileSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db)) throw new Error("storders-db.mjs only runs against a *_test database");
const out = path.resolve("storders-db");
mkdirSync(out, { recursive: true });
let pass = 0,
  fail = 0;
const ok = (c, label, extra) => {
  if (c) {
    pass++;
    console.log("  ✓", label);
  } else {
    fail++;
    console.log("  ✗", label, extra === undefined ? "" : JSON.stringify(extra).slice(0, 400));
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
const ord = (num, col = "status") => sql(`SELECT ${col} FROM orders WHERE order_number='${num}'`);
const pay = (ref, col = "status") =>
  sql(`SELECT ${col} FROM payments WHERE transaction_ref='${ref}'`);
/** A pending order whose only payment is awaiting verification (amount = total). */
const awaitingOrders = () =>
  sql(
    "SELECT o.order_number FROM orders o WHERE o.status='pending' AND o.amount_paid=0 AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='payment' AND p.status='pending') ORDER BY o.id",
  )
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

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
/** Picks a student in the Create order dialog and adds the given courses. */
async function fillCreate(page, studentCode, courses) {
  const dlg = page.getByRole("dialog");
  await page.locator("#co-student").click();
  await page.getByPlaceholder("Type a name, ID or email…").fill(studentCode);
  await settle(page, 1000);
  await page.getByRole("option").filter({ hasText: studentCode }).first().click();
  for (let i = 0; i < courses.length; i++) {
    if (i > 0) await dlg.getByRole("button", { name: "Add course" }).click();
    await page.locator(`#co-course-${i}`).click();
    await page.getByRole("option", { name: new RegExp(`^${courses[i]} ·`) }).click();
  }
}

const total = Number(sql("SELECT COUNT(*) FROM orders"));
const enrollmentsBefore = Number(sql("SELECT COUNT(*) FROM enrollments"));
const waiting = awaitingOrders();
const studentA = sql(
  "SELECT student_code FROM students WHERE deleted_at IS NULL AND status='active' AND NOT EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=students.id AND c.code IN ('graphic-design','iosh-ws')) ORDER BY id LIMIT 1",
);
const studentB = sql(
  "SELECT student_code FROM students WHERE deleted_at IS NULL AND status='active' AND NOT EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=students.id AND c.code IN ('digital-marketing','iosh-ws')) ORDER BY id DESC LIMIT 1",
);

// ------------------------------------------------------------------ Super Admin
const { ctx: saCtx, page } = await superAdmin();
const panel = () => page.getByRole("tabpanel");
const panelRows = () => panel().locator("table tbody tr");
const search = async (term) => {
  await panel().getByRole("textbox", { name: "Search records" }).fill(term);
  await settle(page, 1200);
  await idle(page);
};

await step(
  "Super Admin: All orders from MySQL",
  async () => {
    await page.goto(`${base}/orders`, { waitUntil: "networkidle" });
    await panelRows().first().waitFor();
    await idle(page);
    await settle(page);
    const main = flat(await page.locator("main").innerText());
    ok(
      (await panelRows().count()) === 10 &&
        new RegExp(`of ${total} records`).test(main) &&
        new RegExp(`Page 1 of ${Math.ceil(total / 10)}`).test(main),
      `server pagination (10 of ${total})`,
      main.slice(0, 200),
    );
    const shown = [...main.matchAll(/ORD-\d+/g)].map((m) => m[0]);
    ok(
      shown.length >= 10 &&
        Number(
          sql(
            `SELECT COUNT(*) FROM orders WHERE order_number IN (${shown.map((s) => `'${s}'`).join(",")})`,
          ),
        ) === new Set(shown).size,
      "every order on the page exists in MySQL",
    );
    ok(!/Approve commission|View commission/.test(main), "no mock commission actions");
    await page.screenshot({ path: path.join(out, "1-sa-all.png"), fullPage: true });
  },
  page,
);

await step(
  "Super Admin: search, filters, pagination (server-side)",
  async () => {
    const num = sql("SELECT order_number FROM orders ORDER BY id LIMIT 1");
    await search(num);
    ok(
      (await panelRows().count()) === 1 && (await panelRows().first().innerText()).includes(num),
      `search by order number ${num}`,
    );
    await search("");
    const cancelled = sql("SELECT COUNT(*) FROM orders WHERE status='cancelled'");
    await page.selectOption('main select[aria-label="Status"]', "cancelled");
    await settle(page, 1000);
    await idle(page);
    ok(
      new RegExp(`of ${cancelled} records`).test(await page.locator("main").innerText()) &&
        (await panelRows().allInnerTexts()).every((t) => /Cancelled/.test(t)),
      `status = cancelled (${cancelled})`,
    );
    await page.selectOption('main select[aria-label="Status"]', "all");
    await page.selectOption('main select[aria-label="Payment status"]', "awaiting_verification");
    await settle(page, 1000);
    await idle(page);
    ok(
      new RegExp(
        `of ${waiting.length + Number(sql("SELECT COUNT(DISTINCT o.id) FROM orders o JOIN payments p ON p.order_id=o.id WHERE p.type='payment' AND p.status='pending' AND o.amount_paid>0"))} records`,
      ).test(await page.locator("main").innerText()),
      "payment status = awaiting verification",
    );
    await page.selectOption('main select[aria-label="Payment status"]', "all");
    await page.selectOption('main select[aria-label="Payment method"]', "jazzcash");
    await settle(page, 1000);
    await idle(page);
    ok((await panelRows().count()) > 0, "payment method filter");
    await page.selectOption('main select[aria-label="Payment method"]', "all");
    await page.selectOption('main select[aria-label="Course"]', { label: "IOSH Working Safely" });
    await settle(page, 1000);
    await idle(page);
    const iosh = sql(
      "SELECT COUNT(DISTINCT order_id) FROM order_items oi JOIN courses c ON c.id=oi.course_id WHERE c.code='iosh-ws'",
    );
    ok(
      new RegExp(`of ${iosh} records`).test(await page.locator("main").innerText()) &&
        (await panelRows().allInnerTexts()).every((t) => t.includes("IOSH Working Safely")),
      `course filter (${iosh})`,
    );
    await page.selectOption('main select[aria-label="Course"]', "all");
    const [req] = await Promise.all([
      page.waitForRequest(
        (r) => r.url().includes("/api/orders?") && r.url().includes("date_from="),
      ),
      page.selectOption('main select[aria-label="Date"]', "30d"),
    ]);
    ok(/date_from=\d{4}-\d{2}-\d{2}/.test(req.url()), "date range sent to the API");
    await page.selectOption('main select[aria-label="Date"]', "all");
    await settle(page, 1000);
    await idle(page);
    await panel().getByRole("button", { name: /^Next/ }).click();
    await settle(page, 900);
    await idle(page);
    ok(/Page 2 of/.test(await page.locator("main").innerText()), "page 2");
  },
  page,
);

await step(
  "Super Admin: Pending tab — KPIs and Approve (no auto-enroll)",
  async () => {
    await page.getByRole("tab", { name: "Pending" }).click();
    await panelRows().first().waitFor();
    await idle(page);
    await settle(page, 900);
    const main = flat(await page.locator("main").innerText());
    const pending = sql("SELECT COUNT(*) FROM orders WHERE status='pending'");
    ok(
      new RegExp(`Pending Orders\\s*${pending}`, "i").test(main) &&
        /Awaiting Verification\s*\d+/i.test(main),
      `KPIs from MySQL (${pending} pending)`,
      main.slice(0, 400),
    );
    ok(!/Clearance Time|Commission on Hold/.test(main), "no invented KPIs");
    const num = waiting[0];
    const ref = sql(
      `SELECT p.transaction_ref FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.order_number='${num}' AND p.status='pending'`,
    );
    await search(num);
    await panelRows().first().getByRole("button", { name: "Approve" }).click();
    ok(/Payment verified/.test(await toastText(page, /Payment verified/)), "toast");
    ok(
      pay(ref) === "paid" && ord(num) === "confirmed" && ord(num, "payment_status") === "paid",
      `${num}: payment paid, order confirmed`,
      { pay: pay(ref), ord: ord(num) },
    );
    ok(
      Number(sql("SELECT COUNT(*) FROM enrollments")) === enrollmentsBefore,
      "no enrollment created automatically",
    );
    ok(
      sql(
        `SELECT COUNT(*) FROM user_activity_logs WHERE action='payments.confirmed' AND target_type='order' AND target_id=(SELECT id FROM orders WHERE order_number='${num}')`,
      ) === "1",
      "logged",
    );
  },
  page,
);

await step(
  "Super Admin: Reject a payment with a reason",
  async () => {
    const num = waiting[1];
    const ref = sql(
      `SELECT p.transaction_ref FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.order_number='${num}' AND p.status='pending'`,
    );
    await search(num);
    await panelRows().first().getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Reject Payment" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reject payment" }).click();
    ok(/Choose a reason/.test(await page.getByRole("dialog").innerText()), "reason required");
    await pick(page, "#reject-reason", "Deposit not found on the bank statement");
    await page.getByRole("dialog").getByRole("button", { name: "Reject payment" }).click();
    await toastText(page, /rejected/);
    ok(
      pay(ref) === "failed" && ord(num) === "pending" && ord(num, "amount_paid") === "0.00",
      `${ref} failed, order still pending and unpaid`,
    );
  },
  page,
);

await step(
  "Super Admin: Inspect → record a payment → approve",
  async () => {
    const num = waiting[1];
    await search(num);
    await panelRows()
      .first()
      .getByRole("button", { name: `Inspect ${num}` })
      .click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText("Payments & refunds").waitFor({ timeout: 10000 });
    await settle(page, 400);
    const text = flat(await dlg.innerText());
    ok(
      text.includes(num) &&
        /Rejected/.test(text) &&
        /Deposit not found/.test(text) &&
        /Commissions for this order are calculated in the Commissions module/.test(text),
      "dialog shows the ledger from MySQL",
      text.slice(0, 300),
    );
    await dlg.getByRole("button", { name: "Record Payment" }).click();
    await page.getByRole("dialog").filter({ hasText: "Record payment ·" }).waitFor();
    await page.getByRole("radio", { name: /^Awaiting verification/ }).click();
    await page.fill("#pay-reference", "IBFT-SA-0001");
    await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
    await toastText(page, /awaiting verification/);
    ok(pay("IBFT-SA-0001") === "pending" && ord(num) === "pending", "pending payment recorded");
    await search(num);
    await panelRows()
      .first()
      .getByRole("button", { name: `Inspect ${num}` })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Approve Payment" }).click();
    await toastText(page, /Payment verified/);
    ok(
      pay("IBFT-SA-0001") === "paid" && ord(num) === "confirmed",
      "approved from the dialog → confirmed",
    );
    await page.keyboard.press("Escape");
  },
  page,
);

let saOrder = "";
await step(
  "Super Admin: New Order (two courses, paid) → Enroll from the order",
  async () => {
    await page.getByRole("button", { name: "New Order" }).click();
    await page.getByRole("dialog").filter({ hasText: "Create Course Order" }).waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Create order" }).click();
    ok(/Select a student/.test(await page.getByRole("dialog").innerText()), "client validation");
    await fillCreate(page, studentA, ["Graphic Design Pro", "IOSH Working Safely"]);
    await page.locator("#co-pay").click();
    await page.getByRole("dialog").getByRole("button", { name: "Create order" }).click();
    const t = await toastText(page, /created for/);
    saOrder = t.match(/ORD-\d+/)?.[0] ?? "";
    await page.locator("[data-sonner-toast]").filter({ hasText: saOrder }).hover();
    const expected = Number(
      sql(
        "SELECT SUM(CASE WHEN sale_price IS NOT NULL AND sale_price < price THEN sale_price ELSE price END) FROM courses WHERE code IN ('graphic-design','iosh-ws')",
      ),
    );
    ok(
      saOrder &&
        ord(saOrder) === "confirmed" &&
        Number(ord(saOrder, "total")) === expected &&
        sql(
          `SELECT COUNT(*) FROM order_items WHERE order_id=(SELECT id FROM orders WHERE order_number='${saOrder}')`,
        ) === "2",
      `${saOrder}: 2 items at course prices, paid`,
      { t, total: ord(saOrder, "total"), expected },
    );
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: saOrder })
      .getByRole("button", { name: "View" })
      .click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText("Courses (2)").waitFor({ timeout: 10000 });
    await dlg.getByRole("button", { name: "Enroll" }).first().click();
    await toastText(page, /enrolled in/);
    await settle(page, 800);
    const linked = sql(
      `SELECT COUNT(*) FROM enrollments e JOIN order_items oi ON oi.id=e.order_item_id JOIN orders o ON o.id=oi.order_id WHERE o.order_number='${saOrder}'`,
    );
    ok(
      linked === "1" && (await dlg.getByRole("button", { name: "Enroll" }).count()) === 1,
      "one item enrolled through the Enrollment module, linked by order_item_id",
    );
    await page.screenshot({ path: path.join(out, "2-sa-review.png") });
    await page.keyboard.press("Escape");
  },
  page,
);

await step(
  "Super Admin: partial refund from the row menu",
  async () => {
    await page.getByRole("tab", { name: "All" }).click();
    await settle(page, 600);
    await search(saOrder);
    await panelRows()
      .first()
      .getByRole("button", { name: `Actions for ${saOrder}` })
      .click();
    await page.getByRole("menuitem", { name: "Issue refund" }).click();
    await page.getByRole("radio", { name: /^Partial refund/ }).click();
    await page.fill("#refund-amount", "1000");
    await pick(page, "#refund-reason", "Schedule clash");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Refund PKR/ })
      .click();
    await toastText(page, /refunded to/);
    ok(
      ord(saOrder, "amount_refunded") === "1000.00" &&
        ord(saOrder, "payment_status") === "partially_refunded" &&
        sql(
          `SELECT COUNT(*) FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.order_number='${saOrder}' AND p.type='refund' AND p.parent_id IS NOT NULL`,
        ) === "1",
      "refund row linked; order partially refunded",
    );
    await page.getByRole("tab", { name: "Refunded" }).click();
    await settle(page, 600);
    await search(saOrder);
    ok(
      /Schedule clash/.test(await panelRows().first().innerText()),
      "Refunded tab shows it with the reason",
    );
  },
  page,
);

await step(
  "Super Admin: cancel an unpaid order",
  async () => {
    const num = waiting[2];
    await page.getByRole("tab", { name: "Pending" }).click();
    await settle(page, 600);
    await search(num);
    await panelRows().first().getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Cancel Order" }).click();
    await pick(page, "#cancel-reason", "Duplicate order");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
    await toastText(page, /cancelled/);
    ok(
      ord(num) === "cancelled" &&
        ord(num, "cancel_reason") === "Duplicate order" &&
        sql(
          `SELECT COUNT(*) FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.order_number='${num}' AND p.status='pending'`,
        ) === "0",
      "cancelled; its pending payment cancelled too",
    );
    await page.getByRole("tab", { name: "Cancelled" }).click();
    await settle(page, 600);
    await search(num);
    ok(
      /Duplicate order/.test(await panelRows().first().innerText()),
      "Cancelled tab shows the reason",
    );
  },
  page,
);

await step(
  "Super Admin: export CSV (real rows)",
  async () => {
    await page.getByRole("tab", { name: "All" }).click();
    await settle(page, 600);
    await search("");
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }),
      page.getByRole("button", { name: "Export CSV" }).first().click(),
    ]);
    const file = path.join(out, "orders.csv");
    await download.saveAs(file);
    const lines = readFileSync(file, "utf8")
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/);
    const now = Number(sql("SELECT COUNT(*) FROM orders"));
    ok(
      /^"?Order ID"?,/.test(lines[0]) &&
        lines.length === now + 1 &&
        lines.slice(1).every((l) => /ORD-\d+/.test(l)),
      `CSV has all ${now} orders`,
      lines.length,
    );
  },
  page,
);

await step(
  "Super Admin: dashboard quick action opens the real dialog",
  async () => {
    await page.goto(`${base}/dashboard`, { waitUntil: "networkidle" });
    await settle(page, 800);
    await page.getByRole("tab", { name: "Quick Actions" }).click();
    await settle(page, 600);
    await page.getByText("Create Order", { exact: true }).first().click();
    await page
      .getByRole("dialog")
      .filter({ hasText: "Create Course Order" })
      .waitFor({ timeout: 8000 });
    ok(true, "Create Course Order dialog");
    await page.keyboard.press("Escape");
  },
  page,
);
await saCtx.close();

// ------------------------------------------------------------------ Admin / Manager
let { ctx: mCtx, page: m } = await manager();
const rows = () => m.locator("main table tbody tr");
let adminOrder = "";

await step(
  "Admin: orders list from MySQL",
  async () => {
    await m.goto(`${base}/admin/orders`, { waitUntil: "networkidle" });
    await rows().first().waitFor();
    await idle(m);
    await settle(m);
    const main = flat(await m.locator("main").innerText());
    const t = Number(sql("SELECT COUNT(*) FROM orders"));
    ok(
      new RegExp(`Total Orders\\s*${t}`, "i").test(main) && (await rows().count()) === 10,
      `KPIs + 10 rows of ${t}`,
      main.slice(0, 260),
    );
    const num = sql("SELECT order_number FROM orders ORDER BY id DESC LIMIT 1");
    await m.getByRole("textbox", { name: "Search orders" }).fill(num);
    await settle(m, 1200);
    await idle(m);
    ok((await rows().count()) === 1 && /q=ORD-/.test(m.url()), "search (in the URL)");
    await m.getByRole("textbox", { name: "Search orders" }).fill("");
    await settle(m, 1200);
    await idle(m);
    await pick(m, 'main [aria-label="Status"]', "Pending");
    await settle(m, 1000);
    await idle(m);
    ok(
      /status=pending/.test(m.url()) &&
        (await rows().allInnerTexts()).every((r) => /Pending|Part-paid/.test(r)),
      "status filter",
    );
    await pick(m, 'main [aria-label="Payment status"]', "Awaiting verification");
    await settle(m, 1000);
    await idle(m);
    ok(
      /payment=awaiting_verification/.test(m.url()) &&
        (await rows().allInnerTexts()).every((r) => /Awaiting verification/.test(r)),
      "payment status filter",
    );
    await m.goto(`${base}/admin/orders`, { waitUntil: "networkidle" });
    await rows().first().waitFor();
    await pick(m, 'main [aria-label="Course"]', "IOSH Managing Safely");
    await settle(m, 1000);
    await idle(m);
    ok(
      /course=\d+/.test(m.url()) &&
        (await rows().allInnerTexts()).every((r) => /IOSH Managing/.test(r)),
      "course filter by id",
    );
    await pick(m, 'main [aria-label="Payment method"]', "Bank transfer");
    await settle(m, 1000);
    await idle(m);
    ok(/method=bank_transfer/.test(m.url()), "method filter");
    await m.goto(`${base}/admin/orders?mock=error`, { waitUntil: "networkidle" });
    await settle(m, 800);
    ok(/couldn't load orders/i.test(await m.locator("main").innerText()), "error state");
    await m.goto(`${base}/admin/orders?q=no-such-order-xyz`, { waitUntil: "networkidle" });
    await settle(m, 1200);
    ok(/No orders match your filters/.test(await m.locator("main").innerText()), "empty state");
    await m.goto(`${base}/admin/orders`, { waitUntil: "networkidle" });
    await rows().first().waitFor();
    await settle(m);
    await m.screenshot({ path: path.join(out, "3-admin-list.png"), fullPage: true });
  },
  m,
);

await step(
  "Admin: create a multi-course order (prices from the database)",
  async () => {
    await m.getByRole("button", { name: "Create order" }).first().click();
    await m.getByRole("dialog").filter({ hasText: "Create Course Order" }).waitFor();
    ok(
      (await m
        .locator("#co-price-0")
        .isDisabled()
        .catch(() => true)) === true,
      "unit price locked without orders.override_price",
    );
    await fillCreate(m, studentB, ["IOSH Working Safely", "Digital Marketing Mastery"]);
    await m.locator("#co-notes").fill("Walk-in purchase");
    await m.getByRole("dialog").getByRole("button", { name: "Create order" }).click();
    const t = await toastText(m, /created for/);
    adminOrder = t.match(/ORD-\d+/)?.[0] ?? "";
    await m.locator("[data-sonner-toast]").filter({ hasText: adminOrder }).hover();
    const expected = Number(
      sql(
        "SELECT SUM(CASE WHEN sale_price IS NOT NULL AND sale_price < price THEN sale_price ELSE price END) FROM courses WHERE code IN ('iosh-ws','digital-marketing')",
      ),
    );
    ok(
      adminOrder &&
        ord(adminOrder) === "pending" &&
        ord(adminOrder, "payment_status") === "unpaid" &&
        Number(ord(adminOrder, "total")) === expected &&
        ord(adminOrder, "notes") === "Walk-in purchase",
      `${adminOrder} saved (total ${expected})`,
    );
    await m
      .locator("[data-sonner-toast]")
      .filter({ hasText: adminOrder })
      .getByRole("button", { name: "View" })
      .click();
    await m.waitForURL(`**/admin/orders/${adminOrder}`);
    await m.getByText("prices as charged").waitFor();
    await settle(m, 500);
    const text = flat(await m.locator("main").innerText());
    ok(
      /IOSH Working Safely/.test(text) &&
        /Digital Marketing Mastery/.test(text) &&
        /Balance due/.test(text) &&
        /After payment/.test(text),
      "details page from MySQL",
      text.slice(0, 300),
    );
  },
  m,
);

await step(
  "Admin: pending payment → reject → record → paid → enroll → complete",
  async () => {
    await m.getByRole("button", { name: "Record payment" }).click();
    await m.getByRole("radio", { name: /^Awaiting verification/ }).click();
    await m.fill("#pay-reference", "SLIP-ADM-01");
    await m.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
    await toastText(m, /awaiting verification/);
    await m.getByTestId("payment-SLIP-ADM-01").waitFor();
    await settle(m, 500);
    ok(
      /Awaiting verification/i.test(await m.getByTestId("payment-SLIP-ADM-01").innerText()) &&
        pay("SLIP-ADM-01") === "pending",
      "ledger shows the pending payment",
    );
    await m.getByTestId("payment-SLIP-ADM-01").getByRole("button", { name: "Reject" }).click();
    await pick(m, "#reject-reason", "Amount doesn't match");
    await m.getByRole("dialog").getByRole("button", { name: "Reject payment" }).click();
    await toastText(m, /rejected/);
    ok(pay("SLIP-ADM-01") === "failed", "rejected (record kept)");
    await settle(m, 600);
    await m.getByRole("button", { name: "Record payment" }).click();
    await m.fill("#pay-amount", "1");
    await m.fill("#pay-amount", String(Number(ord(adminOrder, "total")) + 1));
    await m.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
    ok(
      /The most that can be paid is/.test(await m.getByRole("dialog").innerText()),
      "overpayment blocked in the form",
    );
    await m.fill("#pay-amount", ord(adminOrder, "total"));
    await m.fill("#pay-reference", "CASH-ADM-01");
    await m.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
    await toastText(m, /recorded/);
    // An earlier "recorded" toast can still be on screen — wait for the payment itself, not the toast.
    for (let i = 0; i < 25 && pay("CASH-ADM-01") !== "paid"; i++) await settle(m, 200);
    ok(
      ord(adminOrder) === "confirmed" &&
        ord(adminOrder, "payment_status") === "paid" &&
        pay("CASH-ADM-01") === "paid",
      "paid in full → confirmed",
    );
    ok(
      Number(
        sql(
          `SELECT COUNT(*) FROM enrollments e JOIN order_items oi ON oi.id=e.order_item_id JOIN orders o ON o.id=oi.order_id WHERE o.order_number='${adminOrder}'`,
        ),
      ) === 0,
      "payment does not enroll automatically",
    );
    await settle(m, 600);
    for (let i = 0; i < 2; i++) {
      await m.locator("main").getByRole("button", { name: "Enroll", exact: true }).first().click();
      await toastText(m, /enrolled in/);
      await settle(m, 800);
    }
    ok(
      sql(
        `SELECT COUNT(*) FROM enrollments e JOIN order_items oi ON oi.id=e.order_item_id JOIN orders o ON o.id=oi.order_id WHERE o.order_number='${adminOrder}'`,
      ) === "2" &&
        (await m
          .locator("main")
          .getByText(/^ENR-\d+$/)
          .count()) === 2,
      "both items enrolled and linked",
    );
    await m.getByRole("button", { name: "Mark completed" }).click();
    await m
      .getByRole("alertdialog")
      .or(m.getByRole("dialog"))
      .getByRole("button", { name: "Mark completed" })
      .last()
      .click();
    await toastText(m, /completed/);
    ok(ord(adminOrder) === "completed", "completed");
    await settle(m, 800);
    const timeline = flat(await m.locator("main").innerText());
    ok(
      /rejected/i.test(timeline) && /verified|recorded/i.test(timeline),
      "timeline from user_activity_logs",
      timeline.slice(-500),
    );
    await m.screenshot({ path: path.join(out, "4-admin-detail.png"), fullPage: true });
  },
  m,
);

await step(
  "Admin: refund limit and partial refund",
  async () => {
    await m.getByRole("button", { name: "Refund", exact: true }).click();
    const dlg = m.getByRole("dialog");
    const full = Number(ord(adminOrder, "amount_paid"));
    if (full > 50000) {
      ok(
        /need a Super Admin/.test(await dlg.innerText()) &&
          (await dlg.getByRole("button", { name: /^Refund PKR/ }).isDisabled()),
        "full refund over the PKR 50,000 Admin limit is blocked",
      );
    }
    await m.getByRole("radio", { name: /^Partial refund/ }).click();
    await m.fill("#refund-amount", "5000");
    await dlg.getByRole("button", { name: /^Refund PKR/ }).click();
    ok(/Choose a reason/.test(await dlg.innerText()), "reason required");
    await pick(m, "#refund-reason", "Requested by student");
    await m.fill("#refund-note", "Missed first week");
    await dlg.getByRole("button", { name: /^Refund PKR/ }).click();
    await toastText(m, /refunded to/);
    ok(
      ord(adminOrder, "amount_refunded") === "5000.00" &&
        ord(adminOrder, "payment_status") === "partially_refunded" &&
        ord(adminOrder) === "completed",
      "partially refunded; status kept",
    );
    await settle(m, 600);
    ok(/Net received/.test(await m.locator("main").innerText()), "financial summary shows refunds");
  },
  m,
);

await step(
  "Admin: cancel an unpaid order from the list",
  async () => {
    const num = waiting[3];
    await m.goto(`${base}/admin/orders?q=${num}`, { waitUntil: "networkidle" });
    await rows().first().waitFor();
    await settle(m);
    await rows()
      .first()
      .getByRole("button", { name: `Actions for ${num}` })
      .click();
    await m.getByRole("menuitem", { name: "Cancel" }).click();
    await m.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
    ok(/Choose a reason/.test(await m.getByRole("dialog").innerText()), "reason required");
    await pick(m, "#cancel-reason", "Payment not received");
    await m.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
    await toastText(m, /cancelled/);
    ok(ord(num) === "cancelled", `${num} cancelled`);
  },
  m,
);

await step(
  "Admin: Quick Actions → Create Order opens the real dialog",
  async () => {
    await m.goto(`${base}/admin/dashboard/quick-actions`, { waitUntil: "networkidle" });
    await settle(m, 600);
    await m.getByRole("button", { name: "Create Order", exact: true }).first().click();
    await m.waitForURL("**/admin/orders**");
    await m
      .getByRole("dialog")
      .filter({ hasText: "Create Course Order" })
      .waitFor({ timeout: 8000 });
    await settle(m, 500);
    ok(!/create=/.test(m.url()), "dialog open, ?create cleared from the URL", m.url());
    await m.keyboard.press("Escape");
  },
  m,
);

await step(
  "Admin: permissions hide controls; API still enforces",
  async () => {
    const role = sql("SELECT id FROM roles WHERE slug='admin'");
    const names = "'orders.create','orders.refund','orders.cancel','payments.create'";
    sql(
      `DELETE rp FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=${role} AND p.name IN (${names})`,
    );
    try {
      await mCtx.close();
      ({ ctx: mCtx, page: m } = await manager());
      await m.goto(`${base}/admin/orders?status=pending`, { waitUntil: "networkidle" });
      await rows().first().waitFor();
      await settle(m, 1000);
      ok(
        (await m.getByRole("button", { name: "Create order" }).count()) === 0,
        "no Create order button",
      );
      await rows()
        .first()
        .getByRole("button", { name: /Actions for/ })
        .click();
      const items = (await m.getByRole("menuitem").allInnerTexts()).map(flat).join(",");
      ok(
        !/Record payment|Refund|Cancel/.test(items) && /View/.test(items),
        "row menu shows only allowed actions",
        items,
      );
      await m.keyboard.press("Escape");
      await m.goto(`${base}/admin/orders/${adminOrder}`, { waitUntil: "networkidle" });
      await m.getByText("prices as charged").waitFor();
      await settle(m, 600);
      ok(
        (await m.getByRole("button", { name: "Refund", exact: true }).count()) === 0 &&
          (await m.getByRole("button", { name: "Record payment" }).count()) === 0,
        "details page hides Refund / Record payment",
      );
      const status = await m.evaluate(async () => {
        const csrf = document.cookie.match(/tst_csrf=([^;]+)/)?.[1] ?? "";
        const r = await fetch("/api/orders", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": decodeURIComponent(csrf) },
          body: JSON.stringify({ studentId: "x", items: [] }),
        });
        return r.status;
      });
      ok(status === 403, "API refuses order creation (403)", status);
    } finally {
      sql(
        `INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ${role}, id FROM permissions WHERE name IN (${names})`,
      );
    }
  },
  m,
);
await mCtx.close();

await step("Responsive: both order pages at 390px", async () => {
  for (const [who, url] of [
    ["sa", "/orders"],
    ["admin", "/admin/orders"],
  ]) {
    const { ctx, page: p } = who === "sa" ? await superAdmin() : await manager();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(`${base}${url}`, { waitUntil: "networkidle" });
    await settle(p, 1200);
    const overflow = await p.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    ok(overflow <= 1, `${who}: no horizontal page overflow`, overflow);
    await p.screenshot({ path: path.join(out, `5-${who}-mobile.png`), fullPage: true });
    await ctx.close();
  }
});

ok(pageErrors.length === 0, "no page errors", pageErrors.slice(0, 5).join(" | "));
ok(apiErrors.length === 0, "no 5xx API responses", apiErrors.slice(0, 5).join(" | "));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
