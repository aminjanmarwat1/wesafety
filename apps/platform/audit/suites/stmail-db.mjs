for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for email (migration 021) on the TEST database, against the LOCAL FAKE SMTP server
// (fake-smtp/server.mjs) — never a real mail server or real credentials:
// Super Admin → Settings → Mail (save, write-only password, validation, connection test, test email,
// on / off, delivery log), "Forgot password?" on both sign-in pages (unavailable while email is off,
// generic answer when on), and the /reset-password page from the emailed link (token removed from the
// address bar, policy checklist, success, reused / invalid link).
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import net from "node:net";

const base = process.env.BASE ?? "http://localhost:2027";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db)) throw new Error("stmail-db.mjs only runs against a *_test database");
const ROOT = "C:\\xampp\\htdocs\\nexus-tst-loyalty-main";
// Reviewed override: the fake SMTP fixture stays in the harness drive folder (the runner's cwd).
const HERE = fs.existsSync(path.join(process.cwd(), "fake-smtp", "server.mjs"))
  ? process.cwd()
  : path.dirname(fileURLToPath(import.meta.url));
const TEST_KEY = "dHN0LXRlc3Qtb25seS1tYWlsLWtleS0zMmJ5dGVzISE=";
const SMTP_USER = "mailer@test.local",
  SMTP_PASS = "Smtp#Secret2026";
