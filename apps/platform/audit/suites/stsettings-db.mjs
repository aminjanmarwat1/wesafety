for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for Settings & account management in every portal on the isolated TEST database:
// real preferences saved to MySQL, real sessions (sign out another device), honest "not available"
// controls, real platform values instead of invented ones, the Admin profile, mobile layout.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const api = process.env.API ?? "http://127.0.0.1:8001";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db)) throw new Error("stsettings-db.mjs only runs against a *_test database");
const out = path.resolve("stsettings-db");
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
  execFileSync(
    "C:\\xampp\\mysql\\bin\\mysql.exe",
    ["-uroot", db, "-N", "-e", `SET time_zone = '+00:00'; ${q}`],
    { stdio: ["ignore", "pipe", "pipe"] },
  )
    .toString()
    .replace(/\r/g, "")
    .trim();
const n = (q) => Number(sql(q));
const prefsOf = (email) => {
  const raw = sql(
    `SELECT preferences FROM user_preferences p JOIN users u ON u.id = p.user_id WHERE u.email='${email}'`,
  );
  return raw ? JSON.parse(raw) : null;
};
const notifOf = (email) => {
  const raw = sql(
    `SELECT preferences FROM notification_preferences p JOIN users u ON u.id = p.user_id WHERE u.email='${email}'`,
  );
  return raw ? JSON.parse(raw) : null;
};
const liveSessions = (email) =>
  n(
    `SELECT COUNT(*) FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE u.email='${email}' AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP()`,
  );
const browser = await chromium.launch({ channel: "msedge", headless: true });
const pageErrors = [];
const apiErrors = [];
const PHONE =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
async function apiLogin(email, password) {
  const res = await fetch(`${api}/api/auth/login`, {
    method: "POST",
    headers: { Origin: base, "Content-Type": "application/json", "User-Agent": PHONE },
    body: JSON.stringify({ email, password }),
  });
  const jar = {};
  for (const sc of res.headers.getSetCookie?.() ?? []) {
    const [kv] = sc.split(";");
    const [k, v] = kv.split("=");
    jar[k] = v;
  }
  return async (p) =>
    (
      await fetch(api + p, {
        headers: {
          Origin: base,
          Cookie: Object.entries(jar)
            .map(([k, v]) => `${k}=${v}`)
            .join("; "),
        },
      })
    ).status;
}

