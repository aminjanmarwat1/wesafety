import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.BASE !== "http://localhost:2027"
)
  throw new Error("Explicit isolated browser runner required");
const base = process.env.BASE;
const persisted = () =>
  JSON.parse(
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
        "SELECT settings FROM platform_settings WHERE id=1",
      ],
      { encoding: "utf8" },
    ).trim(),
  ).sections.maintenance.enabled;
let passed = 0;
const ok = (condition, name) => {
  assert.ok(condition, name);
  passed++;
  console.log("PASS " + name);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });
const errors = [];
async function login(privileged) {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + (privileged ? "/secure-admin-login" : "/login"), {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await page.fill(
    privileged ? "#sa-email" : "#login-email",
    privileged ? "admin@tstpartner.com" : "student@example.com",
  );
  await page.fill(
    privileged ? "#sa-password" : "#login-password",
    privileged ? "Admin@123" : "Student@123",
  );
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL(privileged ? "**/dashboard" : "**/student/dashboard", { timeout: 120000 });
  return page;
}
async function toggle(page) {
  const card = page.getByRole("region", { name: "System Maintenance", exact: true });
  await card.locator("#ps-maintenance-enabled").click();
  const response = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/settings/platform" && r.request().method() === "PUT",
  );
  await card.getByRole("button", { name: "Save changes", exact: true }).click();
  assert.equal((await response).status(), 200);
}
try {
  const learner = await login(false);
  await learner.goto(base + "/student/announcements", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await learner.getByText("No announcements found").waitFor();
  const admin = await login(true);
  await admin.goto(base + "/settings", { waitUntil: "networkidle", timeout: 120000 });
  await admin.locator("#ps-maintenance-enabled").waitFor();
  ok(
    (await admin.locator("#ps-maintenance-enabled").getAttribute("aria-checked")) === "false",
    "maintenance starts off",
  );
  await toggle(admin);
  ok(persisted() === true, "UI enable persisted in database");
  await admin.reload({ waitUntil: "networkidle" });
  await admin.locator("#ps-maintenance-enabled[aria-checked=true]").waitFor();
  ok(
    await admin.getByRole("region", { name: "System Maintenance", exact: true }).isVisible(),
    "privileged settings persist and remain reachable",
  );
  await learner.reload({ waitUntil: "networkidle" });
  await learner
    .getByRole("heading", { name: "TST is undergoing maintenance", exact: true })
    .waitFor();
  ok(
    await learner.getByRole("link", { name: "Administrator recovery", exact: true }).isVisible(),
    "ordinary user sees honest lockout and recovery path",
  );
  await learner.getByRole("button", { name: "Check again", exact: true }).click();
  await learner.getByText("Maintenance is still in progress. Please try again later.").waitFor();
  ok(
    await learner
      .getByText("Maintenance is still in progress. Please try again later.")
      .isVisible(),
    "check-again does not invent restored service",
  );
  const freshRecovery = await login(true);
  await freshRecovery.goto(base + "/settings", { waitUntil: "networkidle", timeout: 120000 });
  await freshRecovery.locator("#ps-maintenance-enabled[aria-checked=true]").waitFor();
  ok(
    await freshRecovery
      .getByRole("region", { name: "System Maintenance", exact: true })
      .isVisible(),
    "new privileged login can reach recovery while mode is on",
  );
  await toggle(freshRecovery);
  ok(persisted() === false, "UI recovery disables persisted mode");
  await learner.getByRole("button", { name: "Check again", exact: true }).click();
  await learner.getByText("No announcements found").waitFor();
  ok(
    await learner.getByRole("heading", { name: "Announcements", exact: true }).isVisible(),
    "existing learner session recovers without relogin",
  );
  ok(errors.length === 0, "no uncaught page errors");
  console.log(`${passed} passed, 0 failed`);
} finally {
  await browser.close();
}
