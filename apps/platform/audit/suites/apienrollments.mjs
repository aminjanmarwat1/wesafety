for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Enrollment Management API checks. Run after a fresh seed of the TEST database.
import { execFileSync } from "node:child_process";
const BASE = process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
const DB = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(DB)) throw new Error("apienrollments.mjs only runs against a *_test database");
let pass = 0,
  fail = 0;
const ok = (cond, label, extra) => {
  if (cond) {
    pass++;
    console.log("  ✓", label);
  } else {
    fail++;
    console.log("  ✗", label, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : "");
  }
};
const sql = (q) =>
  execFileSync("C:\\xampp\\mysql\\bin\\mysql.exe", ["-uroot", DB, "-N", "-e", q]).toString().trim();

function client() {
  const jar = {};
  return {
    jar,
    async call(method, path, body, { headers = {}, csrf = true } = {}) {
      const h = { Origin: ORIGIN, ...headers };
      if (body !== undefined && !h["Content-Type"]) h["Content-Type"] = "application/json";
      if (csrf && jar.tst_csrf && method !== "GET") h["X-CSRF-Token"] = jar.tst_csrf;
      const cookie = Object.entries(jar)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
      if (cookie) h.Cookie = cookie;
      const res = await fetch(BASE + path, {
        method,
        headers: h,
        body:
          body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      });
      for (const c of res.headers.getSetCookie?.() ?? []) {
        const [kv] = c.split(";");
        const [k, v] = kv.split("=");
        jar[k] = /expires=Thu, 01 Jan 1970|Max-Age=0/i.test(c) || v === "deleted" ? "" : v;
      }
      let json = null;
      try {
        json = await res.json();
      } catch {}
      return { status: res.status, json };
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
// "Today" for the business (APP_TIMEZONE, Asia/Karachi) — the API checks picked dates against it.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
const addDays = (d, n) =>
  new Date(new Date(d + "T00:00:00Z").getTime() + n * 86400000).toISOString().slice(0, 10);

const sa = await login("admin@tstpartner.com", "Admin@123", true);
let r;

console.log("Authentication / authorization");
r = await client().call("GET", "/api/enrollments");
ok(r.status === 401, "anonymous → 401");
const student = await login("student@example.com", "Student@123");
r = await student.call("GET", "/api/enrollments");
ok(r.status === 403, "student role → 403");
const affiliate = await login("affiliate@tstpartner.com", "Affiliate@123");
r = await affiliate.call("GET", "/api/enrollments");
ok(r.status === 403, "affiliate → 403");
const sales = await login("sales@example.com", "Sales@123");
r = await sales.call("GET", "/api/enrollments");
ok(r.status === 200, "sales agent with enrollments.view → 200");
const mgr = await login("manager@tstpartner.com", "Manager@123");
r = await mgr.call("GET", "/api/enrollments");
ok(r.status === 200, "admin/manager → 200");
r = await sa.call("POST", "/api/enrollments", { studentId: "x" }, { csrf: false });
ok(r.status === 419 && r.json?.code === "csrf_mismatch", "write without CSRF → 419");

console.log("Permissions in the database");
const perms = sql(
  "SELECT GROUP_CONCAT(name ORDER BY name) FROM permissions WHERE name LIKE 'enrollments.%'",
);
ok(
  perms ===
    "enrollments.cancel,enrollments.complete,enrollments.create,enrollments.delete,enrollments.edit,enrollments.view",
  "six enrollment permissions, no duplicates",
  perms,
);
const adminPerms = sql(
  "SELECT GROUP_CONCAT(p.name ORDER BY p.name) FROM role_permissions rp JOIN roles ro ON ro.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id WHERE ro.slug = 'admin' AND p.name LIKE 'enrollments.%'",
);
ok(
  adminPerms ===
    "enrollments.cancel,enrollments.complete,enrollments.create,enrollments.edit,enrollments.view",
  "admin defaults",
  adminPerms,
);

console.log("List, search, filters, sort, pagination");
const total = Number(sql("SELECT COUNT(*) FROM enrollments"));
r = await sa.call("GET", "/api/enrollments");
ok(
  r.status === 200 && r.json.success && r.json.message === "Enrollments retrieved successfully.",
  "standard response format",
);
let d = r.json.data;
ok(
  d.pagination.total === total &&
    d.items.length === 10 &&
    d.pagination.totalPages === Math.ceil(total / 10),
  `first page of ${total}`,
  d.pagination,
);
const st = d.stats;
ok(
  st.total === total &&
    st.active === Number(sql("SELECT COUNT(*) FROM enrollments WHERE status='active'")) &&
    st.completed === Number(sql("SELECT COUNT(*) FROM enrollments WHERE status='completed'")) &&
    st.cancelled === Number(sql("SELECT COUNT(*) FROM enrollments WHERE status='cancelled'")),
  "stats match MySQL",
  st,
);
const row = d.items[0];
ok(
  /^ENR-\d{6}$/.test(row.id) &&
    row.uuid.length === 36 &&
    row.studentId.startsWith("STU-") &&
    typeof row.courseId === "number" &&
    row.courseCode &&
    row.intakeLabel &&
    row.sourceLabel,
  "row shape",
  row,
);
ok(!("student_id" in row) && !("created_by" in row), "no raw columns");
const enrolledDates = d.items.map((i) => i.enrolledAt);
ok(
  enrolledDates.every((x, i) => i === 0 || enrolledDates[i - 1] >= x),
  "default sort: newest enrollment first",
);

const someStudent = sql(
  "SELECT CONCAT(s.student_code,'|',s.full_name,'|',s.email) FROM enrollments e JOIN students s ON s.id=e.student_id ORDER BY e.id LIMIT 1",
).split("|");
for (const [label, term] of [
  ["learner number", someStudent[0]],
  ["name", someStudent[1].split(" ")[0]],
  ["email", someStudent[2]],
]) {
  r = await sa.call("GET", `/api/enrollments?q=${encodeURIComponent(term)}&per_page=100`);
  ok(
    r.json.data.items.length > 0 && r.json.data.items.some((i) => i.studentId === someStudent[0]),
    `search by student ${label}`,
  );
}
r = await sa.call("GET", "/api/enrollments?q=ENR-000001");
ok(
  r.json.data.items.length === 1 && r.json.data.items[0].id === "ENR-000001",
  "search by enrollment number",
);
r = await sa.call("GET", "/api/enrollments?q=nebosh-igc&per_page=100");
ok(
  r.json.data.items.length ===
    Number(
      sql(
        "SELECT COUNT(*) FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE c.code LIKE '%nebosh-igc%'",
      ),
    ) && r.json.data.items.every((i) => i.courseCode === "nebosh-igc"),
  "search by course code",
);
r = await sa.call("GET", "/api/enrollments?q=IOSH%20Managing&per_page=100");
ok(
  r.json.data.items.length > 0 &&
    r.json.data.items.every((i) => i.courseTitle === "IOSH Managing Safely"),
  "search by course title",
);
r = await sa.call("GET", "/api/enrollments?q=%25");
ok(r.json.data.items.length === 0, "LIKE wildcard escaped");
r = await sa.call("GET", `/api/enrollments?student=${someStudent[0]}&per_page=100`);
ok(
  r.json.data.items.length ===
    Number(
      sql(
        `SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id=e.student_id WHERE s.student_code='${someStudent[0]}'`,
      ),
    ),
  "student filter",
);
const igcId = sql("SELECT id FROM courses WHERE code='nebosh-igc'");
r = await sa.call("GET", `/api/enrollments?course=${igcId}&per_page=100`);
const igcCount = Number(sql(`SELECT COUNT(*) FROM enrollments WHERE course_id=${igcId}`));
ok(
  r.json.data.items.length === igcCount &&
    r.json.data.items.every((i) => i.courseId === Number(igcId)),
  "course filter (id)",
);
r = await sa.call("GET", "/api/enrollments?course=nebosh-igc&per_page=100");
ok(r.json.data.items.length === igcCount, "course filter (code)");
r = await sa.call("GET", "/api/enrollments?status=completed&per_page=100");
ok(
  r.json.data.items.length === st.completed &&
    r.json.data.items.every((i) => i.status === "completed" && i.progress === 100 && i.completedAt),
  "status filter",
);
r = await sa.call("GET", "/api/enrollments?intake=2026-09&per_page=100");
ok(
  r.json.data.items.length ===
    Number(sql("SELECT COUNT(*) FROM enrollments WHERE intake='2026-09'")) &&
    r.json.data.items.every((i) => i.intake === "2026-09"),
  "intake filter",
);
r = await sa.call("GET", "/api/enrollments?source=affiliate&per_page=100");
ok(
  r.json.data.items.length ===
    Number(sql("SELECT COUNT(*) FROM enrollments WHERE source='affiliate'")),
  "source filter",
);
r = await sa.call("GET", "/api/enrollments?completion=not_completed&per_page=100");
ok(r.json.data.pagination.total === total - st.completed, "completion filter");
const from = sql("SELECT DATE(MIN(enrolled_at) + INTERVAL 100 DAY) FROM enrollments");
r = await sa.call("GET", `/api/enrollments?enrolled_from=${from}&per_page=100`);
ok(
  r.json.data.pagination.total ===
    Number(sql(`SELECT COUNT(*) FROM enrollments WHERE enrolled_at >= '${from} 00:00:00'`)),
  "enrollment date from",
);
r = await sa.call("GET", `/api/enrollments?enrolled_to=${from}&per_page=100`);
ok(
  r.json.data.pagination.total ===
    Number(sql(`SELECT COUNT(*) FROM enrollments WHERE enrolled_at <= '${from} 23:59:59'`)),
  "enrollment date to",
);
r = await sa.call("GET", "/api/enrollments?status=active&progress_min=76&per_page=100");
ok(
  r.json.data.items.every((i) => i.progress >= 76 && i.status === "active") &&
    r.json.data.items.length ===
      Number(sql("SELECT COUNT(*) FROM enrollments WHERE status='active' AND progress>=76")),
  "progress range",
);
r = await sa.call("GET", "/api/enrollments?sort=progress&dir=desc&per_page=100");
const prog = r.json.data.items.map((i) => i.progress);
ok(
  prog.every((p, i) => i === 0 || prog[i - 1] >= p),
  "sort by progress desc",
);
r = await sa.call("GET", "/api/enrollments?sort=student&dir=asc&per_page=100");
const names = r.json.data.items.map((i) => i.studentName);
ok(
  names.every(
    (n, i) => i === 0 || names[i - 1].localeCompare(n, "en", { sensitivity: "base" }) <= 0,
  ),
  "sort by student asc",
);
r = await sa.call("GET", "/api/enrollments?sort=expected&dir=asc&status=active&per_page=50");
ok(
  r.status === 200 && r.json.data.items.every((i) => i.expectedCompletionAt),
  "sort by expected completion (estimated from course duration)",
);
r = await sa.call("GET", "/api/enrollments?page=2");
ok(r.json.data.pagination.page === 2 && r.json.data.items.length === 10, "page 2");
r = await sa.call("GET", "/api/enrollments?page=999&per_page=7&sort=;DROP");
ok(
  r.status === 200 &&
    r.json.data.pagination.page === r.json.data.pagination.totalPages &&
    r.json.data.pagination.perPage === 10,
  "page clamped, bad per_page/sort ignored",
);

console.log("Options");
r = await mgr.call("GET", "/api/enrollments/options");
ok(
  r.status === 200 &&
    r.json.data.courses.length === 13 &&
    r.json.data.intakes.length === 5 &&
    r.json.data.sources.length === 7 &&
    r.json.data.statuses.includes("suspended"),
  "form options",
);
r = await mgr.call(
  "GET",
  `/api/enrollments/student-options?q=${encodeURIComponent(someStudent[1].split(" ")[0])}`,
);
ok(
  r.status === 200 &&
    r.json.data.length > 0 &&
    r.json.data.length <= 20 &&
    Array.isArray(r.json.data[0].currentCourseIds),
  "student search for the picker",
);

console.log("Details");
r = await sa.call("GET", "/api/enrollments/ENR-000001");
ok(
  r.status === 200 && r.json.message === "Enrollment retrieved successfully.",
  "GET /api/enrollments/{id}",
);
const det = r.json.data;
ok(
  det.student.id.startsWith("STU-") &&
    det.student.email &&
    "phone" in det.student &&
    det.course.code &&
    det.course.status &&
    "durationValue" in det.course,
  "student + course details",
  { s: det.student, c: det.course },
);
ok(
  det.enrollment.id === "ENR-000001" &&
    "startedAt" in det.enrollment &&
    "expectedCompletionAt" in det.enrollment &&
    "notes" in det.enrollment &&
    /^ORD-\d+$/.test(det.enrollment.order?.number ?? "") &&
    det.enrollment.order.paymentStatus !== undefined,
  "enrollment fields + its order reference",
  det.enrollment.order,
);
ok(
  Array.isArray(det.timeline) &&
    det.timeline.some((t) => t.kind === "enrolled") &&
    Array.isArray(det.activity),
  "timeline + activity",
);
r = await sa.call("GET", `/api/enrollments/${det.enrollment.uuid}`);
ok(r.status === 200 && r.json.data.enrollment.id === "ENR-000001", "lookup by UUID");
r = await sa.call("GET", "/api/enrollments/ENR-999999");
ok(r.status === 404 && r.json.message === "Enrollment not found.", "unknown → 404");
r = await sa.call("GET", "/api/enrollments/1%20OR%201=1");
ok(r.status === 404, "malformed id → 404");

console.log("Create — validation");
r = await mgr.call("POST", "/api/enrollments", {});
ok(
  r.status === 422 &&
    r.json.message === "Validation failed." &&
    r.json.errors.studentId &&
    r.json.errors.courseId &&
    r.json.errors.intake,
  "required fields",
  r.json.errors,
);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: "STU-00000",
  courseId: 999999,
  intake: "2026-11",
});
ok(
  r.status === 422 &&
    /existing student/.test(r.json.errors.studentId) &&
    /existing course/.test(r.json.errors.courseId),
  "invalid student + course",
);
const free = sql(
  `SELECT s.student_code FROM students s WHERE s.deleted_at IS NULL AND s.status='active' AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id=s.id AND e.course_id=(SELECT id FROM courses WHERE code='first-aid')) ORDER BY s.id LIMIT 1`,
);
const firstAid = Number(sql("SELECT id FROM courses WHERE code='first-aid'"));
const draft = Number(sql("SELECT id FROM courses WHERE code='iso-45001'"));
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: draft,
  intake: "2026-11",
});
ok(
  r.status === 422 && /draft and can't take new enrollments/.test(r.json.errors.courseId),
  "draft course rejected",
  r.json.errors,
);
const fireId = Number(sql("SELECT id FROM courses WHERE code='fire-safety'"));
await sa.call("POST", `/api/courses/${fireId}/deactivate`);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: fireId,
  intake: "2026-11",
});
ok(r.status === 422 && /inactive/.test(r.json.errors.courseId), "inactive course rejected");
await sa.call("POST", `/api/courses/${fireId}/archive`);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: fireId,
  intake: "2026-11",
});
ok(r.status === 422 && /archived/.test(r.json.errors.courseId), "archived course rejected");
ok(
  Number(sql(`SELECT COUNT(*) FROM enrollments WHERE course_id=${fireId}`)) > 0,
  "archiving the course kept its enrollments",
);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: firstAid,
  intake: "1999-01",
  enrolledAt: addDays(today, 3),
  startDate: "2020-01-01",
  expectedCompletionDate: "nope",
  source: "tiktok",
  instructorId: 99999,
  status: "suspended",
});
const e1 = r.json.errors ?? {};
ok(
  r.status === 422 &&
    e1.intake &&
    /future/.test(e1.enrolledAt) &&
    e1.expectedCompletionDate &&
    e1.source &&
    e1.instructorId &&
    e1.status,
  "field-level errors",
  e1,
);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: firstAid,
  intake: "2026-11",
  enrolledAt: today,
  startDate: addDays(today, -5),
});
ok(
  r.status === 422 && /before the enrollment date/.test(r.json.errors.startDate),
  "start before enrollment date rejected",
);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: firstAid,
  intake: "2026-11",
  startDate: addDays(today, 10),
  expectedCompletionDate: addDays(today, 5),
});
ok(
  r.status === 422 && /after the start date/.test(r.json.errors.expectedCompletionDate),
  "expected completion before start rejected",
);
r = await sales.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: firstAid,
  intake: "2026-11",
  status: "completed",
});
ok(r.status === 403, "recording a completion needs enrollments.complete");
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: firstAid,
  intake: "2026-11",
  orderNumber: "ORD-NOPE",
});
ok(r.status === 422 && r.json.errors.orderNumber, "unknown order reference rejected");
const suspendedStudent = sql(
  "SELECT student_code FROM students WHERE status='suspended' AND deleted_at IS NULL LIMIT 1",
);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: suspendedStudent,
  courseId: firstAid,
  intake: "2026-11",
});
ok(
  r.status === 422 && /suspended/.test(r.json.errors.studentId),
  "suspended student can't be enrolled",
);

