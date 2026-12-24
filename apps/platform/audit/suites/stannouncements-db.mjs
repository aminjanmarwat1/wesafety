import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.BASE !== "http://localhost:2027" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Explicit isolated browser runner required");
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
let passed = 0;
const ok = (condition, name) => {
  assert.ok(condition, name);
  passed++;
  console.log("PASS " + name);
};
const browser = await chromium.launch({ channel: "msedge", headless: true });
const errors = [];
async function login(email, password, mobile = false) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "/login", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill("#login-email", email);
  await page.fill("#login-password", password);
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL(/\/(admin|student|affiliate)\//, { timeout: 120000 });
  return page;
}
try {
  const admin = await login("manager@tstpartner.com", "Manager@123");
  await admin.goto(base + "/admin/announcements", { waitUntil: "networkidle", timeout: 120000 });
  await admin.getByRole("button", { name: "New announcement", exact: true }).waitFor();
  ok(await admin.getByText("No announcements found").isVisible(), "genuine empty management state");
  await admin.getByRole("button", { name: "New announcement", exact: true }).click();
  await admin.getByLabel("Title", { exact: true }).fill("Browser announcement fixture");
  await admin
    .getByLabel("Message", { exact: true })
    .fill("<img src=x onerror=alert('fixture')> Plain text only");
  await admin.getByLabel("Audience", { exact: true }).selectOption("student");
  await admin.getByRole("button", { name: "Save announcement", exact: true }).click();
  await admin
    .locator("article")
    .getByText("Browser announcement fixture", { exact: true })
    .waitFor();
  ok(
    sql("SELECT status FROM announcements WHERE title='Browser announcement fixture'") === "draft",
    "UI draft saved in database",
  );
  const learner = await login("student@example.com", "Student@123", true);
  await learner.goto(base + "/student/announcements", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await learner.getByText("No announcements found").waitFor();
  ok(
    (await learner.getByRole("button", { name: "New announcement", exact: true }).count()) === 0,
    "learner cannot publish and draft hidden",
  );
  await admin.locator("article").getByRole("button", { name: "Edit", exact: true }).click();
  await admin.getByLabel("Publication status", { exact: true }).selectOption("published");
  await admin.getByRole("button", { name: "Save announcement", exact: true }).click();
  await admin
    .getByRole("heading", { name: "Edit announcement", exact: true })
    .waitFor({ state: "hidden" });
  ok(
    sql("SELECT status FROM announcements WHERE title='Browser announcement fixture'") ===
      "published",
    "UI publication persisted",
  );
  await learner.reload({ waitUntil: "networkidle" });
  await learner
    .locator("article")
    .getByText("Browser announcement fixture", { exact: true })
    .waitFor();
  ok(
    await learner
      .locator("article")
      .getByText("<img src=x onerror=alert('fixture')> Plain text only", { exact: true })
      .isVisible(),
    "unsafe-looking message rendered as plain text",
  );
  ok((await learner.locator("article img").count()) === 0, "message cannot inject markup");
  ok(
    await learner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    "recipient mobile layout has no horizontal overflow",
  );
  const affiliate = await login("partners@safetyfirst.pk", "Affiliate@123");
  await affiliate.goto(base + "/affiliate/announcements", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await affiliate.getByText("No announcements found").waitFor();
  ok(
    (await affiliate.locator("article").count()) === 0,
    "other portal cannot read student audience",
  );
  await learner.getByLabel("Search announcements").fill("unmatched");
  await learner.getByText("No announcements found").waitFor();
  ok((await learner.locator("article").count()) === 0, "search empty state");
  await learner.getByLabel("Search announcements").fill("");
  await learner.locator("article").waitFor();
  const reject = (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ success: false, message: "Isolated failure" }),
    });
  await learner.route((url) => url.pathname === "/api/announcements", reject);
  await learner.reload({ waitUntil: "networkidle" });
  await learner.getByText("We couldn't load announcements").waitFor({ timeout: 60000 });
  ok(
    (await learner.getByText("No announcements found").count()) === 0,
    "failed request is not empty success",
  );
  await learner.unroute((url) => url.pathname === "/api/announcements", reject);
  // Remove all interception for this test-owned page, then exercise the actual retry control.
  await learner.unrouteAll();
  await learner.getByRole("button", { name: "Try again", exact: true }).click();
  await learner.locator("article").waitFor();
  ok(
    await learner
      .locator("article")
      .getByText("Browser announcement fixture", { exact: true })
      .isVisible(),
    "retry recovers real API data",
  );
  await admin.locator("article").getByRole("button", { name: "Edit", exact: true }).click();
  await admin.getByLabel("Publication status", { exact: true }).selectOption("archived");
  await admin.getByRole("button", { name: "Save announcement", exact: true }).click();
  await admin
    .getByRole("heading", { name: "Edit announcement", exact: true })
    .waitFor({ state: "hidden" });
  await learner.reload({ waitUntil: "networkidle" });
  await learner.getByText("No announcements found").waitFor();
  ok(
    sql("SELECT status FROM announcements WHERE title='Browser announcement fixture'") ===
      "archived",
    "UI archive persists and disappears after recipient reload",
  );
  ok(errors.length === 0, "no runtime page errors");
  console.log(`${passed} passed, 0 failed`);
} finally {
  await browser.close();
}
