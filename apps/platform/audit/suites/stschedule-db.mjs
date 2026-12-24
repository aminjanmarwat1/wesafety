import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.BASE !== "http://localhost:2027" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Guarded isolated browser runner required");
let passed = 0;
const check = (value, name) => {
  assert.ok(value, name);
  passed++;
  console.log("PASS " + name);
};
const preferences = () =>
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
        "SELECT p.preferences FROM notification_preferences p JOIN users u ON u.id=p.user_id WHERE u.email='manager@tstpartner.com'",
      ],
      { encoding: "utf8" },
    ).trim(),
  );
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.BASE + "/login", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill("#login-email", "manager@tstpartner.com");
  await page.fill("#login-password", "Manager@123");
  await page.getByRole("button", { name: /^Sign In/i }).click();
  await page.waitForURL(/\/admin/);
  await page.goto(process.env.BASE + "/admin/settings?section=notifications", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await page.locator("#set-notif-digest").waitFor();
  check(
    await page.locator("#set-notif-digest").isEnabled(),
    "digest frequency is available to authenticated staff",
  );
  await page.locator("#set-notif-digest").click();
  await page.getByRole("option", { name: "Daily summary", exact: true }).click();
  await page.locator("#set-notif-digestTime").fill("08:15");
  await page.locator("#set-notif-quietHours").click();
  await page.locator("#set-notif-quietFrom").fill("22:00");
  await page.locator("#set-notif-quietTo").fill("07:00");
  const save = page.getByRole("button", { name: /Save changes/i });
  await save.click();
  await page.getByText("Notification settings saved.", { exact: true }).waitFor();
  let saved = preferences();
  check(
    saved.digest === "daily" && saved.digestTime === "08:15" && saved.schedulingVersion === 1,
    "daily digest choices persist in the disposable database",
  );
  check(
    saved.quietHours && saved.quietFrom === "22:00" && saved.quietTo === "07:00",
    "overnight quiet interval persists",
  );
  await page.reload({ waitUntil: "networkidle" });
  check(
    (await page.locator("#set-notif-digest").innerText()).includes("Daily summary") &&
      (await page.locator("#set-notif-digestTime").inputValue()) === "08:15",
    "saved digest choices survive reload",
  );
  check(
    (await page.locator("#set-notif-quietFrom").inputValue()) === "22:00" &&
      (await page.locator("#set-notif-quietTo").inputValue()) === "07:00",
    "saved quiet hours survive reload",
  );
  await page.locator("#set-notif-quietTo").fill("22:00");
  await save.click();
  await page.locator("#set-notif-quietTo-error").waitFor();
  check(
    preferences().quietTo === "07:00",
    "equal endpoints show validation and preserve previously saved interval",
  );
  await page.locator("#set-notif-quietTo").fill("07:00");
  await page.locator("#set-notif-digest").click();
  await page.getByRole("option", { name: "Weekly summary", exact: true }).click();
  await save.click();
  await page.waitForFunction(() =>
    document.querySelector("#set-notif-digest")?.textContent?.includes("Weekly summary"),
  );
  await page.waitForTimeout(500);
  check(preferences().digest === "weekly", "weekly frequency saves through actual UI and API");
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "scheduling settings fit a 390px viewport",
  );
  check(errors.length === 0, "no browser page exceptions during scheduling workflow");
  console.log(`${passed} passed, 0 failed`);
} finally {
  await browser.close();
}