console.log("Create — success + duplicate protection");
const mgrId = sql("SELECT id FROM users WHERE email='manager@tstpartner.com'");
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: firstAid,
  intake: "2026-11",
  notes: "Corporate sponsored",
  source: "sales",
});
ok(r.status === 201 && r.json.message === "Enrollment created.", "created", r.json);
const created = r.json.data.enrollment;
ok(
  created.status === "active" &&
    created.progress === 0 &&
    created.source === "sales" &&
    created.notes === "Corporate sponsored" &&
    created.instructorId ===
      Number(sql(`SELECT instructor_id FROM courses WHERE id=${firstAid}`)) &&
    created.startedAt &&
    created.expectedCompletionEstimated === true,
  "defaults: active, trainer from course, start = today, estimated end",
  created,
);
ok(
  sql(
    `SELECT CONCAT_WS('|', LENGTH(uuid), created_by, updated_by, source, intake) FROM enrollments WHERE enrollment_code='${created.id}'`,
  ) === `36|${mgrId}|${mgrId}|sales|2026-11`,
  "stored in MySQL with UUID + audit columns",
);
ok(
  sql(
    `SELECT COUNT(*) FROM user_activity_logs WHERE action='enrollments.created' AND target_type='enrollment' AND target_id=(SELECT id FROM enrollments WHERE enrollment_code='${created.id}') AND user_id=${mgrId}`,
  ) === "1",
  "enrollment created logged (actor + target)",
);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: firstAid,
  intake: "2027-01",
});
ok(
  r.status === 422 &&
    /Already enrolled in First Aid at Work \(Level 3\) \(ENR-\d+ is active\)/.test(
      r.json.errors.courseId,
    ),
  "duplicate current enrollment rejected",
  r.json.errors,
);
ok(
  Number(
    sql(
      `SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id=e.student_id WHERE s.student_code='${free}' AND e.course_id=${firstAid}`,
    ),
  ) === 1,
  "no duplicate row created",
);
r = await sa.call("POST", "/api/enrollments", {
  studentId: free,
  courseCode: "iosh-ws",
  intake: "2026-10",
  status: "pending",
  enrolledAt: addDays(today, -20),
});
ok(
  r.status === 201 &&
    r.json.data.enrollment.status === "pending" &&
    r.json.data.enrollment.startedAt === null &&
    r.json.data.enrollment.enrolledAt.startsWith(addDays(today, -20)),
  "pending enrollment by course code, past date, no start yet",
  r.json.data?.enrollment,
);
const pending = r.json.data.enrollment;
r = await sa.call("POST", "/api/enrollments", {
  studentId: free,
  courseCode: "iso-14001",
  intake: "2026-09",
  status: "completed",
  enrolledAt: addDays(today, -90),
  completedAt: addDays(today, -2),
});
ok(
  r.status === 201 &&
    r.json.data.enrollment.status === "completed" &&
    r.json.data.enrollment.progress === 100 &&
    r.json.data.enrollment.completedAt.startsWith(addDays(today, -2)) &&
    r.json.data.enrollment.certificate.code === null,
  "record a past completion (no certificate generated)",
  r.json.data?.enrollment,
);
const pastDone = r.json.data.enrollment;
ok(
  pastDone.certificate.status === "eligible" || pastDone.certificate.status === "none",
  "certificate status reported, not invented",
  pastDone.certificate,
);

