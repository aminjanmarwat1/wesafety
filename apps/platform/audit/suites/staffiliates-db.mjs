for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for Affiliates + Referrals (Super Admin, Admin, affiliate portal, learner sign-up)
// against the isolated test environment. Run after a fresh seed of the TEST database.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const api = process.env.API ?? "http://127.0.0.1:8001";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db)) throw new Error("staffiliates-db.mjs only runs against a *_test database");
const out = path.resolve("staffiliates-db");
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
  execFileSync("C:\\xampp\\mysql\\bin\\mysql.exe", ["-uroot", db, "-N", "-e", q], {
    stdio: ["ignore", "pipe", "pipe"],
  })
    .toString()
    .replace(/\r/g, "")
    .trim();
const n = (q) => Number(sql(q));
const browser = await chromium.launch({ channel: "msedge", headless: true });
const pageErrors = [];
const apiErrors = [];

async function fresh(width = 1440) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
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
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const toastText = async (page, re) =>
  flat(
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: re })
      .last()
      .innerText({ timeout: 10000 }),
  );
const clip = (page) => page.evaluate(() => navigator.clipboard.readText());
const rows = (page) => page.locator("main table tbody tr");
async function signIn(email, password, admin = false) {
  const { ctx, page } = await fresh();
  await page.goto(`${base}${admin ? "/secure-admin-login" : "/login"}`, {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await page.fill(admin ? "#sa-email" : "#login-email", email);
  await page.fill(admin ? "#sa-password" : "#login-password", password);
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL(admin ? "**/dashboard" : /\/(admin|affiliate|student|sales-agent)\//);
  return { ctx, page };
}
// A few extra pending applications so the Super Admin list has two pages.
for (let i = 0; i < 4; i++) {
  await fetch(`${api}/api/affiliates/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({
      name: `Queue Partner ${i + 1}`,
      email: `queue${i}.${Date.now()}@example.com`,
      phone: `+92 302 55500${i}${i}`,
      password: "Partner@2026x",
      acceptTerms: true,
    }),
  });
}
const totalAff = n("SELECT COUNT(*) FROM affiliates");

// ---------------------------------------------------------------- Super Admin /affiliates
{
  const { ctx, page } = await signIn("admin@tstpartner.com", "Admin@123", true);
  await step(
    "Super Admin affiliates: list from MySQL",
    async () => {
      await page.goto(`${base}/affiliates`, { waitUntil: "networkidle" });
      await rows(page).first().waitFor({ timeout: 15000 });
      await settle(page);
      ok(
        (await rows(page).count()) === 10,
        "first page shows 10 affiliates",
        await rows(page).count(),
      );
      const footer = flat(
        await page
          .locator("main")
          .getByText(/Page \d+ of \d+/)
          .innerText(),
      );
      ok(footer === `Page 1 of ${Math.ceil(totalAff / 10)}`, "server pagination", footer);
      const cards = flat(await page.locator("main").innerText());
      ok(
        /commission/i.test(cards) &&
          /PKR\s?[\d.,]+[KM]?/.test(cards) &&
          !/Mock|Sample/i.test(cards),
        "real commission card",
      );
      await page.getByRole("button", { name: "Next" }).click();
      await settle(page, 1200);
      ok((await rows(page).count()) === totalAff - 10, "page 2", await rows(page).count());
      await page.screenshot({ path: path.join(out, "1-sa-list.png"), fullPage: true });
    },
    page,
  );
  await step(
    "Super Admin affiliates: search, filter, sort",
    async () => {
      await page
        .getByPlaceholder("Search affiliates by name, email or referral code…")
        .fill("safetyfirst");
      await settle(page, 1500);
      ok(
        (await rows(page).count()) === 1 &&
          (await rows(page).first().innerText()).includes("Safety First Academy"),
        "search by email (server)",
      );
      await page.getByPlaceholder("Search affiliates by name, email or referral code…").fill("");
      await settle(page, 1200);
      await page.getByLabel("Status", { exact: true }).selectOption("suspended");
      await settle(page, 1200);
      const txt = (await rows(page).allInnerTexts()).join(" | ");
      ok(
        (await rows(page).count()) === 1 && txt.includes("Bilal"),
        "status filter",
        txt.slice(0, 200),
      );
      await page.getByLabel("Status", { exact: true }).selectOption("all");
      await settle(page, 1200);
      await page
        .locator("main th")
        .filter({ hasText: "Affiliate Partner" })
        .getByRole("button")
        .click();
      await settle(page, 1200);
      const names = await rows(page).locator("td:nth-child(1) button").allInnerTexts();
      ok(
        names.length > 3 &&
          names.join("|") ===
            [...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })).join("|"),
        "sorted by name",
        names,
      );
    },
    page,
  );
  await step(
    "Super Admin affiliates: approve / suspend / activate",
    async () => {
      await page
        .getByPlaceholder("Search affiliates by name, email or referral code…")
        .fill("SAAD26");
      await settle(page, 1500);
      await page
        .getByRole("button", { name: /^Actions for / })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Approve" }).click();
      await page.getByRole("button", { name: "Approve affiliate" }).click();
      ok(/active affiliate/.test(await toastText(page, /active affiliate/)), "approve toast");
      ok(
        sql("SELECT status FROM affiliates WHERE partner_code='SAAD26'") === "active",
        "approved in MySQL",
      );
      await page
        .getByPlaceholder("Search affiliates by name, email or referral code…")
        .fill("NADIA42");
      await settle(page, 1500);
      await page
        .getByRole("button", { name: /^Actions for / })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Suspend" }).click();
      await page.locator("#affiliate-reason").click();
      await page.getByRole("option", { name: "Brand guideline violations" }).click();
      await page.getByRole("button", { name: "Suspend affiliate" }).click();
      await settle(page, 1200);
      ok(
        sql(
          "SELECT CONCAT(status,'|',status_reason) FROM affiliates WHERE partner_code='NADIA42'",
        ) === "suspended|Brand guideline violations",
        "suspended with reason",
      );
      ok((await rows(page).first().innerText()).includes("Suspended"), "row shows Suspended");
      await page
        .getByRole("button", { name: /^Actions for / })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Activate" }).click();
      await settle(page, 1200);
      ok(
        sql("SELECT status FROM affiliates WHERE partner_code='NADIA42'") === "active",
        "re-activated",
      );
    },
    page,
  );
  await step(
    "Super Admin affiliates: copy link, details, attributed orders",
    async () => {
      await page
        .getByPlaceholder("Search affiliates by name, email or referral code…")
        .fill("KAMRAN31");
      await settle(page, 1500);
      await page.getByTitle("Copy Affiliate Link").first().click();
      await settle(page, 400);
      ok(
        (await clip(page)).endsWith("/student/register?ref=KAMRAN31"),
        "copied link",
        await clip(page),
      );
      await rows(page).first().locator("td:nth-child(1) button").click();
      const dlg = page.getByRole("dialog");
      await dlg.getByText(/Referral links \(\d+\)/).waitFor({ timeout: 10000 });
      ok(
        /Referral links \((\d+)\)/.exec(await dlg.innerText())[1] ===
          sql("SELECT COUNT(*) FROM affiliate_links WHERE affiliate_id=1"),
        "links count",
      );
      await dlg.getByRole("tab", { name: /Attributed orders/ }).click();
      const orders = flat(await dlg.innerText());
      ok(/ORD-\d+/.test(orders) && orders.includes("REF-"), "attributed orders with referral ids");
      await page.screenshot({ path: path.join(out, "2-sa-details.png") });
      await page.keyboard.press("Escape");
    },
    page,
  );
  await step(
    "Super Admin affiliates: add + edit",
    async () => {
      const email = `browser.${Date.now()}@example.com`;
      await page.getByRole("tab", { name: "Add Affiliate" }).click();
      await page.fill("#partner-name", "Browser Partner Co");
      await page.fill("#email", email);
      await page.fill("#phone", "+92 321 7654321");
      await page.fill("#city", "Multan");
      await page.getByRole("button", { name: "Register Affiliate" }).click();
      ok(/Registered/.test(await toastText(page, /Registered/)), "created toast");
      ok(
        sql(
          `SELECT CONCAT(a.status,'|',u.city) FROM affiliates a JOIN users u ON u.id=a.user_id WHERE u.email='${email}'`,
        ) === "active|Multan",
        "created in MySQL",
      );
      await page.getByPlaceholder("Search affiliates by name, email or referral code…").fill(email);
      await settle(page, 1500);
      await page
        .getByRole("button", { name: /^Actions for / })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Edit Affiliate" }).click();
      await page.locator("#city").waitFor();
      await settle(page, 600);
      ok(
        (await page.inputValue("#partner-name")) === "Browser Partner Co" &&
          (await page.locator("#referral-code").isDisabled()),
        "edit form loaded; code locked",
      );
      await page.fill("#city", "Faisalabad");
      await page.getByRole("button", { name: "Save Changes" }).click();
      ok(/Updated/.test(await toastText(page, /Updated/)), "updated toast");
      ok(sql(`SELECT city FROM users WHERE email='${email}'`) === "Faisalabad", "edit saved");
    },
    page,
  );
  await step(
    "Super Admin affiliates: performance + preserved panels",
    async () => {
      await page.getByRole("tab", { name: "Performance" }).click();
      await settle(page, 1500);
      const perf = flat(await page.locator("main").innerText());
      ok(
        /total attributed gmv/i.test(perf) && perf.includes("Kamran Ali"),
        "performance from MySQL",
        perf.slice(0, 200),
      );
      await page.getByRole("tab", { name: "Commission Rules" }).click();
      await settle(page, 500);
      ok(
        (await page.locator("main").innerText()).length > 200,
        "commission rules panel still renders (not migrated)",
      );
      await page.getByRole("tab", { name: "Marketing Materials" }).click();
      await settle(page, 500);
      // Reviewed override: marketing materials are implemented (migration 025); the tab now points to the
      // real library instead of the old "not available" placeholder, still with no invented assets.
      {
        const mk = await page.locator("main").innerText();
        const link = page.getByRole("link", { name: "Open marketing materials" });
        ok(
          /Marketing materials library/.test(mk) &&
            !/Not available yet/.test(mk) &&
            !/Partner Kit|MKT-0/.test(mk) &&
            (await link.getAttribute("href")) === "/materials",
          "marketing panel links to the real materials library, no invented assets or download counts",
        );
      }
    },
    page,
  );

  // ---------------------------------------------------------------- Super Admin /referrals
  await step(
    "Super Admin referrals",
    async () => {
      await page.goto(`${base}/referrals`, { waitUntil: "networkidle" });
      await rows(page).first().waitFor({ timeout: 15000 });
      await settle(page);
      const all = flat(await page.locator("main").innerText());
      ok(
        /total referrals/i.test(all) && all.includes(sql("SELECT COUNT(*) FROM referrals")),
        "real referral total",
        all.slice(0, 300),
      );
      ok(!all.includes("Advocate (Referrer)"), "student-to-student mock replaced");
      await page.getByRole("tab", { name: "Converted" }).click();
      await settle(page, 1500);
      const conv = n("SELECT COUNT(*) FROM referrals WHERE status='converted'");
      ok(
        (await page.locator("[role=tabpanel][data-state=active] table tbody tr").count()) ===
          Math.min(conv, 10),
        "converted tab",
        conv,
      );
      await page.getByRole("tab", { name: "Pending" }).click();
      await settle(page, 1500);
      ok(
        /All Pending \(\d+\)/.test(await page.locator("main").innerText()),
        "pending stage buttons",
      );
      await page.getByRole("tab", { name: "All Referrals" }).click();
      await settle(page, 800);
      await page
        .locator("[role=tabpanel][data-state=active]")
        .getByRole("button", { name: /^Actions for REF-/ })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Inspect Referral Details" }).click();
      await page.getByRole("dialog").getByText("Timeline").waitFor({ timeout: 10000 });
      ok(true, "referral details dialog with timeline");
      await page.keyboard.press("Escape");
      await page.getByRole("tab", { name: "Referral Rewards" }).click();
      await page
        .locator("main")
        .getByText(/\d+ commissions · \d+ referrals/)
        .first()
        .waitFor({ timeout: 20000 });
      await settle(page, 400);
      const rt = await page.locator("main").innerText();
      ok(
        /Top referrers/.test(rt) && !/Referral Rewards Program|Advocate Reward/.test(rt),
        "rewards tab shows the real referral commissions (Phase 3)",
      );
      await page.screenshot({ path: path.join(out, "3-sa-referrals.png"), fullPage: true });
    },
    page,
  );
  await ctx.close();
}

// ---------------------------------------------------------------- Admin
{
  const { ctx, page } = await signIn("manager@tstpartner.com", "Manager@123");
  await step(
    "Admin affiliates list + profile",
    async () => {
      await page.goto(`${base}/admin/affiliates`, { waitUntil: "networkidle" });
      await rows(page).first().waitFor({ timeout: 15000 });
      await settle(page);
      ok((await rows(page).count()) >= 8, "rows from MySQL");
      await page.getByLabel("Search affiliates").fill("nadia");
      await settle(page, 1500);
      ok(
        (await rows(page).count()) === 1 &&
          (await rows(page).first().innerText()).includes("NADIA42"),
        "search",
      );
      await page.goto(`${base}/admin/affiliates/AFF-0001?tab=orders`, { waitUntil: "networkidle" });
      await settle(page, 1500);
      ok(
        /ORD-\d+/.test(await page.locator("[role=tabpanel]").innerText()),
        "profile → attributed orders",
      );
      await page.goto(`${base}/admin/affiliates/AFF-0001?tab=commissions`, {
        waitUntil: "networkidle",
      });
      await settle(page, 1000);
      ok(
        /COM-\d{6}/.test(await page.locator("[role=tabpanel]").innerText()),
        "commissions tab: real commissions",
      );
      await page.goto(`${base}/admin/affiliates/AFF-0001?tab=links`, { waitUntil: "networkidle" });
      await settle(page, 1000);
      ok((await page.locator("[role=tabpanel]").innerText()).includes("AFF-KMR031"), "links tab");
    },
    page,
  );
  await step(
    "Admin referrals list + review",
    async () => {
      await page.goto(`${base}/admin/referrals?status=pending`, { waitUntil: "networkidle" });
      await settle(page, 1500);
      const statuses = await rows(page).locator("td:nth-child(6)").allInnerTexts();
      const pendingCount = n(
        "SELECT COUNT(*) FROM referrals WHERE status IN ('registered','qualified')",
      );
      ok(
        pendingCount === 0
          ? /no referrals/i.test(await page.locator("main").innerText())
          : statuses.length === Math.min(pendingCount, 10) &&
              statuses.every((s) => /Registered|Qualified/i.test(s)),
        "?status=pending (sidebar link) works",
        [pendingCount, statuses],
      );
      await page.goto(`${base}/admin/referrals?status=converted`, { waitUntil: "networkidle" });
      await settle(page, 1500);
      const id = flat(await rows(page).first().locator("td:nth-child(1)").innerText());
      await page.getByRole("button", { name: `Actions for ${id}` }).click();
      await page.getByRole("menuitem", { name: "Reject" }).click();
      await page.locator("#affiliate-reason").click();
      await page.getByRole("option").first().click();
      await page.getByRole("button", { name: "Reject referral" }).click();
      await settle(page, 1500);
      ok(
        sql(`SELECT status FROM referrals WHERE id=${Number(id.slice(4))}`) === "rejected",
        "rejected in MySQL",
        id,
      );
      await page.goto(`${base}/admin/referrals/${id}`, { waitUntil: "networkidle" });
      await settle(page, 1200);
      ok((await page.locator("main").innerText()).includes("Rejected"), "detail shows rejected");
      await page
        .getByRole("button", { name: /Restore/ })
        .first()
        .click();
      await settle(page, 1500);
      ok(
        sql(`SELECT status FROM referrals WHERE id=${Number(id.slice(4))}`) === "converted",
        "restored → converted",
      );
    },
    page,
  );
  await ctx.close();
}

// ---------------------------------------------------------------- Affiliate portal
{
  const { ctx, page } = await signIn("affiliate@tstpartner.com", "Affiliate@123");
  await step(
    "Affiliate dashboard",
    async () => {
      await page.goto(`${base}/affiliate/dashboard`, { waitUntil: "networkidle" });
      await settle(page, 1500);
      const txt = flat(await page.locator("main").innerText());
      ok(
        /referral clicks/i.test(txt) &&
          /attributed revenue/i.test(txt) &&
          /commission earned/i.test(txt),
        "real KPIs + commission earned",
        txt.slice(0, 300),
      );
      await page.screenshot({ path: path.join(out, "4-aff-dashboard.png"), fullPage: true });
    },
    page,
  );
  await step(
    "Affiliate referral links: create + copy + turn off",
    async () => {
      await page.goto(`${base}/affiliate/referral-links`, { waitUntil: "networkidle" });
      await settle(page, 1200);
      const before = n("SELECT COUNT(*) FROM affiliate_links WHERE affiliate_id=1");
      await page.getByRole("button", { name: "Create Referral Link" }).first().click();
      await page.fill("#link-name", "Browser LinkedIn post");
      await page.getByRole("button", { name: "Create link" }).click();
      await page.getByText("Your link is ready").waitFor({ timeout: 10000 });
      const ready = flat(await page.getByRole("dialog").innerText());
      const code = /AFF-[A-Z2-9]{6}/.exec(ready)?.[0];
      ok(
        code && n("SELECT COUNT(*) FROM affiliate_links WHERE affiliate_id=1") === before + 1,
        "link created",
        code,
      );
      await page.getByRole("dialog").getByRole("button", { name: "Copy Link" }).click();
      await settle(page, 300);
      ok(
        (await clip(page)).endsWith(`/student/register?ref=${code}`),
        "copied full URL on this origin",
        await clip(page),
      );
      await page.getByRole("button", { name: "Done" }).click();
      await settle(page, 800);
      await page.getByRole("button", { name: "Actions for Browser LinkedIn post" }).click();
      await page.getByRole("menuitem", { name: "Turn off" }).click();
      await page
        .getByRole("alertdialog")
        .or(page.getByRole("dialog"))
        .getByRole("button", { name: /Turn off/ })
        .last()
        .click();
      await settle(page, 1200);
      ok(
        sql(`SELECT status FROM affiliate_links WHERE code='${code}'`) === "disabled",
        "turned off in MySQL",
      );
      await page.screenshot({ path: path.join(out, "5-aff-links.png"), fullPage: true });
    },
    page,
  );
  await step(
    "Affiliate referrals + performance + profile",
    async () => {
      await page.goto(`${base}/affiliate/referrals?range=12m`, { waitUntil: "networkidle" });
      await settle(page, 1500);
      const txt = flat(await page.locator("main").innerText());
      ok(
        /total referrals/i.test(txt) && /REF-\d{6}/.test(txt) && !/@[a-z0-9-]+\./i.test(txt),
        "own referrals, no learner emails",
        txt.slice(0, 300),
      );
      await page.goto(`${base}/affiliate/performance`, { waitUntil: "networkidle" });
      await settle(page, 1500);
      ok((await page.locator("main").innerText()).length > 300, "performance renders");
      await page.goto(`${base}/affiliate/profile`, { waitUntil: "networkidle" });
      await settle(page, 1200);
      ok(
        (await page.locator("main").innerText()).includes("KAMRAN31"),
        "profile shows partner code",
      );
    },
    page,
  );
  await step(
    "Affiliate can't open staff pages",
    async () => {
      for (const p of ["/affiliates", "/admin/affiliates", "/admin/referrals"]) {
        await page.goto(`${base}${p}`, { waitUntil: "networkidle" });
        await settle(page, 800);
        ok(
          !new URL(page.url()).pathname.startsWith(p),
          `${p} → redirected (${new URL(page.url()).pathname})`,
        );
      }
    },
    page,
  );
  await ctx.close();
}

// ---------------------------------------------------------------- Learner arrives through a link
let learnerCode = "";
{
  const { ctx, page } = await fresh();
  await step(
    "Learner: referral link → click recorded → sign-up attributed",
    async () => {
      const clicks = n(
        "SELECT COUNT(*) FROM referral_clicks c JOIN affiliate_links l ON l.id=c.affiliate_link_id WHERE l.code='AFF-KMRNEB'",
      );
      await page.goto(`${base}/student/register?ref=AFF-KMRNEB`, {
        waitUntil: "networkidle",
        timeout: 120000,
      });
      await settle(page, 1500);
      ok(
        n(
          "SELECT COUNT(*) FROM referral_clicks c JOIN affiliate_links l ON l.id=c.affiliate_link_id WHERE l.code='AFF-KMRNEB'",
        ) ===
          clicks + 1,
        "click recorded",
      );
      const vid = (await ctx.cookies()).find((c) => c.name === "tst_vid");
      ok(vid && vid.httpOnly && /^[a-f0-9]{32}$/.test(vid.value), "HttpOnly visitor cookie", vid);
      const card = flat(
        await page.locator("[role=status]").filter({ hasText: "Referral Code" }).innerText(),
      );
      ok(
        card.includes("AFF-KMRNEB") && card.includes("TST partner") && !/% off/.test(card),
        "referral card (no discount claim)",
        card,
      );
      const email = `linked.${Date.now()}@example.com`;
      await page.fill("#reg-firstName", "Linked");
      await page.fill("#reg-lastName", "Learner");
      await page.fill("#reg-email", email);
      await page.fill("#reg-phone", "+92 345 1112233");
      await page.fill("#reg-password", "Learner@2026x");
      await page.fill("#reg-confirm", "Learner@2026x");
      await page.locator("#reg-agree").click();
      await page.getByRole("button", { name: /^Create Account/ }).click();
      await page.getByText("Account created successfully.").waitFor({ timeout: 10000 });
      learnerCode = sql(`SELECT student_code FROM students WHERE email='${email}'`);
      ok(
        sql(
          `SELECT CONCAT(a.partner_code,'|',r.status,'|',l.code) FROM referrals r JOIN affiliates a ON a.id=r.affiliate_id JOIN affiliate_links l ON l.id=r.affiliate_link_id WHERE r.student_id=(SELECT id FROM students WHERE student_code='${learnerCode}')`,
        ) === "KAMRAN31|registered|AFF-KMRNEB",
        "learner attributed to the link",
        learnerCode,
      );
    },
    page,
  );
  await ctx.close();
}
{
  const { ctx, page } = await signIn("manager@tstpartner.com", "Manager@123");
  await step(
    "Create order: attribution is read-only and kept on the order",
    async () => {
      await page.goto(`${base}/admin/orders`, { waitUntil: "networkidle" });
      await settle(page, 1000);
      await page
        .getByRole("button", { name: /Create Order/i })
        .first()
        .click();
      await page.locator("#co-student").click();
      await page.getByPlaceholder("Type a name, ID or email…").fill(learnerCode);
      await settle(page, 1200);
      const opt = flat(
        await page.getByRole("option").filter({ hasText: learnerCode }).first().innerText(),
      );
      ok(opt.includes("referred by Kamran Ali"), "picker shows the referral", opt);
      await page.getByRole("option").filter({ hasText: learnerCode }).first().click();
      const box = flat(await page.locator("#co-affiliate").innerText());
      ok(
        box.startsWith("Kamran Ali") && /REF-\d{6}/.test(box),
        "attributed affiliate shown read-only",
        box,
      );
      ok(
        (await page.locator("#co-source").isDisabled()) &&
          flat(await page.locator("#co-source").innerText()) === "Affiliate",
        "source locked to Affiliate",
      );
      await page.locator("#co-course-0").click();
      await page.getByRole("option", { name: /^IOSH Managing Safely ·/ }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /^Create order/i })
        .click();
      await settle(page, 2000);
      ok(
        sql(
          `SELECT CONCAT(o.affiliate_id,'|',o.source,'|',o.referral_id IS NOT NULL) FROM orders o JOIN students s ON s.id=o.student_id WHERE s.student_code='${learnerCode}' ORDER BY o.id DESC LIMIT 1`,
        ) === "1|affiliate|1",
        "order attributed in MySQL",
      );
      await page.screenshot({ path: path.join(out, "6-order-attribution.png") });
    },
    page,
  );
  await ctx.close();
}

// ---------------------------------------------------------------- Public affiliate application
{
  const { ctx, page } = await fresh();
  await step(
    "Affiliate application page",
    async () => {
      await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 120000 });
      await page.getByRole("link", { name: "Apply to become an affiliate" }).click();
      await page.waitForURL("**/affiliate/register");
      await page.locator("#aff-name").waitFor();
      await page.getByRole("button", { name: "Submit application" }).click();
      await settle(page, 300);
      ok((await page.locator("[role=alert]").count()) >= 4, "client validation");
      const email = `apply.${Date.now()}@example.com`;
      await page.fill("#aff-name", "Browser Applicant");
      await page.fill("#aff-email", email);
      await page.fill("#aff-phone", "+92 311 2223344");
      await page.fill("#aff-password", "Partner@2026x");
      await page.fill("#aff-confirm", "Partner@2026x");
      await page.locator("#aff-acceptTerms").click();
      await page.getByRole("button", { name: "Submit application" }).click();
      await page.getByText("Application received").waitFor({ timeout: 10000 });
      ok(
        sql(
          `SELECT a.status FROM affiliates a JOIN users u ON u.id=a.user_id WHERE u.email='${email}'`,
        ) === "pending",
        "pending application in MySQL",
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${base}/affiliate/register`, { waitUntil: "networkidle" });
      await settle(page, 500);
      ok(
        (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0,
        "no horizontal overflow on mobile",
      );
    },
    page,
  );
  await ctx.close();
}

console.log("page errors:", pageErrors.length ? pageErrors.slice(0, 5) : "none");
console.log("api 5xx:", apiErrors.length ? apiErrors.slice(0, 5) : "none");
ok(pageErrors.length === 0 && apiErrors.length === 0, "no page errors / server errors");
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
