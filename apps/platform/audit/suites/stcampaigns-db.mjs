import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.BASE !== "http://localhost:2027" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Explicit isolated browser runner required");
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
const browser = await chromium.launch({ channel: "msedge", headless: true });
let passed = 0;
const errors = [];
const ok = (value, name) => {
  assert.ok(value, name);
  passed++;
  console.log("PASS " + name);
};
async function login(email, mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.BASE + "/login", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill("#login-email", email);
  await page.fill("#login-password", "Affiliate@123");
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL(/\/affiliate\//, { timeout: 120000 });
  return page;
}
try {
  const page = await login("partners@safetyfirst.pk", true);
  // Create a real owner-scoped link through the authenticated API; campaign mutations below use UI controls.
  const fixture = await page.evaluate(async () => {
    const csrf = document.cookie
      .split("; ")
      .find((item) => item.startsWith("tst_csrf="))
      ?.split("=")[1];
    const response = await fetch("/api/affiliate-links", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": decodeURIComponent(csrf ?? ""),
      },
      body: JSON.stringify({ name: "Browser campaign link", landing: "register" }),
    });
    return { status: response.status, body: await response.json() };
  });
  assert.equal(fixture.status, 201);
  await page.goto(process.env.BASE + "/affiliate/campaigns", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await page.getByText("No campaigns found", { exact: true }).waitFor();
  ok(
    await page.getByRole("button", { name: "New campaign", exact: true }).isEnabled(),
    "empty state has working create action",
  );
  await page.getByRole("button", { name: "New campaign", exact: true }).click();
  await page.getByLabel("Campaign name", { exact: true }).fill("Browser campaign fixture");
  await page
    .getByLabel("Description", { exact: true })
    .fill("<img src=x onerror=alert(1)> Real link grouping");
  await page.getByLabel("Campaign status", { exact: true }).selectOption("active");
  await page.getByRole("checkbox", { name: /Browser campaign link/ }).check();
  await page.getByRole("button", { name: "Save campaign", exact: true }).click();
  await page
    .locator("article")
    .getByRole("heading", { name: "Browser campaign fixture", exact: true })
    .waitFor();
  ok(
    sql(
      "SELECT COUNT(*) FROM campaigns c JOIN affiliate_links l ON l.campaign_id=c.id WHERE c.name='Browser campaign fixture' AND c.status='active' AND l.name='Browser campaign link'",
    ) === "1",
    "UI campaign and selected link persisted",
  );
  ok((await page.locator("article img").count()) === 0, "description is plain text");
  await page.reload({ waitUntil: "networkidle" });
  await page
    .locator("article")
    .getByRole("heading", { name: "Browser campaign fixture", exact: true })
    .waitFor();
  ok(
    await page
      .locator("article")
      .getByText(/Browser campaign link/)
      .isVisible(),
    "membership survives reload",
  );
  ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "mobile has no horizontal overflow",
  );
  const other = await login("affiliate@tstpartner.com");
  await other.goto(process.env.BASE + "/affiliate/campaigns", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await other.getByText("No campaigns found", { exact: true }).waitFor();
  ok((await other.locator("article").count()) === 0, "other affiliate cannot see owner campaign");
  await page.locator("article").getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Campaign status", { exact: true }).selectOption("ended");
  await page.getByRole("button", { name: "Save campaign", exact: true }).click();
  await page
    .getByRole("heading", { name: "Edit campaign", exact: true })
    .waitFor({ state: "hidden" });
  ok(
    sql("SELECT status FROM campaigns WHERE name='Browser campaign fixture'") === "ended",
    "UI end status persists",
  );
  ok(
    sql("SELECT status FROM affiliate_links WHERE name='Browser campaign link'") === "active",
    "ending group does not disable link",
  );
  await page.getByLabel("Search campaigns", { exact: true }).fill("unmatched");
  await page.getByText("No campaigns found", { exact: true }).waitFor();
  ok((await page.locator("article").count()) === 0, "search genuine empty state");
  await page.getByLabel("Search campaigns", { exact: true }).fill("");
  await page.locator("article").waitFor();
  await page.route(
    (url) => url.pathname === "/api/campaigns",
    (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ success: false, message: "Isolated failure" }),
      }),
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("Campaigns unavailable", { exact: true }).waitFor({ timeout: 60000 });
  ok(
    (await page.getByText("No campaigns found", { exact: true }).count()) === 0,
    "failure is not empty success",
  );
  await page.unrouteAll();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page
    .locator("article")
    .getByRole("heading", { name: "Browser campaign fixture", exact: true })
    .waitFor();
  ok(true, "retry loads real persisted campaign");
  ok(errors.length === 0, "no runtime page errors");
  console.log(`${passed} passed, 0 failed`);
} finally {
  await browser.close();
}
