for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for the Super Admin platform settings (Settings → General) on the TEST database:
// the forms save real values (MySQL platform_settings), refuse invalid ones, Cancel / Restore
// defaults work, unsupported controls stay disabled — and the public pages change with them:
// sign-up closed messages, the live password rules, the platform / organisation names.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db)) throw new Error("stplatform-db.mjs only runs against a *_test database");
const out = path.resolve("stplatform-db");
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
const saved = () => {
  const raw = sql("SELECT settings FROM platform_settings WHERE id = 1");
  return raw ? JSON.parse(raw).sections : {};
};
const browser = await chromium.launch({ channel: "msedge", headless: true });
const pageErrors = [];
const apiErrors = [];

async function fresh(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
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
  }
}
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const card = (page, section) => page.locator(`section[aria-labelledby="ps-${section}-card-title"]`);
async function saveCard(page, section, toastRe) {
  await card(page, section).getByRole("button", { name: "Save changes" }).click();
  if (toastRe) await page.getByText(toastRe).first().waitFor({ timeout: 15000 });
  await settle(page, 600);
}
async function setNumber(page, id, value) {
  await page.locator(`#${id}`).fill("");
  await page.locator(`#${id}`).fill(String(value));
}

const { ctx: saCtx, page } = await fresh();
await page.goto(`${base}/secure-admin-login`, { waitUntil: "networkidle", timeout: 120000 });
await page.fill("#sa-email", "admin@tstpartner.com");
await page.fill("#sa-password", "Admin@123");
await page.getByRole("button", { name: /^Sign In/ }).click();
await page.waitForURL("**/dashboard");

async function openSettings() {
  await page.goto(`${base}/settings`, { waitUntil: "networkidle", timeout: 120000 });
  await card(page, "password").waitFor({ timeout: 30000 });
  await settle(page, 500);
}

