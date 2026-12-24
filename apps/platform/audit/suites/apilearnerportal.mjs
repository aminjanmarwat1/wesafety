for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Learner portal API checks (/api/learner/*): identity from the session only, ownership (another
// learner's course / enrollment / order / payment is invisible whatever ids are sent), dashboard,
// courses, player, enrollments, orders, certificates and transactions against the source tables,
// learner-safe activity (no staff notes, reasons, names or IPs), profile edits, and no writes on
// reads. TEST database only.
import { execFileSync } from "node:child_process";
const BASE = process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
const DB = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(DB)) throw new Error("apilearnerportal.mjs only runs against a *_test database");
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
function client() {
  const jar = {};
  return {
    jar,
    async call(method, path, body, { csrf = true } = {}) {
      const h = {
        Origin: ORIGIN,
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      };
      if (body !== undefined) h["Content-Type"] = "application/json";
      if (csrf && jar.tst_csrf && method !== "GET") h["X-CSRF-Token"] = jar.tst_csrf;
      const cookie = Object.entries(jar)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
      if (cookie) h.Cookie = cookie;
      const res = await fetch(BASE + path, {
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
const uniq = Date.now().toString(36);
let seq = 0;
const phone = () =>
  `+92 304 ${String(1000000 + ((Date.now() + ++seq * 7919) % 8999999)).slice(0, 7)}`;
const pad = (x) => String(x).padStart(6, "0");

const sa = await login("admin@tstpartner.com", "Admin@123", true);
const mgr = await login("manager@tstpartner.com", "Manager@123");
const safe = await login("partners@safetyfirst.pk", "Affiliate@123");
const mgrName = sql("SELECT full_name FROM users WHERE email='manager@tstpartner.com'");
let r;

console.log("1. Authentication, roles and CSRF");
const GETS = [
  "/api/learner/dashboard",
  "/api/learner/courses",
  "/api/learner/courses/iosh-ws",
  "/api/learner/enrollments",
  "/api/learner/orders",
  "/api/learner/certificates",
  "/api/learner/activity",
  "/api/learner/profile",
];
for (const p of GETS) {
  r = await client().call("GET", p);
  ok(r.status === 401, `anonymous → 401 on GET ${p}`, r.status);
}
for (const [who, c] of [
  ["Super Admin", sa],
  ["Admin", mgr],
  ["Affiliate", safe],
]) {
  r = await c.call("GET", "/api/learner/dashboard");
  ok(r.status === 403, `${who} → 403 (learners only)`, r.status);
}

console.log("2. Two learners, real enrollments through the existing modules");
const learners = [];
for (const name of ["Portal Alpha", "Portal Bravo"]) {
  const email = `lp.${name.split(" ")[1].toLowerCase()}.${uniq}@example.com`;
  r = await client().call("POST", "/api/auth/register", {
    firstName: name.split(" ")[0],
    lastName: name.split(" ")[1],
    email,
    phone: phone(),
    password: "Learner@2026x",
  });
  ok(r.status === 201 || r.status === 200, `${name} registers`, r.json?.message);
  const code = sql(
    `SELECT s.student_code FROM students s JOIN users u ON u.id = s.user_id WHERE u.email='${email}'`,
  );
  const sid = n(`SELECT id FROM students WHERE student_code='${code}'`);
  learners.push({ name, email, code, sid, c: await login(email, "Learner@2026x") });
}
const [A, B] = learners;
r = await A.c.call("PUT", "/api/learner/profile/photo", { photo: null }, { csrf: false });
ok(r.status === 403 || r.status === 419, "a write without the CSRF token is refused", r.status);
// Syllabus on IOSH Working Safely (staff-authored, Admin → Courses).
const CW = n("SELECT id FROM courses WHERE code='iosh-ws'");
r = await sa.call("PUT", `/api/courses/${CW}`, {
  modules: [
    { title: "Hazards at work", durationHours: 2, topicsCount: 4 },
    { title: "Risk control", durationHours: 4, topicsCount: 6 },
    { title: "Your role", durationHours: 2, topicsCount: 3 },
  ],
});
ok(r.status === 200, "staff set a 3-module syllabus on iosh-ws", r.json?.message);
const CF = n("SELECT id FROM courses WHERE code='first-aid'");
const CN = n("SELECT id FROM courses WHERE code='nebosh-igc'");

/** Order → payment (with an internal note) → enrollment from the order line → active. */
async function buy(L, courseId, note) {
  const o = (await mgr.call("POST", "/api/orders", { studentId: L.code, items: [{ courseId }] }))
    .data.order;
  await mgr.call("POST", `/api/orders/${o.id}/payments`, {
    amount: Number(o.total),
    method: "card",
    notes: note,
  });
  const shown = (await mgr.call("GET", `/api/orders/${o.id}`)).data;
  const itemId = (shown?.order?.items ?? shown?.items ?? [])[0]?.id;
  await mgr.call("POST", `/api/orders/${o.id}/items/${itemId}/enroll`, {});
  const enr = sql(
    `SELECT enrollment_code FROM enrollments WHERE student_id=${L.sid} AND course_id=${courseId} ORDER BY id DESC LIMIT 1`,
  );
  if (sql(`SELECT status FROM enrollments WHERE enrollment_code='${enr}'`) !== "active")
    await mgr.call("POST", `/api/enrollments/${enr}/activate`, {});
  return { order: o.id, enr };
}
const STAFF_NOTE = `STAFF-PAYNOTE-${uniq}`;
const ENR_NOTE = `INTERNAL-ENRNOTE-${uniq}`;
const SUSPEND_REASON = `SUSPEND-SECRET-${uniq}`;
const a1 = await buy(A, CW, STAFF_NOTE);
ok(
  /^ENR-/.test(a1.enr) &&
    sql(`SELECT status FROM enrollments WHERE enrollment_code='${a1.enr}'`) === "active",
  `A enrolled in iosh-ws (${a1.enr}, active)`,
);
const b1 = await buy(B, CN, STAFF_NOTE);
ok(/^ENR-/.test(b1.enr), `B enrolled in nebosh-igc (${b1.enr}) — a course A is not in`);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: A.code,
  courseId: CF,
  intake: "2026-11",
  status: "pending",
  notes: ENR_NOTE,
});
ok(
  r.status === 201 || r.status === 200,
  "A has a pending enrollment in first-aid (with an internal staff note)",
  r.json?.message,
);
const aPending =
  r.data?.enrollment?.id ??
  sql(`SELECT enrollment_code FROM enrollments WHERE student_id=${A.sid} AND course_id=${CF}`);
