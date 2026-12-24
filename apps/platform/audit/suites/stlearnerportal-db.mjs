for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Browser checks for the learner portal on the isolated TEST database: a newly registered learner's
// real dashboard, courses, enrollments, orders, payments, certificates and profile — no mock data,
// another learner's course is "not found", profile edits reach MySQL, mobile layout.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const api = process.env.API ?? "http://127.0.0.1:8001";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db))
  throw new Error("stlearnerportal-db.mjs only runs against a *_test database");
const out = path.resolve("stlearnerportal-db");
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

// ---------------------------------------------------------------- real learners and records via the API
const uniq = Date.now().toString(36);
const saApi = await as("admin@tstpartner.com", "Admin@123", true);
const mgrApi = await as("manager@tstpartner.com", "Manager@123");
const CW = n("SELECT id FROM courses WHERE code='iosh-ws'");
await saApi.call("PUT", `/api/courses/${CW}`, {
  modules: [
    { title: "Hazards at work", durationHours: 2, topicsCount: 4 },
    { title: "Risk control", durationHours: 4, topicsCount: 6 },
    { title: "Your role", durationHours: 2, topicsCount: 3 },
  ],
});
const PW = "Learner@2026x";
async function learner(first, last) {
  const email = `slp.${last.toLowerCase()}.${uniq}@example.com`;
  await client().call("POST", "/api/auth/register", {
    firstName: first,
    lastName: last,
    email,
    phone: `+92 306 ${String(Date.now()).slice(-7)}`,
    password: PW,
  });
  const code = sql(
    `SELECT s.student_code FROM students s JOIN users u ON u.id = s.user_id WHERE u.email='${email}'`,
  );
  return {
    email,
    code,
    name: `${first} ${last}`,
    sid: n(`SELECT id FROM students WHERE student_code='${code}'`),
    api: await as(email, PW),
  };
}
const A = await learner("Sana", "Portalview");
const B = await learner("Omer", "Otherlearner");
async function buy(L, courseId) {
  const o = (await mgrApi.call("POST", "/api/orders", { studentId: L.code, items: [{ courseId }] }))
    .data.order;
  await mgrApi.call("POST", `/api/orders/${o.id}/payments`, {
    amount: Number(o.total),
    method: "card",
    notes: `PRIVATE-NOTE-${uniq}`,
  });
  const shown = (await mgrApi.call("GET", `/api/orders/${o.id}`)).data;
  const itemId = (shown?.order?.items ?? shown?.items ?? [])[0]?.id;
  await mgrApi.call("POST", `/api/orders/${o.id}/items/${itemId}/enroll`, {});
  const enr = sql(
    `SELECT enrollment_code FROM enrollments WHERE student_id=${L.sid} AND course_id=${courseId} ORDER BY id DESC LIMIT 1`,
  );
  if (sql(`SELECT status FROM enrollments WHERE enrollment_code='${enr}'`) !== "active")
    await mgrApi.call("POST", `/api/enrollments/${enr}/activate`, {});
  return { order: o.id, total: Number(o.total), enr };
}
const a1 = await buy(A, CW);
const b1 = await buy(B, n("SELECT id FROM courses WHERE code='nebosh-igc'"));
await mgrApi.call("POST", "/api/enrollments", {
  studentId: A.code,
  courseCode: "first-aid",
  intake: "2026-11",
  status: "pending",
  notes: `PRIVATE-ENR-${uniq}`,
});
await A.api.call("PUT", "/api/learner/profile", {
  phone: "+92 300 5551234",
  dateOfBirth: "1997-03-09",
  gender: "Female",
  country: "Pakistan",
  city: "Lahore",
  address: "12 Canal Road",
});
const payId = `PMT-${sql(`SELECT LPAD(p.id, 6, '0') FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.order_number='${a1.order}' AND p.type='payment'`)}`;
console.log("setup:", A.code, a1.enr, a1.order, payId, "| other learner", B.code, b1.enr);