console.log("Order reference (existing orders only)");
const freeId = sql(`SELECT id FROM students WHERE student_code='${free}'`);
const pyId = sql("SELECT id FROM courses WHERE code='python-ds'");
sql(
  `INSERT INTO orders (uuid, order_number, student_id, subtotal, total, status, payment_status, amount_paid, placed_at) VALUES (UUID(), 'ORD-T-1001', ${freeId}, 78000, 78000, 'confirmed', 'paid', 78000, UTC_TIMESTAMP())`,
);
const ordId = sql("SELECT id FROM orders WHERE order_number='ORD-T-1001'");
sql(
  `INSERT INTO order_items (order_id, course_id, unit_price, total) VALUES (${ordId}, ${pyId}, 78000, 78000)`,
);
sql(
  `INSERT INTO payments (order_id, transaction_ref, method, amount, status, paid_at) VALUES (${ordId}, 'TX-T-1001', 'jazzcash', 78000, 'paid', UTC_TIMESTAMP())`,
);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseId: Number(pyId),
  intake: "2026-11",
  orderNumber: "ORD-T-1001",
  source: "order",
});
ok(
  r.status === 201 &&
    r.json.data.enrollment.order?.number === "ORD-T-1001" &&
    r.json.data.enrollment.order.paymentStatus === "paid" &&
    r.json.data.timeline.some((t) => t.kind === "payment"),
  "linked to an existing order; payment status shown",
  r.json.data?.enrollment?.order,
);
const withOrder = r.json.data.enrollment;
r = await mgr.call("PUT", `/api/enrollments/${withOrder.id}`, { orderNumber: "ORD-OTHER" });
ok(r.status === 422 && r.json.errors.orderNumber, "order reference can't be changed");