r = await mgr.call("POST", `/api/enrollments/${b1.enr}/suspend`, { reason: SUSPEND_REASON });
ok(r.status === 200, "B's enrollment suspended by staff with a private reason", r.json?.message);
r = await mgr.call("POST", `/api/enrollments/${b1.enr}/activate`, {});
ok(r.status === 200, "…and resumed", r.json?.message);
r = await mgr.call("POST", `/api/orders/${b1.order}/refund`, {
  amount: 1000,
  reason: `REFUND-REASON-${uniq}`,
});
ok(r.status === 200, "B gets a partial refund with a private reason", r.json?.message);

const checksum = () =>
  sql(`SELECT CONCAT_WS('|',
  (SELECT CONCAT(COUNT(*),'/',SUM(progress),'/',GROUP_CONCAT(status ORDER BY id)) FROM enrollments),
  (SELECT COUNT(*) FROM lms_enrollments),
  (SELECT CONCAT(COUNT(*),'/',SUM(total+amount_paid+amount_refunded)) FROM orders),
  (SELECT CONCAT(COUNT(*),'/',SUM(amount)) FROM payments),
  (SELECT CONCAT(COUNT(*),'/',COALESCE(SUM(points),0)) FROM loyalty_transactions),
  (SELECT COUNT(*) FROM notifications),
  (SELECT CONCAT_WS(',',phone,date_of_birth,gender,country,city,address,profile_photo) FROM students WHERE id=${A.sid}),
  (SELECT COUNT(*) FROM user_activity_logs WHERE action NOT LIKE 'auth.%' AND action NOT LIKE '%.exported'))`);
