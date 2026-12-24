// Isolated frontend smoke test. All API requests are intercepted; no PHP/database/provider runs.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require(process.env.AUDIT_PLAYWRIGHT);
const base = "http://127.0.0.1:2028";
async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext();
  const requests = [];
  const errors = [];
  const results = [];
  await context.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      requests.push({ method: request.method(), path: new URL(request.url()).pathname });
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          success: false,
          message: "Isolated audit: unauthenticated",
          data: null,
        }),
      });
    },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const check = async (name, fn) => {
    try {
      await fn();
      results.push({ name, status: "PASS" });
    } catch (error) {
      results.push({ name, status: "FAIL", error: error.message });
    }
    console.log(JSON.stringify(results.at(-1)));
  };
  const publicPaths = [
    "/login",
    "/secure-admin-login",
    "/student/login",
    "/affiliate/login",
    "/sales-agent/login",
    "/admin/login",
    "/student/register",
    "/affiliate/register",
    "/reset-password",
  ];
  for (const route of publicPaths) {
    await check(`direct and refresh ${route}`, async () => {
      const response = await page.goto(base + route);
      assert.equal(response.status(), 200);
      await page.locator("main, form, h1").first().waitFor({ state: "visible" });
      assert.ok((await page.locator("body").innerText()).trim().length > 40);
      await page.reload();
      await page.locator("main, form, h1").first().waitFor({ state: "visible" });
      assert.doesNotMatch(
        await page.locator("body").innerText(),
        /Something went wrong|Internal Server Error/,
      );
    });
  }
  for (const route of [
    "/dashboard",
    "/admin/dashboard",
    "/student/dashboard",
    "/affiliate/dashboard",
    "/sales-agent/dashboard",
  ]) {
    await check(`unauthenticated guard ${route}`, async () => {
      await page.goto(base + route);
      await page.waitForURL(/login/);
      assert.match(new URL(page.url()).pathname, /login/);
      await page.reload();
      await page.waitForURL(/login/);
    });
  }
  await check("login rejects empty submission without an authentication write", async () => {
    await page.goto(base + "/login");
    await page.waitForLoadState("networkidle");
    await page.locator("form").first().waitFor();
    const before = requests.filter((r) => r.method !== "GET").length;
    await page.locator('button[type="submit"]').first().click();
    assert.equal(requests.filter((r) => r.method !== "GET").length, before);
    await page.getByText("Please enter a valid email address.", { exact: true }).waitFor();
  });
  await check("password visibility toggles without submitting", async () => {
    await page.getByRole("button", { name: "Show password", exact: true }).click();
    assert.equal(await page.locator("#login-password").getAttribute("type"), "text");
    await page.getByRole("button", { name: "Hide password", exact: true }).click();
    assert.equal(await page.locator("#login-password").getAttribute("type"), "password");
  });
  await check("remember-me checkbox toggles", async () => {
    const control = page.getByRole("checkbox", { name: "Remember me" });
    await control.check();
    assert.equal(await control.getAttribute("aria-checked"), "true");
    await control.uncheck();
    assert.equal(await control.getAttribute("aria-checked"), "false");
  });
  await check("unavailable recovery dialog opens and closes without sending mail", async () => {
    const before = requests.filter((r) => r.method !== "GET").length;
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await page.getByRole("dialog").waitFor();
    assert.equal(await page.getByRole("button", { name: "Send reset link" }).count(), 0);
    await page.getByRole("button", { name: "Got it", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(requests.filter((r) => r.method !== "GET").length, before);
  });
  await check("learner registration link and back-forward navigation", async () => {
    await page.getByRole("link", { name: "Create a learner account" }).click();
    await page.waitForURL(/student\/register/);
    await page.goBack();
    await page.waitForURL(/login/);
    await page.goForward();
    await page.waitForURL(/student\/register/);
  });
  await check(
    "injected login rejection displays error and does not enter a dashboard",
    async () => {
      await page.goto(base + "/login");
      await page.waitForLoadState("networkidle");
      await page.locator("#login-email").fill("fixture@example.test");
      await page.locator("#login-password").fill("Audit-fixture-only");
      await page.locator('button[type="submit"]').first().click();
      await page.getByText("Isolated audit: unauthenticated", { exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, "/login");
      assert.ok(requests.some((r) => r.method === "POST" && r.path === "/api/auth/login"));
    },
  );
  await page.screenshot({
    path: path.join(__dirname, "browser-readonly-login.png"),
    fullPage: true,
  });
  const evidence = {
    date: "2026-10-10",
    mode: "Intercepted unauthenticated API; no database or provider",
    routes: publicPaths.length + 5,
    results,
    requests,
    consoleAndPageErrors: errors,
    pass: results.filter((r) => r.status === "PASS").length,
    fail: results.filter((r) => r.status === "FAIL").length,
  };
  fs.writeFileSync(
    path.join(__dirname, "browser-readonly-results.json"),
    JSON.stringify(evidence, null, 2) + "\n",
  );
  await browser.close();
  console.log(JSON.stringify(evidence, null, 2));
  process.exitCode = evidence.fail ? 1 : 0;
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