async function fresh(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /Application Error/.test(m.text()))
      pageErrors.push(m.text().slice(0, 200));
  });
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
  }
}
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const main = async (page) => flat(await page.locator("main").innerText({ timeout: 20000 }));
async function signIn(mail, pw, admin = false, viewport) {
  const { ctx, page } = await fresh(viewport);
  await page.goto(`${base}${admin ? "/secure-admin-login" : "/login"}`, {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await page.fill(admin ? "#sa-email" : "#login-email", mail);
  await page.fill(admin ? "#sa-password" : "#login-password", pw);
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL(admin ? "**/dashboard" : /\/(admin|affiliate|student|sales-agent)\//);
  return { ctx, page };
}
async function visit(page, url, expectRe, timeout = 30000) {
  await page.goto(`${base}${url}`, { waitUntil: "networkidle", timeout: 120000 });
  await page
    .locator("main")
    .getByText(expectRe)
    .locator("visible=true")
    .first()
    .waitFor({ timeout });
  await settle(page, 600);
  return main(page);
}
async function pick(page, id, option) {
  await page.locator(`#${id}`).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
async function saveSection(page, toastRe) {
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText(toastRe).first().waitFor({ timeout: 15000 });
  await settle(page, 600);
}
// Invented values the old mock pages showed.
const MOCK =
  /Raast|Strict 2FA|Online \(200 OK\)|Tailwind Slate|Vector PNG|Hamid Qureshi|EMP-1042|PAYROLL-AGT203|39\.45\.|111\.119\.|182\.17|demo — no emails|This is a demo|Demo:/i;

await step(
  "1. Learner: notifications, learning preferences, disabled controls, real sessions",
  async () => {
    const { page } = await signIn("student@example.com", "Student@123");
    let text = await visit(page, "/student/settings?section=notifications", /Notify me about/);
    ok(
      /Saved for when TST turns on email delivery/i.test(text) &&
        !text.includes("student@example.com (demo"),
      "email preference is honest about delivery",
    );
    await page.locator("#set-reward").click();
    await saveSection(page, /Settings saved/);
    ok(
      notifOf("student@example.com")?.reward === false,
      "reward notifications off — saved in notification_preferences",
      notifOf("student@example.com"),
    );
    text = await visit(page, "/student/settings?section=learning", /Applies to My Courses/);
    await pick(page, "set-courseView", "Compact list");
    await saveSection(page, /Settings saved/);
    const p = prefsOf("student@example.com");
    ok(p?.sections?.learning?.courseView === "list", "course view saved in user_preferences", p);
    ok(
      (await page.locator("#set-autoplay, #set-resume").count()) === 0 &&
        !/course player|studied modules|next module/i.test(await page.locator("body").innerText()),
      "no retired course-player settings (autoplay, resume)",
    );
    await page.reload({ waitUntil: "networkidle" });
    await page.locator("#set-courseView").waitFor();
    ok(
      /Compact list/.test(await page.locator("#set-courseView").innerText()),
      "the saved value is shown after a reload",
    );
    text = await visit(page, "/student/settings", /Region & language/);
    ok(
      (await page.locator("#set-language").isDisabled()) && /Not available yet/.test(text),
      "General: disabled with an honest note",
    );
    text = await visit(page, "/student/settings?section=privacy", /Visibility/);
    ok(
      (await page.locator("#set-profile").isDisabled()) && /Not available yet/.test(text),
      "Privacy: disabled with an honest note",
    );
    const other = await apiLogin("student@example.com", "Student@123");
    text = await visit(page, "/student/settings?section=security", /Login Sessions/);
    ok(
      /This device/.test(text) && /Chrome on Android/.test(text) && /Edge on Windows/.test(text),
      "real sessions: this browser + the phone signed in through the API",
      text.match(/Login Sessions.{0,300}/)?.[0],
    );
    ok(
      !MOCK.test(text) && !/\d+\.\d+\.\d+\.\d+/.test(text),
      "no IP addresses or invented sessions",
    );
    const before = liveSessions("student@example.com");
    await page
      .getByRole("button", { name: /Sign out Chrome on Android|^Sign out$/ })
      .first()
      .click();
    await page
      .getByRole("alertdialog")
      .or(page.getByRole("dialog"))
      .getByRole("button", { name: "Sign out" })
      .click();
    await page
      .getByText(/signed out/i)
      .first()
      .waitFor({ timeout: 15000 });
    await settle(page, 800);
    ok(
      liveSessions("student@example.com") === before - 1 &&
        (await other("/api/account/security")) === 401,
      "that device is really signed out (session revoked in MySQL)",
      { before, after: liveSessions("student@example.com") },
    );
    await page.screenshot({ path: path.join(out, "1-learner-security.png") });
  },
);

await step(
  "2. Affiliate: notifications saved, unsupported sections disabled, real programme rules",
  async () => {
    const { page } = await signIn("affiliate@tstpartner.com", "Affiliate@123");
    let text = await visit(
      page,
      "/affiliate/settings?section=notifications",
      /What to tell me about/,
    );
    await page.locator("#set-notifications-campaigns").click();
    await saveSection(page, /Notification settings saved/);
    ok(
      notifOf("affiliate@tstpartner.com")?.campaigns === false,
      "campaign notifications off — saved",
      notifOf("affiliate@tstpartner.com"),
    );
    text = await visit(page, "/affiliate/settings?section=payout", /Payout rules/);
    ok(
      /Minimum payout PKR 5,000/.test(text) && !/Every two weeks/.test(text),
      "payout rules from the server (no invented schedule)",
      text.match(/Payout rules.{0,200}/)?.[0],
    );
    ok(
      (await page.locator("#set-payout-method").isDisabled()) && /Not available yet/.test(text),
      "payout preferences disabled with a note",
    );
    text = await visit(page, "/affiliate/settings?section=referral", /Attribution rules/);
    ok(
      /30 days/.test(text) && (await page.locator("#set-referral-excludeOwnClicks").isDisabled()),
      "attribution window from config; tracking choices disabled",
    );
    text = await visit(page, "/affiliate/settings?section=security", /Login Sessions/);
    ok(
      /This device/.test(text) && !MOCK.test(text) && !/mock data/i.test(text),
      "real sessions, no demo wording",
    );
  },
);

await step("3. Sales agent: display and sales preferences saved and applied", async () => {
  const { page } = await signIn("sales@example.com", "Sales@123");
  await visit(page, "/sales-agent/settings?section=display", /Appearance/);
  await pick(page, "set-theme", "Dark");
  await saveSection(page, /Settings saved/);
  ok(
    prefsOf("sales@example.com")?.sections?.display?.theme === "dark",
    "theme saved in user_preferences",
  );
  ok(
    await page.evaluate(() => document.documentElement.classList.contains("dark")),
    "dark theme applied to the portal",
  );
  await visit(page, "/sales-agent/settings?section=sales", /Defaults/);
  await pick(page, "set-leadPriority", "High");
  await saveSection(page, /Settings saved/);
  ok(
    prefsOf("sales@example.com")?.sections?.sales?.leadPriority === "high",
    "default lead priority saved",
  );
  ok(
    await page.locator("#set-followUpReminder").isDisabled(),
    "follow-up reminder timing disabled (fixed for everyone)",
  );
  const text = await visit(page, "/sales-agent/settings", /Region & language/);
  ok(
    (await page.locator("#set-currency").isDisabled()) && /Not available yet/.test(text),
    "General disabled",
  );
  await visit(page, "/sales-agent/settings?section=display", /Appearance/);
  await pick(page, "set-theme", "Light");
  await saveSection(page, /Settings saved/);
});

await step("4. Admin: start page, display, programme preferences, real limits", async () => {
  const { page } = await signIn("manager@tstpartner.com", "Manager@123");
  let text = await visit(page, "/admin/settings", /Working in the Admin panel/);
  ok(
    (await page.locator("#set-general-rowsPerPage").isDisabled()) && /Not available yet/.test(text),
    "unsupported general controls disabled",
  );
  await pick(page, "set-general-landingPage", "Commissions");
  await saveSection(page, /General settings saved/);
  ok(
    prefsOf("manager@tstpartner.com")?.sections?.general?.landingPage === "/admin/commissions",
    "start page saved in user_preferences",
  );
  text = await visit(page, "/admin/settings?section=commissions", /Your commission limits/);
  ok(
    /Up to 15%/.test(text) && /Up to 10%/.test(text) && /PKR 50,000/.test(text),
    "limits from the server configuration",
    text.match(/Your commission limits.{0,250}/)?.[0],
  );
  ok(
    await page.locator("#set-commission-flagAbove").isDisabled(),
    "personal commission preferences disabled",
  );
  text = await visit(
    page,
    "/admin/settings?section=notifications",
    /What you're notified about|Email digest/,
  );
  ok(
    /Optional notification emails are unavailable/.test(text),
    "email/digest choices are honest about delivery",
  );
  const second = await signIn("manager@tstpartner.com", "Manager@123");
  ok(
    new URL(second.page.url()).pathname === "/admin/commissions",
    "signing in again lands on the saved start page",
    second.page.url(),
  );
  await second.ctx.close();
  await visit(page, "/admin/settings", /Working in the Admin panel/);
  await pick(page, "set-general-landingPage", "Dashboard");
  await saveSection(page, /General settings saved/);
});

await step("5. Admin profile: real contact edit, sessions, 2FA status", async () => {
  const { page } = await signIn("manager@tstpartner.com", "Manager@123");
  let text = await visit(page, "/admin/profile", /Contact information/);
  ok(
    !MOCK.test(text),
    "no invented manager, employee id, sessions or activity",
    text.match(MOCK)?.[0],
  );
  ok(
    // Two-factor is implemented (migration 026): an unenrolled account on a server with a key reads
    // "Not enabled", never "Enabled" or the no-key "Unavailable".
    text.includes("manager@tstpartner.com") &&
      /Two-factor\s*Not enabled/.test(text) &&
      !/Two-factor\s*(Enabled|Unavailable)/.test(text),
    "real email; two-factor shown as not enabled for an unenrolled account",
  );
  await page.getByRole("button", { name: "Edit contact information" }).click();
  await page.fill("#pf-phone", "+92 300 5550101");
  await page.fill("#pf-location", "Multan");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Contact details updated.").first().waitFor({ timeout: 15000 });
  await settle(page, 800);
  ok(
    sql("SELECT CONCAT(phone,'|',city) FROM users WHERE email='manager@tstpartner.com'") ===
      "+92 300 5550101|Multan",
    "phone and city saved to MySQL",
  );
  text = await main(page);
  ok(text.includes("Multan") && /Profile updated/.test(text), "page and activity show the change");
  ok(/This device/.test(text) && !/\d+\.\d+\.\d+\.\d+/.test(text), "real sessions, no IPs");
  await page.screenshot({ path: path.join(out, "5-admin-profile.png"), fullPage: true });
});

await step("6. Super Admin: real platform values, own notifications and security", async () => {
  const { page } = await signIn("admin@tstpartner.com", "Admin@123", true);
  let text = await visit(page, "/settings", /Regional & Localization/);
  ok(
    !MOCK.test(text),
    "no invented values (Raast, Strict 2FA, webhook 200 OK…)",
    text.match(MOCK)?.[0],
  );
  ok(
    /Asia\/Karachi/.test(text) && /PKR/.test(text) && /10\+ char passwords/.test(text),
    "currency, time zone and password policy from the server",
  );
  // Maintenance mode and the staff 2FA policy are implemented: the Super Admin sees the real controls.
  ok(
    (await page.locator("#ps-maintenance-enabled").count()) === 1 &&
      (await page.locator("#sa-enforceMfa").count()) === 1 &&
      /Staff two-factor authentication/.test(text),
    "maintenance mode and staff 2FA policy are real Super Admin controls",
  );
  await page.getByRole("tab", { name: "Commission Settings" }).click();
  await settle(page, 600);
  text = await main(page);
  ok(/10%/.test(text) && /14 days/.test(text), "commission programme values from the server");
  await page.getByRole("tab", { name: "Notification Settings" }).click();
  await page
    .getByText(/Email digest/)
    .first()
    .waitFor({ timeout: 15000 });
  await page.getByRole("tab", { name: "Security" }).click();
  await page.getByText("Recent sign-ins").first().waitFor({ timeout: 15000 });
  text = await main(page);
  ok(
    /This device/.test(text) && /Signed in/.test(text),
    "Super Admin sessions and sign-in history",
  );
  await page.screenshot({ path: path.join(out, "6-sa-security.png"), fullPage: true });
});

await step("7. Mobile: settings fit 390px", async () => {
  const m = await signIn("student@example.com", "Student@123", false, { width: 390, height: 844 });
  for (const [url, re] of [
    ["/student/settings?section=security", /Login Sessions/],
    ["/student/settings?section=learning", /Applies to My Courses/],
  ]) {
    await visit(m.page, url, re);
    const overflow = await m.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    ok(overflow <= 1, `no horizontal scroll on ${url}`, overflow);
  }
  await m.page.screenshot({ path: path.join(out, "7-mobile.png") });
});

console.log(`page errors: ${pageErrors.length}`, pageErrors.slice(0, 3));
console.log(`api 5xx: ${apiErrors.length}`, apiErrors.slice(0, 3));
ok(pageErrors.length === 0, "no uncaught page errors");
ok(apiErrors.length === 0, "no API 5xx");
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
if (fail) console.log("FAILED");