// Exports are audited by design (transactions.exported); sign-ins log too. Everything else must stay put.
const diff = (a, b) =>
  a
    .split("|")
    .map((x, i) =>
      x === b.split("|")[i] ? null : `#${i}: ${x.slice(-60)} → ${b.split("|")[i]?.slice(-60)}`,
    )
    .filter(Boolean);
const before = checksum();

console.log("3. Dashboard (A)");
r = await A.c.call("GET", "/api/learner/dashboard");
let d = r.data;
ok(
  r.status === 200 && d.student.studentId === A.code && d.student.name === A.name,
  "the signed-in learner's own name and student ID",
  d?.student,
);
ok(
  d.kpis.enrolled === 2 &&
    d.kpis.active === 2 &&
    d.kpis.completed === 0 &&
    !("certificates" in d.kpis),
  "KPIs from A's enrollments (1 active + 1 pending, nothing completed); no local certificate count (LMS data)",
  d.kpis,
);
ok(
  d.courses.length === 2 && d.courses.every((c) => ["iosh-ws", "first-aid"].includes(c.id)),
  "only A's courses — never B's",
  d.courses.map((c) => c.id),
);
ok(
  d.featured?.id === "iosh-ws" && d.featured.status === "active",
  "Continue Learning = the active course",
  d.featured?.id,
);
ok(
  !("upNext" in d) &&
    !("progress" in d) &&
    d.access.active === 1 &&
    d.access.unavailable === 1 &&
    d.access.ready === 0,
  "no local learning progress; LMS access summary (integration off → not set up)",
  d.access,
);
ok(
  d.featured.lms.state === "unavailable" && /isn't set up/i.test(d.featured.lms.note ?? ""),
  "featured course: online access not set up (honest)",
  d.featured.lms,
);
ok(
  Array.isArray(d.activity) && d.activity.length <= 5,
  "recent activity (≤ 5)",
  d.activity?.length,
);
ok(!("nextModules" in d.featured) && !("modulesDone" in d.featured), "no progress / helper fields");

console.log("4. Ownership: forged ids and query parameters change nothing");
const forged = await A.c.call(
  "GET",
  `/api/learner/dashboard?studentId=${B.code}&student_id=${B.sid}&user_id=${n(`SELECT user_id FROM students WHERE id=${B.sid}`)}&enrollment_id=${b1.enr}`,
);
ok(
  JSON.stringify(forged.data.courses) === JSON.stringify(d.courses) &&
    forged.data.student.studentId === A.code,
  "dashboard ignores studentId / user_id / enrollment_id in the query",
);
r = await A.c.call("GET", "/api/learner/courses/nebosh-igc");
ok(
  r.status === 404,
  "A opening B's course (nebosh-igc) → 404, same as a course that doesn't exist",
  r.status,
);
r = await A.c.call("GET", "/api/learner/courses/no-such-course");
ok(r.status === 404, "unknown course → 404", r.status);
r = await A.c.call("GET", `/api/learner/courses/${encodeURIComponent("iosh-ws' OR '1'='1")}`);
ok(r.status === 404, "malformed course code → 404 (never reaches SQL as text)", r.status);
r = await A.c.call("GET", "/api/learner/courses/nebosh-igc/launch");
ok(r.status === 404, "A launching B's course → 404", r.status);
r = await A.c.call("POST", "/api/learner/courses/iosh-ws/modules/1/complete", {});
ok(r.status === 404 || r.status === 405, "the retired Mark as Studied endpoint is gone", r.status);
r = await B.c.call("GET", "/api/learner/courses");
ok(
  r.status === 200 && r.data.length === 1 && r.data[0].id === "nebosh-igc",
  "B sees only their own course",
  r.data?.map((c) => c.id),
);
const afterStudy = checksum(); // reads below must change nothing