console.log("Update");
r = await mgr.call("PUT", `/api/enrollments/${created.id}`, {
  startDate: today,
  expectedCompletionDate: addDays(today, 60),
  intake: "2027-01",
  instructorId: Number(
    sql("SELECT id FROM course_instructors WHERE email='javed.iqbal@tstpartner.com'"),
  ),
  notes: "Moved to January",
  progress: 35,
});
ok(r.status === 200 && r.json.message === "Enrollment updated.", "update", r.json);
const upd = r.json.data.enrollment;
ok(
  upd.intake === "2027-01" &&
    upd.notes === "Moved to January" &&
    upd.progress === 35 &&
    upd.expectedCompletionAt.startsWith(addDays(today, 60)) &&
    upd.expectedCompletionEstimated === false &&
    upd.instructorName === "Capt. (R) Javed Iqbal",
  "fields saved",
  upd,
);
ok(
  sql(
    `SELECT COUNT(*) FROM user_activity_logs WHERE action='enrollments.updated' AND target_id=(SELECT id FROM enrollments WHERE enrollment_code='${created.id}')`,
  ) === "1",
  "update logged",
);
ok(
  sql(
    `SELECT metadata FROM user_activity_logs WHERE action='enrollments.progress_updated' AND target_id=(SELECT id FROM enrollments WHERE enrollment_code='${created.id}')`,
  ).includes('"to":35'),
  "progress update logged separately",
);
const logCount = sql("SELECT COUNT(*) FROM user_activity_logs WHERE module='enrollments'");
r = await mgr.call("PUT", `/api/enrollments/${created.id}`, {
  notes: "Moved to January",
  progress: 35,
});
ok(
  r.status === 200 &&
    sql("SELECT COUNT(*) FROM user_activity_logs WHERE module='enrollments'") === logCount,
  "no-op update not logged",
);
r = await mgr.call("PUT", `/api/enrollments/${created.id}`, {
  studentId: "STU-10001",
  courseId: 1,
  uuid: "x",
});
ok(
  r.status === 422 &&
    /can't be changed/.test(r.json.errors.studentId) &&
    r.json.errors.courseId &&
    r.json.errors.uuid,
  "student / course / UUID protected",
  r.json.errors,
);
r = await mgr.call("PUT", `/api/enrollments/${created.id}`, { progress: 101 });
ok(r.status === 422 && r.json.errors.progress, "progress above 100 rejected");
r = await mgr.call("PUT", `/api/enrollments/${created.id}`, { progress: -1 });
ok(r.status === 422 && r.json.errors.progress, "negative progress rejected");
r = await mgr.call("PUT", `/api/enrollments/${created.id}`, {
  progress: "abc",
  startDate: "2026-02-30",
});
ok(
  r.status === 422 && r.json.errors.progress && r.json.errors.startDate,
  "wrong types / impossible dates rejected",
);
r = await sales.call("PUT", `/api/enrollments/${created.id}`, { progress: 50 });
ok(r.status === 403, "edit needs enrollments.edit");

