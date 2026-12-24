for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Super Admin platform settings (migration 020, PlatformSettingsService): who may read / change
// them (401 / 403 / CSRF), server-side validation, and — the point of the feature — that every
// saved value really changes the subsystem it controls: password validation, new sessions and the
// idle timeout, the failed sign-in lockout, public learner / partner sign-up, the platform name
// and Help contacts. Plus audit records, persistence, no secrets, forged ids ignored.
// Run after a fresh seed of the TEST database.
import { execFileSync } from "node:child_process";
const BASE = process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
const DB = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(DB)) throw new Error("apiplatform.mjs only runs against a *_test database");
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
  const c = {
    jar,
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
      return { status: res.status, json, data: json?.data, headers: res.headers };
    },
  };
  return c;
}
const login = async (email, password, { admin = false, remember = false } = {}) => {
  const c = client();
  const r = await c.call("POST", admin ? "/api/auth/admin-login" : "/api/auth/login", {
    email,
    password,
    rememberMe: remember,
  });
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.json)}`);
  return c;
};
const tryLogin = (email, password) => client().call("POST", "/api/auth/login", { email, password });
const uniq = Date.now().toString(36);
let seq = 0;
const phone = () =>
  `+92 301 ${String(1000000 + ((Date.now() + ++seq * 7919) % 8999999)).slice(0, 7)}`;
const registerLearner = (password, email = `plat.${uniq}.${++seq}@example.com`) =>
  client().call("POST", "/api/auth/register", {
    firstName: "Plat",
    lastName: "Learner",
    email,
    phone: phone(),
    password,
  });
const applyPartner = (email = `partner.${uniq}.${++seq}@example.com`) =>
  client().call("POST", "/api/affiliates/register", {
    name: "Platform Test Studio",
    email,
    phone: phone(),
    password: "Partner@2026x",
    acceptTerms: true,
    partnerType: "individual",
  });
const logs = () =>
  n("SELECT COUNT(*) FROM user_activity_logs WHERE action='settings.platform_updated'");

const sa = await login("admin@tstpartner.com", "Admin@123", { admin: true });
const admin = await login("manager@tstpartner.com", "Manager@123");
const aff = await login("affiliate@tstpartner.com", "Affiliate@123");
const sales = await login("sales@example.com", "Sales@123");
const stu = await login("student@example.com", "Student@123");
const anon = client();
let r;

// ------------------------------------------------------------------------------------------
console.log("1. Read access and defaults");
ok(
  n("SELECT COUNT(*) FROM platform_settings") === 0,
  "fresh seed: no platform settings row (configuration defaults apply)",
);
r = await anon.call("GET", "/api/settings/public");
ok(
  r.status === 200 &&
    r.data.platformName === "TST Partner Education Platform" &&
    r.data.learnerRegistration === true &&
    r.data.affiliateApplications === true,
  "public view: platform name + both sign-ups open (no sign-in needed)",
  r.data,
);
// Reviewed override: maintenance mode (implemented) adds a public "maintenance" flag so sign-in and sign-up pages can say so honestly.
ok(
  Object.keys(r.data).sort().join() ===
    "affiliateApplications,learnerRegistration,maintenance,organizationName,passwordResetAvailable,platformName" &&
    r.data.passwordResetAvailable === false &&
    r.data.maintenance === false,
  "public view exposes only those six values (maintenance off; reset by email off while mail is unconfigured)",
  Object.keys(r.data),
);
r = await anon.call("GET", "/api/settings/platform");
ok(r.status === 401, "anonymous GET platform → 401", r.status);
r = await sa.call("GET", "/api/settings/platform");
const ed = r.data?.editable;
ok(
  r.status === 200 &&
    ed &&
    ed.values.password.minLength === 10 &&
    ed.values.sessions.sessionHours === 8 &&
    ed.values.sessions.rememberDays === 30 &&
    ed.values.sessions.idleMinutes === 120 &&
    ed.values.signIn.maxFailedAttempts === 5 &&
    ed.values.signIn.lockoutMinutes === 15 &&
    ed.values.registration.learnerRegistration === true &&
    JSON.stringify(ed.values) === JSON.stringify(ed.defaults),
  "Super Admin reads the editable values = configuration defaults",
  ed?.values,
);
ok(
  ed?.limits?.password?.minLength?.min === 8 && ed?.limits?.signIn?.maxFailedAttempts?.max <= 20,
  "limits published for the form (password min ≥ 8)",
  ed?.limits,
);
const body = JSON.stringify(r.json);
ok(
  !/password_hash|token_hash|csrf_hash|encryption|api_?key|DB_PASSWORD|DB_ROOT|SEED_/i.test(body),
  "no secrets in the platform settings response",
);
r = await admin.call("GET", "/api/settings/platform");
ok(
  r.status === 200 && r.data.editable === null && r.data.identity?.platformName,
  "Admin reads platform values but gets no editable block",
  r.data?.editable,
);
for (const [c, who] of [
  [aff, "affiliate"],
  [sales, "sales agent"],
  [stu, "learner"],
]) {
  r = await c.call("GET", "/api/settings/platform");
  ok(r.status === 403, `${who} can't read platform settings → 403`, r.status);
}