console.log("5. Courses and player");
r = await A.c.call("GET", "/api/learner/courses");
const ws = r.data.find((c) => c.id === "iosh-ws");
const fa = r.data.find((c) => c.id === "first-aid");
ok(
  ws.enrollmentId === a1.enr &&
    ws.status === "active" &&
    ws.access === "open" &&
    ws.accessNote === null &&
    ws.modules === 3 &&
    ws.lms.state === "unavailable",
  "active course: open, 3-module outline, LMS not set up",
  ws,
);
// Reviewed change (12 October): staff-recorded enrollments.progress is not LMS learning progress, so the
// learner API no longer serves it as progress.
ok(!("progress" in ws), "no staff-recorded percentage presented to the learner as progress", ws);
ok(
  fa.status === "pending" &&
    fa.access === "locked" &&
    /pending/i.test(fa.accessNote) &&
    fa.modules === 0,
  "pending course: locked with a learner-facing note",
  fa,
);
ok(
  JSON.stringify(ws.certificate) === JSON.stringify({ offered: true }),
  "certificate: only whether the course offers one — issuance and numbers are LMS data",
  ws.certificate,
);
const LEAK = [
  "student_id",
  "order_item_id",
  "notes",
  "cancel_reason",
  "updated_by",
  "created_by",
  "instructor_id",
];
ok(
  r.data.every((c) => LEAK.every((k) => !(k in c))),
  "no internal columns on course cards",
);
r = await A.c.call("GET", "/api/learner/courses/iosh-ws");
let p = r.data;
ok(
  r.status === 200 &&
    p.outline.length === 3 &&
    p.outline.every((m) => !("state" in m) && !("completedAt" in m)),
  "course page: the catalogue outline, with no progress",
  p?.outline,
);
ok(
  p.outline[1].title === "Risk control" && p.outline[1].hours === 4 && p.outline[1].topics === 6,
  "outline titles, hours and topics are the staff syllabus",
);
ok(
  typeof p.about.description === "string" && "level" in p.about && "deliveryMode" in p.about,
  "course information from the course record",
);
r = await A.c.call("GET", "/api/learner/courses/first-aid");
ok(
  r.status === 200 &&
    r.data.outline.length === 0 &&
    r.data.course.access === "locked" &&
    r.data.course.lms.state === "locked",
  "pending course without an outline: locked, no invented content",
  r.data?.course?.lms,
);
r = await A.c.call("GET", "/api/learner/courses/first-aid/launch");
ok(
  r.status === 409 && /pending/i.test(r.json?.message ?? ""),
  "launching a pending course → 409 with the learner-facing note",
  r.json?.message,
);
r = await A.c.call("GET", "/api/learner/courses/iosh-ws/launch");
ok(r.status === 409, "no LMS set up → no launch link (nothing invented)", r.status);

console.log("6. Enrollments");
r = await A.c.call("GET", "/api/learner/enrollments");
ok(
  r.status === 200 &&
    r.data.length === n(`SELECT COUNT(*) FROM enrollments WHERE student_id=${A.sid}`) &&
    r.data.every((e) => /^ENR-/.test(e.id)),
  "one row per own enrollment (ENR- codes)",
  r.data?.map((e) => e.id),
);
const ew = r.data.find((e) => e.id === a1.enr);
const ep = r.data.find((e) => e.id === aPending);
ok(
  ew.order?.id === a1.order &&
    ew.payment?.status === "paid" &&
    ew.payment.method &&
    ew.activity.some((x) => x.id === "paid"),
  "enrollment from an order shows its order and payment",
  { order: ew.order, payment: ew.payment },
);
ok(
  ep.order === null && ep.payment === null && ep.status === "pending" && ep.access === "locked",
  "a staff-created enrollment has no order / payment (nothing invented)",
  ep,
);
ok(!r.text.includes(ENR_NOTE) && !r.text.includes(STAFF_NOTE), "no staff notes in enrollments");
r = await A.c.call("GET", `/api/learner/enrollments?student=${B.code}&studentId=${B.code}`);
ok(
  r.data.every((e) => e.id !== b1.enr),
  "B's enrollment never appears, whatever the query says",
);

