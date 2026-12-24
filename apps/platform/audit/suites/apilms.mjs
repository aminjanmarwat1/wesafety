for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// External LMS integration API checks against a FAKE LMS (fake-lms/router.php on :8012 — never a
// real LMS): permissions, encrypted API key never returned or logged, connection test, course list /
// mapping / sync, LMS user find-or-create, enrollment on payment confirmation only, idempotency and
// duplicate prevention, LMS failure leaves payment + enrollment intact, retry, unmapped courses,
// suspension → unenroll, bulk sync, learner Start Course, retired local progress, finance untouched.
// TEST database only.
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
const BASE = process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
const DB = process.env.TEST_DB ?? "tst_partner_platform_test";
const LMS = "http://127.0.0.1:8012";
if (!/_test$/.test(DB)) throw new Error("apilms.mjs only runs against a *_test database");
let pass = 0,
  fail = 0;
const ok = (cond, label, extra) => {
  if (cond) {
    pass++;
    console.log("  ✓", label);
  } else {
    fail++;
    console.log("  ✗", label, extra !== undefined ? JSON.stringify(extra).slice(0, 900) : "");
  }
};
const sql = (q) =>
  execFileSync(
    "C:\\xampp\\mysql\\bin\\mysql.exe",
    ["-uroot", DB, "-N", "-e", `SET time_zone = '+00:00'; ${q}`],
    { stdio: ["ignore", "pipe", "pipe"] },
  )
    .toString()
    .replace(/\r/g, "")
    .trim();