console.log("2. Write access: Super Admin only, CSRF");
const pw = (o = {}) => ({
  minLength: 10,
  requireUpper: true,
  requireLower: true,
  requireNumber: true,
  requireSymbol: true,
  ...o,
});
r = await anon.call("PUT", "/api/settings/platform", {
  section: "password",
  value: pw({ minLength: 12 }),
});
ok(r.status === 401, "anonymous PUT → 401", r.status);
for (const [c, who] of [
  [admin, "Admin"],
  [aff, "affiliate"],
  [sales, "sales agent"],
  [stu, "learner"],
]) {
  r = await c.call("PUT", "/api/settings/platform", {
    section: "password",
    value: pw({ minLength: 12 }),
  });
  ok(r.status === 403, `${who} PUT → 403`, r.status);
}
r = await sa.call(
  "PUT",
  "/api/settings/platform",
  { section: "password", value: pw({ minLength: 12 }) },
  { csrf: false },
);
ok(r.status === 419, "Super Admin PUT without the CSRF token → 419", r.status);
ok(
  n("SELECT COUNT(*) FROM platform_settings") === 0 && logs() === 0,
  "nothing saved or logged by the refused requests",
);

console.log("3. Server-side validation (422)");
const bad = [
  ["password", pw({ minLength: 7 }), "minLength", "password shorter than 8"],
  ["password", pw({ minLength: 65 }), "minLength", "password longer than 64"],
  ["password", pw({ minLength: "ten" }), "minLength", "non-numeric length"],
  ["password", pw({ requireSymbol: "yes" }), "requireSymbol", "non-boolean switch"],
  ["password", { minLength: 10 }, "requireUpper", "missing fields"],
  [
    "sessions",
    { sessionHours: 0, rememberDays: 30, idleMinutes: 60 },
    "sessionHours",
    "0-hour session",
  ],
  [
    "sessions",
    { sessionHours: 25, rememberDays: 30, idleMinutes: 60 },
    "sessionHours",
    "25-hour session",
  ],
  [
    "sessions",
    { sessionHours: 8, rememberDays: 91, idleMinutes: 60 },
    "rememberDays",
    "91 remembered days",
  ],
  [
    "sessions",
    { sessionHours: 8, rememberDays: 30, idleMinutes: 4 },
    "idleMinutes",
    "4-minute idle timeout",
  ],
  [
    "sessions",
    { sessionHours: 1, rememberDays: 30, idleMinutes: 90 },
    "idleMinutes",
    "idle timeout longer than the session",
  ],
  ["signIn", { maxFailedAttempts: 2, lockoutMinutes: 15 }, "maxFailedAttempts", "2 attempts"],
  ["signIn", { maxFailedAttempts: 21, lockoutMinutes: 15 }, "maxFailedAttempts", "21 attempts"],
  [
    "signIn",
    { maxFailedAttempts: -5, lockoutMinutes: 15 },
    "maxFailedAttempts",
    "negative attempts",
  ],
  ["signIn", { maxFailedAttempts: 5, lockoutMinutes: 0 }, "lockoutMinutes", "0-minute lockout"],
  [
    "registration",
    { learnerRegistration: 1, affiliateApplications: true },
    "learnerRegistration",
    "1 instead of true",
  ],
  [
    "identity",
    {
      platformName: "X",
      organizationName: "TST Education",
      supportEmail: "",
      supportPhone: "",
      supportWhatsapp: "",
      supportHours: "",
    },
    "platformName",
    "1-character platform name",
  ],
  [
    "identity",
    {
      platformName: "A".repeat(81),
      organizationName: "TST Education",
      supportEmail: "",
      supportPhone: "",
      supportWhatsapp: "",
      supportHours: "",
    },
    "platformName",
    "81-character platform name",
  ],
  [
    "identity",
    {
      platformName: "<script>x</script>",
      organizationName: "TST Education",
      supportEmail: "",
      supportPhone: "",
      supportWhatsapp: "",
      supportHours: "",
    },
    "platformName",
    "markup in the platform name",
  ],
  [
    "identity",
    {
      platformName: "TST Hub",
      organizationName: "TST Education",
      supportEmail: "help@",
      supportPhone: "",
      supportWhatsapp: "",
      supportHours: "",
    },
    "supportEmail",
    "invalid support email",
  ],
  [
    "identity",
    {
      platformName: "TST Hub",
      organizationName: "TST Education",
      supportEmail: "",
      supportPhone: "12",
      supportWhatsapp: "",
      supportHours: "",
    },
    "supportPhone",
    "invalid support phone",
  ],
  [
    "identity",
    {
      platformName: "TST Hub",
      organizationName: "TST Education",
      supportEmail: "",
      supportPhone: "",
      supportWhatsapp: "abc",
      supportHours: "",
    },
    "supportWhatsapp",
    "invalid WhatsApp number",
  ],
  ["nope", {}, "section", "unknown section"],
];
for (const [section, value, field, label] of bad) {
  r = await sa.call("PUT", "/api/settings/platform", { section, value });
  ok(r.status === 422 && r.json?.errors?.[field], `${label} → 422 on ${field}`, {
    status: r.status,
    errors: r.json?.errors,
  });
}
ok(
  n("SELECT COUNT(*) FROM platform_settings") === 0 && logs() === 0,
  "no invalid value was stored or logged",
);