console.log("7. Orders");
r = await A.c.call("GET", "/api/learner/orders");
ok(
  r.status === 200 &&
    r.data.length === n(`SELECT COUNT(*) FROM orders WHERE student_id=${A.sid}`) &&
    r.data[0].id === a1.order,
  "A's own orders only",
  r.data?.map((o) => o.id),
);
const ao = r.data[0];
ok(
  ao.status === "paid" &&
    ao.total === Number(sql(`SELECT total FROM orders WHERE order_number='${a1.order}'`)) &&
    ao.paid === ao.total &&
    ao.courseId === "iosh-ws" &&
    ao.enrollmentId === a1.enr,
  "order totals and links from the order record",
  ao,
);
ok(
  /^PMT-|^TXN-|.+/.test(ao.transaction.id ?? "") && !r.text.includes(STAFF_NOTE),
  "payment reference shown, internal payment note never",
);
r = await B.c.call("GET", "/api/learner/orders");
const bo = r.data[0];
ok(
  bo.id === b1.order &&
    bo.refunded === 1000 &&
    /part of this payment was refunded/i.test(bo.note ?? "") &&
    !r.text.includes(`REFUND-REASON-${uniq}`),
  "B's refund: learner wording, not the staff reason",
  bo,
);

console.log("8. Certificates");
r = await A.c.call("GET", "/api/learner/certificates");
ok(
  r.status === 503 && r.json?.code === "lms_certificates_unavailable" && r.data === undefined,
  "certificate authority unavailable; local records are not provider-confirmed credentials",
  r.json,
);
// A locally recorded certificate number is not LMS issuance: it must not surface anywhere for the learner.
sql(
  `UPDATE enrollments SET certificate_code='LOCAL-ONLY-CERT-7731' WHERE enrollment_code='${a1.enr}'`,
);
for (const path of [
  "/api/learner/dashboard",
  "/api/learner/courses",
  "/api/learner/courses/iosh-ws",
  "/api/learner/enrollments",
  "/api/learner/activity",
  "/api/learner/profile",
]) {
  r = await A.c.call("GET", path);
  ok(
    r.status === 200 && !JSON.stringify(r.json).includes("LOCAL-ONLY-CERT-7731"),
    `${path} never presents a local certificate number`,
  );
}
sql(`UPDATE enrollments SET certificate_code=NULL WHERE enrollment_code='${a1.enr}'`);

console.log("9. Transactions (GET /api/transactions, learner scope)");
r = await A.c.call("GET", "/api/transactions?pageSize=100");
const aPay = n(
  `SELECT COUNT(*) FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.student_id=${A.sid}`,
);
ok(
  r.status === 200 &&
    r.data.scope === "learner" &&
    r.data.total === aPay &&
    r.data.items.every((x) => ["course_payment", "refund"].includes(x.type)),
  `A's own payments only (${aPay})`,
  { scope: r.data?.scope, total: r.data?.total },
);
r = await A.c.call(
  "GET",
  `/api/transactions?pageSize=100&user=${B.code}&studentId=${B.code}&user_id=${B.sid}`,
);
ok(r.data.total === aPay, "forged user filters don't widen the scope", r.data.total);
const bPayId = `PMT-${pad(n(`SELECT p.id FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.student_id=${B.sid} AND p.type='payment' LIMIT 1`))}`;
r = await A.c.call("GET", `/api/transactions/${bPayId}`);
ok(r.status === 404, `A opening B's payment ${bPayId} → 404`, r.status);
r = await A.c.call("GET", "/api/transactions/export?format=csv");
ok(
  r.status === 200 && !r.text.includes(B.code) && !r.text.includes(STAFF_NOTE),
  "A's export carries no other learner and no staff notes",
);

