for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import path from "node:path";
import { mkdirSync } from "node:fs";

const out = path.resolve("stauth");
mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? "http://localhost:2027";
const log = (...a) => console.log("-", ...a);
const flat = (s) => s.replace(/\s+/g, " ").trim();
const browser = await chromium.launch({ channel: "msedge", headless: true });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.setDefaultNavigationTimeout(120000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 160)));
const settle = (ms = 600) => page.waitForTimeout(ms);
const step = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    log(`FAILED [${name}]:`, e.message.split("\n")[0]);
    await page
      .screenshot({ path: path.join(out, `FAIL-${name.replace(/\W+/g, "-")}.png`) })
      .catch(() => {});
    await page.keyboard.press("Escape").catch(() => {});
  }
};
const toast = async (re) =>
  flat(
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: re })
      .last()
      .innerText({ timeout: 8000 }),
  );
const url = () => new URL(page.url()).pathname;
const clear = () =>
  page.evaluate(() => {
    sessionStorage.clear();
    localStorage.clear();
  });
const keys = () =>
  page.evaluate(() =>
    [...Object.keys(sessionStorage), ...Object.keys(localStorage).map((k) => `local:${k}`)]
      .filter((k) => k.includes("session"))
      .join(","),
  );
const alert = async () =>
  flat(await page.locator("form [role=alert]").first().innerText({ timeout: 8000 }));
async function login(email, password, remember = false) {
  await page.goto(`${base}/login`, { waitUntil: "networkidle" });
  await page.locator("#login-email").waitFor();
  await page.fill("#login-email", email);
  await page.fill("#login-password", password);
  if (remember) await page.locator("#login-remember").click();
  await page.getByRole("button", { name: /^Sign In/ }).click();
}
async function landsOn(pattern) {
  await page.waitForURL(pattern, { timeout: 15000 });
  await page.locator("main").first().waitFor();
  await settle(900);
}

await step("/login page", async () => {
  await page.goto(`${base}/`, { timeout: 120000, waitUntil: "networkidle" });
  await clear();
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await page.locator("#login-email").waitFor();
  log("/ →", url(), "| title:", await page.title());
  log(
    "heading:",
    flat(await page.locator("h1").last().innerText()),
    "|",
    flat(await page.locator("h1").last().locator("+ p").innerText()),
  );
  log("brand:", flat(await page.locator(".app-nav").first().innerText()).slice(0, 220));
  log(
    "mentions secure page:",
    (await page.content()).includes("secure-admin-login"),
    "| mentions Super Admin:",
    (await page.locator("body").innerText()).includes("Super Admin"),
  );
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await settle(200);
  log(
    "validation:",
    (await page.locator("[id$=-error], form [role=alert]").allInnerTexts()).map(flat).join(" / "),
  );
  await page.screenshot({ path: path.join(out, "1-login.png"), fullPage: true });
});

await step("rejections on /login", async () => {
  await login("admin@tstpartner.com", "Admin@123");
  log("super admin at /login:", await alert(), "| url:", url(), "| sessions:", await keys());
  await login("nobody@example.com", "Nope@1234");
  log("unknown:", await alert());
  await login("sales@example.com", "wrong");
  log("wrong password:", await alert());
  await login("pending@tstpartner.com", "Affiliate@123");
  log("pending affiliate:", await alert());
});

for (const [label, email, pw, target] of [
  ["Admin / Manager", "manager@tstpartner.com", "Manager@123", "**/admin/**"],
  ["Affiliate", "affiliate@tstpartner.com", "Affiliate@123", "**/affiliate/dashboard"],
  ["Sales Agent", "sales@example.com", "Sales@123", "**/sales-agent/dashboard"],
  ["Learner", "student@example.com", "Student@123", "**/student/dashboard"],
]) {
  await step(`role: ${label}`, async () => {
    await login(email, pw);
    log(
      `${label} success state:`,
      flat(await page.getByRole("status").first().innerText({ timeout: 6000 })),
    );
    await landsOn(target);
    log(`${label} → ${url()} | sessions: ${await keys()}`);
  });
}

