for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Production-style EMPTY database: rebuilds the TEST database with the production seed
// (APP_ENV=production → roles, permissions, departments and the Super Admin only), proves the seed
// created no fictional records, then creates one account per portal through the real APIs and
// checks every portal: dashboards and reports come from the API and show zero / honest empty states,
// never invented people, courses, revenue or balances; no NaN / undefined; no page errors or 5xx.
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://localhost:2027";
const api = process.env.API ?? "http://127.0.0.1:8001";
const db = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(db)) throw new Error("stempty-db.mjs only runs against a *_test database");
const ROOT = "C:\\xampp\\htdocs\\nexus-tst-loyalty-main";
const out = path.resolve("stempty-db");
mkdirSync(out, { recursive: true });
let pass = 0,
  fail = 0;
const ok = (c, label, extra) => {
  if (c) {
    pass++;
    console.log("  ✓", label);
  } else {
    fail++;
    console.log("  ✗", label, extra === undefined ? "" : JSON.stringify(extra).slice(0, 500));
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
const migrate = (args, env = {}) =>
  execFileSync("C:\\xampp\\php\\php.exe", [`${ROOT}\\api\\database\\migrate.php`, ...args], {
    env: { ...process.env, DB_DATABASE: db, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  }).toString();

// Names, courses and figures the development seed and the old mock pages used.
const DEMO =
  /Kamran|Ali Raza|Safety First|CareerPath|Nadia|Hamid Traders|Muhammad Hassan|Fatima|Ayesha|Rida Anwar|NEBOSH|IOSH|OTHM|Full Stack Web|Python for Data|Graphic Design Pro|Farah Naz|Asad Rehman|Pham Hong|KAMRAN31|AGT-2001|STU-10482|Partner Kit|Lorem/i;
const BROKEN = /\bNaN\b|undefined|Infinity|Invalid Date|\[object Object\]/;

const SA = { email: "owner@empty-check.test", password: "Owner#Empty2026x" };
console.log("0. Production seed on an empty database");
migrate(["--fresh"], { MIGRATE_FRESH_CONFIRM: db });
const seedOut = migrate(["--seed"], {
  APP_ENV: "production",
  SEED_SUPER_ADMIN_EMAIL: SA.email,
  SEED_SUPER_ADMIN_PASSWORD: SA.password,
});
ok(
  /Seeding complete/.test(seedOut) && !/demo|sample/i.test(seedOut),
  "production seed ran (no demo sections)",
  seedOut.split("\n").slice(-12).join(" | "),
);
const counts = Object.fromEntries(
  sql(`SELECT 'users', COUNT(*) FROM users UNION ALL SELECT 'courses', COUNT(*) FROM courses UNION ALL SELECT 'instructors', COUNT(*) FROM course_instructors
  UNION ALL SELECT 'categories', COUNT(*) FROM course_categories UNION ALL SELECT 'students', COUNT(*) FROM students UNION ALL SELECT 'affiliates', COUNT(*) FROM affiliates
  UNION ALL SELECT 'orders', COUNT(*) FROM orders UNION ALL SELECT 'payments', COUNT(*) FROM payments UNION ALL SELECT 'commissions', COUNT(*) FROM commissions
  UNION ALL SELECT 'wallets', COUNT(*) FROM wallets UNION ALL SELECT 'payouts', COUNT(*) FROM payout_requests UNION ALL SELECT 'rewards', COUNT(*) FROM loyalty_rewards
  UNION ALL SELECT 'rules', COUNT(*) FROM commission_rules UNION ALL SELECT 'leads', COUNT(*) FROM sales_leads UNION ALL SELECT 'groups', COUNT(*) FROM student_groups
  UNION ALL SELECT 'referrals', COUNT(*) FROM referrals UNION ALL SELECT 'loyalty_tx', COUNT(*) FROM loyalty_transactions UNION ALL SELECT 'wallet_tx', COUNT(*) FROM wallet_transactions`)
    .split("\n")
    .map((l) => l.split("\t"))
    .map(([k, v]) => [k, Number(v)]),
);
ok(
  counts.users === 1 && Object.entries(counts).every(([k, v]) => k === "users" || v === 0),
  "only the Super Admin and system records exist (no fictional data)",
  counts,
);
ok(
  n("SELECT COUNT(*) FROM roles") === 8 && n("SELECT COUNT(*) FROM permissions") > 100,
  "roles and permissions seeded",
);

// ---------------------------------------------------------------- one account per portal, via the real APIs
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
      return { status: res.status, json, data: json?.data };
    },
  };
}
const apiLogin = async (email, password, admin = false) => {
  const c = client();
  const r = await c.call("POST", admin ? "/api/auth/admin-login" : "/api/auth/login", {
    email,
    password,
  });
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.json)}`);
  return c;
};
const sa = await apiLogin(SA.email, SA.password, true);
const ADMIN = { email: "ops.admin@empty-check.test", password: "Admin#Empty2026x" };
let r = await sa.call("POST", "/api/team", {
  name: "Operations Admin",
  email: ADMIN.email,
  phone: "+92 300 1112299",
  department: "management",
  jobTitle: "Operations",
  role: "admin",
  status: "active",
  username: "ops_admin",
  password: "Temp#Empty2026x",
});
ok([200, 201].includes(r.status), "Super Admin creates an Admin (Team)", {
  status: r.status,
  errors: r.json?.errors,
});
const tmpAdmin = await apiLogin(ADMIN.email, "Temp#Empty2026x");
await tmpAdmin.call("POST", "/api/auth/change-password", {
  currentPassword: "Temp#Empty2026x",
  newPassword: ADMIN.password,
  confirmPassword: ADMIN.password,
});
const AGENT = { email: "first.agent@empty-check.test", password: "Agent#Empty2026x" };
r = await sa.call("POST", "/api/sales-agents", {
  name: "First Agent",
  email: AGENT.email,
  phone: "+92 300 1112288",
  region: "Lahore",
  target: "100000",
  rate: "5",
  status: "active",
  password: "Temp#Agent2026x",
});
ok([200, 201].includes(r.status), "Super Admin creates a sales agent", {
  status: r.status,
  errors: r.json?.errors,
});
const tmpAgent = await apiLogin(AGENT.email, "Temp#Agent2026x");
r = await tmpAgent.call("POST", "/api/auth/change-password", {
  currentPassword: "Temp#Agent2026x",
  newPassword: AGENT.password,
  confirmPassword: AGENT.password,
});
ok(r.status === 200, "the agent sets their own password", {
  status: r.status,
  errors: r.json?.errors,
});
const AFF = { email: "first.partner@empty-check.test", password: "Partner#Empty2026x" };
r = await client().call("POST", "/api/affiliates/register", {
  name: "First Partner",
  email: AFF.email,
  phone: "+92 300 1112277",
  password: AFF.password,
  acceptTerms: true,
  partnerType: "individual",
});
ok([200, 201].includes(r.status), "a partner applies publicly", {
  status: r.status,
  errors: r.json?.errors,
});
const affPub =
  "AFF-" +
  String(
    n(`SELECT a.id FROM affiliates a JOIN users u ON u.id=a.user_id WHERE u.email='${AFF.email}'`),
  ).padStart(4, "0");
r = await sa.call("POST", `/api/affiliates/${affPub}/approve`, {});
ok(r.status === 200, "Super Admin approves the partner", {
  status: r.status,
  msg: r.json?.message,
});
const LEARNER = { email: "first.learner@empty-check.test", password: "Learner#Empty2026x" };
r = await client().call("POST", "/api/auth/register", {
  firstName: "First",
  lastName: "Learner",
  email: LEARNER.email,
  phone: "+92 300 1112266",
  password: LEARNER.password,
});
ok([200, 201].includes(r.status), "a learner signs up publicly", {
  status: r.status,
  errors: r.json?.errors,
});

console.log("1. Financial figures come from the backend and are zero");
const numbers = (o, acc = [], key = "") => {
  if (typeof o === "number") acc.push([key, o]);
  else if (o && typeof o === "object")
    for (const [k, v] of Object.entries(o)) numbers(v, acc, key ? `${key}.${k}` : k);
  return acc;
};
// No orders, payments, commissions or payouts exist, so every money figure must be 0 — numbers under
// money keys, and every KPI marked format "currency" (values may be strings like "0.00").
// Counts and points must equal what's really in the database (the accounts this test created).
const MONEY =
  /revenue|paid|refund|commission|payout|amount|gmv|earn|owed|reserved|available|cash|spend/i;
const IGNORE =
  /limit|rate|days|months|min|max|per|page|size|target|threshold|count|requests|wallets|active|pct|percent|share/i;
const currencyNonZero = (o, acc = []) => {
  if (Array.isArray(o)) o.forEach((x) => currencyNonZero(x, acc));
  else if (o && typeof o === "object") {
    // KPI objects carry a value; column definitions (format only, no value) are skipped.
    if (o.format === "currency" && "value" in o && Number(o.value) !== 0)
      acc.push(`${o.label}: ${o.value}`);
    Object.values(o).forEach((x) => currencyNonZero(x, acc));
  }
  return acc;
};
const nonZero = (o) => [
  ...numbers(o)
    .filter(([k, v]) => MONEY.test(k) && !IGNORE.test(k) && v !== 0)
    .map(([k, v]) => `${k}=${v}`),
  ...currencyNonZero(o),
];
for (const [c, p, who] of [
  [sa, "/api/analytics/dashboard", "Super Admin dashboard"],
  [sa, "/api/reports/overview", "reports overview"],
  [sa, "/api/wallets/stats", "wallet stats"],
  [sa, "/api/payouts/stats", "payout stats"],
  [sa, "/api/commissions/stats", "commission stats"],
  [sa, "/api/transactions/stats", "transaction stats"],
  [sa, "/api/reports/sales", "sales report"],
  [sa, "/api/reports/commissions", "commission report"],
  [sa, "/api/reports/payouts", "payout report"],
]) {
  r = await c.call("GET", p);
  const bad = nonZero(r.data);
  ok(r.status === 200 && bad.length === 0, `${who}: every money figure is 0`, {
    status: r.status,
    bad: bad.slice(0, 6),
  });
}
r = await sa.call("GET", "/api/analytics/dashboard");
ok(
  r.data?.kpis?.totalStudents?.value === n("SELECT COUNT(*) FROM students"),
  "learner count = the real number of learners",
  { api: r.data?.kpis?.totalStudents?.value, db: n("SELECT COUNT(*) FROM students") },
);
r = await sa.call("GET", "/api/wallets/stats");
ok(
  r.data?.totals?.wallets === n("SELECT COUNT(*) FROM wallets"),
  "wallet count = the real number of wallets (the approved partner's)",
  { api: r.data?.totals?.wallets },
);
r = await sa.call("GET", "/api/loyalty/stats");
const realPoints = n("SELECT COALESCE(SUM(points_balance),0) FROM loyalty_accounts");
ok(
  r.status === 200 &&
    (r.data?.topMembers?.[0]?.balance ?? 0) === realPoints &&
    realPoints === n("SELECT COALESCE(SUM(points),0) FROM loyalty_transactions"),
  "loyalty points = the real ledger (only the sign-up welcome points)",
  { api: r.data?.topMembers?.[0]?.balance, db: realPoints },
);
r = await sa.call("GET", "/api/reports/reconciliation");
ok(r.status === 200 && r.data.ok === true, "reconciliation passes on the empty database");

// ---------------------------------------------------------------- browser
const browser = await chromium.launch({ channel: "msedge", headless: true });
const pageErrors = [];
const apiErrors = [];
async function portal(email, password, admin = false) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(`${page.url()}: ${e.message}`));
  // Reviewed override: GET /api/learner/certificates answers 503 lms_certificates_unavailable by design until the
  // LMS certificate contract exists (CERT-AUTHORITY-GATE); every other 5xx still fails the suite.
  page.on("response", (res) => {
    if (
      res.url().includes("/api/") &&
      res.status() >= 500 &&
      !(res.status() === 503 && res.url().includes("/api/learner/certificates"))
    )
      apiErrors.push(`${res.status()} ${res.url()}`);
  });
  await page.goto(`${base}${admin ? "/secure-admin-login" : "/login"}`, {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  await page.fill(admin ? "#sa-email" : "#login-email", email);
  await page.fill(admin ? "#sa-password" : "#login-password", password);
  await page.getByRole("button", { name: /^Sign In/ }).click();
  await page.waitForURL(admin ? "**/dashboard" : /\/(admin|affiliate|student|sales-agent)\//, {
    timeout: 60000,
  });
  return { ctx, page };
}
async function sweep(label, page, paths) {
  console.log(label);
  for (const p of paths) {
    try {
      await page.goto(`${base}${p}`, { waitUntil: "networkidle", timeout: 120000 });
      await page.locator("main").first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      const text = flat(await page.locator("main").first().innerText());
      const demo = text.match(DEMO)?.[0];
      const broken = text.match(BROKEN)?.[0];
      ok(
        !demo && !broken && text.length > 40,
        `${p}: real (empty) content, no demo names, no NaN/undefined`,
        { demo, broken, len: text.length },
      );
    } catch (e) {
      fail++;
      console.log("  ✗", p, e.message.split("\n")[0]);
      await page
        .screenshot({ path: path.join(out, `FAIL${p.replace(/\W+/g, "-")}.png`) })
        .catch(() => {});
    }
  }
}

const s = await portal(SA.email, SA.password, true);
await sweep("2. Super Admin portal", s.page, [
  "/dashboard",
  "/students",
  "/courses",
  "/orders",
  "/enrollments",
  "/affiliates",
  "/referrals",
  "/sales-agents",
  "/commissions",
  "/wallets",
  "/payouts",
  "/transactions",
  "/loyalty/points",
  "/loyalty/rewards",
  "/reports",
  "/analytics",
  "/notifications",
  "/admin/team",
  "/settings",
  "/help",
  "/lms",
]);
await s.page.goto(`${base}/dashboard`, { waitUntil: "networkidle" });
await s.page.waitForTimeout(1500);
const dash = flat(await s.page.locator("main").innerText());
ok(
  /Net Revenue PKR 0/i.test(dash) &&
    /Total Orders 0/i.test(dash) &&
    /Pending Payouts PKR 0/i.test(dash) &&
    /No orders yet/i.test(dash),
  "dashboard KPIs: PKR 0 revenue, 0 orders, PKR 0 payouts, honest empty states",
  dash.slice(0, 300),
);
const amounts = [...dash.matchAll(/(.{0,40})PKR\s?([1-9][\d,.]*)/g)].map((m) => m[0]);
ok(
  amounts.every((t) => /target PKR 100,000/.test(t)),
  "the only non-zero amount is the real sales target in the activity feed",
  amounts,
);
ok(
  /TST Super Admin|owner@empty-check/i.test(flat(await s.page.locator("body").innerText())),
  "header shows the signed-in Super Admin, not a demo person",
);
await s.page.screenshot({ path: path.join(out, "sa-dashboard.png"), fullPage: true });

const a = await portal(ADMIN.email, ADMIN.password);
await sweep("3. Admin portal", a.page, [
  "/admin/dashboard",
  "/admin/students",
  "/admin/courses",
  "/admin/orders",
  "/admin/enrollments",
  "/admin/affiliates",
  "/admin/referrals",
  "/admin/sales-agents",
  "/admin/commissions",
  "/admin/wallets",
  "/admin/payouts",
  "/admin/transactions",
  "/admin/loyalty/points",
  "/admin/reports",
  "/admin/analytics",
  "/admin/notifications",
  "/admin/support",
  "/admin/profile",
]);
const adminHeader = flat(await a.page.locator("body").innerText());
ok(
  adminHeader.includes("Operations Admin"),
  "Admin header / profile shows the signed-in account, not a demo person",
);
await a.page.goto(`${base}/admin/dashboard`, { waitUntil: "networkidle" });
await a.page.waitForTimeout(1500);
ok(
  !/PKR\s?[1-9]/.test(flat(await a.page.locator("main").innerText())),
  "Admin dashboard shows no invented revenue",
);
await a.page.screenshot({ path: path.join(out, "admin-dashboard.png"), fullPage: true });

const f = await portal(AFF.email, AFF.password);
await sweep("4. Affiliate portal", f.page, [
  "/affiliate/dashboard",
  "/affiliate/referral-links",
  "/affiliate/referrals",
  "/affiliate/performance",
  "/affiliate/commissions",
  "/affiliate/wallet",
  "/affiliate/payouts",
  "/affiliate/transactions",
  "/affiliate/campaigns",
  "/affiliate/profile",
]);
await f.page.goto(`${base}/affiliate/dashboard`, { waitUntil: "networkidle" });
await f.page.waitForTimeout(1500);
const affText = flat(await f.page.locator("body").innerText());
ok(
  affText.includes("First Partner") &&
    !/PKR\s?[1-9]/.test(flat(await f.page.locator("main").innerText())),
  "affiliate sees their own name and a zero balance",
  affText.match(/PKR\s?[1-9][\d,.]*/)?.[0],
);

const g = await portal(AGENT.email, AGENT.password);
await sweep("5. Sales agent portal", g.page, [
  "/sales-agent/dashboard",
  "/sales-agent/leads",
  "/sales-agent/customers",
  "/sales-agent/orders",
  "/sales-agent/enrollments",
  "/sales-agent/commissions",
  "/sales-agent/wallet",
  "/sales-agent/payouts",
  "/sales-agent/performance",
  "/sales-agent/transactions",
  "/sales-agent/profile",
]);
await g.page.goto(`${base}/sales-agent/dashboard`, { waitUntil: "networkidle" });
await g.page.waitForTimeout(1500);
ok(
  flat(await g.page.locator("body").innerText()).includes("First Agent"),
  "sales agent sees their own name",
);

const l = await portal(LEARNER.email, LEARNER.password);
await sweep("6. Learner portal", l.page, [
  "/student/dashboard",
  "/student/courses",
  "/student/enrollments",
  "/student/orders",
  "/student/payments",
  "/student/certificates",
  "/student/loyalty",
  "/student/referrals",
  "/student/profile",
]);
await l.page.goto(`${base}/student/dashboard`, { waitUntil: "networkidle" });
await l.page.waitForTimeout(1500);
ok(flat(await l.page.locator("body").innerText()).includes("First"), "learner sees their own name");
await l.page.screenshot({ path: path.join(out, "learner-dashboard.png"), fullPage: true });

console.log("7. Public pages carry no demo credentials");
const pub = await browser.newContext();
const pp = await pub.newPage();
for (const p of ["/login", "/secure-admin-login", "/student/register", "/affiliate/register"]) {
  await pp.goto(`${base}${p}`, { waitUntil: "networkidle", timeout: 120000 });
  const html = await pp.content();
  ok(
    !/Admin@123|Manager@123|Sales@123|Affiliate@123|Student@123|@tstpartner\.com|student@example\.com/.test(
      html,
    ),
    `${p}: no demo accounts or passwords in the page`,
  );
}

ok(pageErrors.length === 0, "no page errors", pageErrors.slice(0, 3));
ok(apiErrors.length === 0, "no API 5xx responses", apiErrors.slice(0, 3));
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("FAILED");
  process.exit(1);
}