await step(
  "1. The editable sections and what stays disabled",
  async () => {
    await openSettings();
    const text = flat(await page.locator("main").innerText());
    for (const t of [
      "Password Policy",
      "Session Policy",
      "Failed Sign-in Policy",
      "Registration",
      "Organization & Platform Identity",
    ])
      ok(text.includes(t), `"${t}" section shown`);
    ok(
      (await page.locator("#ps-password-minLength").inputValue()) === "10" &&
        (await page.locator("#ps-sessions-sessionHours").inputValue()) === "8" &&
        (await page.locator("#ps-signIn-maxFailedAttempts").inputValue()) === "5",
      "current values loaded from the server (10 / 8 h / 5 tries)",
    );
    // Reviewed override: staff 2FA policy (026) and maintenance mode are implemented. An unenrolled
    // Super Admin sees the real controls, both off, and cannot save the 2FA policy without enrolling first.
    ok(
      (await page.locator("#sa-enforceMfa").isEnabled()) &&
        (await page.locator("#sa-enforceMfa").getAttribute("aria-checked")) === "false" &&
        /Set up your own authenticator in Security before changing this policy/.test(text) &&
        (await page.getByRole("button", { name: "Save staff policy" }).isDisabled()) &&
        (await page.locator("#ps-maintenance-enabled").getAttribute("aria-checked")) === "false",
      "staff 2FA policy and maintenance mode are real controls, off, with the enrollment precondition stated",
    );
    ok(
      await card(page, "password").getByRole("button", { name: "Save changes" }).isDisabled(),
      "Save is disabled until something changes",
    );
    ok(/Using the server's default values/.test(text), "says the defaults are in use");
    await page.screenshot({ path: path.join(out, "1-general.png"), fullPage: true });
  },
  page,
);

await step(
  "2. Validation and Cancel",
  async () => {
    await setNumber(page, "ps-password-minLength", 5);
    await saveCard(page, "password");
    const err = await page.locator("#ps-password-minLength-error").innerText({ timeout: 10000 });
    ok(
      /between 8 and 64/.test(err),
      "a 5-character minimum is refused by the server, shown on the field",
      err,
    );
    ok(!saved().password, "nothing saved");
    await card(page, "password").getByRole("button", { name: "Cancel" }).click();
    await settle(page, 300);
    ok(
      (await page.locator("#ps-password-minLength").inputValue()) === "10",
      "Cancel restores the saved value",
    );
    await setNumber(page, "ps-sessions-sessionHours", 1);
    await saveCard(page, "sessions");
    const sErr = await page.locator("#ps-sessions-idleMinutes-error").innerText({ timeout: 10000 });
    ok(
      /can't be longer than the normal session/.test(sErr),
      "idle timeout longer than a 1-hour session is refused",
      sErr,
    );
    await card(page, "sessions").getByRole("button", { name: "Cancel" }).click();
  },
  page,
);

await step(
  "3. Password policy saved and enforced on the sign-up page",
  async () => {
    await setNumber(page, "ps-password-minLength", 12);
    await page.locator("#ps-password-requireSymbol").click();
    await saveCard(page, "password", /Password policy saved/);
    const s = saved().password;
    ok(
      s?.minLength === 12 && s.requireSymbol === false,
      "saved to MySQL: 12, no symbol required",
      s,
    );
    ok(
      /12\+ char passwords/.test(flat(await page.locator("main").innerText())),
      "the summary card shows 12+ characters",
    );
    ok(
      /Last saved .* by TST Super Admin/.test(flat(await card(page, "password").innerText())),
      "shows when and by whom it was saved",
    );
    const { ctx, page: pub } = await fresh();
    await pub.goto(`${base}/student/register`, { waitUntil: "networkidle", timeout: 120000 });
    await pub.locator("#reg-password").fill("Abcdefgh1");
    const rules = flat(await pub.getByRole("list", { name: "Password requirements" }).innerText());
    ok(
      /At least 12 characters/.test(rules) && !/symbol/i.test(rules),
      "the sign-up checklist follows the new policy",
      rules,
    );
    await ctx.close();
  },
  page,
);

await step(
  "4. Sessions and sign-in policy saved",
  async () => {
    await setNumber(page, "ps-sessions-idleMinutes", 30);
    await saveCard(page, "sessions", /Session policy saved/);
    ok(saved().sessions?.idleMinutes === 30, "idle timeout 30 minutes saved", saved().sessions);
    await setNumber(page, "ps-signIn-maxFailedAttempts", 8);
    await saveCard(page, "signIn", /Failed sign-in policy saved/);
    ok(saved().signIn?.maxFailedAttempts === 8, "8 attempts saved", saved().signIn);
  },
  page,
);

await step(
  "5. Registration switches close the public pages",
  async () => {
    await page.locator("#ps-registration-learnerRegistration").click();
    await saveCard(page, "registration", /Registration settings saved/);
    ok(saved().registration?.learnerRegistration === false, "learner self-registration OFF saved");
    const { ctx, page: pub } = await fresh();
    await pub.goto(`${base}/student/register`, { waitUntil: "networkidle", timeout: 120000 });
    await pub.getByText("Sign-up is unavailable right now").waitFor({ timeout: 15000 });
    ok(
      (await pub.locator("#reg-email").count()) === 0,
      "learner sign-up page explains it's unavailable (no form)",
    );
    await pub.goto(`${base}/affiliate/register`, { waitUntil: "networkidle", timeout: 120000 });
    ok((await pub.locator("#aff-email").count()) === 1, "partner applications still open");
    await page.locator("#ps-registration-learnerRegistration").click();
    await page.locator("#ps-registration-affiliateApplications").click();
    await saveCard(page, "registration", /Registration settings saved/);
    await pub.goto(`${base}/affiliate/register`, { waitUntil: "networkidle", timeout: 120000 });
    await pub.getByText("Partner applications are closed").waitFor({ timeout: 15000 });
    ok(
      (await pub.locator("#aff-email").count()) === 0,
      "partner application page explains applications are closed",
    );
    await pub.goto(`${base}/student/register`, { waitUntil: "networkidle", timeout: 120000 });
    ok((await pub.locator("#reg-email").count()) === 1, "learner sign-up reopened");
    await pub.screenshot({ path: path.join(out, "5-register-open.png") });
    await ctx.close();
    await page.locator("#ps-registration-affiliateApplications").click();
    await saveCard(page, "registration", /Registration settings saved/);
  },
  page,
);

await step(
  "6. Platform identity on the sign-in pages",
  async () => {
    await page.locator("#ps-identity-platformName").fill("TST Learning Hub");
    await page.locator("#ps-identity-organizationName").fill("TST Education Ltd");
    await page.locator("#ps-identity-supportEmail").fill("help@");
    await saveCard(page, "identity");
    ok(
      /valid support email/.test(
        await page.locator("#ps-identity-supportEmail-error").innerText({ timeout: 10000 }),
      ),
      "an invalid support email is refused",
    );
    await page.locator("#ps-identity-supportEmail").fill("help@tst.example");
    await saveCard(page, "identity", /Organization details saved/);
    ok(
      saved().identity?.platformName === "TST Learning Hub" &&
        saved().identity.supportEmail === "help@tst.example",
      "identity saved",
      saved().identity,
    );
    const { ctx, page: pub } = await fresh();
    await pub.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 120000 });
    await pub.getByText("TST Learning Hub").first().waitFor({ timeout: 15000 });
    ok(
      (await pub.locator("body").innerText()).includes("TST Education Ltd"),
      "the sign-in page shows the new platform and organisation names",
    );
    await pub.screenshot({ path: path.join(out, "6-login-names.png") });
    await ctx.close();
  },
  page,
);

await step(
  "7. Restore defaults",
  async () => {
    await card(page, "password").getByRole("button", { name: "Restore defaults" }).click();
    ok(
      (await page.locator("#ps-password-minLength").inputValue()) === "10",
      "Restore defaults fills in the server's values",
    );
    await saveCard(page, "password", /Password policy saved/);
    ok(
      saved().password?.minLength === 10 && saved().password.requireSymbol === true,
      "defaults saved",
      saved().password,
    );
  },
  page,
);

await step("8. Phone layout", async () => {
  const { ctx, page: m } = await fresh({ width: 390, height: 844 });
  await m.goto(`${base}/secure-admin-login`, { waitUntil: "networkidle", timeout: 120000 });
  await m.fill("#sa-email", "admin@tstpartner.com");
  await m.fill("#sa-password", "Admin@123");
  await m.getByRole("button", { name: /^Sign In/ }).click();
  await m.waitForURL("**/dashboard");
  await m.goto(`${base}/settings`, { waitUntil: "networkidle", timeout: 120000 });
  await card(m, "password").waitFor({ timeout: 30000 });
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 1, "no horizontal scrolling at 390 px", overflow);
  await m.screenshot({ path: path.join(out, "8-phone.png"), fullPage: true });
  await ctx.close();
});

ok(pageErrors.length === 0, "no page errors", pageErrors.slice(0, 3));
ok(apiErrors.length === 0, "no API 5xx responses", apiErrors.slice(0, 3));
await saCtx.close();
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("FAILED");
  process.exit(1);
}