const out = path.resolve("stmail-db");
fs.mkdirSync(out, { recursive: true });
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
const sendMail = () => {
  try {
    return {
      code: 0,
      out: execFileSync("C:\\xampp\\php\\php.exe", [`${ROOT}\\api\\database\\send-mail.php`], {
        env: {
          ...process.env,
          DB_DATABASE: db,
          MAIL_ENCRYPTION_KEY: TEST_KEY,
          MAIL_CA_FILE: path.join(HERE, "fake-smtp", "certs", "ca.pem"),
          APP_FRONTEND_URL: "http://localhost:2027",
        },
        stdio: ["ignore", "pipe", "pipe"],
      }).toString(),
    };
  } catch (e) {
    return { code: e.status, out: (e.stdout ?? "").toString() + (e.stderr ?? "").toString() };
  }
};
const ctl = async (p, body) =>
  (
    await fetch("http://127.0.0.1:8026" + p, {
      method: body === undefined ? "GET" : "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  ).json();
const inbox = async () => (await ctl("/messages")).messages;
const waitPort = async (port) => {
  for (let i = 0; i < 50; i++) {
    const okp = await new Promise((r) => {
      const s = net.connect(port, "127.0.0.1", () => {
        s.end();
        r(true);
      });
      s.on("error", () => r(false));
    });
    if (okp) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("fake smtp did not start");
};

const smtpLog = fs.openSync(path.join(HERE, "fake-smtp", "server.log"), "w");
const smtp = spawn(process.execPath, [path.join(HERE, "fake-smtp", "server.mjs")], {
  stdio: ["ignore", smtpLog, smtpLog],
});
await waitPort(8026);
await waitPort(2587);
await ctl("/__reset", {});

const browser = await chromium.launch({ channel: "msedge", headless: true });
const pageErrors = [];
const apiErrors = [];
const mailBodies = [];
async function fresh(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  lastPage = page;
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("response", async (r) => {
    if (r.url().includes("/api/") && r.status() >= 500) apiErrors.push(`${r.status()} ${r.url()}`);
    if (r.url().includes("/api/settings/mail")) {
      try {
        mailBodies.push(await r.text());
      } catch {}
    }
  });
  return { ctx, page };
}
let lastPage = null;
async function step(name, fn, page) {
  lastPage = null;
  console.log(name);
  try {
    await fn();
  } catch (e) {
    fail++;
    console.log("  ✗ FAILED:", e.message.split("\n")[0]);
    const shot = lastPage ?? page;
    if (shot)
      await shot
        .screenshot({ path: path.join(out, `FAIL-${name.replace(/\W+/g, "-").slice(0, 50)}.png`) })
        .catch(() => {});
  }
}
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const card = (page, id) => page.locator(`section[aria-labelledby="${id}-title"]`);

const { page } = await fresh();
await page.goto(`${base}/secure-admin-login`, { waitUntil: "networkidle", timeout: 120000 });
await page.fill("#sa-email", "admin@tstpartner.com");
await page.fill("#sa-password", "Admin@123");
await page.getByRole("button", { name: /^Sign In/ }).click();
await page.waitForURL("**/dashboard");

async function openMail() {
  await page.goto(`${base}/settings?tab=mail`, { waitUntil: "networkidle", timeout: 120000 });
  await card(page, "mail-config").waitFor({ timeout: 30000 });
  await settle(page, 500);
}
const statusText = async () => flat(await card(page, "mail-status").innerText());

async function forgotDialog(p, loginPath) {
  await p.goto(`${base}${loginPath}`, { waitUntil: "networkidle", timeout: 120000 });
  await p.getByRole("button", { name: "Forgot password?" }).click();
  const dlg = p.getByRole("dialog");
  await dlg.waitFor({ timeout: 10000 });
  return dlg;
}

await step(
  "1. Not configured: the tab says so and nothing pretends to work",
  async () => {
    await openMail();
    const st = await statusText();
    ok(
      /Not configured/.test(st) &&
        /Incomplete/.test(st) &&
        /Not tested with these settings/.test(st),
      "status: not configured, incomplete, not tested",
      st.slice(0, 200),
    );
    ok(/localhost:2027/.test(st), "links use the trusted frontend address from the server");
    ok(
      (await page.locator("#mail-test-connection").isDisabled()) &&
        (await page.locator("#mail-send-test").isDisabled()),
      "test buttons are disabled until a complete configuration is saved",
    );
    ok(
      !(await card(page, "mail-status")
        .getByRole("button", { name: /Turn email/ })
        .count()),
      "no on / off button while unconfigured",
    );
    ok(
      /No emails yet/.test(flat(await card(page, "mail-log").innerText())),
      "delivery log is empty",
    );
    await page.screenshot({ path: path.join(out, "1-not-configured.png"), fullPage: true });

    const { ctx, page: anon } = await fresh();
    for (const p of ["/login", "/secure-admin-login"]) {
      const dlg = await forgotDialog(anon, p);
      const t = flat(await dlg.innerText());
      ok(
        /isn't available right now/.test(t) && !(await anon.locator("#forgot-email").count()),
        `${p}: "Forgot password?" says reset by email isn't available (no fake form)`,
        t,
      );
      await dlg.getByRole("button", { name: "Got it" }).first().click();
    }
    await anon.screenshot({ path: path.join(out, "1-forgot-unavailable.png") });
    await ctx.close();
  },
  page,
);

await step(
  "2. Validation is shown on the fields; nothing is stored",
  async () => {
    await page.fill("#mail-host", "smtp://mail.example.com");
    await page.fill("#mail-fromEmail", "no-reply");
    await page.getByRole("button", { name: "Save configuration" }).click();
    const err = await page
      .locator("#mail-host-error")
      .innerText({ timeout: 10000 })
      .catch(() => "");
    ok(err.length > 0, "an invalid host is refused by the server and shown on the field", err);
    ok(n("SELECT COUNT(*) FROM mail_settings") === 0, "nothing stored");
    await page.getByRole("button", { name: "Cancel" }).first().click();
    await settle(page, 300);
    ok(
      (await page.locator("#mail-host").inputValue()) === "",
      "Cancel restores the saved (empty) values",
    );
  },
  page,
);

await step(
  "3. Save a configuration — the password is write-only",
  async () => {
    await page.fill("#mail-host", "localhost");
    await page.locator("#mail-port").fill("");
    await page.locator("#mail-port").fill("2587");
    await page.fill("#mail-username", SMTP_USER);
    await page.fill("#mail-password", SMTP_PASS);
    await page.fill("#mail-fromEmail", "no-reply@tst.test");
    await page.fill("#mail-fromName", "TST Partner");
    await page.fill("#mail-replyTo", "help@tst.test");
    await page.getByRole("button", { name: "Save configuration" }).click();
    await page.getByText("Mail settings saved.").first().waitFor({ timeout: 15000 });
    await settle(page, 800);
    const stored = sql("SELECT password_encrypted FROM mail_settings WHERE id=1");
    ok(
      stored.startsWith("v1:") &&
        !stored.includes(SMTP_PASS) &&
        sql("SELECT CONCAT(host,':',port,':',enabled) FROM mail_settings WHERE id=1") ===
          "localhost:2587:0",
      "saved on the server; password stored only encrypted; delivery still off",
    );
    ok(
      (await page.locator("#mail-password").inputValue()) === "" &&
        /\(stored\)/.test(await page.locator("#mail-password").getAttribute("placeholder")),
      "the password field is empty again and only says one is stored",
    );
    const st = await statusText();
    ok(
      /Off — configured, not sending/.test(st) && /Complete/.test(st),
      "status: configured, off",
      st.slice(0, 160),
    );
    ok(
      mailBodies.length > 0 &&
        mailBodies.every((b) => !b.includes(SMTP_PASS) && !b.includes(TEST_KEY)),
      "no mail API response ever carried the password or the key",
      mailBodies.length,
    );

    // A blank password on a later save keeps the stored one.
    await page.fill("#mail-fromName", "TST Partner Platform");
    await page.getByRole("button", { name: "Save configuration" }).click();
    await page.getByText("Mail settings saved.").first().waitFor({ timeout: 15000 });
    await settle(page, 600);
    ok(
      sql("SELECT password_encrypted FROM mail_settings WHERE id=1") === stored &&
        sql("SELECT from_name FROM mail_settings WHERE id=1") === "TST Partner Platform",
      "saving with an empty password field keeps the stored password",
    );
    await page.screenshot({ path: path.join(out, "3-saved.png"), fullPage: true });
  },
  page,
);

await step(
  "4. Test connection and send a test email",
  async () => {
    await page.locator("#mail-test-connection").click();
    const res = page.locator("#mail-test-result");
    await res.waitFor({ timeout: 30000 });
    const t1 = flat(await res.innerText());
    ok(
      /Connected/i.test(t1) || /success/i.test(t1) || /signed in/i.test(t1),
      "connection test passes against the fake server (STARTTLS, CA-verified)",
      t1,
    );
    await settle(page, 600);
    ok(
      /Passed/.test(flat(await page.locator("#mail-last-test").innerText())),
      "status card shows the last test passed",
    );
    const auth = (await ctl("/messages")).authAttempts;
    ok(
      auth.some((a) => a.ok && a.secure),
      "signed in over TLS",
    );

    await page.fill("#mail-test-to", "owner@tst.test");
    await page.locator("#mail-send-test").click();
    await page.waitForFunction(
      () =>
        /accepted|couldn't|failed/i.test(
          document.querySelector("#mail-test-result")?.textContent ?? "",
        ),
      null,
      { timeout: 30000 },
    );
    const t2 = flat(await res.innerText());
    const box = await inbox();
    ok(
      /accepted/.test(t2) && /doesn't guarantee/.test(t2),
      "UI says the server accepted it — not that it was delivered",
      t2,
    );
    ok(
      box.some((m) => m.to[0] === "owner@tst.test" && /Test email from/.test(m.subject)),
      "the test email reached the fake server, to the typed address only",
      box.map((m) => m.to),
    );
    await page.screenshot({ path: path.join(out, "4-tests.png"), fullPage: true });
  },
  page,
);

await step(
  "5. Wrong password: a safe error, never the credentials",
  async () => {
    await page.fill("#mail-password", "Wrong#Pass9");
    await page.getByRole("button", { name: "Save configuration" }).click();
    await page.getByText("Mail settings saved.").first().waitFor({ timeout: 15000 });
    await settle(page, 600);
    ok(
      /Not tested with these settings/.test(await statusText()),
      "changing the connection clears the old test result",
    );
    await page.locator("#mail-test-connection").click();
    await page.waitForFunction(
      () => document.querySelector("#mail-test-result")?.textContent?.length > 0,
      null,
      { timeout: 30000 },
    );
    const t = flat(await page.locator("#mail-test-result").innerText());
    ok(
      /username|password|sign in|authentication/i.test(t) &&
        !t.includes("Wrong#Pass9") &&
        !t.includes(SMTP_USER),
      "failure explained without the username or password",
      t,
    );
    await settle(page, 600);
    const st = await statusText();
    ok(
      /Failed/.test(st) && !st.includes("Wrong#Pass9"),
      "status card shows the failed test, sanitized",
    );
    // Put the right password back.
    await page.fill("#mail-password", SMTP_PASS);
    await page.getByRole("button", { name: "Save configuration" }).click();
    await page.getByText("Mail settings saved.").first().waitFor({ timeout: 15000 });
    await settle(page, 500);
    await page.locator("#mail-test-connection").click();
    await page.waitForFunction(
      () => document.querySelector("#mail-last-test")?.textContent?.includes("Passed"),
      null,
      { timeout: 30000 },
    );
    ok(true, "correct password restored; connection passes again");
  },
  page,
);

await step(
  "6. Turn email on; the delivery log shows masked addresses",
  async () => {
    await card(page, "mail-status").getByRole("button", { name: "Turn email on" }).click();
    await page.getByText("Email delivery is on.").first().waitFor({ timeout: 15000 });
    await settle(page, 800);
    ok(
      /On — emails are sent/.test(await statusText()) &&
        sql("SELECT enabled FROM mail_settings WHERE id=1") === "1",
      "email delivery on (saved)",
    );
    const log = flat(await card(page, "mail-log").innerText());
    ok(
      /ow•••@tst\.test/.test(log) && !/owner@tst\.test/.test(log) && /Accepted/.test(log),
      "delivery log: the test email, recipient masked, 'Accepted'",
      log.slice(0, 300),
    );
    await page.screenshot({ path: path.join(out, "6-on.png"), fullPage: true });
  },
  page,
);

let link = "";
await step(
  "7. Forgot password → email → reset page",
  async () => {
    await ctl("/__reset", {});
    const { ctx, page: anon } = await fresh();
    await anon.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 120000 });
    await anon.fill("#login-email", "student@example.com");
    await anon.getByRole("button", { name: "Forgot password?" }).click();
    const dlg = anon.getByRole("dialog");
    await dlg.waitFor({ timeout: 10000 });
    ok(
      (await anon.locator("#forgot-email").inputValue()) === "student@example.com",
      "the dialog starts from the address typed on the sign-in form",
    );
    await dlg.getByRole("button", { name: "Send reset link" }).click();
    await dlg.getByText("Check your email").waitFor({ timeout: 15000 });
    const known = flat(await dlg.innerText());
    ok(/accepted for processing/.test(known), "generic confirmation", known);
    await dlg.getByRole("button", { name: "Back to sign in" }).first().click();
    await dlg.waitFor({ state: "hidden", timeout: 10000 });

    // An unknown address gets exactly the same answer.
    await anon.getByRole("button", { name: "Forgot password?" }).click();
    await anon.locator("#forgot-email").waitFor({ timeout: 10000 });
    await anon.fill("#forgot-email", "nobody-here@tst.test");
    await dlg.getByRole("button", { name: "Send reset link" }).click();
    await dlg.getByText("Check your email").waitFor({ timeout: 15000 });
    ok(
      flat(await dlg.innerText()) === known,
      "an unknown address gets the identical answer (no account disclosure)",
    );
    await dlg.getByRole("button", { name: "Back to sign in" }).first().click();

    const r = sendMail();
    const box = await inbox();
    const mail = box.find((m) => m.to[0] === "student@example.com");
    const raw = (mail?.raw ?? "").replace(/=\r\n/g, "").replace(/=3D/g, "=");
    link =
      (raw.match(/http:\/\/localhost:2027\/reset-password\?token=[0-9a-f]{64}/) ?? [])[0] ?? "";
    ok(
      r.code === 0 && link && box.length === 1,
      "one reset email (to the account only), link on the trusted frontend address",
      { code: r.code, to: box.map((m) => m.to) },
    );

    await anon.goto(link, { waitUntil: "networkidle", timeout: 120000 });
    await anon.locator("#reset-password").waitFor({ timeout: 15000 });
    await settle(anon, 500);
    ok(!anon.url().includes("token="), "the token is removed from the address bar", anon.url());
    ok(
      (await anon.locator('meta[name="robots"][content*="noindex"]').count()) > 0,
      "page is noindex",
    );
    await anon.fill("#reset-password", "short");
    await anon.fill("#reset-confirm", "short");
    await anon.getByRole("button", { name: "Change password" }).click();
    ok(
      (await anon.locator("#reset-password-error").innerText({ timeout: 5000 })).length > 0,
      "a password that misses the policy is refused before sending",
    );
    const reqs = flat(await anon.getByRole("list", { name: "Password requirements" }).innerText());
    ok(
      /At least 10 characters/.test(reqs) && /special character/.test(reqs),
      "live requirement checklist from the server's policy",
      reqs,
    );
    await anon.fill("#reset-password", "Brand#New2026x");
    await anon.fill("#reset-confirm", "Other#New2026x");
    await anon.getByRole("button", { name: "Change password" }).click();
    ok(
      /don't match/.test(await anon.locator("#reset-confirm-error").innerText({ timeout: 5000 })),
      "mismatched confirmation shown on the field",
    );
    await anon.fill("#reset-confirm", "Brand#New2026x");
    await anon.getByRole("button", { name: "Change password" }).click();
    await anon.getByText("Password changed").waitFor({ timeout: 15000 });
    await anon.screenshot({ path: path.join(out, "7-reset-done.png") });
    ok(
      n(
        "SELECT COUNT(*) FROM password_reset_tokens t JOIN users u ON u.id=t.user_id WHERE u.email='student@example.com' AND t.used_at IS NULL",
      ) === 0,
      "the link is used up",
    );
    await anon.getByRole("link", { name: "Sign in" }).click();
    await anon.waitForURL("**/login");
    await anon.fill("#login-email", "student@example.com");
    await anon.fill("#login-password", "Brand#New2026x");
    await anon.getByRole("button", { name: /^Sign In/i }).click();
    await anon.waitForURL("**/student/dashboard", { timeout: 30000 });
    ok(true, "signs in with the new password");
    sendMail();
    ok(
      (await inbox()).some(
        (m) =>
          m.to[0] === "student@example.com" &&
          /password/i.test(m.subject) &&
          !/reset your/i.test(m.subject),
      ),
      "a 'password changed' security email follows",
      (await inbox()).map((m) => m.subject),
    );
    await ctx.close();
  },
  page,
);

await step(
  "8. A used or broken link can't be used; a new one can be requested",
  async () => {
    const { ctx, page: anon } = await fresh({ width: 390, height: 844 });
    await anon.goto(link, { waitUntil: "networkidle", timeout: 120000 });
    await anon.locator("#reset-password").waitFor({ timeout: 15000 });
    await anon.fill("#reset-password", "Another#Pass2026");
    await anon.fill("#reset-confirm", "Another#Pass2026");
    await anon.getByRole("button", { name: "Change password" }).click();
    await anon.getByText("This link can't be used").waitFor({ timeout: 15000 });
    ok(true, "the used link is refused by the server");
    await anon.getByRole("button", { name: "Send a new link" }).click();
    await anon.locator("#forgot-email").waitFor({ timeout: 10000 });
    ok(true, "'Send a new link' opens the request form");
    await anon.screenshot({ path: path.join(out, "8-mobile-invalid.png") });
    await anon.keyboard.press("Escape");
    await anon.goto(`${base}/reset-password?token=not-a-token`, {
      waitUntil: "networkidle",
      timeout: 120000,
    });
    ok(
      (await anon.getByText("This link can't be used").count()) > 0 &&
        !(await anon.locator("#reset-password").count()),
      "a malformed link shows the same message without a form",
    );
    await anon.goto(`${base}/reset-password`, { waitUntil: "networkidle", timeout: 120000 });
    ok(
      (await anon.getByText("This link can't be used").count()) > 0,
      "no token at all → same message",
    );
    const width = await anon.evaluate(() => document.documentElement.scrollWidth);
    ok(width <= 390, "no horizontal scroll at phone width", width);
    await ctx.close();
  },
  page,
);

await step(
  "9. The Super Admin sign-in offers reset too; turning email off withdraws it",
  async () => {
    const { ctx, page: anon } = await fresh();
    let dlg = await forgotDialog(anon, "/secure-admin-login");
    ok(
      (await anon.locator("#forgot-email").count()) === 1,
      "/secure-admin-login: the request form is offered while email is on",
    );
    await anon.keyboard.press("Escape");

    await openMail();
    await card(page, "mail-status").getByRole("button", { name: "Turn email off" }).click();
    await page.getByText("Email delivery is off.").first().waitFor({ timeout: 15000 });
    await settle(page, 600);
    ok(
      /Off — configured, not sending/.test(await statusText()) &&
        sql("SELECT enabled FROM mail_settings WHERE id=1") === "0",
      "email delivery off",
    );
    const { ctx: c2, page: anon2 } = await fresh();
    dlg = await forgotDialog(anon2, "/login");
    ok(
      /isn't available right now/.test(flat(await dlg.innerText())),
      "sign-in page says reset by email isn't available again",
    );
    await ctx.close();
    await c2.close();
  },
  page,
);

await step(
  "10. Admin notification settings: digest offered with its real schedule",
  async () => {
    const { ctx, page: adm } = await fresh();
    await adm.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 120000 });
    await adm.fill("#login-email", "manager@tstpartner.com");
    await adm.fill("#login-password", "Manager@123");
    await adm.getByRole("button", { name: /^Sign In/i }).click();
    await adm.waitForURL((u) => !u.pathname.includes("login"), { timeout: 30000 });
    await adm.goto(`${base}/admin/settings?section=notifications`, {
      waitUntil: "networkidle",
      timeout: 120000,
    });
    await adm
      .locator("#set-notif-digest")
      .waitFor({ timeout: 20000 })
      .catch(() => {});
    const sel = adm.locator("#set-notif-digest");
    // Reviewed override: the digest/quiet-hour consumer is implemented (027); a new account starts "Send each email".
    const notifText = flat(await adm.locator("main").innerText());
    ok(
      (await sel.count()) === 1 &&
        (await sel.isEnabled()) &&
        /Send each email/.test(await sel.innerText()) &&
        /Daily at your chosen PKT time, or weekly on Monday/.test(notifText) &&
        !/Not available yet — emails are sent as they happen/.test(notifText),
      "Admin → Settings → Notifications: digest frequency is offered, off by default, with its real schedule",
    );
    await adm.screenshot({ path: path.join(out, "10-admin-notifications.png"), fullPage: true });
    await ctx.close();
  },
  page,
);

const logFile = path.join(ROOT, "api", "storage", "logs", "php-error.log");
const phpLog = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
ok(
  !phpLog.includes(SMTP_PASS) &&
    !phpLog.includes(TEST_KEY) &&
    (!link || !phpLog.includes(link.split("token=")[1])),
  "server log has no SMTP password, key or reset token",
);
const all = await inbox().catch(() => []);
const seeded = new Set(sql("SELECT LOWER(email) FROM users").split("\n"));
ok(
  all.every((m) => m.to.every((t) => seeded.has(t.toLowerCase()) || /@tst\.test$/.test(t))),
  "every message went to the local fake server, to test accounts or test addresses only",
);
ok(pageErrors.length === 0, "no page errors", pageErrors.slice(0, 3));
ok(apiErrors.length === 0, "no API 5xx", apiErrors.slice(0, 3));

await browser.close();
smtp.kill();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("FAILED");
  process.exit(1);
}