async function fresh(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /Application Error/.test(m.text()))
      pageErrors.push(m.text().slice(0, 200));
  });
  // Reviewed override: GET /api/learner/certificates answers 503 lms_certificates_unavailable by design until the
  // LMS certificate contract exists (CERT-AUTHORITY-GATE); every other 5xx still fails the suite.
  page.on("response", (r) => {
    if (
      r.url().includes("/api/") &&
      r.status() >= 500 &&
      !(r.status() === 503 && r.url().includes("/api/learner/certificates"))
    )
      apiErrors.push(`${r.status()} ${r.url()}`);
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
async function signIn(mail, pw, viewport) {
  const { ctx, page } = await fresh(viewport);
  await page.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 120000 });
  await page.fill("#login-email", mail);
  await page.fill("#login-password", pw);
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL("**/student/dashboard");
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
// The old mock learner and its invented content.
const MOCK =
  /Muhammad Hassan|STU-10482|Lesson \d|lessons? (done|left)|Dr\. Ayesha|CERT-24-|ORD-24\d{3}|TXN-\d{6,}|Download receipt|Share certificate|Verify at/i;

const { page } = await signIn(A.email, PW);

await step(
  "1. Dashboard: the learner's own data, no mock",
  async () => {
    const text = await visit(page, "/student/dashboard", /Continue learning|Continue Learning/);
    ok(!MOCK.test(text), "no mock learner, lessons, instructors or ids", text.match(MOCK)?.[0]);
    ok(
      text.includes("Sana") && text.includes("IOSH Working Safely"),
      "greets the learner; Continue Learning = their active course",
    );
    ok(
      text.includes("Online Learning") && /Not set up yet/.test(text),
      "Online Learning panel: LMS access summary (integration off)",
    );
    ok(
      !/Next Module|Overall Learning Progress|modules studied/i.test(text),
      "no local module progress on the dashboard",
    );
    ok(
      text.includes("Recent Activity") && text.includes("Enrolled in a course"),
      "recent activity from the audit trail",
    );
    ok(
      !text.includes("NEBOSH International General Certificate") && !text.includes(B.name),
      "nothing from the other learner",
    );
    ok(
      !text.includes(`PRIVATE-NOTE-${uniq}`) && !text.includes(`PRIVATE-ENR-${uniq}`),
      "no staff notes",
    );
    ok(
      text.includes("Issued and awaiting") &&
        !/Download and share|Payments and receipts/.test(text),
      "quick actions describe real features only",
    );
    await page.screenshot({ path: path.join(out, "1-dashboard.png") });
  },
  page,
);

await step(
  "2. My Courses: real statuses and access",
  async () => {
    const text = await visit(page, "/student/courses", /IOSH Working Safely/);
    ok(
      text.includes("IOSH Working Safely") && text.includes("First Aid at Work"),
      "both of the learner's courses",
    );
    ok(
      /Pending/.test(text) && /In Progress|Active/i.test(text),
      "pending and active statuses from the enrollments",
      text.slice(0, 400),
    );
    ok(
      /Online access not set up/.test(text) && !/modules studied/i.test(text),
      "LMS state on each course (no local module progress)",
      text.slice(0, 400),
    );
    ok(
      !MOCK.test(text) && !text.includes("NEBOSH International General Certificate"),
      "no mock and no other learner's course",
    );
    await page.screenshot({ path: path.join(out, "2-courses.png") });
  },
  page,
);

await step(
  "3. Course pages: syllabus, locked pending course, another learner's course",
  async () => {
    let text = await visit(page, "/student/courses/iosh-ws", /Course outline/);
    ok(
      text.includes("Hazards at work") &&
        /Online access isn.t set up yet/.test(text) &&
        !text.includes("Mark as Studied"),
      "course page: outline + honest LMS state, no Mark as Studied",
      text.slice(0, 300),
    );
    ok(
      (await page.getByRole("button", { name: /Start Course/ }).count()) === 0,
      "no Start Course while the LMS isn't set up",
    );
    text = await visit(page, "/student/courses/first-aid", /This course isn't open/);
    ok(
      /Your enrollment is pending/.test(text) &&
        !/Your course is ready|Online access isn.t set up yet|Mark as Studied/.test(text) &&
        (await page.getByRole("button", { name: /Start Course/ }).count()) === 0,
      "pending course: locked with the server's note; no invented content",
      text.slice(0, 400),
    );
    text = await visit(page, "/student/courses/nebosh-igc", /Course not found/);
    ok(
      !text.includes("NEBOSH International General Certificate"),
      "another learner's course → Course not found (nothing leaks)",
    );
    await page.screenshot({ path: path.join(out, "3-not-found.png") });
  },
  page,
);

await step(
  "4. Enrollments",
  async () => {
    const text = await visit(page, "/student/enrollments", new RegExp(a1.enr));
    ok(
      text.includes(a1.enr) &&
        text.includes("IOSH Working Safely") &&
        text.includes("First Aid at Work"),
      "the learner's ENR- codes and courses",
    );
    ok(!text.includes(b1.enr) && !MOCK.test(text), "no other learner's enrollment, no mock");
    await page.locator("main").getByText(a1.enr).first().click();
    const drawer = page.getByRole("dialog");
    await drawer.waitFor({ timeout: 15000 });
    await settle(page, 500);
    const d = flat(await drawer.innerText());
    ok(
      d.includes(a1.order) && /Paid/i.test(d),
      "drawer: the order and payment behind the enrollment",
      d.slice(0, 300),
    );
    ok(!d.includes(`PRIVATE-NOTE-${uniq}`), "drawer shows no staff note");
    await page.screenshot({ path: path.join(out, "4-enrollment.png") });
    await page.keyboard.press("Escape");
  },
  page,
);

await step(
  "5. Orders and payments",
  async () => {
    let text = await visit(page, "/student/orders", new RegExp(a1.order));
    ok(
      text.includes(a1.order) && text.replace(/,/g, "").includes(String(Math.round(a1.total))),
      "the learner's order with its real total",
      text.slice(0, 300),
    );
    ok(!text.includes(b1.order) && !MOCK.test(text), "no other learner's order, no mock");
    text = await visit(page, "/student/payments", /PMT-/);
    ok(text.includes(payId), `payment ${payId} from the transactions ledger`);
    ok(!text.includes(b1.order) && !MOCK.test(text), "only the learner's own payments");
    await page.screenshot({ path: path.join(out, "5-payments.png") });
  },
  page,
);

await step(
  "6. Certificates: unavailable until the LMS can verify them, none invented",
  async () => {
    const text = await visit(page, "/student/certificates", /Certificate status unavailable/);
    ok(
      /Certificates cannot be verified by the LMS yet/.test(text) &&
        !/No certificates yet/.test(text) &&
        !MOCK.test(text),
      "honest unavailable state with support guidance, no local or mock certificates",
    );
  },
  page,
);

await step(
  "7. Profile: real record, edits reach MySQL",
  async () => {
    let text = await visit(page, "/student/profile", new RegExp(A.code));
    ok(
      text.includes(A.name) &&
        text.includes(A.email) &&
        text.includes("Lahore") &&
        text.includes("12 Canal Road"),
      "profile from the student record",
    );
    ok(
      text.includes("Learning Summary") && text.includes("Account Activity"),
      "summary and account activity",
    );
    ok(!/\d+\.\d+\.\d+\.\d+/.test(text.replace(/\d+\.\d+\.\d{4}/g, "")), "no IP addresses");
    await page.getByRole("button", { name: /Edit Profile/ }).click();
    await page.locator("#profile-city").waitFor({ timeout: 10000 });
    await page.fill("#profile-city", "Peshawar");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByText("Profile updated").first().waitFor({ timeout: 15000 });
    await settle(page, 800);
    ok(sql(`SELECT city FROM students WHERE id=${A.sid}`) === "Peshawar", "city saved to MySQL");
    text = await main(page);
    ok(text.includes("Peshawar"), "page shows the saved value");
    await page.getByRole("button", { name: /Edit Profile/ }).click();
    await page.locator("#profile-phone").waitFor({ timeout: 10000 });
    await page.fill("#profile-phone", "12");
    await page.getByRole("button", { name: "Save changes" }).click();
    await settle(page, 600);
    ok(
      (await page.getByText(/valid phone/i).count()) > 0 &&
        sql(`SELECT phone FROM students WHERE id=${A.sid}`) === "+92 300 5551234",
      "invalid phone stops the save",
      sql(`SELECT phone FROM students WHERE id=${A.sid}`),
    );
    await page.screenshot({ path: path.join(out, "7-profile.png") });
    await page.keyboard.press("Escape");
  },
  page,
);

await step("8. Mobile: dashboard and player fit 390px", async () => {
  const m = await signIn(A.email, PW, { width: 390, height: 844 });
  for (const [url, re] of [
    ["/student/dashboard", /Continue/],
    ["/student/courses/iosh-ws", /Course outline/],
    ["/student/enrollments", new RegExp(a1.enr)],
  ]) {
    await visit(m.page, url, re);
    const overflow = await m.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    ok(overflow <= 1, `no horizontal scroll on ${url}`, overflow);
  }
  await m.page.screenshot({ path: path.join(out, "8-mobile-player.png") });
});

console.log(`page errors: ${pageErrors.length}`, pageErrors.slice(0, 3));
console.log(`api 5xx: ${apiErrors.length}`, apiErrors.slice(0, 3));
ok(pageErrors.length === 0, "no uncaught page errors");
ok(apiErrors.length === 0, "no API 5xx");
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
if (fail) console.log("FAILED");
