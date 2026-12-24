/**
 * Stage 1.3.7 audit probe (API side). LOCAL throwaway stack only; read-only DB queries; writes only
 * through the platform's own public endpoints (learner and affiliate sign-up, forgot-password,
 * referral tracking) into the throwaway database.
 *
 *   BASE_URL=http://127.0.0.1:3137 PHP_URL=http://127.0.0.1:8137 DB_DATABASE=... node p137-api-probe.cjs <out.json>
 * Needs SEED_SUPER_ADMIN_EMAIL / SEED_SUPER_ADMIN_PASSWORD in the environment (never printed).
 */
'use strict';
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const BASE = process.env.BASE_URL;
const PHP = process.env.PHP_URL;
const DBN = process.env.DB_DATABASE;
for (const u of [BASE, PHP]) if (!['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) { console.error('loopback only'); process.exit(2); }
if (!/^tst_audit_p137$/.test(DBN)) { console.error('unexpected database'); process.exit(2); }
const OUT = process.argv[2];
const MYSQL = 'C:/xampp/mysql/bin/mysql.exe';
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DBN, '-e', q], { encoding: 'utf8' }).trim();
const count = (t, where = '1=1') => Number(sql(`SELECT COUNT(*) FROM ${t} WHERE ${where}`));

const results = [];
let pass = 0, fail = 0;
const rec = (area, name, ok, detail) => { results.push({ area, name, result: ok ? 'CONFIRMED' : 'NOT AS EXPECTED', detail }); ok ? pass++ : fail++; console.log(`${ok ? '  OK   ' : '  !!   '}${area} | ${name}${detail ? '  -> ' + JSON.stringify(detail).slice(0, 220) : ''}`); };

async function call(base, path, { method = 'GET', body, origin = BASE, headers = {}, cookie } = {}) {
  const h = { Accept: 'application/json', ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (origin) h.Origin = origin;
  if (cookie) h.Cookie = cookie;
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  let json = null; const text = await r.text(); try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, setCookie: r.headers.getSetCookie ? r.headers.getSetCookie() : [] };
}
const cookiesFrom = (sc) => sc.map((c) => c.split(';')[0]).join('; ');
const csrfFrom = (sc) => { const c = sc.find((x) => x.startsWith('tst_csrf=')); return c ? decodeURIComponent(c.split(';')[0].slice(9)) : ''; };
const PW = 'P137-Probe!' + Math.random().toString(36).slice(2, 8) + 'Aa1';
let n = 0;
const learner = (over = {}) => ({ firstName: 'Audit', lastName: 'Probe', email: `learner${++n}.${Date.now()}@p137-test.invalid`, phone: '+92 300 1234567', password: PW, ...over });