console.log("Lifecycle");
r = await mgr.call("POST", `/api/enrollments/${pending.id}/suspend`);
ok(
  r.status === 422 && /Only active enrollments can be suspended/.test(r.json.message),
  "pending → suspended rejected",
  r.json,
);
r = await mgr.call("POST", `/api/enrollments/${pending.id}/complete`);
ok(r.status === 422 && /Only active/.test(r.json.message), "pending → completed rejected");
r = await mgr.call("POST", `/api/enrollments/${pending.id}/activate`);
ok(
  r.status === 200 &&
    r.json.data.enrollment.status === "active" &&
    r.json.data.enrollment.startedAt,
  "pending → active (start date set)",
  r.json.data?.enrollment,
);
r = await mgr.call("POST", `/api/enrollments/${pending.id}/activate`);
ok(r.status === 422 && /already active/.test(r.json.message), "activate twice rejected");
r = await mgr.call("POST", `/api/enrollments/${created.id}/suspend`, { reason: "Medical leave" });
ok(
  r.status === 200 &&
    r.json.data.enrollment.status === "suspended" &&
    r.json.data.enrollment.suspendedAt,
  "active → suspended",
);
r = await mgr.call("POST", `/api/enrollments/${created.id}/complete`);
ok(r.status === 422 && /Only active/.test(r.json.message), "suspended → completed rejected");
r = await mgr.call("PUT", `/api/enrollments/${created.id}`, { progress: 40 });
ok(
  r.status === 200 && r.json.data.enrollment.progress === 40,
  "progress can still be recorded while suspended",
);
r = await mgr.call("POST", `/api/enrollments/${created.id}/activate`);
ok(
  r.status === 200 &&
    r.json.data.enrollment.status === "active" &&
    r.json.data.enrollment.suspendedAt === null &&
    r.json.data.timeline.some((t) => t.kind === "reactivated"),
  "suspended → active (resume)",
);
r = await mgr.call("POST", `/api/enrollments/${created.id}/complete`, {
  completedAt: addDays(today, 1),
});
ok(r.status === 422 && r.json.errors.completedAt, "future completion date rejected");
r = await mgr.call("POST", `/api/enrollments/${created.id}/complete`);
ok(
  r.status === 200 &&
    r.json.data.enrollment.status === "completed" &&
    r.json.data.enrollment.progress === 100 &&
    r.json.data.enrollment.completedAt,
  "active → completed (progress 100, date kept)",
);
ok(
  sql(`SELECT certificate_code IS NULL FROM enrollments WHERE enrollment_code='${created.id}'`) ===
    "1",
  "no fake certificate generated",
);
r = await mgr.call("POST", `/api/enrollments/${created.id}/cancel`, { reason: "x" });
ok(
  r.status === 422 && /Completed enrollments can't be changed/.test(r.json.message),
  "completed → cancelled rejected",
);
r = await mgr.call("PUT", `/api/enrollments/${created.id}`, { progress: 50 });
ok(r.status === 422 && /completed/.test(r.json.errors.progress), "completed progress is frozen");
r = await mgr.call("POST", `/api/enrollments/${pending.id}/cancel`, {});
ok(r.status === 422 && r.json.errors.reason, "cancel needs a reason");
r = await mgr.call("POST", `/api/enrollments/${pending.id}/cancel`, {
  reason: "Requested by student",
});
ok(
  r.status === 200 &&
    r.json.data.enrollment.status === "cancelled" &&
    r.json.data.enrollment.cancelReason === "Requested by student" &&
    r.json.data.enrollment.cancelledAt,
  "active → cancelled with reason",
);
r = await mgr.call("PUT", `/api/enrollments/${pending.id}`, { progress: 10 });
ok(r.status === 422 && /cancelled/.test(r.json.errors.progress), "cancelled progress is frozen");
r = await mgr.call("POST", "/api/enrollments", {
  studentId: free,
  courseCode: "iosh-ws",
  intake: "2026-11",
});
ok(r.status === 201, "after cancelling, the student can enroll in the course again (history kept)");
const again = r.json.data.enrollment;
r = await mgr.call("POST", `/api/enrollments/${pending.id}/activate`);
ok(
  r.status === 422 && /already has a current enrollment/.test(r.json.message),
  "reactivation refused while another current enrollment exists",
);
await mgr.call("POST", `/api/enrollments/${again.id}/cancel`, { reason: "Duplicate" });
r = await mgr.call("POST", `/api/enrollments/${pending.id}/activate`);
ok(
  r.status === 200 &&
    r.json.data.enrollment.status === "active" &&
    r.json.data.enrollment.cancelReason === null,
  "cancelled → active (reactivation)",
);
r = await mgr.call("PUT", `/api/enrollments/${pending.id}`, { status: "pending" });
ok(r.status === 422 && r.json.errors.status, "can't go back to pending");
const fireEnr = sql(
  `SELECT enrollment_code FROM enrollments WHERE course_id=${fireId} AND status='cancelled' LIMIT 1`,
);
if (fireEnr) {
  r = await sa.call("POST", `/api/enrollments/${fireEnr}/activate`);
  ok(r.status === 422 && /archived/.test(r.json.message), "can't reactivate on an archived course");
}
const fireActive = sql(
  `SELECT enrollment_code FROM enrollments WHERE course_id=${fireId} AND status='active' LIMIT 1`,
);
r = await sa.call("PUT", `/api/enrollments/${fireActive}`, { progress: 60 });
ok(r.status === 200, "existing enrollments on an archived course keep working (progress)");
for (const a of [
  "enrollments.activated",
  "enrollments.suspended",
  "enrollments.completed",
  "enrollments.cancelled",
]) {
  ok(
    Number(
      sql(
        `SELECT COUNT(*) FROM user_activity_logs WHERE action='${a}' AND target_type='enrollment'`,
      ),
    ) >= 1,
    `${a} logged`,
  );
}
ok(
  sql(
    `SELECT metadata FROM user_activity_logs WHERE action='enrollments.cancelled' ORDER BY id LIMIT 1`,
  ).includes('"reason":"Requested by student"'),
  "cancellation reason in log metadata",
);

