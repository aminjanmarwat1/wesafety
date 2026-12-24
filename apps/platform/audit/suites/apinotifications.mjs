for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Notifications API checks (generation from real business events, ownership, read state,
// pagination, idempotency, preferences, financial safety). TEST database only.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const BASE = process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
const DB = process.env.TEST_DB ?? "tst_partner_platform_test";
const ROOT = "C:\\xampp\\htdocs\\nexus-tst-loyalty-main";
if (!/_test$/.test(DB)) throw new Error("apinotifications.mjs only runs against a *_test database");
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
const php = (args) => {
  try {
    return execFileSync("C:\\xampp\\php\\php.exe", args, {
      cwd: ROOT,
      env: { ...process.env, DB_DATABASE: DB },
      stdio: ["ignore", "pipe", "pipe"],
    }).toString();
  } catch (e) {
    return String(e.stdout ?? "") + String(e.stderr ?? "");
  }
};
function client() {
  const jar = {};
  return {
    async call(method, path, body, { csrf = true } = {}) {
      const h = { Origin: ORIGIN };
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
      let json = null;
      try {
        json = await res.json();
      } catch {}
      return { status: res.status, json, data: json?.data, raw: JSON.stringify(json ?? "") };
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
const teamPassword =
  (
    readFileSync(`${ROOT}\\api\\.env`, "utf8").match(/^SEED_TEAM_PASSWORD=(.*)$/m)?.[1] ?? ""
  ).trim() || "Team@12345!";
const uniq = Date.now().toString(36);
let seq = 0;
const phone = () =>
  `+92 303 ${String(1000000 + ((Date.now() + ++seq * 7919) % 8999999)).slice(0, 7)}`;
const uidOf = (email) => n(`SELECT id FROM users WHERE email='${email}'`);
const rows = (email, where = "1=1") =>
  n(`SELECT COUNT(*) FROM notifications WHERE user_id=${uidOf(email)} AND ${where}`);
const list = (c, q = "") => c.call("GET", `/api/notifications${q ? `?${q}` : ""}`);
const find = async (c, type) =>
  (await list(c, "pageSize=50")).data.items.find((x) => x.type === type);

const sa = await login("admin@tstpartner.com", "Admin@123", true);
const mgr = await login("manager@tstpartner.com", "Manager@123");
const ali = await login("sales@example.com", "Sales@123");
const usman = await login("usman.shah@tstpartner.com", teamPassword);
const safe = await login("partners@safetyfirst.pk", "Affiliate@123");
const kamran = await login("affiliate@tstpartner.com", "Affiliate@123");
const stu = await login("student@example.com", "Student@123");
const ALI = uidOf("sales@example.com");
const ALI_CODE = sql(`SELECT agent_code FROM sales_agent_profiles WHERE user_id=${ALI}`);
const SA = uidOf("admin@tstpartner.com");
const MGR = uidOf("manager@tstpartner.com");
const [C1] = sql("SELECT id FROM courses WHERE status='active' ORDER BY price DESC LIMIT 1")
  .split("\t")
  .map(Number);
let r;

console.log("1. Authentication");
for (const [m, p] of [
  ["GET", "/api/notifications"],
  ["GET", "/api/notifications/unread-count"],
  ["GET", "/api/notifications/preferences"],
  ["POST", "/api/notifications/read-all"],
  ["GET", "/api/activity"],
]) {
  r = await client().call(m, p, m === "GET" ? undefined : {});
  ok(r.status === 401, `anonymous → 401 on ${m} ${p}`, r.status);
}
r = await stu.call("POST", "/api/notifications/read-all", {}, { csrf: false });
ok(r.status === 403 || r.status === 419, "writes need the CSRF token", r.status);
r = await stu.call("POST", "/api/notifications", { title: "Fake", userId: SA });
ok(r.status === 404 || r.status === 405, "there is no endpoint to create a notification", r.status);

console.log("2. Clean start — seeding never notifies");
ok(
  n("SELECT COUNT(*) FROM notifications") === 0,
  "fresh test database: 0 notifications (demo seeding is muted)",
);
r = await sa.call("GET", "/api/notifications/unread-count");
ok(
  r.status === 200 && r.data.unreadCount === 0 && r.data.latest.length === 0,
  "unread count 0 from the server",
);
r = await stu.call("GET", "/api/notifications");
ok(
  r.status === 200 &&
    r.data.items.length === 0 &&
    r.data.total === 0 &&
    r.data.totalPages === 1 &&
    r.data.tabs.join() === "course,order,certificate,reward,announcement",
  "empty, paginated response with the learner's tabs",
  r.data,
);

console.log("3. Learner registration → staff with students.view");
const lEmail = `notif.${uniq}@example.com`;
r = await client().call("POST", "/api/auth/register", {
  firstName: "Notif",
  lastName: "Learner",
  email: lEmail,
  phone: phone(),
  password: "Learner@2026x",
});
ok(r.status === 201 || r.status === 200, "a learner registers", r.json?.message);
const learner = await login(lEmail, "Learner@2026x");
const LEARNER = uidOf(lEmail);
const stuCode = sql(`SELECT student_code FROM students WHERE user_id=${LEARNER}`);
ok(
  rows("admin@tstpartner.com", "type='student.registered'") === 1 &&
    rows("manager@tstpartner.com", "type='student.registered'") === 1,
  "Super Admin and Admin (students.view) are told",
);
ok(
  rows(lEmail, "type <> 'loyalty.points_earned'") === 0 &&
    rows("sales@example.com") === 0 &&
    rows("partners@safetyfirst.pk") === 0,
  "the learner (apart from welcome points), agents and affiliates are not",
  sql(`SELECT GROUP_CONCAT(type) FROM notifications WHERE user_id=${LEARNER}`),
);
r = await find(mgr, "student.registered");
ok(
  r && r.category === "students" && r.actionUrl === `/admin/students/${stuCode}` && !r.isRead,
  "Admin: Students tab, links to the student profile",
  r,
);
r = await find(sa, "student.registered");
ok(
  r && r.category === "order" && r.actionUrl === `/students/${stuCode}`,
  "Super Admin: its own tab and portal link",
  r,
);

console.log("4. Order paid, refunded and failed → the learner");
const o = (await mgr.call("POST", "/api/orders", { studentId: stuCode, items: [{ courseId: C1 }] }))
  .data;
const ON = o.order.id;
const total = Number(o.order.total);
r = await mgr.call("POST", `/api/orders/${ON}/payments`, { amount: total, method: "card" });
ok(r.status === 201 || r.status === 200, "staff record a full payment", r.json?.message);
r = await find(learner, "order.paid");
ok(
  r &&
    r.title === "Payment confirmed" &&
    r.message.includes(ON) &&
    r.category === "order" &&
    r.actionUrl === "/student/orders" &&
    r.severity === "success",
  "learner: Payment confirmed (Orders tab)",
  r,
);
ok(
  rows("manager@tstpartner.com", "type='order.paid'") === 0,
  "the staff member who recorded it is not notified of their own action",
);
await mgr.call("POST", `/api/orders/${ON}/refund`, { amount: 5000, reason: "Schedule clash" });
r = await find(learner, "order.refunded");
ok(
  r && r.message.includes("PKR 5,000") && r.message.includes(ON),
  "learner: Refund processed with the amount",
  r,
);
const o2 = (
  await mgr.call("POST", "/api/orders", { studentId: stuCode, items: [{ courseId: C1 }] })
).data.order.id;
const fref = `FLN-${uniq.toUpperCase()}`;
await mgr.call("POST", `/api/orders/${o2}/payments`, {
  amount: 1000,
  method: "bank_transfer",
  status: "pending",
  reference: fref,
});
ok(
  rows("manager@tstpartner.com", "type='payment.awaiting_verification'") === 0 &&
    rows("admin@tstpartner.com", "type='payment.awaiting_verification'") === 1,
  "a pending payment goes to the other payment staff (Super Admin), not the recorder",
);
await mgr.call("POST", `/api/payments/${fref}/fail`, { reason: "Not on statement" });
r = await find(learner, "payment.failed");
ok(r && r.severity === "error" && r.message.includes(o2), "learner: Payment not received", r);

console.log("5. Agent sale: verification queue, agent and learner");
const lead = (
  await ali.call("POST", "/api/sales/leads", {
    name: "Notif Prospect",
    phone: `0301${String(Date.now()).slice(-7)}`,
    email: `prospect.${uniq}@example.net`,
    courseId: C1,
    source: "Website",
  })
).data;
const sale = (
  await ali.call("POST", `/api/sales/leads/${lead.id}/convert`, { payment: "paid", method: "cash" })
).data;
const SO = sale.id ?? sale.order?.id;
ok(
  rows("admin@tstpartner.com", "type='payment.awaiting_verification'") === 2 &&
    rows("manager@tstpartner.com", "type='payment.awaiting_verification'") === 1,
  "agent-recorded payment → staff verification queue (Super Admin + Admin)",
);
ok(
  rows("sales@example.com", "type='payment.awaiting_verification'") === 0,
  "the agent is not in the queue",
);
r = await find(mgr, "payment.awaiting_verification");
ok(
  r &&
    r.priority === "high" &&
    r.actionUrl === `/admin/orders/${SO}` &&
    r.details.some((d) => d.label === "Order" && d.value === SO),
  "high priority, links to the order, with details",
  r,
);
const pref = sql(
  `SELECT transaction_ref FROM payments WHERE order_id=(SELECT id FROM orders WHERE order_number='${SO}') AND status='pending'`,
);
await mgr.call("POST", `/api/payments/${pref}/confirm`, {});
r = await find(ali, "sale.payment_verified");
ok(
  r && r.category === "sales" && r.actionUrl === "/sales-agent/orders" && r.message.includes(SO),
  "agent: Payment verified (Sales tab)",
  r,
);
r = await find(ali, "commission.created");
ok(
  r && r.category === "commissions" && r.title === "Commission pending",
  "agent: Commission pending",
  r,
);
ok(rows("usman.shah@tstpartner.com") === 0, "another agent hears nothing");

console.log("6. Commission available and reversed");
const comId = n(
  `SELECT id FROM commissions WHERE order_id=(SELECT id FROM orders WHERE order_number='${SO}') AND source_type='sales_agent'`,
);
sql(
  `UPDATE commissions SET validation_ends_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE id=${comId}`,
);
await ali.call("GET", "/api/sales/wallet");
await ali.call("GET", "/api/sales/wallet");
ok(
  rows(
    "sales@example.com",
    `type='commission.available' AND entity_id='COM-${String(comId).padStart(6, "0")}'`,
  ) === 1,
  "release ran twice → one 'Commission available' (idempotent)",
);
r = await find(ali, "commission.available");
ok(
  r && r.severity === "success" && r.actionUrl === "/sales-agent/commissions",
  "agent: Commission available",
  r,
);
r = await sa.call("POST", `/api/orders/${SO}/refund`, {
  amount: Number(sql(`SELECT amount_paid FROM orders WHERE order_number='${SO}'`)),
  reason: "Schedule clash",
});
ok(r.status === 200, "Super Admin refunds the sale in full", r.json?.message);
r = await find(ali, "commission.reversed");
ok(r && r.severity === "warning", "full refund → agent: Commission reversed", r);

console.log("7. Affiliate application → approve");
const appEmail = `notif.aff.${uniq}@example.com`;
r = await client().call("POST", "/api/affiliates/register", {
  name: "Notif Partner",
  email: appEmail,
  phone: phone(),
  password: "Partner@2026x",
  acceptTerms: true,
  partnerType: "influencer",
});
const AID = n(
  `SELECT a.id FROM affiliates a JOIN users u ON u.id=a.user_id WHERE u.email='${appEmail}'`,
);
const AFF = `AFF-${String(AID).padStart(4, "0")}`;
ok(
  rows("admin@tstpartner.com", "type='affiliate.applied'") === 1 &&
    rows("manager@tstpartner.com", "type='affiliate.applied'") === 1,
  "application → staff with affiliates.approve",
);
r = await find(mgr, "affiliate.applied");
ok(
  r && r.category === "affiliates" && r.actionUrl === `/admin/affiliates/${AFF}`,
  "Admin: Affiliates tab → the affiliate",
  r,
);
r = await mgr.call("POST", `/api/affiliates/${AFF}/approve`, {});
ok(r.status === 200, "admin approves", r.json?.message);
const newAff = await login(appEmail, "Partner@2026x");
r = await find(newAff, "affiliate.approved");
ok(r && r.category === "system" && r.severity === "success", "affiliate: Application approved", r);

console.log("8. Payouts: request, review queue, approve, paid / reject");
r = await safe.call("POST", "/api/affiliates/me/payouts", { amount: 5000 });
const P1 = r.data?.payout?.id ?? r.data?.payout?.payout?.id ?? r.data?.id;
ok(r.status === 201 && P1, "affiliate requests a payout", r.json?.message);
ok(
  !(await find(safe, "payout.requested")),
  "requesting it yourself doesn't notify you about your own action",
);
ok(
  rows("admin@tstpartner.com", "type='payout.review'") === 1 &&
    rows("manager@tstpartner.com", "type='payout.review'") === 0,
  "review queue → payouts.approve holders only (Super Admin, not Admin)",
);
for (const s of ["review", "approve", "process"])
  await sa.call(
    "POST",
    `/api/payouts/${P1}/${s}`,
    s === "process" ? { reference: "BATCH-N1" } : {},
  );
await sa.call("POST", `/api/payouts/${P1}/complete`, { reference: `IBFT-N-${uniq}` });
const safeTypes = (await list(safe, "pageSize=50")).data.items.map((x) => x.type);
ok(
  ["payout.approved", "payout.processing", "payout.completed"].every((t) => safeTypes.includes(t)),
  "affiliate: approved → sent for payment → paid",
  safeTypes,
);
r = await safe.call("POST", "/api/affiliates/me/payouts", { amount: 5000 });
const P2 = r.data?.payout?.id ?? r.data?.payout?.payout?.id ?? r.data?.id;
await sa.call("POST", `/api/payouts/${P2}/reject`, { reason: "Account name mismatch" });
r = await find(safe, "payout.rejected");
ok(
  r && r.severity === "error" && r.message.includes("back in your wallet"),
  "affiliate: Payout rejected, money back",
  r,
);

console.log("9. Wallet adjustment → owner");
r = await sa.call("POST", "/api/payouts", {
  affiliate: `AFF-${String(n("SELECT id FROM affiliates WHERE partner_code='SAFE18'")).padStart(4, "0")}`,
  amount: 5000,
  notes: "Requested by phone",
});
ok(r.status === 201, "staff request a payout on the affiliate's behalf", r.json?.message);
r = await find(safe, "payout.requested");
ok(
  r &&
    r.category === "payouts" &&
    r.actionUrl === "/affiliate/payouts" &&
    !/account|iban|\d{10,}/i.test(r.message) &&
    !r.message.includes("Requested by phone"),
  "affiliate: Payout requested (no account details or staff notes)",
  r,
);
const KW = sql(
  "SELECT CONCAT('WAL-', LPAD(w.id, 5, '0')) FROM wallets w JOIN affiliates a ON a.id=w.affiliate_id JOIN users u ON u.id=a.user_id WHERE u.email='affiliate@tstpartner.com'",
);
r = await sa.call("POST", `/api/wallets/${KW}/adjustments`, {
  direction: "credit",
  amount: "250",
  reason: "Goodwill credit",
  notes: "internal note",
});
ok(r.status === 200 || r.status === 201, "Super Admin credits a wallet", r.json?.message);
r = await find(kamran, "wallet.credited");
ok(
  r && r.message.includes("PKR 250") && !r.message.includes("internal note"),
  "affiliate: Wallet credited (staff notes never included)",
  r,
);

console.log("10. Leads and targets → the agent");
r = await mgr.call("POST", `/api/sales-agents/${ALI_CODE}/leads`, {
  name: "Assigned Lead",
  phone: `0302${String(Date.now()).slice(-7)}`,
  courseId: C1,
  source: "Website",
});
ok(r.status === 201 || r.status === 200, "admin assigns a lead", r.json?.message);
r = await find(ali, "sales.lead_assigned");
ok(
  r && r.category === "leads" && r.actionUrl === "/sales-agent/leads",
  "agent: New lead assigned (Leads tab)",
  r,
);
await mgr.call("POST", `/api/sales-agents/${ALI_CODE}/target`, { target: 650000 });
r = await find(ali, "sales.target_set");
ok(r && r.message.includes("650,000"), "agent: Monthly target updated", r);
ok(rows("usman.shah@tstpartner.com") === 0, "the other agent still hears nothing");

console.log("11. Follow-up reminders (CLI, idempotent)");
sql(
  `INSERT INTO sales_follow_ups (uuid, lead_id, sales_agent_id, due_at, priority, note, status) VALUES (UUID(), ${Number(lead.id.slice(3))}, ${ALI}, UTC_TIMESTAMP() + INTERVAL 10 MINUTE, 'high', 'Call back about the intake', 'due')`,
);
const fuBefore = rows("sales@example.com", "type='sales.follow_up_due'");
const out1 = php(["api/database/notify-due.php"]);
const out2 = php(["api/database/notify-due.php"]);
ok(
  /Sent [1-9]\d* follow-up/.test(out1) && /Sent 0 follow-up/.test(out2),
  "the first run sends the reminder, the second nothing",
  [out1.trim(), out2.trim()],
);
r = await find(ali, "sales.follow_up_due");
ok(
  rows("sales@example.com", "type='sales.follow_up_due'") === fuBefore + 1 &&
    r &&
    r.category === "leads" &&
    r.severity === "warning",
  "the agent gets one Follow-up due",
  r,
);

console.log("12. Security notifications");
r = await learner.call("POST", "/api/auth/change-password", {
  currentPassword: "Learner@2026x",
  newPassword: "Learner@2027y",
  confirmPassword: "Learner@2027y",
});
ok(r.status === 200, "learner changes their password", r.json?.message);
const learner2 = await login(lEmail, "Learner@2027y");
r = await find(learner2, "security.password_changed");
ok(
  r && r.category === "announcement" && r.actor === "System",
  "the account holder is told (security notices can't be switched off)",
  r,
);
const resetUser = sql(
  "SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='support' AND u.status='active' ORDER BY u.id LIMIT 1",
);
r = await sa.call(
  "POST",
  `/api/team/${sql(`SELECT uuid FROM users WHERE id=${resetUser}`)}/reset-password`,
  { temporaryPassword: "Reset@2026xx!" },
);
ok(
  r.status === 200 &&
    n(
      `SELECT COUNT(*) FROM notifications WHERE user_id=${resetUser} AND type='security.password_reset'`,
    ) === 1,
  "an administrator reset is announced to that user",
  r.json?.message,
);

console.log("13. Ownership — your own notifications only");
const mine = (await list(safe, "pageSize=50")).data.items;
const theirs = mine[0].id;
for (const [m, p, body] of [
  ["GET", `/api/notifications/${theirs}`],
  ["POST", `/api/notifications/${theirs}/read`, {}],
  ["DELETE", `/api/notifications/${theirs}`],
]) {
  r = await kamran.call(m, p, body);
  ok(r.status === 404, `another affiliate → 404 on ${m} ${p.replace(theirs, "{id}")}`, r.status);
}
r = await kamran.call("POST", "/api/notifications/read", { ids: [theirs], read: true });
ok(r.status === 200 && r.data.changed === 0, "bulk ids that aren't yours are ignored");
r = await kamran.call("POST", "/api/notifications/delete", { ids: [theirs] });
ok(
  r.data.changed === 0 &&
    n(`SELECT deleted_at IS NULL FROM notifications WHERE uuid='${theirs}'`) === 1,
  "…and can't delete them",
);
r = await kamran.call(
  "GET",
  `/api/notifications?user_id=${uidOf("partners@safetyfirst.pk")}&affiliate_id=1&userId=${SA}&pageSize=50`,
);
ok(
  r.status === 200 &&
    r.data.items.every((x) => !mine.some((m) => m.id === x.id)) &&
    r.data.total === rows("affiliate@tstpartner.com", "deleted_at IS NULL"),
  "forged user / affiliate ids in the query are ignored",
);
r = await usman.call("GET", "/api/notifications");
ok(
  r.data.items.every((x) => x.type.startsWith("security.")),
  "another agent's list holds only their own (security) notice",
);
r = await sa.call("GET", `/api/notifications/${theirs}`);
ok(r.status === 404, "even the Super Admin can't open someone else's notification");

console.log("14. Read state and unread count");
const u0 = (await safe.call("GET", "/api/notifications/unread-count")).data.unreadCount;
ok(
  u0 === rows("partners@safetyfirst.pk", "read_at IS NULL AND deleted_at IS NULL") && u0 > 0,
  `unread count from the server (${u0})`,
);
r = await safe.call("POST", `/api/notifications/${theirs}/read`, {});
ok(
  r.status === 200 && r.data.notification.isRead && r.data.unreadCount === u0 - 1,
  "mark one read → count −1",
);
const readAt = sql(`SELECT read_at FROM notifications WHERE uuid='${theirs}'`);
r = await safe.call("POST", `/api/notifications/${theirs}/read`, {});
ok(
  r.data.unreadCount === u0 - 1 &&
    sql(`SELECT read_at FROM notifications WHERE uuid='${theirs}'`) === readAt,
  "marking it read again changes nothing (idempotent, read_at kept)",
);
r = await safe.call("POST", `/api/notifications/${theirs}/read`, { read: false });
ok(
  r.data.unreadCount === u0 && !r.data.notification.isRead,
  "mark unread → back to the original count",
);
r = await safe.call("POST", "/api/notifications/read-all", { tab: "payouts" });
ok(
  r.data.changed ===
    n(
      `SELECT COUNT(*) FROM notifications WHERE user_id=${uidOf("partners@safetyfirst.pk")} AND category='payouts' AND read_at IS NOT NULL`,
    ) && rows("partners@safetyfirst.pk", "category='payouts' AND read_at IS NULL") === 0,
  "read-all on one tab only touches that tab",
);
r = await safe.call("POST", "/api/notifications/read-all", {});
ok(r.data.unreadCount === 0, "read-all → 0 unread");
r = await safe.call("POST", "/api/notifications/read-all", { tab: "orders" });
ok(r.status === 422, "a tab from another portal → 422");

console.log("15. Pagination, tabs and filters");
r = await sa.call("GET", "/api/notifications?pageSize=5&page=2");
const saTotal = rows("admin@tstpartner.com", "deleted_at IS NULL");
ok(
  r.status === 200 &&
    r.data.page === (saTotal > 5 ? 2 : 1) &&
    r.data.pageSize === 5 &&
    r.data.total === saTotal &&
    r.data.totalPages === Math.max(1, Math.ceil(saTotal / 5)),
  "page / pageSize / total / totalPages",
  { total: r.data.total, saTotal, pages: r.data.totalPages },
);
r = await sa.call("GET", "/api/notifications?pageSize=999");
ok(r.data.pageSize === 20, "an unsupported page size falls back to 20");
r = await sa.call("GET", "/api/notifications?tab=payout");
ok(
  r.data.items.every((x) => x.category === "payout") &&
    r.data.counts.payout.total === r.data.total &&
    r.data.counts.all.total === saTotal,
  "tab filter and per-tab counts",
  r.data.counts,
);
r = await sa.call("GET", "/api/notifications?priority=high");
ok(r.data.items.length > 0 && r.data.items.every((x) => x.priority === "high"), "priority filter");
r = await sa.call("GET", `/api/notifications?search=${encodeURIComponent(stuCode)}`);
ok(
  r.data.items.length >= 1 &&
    r.data.items.every((x) => (x.message + x.title + (x.entity?.id ?? "")).includes(stuCode)),
  "search",
);
r = await sa.call("GET", "/api/notifications?date=today");
ok(r.data.total === saTotal, "date filter (today)");
r = await sa.call("GET", "/api/notifications?tab=referrals");
ok(r.status === 422, "a tab from another portal → 422");
const items = (await sa.call("GET", "/api/notifications?pageSize=50")).data.items;
ok(
  items.every((x, i) => i === 0 || items[i - 1].createdAt >= x.createdAt),
  "newest first",
);

console.log("16. Delete and undo");
const victim = items[0].id;
r = await sa.call("DELETE", `/api/notifications/${victim}`);
ok(
  r.status === 200 &&
    r.data.changed === 1 &&
    !(await sa.call("GET", "/api/notifications?pageSize=50")).data.items.some(
      (x) => x.id === victim,
    ),
  "deleted notifications leave the list",
);
r = await sa.call("POST", "/api/notifications/restore", { ids: [victim] });
ok(
  r.data.changed === 1 &&
    (await sa.call("GET", "/api/notifications?pageSize=50")).data.items.some(
      (x) => x.id === victim,
    ),
  "Undo restores it",
);

console.log("17. Preferences (real storage)");
r = await stu.call("GET", "/api/notifications/preferences");
ok(
  r.status === 200 &&
    r.data.portal === "student" &&
    r.data.preferences.order === true &&
    r.data.emailDelivery === false,
  "learner defaults; e-mail delivery is not available",
  r.data,
);
r = await stu.call("PUT", "/api/notifications/preferences", {
  preferences: {
    email: true,
    course: true,
    certificate: true,
    order: "yes",
    reward: true,
    announcement: true,
  },
});
ok(r.status === 422 && r.json?.errors?.order, "invalid values → 422");
r = await learner2.call("PUT", "/api/notifications/preferences", {
  preferences: {
    email: false,
    course: true,
    certificate: true,
    order: false,
    reward: true,
    announcement: true,
  },
});
ok(
  r.status === 200 &&
    r.data.preferences.order === false &&
    n(
      `SELECT JSON_EXTRACT(preferences, '$.order') = false FROM notification_preferences WHERE user_id=${LEARNER}`,
    ) === 1,
  "saved to the database",
);
const before17 = rows(lEmail, "category='order'");
const o3 = (
  await mgr.call("POST", "/api/orders", { studentId: stuCode, items: [{ courseId: C1 }] })
).data.order;
await mgr.call("POST", `/api/orders/${o3.id}/payments`, {
  amount: Number(o3.total),
  method: "card",
});
ok(
  rows(lEmail, "category='order'") === before17,
  "Orders switched off → no new order notifications",
);
r = await mgr.call("GET", "/api/notifications/preferences");
ok(
  r.data.portal === "admin" && r.data.preferences.channels.financial.inApp === true,
  "admin shape (per-category in-app / e-mail)",
);
const adminPrefs = structuredClone(r.data.preferences);
adminPrefs.channels.system.inApp = false;
adminPrefs.channels.students.inApp = false;
r = await mgr.call("PUT", "/api/notifications/preferences", { preferences: adminPrefs });
ok(
  r.status === 200 &&
    r.data.preferences.channels.system.inApp === true &&
    r.data.preferences.channels.students.inApp === false,
  "system alerts can't be switched off; students can",
);
adminPrefs.quietHours = true;
adminPrefs.quietFrom = "22:00";
adminPrefs.quietTo = "22:00";
r = await mgr.call("PUT", "/api/notifications/preferences", { preferences: adminPrefs });
ok(
  r.status === 422 && Boolean(r.json?.errors?.quietTo),
  "equal quiet-hour endpoints are rejected without changing saved preferences",
);
const regs = rows("manager@tstpartner.com", "type='student.registered'");
await client().call("POST", "/api/auth/register", {
  firstName: "Muted",
  lastName: "Learner",
  email: `muted.${uniq}@example.com`,
  phone: phone(),
  password: "Learner@2026x",
});
ok(
  rows("manager@tstpartner.com", "type='student.registered'") === regs &&
    rows("admin@tstpartner.com", "type='student.registered'") === 2,
  "Admin muted Students; the Super Admin still hears it",
);
r = await ali.call("GET", "/api/notifications/preferences");
ok(r.data.portal === "sales_agent" && "newLead" in r.data.preferences, "sales agent shape");
r = await safe.call("GET", "/api/notifications/preferences");
ok(r.data.portal === "affiliate" && "campaigns" in r.data.preferences, "affiliate shape");

console.log("18. Idempotency at the database");
const key = sql(
  `SELECT event_key FROM notifications WHERE user_id=${ALI} AND type='commission.available' LIMIT 1`,
);
const dup = (() => {
  try {
    sql(
      `INSERT INTO notifications (uuid, user_id, category, type, title, event_key) VALUES (UUID(), ${ALI}, 'commissions', 'commission.available', 'dup', '${key}')`,
    );
    return "inserted";
  } catch (e) {
    return String(e.stderr ?? e.message);
  }
})();
ok(
  /Duplicate entry/.test(dup),
  "UNIQUE (user_id, event_key) refuses a second copy",
  dup.slice(0, 120),
);
ok(
  n(
    "SELECT COUNT(*) FROM (SELECT user_id, event_key FROM notifications WHERE event_key IS NOT NULL GROUP BY user_id, event_key HAVING COUNT(*) > 1) d",
  ) === 0,
  "no duplicate event keys anywhere",
);

console.log("19. A notification failure never breaks the money");
const ledger = () =>
  sql(
    "SELECT CONCAT_WS('|', (SELECT COUNT(*) FROM payments), (SELECT COALESCE(SUM(amount),0) FROM payments WHERE status IN ('paid','partially_refunded','refunded')), (SELECT COALESCE(SUM(amount_paid),0) FROM orders))",
  );
sql(
  "CREATE TRIGGER trg_test_notifications_fail BEFORE INSERT ON notifications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'notifications are down'",
);
const otherStu = sql(
  `SELECT student_code FROM students WHERE status='active' AND deleted_at IS NULL AND user_id <> ${LEARNER} ORDER BY id LIMIT 1`,
);
const o4 = (
  await mgr.call("POST", "/api/orders", { studentId: otherStu, items: [{ courseId: C1 }] })
).data.order;
const ledgerBefore = ledger();
const notesBefore = n("SELECT COUNT(*) FROM notifications");
r = await mgr.call("POST", `/api/orders/${o4.id}/payments`, {
  amount: Number(o4.total),
  method: "card",
});
sql("DROP TRIGGER trg_test_notifications_fail");
const after4 = sql(
  `SELECT CONCAT_WS('|', status, payment_status, amount_paid) FROM orders WHERE order_number='${o4.id}'`,
);
ok(
  (r.status === 201 || r.status === 200) &&
    after4.startsWith("confirmed|paid|") &&
    ledger() !== ledgerBefore,
  "the payment still succeeds and the order is paid",
  { status: r.status, after4 },
);
ok(n("SELECT COUNT(*) FROM notifications") === notesBefore, "…the notification is simply skipped");
const rec = await sa.call("GET", "/api/reports/reconciliation");
ok(
  rec.data?.ok === true,
  "reconciliation still passes (ledgers intact)",
  rec.data?.checks?.filter((c) => !c.ok),
);
r = await mgr.call("POST", `/api/orders/${o4.id}/refund`, {
  amount: Number(o4.total) + 1,
  reason: "Other",
});
ok(
  r.status === 422 &&
    n(`SELECT COUNT(*) FROM notifications WHERE type='order.refunded' AND entity_id='${o4.id}'`) ===
      0,
  "a refused refund leaves no notification behind (same transaction)",
);

console.log("20. Bell summary and no sensitive data");
r = await sa.call("GET", "/api/notifications/unread-count?latest=6");
ok(
  r.status === 200 &&
    r.data.latest.length <= 6 &&
    r.data.unreadCount === rows("admin@tstpartner.com", "read_at IS NULL AND deleted_at IS NULL"),
  "unread count + latest few for the bell",
);
const allText = sql(
  "SELECT GROUP_CONCAT(CONCAT_WS(' ', title, body, details) SEPARATOR ' || ') FROM notifications",
);
const acct = sql("SELECT payout_account FROM affiliates WHERE partner_code='SAFE18'");
ok(
  !allText.includes(acct) && !/password_hash|\$2y\$|token/i.test(allText),
  "no account numbers, password hashes or tokens in any notification",
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("FAILED");