(async () => {
  const before = { users: count('users'), students: count('students'), sales_leads: count('sales_leads'), customers: count('customers'), support_requests: count('support_requests'), mail_outbox: count('mail_outbox') };

  // ---------------------------------------------------------------- 1. public surface
  const health = await call(BASE, '/api/health', { origin: null });
  rec('public endpoints', 'GET /api/health answers without sign-in; fields returned', health.status === 200, { status: health.status, keys: health.json && health.json.data ? Object.keys(health.json.data) : null });
  const pub = await call(BASE, '/api/settings/public', { origin: null });
  rec('public endpoints', 'GET /api/settings/public answers without sign-in; keys returned (no secrets expected)', pub.status === 200, { status: pub.status, keys: pub.json && pub.json.data ? Object.keys(pub.json.data) : null });
  const pol = await call(BASE, '/api/auth/password-policy', { origin: null });
  rec('public endpoints', 'GET /api/auth/password-policy answers without sign-in', pol.status === 200, { status: pol.status });

  // ---------------------------------------------------------------- 2. CRM: no public lead intake
  const anonLead = await call(BASE, '/api/sales/leads', { method: 'POST', body: { name: 'Web Visitor', email: 'visitor@p137-test.invalid', phone: '+84 912 345 678', source: 'Website' } });
  rec('CRM', 'anonymous POST /api/sales/leads is refused (no public lead intake exists)', anonLead.status === 401, { status: anonLead.status, message: anonLead.json && anonLead.json.message });
  for (const p of ['/api/leads', '/api/enquiries', '/api/contact', '/api/quotes', '/api/public/leads', '/api/website/enquiry']) {
    const r = await call(BASE, p, { method: 'POST', body: { name: 'x' } });
    rec('CRM', `POST ${p} does not exist`, r.status === 404 || r.status === 401, { status: r.status });
  }
  const sa = await call(BASE, '/api/auth/login', { method: 'POST', body: { email: process.env.SEED_SUPER_ADMIN_EMAIL, password: process.env.SEED_SUPER_ADMIN_PASSWORD, entry: 'common' } });
  const saCookie = cookiesFrom(sa.setCookie), saCsrf = csrfFrom(sa.setCookie);
  rec('CRM', 'Super Admin sign-in for the staff checks', sa.status === 200, { status: sa.status });
  const saLead = await call(BASE, '/api/sales/leads', { method: 'POST', cookie: saCookie, headers: { 'X-CSRF-Token': saCsrf }, body: { name: 'Web Visitor', email: 'visitor@p137-test.invalid', phone: '+84 912 345 678', source: 'Website' } });
  rec('CRM', 'even a Super Admin cannot create an unassigned lead with POST /api/sales/leads (sales agents only)', saLead.status === 403, { status: saLead.status, message: saLead.json && saLead.json.message });
  const sources = sql("SELECT COUNT(*) FROM sales_leads WHERE source = 'Website'");
  rec('CRM', "lead source 'Website' already exists in the CRM's source list; no website lead stored", Number(sources) === 0, { websiteLeads: Number(sources) });

  // ---------------------------------------------------------------- 3. learner registration
  const L1 = learner();
  const r1 = await call(BASE, '/api/auth/register', { method: 'POST', body: L1 });
  const u1 = sql(`SELECT u.status, r.slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email = '${L1.email}'`).split('\t');
  const s1 = sql(`SELECT country, source FROM students WHERE email = '${L1.email}'`).split('\t');
  rec('registration', 'POST /api/auth/register creates an active learner account and student record at once (no e-mail verification step)', r1.status === 201 && u1[0] === 'active' && u1[1] === 'student', { status: r1.status, user: u1, signedIn: r1.setCookie.some((c) => c.startsWith('tst_session=')) });
  rec('registration', "every self-registered learner is stored with country 'Pakistan' (hard-coded)", s1[0] === 'Pakistan', { country: s1[0], source: s1[1] });
  const w1 = sql(`SELECT template, status FROM mail_outbox WHERE recipient_email = '${L1.email}'`);
  rec('email', 'with mail delivery off, the welcome e-mail is not queued at all (dropped, not held for later)', w1 === '', { outbox: w1 || null });
  const mailOn = sql('SELECT IFNULL(MAX(enabled),0) FROM mail_settings');
  rec('email', 'mail delivery is off until a Super Admin configures SMTP (outbox rows wait)', mailOn === '0', { mailEnabled: mailOn });

  const dup = await call(BASE, '/api/auth/register', { method: 'POST', body: learner({ email: L1.email.toUpperCase() }) });
  rec('registration', 'duplicate e-mail (other case) is refused, and the answer says the account exists (account enumeration)', dup.status === 422 && /already exists/i.test(JSON.stringify(dup.json)), { status: dup.status, message: dup.json && dup.json.message });
  const vn = await call(BASE, '/api/auth/register', { method: 'POST', body: learner({ phone: '+84 912 345 678' }) });
  rec('registration', 'a Vietnamese mobile number is accepted by the phone rule', vn.status === 201, { status: vn.status, message: vn.json && vn.json.message });
  const html = await call(BASE, '/api/auth/register', { method: 'POST', body: learner({ firstName: '<b>x</b>' }) });
  const storedName = html.status === 201 ? sql(`SELECT full_name FROM users WHERE id = (SELECT MAX(id) FROM users)`) : null;
  rec('input security', 'markup in a name is accepted and stored as typed (safe only because every screen escapes output)', html.status === 201, { status: html.status, storedName });
  const foreign = await call(BASE, '/api/auth/register', { method: 'POST', origin: 'https://evil.example', body: learner() });
  rec('input security', 'sign-up from a foreign Origin is refused (Origin allow-list)', foreign.status === 403, { status: foreign.status });
  const noOrigin = await call(BASE, '/api/auth/register', { method: 'POST', origin: null, body: learner() });
  rec('input security', 'sign-up without an Origin header (scripts, bots) is accepted: no CAPTCHA or bot check', noOrigin.status === 201, { status: noOrigin.status });
  const big = await call(BASE, '/api/auth/register', { method: 'POST', body: learner({ firstName: 'A'.repeat(5000) }) });
  rec('input security', 'over-long fields are rejected by validation', big.status === 422, { status: big.status });

  // ---------------------------------------------------------------- 4. client IP and the sign-up limit
  const spoof = learner();
  await call(BASE, '/api/auth/register', { method: 'POST', headers: { 'X-Forwarded-For': '203.0.113.9' }, body: spoof });
  const ipLogged = sql(`SELECT ip_address FROM user_activity_logs WHERE action = 'auth.registered' AND user_id = (SELECT id FROM users WHERE email = '${spoof.email}')`);
  rec('rate limiting', 'a forged X-Forwarded-For is ignored: the API records the gateway address (TRUSTED_PROXY unset), so every visitor shares one address', ipLogged === '127.0.0.1', { ipLogged });
  let made = Number(sql("SELECT COUNT(*) FROM user_activity_logs WHERE action IN ('auth.registered','affiliates.registered') AND ip_address = '127.0.0.1' AND created_at >= UTC_TIMESTAMP() - INTERVAL 1 HOUR"));
  let lastStatus = 0, created = 0;
  while (made < 20) { const r = await call(BASE, '/api/auth/register', { method: 'POST', body: learner() }); lastStatus = r.status; if (r.status !== 201) break; made++; created++; }
  const over = await call(BASE, '/api/auth/register', { method: 'POST', body: learner() });
  rec('rate limiting', 'after 20 sign-ups in an hour from one address the next one gets 429 (site-wide when all traffic shares the gateway address)', over.status === 429, { status: over.status, signupsCounted: made, createdForTest: created, lastStatus });
  const affOver = await call(BASE, '/api/affiliates/register', { method: 'POST', body: { name: 'Audit Partner', email: `partner.${Date.now()}@p137-test.invalid`, phone: '+92 300 7654321', password: PW, acceptTerms: true } });
  rec('rate limiting', 'the affiliate application shares the same limit (429)', affOver.status === 429, { status: affOver.status });

  // ---------------------------------------------------------------- 5. password reset (uniform answer)
  await new Promise((r) => setTimeout(r, 300));
  const fpKnown = await call(BASE, '/api/auth/forgot-password', { method: 'POST', body: { email: L1.email } });
  const fpUnknown = await call(BASE, '/api/auth/forgot-password', { method: 'POST', body: { email: `nobody.${Date.now()}@p137-test.invalid` } });
  rec('email', 'forgot-password gives the same answer for known and unknown e-mails', fpKnown.status === fpUnknown.status && (fpKnown.json && fpKnown.json.message) === (fpUnknown.json && fpUnknown.json.message), { known: [fpKnown.status, fpKnown.json && fpKnown.json.message], unknown: [fpUnknown.status, fpUnknown.json && fpUnknown.json.message] });
  const resetQueued = sql(`SELECT COUNT(*) FROM mail_outbox WHERE template = 'password_reset' AND recipient_email = '${L1.email}'`);
  rec('email', 'with mail delivery off, no password-reset e-mail is queued either (the answer still says a link may be e-mailed)', resetQueued === '0', { queued: Number(resetQueued) });

  // ---------------------------------------------------------------- 6. referral tracking
  const tr = await call(BASE, '/api/referrals/track', { method: 'POST', body: { code: 'NOSUCHCODE', landingPage: '/student/register' } });
  rec('public endpoints', 'POST /api/referrals/track with an unknown code stores nothing', tr.status === 200 && tr.json && tr.json.data && tr.json.data.valid === false && count('referral_clicks') === 0, { status: tr.status, data: tr.json && tr.json.data });

  // ---------------------------------------------------------------- 7. no website form reached the database
  const after = { users: count('users'), students: count('students'), sales_leads: count('sales_leads'), customers: count('customers'), support_requests: count('support_requests'), mail_outbox: count('mail_outbox') };
  rec('CRM', 'sales_leads, customers and support_requests are unchanged by every public call', after.sales_leads === before.sales_leads && after.customers === before.customers && after.support_requests === before.support_requests, { before, after });

  fs.writeFileSync(OUT, JSON.stringify({ probe: 'Stage 1.3.7 audit: platform public API', base: BASE, ranAt: new Date().toISOString(), confirmed: pass, notAsExpected: fail, results }, null, 2));
  console.log(`\n${pass} confirmed, ${fail} not as expected -> ${OUT}`);
})().catch((e) => { console.error(e); process.exit(1); });
