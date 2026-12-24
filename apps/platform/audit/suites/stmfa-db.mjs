import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.BASE !== "http://localhost:2027" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Guarded isolated browser runner required");
const base = process.env.BASE;
const sql = (query) =>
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
      query,
    ],
    { encoding: "utf8" },
  ).trim();
const otp = (secret) =>
  execFileSync(
    "C:/xampp/php/php.exe",
    ["-n", "C:/xampp/htdocs/nexus-tst-loyalty-main/audit/mfa-fixture-code.php"],
    { input: secret, encoding: "utf8" },
  ).trim();
let passed = 0;
const ok = (condition, name) => {
  assert.ok(condition, name);
  passed++;
  console.log("PASS " + name);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });
const errors = [];
async function page(mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  });
  const p = await context.newPage();
  p.setDefaultTimeout(30000);
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
}
async function credentials(
  p,
  email = "student@example.com",
  password = "Student@123",
  privatePortal = false,
) {
  await p.goto(base + (privatePortal ? "/secure-admin-login" : "/login"), {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  if (privatePortal) {
    await p.getByLabel("Email address", { exact: true }).fill(email);
    await p.getByLabel("Password", { exact: true }).fill(password);
  } else {
    await p.fill("#login-email", email);
    await p.fill("#login-password", password);
  }
  await p.getByRole("button", { name: /^Sign In/i }).click();
}
async function security(p) {
  await p.goto(base + "/student/settings", { waitUntil: "networkidle", timeout: 120000 });
  if (await p.getByLabel("Settings section", { exact: true }).isVisible()) {
    await p.getByLabel("Settings section", { exact: true }).click();
    await p.getByRole("option", { name: "Security", exact: true }).click();
  } else
    await p
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("button", { name: "Security", exact: true })
      .click();
  const panel = p.getByRole("region", { name: "Two-factor authentication", exact: true });
  await panel.getByText("Not enabled", { exact: true }).waitFor();
  return panel;
}
try {
  const uid = Number(sql("SELECT id FROM users WHERE email='student@example.com'"));
  const p = await page(true);
  await credentials(p);
  await p.waitForURL(/\/student\//, { timeout: 120000 });
  let panel = await security(p);
  ok(
    await panel.getByText("Not enabled", { exact: true }).isVisible(),
    "mobile genuine unenrolled state",
  );
  await panel.getByLabel("Current password", { exact: true }).fill("Student@123");
  await panel.getByRole("button", { name: "Set up authenticator", exact: true }).click();
  const secret = await panel
    .getByLabel("Authenticator setup secret", { exact: true })
    .textContent();
  ok(/^[A-Z2-7]{32}$/.test(secret), "real manual authenticator setup");
  await panel.getByLabel("Authenticator code", { exact: true }).fill(otp(secret));
  await panel.getByRole("button", { name: "Verify and enable", exact: true }).click();
  await panel.getByText("Save these recovery codes now", { exact: true }).waitFor();
  const codes = await panel
    .getByRole("list", { name: "New recovery codes" })
    .locator("li")
    .allTextContents();
  ok(
    codes.length === 8 &&
      sql(`SELECT enabled_at IS NOT NULL FROM user_mfa WHERE user_id=${uid}`) === "1",
    "UI activation and persisted enrollment",
  );
  ok(
    await panel.getByRole("button", { name: "Replace recovery codes", exact: true }).isDisabled(),
    "one-time recovery display protects unsaved codes",
  );
  await panel.getByRole("button", { name: "I saved my recovery codes", exact: true }).click();
  await p.reload({ waitUntil: "networkidle" });
  panel = p.getByRole("region", { name: "Two-factor authentication", exact: true });
  await panel.getByText(/Enabled · 8 unused recovery codes/).waitFor();
  ok(
    (await panel.getByLabel("Authenticator setup secret", { exact: true }).count()) === 0 &&
      (await panel.getByRole("list", { name: "New recovery codes" }).count()) === 0,
    "reload persists status without redisplaying secrets",
  );
  const fresh = await page();
  await credentials(fresh);
  await fresh.getByLabel("Authenticator or recovery code", { exact: true }).waitFor();
  ok(
    new URL(fresh.url()).pathname === "/login",
    "password alone stays outside authenticated portal",
  );
  await fresh.getByLabel("Authenticator or recovery code", { exact: true }).fill(codes[0]);
  await fresh.getByRole("button", { name: /^Sign In/ }).click();
  await fresh.waitForURL(/\/student\//, { timeout: 120000 });
  ok(
    sql(`SELECT JSON_LENGTH(recovery_hashes) FROM user_mfa WHERE user_id=${uid}`) === "7",
    "browser recovery sign-in consumes one persisted code",
  );
  const replay = await page();
  await credentials(replay);
  await replay.getByLabel("Authenticator or recovery code", { exact: true }).fill(codes[0]);
  await replay.getByRole("button", { name: /^Sign In/ }).click();
  await replay.getByText(/code was not accepted/i).waitFor();
  ok(new URL(replay.url()).pathname === "/login", "used recovery code rejected by real login UI");
  await panel.getByLabel("Current password", { exact: true }).fill("Student@123");
  await panel.getByLabel("Authenticator or unused recovery code", { exact: true }).fill(codes[1]);
  await panel.getByRole("button", { name: "Replace recovery codes", exact: true }).click();
  await panel.getByText("Save these recovery codes now", { exact: true }).waitFor();
  const replacement = await panel
    .getByRole("list", { name: "New recovery codes" })
    .locator("li")
    .allTextContents();
  ok(
    replacement.length === 8 && replacement.every((c) => !codes.includes(c)),
    "real recovery rotation shows fresh codes once",
  );
  await panel.getByRole("button", { name: "I saved my recovery codes", exact: true }).click();
  await panel.getByLabel("Current password", { exact: true }).fill("Student@123");
  await panel
    .getByLabel("Authenticator or unused recovery code", { exact: true })
    .fill(replacement[0]);
  await panel
    .getByRole("button", { name: "Disable two-factor authentication", exact: true })
    .click();
  await panel.getByText("Not enabled", { exact: true }).waitFor();
  ok(
    sql(
      `SELECT enabled_at IS NULL AND secret_cipher IS NULL AND JSON_LENGTH(recovery_hashes)=0 FROM user_mfa WHERE user_id=${uid}`,
    ) === "1",
    "authenticated UI removal clears factor and recovery hashes",
  );
  await p.route("**/api/auth/mfa", (r) =>
    r.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ success: false, message: "Fixture unavailable" }),
    }),
  );
  await p.reload({ waitUntil: "networkidle" });
  await p.getByText("Two-factor status unavailable", { exact: true }).waitFor();
  ok(
    (await p.getByRole("button", { name: /Retry|Try again/i }).count()) > 0,
    "MFA status failure offers retry",
  );
  await p.unroute("**/api/auth/mfa");
  await p
    .getByRole("button", { name: /Retry|Try again/i })
    .first()
    .click();
  await p
    .getByRole("region", { name: "Two-factor authentication", exact: true })
    .getByText("Not enabled", { exact: true })
    .waitFor();
  ok(errors.length === 0, "no browser application exceptions");
  console.log(`${passed} passed, 0 failed`);
} finally {
  await browser.close();
}
