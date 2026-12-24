for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Settings & account API checks (/api/account/*, /api/settings/*, notification preferences and the
// existing password change): authentication, role access, session-derived ownership, per-portal
// preferences, password change, sessions (opaque ids, no secrets), revocation, forged ids,
// forced password change, staff profile, and the sales endpoint that now shares the service.
// TEST database only.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const BASE = process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
const DB = process.env.TEST_DB ?? "tst_partner_platform_test";
const ROOT = "C:\\xampp\\htdocs\\nexus-tst-loyalty-main";
if (!/_test$/.test(DB)) throw new Error("apisettings.mjs only runs against a *_test database");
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
const WIN =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const PHONE =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
function client(ua = WIN) {
  const jar = {};
  return {
    jar,
    async call(method, path, body, { csrf = true } = {}) {
      const h = { Origin: ORIGIN, "User-Agent": ua };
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
const login = async (email, password, admin = false, ua = WIN) => {
  const c = client(ua);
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
const uid = (email) => n(`SELECT id FROM users WHERE email='${email}'`);
let r;

const sa = await login("admin@tstpartner.com", "Admin@123", true);
const mgr = await login("manager@tstpartner.com", "Manager@123");
const mgrPhone = await login("manager@tstpartner.com", "Manager@123", false, PHONE);
const aff = await login("affiliate@tstpartner.com", "Affiliate@123");
const ali = await login("sales@example.com", "Sales@123");
const stu = await login("student@example.com", "Student@123");

console.log("1. Authentication and CSRF");
for (const p of [
  "/api/account/security",
  "/api/account/preferences",
  "/api/account/profile",
  "/api/settings/platform",
  "/api/settings/programme",
  "/api/notifications/preferences",
]) {
  r = await client().call("GET", p);
  ok(r.status === 401, `anonymous → 401 on GET ${p}`, r.status);
}
for (const [m, p, b] of [
  ["POST", "/api/account/sessions/revoke", { ids: "others" }],
  ["PUT", "/api/account/preferences", { section: "display", value: {} }],
  ["PUT", "/api/account/profile", { phone: "" }],
]) {
  r = await client().call(m, p, b);
  ok(r.status === 401, `anonymous → 401 on ${m} ${p}`, r.status);
  r = await mgr.call(m, p, b, { csrf: false });
  ok(r.status === 403 || r.status === 419, `no CSRF token → refused on ${m} ${p}`, r.status);
}

console.log("2. Role access");
for (const [who, c] of [
  ["Super Admin", sa],
  ["Admin", mgr],
]) {
  r = await c.call("GET", "/api/settings/platform");
  ok(
    r.status === 200 &&
      r.data.general.currency === "PKR" &&
      r.data.security.twoFactor === false &&
      r.data.general.emailDelivery === false,
    `${who}: platform values (read-only config)`,
    r.data?.general,
  );
}
for (const [who, c] of [
  ["Affiliate", aff],
  ["Sales agent", ali],
  ["Learner", stu],
]) {
  r = await c.call("GET", "/api/settings/platform");
  ok(r.status === 403, `${who}: platform values → 403`, r.status);
  r = await c.call("GET", "/api/account/profile");
  ok(
    r.status === 403,
    `${who}: staff profile → 403 (they have their own profile endpoints)`,
    r.status,
  );
  r = await c.call("GET", "/api/settings/programme");
  ok(
    r.status === 200 &&
      r.data.currency === "PKR" &&
      typeof r.data.payoutMin === "number" &&
      r.data.emailDelivery === false,
    `${who}: programme rules`,
    r.data,
  );
}
r = await sa.call("GET", "/api/settings/platform");
const SECRET = /password_hash|token|secret|DB_|database|cookie|origin|smtp/i;
ok(
  !SECRET.test(
    JSON.stringify(Object.keys(r.data).concat(...Object.values(r.data).map((x) => Object.keys(x)))),
  ),
  "platform values carry no secrets, cookies, origins or database settings",
);
ok(
  r.data.commissions.defaultRate === 10 &&
    r.data.payouts.minAmount === 5000 &&
    r.data.security.password.minLength === 10,
  "values are the server configuration (default rate, min payout, password policy)",
  { c: r.data.commissions, p: r.data.payouts },
);

console.log("3. Preferences: per portal, validated, persisted, own account only");
const expect = {
  admin: ["general", "display"],
  sales_agent: ["sales", "display"],
  student: ["learning"],
  affiliate: [],
};
for (const [portal, c] of [
  ["admin", mgr],
  ["admin", sa],
  ["sales_agent", ali],
  ["student", stu],
  ["affiliate", aff],
]) {
  r = await c.call("GET", "/api/account/preferences");
  ok(
    r.status === 200 &&
      r.data.portal === portal &&
      JSON.stringify(Object.keys(r.data.preferences)) === JSON.stringify(expect[portal]),
    `${portal}: sections ${expect[portal].join(", ") || "(none)"}`,
    r.data,
  );
}
const mgrId = uid("manager@tstpartner.com");
const aliId = uid("sales@example.com");
r = await mgr.call("PUT", "/api/account/preferences", {
  section: "display",
  value: { theme: "dark", textSize: "large", reduceMotion: true, extra: "x" },
  userId: aliId,
  user_id: aliId,
});
ok(
  r.status === 200 && r.data.preferences.display.theme === "dark" && r.data.savedAt.display,
  "Admin saves display preferences",
  r.data?.preferences,
);
const stored = JSON.parse(sql(`SELECT preferences FROM user_preferences WHERE user_id=${mgrId}`));
ok(
  JSON.stringify(Object.keys(stored.sections.display)) ===
    JSON.stringify(["theme", "textSize", "reduceMotion"]),
  "only known fields are stored (extra ignored)",
  stored,
);
ok(
  n(`SELECT COUNT(*) FROM user_preferences WHERE user_id=${aliId}`) === 0,
  "forged userId / user_id in the body changes nothing for that user",
);
r = await mgrPhone.call("GET", "/api/account/preferences");
ok(
  r.data.preferences.display.theme === "dark",
  "saved preferences follow the account to another device",
);
r = await mgr.call("PUT", "/api/account/preferences", {
  section: "general",
  value: { landingPage: "/admin/commissions", confirmUnsaved: false },
});
ok(
  r.status === 200 && r.data.preferences.general.landingPage === "/admin/commissions",
  "Admin start page saved",
);
const logs = n(
  `SELECT COUNT(*) FROM user_activity_logs WHERE user_id=${mgrId} AND action='account.preferences_updated'`,
);
r = await mgr.call("PUT", "/api/account/preferences", {
  section: "general",
  value: { landingPage: "/admin/commissions", confirmUnsaved: false },
});
ok(
  n(
    `SELECT COUNT(*) FROM user_activity_logs WHERE user_id=${mgrId} AND action='account.preferences_updated'`,
  ) === logs,
  "saving the same values logs nothing new",
);
for (const [label, body] of [
  [
    "unknown option",
    { section: "display", value: { theme: "neon", textSize: "large", reduceMotion: true } },
  ],
  [
    "string for a switch",
    { section: "display", value: { theme: "dark", textSize: "large", reduceMotion: "yes" } },
  ],
  ["missing field", { section: "general", value: { landingPage: "/admin/orders" } }],
  [
    "start page outside the Admin panel",
    { section: "general", value: { landingPage: "/users-roles", confirmUnsaved: true } },
  ],
  [
    "another portal's section",
    { section: "learning", value: { courseView: "grid", resume: true } },
  ],
  ["no value", { section: "display" }],
]) {
  r = await mgr.call("PUT", "/api/account/preferences", body);
  ok(r.status === 422, `${label} → 422`, r.json);
}
r = await stu.call("PUT", "/api/account/preferences", {
  section: "learning",
  value: { courseView: "list", resume: false },
});
ok(
  r.status === 200 &&
    r.data.preferences.learning.courseView === "list" &&
    r.data.preferences.learning.resume === false,
  "learner saves learning preferences",
);
r = await aff.call("PUT", "/api/account/preferences", {
  section: "general",
  value: { language: "ur" },
});
ok(
  r.status === 422,
  "affiliate has no stored preference sections (unsupported choices aren't saved)",
  r.status,
);
r = await ali.call("PUT", "/api/account/preferences", {
  section: "sales",
  value: { leadPriority: "high", courseView: "name" },
});
ok(
  r.status === 200 && r.data.preferences.sales.leadPriority === "high",
  "sales agent saves sales preferences",
);

console.log("4. Notification preferences (existing NotificationService store)");
r = await aff.call("GET", "/api/notifications/preferences");
ok(
  r.status === 200 &&
    r.data.portal === "affiliate" &&
    r.data.emailDelivery === false &&
    "email" in r.data.preferences,
  "affiliate preferences, email delivery reported as off",
  r.data,
);
r = await aff.call("PUT", "/api/notifications/preferences", {
  preferences: { ...r.data.preferences, campaigns: false, email: false },
});
ok(r.status === 200 && r.data.preferences.campaigns === false, "affiliate turns campaigns off");
ok(
  JSON.parse(
    sql(
      `SELECT preferences FROM notification_preferences WHERE user_id=${uid("affiliate@tstpartner.com")}`,
    ),
  ).campaigns === false,
  "stored in notification_preferences (no second table)",
);
ok(
  n(
    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name LIKE '%notification%pref%'",
  ) === 1,
  "only one notification preference table",
);
r = await stu.call("PUT", "/api/notifications/preferences", { preferences: { email: "yes" } });
ok(r.status === 422, "invalid notification preferences → 422", r.status);

console.log("5. Security and sessions");
r = await mgr.call("GET", "/api/account/security");
let sec = r.data;
ok(
  r.status === 200 &&
    sec.twoFactor.available === true &&
    sec.twoFactor.enabled === false &&
    sec.mustChangePassword === false,
  "security: reviewed MFA available with disposable key; seeded account unenrolled",
  sec?.twoFactor,
);
ok(
  sec.sessions.length >= 2 &&
    sec.sessions[0].current &&
    sec.sessions.filter((s) => s.current).length === 1,
  "own sessions, the current one first",
  sec.sessions.map((s) => s.current),
);
ok(
  sec.sessions.every((s) => /^SES-[0-9a-f]{20}$/.test(s.id)),
  "opaque session references",
  sec.sessions.map((s) => s.id),
);
const phoneSession = sec.sessions.find((s) => s.os === "Android");
ok(
  phoneSession &&
    phoneSession.kind === "mobile" &&
    phoneSession.browser === "Chrome" &&
    sec.sessions[0].os === "Windows",
  "browser / OS / device from the user agent",
  sec.sessions,
);
const hashes = sql(
  `SELECT GROUP_CONCAT(token_hash, ',', id) FROM user_sessions WHERE user_id=${mgrId}`,
).split(",");
ok(
  hashes.every((h) => !r.text.includes(`"${h}"`) && !r.text.includes(h.length > 10 ? h : "@@")) &&
    !/ip_address|token|127\.0\.0\.1|::1|csrf/i.test(r.text),
  "no tokens, hashes, row ids or IPs in the response",
);
ok(
  sec.logins.length > 0 && sec.logins.every((l) => /^LG-\d{6}$/.test(l.id) && !("ip" in l)),
  "sign-in history without IPs",
);
await client().call("POST", "/api/auth/login", {
  email: "manager@tstpartner.com",
  password: "Wrong#Pass1",
});
r = await mgr.call("GET", "/api/account/security");
ok(
  r.data.logins.some((l) => !l.success && l.note === "Wrong password"),
  "a wrong password shows in the history",
  r.data.logins.slice(0, 3),
);
r = await mgr.call("POST", "/api/account/sessions/revoke", { ids: [sec.sessions[0].id] });
ok(
  r.status === 422 && /Sign Out/.test(r.json?.message ?? ""),
  "the session in use can't be revoked here",
  r.json?.message,
);
for (const bad of [[], "all", Array.from({ length: 51 }, (_, i) => `SES-${i}`), [123]]) {
  r = await mgr.call("POST", "/api/account/sessions/revoke", { ids: bad });
  ok(
    r.status === 422 || (r.status === 200 && r.data.revoked === 0),
    `bad ids ${JSON.stringify(bad).slice(0, 30)} → refused or nothing revoked`,
    r.status,
  );
}
r = await sa.call("POST", "/api/account/sessions/revoke", { ids: [phoneSession.id] });
ok(
  r.status === 200 && r.data.revoked === 0,
  "another user's session reference is ignored (forged id)",
  r.data,
);
r = await mgrPhone.call("GET", "/api/account/security");
ok(r.status === 200, "…and that session still works");
r = await mgr.call("POST", "/api/account/sessions/revoke", { ids: [phoneSession.id] });
ok(
  r.status === 200 &&
    r.data.revoked === 1 &&
    r.data.security.sessions.every((s) => s.id !== phoneSession.id),
  "own other session revoked (security refreshed)",
  r.data?.revoked,
);
r = await mgrPhone.call("GET", "/api/account/preferences");
ok(r.status === 401, "the revoked device is signed out", r.status);
ok(
  n(
    `SELECT COUNT(*) FROM user_activity_logs WHERE user_id=${mgrId} AND action='auth.sessions_revoked'`,
  ) >= 1,
  "sign-out logged (auth.sessions_revoked)",
);
const extra = [
  await login("manager@tstpartner.com", "Manager@123"),
  await login("manager@tstpartner.com", "Manager@123", false, PHONE),
];
r = await mgr.call("POST", "/api/account/sessions/revoke", { ids: "others" });
ok(
  r.status === 200 && r.data.revoked >= 2 && r.data.security.sessions.length === 1,
  `"others" signs out every other session (${r.data?.revoked})`,
);
ok(
  (await extra[0].call("GET", "/api/account/security")).status === 401 &&
    (await extra[1].call("GET", "/api/account/security")).status === 401,
  "…both are signed out",
);
ok((await mgr.call("GET", "/api/account/security")).status === 200, "…this one keeps working");

console.log("6. Password change (existing /api/auth/change-password)");
const stuOther = await login("student@example.com", "Student@123", false, PHONE);
r = await stu.call("POST", "/api/auth/change-password", {
  currentPassword: "Wrong#Pass9",
  newPassword: "Learner#2027x",
  confirmPassword: "Learner#2027x",
});
ok(
  r.status === 422 && r.json.errors?.current,
  "wrong current password → 422 on current",
  r.json?.errors,
);
r = await stu.call("POST", "/api/auth/change-password", {
  currentPassword: "Student@123",
  newPassword: "short",
  confirmPassword: "short",
});
ok(r.status === 422 && r.json.errors?.next, "weak new password → 422 on next", r.json?.errors);
r = await stu.call("POST", "/api/auth/change-password", {
  currentPassword: "Student@123",
  newPassword: "Learner#2027x",
  confirmPassword: "Learner#2027x",
});
ok(r.status === 200, "password changed", r.json?.message);
r = await stu.call("GET", "/api/account/security");
ok(
  r.data.passwordChangeKnown === true &&
    Date.now() - new Date(r.data.passwordChangedAt).getTime() < 120_000 &&
    r.data.sessions.length === 1,
  "security: change date recorded, other sessions ended",
  { at: r.data.passwordChangedAt, n: r.data.sessions.length },
);
ok(
  (await stuOther.call("GET", "/api/account/security")).status === 401,
  "the other device was signed out",
);
r = await client().call("POST", "/api/auth/login", {
  email: "student@example.com",
  password: "Learner#2027x",
});
ok(r.status === 200, "new password signs in");
ok(
  !/password_hash|\$2y\$/.test((await stu.call("GET", "/api/auth/me")).text),
  "no password hash anywhere in /api/auth/me",
);

console.log("7. Forced password change");
const team = (await sa.call("GET", "/api/team?search=usman.shah&per_page=5")).data;
const usmanUuid =
  (team?.items ?? team?.members ?? team ?? []).find?.(
    (m) => m.email === "usman.shah@tstpartner.com",
  )?.id ?? sql("SELECT uuid FROM users WHERE email='usman.shah@tstpartner.com'");
r = await sa.call("POST", `/api/team/${usmanUuid}/reset-password`, {
  temporaryPassword: "Temp#Reset2026",
});
ok(r.status === 200, "Super Admin resets a team member's password", r.json?.message);
const usman = await login("usman.shah@tstpartner.com", "Temp#Reset2026");
r = await usman.call("GET", "/api/account/security");
ok(
  r.status === 403 && r.json?.code === "password_change_required",
  "a forced change blocks settings until a new password is set",
  r.json,
);
r = await usman.call("POST", "/api/auth/change-password", {
  currentPassword: "Temp#Reset2026",
  newPassword: "Agent#Fresh2026",
  confirmPassword: "Agent#Fresh2026",
});
ok(r.status === 200, "forced change completed");
r = await usman.call("GET", "/api/account/security");
ok(
  r.status === 200 && r.data.mustChangePassword === false && r.data.passwordChangeKnown,
  "settings open again afterwards",
  r.data?.mustChangePassword,
);

console.log("8. Staff profile");
r = await mgr.call("GET", "/api/account/profile");
ok(
  r.status === 200 &&
    r.data.email === "manager@tstpartner.com" &&
    Array.isArray(r.data.permissions) &&
    r.data.permissions.includes("students.view") &&
    r.data.isSuperAdmin === false,
  "own profile with the role's real permissions",
  r.data?.permissions?.slice(0, 5),
);
const before = sql(
  `SELECT CONCAT_WS('|', full_name, email, job_title, role_id, department_id) FROM users WHERE id=${mgrId}`,
);
r = await mgr.call("PUT", "/api/account/profile", {
  phone: "+92 300 1239876",
  city: "Islamabad",
  name: "Hacker",
  email: "x@evil.test",
  jobTitle: "CEO",
  role: "super_admin",
  userId: aliId,
});
ok(
  r.status === 200 && r.data.phone === "+92 300 1239876" && r.data.city === "Islamabad",
  "phone and city saved",
);
ok(
  sql(
    `SELECT CONCAT_WS('|', full_name, email, job_title, role_id, department_id) FROM users WHERE id=${mgrId}`,
  ) === before,
  "name, email, job title, role and department can't be changed here",
);
ok(
  sql(`SELECT COALESCE(city,'') FROM users WHERE id=${aliId}`) !== "Islamabad",
  "forged userId ignored",
);
r = await mgr.call("PUT", "/api/account/profile", { phone: "abc", city: "x".repeat(100) });
ok(
  r.status === 422 && r.json.errors?.phone && r.json.errors?.city,
  "invalid phone / city → 422",
  r.json?.errors,
);
r = await mgr.call("PUT", "/api/account/profile/photo", {
  photo: "data:text/html;base64,PHNjcmlwdD4=",
});
ok(r.status === 422, "non-image photo → 422", r.status);
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
r = await mgr.call("PUT", "/api/account/profile/photo", { photo: PNG });
ok(
  r.status === 200 && r.data.photo && !r.data.photo.startsWith("data:"),
  "photo stored as a file",
  r.data?.photo,
);
r = await mgr.call("PUT", "/api/account/profile/photo", { photo: null });
ok(r.status === 200 && r.data.photo === null, "photo removed");
r = await mgr.call("GET", "/api/account/profile");
ok(
  r.data.activity.some((a) => a.title === "Profile updated") && !/127\.0\.0\.1|::1/.test(r.text),
  "own activity (no IPs)",
  r.data.activity.slice(0, 3).map((a) => a.title),
);

console.log("9. Sales endpoint shares the session service");
const aliPhone = await login("sales@example.com", "Sales@123", false, PHONE);
r = await ali.call("GET", "/api/sales/profile");
const ss = r.data.security.sessions;
ok(
  r.status === 200 && ss.every((s) => /^SES-[0-9a-f]{20}$/.test(s.id) && !("ip" in s)),
  "sales profile sessions: opaque ids, no IP",
  ss,
);
r = await ali.call("POST", "/api/sales/profile/sessions/revoke", {
  ids: [ss.find((s) => !s.current).id],
});
ok(
  r.status === 200 && r.data.revoked === 1,
  "sales revoke works with the shared references",
  r.data,
);
ok((await aliPhone.call("GET", "/api/sales/profile")).status === 401, "…that device is signed out");
r = await aff.call("POST", "/api/sales/profile/sessions/revoke", { ids: "others" });
ok(r.status === 403, "non-agents can't use the sales endpoint", r.status);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