console.log("Permissions (Roles & Permissions)");
const adminRole = sql("SELECT id FROM roles WHERE slug='admin'");
sql(
  `DELETE rp FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=${adminRole} AND p.name IN ('enrollments.complete','enrollments.cancel')`,
);
const mgr2 = await login("manager@tstpartner.com", "Manager@123");
r = await mgr2.call("POST", `/api/enrollments/${pending.id}/complete`);
ok(r.status === 403, "without enrollments.complete → 403");
r = await mgr2.call("PUT", `/api/enrollments/${pending.id}`, { status: "completed" });
ok(r.status === 403, "…also through PUT");
r = await mgr2.call("POST", `/api/enrollments/${pending.id}/cancel`, { reason: "x" });
ok(r.status === 403, "without enrollments.cancel → 403");
r = await mgr2.call("POST", `/api/enrollments/${pending.id}/suspend`);
ok(r.status === 200, "suspend still allowed with enrollments.edit");
await mgr2.call("POST", `/api/enrollments/${pending.id}/activate`);
sql(
  `INSERT INTO role_permissions (role_id, permission_id) SELECT ${adminRole}, id FROM permissions WHERE name IN ('enrollments.complete','enrollments.cancel')`,
);
const support = await login("hina.malik@tstpartner.com", "Team@12345!").catch(() => null);
if (support) {
  r = await support.call("PUT", `/api/enrollments/${pending.id}`, { progress: 12 });
  ok(r.status === 200, "support (enrollments.edit) can update progress");
  r = await support.call("POST", "/api/enrollments", {
    studentId: free,
    courseCode: "fullstack",
    intake: "2026-11",
  });
  ok(r.status === 403, "support can't create enrollments");
}

