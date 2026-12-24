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
  p.on("pageerror", (e) => errors.push({ message: e.message, stack: e.stack, url: p.url() }));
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
    await p.getByLabel("Email Address", { exact: true }).fill(email);
    await p.getByLabel("Password", { exact: true }).fill(password);
  } else {
    await p.fill("#login-email", email);
    await p.fill("#login-password", password);
  }
  await p.getByRole("button", { name: /^Sign In/i }).click();
}
async function enroll(p, password) {
  const panel = p.getByRole("region", { name: "Two-factor authentication", exact: true });
  await panel.getByLabel("Current password", { exact: true }).fill(password);
  await panel.getByRole("button", { name: "Set up authenticator", exact: true }).click();
  const secret = await panel
    .getByLabel("Authenticator setup secret", { exact: true })
    .textContent();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  await panel.getByLabel("Authenticator code", { exact: true }).fill(otp(secret));
  await panel.getByRole("button", { name: "Verify and enable", exact: true }).click();
  await panel.getByText("Save these recovery codes now", { exact: true }).waitFor();
  return panel.getByRole("list", { name: "New recovery codes" }).locator("li").allTextContents();
}
try {
  const manager = await page(true);
  await credentials(manager, "manager@tstpartner.com", "Manager@123");
  await manager.waitForURL(/\/admin\//, { timeout: 120000 });
  const sa = await page();
  await credentials(sa, "admin@tstpartner.com", "Admin@123", true);
  await sa.waitForURL(/\/dashboard/, { timeout: 120000 });
  await sa.goto(base + "/settings?tab=security", { waitUntil: "networkidle", timeout: 120000 });
  const codes = await enroll(sa, "Admin@123");
  ok(codes.length === 8, "private Super Admin enrolls its own factor before policy control");
  await sa.getByRole("button", { name: "I saved my recovery codes", exact: true }).click();
  await sa.goto(base + "/settings", { waitUntil: "networkidle", timeout: 120000 });
  const policy = sa.getByRole("region", { name: "Staff two-factor authentication", exact: true });
  await policy
    .getByRole("switch", { name: "Mandatory 2FA for staff accounts", exact: true })
    .click();
  await policy.getByLabel("Current password", { exact: true }).fill("Admin@123");
  await policy.getByLabel("Authenticator or unused recovery code", { exact: true }).fill(codes[0]);
  await policy.getByRole("button", { name: "Save staff policy", exact: true }).click();
  await policy.getByText("Staff two-factor policy saved.", { exact: true }).waitFor();
  ok(
    JSON.parse(sql("SELECT settings FROM platform_settings WHERE id=1")).sections.mfa
      .requiredForStaff,
    "actual policy form persists enforcement with factor reauthentication",
  );
  await manager.goto(base + "/admin/students", { waitUntil: "networkidle", timeout: 120000 });
  await manager
    .getByRole("heading", { name: "Set up staff two-factor authentication", exact: true })
    .waitFor();
  ok(
    await manager.getByRole("button", { name: "Sign out", exact: true }).isVisible(),
    "existing mobile staff session reaches dedicated enrollment and logout boundary",
  );
  const staffCodes = await enroll(manager, "Manager@123");
  ok(
    staffCodes.length === 8 &&
      (await manager
        .getByRole("heading", { name: "Set up staff two-factor authentication", exact: true })
        .isVisible()),
    "verified setup keeps one-time recovery codes visible until acknowledgement",
  );
  await manager.getByRole("button", { name: "I saved my recovery codes", exact: true }).click();
  await manager.getByRole("heading", { name: "Students", exact: true }).waitFor();
  ok(
    (await manager.getByRole("list", { name: "New recovery codes" }).count()) === 0,
    "saved-code acknowledgement reloads into actual staff workflow without redisplaying secrets",
  );
  await manager.goto(base + "/admin/profile#security", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  const factor = manager.getByRole("region", { name: "Two-factor authentication", exact: true });
  await factor.getByLabel("Current password", { exact: true }).fill("Manager@123");
  await factor
    .getByLabel("Authenticator or unused recovery code", { exact: true })
    .fill(staffCodes[0]);
  ok(
    await factor
      .getByRole("button", { name: "Disable two-factor authentication", exact: true })
      .isDisabled(),
    "staff cannot remove required factor through security UI",
  );
  await policy
    .getByRole("switch", { name: "Mandatory 2FA for staff accounts", exact: true })
    .click();
  await policy.getByLabel("Current password", { exact: true }).fill("Admin@123");
  await policy.getByLabel("Authenticator or unused recovery code", { exact: true }).fill(codes[1]);
  const removed = sa.waitForResponse(
    (response) =>
      response.url().endsWith("/api/settings/platform") && response.request().method() === "PUT",
  );
  await policy.getByRole("button", { name: "Save staff policy", exact: true }).click();
  assert.equal((await removed).status(), 200);
  ok(
    JSON.parse(sql("SELECT settings FROM platform_settings WHERE id=1")).sections.mfa
      .requiredForStaff === false,
    "verified Super Admin can remove enforcement through the same form",
  );
  await manager.reload({ waitUntil: "networkidle" });
  await factor.getByLabel("Current password", { exact: true }).fill("Manager@123");
  await factor
    .getByLabel("Authenticator or unused recovery code", { exact: true })
    .fill(staffCodes[0]);
  ok(
    await factor
      .getByRole("button", { name: "Disable two-factor authentication", exact: true })
      .isEnabled(),
    "staff security remains usable after policy removal",
  );
  ok(
    await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "staff setup and recovery fit a 390px viewport",
  );
  if (errors.length) console.log("BROWSER_PAGE_ERRORS " + JSON.stringify(errors));
  ok(errors.length === 0, "no page exceptions during staff policy and enrollment workflows");
  console.log(`${passed} passed, 0 failed`);
} finally {
  await browser.close();
}