console.log("4. Password policy really changes validation");
r = await sa.call("PUT", "/api/settings/platform", {
  section: "password",
  value: pw({ minLength: 12 }),
  userId: 999,
  updated_by: 999,
});
ok(
  r.status === 200 &&
    r.data.editable.values.password.minLength === 12 &&
    r.data.changed?.includes("minLength"),
  "saved minimum length 12",
  { status: r.status, changed: r.data?.changed },
);
ok(
  r.data.editable.updatedBy === "TST Super Admin" && r.data.editable.savedAt.password,
  "the save response says who saved it and when",
  { by: r.data.editable.updatedBy, at: r.data.editable.savedAt },
);
r = await anon.call("GET", "/api/auth/password-policy");
ok(r.data.minLength === 12, "GET /api/auth/password-policy publishes 12", r.data);
r = await registerLearner("Abcdefg#123"); // 11 characters
ok(
  r.status === 422 && /12 characters/.test(r.json?.errors?.password ?? ""),
  "an 11-character password is now refused (learner sign-up)",
  r.json?.errors,
);
r = await registerLearner("Abcdefgh#123"); // 12
ok([200, 201].includes(r.status), "a 12-character password is accepted", {
  status: r.status,
  errors: r.json?.errors,
});
r = await sa.call("PUT", "/api/settings/platform", {
  section: "password",
  value: pw({ minLength: 8, requireSymbol: false }),
});
r = await registerLearner("Abcdefg1"); // 8 chars, no symbol
ok([200, 201].includes(r.status), "min 8 without a symbol: 'Abcdefg1' accepted", {
  status: r.status,
  errors: r.json?.errors,
});
r = await registerLearner("abcdefg1"); // no upper
ok(
  r.status === 422 && r.json?.errors?.password,
  "upper-case still required: 'abcdefg1' refused",
  r.json?.errors,
);
r = await sa.call("PUT", "/api/settings/platform", { section: "password", value: pw() });
ok(r.status === 200, "password policy restored to the defaults");