console.log("10. Activity: learner-safe wording only");
r = await A.c.call("GET", "/api/learner/activity?pageSize=50");
const acts = r.data.items;
const titles = acts.map((a) => a.title);
ok(
  r.status === 200 && r.data.total === acts.length && acts.every((a) => /^ACT-\d{6}$/.test(a.id)),
  "own activity with ACT- ids",
  r.data.total,
);
for (const t of [
  "Created your account",
  "Signed in",
  "Order placed",
  "Payment confirmed",
  "Enrolled in a course",
])
  ok(titles.includes(t), `"${t}"`, titles);
ok(!titles.includes("Course access paused"), "B's suspension is not in A's feed");
ok(
  [STAFF_NOTE, ENR_NOTE, SUSPEND_REASON, mgrName, "127.0.0.1", "::1", B.code, B.name].every(
    (s) => !r.text.includes(s),
  ),
  "no staff notes, reasons, staff names, IPs or other learners",
  r.text.slice(0, 300),
);
ok(
  acts.find((a) => a.title === "Signed in")?.detail === "Chrome on Windows",
  "sign-ins show the device only",
);
r = await B.c.call("GET", "/api/learner/activity?pageSize=50");
ok(
  r.data.items.some((a) => a.title === "Course access paused") &&
    r.data.items.some((a) => a.title === "Course access resumed") &&
    r.data.items.some((a) => a.title === "Refund issued"),
  "B sees paused / resumed / refund on their own records",
  r.data.items.map((a) => a.title),
);
ok(
  !r.text.includes(SUSPEND_REASON) &&
    !r.text.includes(`REFUND-REASON-${uniq}`) &&
    !r.text.includes(mgrName),
  "…without the staff's reasons or names",
);
const p1 = (await A.c.call("GET", "/api/learner/activity?pageSize=5&page=1")).data;
const p2 = (await A.c.call("GET", "/api/learner/activity?pageSize=5&page=2")).data;
ok(
  p1.items.length === Math.min(5, p1.total) &&
    p1.totalPages === Math.ceil(p1.total / 5) &&
    !p2.items.some((x) => p1.items.some((y) => y.id === x.id)),
  "server pagination (pages don't overlap)",
  { total: p1.total, pages: p1.totalPages },
);
r = await A.c.call("GET", "/api/learner/activity?pageSize=9999");
ok(r.data.pageSize === 20, "page size is clamped to the allowed list", r.data.pageSize);

console.log("11. No writes on reads");
for (const c of [A.c, B.c])
  for (const pth of [...GETS, "/api/transactions?pageSize=50"]) await c.call("GET", pth);
const rd = checksum();
ok(
  rd === afterStudy,
  "enrollments, progress, orders, payments, loyalty, notifications, profile and activity unchanged by every GET",
  diff(afterStudy, rd),
);

