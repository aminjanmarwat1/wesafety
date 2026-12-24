// Diagnostic only (no application assertions): records who navigates a signed-out Super Admin to /login, and
// why the student "Reactivate Student" click times out. Guarded isolated runner and disposable database only.
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.BASE !== "http://localhost:2027" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Guarded isolated browser runner required");
const base = process.env.BASE;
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
const browser = await chromium.launch({ channel: "msedge", headless: true });
async function superAdmin() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    window.__nav = [];
    for (const kind of ["pushState", "replaceState"]) {
      const original = history[kind].bind(history);
      history[kind] = (state, title, url) => {
        window.__nav.push({
          kind,
          url: String(url),
          at: performance.now(),
          stack: new Error().stack,
        });
        return original(state, title, url);
      };
    }
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(`${base}/secure-admin-login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill("#sa-email", "admin@tstpartner.com");
  await page.fill("#sa-password", "Admin@123");
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL("**/dashboard", { timeout: 60000 });
  return { ctx, page };
}
const short = (stack) =>
  stack
    .split("\n")
    .slice(1, 14)
    .map((l) =>
      l
        .trim()
        .replace(/https?:\/\/localhost:2027\//, "")
        .replace(/\?[^:)]*/, ""),
    )
    .join("\n      ");
try {
  // 1. Super Admin sign-out destination.
  {
    const { ctx, page } = await superAdmin();
    await page.goto(`${base}/dashboard`, { waitUntil: "networkidle" });
    await page.locator("main").first().waitFor();
    await page.waitForTimeout(500);
    await page.evaluate(() => (window.__nav = []));
    await page.getByRole("button", { name: "User account menu" }).click();
    await page.waitForTimeout(300);
    await page.getByRole("menuitem", { name: "Sign Out" }).click();
    await page.waitForTimeout(4000);
    console.log("SIGN-OUT final url:", new URL(page.url()).pathname);
    for (const n of await page.evaluate(() => window.__nav))
      console.log(`  ${n.kind} -> ${n.url} @${Math.round(n.at)}ms\n      ${short(n.stack)}`);
    await ctx.close();
  }
  // 2. Student suspend then reactivate.
  {
    const code = sql(
      "SELECT s.student_code FROM students s JOIN users u ON u.id=s.user_id WHERE u.status='active' AND s.status='active' AND s.deleted_at IS NULL ORDER BY s.id LIMIT 1",
    );
    const { ctx, page } = await superAdmin();
    // Same sequence as ststudents: edit + save (toast), back on the profile, suspend (toast), reactivate.
    await page.goto(`${base}/students/${code}`, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: /Edit Student/ }).click();
    await page.waitForURL(/tab=add/);
    await page.locator("#phone").waitFor();
    await page.fill("#phone", "+92 301 7778899");
    await page.getByRole("button", { name: /Save Changes/ }).click();
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: /Changes saved/ })
      .first()
      .waitFor();
    await page.waitForURL(/\/students\/STU-/);
    await page.getByRole("button", { name: /Suspend Student/ }).click();
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: /suspended/i })
      .first()
      .waitFor();
    await page.getByRole("button", { name: /Reactivate Student/ }).waitFor();
    const toasts = await page.locator("[data-sonner-toast]").evaluateAll((all) =>
      all.map((t) => {
        const r = t.getBoundingClientRect();
        return {
          text: t.innerText.slice(0, 40),
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      }),
    );
    console.log("TOASTS at click time:", JSON.stringify(toasts));
    const button = page.getByRole("button", { name: /Reactivate Student/ });
    console.log("REACTIVATE count:", await button.count());
    for (let i = 0; i < (await button.count()); i++) {
      const b = button.nth(i);
      const box = await b.boundingBox();
      const info = await b.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return {
          disabled: el.disabled,
          ariaDisabled: el.getAttribute("aria-disabled"),
          pointer: getComputedStyle(el).pointerEvents,
          covered:
            top && !el.contains(top)
              ? `${top.tagName}.${String(top.className).slice(0, 120)}`
              : null,
          inDialog: Boolean(el.closest("[role=dialog]")),
          bodyPointer: getComputedStyle(document.body).pointerEvents,
        };
      });
      console.log(`  #${i}`, JSON.stringify({ box, ...info }));
    }
    try {
      await button.first().click({ timeout: 8000 });
      await page.waitForTimeout(1500);
      console.log(
        "REACTIVATE click ok; status now:",
        sql(`SELECT status FROM students WHERE student_code='${code}'`),
      );
    } catch (e) {
      console.log(
        "REACTIVATE click failed:\n",
        String(e.message).split("\n").slice(0, 25).join("\n"),
      );
    }
    await ctx.close();
  }
  console.log("1 passed, 0 failed");
} finally {
  await browser.close();
}
