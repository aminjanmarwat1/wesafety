for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for the external LMS integration on the isolated TEST database with a FAKE LMS
// (fake-lms/router.php on :8012): Super Admin connection form (key never on the page), Admin
// read-only connection + course mapping, enrollment page sync status + Retry after a failure,
// learner Start Course opening the LMS, "setting up" state, mobile layout.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const api = process.env.API ?? "http://127.0.0.1:8001";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
const LMS = "http://127.0.0.1:8012";
if (!/_test$/.test(db)) throw new Error("stlms-db.mjs only runs against a *_test database");
const out = path.resolve("stlms-db");
mkdirSync(out, { recursive: true });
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

async function lmsUp() {
  try {
    return (await fetch(`${LMS}/__state`)).ok;
  } catch {
    return false;
  }
}
let fake = null;
if (!(await lmsUp())) {
  fake = spawn(
    "C:\\xampp\\php\\php.exe",
    ["-S", "127.0.0.1:8012", path.join("fake-lms", "router.php")],
    { cwd: process.cwd(), stdio: "ignore", windowsHide: true },
  );
  for (let i = 0; i < 40 && !(await lmsUp()); i++) await new Promise((r) => setTimeout(r, 250));
}
const KEY = `ui-lms-key-${Date.now().toString(36)}-QRST`;
const lms = async (p, body) =>
  (
    await fetch(LMS + p, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    })
  ).json();
const COURSE_URL = `${LMS}/learn/L-101`;
await lms("/__reset", {
  apiKey: KEY,
  courses: [
    { id: "L-101", title: "IOSH Working Safely (LMS)", status: "published", url: COURSE_URL },
    { id: "L-202", title: "NEBOSH IGC (LMS)", status: "published", url: `${LMS}/learn/L-202` },
    { id: "L-404", title: "Fire Safety (LMS)", status: "published", url: `${LMS}/learn/L-404` },
  ],
});