const n = (q) => Number(sql(q));
const seen = []; // every API response body, scanned for the key at the end
function client() {
  const jar = {};
  return {
    async call(method, p, body) {
      const h = { Origin: ORIGIN };
      if (body !== undefined) h["Content-Type"] = "application/json";
      if (jar.tst_csrf && method !== "GET") h["X-CSRF-Token"] = jar.tst_csrf;
      const cookie = Object.entries(jar)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
      if (cookie) h.Cookie = cookie;
      const res = await fetch(BASE + p, {
        method,
        headers: h,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const sc of res.headers.getSetCookie?.() ?? []) {
        const [kv] = sc.split(";");
        const [k, v] = kv.split("=");
        jar[k] = v;
      }
      const text = await res.text();
      seen.push(text);
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      return { status: res.status, json, data: json?.data, text };
    },
  };
}
const login = async (email, password, admin = false) => {
  const c = client();
  const r = await c.call("POST", admin ? "/api/auth/admin-login" : "/api/auth/login", {
    email,
    password,
  });
  if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.json)}`);
  return c;
};

// ---------------------------------------------------------------- fake LMS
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
const KEY = `lms-secret-${Date.now().toString(36)}-XYZW`;
const lms = async (p, body) =>
  (
    await fetch(LMS + p, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    })
  ).json();
const COURSES = [
  {
    id: "L-101",
    title: "IOSH Working Safely (LMS)",
    status: "published",
    url: "https://lms.example.test/course/L-101",
  },
  {
    id: "L-202",
    title: "NEBOSH IGC (LMS)",
    status: "published",
    url: "https://lms.example.test/course/L-202",
  },
  { id: "L-303", title: "First Aid (LMS, no link)", status: "draft" },
  {
    id: "L-404",
    title: "Fire Safety (LMS)",
    status: "published",
    url: "https://lms.example.test/course/L-404",
  },
];
await lms("/__reset", { apiKey: KEY, courses: COURSES });

const sa = await login("admin@tstpartner.com", "Admin@123", true);
const mgr = await login("manager@tstpartner.com", "Manager@123");
const ali = await login("sales@example.com", "Sales@123");
const aff = await login("affiliate@tstpartner.com", "Affiliate@123");
const stu = await login("student@example.com", "Student@123");
const C = (code) => n(`SELECT id FROM courses WHERE code='${code}'`);
const ledger = () =>
  sql(`SELECT CONCAT_WS('|',
  (SELECT CONCAT(COUNT(*),'/',SUM(total+amount_paid+amount_refunded)) FROM orders),
  (SELECT CONCAT(COUNT(*),'/',SUM(amount+refunded_amount),'/',GROUP_CONCAT(status ORDER BY id)) FROM payments),
  (SELECT CONCAT(COUNT(*),'/',COALESCE(SUM(amount),0)) FROM commissions),
  (SELECT CONCAT(COUNT(*),'/',COALESCE(SUM(available_balance+pending_balance),0)) FROM wallets),
  (SELECT CONCAT(COUNT(*),'/',COALESCE(SUM(points),0)) FROM loyalty_transactions),
  (SELECT CONCAT(COUNT(*),'/',GROUP_CONCAT(status ORDER BY id)) FROM enrollments))`);
let r;

console.log("1. Authentication and permissions");
for (const [m, p] of [
  ["GET", "/api/lms/settings"],
  ["GET", "/api/lms/overview"],
  ["GET", "/api/lms/mappings"],
  ["GET", "/api/lms/courses"],
  ["GET", "/api/lms/enrollments"],
  ["GET", "/api/lms/log"],
  ["POST", "/api/lms/test-connection"],
]) {
  r = await client().call(m, p, m === "POST" ? {} : undefined);
  ok(r.status === 401, `anonymous → 401 on ${m} ${p}`, r.status);
}
for (const [m, p, b] of [
  ["GET", "/api/lms/settings"],
  ["PUT", "/api/lms/settings", { provider: "mock", baseUrl: LMS, enabled: false }],
  ["POST", "/api/lms/test-connection", {}],
]) {
  r = await mgr.call(m, p, b);
  ok(r.status === 403, `Admin → 403 on ${m} ${p} (Super Admin only)`, r.status);
}
for (const [who, c] of [
  ["Affiliate", aff],
  ["Learner", stu],
  ["Sales agent", ali],
]) {
  r = await c.call("GET", "/api/lms/overview");
  ok(r.status === 403, `${who} → 403 on the LMS overview`, r.status);
}
r = await stu.call("POST", "/api/lms/enrollments/ENR-000001/retry", {});
ok(r.status === 403, "learner can't retry an LMS sync", r.status);

console.log("2. Settings: encrypted key, never returned");
r = await sa.call("GET", "/api/lms/settings");
ok(
  r.status === 200 &&
    r.data.configured === false &&
    r.data.enabled === false &&
    r.data.encryptionReady === true,
  "not configured yet; server encryption key present",
  r.data,
);
ok(
  r.data.providers.some((p) => p.key === "custom" && p.adapter === false) &&
    r.data.providers.some((p) => p.key === "mock"),
  "providers: TST custom LMS (adapter pending) + test LMS (non-production)",
);
r = await sa.call("PUT", "/api/lms/settings", {
  provider: "mock",
  baseUrl: "not a url",
  apiKey: KEY,
  enabled: false,
});
ok(r.status === 422 && r.json.errors?.baseUrl, "invalid base URL → 422", r.json?.errors);
r = await sa.call("PUT", "/api/lms/settings", {
  provider: "nope",
  baseUrl: LMS,
  apiKey: KEY,
  enabled: false,
});
ok(r.status === 422 && r.json.errors?.provider, "unknown provider → 422");
r = await sa.call("PUT", "/api/lms/settings", {
  provider: "mock",
  baseUrl: LMS,
  apiKey: "short",
  enabled: false,
});
ok(r.status === 422 && r.json.errors?.apiKey, "too-short API key → 422");
r = await sa.call("PUT", "/api/lms/settings", {
  provider: "custom",
  baseUrl: LMS,
  apiKey: KEY,
  enabled: true,
});
ok(
  r.status === 422 && /no adapter/i.test(r.json.errors?.enabled ?? ""),
  "the custom LMS can't be switched on without its adapter",
  r.json?.errors,
);
r = await sa.call("PUT", "/api/lms/settings", {
  provider: "mock",
  baseUrl: LMS,
  apiKey: KEY,
  enabled: false,
});
ok(
  r.status === 200 &&
    r.data.hasApiKey &&
    r.data.maskedApiKey === "••••••••XYZW" &&
    r.data.keyReadable === true,
  "saved: masked key (last 4 only)",
  r.data,
);
ok(!r.text.includes(KEY), "the key isn't in the response");
const stored = sql("SELECT api_key_encrypted FROM lms_settings WHERE id = 1");
ok(
  stored.startsWith("v1:") &&
    !stored.includes(KEY) &&
    !Buffer.from(stored.slice(3), "base64").toString("latin1").includes(KEY),
  "stored encrypted (AES-GCM), not in plain text",
  stored.slice(0, 12),
);
r = await sa.call("PUT", "/api/lms/settings", {
  provider: "mock",
  baseUrl: LMS,
  apiKey: "",
  enabled: false,
});
ok(
  r.status === 200 && sql("SELECT api_key_encrypted FROM lms_settings WHERE id = 1") === stored,
  "a blank key keeps the stored one",
);

console.log("3. Connection test");
await lms("/__reset", { apiKey: "a-different-key-0000", courses: COURSES });
r = await sa.call("POST", "/api/lms/test-connection", {});
ok(
  r.status === 200 &&
    r.data.ok === false &&
    /refused the API key/i.test(r.data.message) &&
    !r.text.includes(KEY),
  "wrong key → failed, safely worded",
  r.data?.message,
);
await lms("/__reset", { apiKey: KEY, courses: COURSES });
await lms("/__fail", { op: "ping", times: 1, status: 503 });
r = await sa.call("POST", "/api/lms/test-connection", {});
ok(r.data.ok === false && /HTTP 503/.test(r.data.message), "LMS error → failed", r.data?.message);
r = await sa.call("POST", "/api/lms/test-connection", {});
ok(
  r.data.ok === true && r.data.settings.lastTest.ok === true,
  "correct key → connected",
  r.data?.message,
);
const pingAuth = (await lms("/__state")).calls.filter((c) => c.path === "/ping");
ok(
  pingAuth.length >= 1 && pingAuth.every((c) => c.auth === "present"),
  "the server sends the key to the LMS (bearer), never to the browser",
);
r = await sa.call("PUT", "/api/lms/settings", { provider: "mock", baseUrl: LMS, enabled: true });
ok(r.status === 200 && r.data.enabled === true, "integration switched on");

console.log("4. LMS courses and mapping");
r = await mgr.call("GET", "/api/lms/courses");
ok(
  r.status === 200 && r.data.items.length === COURSES.length && r.data.items[0].mappedTo === null,
  "Admin lists LMS courses (live)",
  r.data?.items?.map((c) => c.id),
);
r = await mgr.call("GET", "/api/lms/courses?search=nebosh");
ok(r.data.items.length === 1 && r.data.items[0].id === "L-202", "search");
r = await mgr.call("PUT", "/api/lms/courses/iosh-ws/mapping", { lmsCourseId: "L-101" });
ok(
  r.status === 200 &&
    r.data.mapping.lmsCourseId === "L-101" &&
    r.data.mapping.url === COURSES[0].url &&
    r.data.mapping.syncStatus === "ok",
  "iosh-ws → L-101 (title, status, URL from the LMS)",
  r.data?.mapping,
);
r = await mgr.call("PUT", "/api/lms/courses/nebosh-igc/mapping", { lmsCourseId: "L-101" });
ok(
  r.status === 409 && /already mapped/.test(r.json?.message ?? ""),
  "one LMS course can't be mapped to two TST courses",
  r.json?.message,
);
r = await mgr.call("PUT", "/api/lms/courses/nebosh-igc/mapping", { lmsCourseId: "L-999" });
ok(r.status === 422, "unknown LMS course → 422", r.status);
r = await mgr.call("PUT", "/api/lms/courses/nebosh-igc/mapping", { lmsCourseId: "L-202" });
ok(r.status === 200, "nebosh-igc → L-202");
r = await mgr.call("PUT", "/api/lms/courses/first-aid/mapping", { lmsCourseId: "L-303" });
ok(
  r.status === 200 && r.data.mapping.url === null,
  "first-aid → L-303 (the LMS gives no course link)",
);
r = await mgr.call("GET", "/api/lms/mappings");
ok(
  r.data.items.filter((c) => c.mapping).length === 3 &&
    r.data.items.length === n("SELECT COUNT(*) FROM courses"),
  "mappings list: every TST course, 3 mapped",
);
ok(
  n("SELECT COUNT(*) FROM lms_course_map") === 3 &&
    n(
      "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name LIKE 'lms_%' AND column_name IN ('lessons','modules','content','videos','quizzes')",
    ) === 0,
  "only mapping metadata stored — no lessons, modules or content columns",
);
await lms("/__reset", {
  apiKey: KEY,
  courses: [{ ...COURSES[0], title: "IOSH Working Safely v2" }, COURSES[2]],
});
r = await mgr.call("POST", "/api/lms/courses/sync", {});
ok(
  r.status === 200 && r.data.ok === 2 && r.data.missing === 1,
  "sync: 2 refreshed, 1 missing in the LMS",
  r.data && { ok: r.data.ok, missing: r.data.missing },
);
ok(
  sql(
    "SELECT CONCAT(lms_title,'|',sync_status) FROM lms_course_map WHERE lms_course_id='L-101'",
  ) === "IOSH Working Safely v2|ok" &&
    sql("SELECT sync_status FROM lms_course_map WHERE lms_course_id='L-202'") === "missing",
  "titles refreshed; the missing course flagged",
);
await lms("/__reset", { apiKey: KEY, courses: COURSES });
await mgr.call("POST", "/api/lms/courses/sync", {});
r = await ali.call("PUT", "/api/lms/courses/iosh-ws/mapping", { lmsCourseId: "L-101" });
ok(r.status === 403, "a sales agent can't change mappings (courses.edit)", r.status);

console.log("5. Paid enrollment → LMS user + enrollment (after the payment commits)");
async function learner(tag) {
  const email = `lms.${tag}.${Date.now().toString(36)}@example.com`.toLowerCase();
  await client().call("POST", "/api/auth/register", {
    firstName: "Lms",
    lastName: tag,
    email,
    phone: `+92 309 ${String(Date.now()).slice(-7)}`,
    password: "Learner@2026x",
  });
  const code = sql(
    `SELECT s.student_code FROM students s JOIN users u ON u.id = s.user_id WHERE u.email='${email}'`,
  );
  return {
    email,
    code,
    sid: n(`SELECT id FROM students WHERE student_code='${code}'`),
    c: await login(email, "Learner@2026x"),
  };
}
async function paid(L, courseCode) {
  const o = (
    await mgr.call("POST", "/api/orders", {
      studentId: L.code,
      items: [{ courseId: C(courseCode) }],
    })
  ).data.order;
  const pay = await mgr.call("POST", `/api/orders/${o.id}/payments`, {
    amount: Number(o.total),
    method: "card",
  });
  const shown = (await mgr.call("GET", `/api/orders/${o.id}`)).data;
  const item = (shown?.order?.items ?? shown?.items ?? [])[0]?.id;
  await mgr.call("POST", `/api/orders/${o.id}/items/${item}/enroll`, {});
  const enr = sql(
    `SELECT enrollment_code FROM enrollments WHERE student_id=${L.sid} AND course_id=${C(courseCode)} ORDER BY id DESC LIMIT 1`,
  );
  return {
    order: o.id,
    pay,
    enr,
    id: n(`SELECT id FROM enrollments WHERE enrollment_code='${enr}'`),
  };
}
const lmsRow = (id) => {
  const s = sql(
    `SELECT CONCAT_WS('|', status, external_ref, COALESCE(lms_course_id,''), COALESCE(lms_user_id,''), attempts, COALESCE(last_error,'')) FROM lms_enrollments WHERE enrollment_id=${id}`,
  );
  return s ? s.split("|") : null;
};
const A = await learner("Alpha");
const a1 = await paid(A, "iosh-ws");
ok(a1.pay.status === 201 || a1.pay.status === 200, "payment recorded", a1.pay.status);
let row = lmsRow(a1.id);
ok(
  row?.[0] === "enrolled" && row[1] === `tst-enrollment-${a1.id}` && row[2] === "L-101",
  `TST ${a1.enr} active → LMS enrolled with reference tst-enrollment-${a1.id}`,
  row,
);
let st = await lms("/__state");
ok(
  st.users.filter((u) => u.email === A.email).length === 1 &&
    st.enrollments.filter((e) => e.externalRef === `tst-enrollment-${a1.id}`).length === 1,
  "one LMS user created, one LMS enrollment",
  { users: st.users.length, enrollments: st.enrollments.length },
);
ok(
  sql(`SELECT CONCAT(lms_status,'|',lms_user_id) FROM lms_user_map WHERE student_id=${A.sid}`) ===
    `created|${row[3]}`,
  "learner ↔ LMS user mapping stored (created)",
);
r = await A.c.call("GET", "/api/learner/courses/iosh-ws/launch");
ok(
  r.status === 200 && r.data.url === COURSES[0].url,
  "learner Start Course → the LMS course URL",
  r.data,
);
r = await A.c.call("GET", "/api/learner/courses/iosh-ws");
ok(
  r.data.course.lms.state === "ready" &&
    !("url" in r.data.course.lms) &&
    !("modulesDone" in r.data.course) &&
    Array.isArray(r.data.outline),
  "course page: ready (link only via launch), no local progress fields",
  r.data?.course?.lms,
);
const a2 = await paid(A, "first-aid");
ok(
  lmsRow(a2.id)?.[0] === "enrolled" &&
    (await lms("/__state")).users.filter((u) => u.email === A.email).length === 1,
  "second course: the same LMS user is reused (no duplicate account)",
);
r = await A.c.call("GET", "/api/learner/courses/first-aid/launch");
ok(r.status === 409, "no LMS course link → launch refused (no URL invented)", r.status);
r = await A.c.call("GET", "/api/learner/courses/first-aid");
ok(r.data.course.lms.state === "no_url", "…and the page says access is ready, sign in to the LMS");

console.log("6. Existing LMS account is linked by email, not duplicated");
const B = await learner("Bravo");
const callsBefore = (await lms("/__state")).calls.length;
await lms("/__users", { users: [{ id: "U-EXIST", username: "bravo", email: B.email }] });
const b1 = await paid(B, "nebosh-igc");
st = await lms("/__state");
ok(
  lmsRow(b1.id)?.[0] === "enrolled" &&
    lmsRow(b1.id)[3] === "U-EXIST" &&
    st.users.filter((u) => u.email === B.email).length === 1 &&
    !st.calls.slice(callsBefore).some((c) => c.method === "POST" && c.path === "/users"),
  "found by email → linked (no createUser call)",
  { calls: st.calls.slice(callsBefore).map((c) => `${c.method} ${c.path}`) },
);
ok(
  sql(`SELECT lms_status FROM lms_user_map WHERE student_id=${B.sid}`) === "linked",
  "mapping recorded as linked",
);

console.log("7. Idempotency: retries and repeated events never duplicate");
const before = (await lms("/__state")).enrollments.length;
r = await mgr.call("POST", `/api/lms/enrollments/${b1.enr}/retry`, {});
ok(
  r.status === 200 && r.data.sync.status === "enrolled",
  "retry on an enrolled counterpart: nothing to do",
);
await Promise.all([
  mgr.call("POST", `/api/lms/enrollments/${b1.enr}/retry`, {}),
  mgr.call("POST", `/api/lms/enrollments/${b1.enr}/retry`, {}),
]);
ok(
  (await lms("/__state")).enrollments.length === before &&
    n(`SELECT COUNT(*) FROM lms_enrollments WHERE enrollment_id=${b1.id}`) === 1,
  "parallel retries: still one LMS enrollment and one counterpart row",
);
ok(
  n("SELECT COUNT(*) FROM lms_enrollments GROUP BY external_ref HAVING COUNT(*) > 1") === 0,
  "external references are unique",
);

console.log("8. Pending payment → no LMS enrollment until it's confirmed");
const P = await learner("Pending");
const po = (
  await mgr.call("POST", "/api/orders", { studentId: P.code, items: [{ courseId: C("iosh-ws") }] })
).data.order;
const ref = `TXN-LMS-${Date.now().toString(36).toUpperCase()}`;
await mgr.call("POST", `/api/orders/${po.id}/payments`, {
  amount: Number(po.total),
  method: "bank_transfer",
  status: "pending",
  reference: ref,
});
const lead = (
  await ali.call("POST", "/api/sales/leads", {
    name: "Lms Prospect",
    phone: `0303${String(Date.now()).slice(-7)}`,
    email: `lms.prospect.${Date.now().toString(36)}@example.net`,
    courseId: C("iosh-ws"),
    source: "Website",
  })
).data;
const sale = (
  await ali.call("POST", `/api/sales/leads/${lead.id}/convert`, { payment: "paid", method: "cash" })
).data;
const so = sale.id ?? sale.order?.id;
const soEnr = n(
  `SELECT e.id FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id JOIN orders o ON o.id = oi.order_id WHERE o.order_number='${so}'`,
);
ok(
  sql(`SELECT status FROM enrollments WHERE id=${soEnr}`) === "pending" && lmsRow(soEnr) === null,
  "agent sale awaiting verification: TST enrollment pending, nothing sent to the LMS",
);
const sref = sql(
  `SELECT transaction_ref FROM payments WHERE order_id=(SELECT id FROM orders WHERE order_number='${so}') AND status='pending'`,
);
r = await mgr.call("POST", `/api/payments/${sref}/confirm`, {});
ok(
  r.status === 200 &&
    sql(`SELECT status FROM enrollments WHERE id=${soEnr}`) === "active" &&
    lmsRow(soEnr)?.[0] === "enrolled",
  "payment confirmed → enrollment active → LMS enrolled",
  lmsRow(soEnr),
);

console.log("9. LMS failure: payment and enrollment stay; staff see it; retry fixes it");
const F = await learner("Fail");
await lms("/__fail", { op: "enroll", times: 1, status: 500 });
const ledgerBefore = n("SELECT COUNT(*) FROM payments");
const f1 = await paid(F, "iosh-ws");
ok(f1.pay.status === 201 || f1.pay.status === 200, "payment still recorded", f1.pay.status);
ok(
  sql(`SELECT status FROM enrollments WHERE id=${f1.id}`) === "active" &&
    n("SELECT COUNT(*) FROM payments") === ledgerBefore + 1,
  "TST enrollment active, payment kept",
);
row = lmsRow(f1.id);
ok(
  row?.[0] === "failed" && /HTTP 500/.test(row[5]) && !row[5].includes(KEY),
  "counterpart failed with a safe error",
  row,
);
r = await F.c.call("GET", "/api/learner/courses/iosh-ws");
ok(
  r.data.course.lms.state === "unavailable" &&
    !r.data.course.lms.url &&
    !/500|HTTP/.test(r.data.course.lms.note),
  "unconfirmed LMS access is unavailable (no technical error or start URL)",
  r.data.course.lms,
);
r = await F.c.call("GET", "/api/learner/courses/iosh-ws/launch");
ok(r.status === 409, "no launch while it isn't ready", r.status);
r = await mgr.call("GET", "/api/lms/enrollments?status=problems");
ok(
  r.data.items.some((x) => x.enrollment === f1.enr && x.status === "failed") &&
    r.data.counts.failed >= 1,
  "listed under 'needs attention'",
);
r = await mgr.call("GET", `/api/enrollments/${f1.enr}`);
ok(
  r.data.lms.sync.status === "failed" && r.data.lms.enabled === true,
  "the enrollment page shows the failure",
);
r = await mgr.call("POST", `/api/lms/enrollments/${f1.enr}/retry`, {});
ok(
  r.status === 200 && r.data.sync.status === "enrolled" && r.data.sync.attempts === 2,
  "Retry → enrolled (2 attempts)",
  r.data?.sync,
);
ok(
  (await lms("/__state")).enrollments.filter((e) => e.externalRef === `tst-enrollment-${f1.id}`)
    .length === 1,
  "…exactly one LMS enrollment",
);
await sa.call("PUT", "/api/lms/settings", {
  provider: "mock",
  baseUrl: "http://127.0.0.1:8009",
  enabled: true,
});
const G = await learner("Down");
const g1 = await paid(G, "iosh-ws");
ok(
  (g1.pay.status === 201 || g1.pay.status === 200) &&
    lmsRow(g1.id)?.[0] === "failed" &&
    /could not be reached/i.test(lmsRow(g1.id)[5]),
  "LMS unreachable: payment OK, counterpart failed",
  lmsRow(g1.id),
);
await sa.call("PUT", "/api/lms/settings", { provider: "mock", baseUrl: LMS, enabled: true });
r = await mgr.call("POST", `/api/lms/enrollments/${g1.enr}/retry`, {});
ok(r.data.sync.status === "enrolled", "back online → retry enrolls");

console.log("9b. Only a confirmed LMS answer counts; unconfirmed outcomes never duplicate");
const lmsCount = async (id) =>
  (await lms("/__state")).enrollments.filter((e) => e.externalRef === `tst-enrollment-${id}`)
    .length;
const H = await learner("NoConfirm");
await lms("/__fail", { op: "enroll", times: 1, status: 200, noConfirm: true });
const h1 = await paid(H, "iosh-ws");
ok(
  lmsRow(h1.id)?.[0] === "failed" && /did not confirm/.test(lmsRow(h1.id)[5]),
  "LMS answer without an enrollment → NOT enrolled (failed)",
  lmsRow(h1.id),
);
r = await H.c.call("GET", "/api/learner/courses/iosh-ws");
ok(
  r.data.course.lms.state === "unavailable" && !r.data.course.lms.url,
  "learner is not told the course is ready",
  r.data.course.lms,
);
r = await mgr.call("POST", `/api/lms/enrollments/${h1.enr}/retry`, {});
ok(
  r.data.sync.status === "enrolled" && (await lmsCount(h1.id)) === 1,
  "retry → enrolled once",
  r.data?.sync,
);
const K = await learner("Applied");
await lms("/__fail", { op: "enroll", times: 1, status: 503, apply: true });
const k1 = await paid(K, "iosh-ws");
ok(
  lmsRow(k1.id)?.[0] === "failed" &&
    /HTTP 503/.test(lmsRow(k1.id)[5]) &&
    (await lmsCount(k1.id)) === 1,
  "LMS applied it but answered 503 → TST shows failed (unconfirmed), LMS has 1",
  lmsRow(k1.id),
);
r = await mgr.call("POST", `/api/lms/enrollments/${k1.enr}/retry`, {});
ok(
  r.data.sync.status === "enrolled" && (await lmsCount(k1.id)) === 1,
  "retry finds it by lookup → enrolled, still exactly 1 LMS enrollment",
  r.data?.sync,
);
// "unknown" arises only with adapters that have no lookup; the mock has one, so set the state directly.
sql(
  `UPDATE lms_enrollments SET status = 'unknown', last_error = 'Outcome unknown.' WHERE enrollment_id = ${h1.id}`,
);
r = await mgr.call("GET", "/api/lms/enrollments?status=unknown");
ok(
  r.status === 200 &&
    r.data.items.some((x) => x.enrollment === h1.enr && x.status === "unknown") &&
    r.data.counts.problems >= 1,
  "'needs verification' filter lists it as a problem",
);
r = await mgr.call("POST", "/api/lms/enrollments/sync", {});
ok(lmsRow(h1.id)?.[0] === "unknown", "Sync all never resends an unknown enrollment", lmsRow(h1.id));
r = await mgr.call("POST", `/api/lms/enrollments/${h1.enr}/retry`, {});
ok(
  r.status === 409 &&
    r.json?.code === "lms_verification_required" &&
    lmsRow(h1.id)?.[0] === "unknown",
  "Retry without confirmation → 409, nothing sent",
  r.json?.code,
);
r = await mgr.call("POST", `/api/lms/enrollments/${h1.enr}/retry`, { confirm: true });
ok(
  r.status === 200 && r.data.sync.status === "enrolled" && (await lmsCount(h1.id)) === 1,
  "confirmed retry → lookup finds it, no duplicate",
  r.data?.sync,
);
ok(
  n(
    `SELECT COUNT(*) FROM user_activity_logs WHERE action = 'lms.enrollment_retried' AND target_id = ${h1.id} AND metadata LIKE '%"verifiedNotEnrolled":true%'`,
  ) === 1,
  "the staff confirmation is in the activity log",
);

console.log("10. Unmapped courses, suspension, bulk sync");
const U = await learner("Unmapped");
const u1 = await paid(U, "fire-safety");
ok(
  lmsRow(u1.id)?.[0] === "not_mapped",
  "course without a mapping → 'not mapped' (visible to staff)",
);
r = await mgr.call("PUT", "/api/lms/courses/fire-safety/mapping", { lmsCourseId: "L-404" });
ok(r.status === 200, "fire-safety mapped → L-404", r.json?.message);
r = await mgr.call("POST", `/api/lms/enrollments/${u1.enr}/retry`, {});
ok(
  r.status === 200 && r.data.sync.status === "enrolled",
  "mapped, retried → enrolled",
  r.data?.sync,
);
r = await mgr.call("POST", `/api/enrollments/${a1.enr}/suspend`, { reason: "Fee query" });
ok(
  r.status === 200 &&
    lmsRow(a1.id)?.[0] === "unenrolled" &&
    (await lms("/__state")).enrollments.find((e) => e.externalRef === `tst-enrollment-${a1.id}`)
      ?.status === "removed",
  "suspended in TST → removed from the LMS",
);
r = await A.c.call("GET", "/api/learner/courses/iosh-ws/launch");
ok(r.status === 409, "suspended learner can't launch", r.status);
await mgr.call("POST", `/api/enrollments/${a1.enr}/activate`, {});
ok(
  lmsRow(a1.id)?.[0] === "enrolled" &&
    (await lms("/__state")).enrollments.filter((e) => e.externalRef === `tst-enrollment-${a1.id}`)
      .length === 1,
  "resumed → enrolled again (same LMS enrollment, no duplicate)",
);
r = await mgr.call("DELETE", "/api/lms/courses/iosh-ws/mapping");
ok(
  r.status === 409 && r.json?.code === "lms_mapping_in_use",
  "removing a mapping with enrolled learners needs confirmation",
  r.json?.code,
);
await sa.call("PUT", "/api/lms/settings", { provider: "mock", baseUrl: LMS, enabled: false });
const Q = await learner("Queued");
const q1 = await paid(Q, "nebosh-igc");
ok(lmsRow(q1.id) === null, "integration off: nothing sent (no row)");
await sa.call("PUT", "/api/lms/settings", { provider: "mock", baseUrl: LMS, enabled: true });
r = await mgr.call("POST", "/api/lms/enrollments/sync", {});
ok(
  r.status === 200 && r.data.checked >= 1 && lmsRow(q1.id)?.[0] === "enrolled",
  "switched back on → 'sync all active enrollments' catches up",
  r.data,
);

console.log("11. Secrets and logs");
ok(
  seen.every((t) => !t.includes(KEY)),
  `the API key is in none of the ${seen.length} API responses`,
);
ok(
  n(
    `SELECT COUNT(*) FROM user_activity_logs WHERE description LIKE '%${KEY}%' OR metadata LIKE '%${KEY}%'`,
  ) === 0,
  "not in the activity log",
);
ok(
  n(`SELECT COUNT(*) FROM lms_sync_log WHERE message LIKE '%${KEY}%'`) === 0 &&
    n("SELECT COUNT(*) FROM lms_sync_log") > 10,
  "not in the LMS sync log (which records every operation)",
);
ok(
  n(`SELECT COUNT(*) FROM notifications WHERE body LIKE '%${KEY}%' OR title LIKE '%${KEY}%'`) === 0,
  "not in notifications",
);
r = await mgr.call("GET", "/api/lms/log");
ok(
  r.status === 200 &&
    r.data.total === n("SELECT COUNT(*) FROM lms_sync_log") &&
    n("SELECT COUNT(*) FROM lms_sync_log WHERE operation='enroll' AND status='failed'") >= 2 &&
    n("SELECT COUNT(*) FROM lms_sync_log WHERE operation='create_user'") >= 4 &&
    n("SELECT COUNT(*) FROM lms_sync_log WHERE operation='link_user'") === 1,
  "sync log: every enrollment, failure, user creation and link",
  r.data?.total,
);

console.log("12. Retired local progress");
ok(
  n(
    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'enrollment_module_progress'",
  ) === 0,
  "enrollment_module_progress removed by migration 017 (it was empty)",
);
r = await A.c.call("POST", "/api/learner/courses/iosh-ws/modules/1/complete", {});
ok(r.status === 404 || r.status === 405, "Mark as Studied endpoint gone", r.status);
r = await A.c.call("GET", "/api/learner/dashboard");
ok(
  r.status === 200 && !("progress" in r.data) && !("upNext" in r.data) && r.data.access.active >= 1,
  "dashboard: no local learning progress, LMS access summary instead",
  r.data?.access,
);

console.log("13. LMS operations leave the finances alone");
const l0 = ledger();
await mgr.call("POST", `/api/lms/enrollments/${b1.enr}/retry`, {});
await mgr.call("POST", "/api/lms/courses/sync", {});
await mgr.call("POST", "/api/lms/enrollments/sync", {});
await sa.call("POST", "/api/lms/test-connection", {});
ok(
  ledger() === l0,
  "orders, payments, commissions, wallets, loyalty and enrollments unchanged by LMS operations",
);

if (fake) fake.kill();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
