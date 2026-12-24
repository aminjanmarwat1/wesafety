import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrXkAAAAASUVORK5CYII=",
    "base64",
  );
  const admin = await login("manager@tstpartner.com", "Manager@123");
  await admin.goto(base + "/admin/affiliates/materials", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await admin.getByText("No materials found", { exact: true }).waitFor();
  ok(
    await admin.getByRole("button", { name: "New material", exact: true }).isEnabled(),
    "genuine empty management state",
  );
  await admin.getByRole("button", { name: "New material", exact: true }).click();
  await admin.getByLabel("Material title", { exact: true }).fill("Browser material fixture");
  await admin
    .getByLabel("Description", { exact: true })
    .fill("<img src=x onerror=alert(1)> Plain resource description");
  await admin
    .getByLabel("Material file", { exact: true })
    .setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: png });
  await admin.getByRole("button", { name: "Save material", exact: true }).click();
  await admin
    .locator("article")
    .getByRole("heading", { name: "Browser material fixture", exact: true })
    .waitFor();
  ok(
    sql("SELECT status FROM marketing_materials WHERE title='Browser material fixture'") ===
      "draft",
    "UI draft and uploaded file persist",
  );
  const affiliate = await login("partners@safetyfirst.pk", "Affiliate@123", true);
  await affiliate.goto(base + "/affiliate/materials", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await affiliate.getByText("No materials found", { exact: true }).waitFor();
  ok(
    (await affiliate.getByRole("button", { name: "New material", exact: true }).count()) === 0,
    "draft hidden and affiliate has no publisher control",
  );
  await admin.locator("article").getByRole("button", { name: "Edit", exact: true }).click();
  await admin.getByLabel("Material publication status", { exact: true }).selectOption("published");
  await admin.getByRole("button", { name: "Save material", exact: true }).click();
  await admin
    .getByRole("heading", { name: "Edit material", exact: true })
    .waitFor({ state: "hidden" });
  ok(
    sql("SELECT status FROM marketing_materials WHERE title='Browser material fixture'") ===
      "published",
    "UI publish persists",
  );
  await affiliate.reload({ waitUntil: "networkidle" });
  await affiliate
    .locator("article")
    .getByRole("heading", { name: "Browser material fixture", exact: true })
    .waitFor();
  ok(
    (await affiliate.locator("article img").count()) === 0,
    "description cannot inject image markup",
  );
  ok(
    await affiliate.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "affiliate mobile layout does not overflow",
  );
  const downloaded = affiliate.waitForEvent("download");
  await affiliate.locator("article").getByRole("button", { name: "Download", exact: true }).click();
  const download = await downloaded;
  assert.equal(await download.failure(), null);
  const file = await download.path();
  ok(file && readFileSync(file).equals(png), "real browser download matches uploaded bytes");
  await affiliate.getByLabel("Search materials", { exact: true }).fill("unmatched");
  await affiliate.getByText("No materials found", { exact: true }).waitFor();
  ok((await affiliate.locator("article").count()) === 0, "search empty state");
  await affiliate.getByLabel("Search materials", { exact: true }).fill("");
  await affiliate.locator("article").waitFor();
  await affiliate.route(
    (url) => url.pathname === "/api/materials",
    (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ success: false, message: "Isolated failure" }),
      }),
  );
  await affiliate.reload({ waitUntil: "networkidle" });
  await affiliate.getByText("Materials unavailable", { exact: true }).waitFor({ timeout: 60000 });
  ok(
    (await affiliate.getByText("No materials found", { exact: true }).count()) === 0,
    "failed feed is not empty success",
  );
  await affiliate.unrouteAll();
  await affiliate.getByRole("button", { name: "Try again", exact: true }).click();
  await affiliate.locator("article").waitFor();
  ok(true, "retry restores persisted resources");
  await admin.locator("article").getByRole("button", { name: "Edit", exact: true }).click();
  await admin.getByLabel("Material publication status", { exact: true }).selectOption("archived");
  await admin.getByRole("button", { name: "Save material", exact: true }).click();
  await admin
    .getByRole("heading", { name: "Edit material", exact: true })
    .waitFor({ state: "hidden" });
  await affiliate.reload({ waitUntil: "networkidle" });
  await affiliate.getByText("No materials found", { exact: true }).waitFor();
  ok(
    sql("SELECT status FROM marketing_materials WHERE title='Browser material fixture'") ===
      "archived",
    "UI archive persists and withdraws recipient visibility",
  );
  ok(errors.length === 0, "no runtime page errors");
  console.log(`${passed} passed, 0 failed`);
} finally {
  await browser.close();
}