console.log("5. Session policy really changes new sessions and the idle timeout");
r = await sa.call("PUT", "/api/settings/platform", {
  section: "sessions",
  value: { sessionHours: 2, rememberDays: 3, idleMinutes: 30 },
});
ok(
  r.status === 200 &&
    r.data.security.sessionHours === 2 &&
    r.data.security.rememberDays === 3 &&
    r.data.security.idleMinutes === 30,
  "saved 2 h / 3 days / 30 min",
  r.data?.security,
);
const learnerId = n("SELECT id FROM users WHERE email='student@example.com'");
const before = n(`SELECT COALESCE(MAX(id),0) FROM user_sessions WHERE user_id=${learnerId}`);
const s1 = await login("student@example.com", "Student@123");
const s1Row = sql(
  `SELECT CONCAT(id,'|',TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), expires_at)) FROM user_sessions WHERE user_id=${learnerId} AND id>${before} ORDER BY id DESC LIMIT 1`,
).split("|");
ok(
  Number(s1Row[1]) >= 118 && Number(s1Row[1]) <= 120,
  "a new normal session expires in 2 hours",
  s1Row,
);
const s2 = await login("student@example.com", "Student@123", { remember: true });
const s2Mins = n(
  `SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), expires_at) FROM user_sessions WHERE user_id=${learnerId} ORDER BY id DESC LIMIT 1`,
);
ok(
  s2Mins >= 3 * 1440 - 2 && s2Mins <= 3 * 1440,
  "a new remembered session expires in 3 days",
  s2Mins,
);
r = await s1.call("GET", "/api/account/security");
ok(
  r.data?.policy?.lifetimeHours === 2 &&
    r.data.policy.rememberDays === 3 &&
    r.data.policy.idleMinutes === 30,
  "the learner's Security page shows the new policy",
  r.data?.policy,
);
sql(
  `UPDATE user_sessions SET last_activity_at = UTC_TIMESTAMP() - INTERVAL 31 MINUTE WHERE id=${s1Row[0]}`,
);
r = await s1.call("GET", "/api/auth/me");
ok(
  r.status === 401 && r.json?.code === "session_expired",
  "31 minutes idle → signed out under the 30-minute timeout",
  { status: r.status, code: r.json?.code },
);
r = await s2.call("GET", "/api/auth/me");
ok(
  r.status === 200,
  "a remembered session isn't ended by the idle timeout (existing rule)",
  r.status,
);
r = await sa.call("PUT", "/api/settings/platform", {
  section: "sessions",
  value: { sessionHours: 8, rememberDays: 30, idleMinutes: 120 },
});
ok(r.status === 200, "session policy restored");

console.log("6. Failed sign-in policy really changes the lockout");
sql("DELETE FROM login_attempts");
r = await sa.call("PUT", "/api/settings/platform", {
  section: "signIn",
  value: { maxFailedAttempts: 3, lockoutMinutes: 5 },
});
ok(
  r.status === 200 &&
    r.data.security.maxFailedSignIns === 3 &&
    r.data.security.lockoutMinutes === 5,
  "saved 3 attempts / 5 minutes",
  r.data?.security,
);
for (let i = 0; i < 3; i++) await tryLogin("affiliate@tstpartner.com", "Wrong#Pass1");
r = await tryLogin("affiliate@tstpartner.com", "Affiliate@123");
ok(
  r.status === 429 && Number(r.headers.get("retry-after")) <= 300,
  "after 3 failures even the right password is locked out (≤ 5 min)",
  { status: r.status, retry: r.headers.get("retry-after") },
);
sql("DELETE FROM login_attempts");
r = await sa.call("PUT", "/api/settings/platform", {
  section: "signIn",
  value: { maxFailedAttempts: 10, lockoutMinutes: 15 },
});
for (let i = 0; i < 6; i++) await tryLogin("affiliate@tstpartner.com", "Wrong#Pass1");
r = await tryLogin("affiliate@tstpartner.com", "Affiliate@123");
ok(
  r.status === 200,
  "with 10 allowed, 6 failures don't lock the account (the default 5 would have)",
  r.status,
);
sql("DELETE FROM login_attempts");
r = await sa.call("PUT", "/api/settings/platform", {
  section: "signIn",
  value: { maxFailedAttempts: 5, lockoutMinutes: 15 },
});
ok(r.status === 200, "sign-in policy restored");