console.log("Student integration");
const stu2 = sql(
  `SELECT s.student_code FROM students s WHERE s.deleted_at IS NULL AND s.status='active' AND NOT EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=s.id AND c.code='digital-marketing') ORDER BY s.id DESC LIMIT 1`,
);
r = await mgr.call("POST", `/api/students/${stu2}/enroll`, {
  courseId: "digital-marketing",
  intake: "2026-11",
});
ok(
  r.status === 200 && r.json.data.enrollments.some((e) => e.courseId === "digital-marketing"),
  "Student → Enroll still works",
  r.json,
);
const viaStudent = sql(
  `SELECT CONCAT_WS('|', e.enrollment_code, LENGTH(e.uuid), e.source) FROM enrollments e JOIN students s ON s.id=e.student_id JOIN courses c ON c.id=e.course_id WHERE s.student_code='${stu2}' AND c.code='digital-marketing'`,
).split("|");
ok(
  viaStudent[1] === "36" &&
    sql(
      `SELECT COUNT(*) FROM user_activity_logs WHERE action='enrollments.created' AND target_id=(SELECT id FROM enrollments WHERE enrollment_code='${viaStudent[0]}')`,
    ) === "1",
  "…created by the Enrollment service (UUID, enrollments.created log)",
);
r = await mgr.call("POST", `/api/students/${stu2}/enroll`, {
  courseId: "digital-marketing",
  intake: "2026-11",
});
ok(
  r.status === 422 && /Already enrolled/.test(r.json.errors.courseId),
  "…with the same duplicate protection",
);
r = await mgr.call("GET", `/api/students/${stu2}`);
ok(
  r.json.data.activity.some((a) => a.kind === "enrollment" && /Enrolled/.test(a.text)),
  "student profile activity shows the enrollment",
);
await mgr.call("POST", `/api/enrollments/${viaStudent[0]}/suspend`);
r = await mgr.call("GET", `/api/students/${stu2}`);
ok(
  r.json.data.enrollments.some((e) => e.id === viaStudent[0] && e.status === "suspended"),
  "student profile reflects enrollment status changes",
);
r = await mgr.call("GET", `/api/enrollments?student=${stu2}`);
ok(
  r.json.data.items.some((i) => i.id === viaStudent[0]),
  "Enrollments list shows it too (single source)",
);

console.log("Course integration");
r = await sa.call("GET", `/api/courses/${firstAid}`);
ok(
  r.json.data.stats.totalEnrollments ===
    Number(sql(`SELECT COUNT(*) FROM enrollments WHERE course_id=${firstAid}`)),
  "course details count the new enrollments",
);

console.log("Safety");
ok(
  !sql("SELECT GROUP_CONCAT(metadata) FROM user_activity_logs WHERE module='enrollments'").match(
    /password|hash|token/i,
  ),
  "enrollment logs carry no sensitive data",
);
r = await sa.call("PUT", `/api/enrollments/${created.id}`, "{bad json");
ok(
  r.status === 400 && !/SQLSTATE|PDO|\.php/.test(JSON.stringify(r.json)),
  "malformed JSON → clean 400",
);
r = await sa.call("POST", "/api/enrollments", {
  studentId: ["x"],
  courseId: { a: 1 },
  intake: ["y"],
  notes: { $gt: "" },
});
ok(
  r.status === 422 && !/SQLSTATE|PDO/.test(JSON.stringify(r.json)),
  "wrong types → 422, no DB errors",
  r.json,
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