await step("cross-portal protection (signed in as learner)", async () => {
  for (const p of [
    "/dashboard",
    "/users-roles",
    "/admin/dashboard",
    "/affiliate/dashboard",
    "/sales-agent/dashboard",
  ]) {
    await page.goto(`${base}${p}`, { waitUntil: "networkidle" });
    await page.waitForURL("**/student/dashboard", { timeout: 15000 });
    await settle(500);
    log(`learner opens ${p} → ${url()}`);
  }
  log("toast:", await toast(/access/));
  await page.screenshot({ path: path.join(out, "2-denied.png") });
  await page.getByRole("button", { name: "User account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await page.waitForURL("**/login");
  log("learner sign out →", url(), "| sessions:", JSON.stringify(await keys()));
});

await step("signed out → /login (never the private page)", async () => {
  for (const p of [
    "/dashboard",
    "/settings",
    "/admin/dashboard",
    "/affiliate/dashboard",
    "/sales-agent/leads",
    "/student/courses",
  ]) {
    await page.goto(`${base}${p}`, { waitUntil: "networkidle" });
    await page.waitForURL("**/login", { timeout: 15000 });
    log(`${p} → ${url()}`);
  }
});

await step("old login URLs", async () => {
  for (const p of ["/admin/login", "/affiliate/login", "/sales-agent/login", "/student/login"]) {
    await page.goto(`${base}${p}`, { waitUntil: "networkidle" });
    await page.waitForURL("**/login");
    await page.locator("#login-email").waitFor();
    log(`${p} → ${url()}`);
  }
});

await step("/secure-admin-login", async () => {
  await page.goto(`${base}/secure-admin-login`, { waitUntil: "networkidle" });
  await page.locator("#sa-email").waitFor();
  await settle(500);
  log(
    "title:",
    await page.title(),
    "| robots:",
    await page.locator("meta[name=robots]").getAttribute("content"),
  );
  log("card:", flat(await page.locator("form").locator("xpath=..").innerText()).slice(0, 160));
  log("links to /login:", await page.locator("a[href='/login']").count());
  await page.screenshot({ path: path.join(out, "3-secure.png"), fullPage: true });
  for (const [email, pw] of [
    ["manager@tstpartner.com", "Manager@123"],
    ["student@example.com", "Student@123"],
    ["admin@tstpartner.com", "wrong"],
  ]) {
    await page.fill("#sa-email", email);
    await page.fill("#sa-password", pw);
    await page.getByRole("button", { name: /^Sign In/ }).click();
    log(`${email} at secure page:`, await alert(), "| sessions:", JSON.stringify(await keys()));
  }
  await page.fill("#sa-email", "admin@tstpartner.com");
  await page.fill("#sa-password", "Admin@123");
  await page.getByRole("button", { name: /^Sign In/ }).click();
  log("busy:", flat(await page.getByRole("button", { name: /Verifying|Signed in/ }).innerText()));
  await landsOn("**/dashboard");
  log("super admin →", url(), "| toast:", await toast(/Super Admin/), "| sessions:", await keys());
});

await step("super admin portal + boundaries", async () => {
  for (const p of ["/users-roles", "/settings", "/affiliates"]) {
    await page.goto(`${base}${p}`, { waitUntil: "networkidle" });
    await page.locator("main").first().waitFor();
    await settle(500);
    log(`super admin opens ${p} → ${url()}`);
  }
  await page.goto(`${base}/student/dashboard`, { waitUntil: "networkidle" });
  await page.waitForURL("**/dashboard", { timeout: 15000 });
  await settle(400);
  log("super admin opens /student/dashboard →", url());
  await page.goto(`${base}/dashboard`, { waitUntil: "networkidle" });
  await page.locator("main").first().waitFor();
  await settle(500);
  await page.getByRole("button", { name: "User account menu" }).click();
  await settle(300);
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await page.waitForURL("**/secure-admin-login");
  log("super admin sign out →", url(), "| sessions:", JSON.stringify(await keys()));
  await page.goto(`${base}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForURL("**/login");
  log("after sign out /dashboard →", url());
});

await step("remember me", async () => {
  await login("affiliate@tstpartner.com", "Affiliate@123", true);
  await landsOn("**/affiliate/dashboard");
  log("remembered:", await keys());
  const p2 = await ctx.newPage();
  await p2.goto(`${base}/affiliate/dashboard`, { waitUntil: "networkidle" });
  await p2.waitForTimeout(1500);
  log("new tab →", new URL(p2.url()).pathname);
  await p2.close();
});

for (const [w, h, name, p] of [
  [390, 844, "4-mobile-login", "/login"],
  [390, 844, "5-mobile-secure", "/secure-admin-login"],
  [820, 1180, "6-tablet-login", "/login"],
]) {
  await step(name, async () => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${base}${p}`, { waitUntil: "networkidle" });
    await settle(700);
    log(
      `${name}: overflow`,
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    );
    await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  });
}
log("errors:", errors.length ? errors : "none");
await browser.close();