console.log("7. Registration switches really close and reopen public sign-up");
const reg = (o) => ({ learnerRegistration: true, affiliateApplications: true, ...o });
r = await sa.call("PUT", "/api/settings/platform", {
  section: "registration",
  value: reg({ learnerRegistration: false }),
});
ok(
  r.status === 200 && r.data.general.learnerRegistration === false,
  "learner self-registration OFF",
);
const usersBefore = n("SELECT COUNT(*) FROM users");
r = await registerLearner("Abcdefgh#123");
ok(
  r.status === 403 &&
    r.json?.code === "registration_closed" &&
    n("SELECT COUNT(*) FROM users") === usersBefore,
  "public learner sign-up → 403 registration_closed, no account created",
  { status: r.status, code: r.json?.code },
);
r = await anon.call("GET", "/api/settings/public");
ok(r.data.learnerRegistration === false, "the sign-up page is told registration is closed");
r = await tryLogin("student@example.com", "Student@123");
ok(r.status === 200, "existing learners still sign in");
r = await sa.call("POST", "/api/students", {
  firstName: "Staff",
  lastName: "Created",
  email: `staff.created.${uniq}@example.com`,
  phone: phone(),
  dateOfBirth: "1999-04-02",
  gender: "female",
  address: {
    line1: "House 5",
    line2: "",
    city: "Lahore",
    province: "Punjab",
    postalCode: "54000",
    country: "Pakistan",
  },
  status: "active",
  studentType: "individual",
  groupId: null,
  enrollments: [],
  notes: "",
  temporaryPassword: "Staff#Temp2026",
});
ok([200, 201].includes(r.status), "staff can still create learners", {
  status: r.status,
  errors: r.json?.errors,
});
r = await sa.call("PUT", "/api/settings/platform", {
  section: "registration",
  value: reg({ affiliateApplications: false }),
});
ok(
  r.status === 200 &&
    r.data.general.learnerRegistration === true &&
    r.data.general.affiliateApplications === false,
  "learners ON again, partner applications OFF",
);
r = await registerLearner("Abcdefgh#123");
ok([200, 201].includes(r.status), "learner sign-up works again", r.status);
const affBefore = n("SELECT COUNT(*) FROM affiliates");
r = await applyPartner();
ok(
  r.status === 403 &&
    r.json?.code === "applications_closed" &&
    n("SELECT COUNT(*) FROM affiliates") === affBefore,
  "public partner application → 403 applications_closed, nothing created",
  { status: r.status, code: r.json?.code },
);
r = await aff.call("GET", "/api/affiliates/me");
ok(r.status === 200, "existing affiliates keep working");
r = await admin.call("GET", "/api/affiliates");
ok(r.status === 200, "staff still manage affiliates");
r = await sa.call("PUT", "/api/settings/platform", { section: "registration", value: reg() });
r = await applyPartner();
ok([200, 201].includes(r.status), "partner applications reopen (unchanged flow: pending)", {
  status: r.status,
  errors: r.json?.errors,
});