const browser = await chromium.launch({ channel: "msedge", headless: true });
const pageErrors = [];
const apiErrors = [];
function client() {
  const jar = {};
  return {
    async call(method, p, body) {
      const h = { Origin: base };
      if (body !== undefined) h["Content-Type"] = "application/json";
      if (jar.tst_csrf && method !== "GET") h["X-CSRF-Token"] = jar.tst_csrf;
      const cookie = Object.entries(jar)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
      if (cookie) h.Cookie = cookie;
      const res = await fetch(api + p, {
        method,
        headers: h,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const sc of res.headers.getSetCookie?.() ?? []) {
        const [kv] = sc.split(";");
        const [k, v] = kv.split("=");
        jar[k] = v;
      }
      let json = null;
      try {
        json = await res.json();
      } catch {}
      return { status: res.status, data: json?.data, json };
    },
  };
}
const as = async (email, password, admin = false) => {
  const c = client();
  await c.call("POST", admin ? "/api/auth/admin-login" : "/api/auth/login", { email, password });
  return c;
};
const mgrApi = await as("manager@tstpartner.com", "Manager@123");
const PW = "Learner@2026x";
const email = `stlms.${Date.now().toString(36)}@example.com`;
await client().call("POST", "/api/auth/register", {
  firstName: "Hira",
  lastName: "Lmsview",
  email,
  phone: `+92 308 ${String(Date.now()).slice(-7)}`,
  password: PW,
});
const code = sql(
  `SELECT s.student_code FROM students s JOIN users u ON u.id = s.user_id WHERE u.email='${email}'`,
);
const sid = n(`SELECT id FROM students WHERE student_code='${code}'`);
async function paid(courseCode) {
  const cid = n(`SELECT id FROM courses WHERE code='${courseCode}'`);
  const o = (
    await mgrApi.call("POST", "/api/orders", { studentId: code, items: [{ courseId: cid }] })
  ).data.order;
  await mgrApi.call("POST", `/api/orders/${o.id}/payments`, {
    amount: Number(o.total),
    method: "card",
  });
  const shown = (await mgrApi.call("GET", `/api/orders/${o.id}`)).data;
  const item = (shown?.order?.items ?? shown?.items ?? [])[0]?.id;
  await mgrApi.call("POST", `/api/orders/${o.id}/items/${item}/enroll`, {});
  return sql(
    `SELECT enrollment_code FROM enrollments WHERE student_id=${sid} AND course_id=${cid} ORDER BY id DESC LIMIT 1`,
  );
}

async function fresh(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /Application Error/.test(m.text()))
      pageErrors.push(m.text().slice(0, 200));
  });
  page.on("response", (r) => {
    if (r.url().includes("/api/") && r.status() >= 500) apiErrors.push(`${r.status()} ${r.url()}`);
  });
  return { ctx, page };
}
async function step(name, fn, page) {
  console.log(name);
  try {
    await fn();
  } catch (e) {
    fail++;
    console.log("  ✗ FAILED:", e.message.split("\n")[0]);
    if (page)
      await page
        .screenshot({ path: path.join(out, `FAIL-${name.replace(/\W+/g, "-").slice(0, 50)}.png`) })
        .catch(() => {});
  }
}
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const main = async (page) => flat(await page.locator("main").innerText({ timeout: 20000 }));
async function signIn(mail, pw, admin = false, viewport) {
  const { ctx, page } = await fresh(viewport);
  await page.goto(`${base}${admin ? "/secure-admin-login" : "/login"}`, {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await page.fill(admin ? "#sa-email" : "#login-email", mail);
  await page.fill(admin ? "#sa-password" : "#login-password", pw);
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL(admin ? "**/dashboard" : /\/(admin|affiliate|student|sales-agent)\//);
  return { ctx, page };
}
async function visit(page, url, expectRe, timeout = 30000) {
  await page.goto(`${base}${url}`, { waitUntil: "networkidle", timeout: 120000 });
  await page
    .locator("main")
    .getByText(expectRe)
    .locator("visible=true")
    .first()
    .waitFor({ timeout });
  await settle(page, 600);
  return main(page);
}

await step("1. Super Admin: connection form — key stored encrypted, never shown", async () => {
  const { page } = await signIn("admin@tstpartner.com", "Admin@123", true);
  await visit(page, "/lms", /LMS connection/);
  await page.locator("#lms-provider").click();
  await page.getByRole("option", { name: /Test LMS/ }).click();
  await page.fill("#lms-baseUrl", LMS);
  await page.fill("#lms-apiKey", KEY);
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.getByText("LMS settings saved.").first().waitFor({ timeout: 15000 });
  await settle(page, 800);
  let text = await main(page);
  ok(
    text.includes("••••••••QRST") && (await page.locator("#lms-apiKey").inputValue()) === "",
    "masked key shown (last 4), the field is cleared",
  );
  ok(!(await page.content()).includes(KEY), "the API key is nowhere in the page");
  ok(
    sql("SELECT api_key_encrypted FROM lms_settings WHERE id=1").startsWith("v1:"),
    "stored encrypted in MySQL",
  );
  await page.getByRole("button", { name: /Test connection/ }).click();
  await page
    .getByText(/Connected to Fake TST LMS/)
    .first()
    .waitFor({ timeout: 15000 });
  await settle(page, 600);
  ok(/Last test .* Connected/.test(await main(page)), "connection test result recorded");
  await page.locator("#lms-enabled").click();
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.getByText("LMS settings saved.").first().waitFor({ timeout: 15000 });
  await settle(page, 800);
  ok(
    n("SELECT enabled FROM lms_settings WHERE id=1") === 1 &&
      /Integration on/.test(await main(page)),
    "integration switched on",
  );
  await page.screenshot({ path: path.join(out, "1-sa-connection.png"), fullPage: true });
});

await step("2. Admin: read-only connection, map a course", async () => {
  const { page } = await signIn("manager@tstpartner.com", "Manager@123");
  let text = await visit(page, "/admin/lms", /LMS connection/);
  ok(
    /managed by a Super Admin/i.test(text) && (await page.locator("#lms-apiKey").count()) === 0,
    "connection is read-only for Admins (no key field)",
  );
  await page.getByRole("tab", { name: "Course mapping" }).click();
  await page.getByText("TST course ↔ LMS course").waitFor({ timeout: 15000 });
  const row = page.locator("tr", { hasText: "IOSH Working Safely" }).first();
  await row.getByRole("button", { name: /^Map$/ }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByText("L-101").first().waitFor({ timeout: 15000 });
  await dlg.locator("li", { hasText: "L-101" }).getByRole("button", { name: "Map" }).click();
  await page
    .getByText(/mapped to LMS course L-101/)
    .first()
    .waitFor({ timeout: 15000 });
  await settle(page, 800);
  ok(n("SELECT COUNT(*) FROM lms_course_map WHERE lms_course_id='L-101'") === 1, "mapping saved");
  text = await main(page);
  ok(
    text.includes("IOSH Working Safely (LMS)") && /In sync/.test(text),
    "table shows the LMS course and sync status",
  );
  await page.screenshot({ path: path.join(out, "2-admin-mapping.png"), fullPage: true });
});

let enrOk = "",
  enrFail = "";
await step("3. Enrollment page: LMS status, failure and Retry", async () => {
  enrOk = await paid("iosh-ws");
  ok(
    sql(
      `SELECT le.status FROM lms_enrollments le JOIN enrollments e ON e.id = le.enrollment_id WHERE e.enrollment_code='${enrOk}'`,
    ) === "enrolled",
    "paid enrollment sent to the LMS",
  );
  await mgrApi.call(
    "PUT",
    `/api/lms/courses/${n("SELECT id FROM courses WHERE code='nebosh-igc'")}/mapping`,
    { lmsCourseId: "L-202" },
  );
  await lms("/__fail", { op: "enroll", times: 1, status: 500 });
  enrFail = await paid("nebosh-igc");
  const { page } = await signIn("manager@tstpartner.com", "Manager@123");
  let text = await visit(page, `/admin/enrollments/${enrFail}`, /Online learning \(LMS\)/);
  ok(
    /Failed/.test(text) && /HTTP 500/.test(text) && !text.includes(KEY),
    "failure shown with the safe error",
  );
  await page.getByRole("button", { name: /Retry LMS sync/ }).click();
  await page
    .getByText(/enrolled in the LMS/)
    .first()
    .waitFor({ timeout: 15000 });
  await settle(page, 1000);
  text = await main(page);
  const retried = sql(
    `SELECT le.status FROM lms_enrollments le JOIN enrollments e ON e.id = le.enrollment_id WHERE e.enrollment_code='${enrFail}'`,
  );
  ok(
    /Enrolled in LMS/.test(text) && retried === "enrolled",
    "Retry → enrolled",
    `db=${retried} text=${text.slice(text.indexOf("Online learning"), text.indexOf("Online learning") + 300)}`,
  );
  ok(
    sql(`SELECT status FROM enrollments WHERE enrollment_code='${enrFail}'`) === "active",
    "the TST enrollment stayed active throughout",
  );
  await page.screenshot({ path: path.join(out, "3-enrollment-retry.png"), fullPage: true });
});

await step("4. Learner: Start Course opens the LMS; setting-up state", async () => {
  const { page } = await signIn(email, PW);
  let text = await visit(page, "/student/courses/iosh-ws", /Your course is ready/);
  ok(
    !text.includes("Mark as Studied") && /online learning system/i.test(text),
    "course page hands over to the LMS (no local lesson player)",
  );
  const [popup] = await Promise.all([
    page.waitForEvent("popup", { timeout: 15000 }),
    page.getByRole("button", { name: /Start Course/ }).click(),
  ]);
  await popup
    .waitForURL((u) => u.toString().startsWith(COURSE_URL), { timeout: 15000 })
    .catch(() => {});
  ok(
    popup.url().startsWith(COURSE_URL),
    "Start Course opens the LMS course URL in a new tab",
    popup.url(),
  );
  await popup.close();
  await mgrApi.call(
    "PUT",
    `/api/lms/courses/${n("SELECT id FROM courses WHERE code='fire-safety'")}/mapping`,
    { lmsCourseId: "L-404" },
  );
  await lms("/__fail", { op: "enroll", times: 1, status: 500 });
  const enr = await paid("fire-safety");
  ok(
    sql(
      `SELECT le.status FROM lms_enrollments le JOIN enrollments e ON e.id = le.enrollment_id WHERE e.enrollment_code='${enr}'`,
    ) === "failed",
    "LMS failure for the next course",
  );
  text = await visit(page, "/student/courses/fire-safety", /Online access isn.t set up yet/);
  ok(
    !/HTTP|500|error/i.test(text.match(/Online access isn.t set up yet.{0,200}/)?.[0] ?? "") &&
      (await page.getByRole("button", { name: /Start Course/ }).count()) === 0,
    "unconfirmed LMS access is unavailable (no technical error, no Start Course)",
  );
  text = await visit(page, "/student/dashboard", /Online Learning/);
  ok(/Ready to start/.test(text) && /Not set up yet/.test(text), "dashboard: LMS access summary");
  await page.screenshot({ path: path.join(out, "4-learner.png"), fullPage: true });
});

await step("5. Enrollment sync tab and mobile layout", async () => {
  const { page } = await signIn("manager@tstpartner.com", "Manager@123", false, {
    width: 390,
    height: 844,
  });
  await visit(page, "/admin/lms", /LMS connection/);
  await page.getByRole("tab", { name: "Enrollment sync" }).click();
  await page
    .getByText(/Failed|Nothing needs attention/)
    .first()
    .waitFor({ timeout: 15000 });
  const text = await main(page);
  ok(/Failed/.test(text) && /Retry/.test(text), "the failed enrollment is listed with Retry");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  ok(overflow <= 1, "no horizontal page scroll at 390px", overflow);
  await page.screenshot({ path: path.join(out, "5-mobile.png") });
});

console.log(`page errors: ${pageErrors.length}`, pageErrors.slice(0, 3));
console.log(`api 5xx: ${apiErrors.length}`, apiErrors.slice(0, 3));
ok(pageErrors.length === 0, "no uncaught page errors");
ok(apiErrors.length === 0, "no API 5xx");
await browser.close();
if (fake) fake.kill();
console.log(`${pass} passed, ${fail} failed`);
if (fail) console.log("FAILED");