console.log("12. Profile");
r = await A.c.call("GET", "/api/learner/profile");
let pr = r.data;
ok(
  r.status === 200 &&
    pr.studentId === A.code &&
    pr.email === A.email &&
    pr.name === A.name &&
    pr.status === sql(`SELECT status FROM students WHERE id=${A.sid}`),
  "profile from the student record",
  { id: pr?.studentId, email: pr?.email },
);
ok(
  pr.summary.enrolled === 2 &&
    pr.summary.completed === 0 &&
    !("certificates" in pr.summary) &&
    !("learningHours" in pr.summary) &&
    !("certificateActivity" in pr),
  "learning summary from enrollments; no local certificate count, estimated hours or certificate activity",
  pr.summary,
);
ok(
  pr.logins.length > 0 &&
    pr.logins.every((l) => l.device && !/\d+\.\d+\.\d+\.\d+/.test(JSON.stringify(l))),
  "sign-in history: device only, no IP",
  pr.logins[0],
);
ok(
  !("password_hash" in pr) && !r.text.includes("password_hash") && !r.text.includes(ENR_NOTE),
  "no secrets or staff notes",
);
const good = {
  phone: "+92 300 7654321",
  dateOfBirth: "1996-05-14",
  gender: "Female",
  country: "Pakistan",
  city: "Peshawar",
  address: "House 12, University Road",
};
r = await A.c.call("PUT", "/api/learner/profile", {
  ...good,
  name: "Hacker",
  email: "x@evil.test",
  studentId: B.code,
  status: "suspended",
  notes: "x",
});
ok(
  r.status === 200 && r.data.city === "Peshawar" && r.data.gender === "Female",
  "contact details saved",
  r.json?.message,
);
const row = sql(
  `SELECT CONCAT_WS('|', full_name, email, student_code, status, phone, date_of_birth, gender, city) FROM students WHERE id=${A.sid}`,
);
ok(
  row === `${A.name}|${A.email}|${A.code}|active|+92 300 7654321|1996-05-14|female|Peshawar`,
  "name, email, student ID and status can't be changed from the portal",
  row,
);
ok(
  sql(`SELECT CONCAT_WS('|', phone, city) FROM students WHERE id=${B.sid}`) !==
    "+92 300 7654321|Peshawar",
  "B's record untouched",
);
r = await A.c.call("GET", "/api/learner/activity?pageSize=5");
ok(
  r.data.items[0].title === "Updated your profile",
  "profile update in the learner's activity",
  r.data.items[0],
);
const logs = n(
  `SELECT COUNT(*) FROM user_activity_logs WHERE action='students.profile_updated' AND target_id=${A.sid}`,
);
r = await A.c.call("PUT", "/api/learner/profile", good);
ok(
  r.status === 200 &&
    n(
      `SELECT COUNT(*) FROM user_activity_logs WHERE action='students.profile_updated' AND target_id=${A.sid}`,
    ) === logs,
  "saving unchanged details logs nothing",
);
r = await A.c.call("PUT", "/api/learner/profile", {
  phone: "abc",
  dateOfBirth: "2019-01-01",
  gender: "Robot",
  country: "",
  city: "",
  address: "x".repeat(300),
});
ok(
  r.status === 422 &&
    ["phone", "dateOfBirth", "gender", "country", "city", "address"].every(
      (k) => r.json.errors?.[k],
    ),
  "invalid details → 422 with every field error",
  r.json?.errors,
);
ok(sql(`SELECT city FROM students WHERE id=${A.sid}`) === "Peshawar", "…and nothing saved");
r = await A.c.call("PUT", "/api/learner/profile", good, { csrf: false });
ok(r.status === 403 || r.status === 419, "profile update without CSRF refused", r.status);
r = await A.c.call("PUT", "/api/learner/profile/photo", {
  photo: "data:text/html;base64,PHNjcmlwdD4=",
});
ok(r.status === 422, "non-image photo → 422", r.status);
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
r = await A.c.call("PUT", "/api/learner/profile/photo", { photo: PNG });
ok(
  r.status === 200 &&
    typeof r.data.photo === "string" &&
    r.data.photo.length > 0 &&
    !r.data.photo.startsWith("data:"),
  "photo stored as a file (URL, not the data URL)",
  r.data,
);
r = await A.c.call("PUT", "/api/learner/profile/photo", { photo: null });
ok(
  r.status === 200 &&
    r.data.photo === null &&
    sql(`SELECT COALESCE(profile_photo,'') FROM students WHERE id=${A.sid}`) === "",
  "photo removed",
  r.data,
);
r = await mgr.call("PUT", "/api/learner/profile", good);
ok(r.status === 403, "staff can't use the learner profile endpoint", r.status);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