console.log("8. Identity: platform name and support contacts");
const identity = {
  platformName: "TST Learning Hub",
  organizationName: "TST Education Ltd",
  supportEmail: "Help@TST.example",
  supportPhone: "+92 300 1234567",
  supportWhatsapp: "+92 301 7654321",
  supportHours: "Mon–Fri, 9 am – 6 pm",
};
r = await sa.call("PUT", "/api/settings/platform", { section: "identity", value: identity });
ok(
  r.status === 200 &&
    r.data.identity.platformName === "TST Learning Hub" &&
    r.data.identity.supportEmail === "help@tst.example",
  "identity saved (email normalised)",
  r.data?.identity,
);
r = await anon.call("GET", "/api/settings/public");
ok(
  r.data.platformName === "TST Learning Hub" && r.data.organizationName === "TST Education Ltd",
  "sign-in pages get the new names",
  r.data,
);
r = await stu.call("GET", "/api/help");
ok(
  r.data?.contact?.email === "help@tst.example" &&
    r.data.contact.phone === "+92 300 1234567" &&
    r.data.contact.whatsapp === "+92 301 7654321" &&
    r.data.contact.hours === identity.supportHours,
  "learner Help shows the new support contacts",
  r.data?.contact,
);
r = await sa.call("PUT", "/api/settings/platform", {
  section: "identity",
  value: { ...identity, supportEmail: "", supportWhatsapp: "" },
});
r = await stu.call("GET", "/api/help");
ok(
  r.data?.contact &&
    !("email" in r.data.contact) &&
    !("whatsapp" in r.data.contact) &&
    r.data.contact.phone,
  "cleared contacts disappear from Help",
  r.data?.contact,
);

console.log("9. Persistence, audit, forged ids");
const sa2 = await login("admin@tstpartner.com", "Admin@123", { admin: true });
r = await sa2.call("GET", "/api/settings/platform");
ok(
  r.data.editable.values.identity.platformName === "TST Learning Hub" &&
    r.data.editable.savedAt.identity &&
    r.data.editable.updatedBy === "TST Super Admin",
  "values persist across sessions, with last save and who saved",
  { savedAt: r.data.editable.savedAt, by: r.data.editable.updatedBy },
);
const row = sql("SELECT CONCAT(updated_by, '|', settings) FROM platform_settings WHERE id=1");
const saId = n("SELECT id FROM users WHERE email='admin@tstpartner.com'");
ok(
  row.startsWith(`${saId}|`) && !/userId|updated_by|999/.test(row.slice(row.indexOf("|"))),
  "forged userId / updated_by ignored: saved by the session's Super Admin, not stored",
  row.slice(0, 160),
);
const audits = sql(
  "SELECT CONCAT(user_id,'|',metadata) FROM user_activity_logs WHERE action='settings.platform_updated' ORDER BY id",
).split("\n");
ok(
  audits.length >= 10 && audits.every((a) => a.startsWith(`${saId}|`)),
  `every change is audited by the Super Admin (${audits.length} records)`,
);
const pwAudit = audits.find((a) => a.includes('"section":"password"'));
ok(
  pwAudit && /"minLength":\{"from":10,"to":12\}/.test(pwAudit),
  "audit records old → new values",
  pwAudit?.slice(0, 200),
);
ok(
  !audits.some((a) => /password_hash|Admin@123|Abcdefg|token/i.test(a)),
  "no passwords or secrets in the audit records",
);
const n0 = logs();
r = await sa.call("PUT", "/api/settings/platform", {
  section: "signIn",
  value: { maxFailedAttempts: 5, lockoutMinutes: 15 },
});
ok(
  r.status === 200 && logs() === n0 && r.data.changed.length === 0,
  "saving unchanged values logs nothing",
  r.data?.changed,
);
r = await sa.call("GET", "/api/activity?module=settings");
ok(r.status === 200, "the audit is readable in the Activity Center", r.status);
sql(
  "UPDATE platform_settings SET settings = JSON_SET(settings, '$.sections.password.minLength', 4) WHERE id = 1",
);
r = await anon.call("GET", "/api/auth/password-policy");
ok(
  r.data.minLength === 10,
  "a hand-edited weak value in the database is ignored (configuration default applies)",
  r.data,
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("FAILED");
  process.exit(1);
}
