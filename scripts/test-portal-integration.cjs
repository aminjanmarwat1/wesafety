/**
 * Stage 1.3.5 suite: portal integration with the central authentication, application access and permission
 * system. Black box against a LOCAL stack (Node gateway BASE_URL -> PHP API -> MySQL); nothing mocked.
 *
 *   BASE_URL=http://127.0.0.1:3000 [APACHE_BASE=http://127.0.0.1:8181/TST-WESAFETY-INTEGRATED] node scripts/test-portal-integration.cjs
 *
 * Covers, for the Admin (and its staff roles), Affiliate, Sales Agent and Learner portals and the Super Admin:
 * the shared session contract (one sign-in endpoint, cookie attributes, /me, sign-out with CSRF), expired,
 * idle, revoked and deactivated sessions, application access on sign-in and on every later request, changed
 * permissions on the next request, cross-portal refusals, the gateway's direct-URL protection for /dashboard,
 * /iso, /v42, /customers, /learner and /customer-plans (every spelling), hidden files, WeSafety's missing
 * backend, Customer/ISO still not ready, the frontend wiring of session restore and sign-out (static), and,
 * when APACHE_BASE is set, the same files requested straight from Apache.
 *
 * The process environment must point PHP (fixtures, DB checks) at the same TEST database as the stack.
 * SIDE EFFECTS (test database only): temporary @sec-test.invalid accounts (removed), audit rows, and
 * temporary changes to sessions, one role permission and individual application settings, all restored.
 * Never run it against production. Output: console + docs/architecture/phase-1-3-5-test-results.json.
 * Exit 1 if any check FAILS.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const APACHE_BASE = (process.env.APACHE_BASE || '').replace(/\/$/, '');
const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const SRC_ROOT = path.join(ROOT, 'apps', 'platform', 'src');
const WESAFETY = path.join(ROOT, 'apps', 'wesafety', 'public');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');

for (const u of [BASE, APACHE_BASE].filter(Boolean)) {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(u).hostname) && process.env.ALLOW_NON_LOOPBACK !== '1') {
    console.error('Refusing to run against a non-loopback URL (this suite writes test data).');
    process.exit(2);
  }
}

const bodies = [];
function once(base, p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const u = new URL(base);
    const h = { Accept: 'application/json', ...headers };
    let payload = null;
    if (body !== undefined) { payload = Buffer.from(JSON.stringify(body)); h['Content-Type'] = 'application/json'; h['Content-Length'] = payload.length; }
    const prefix = u.pathname.replace(/\/$/, '');
    const r = http.request({ method, hostname: u.hostname, port: u.port || 80, path: prefix + p, headers: h, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (p.startsWith('/api')) bodies.push(text);
        resolve({ status: res.statusCode, headers: res.headers, text, json() { try { return JSON.parse(text); } catch { return null; } } });
      });
    });
    r.setTimeout(30000, () => r.destroy(new Error('timeout')));
    r.on('error', (e) => resolve({ status: 'ERR ' + (e.code || e.message), headers: {}, text: '', json: () => null }));
    if (payload) r.write(payload);
    r.end();
  });
}
async function api(p, opts = {}) {
  const first = await once(BASE, p, opts);
  if (typeof first.status === 'number') return first;
  await new Promise((r) => setTimeout(r, 500));
  return once(BASE, p, opts);
}
const apache = (p, opts = {}) => once(APACHE_BASE, p, opts);
const setCookies = (r) => [].concat(r.headers['set-cookie'] || []);
const cookieLine = (r, name) => setCookies(r).find((c) => c.startsWith(name + '=')) || '';
const cookieOf = (r, name) => cookieLine(r, name).split(';')[0].slice(name.length + 1);
const cleared = (r, name) => /^[^=]+=(deleted)?;/.test(cookieLine(r, name)) && /expires=Thu, 01[ -]Jan[ -]1970|Max-Age=0/i.test(cookieLine(r, name));

let pass = 0, fail = 0, skip = 0;
const results = [];
let section = '';
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
  return !!ok;
}
function skipped(name, why) { skip++; results.push({ section, name, result: 'SKIP', detail: why }); console.log('  SKIP  ' + name + '  -> ' + why); }

function phpCode(code) {
  const r = spawnSync(PHP, [], { input: code, encoding: 'utf8', env: process.env });
  if (r.status !== 0) throw new Error('php failed: ' + (r.stderr || r.stdout).slice(0, 400));
  return r.stdout;
}
const BOOT = `<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
const q = (sql, params = []) => JSON.parse(phpCode(`${BOOT} echo json_encode(DB::all(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)));`));
const exec = (sql, params = []) => phpCode(`${BOOT} DB::query(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)); echo 'ok';`);
const resetAttempts = () => exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
const uuidOf = (email) => q('SELECT uuid FROM users WHERE email = ?', [email])[0].uuid;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const sessionRow = (token) => q('SELECT id, revoked_at, remember, portal FROM user_sessions WHERE token_hash = ?', [sha(token)])[0];
const slugs = (u) => (u.applications || []).map((a) => a.slug);
const arr = JSON.stringify;
const rolePerms = (slug) => q('SELECT p.name FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id JOIN roles r ON r.id = rp.role_id WHERE r.slug = ? ORDER BY p.name', [slug]).map((r) => r.name);
const read = (rel) => fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');

/** The 8.3 short name Windows gives `name` in `dir` (null when short names are off). */
function shortName(dir, name) {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync('cmd.exe', ['/d', '/c', 'dir', '/x', dir], { encoding: 'utf8' });
    for (const line of out.split(/\r?\n/)) {
      const m = /\s(\S+~\d\S*)\s+(.+)$/.exec(line);
      if (m && m[2].trim().toLowerCase() === name.toLowerCase()) return m[1];
    }
  } catch { /* none */ }
  return null;
}

(async () => {
  console.log(`Stage 1.3.5 portal-integration suite against ${BASE}${APACHE_BASE ? ` (Apache: ${APACHE_BASE})` : ''}`);
  if (typeof (await api('/api/health')).status !== 'number') { console.error('Stack not reachable'); process.exit(2); }
  const tokens = [];
  const restore = [];
  const supportStart = rolePerms('support');
  try {
    const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
    resetAttempts();
    const PW = fx.password, A = fx.accounts;
    const login = async (email, { password = PW, entry = 'common', remember = false } = {}) => {
      const r = await api('/api/auth/login', { method: 'POST', body: { email, password, entry, rememberMe: remember } });
      const s = { r, token: cookieOf(r, 'tst_session'), csrf: cookieOf(r, 'tst_csrf'), user: r.json()?.data?.user || {} };
      if (s.token) tokens.push(s.token);
      return s;
    };
    const H = (s, csrf = false) => ({ Cookie: `tst_session=${s.token}; tst_csrf=${s.csrf}`, ...(csrf ? { 'X-CSRF-Token': s.csrf } : {}) });
    const me = (s) => api('/api/auth/me', { headers: H(s) });
    const sa = await login(A.sa);
    const setApp = (email, app, access, confirm = true) =>
      api(`/api/users/${uuidOf(email)}/applications/${app}`, { method: 'PUT', headers: H(sa, true), body: { access, confirm } });

    // A learner, created through the public sign-up (the only way learner accounts are made).
    const tag = crypto.randomBytes(3).toString('hex');
    const learnerPw = 'P135-' + crypto.randomBytes(9).toString('base64url') + 'aA1!';
    A.learner = `learner_${tag}@sec-test.invalid`;
    const reg = await api('/api/auth/register', { method: 'POST', body: { firstName: 'Sec', lastName: 'Learner', email: A.learner, phone: '+923001234567', password: learnerPw } });
    if (cookieOf(reg, 'tst_session')) tokens.push(cookieOf(reg, 'tst_session'));
    const PASS_OF = { learner: learnerPw };

    const PORTALS = {
      admin: { portal: 'admin', app: 'admin', own: '/api/students' },
      support: { portal: 'admin', app: 'admin', own: '/api/students' },
      finance: { portal: 'admin', app: 'admin', own: '/api/payouts' },
      marketing: { portal: 'admin', app: 'admin', own: '/api/affiliates' },
      affiliate: { portal: 'affiliate', app: 'affiliate', own: '/api/affiliates/me' },
      agent: { portal: 'sales_agent', app: 'sales_agent', own: '/api/sales/dashboard' },
      learner: { portal: 'student', app: 'learner', own: '/api/learner/dashboard' },
    };
    const S = {};

    begin('One sign-in and session contract for every portal');
    {
      check('Super Admin signs in through the same endpoint: portal super_admin, application wesafety',
        sa.r.status === 200 && sa.user.portal === 'super_admin' && sa.user.application === 'wesafety', `${sa.r.status} ${sa.user.portal}`);
      for (const [k, p] of Object.entries(PORTALS)) {
        S[k] = await login(A[k], { password: PASS_OF[k] || PW });
        const own = await api(p.own, { headers: H(S[k]) });
        check(`${k}: POST /api/auth/login {entry: common} -> 200, portal ${p.portal}, application ${p.app}, own API ${p.own} 200`,
          S[k].r.status === 200 && S[k].user.portal === p.portal && S[k].user.application === p.app && arr(slugs(S[k].user)) === arr([p.app]) && own.status === 200,
          `${S[k].r.status} ${S[k].user.portal} ${arr(slugs(S[k].user))} own ${own.status}`);
      }
      const bad = [];
      for (const [k, s] of Object.entries({ sa, ...S })) {
        const sc = cookieLine(s.r, 'tst_session'), cc = cookieLine(s.r, 'tst_csrf');
        const ok = /HttpOnly/i.test(sc) && !/HttpOnly/i.test(cc) && /path=\//i.test(sc) && /path=\//i.test(cc) && /SameSite=(Lax|Strict)/i.test(sc) && /^[a-f0-9]{64}$/.test(s.token) && !/expires=/i.test(sc);
        if (!ok) bad.push(k);
      }
      check('every portal: HttpOnly session cookie, readable CSRF cookie, path /, SameSite, browser-session cookie without "remember me"', bad.length === 0, bad.join(','));
      const rem = await login(A.affiliate, { remember: true });
      check('"remember me": the session cookie gets an expiry and the session is stored as remembered',
        /expires=/i.test(cookieLine(rem.r, 'tst_session')) && Number(sessionRow(rem.token)?.remember) === 1 && rem.user.session?.remember === true, cookieLine(rem.r, 'tst_session').replace(/=[a-f0-9]{64}/, '=…'));
      const leakFields = Object.entries({ sa, ...S }).filter(([, s]) => /"password"|password_hash|token_hash|csrf_hash/i.test(JSON.stringify(s.r.json())) || JSON.stringify(s.r.json()).includes(s.token));
      check('the sign-in response carries no password, password hash or session token', leakFields.length === 0, leakFields.map(([k]) => k).join(','));
      const wrong = await login(A.admin, { entry: 'admin' });
      check('the private Super Admin entry refuses other roles (Admin -> 403, no session)', wrong.r.status === 403 && !wrong.token, `status ${wrong.r.status}`);
      resetAttempts();
    }

    begin('Session restoration (a new tab sends only the cookie)');
    for (const k of ['admin', 'affiliate', 'agent', 'learner']) {
      const m = await api('/api/auth/me', { headers: { Cookie: `tst_session=${S[k].token}` } });
      const u = m.json()?.data?.user || {};
      check(`${k}: GET /api/auth/me with the cookie alone -> 200, same account and portal, remember flag false`,
        m.status === 200 && u.email === A[k] && u.portal === PORTALS[k].portal && u.session?.remember === false, `${m.status} ${u.portal}`);
    }
    {
      const none = await api('/api/auth/me');
      const junk = await api('/api/auth/me', { headers: { Cookie: 'tst_session=' + 'a'.repeat(64) } });
      check('no cookie or an unknown token -> 401 (the restore then sends the visitor to /login)', none.status === 401 && junk.status === 401, `${none.status}/${junk.status}`);
      check('…and an unknown token gets both cookies cleared', cleared(junk, 'tst_session') && cleared(junk, 'tst_csrf'), cookieLine(junk, 'tst_csrf'));
    }

    begin('Sign-out (every portal)');
    for (const k of [...Object.keys(PORTALS), 'sa']) {
      const s = k === 'sa' ? await login(A.sa) : await login(A[k], { password: PASS_OF[k] || PW });
      const noCsrf = await api('/api/auth/logout', { method: 'POST', headers: { Cookie: `tst_session=${s.token}` }, body: {} });
      const still = await me(s);
      const out = await api('/api/auth/logout', { method: 'POST', headers: H(s, true), body: {} });
      const after = await me(s);
      const own = await api(k === 'sa' ? '/api/applications' : PORTALS[k].own, { headers: H(s) });
      const row = sessionRow(s.token);
      check(`${k}: sign-out without the CSRF token -> 419 and the session stays; with it -> 200, cookies cleared, session revoked, /me and own API 401`,
        noCsrf.status === 419 && still.status === 200 && out.status === 200 && cleared(out, 'tst_session') && cleared(out, 'tst_csrf') && Boolean(row?.revoked_at) && after.status === 401 && own.status === 401,
        `${noCsrf.status}/${still.status}/${out.status}/${row?.revoked_at ? 'revoked' : 'live'}/${after.status}/${own.status}`);
    }
    {
      const s = await login(A.support);
      await api('/api/auth/logout', { method: 'POST', headers: H(s, true), body: {} });
      const again = await api('/api/auth/logout', { method: 'POST', headers: H(s, true), body: {} });
      check('signing out an already-ended session -> 401 (the frontend counts this as signed out)', again.status === 401, `status ${again.status}`);
      resetAttempts();
    }

    begin('Expired, idle, revoked and deactivated sessions');
    {
      const e = await login(A.affiliate);
      exec("UPDATE user_sessions SET expires_at = '2000-01-01 00:00:00' WHERE token_hash = ?", [sha(e.token)]);
      const m = await me(e), o = await api('/api/affiliates/me', { headers: H(e) });
      check('expired session: /me and own API -> 401 session_expired, cookies cleared', m.status === 401 && m.json()?.code === 'session_expired' && o.status === 401 && cleared(m, 'tst_csrf'), `${m.status}/${o.status}`);
      const i = await login(A.agent);
      exec('UPDATE user_sessions SET last_activity_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 500 MINUTE) WHERE token_hash = ?', [sha(i.token)]);
      const im = await me(i);
      check('idle session (beyond SESSION_IDLE_MINUTES, not remembered): 401 and the session is revoked', im.status === 401 && Boolean(sessionRow(i.token)?.revoked_at), `${im.status}`);
      const r = await login(A.learner, { password: learnerPw });
      exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE token_hash = ?', [sha(r.token)]);
      const rm = await me(r), ro = await api('/api/learner/dashboard', { headers: H(r) });
      check('revoked session (e.g. signed out elsewhere): /me and own API -> 401', rm.status === 401 && ro.status === 401, `${rm.status}/${ro.status}`);
      const d = await login(A.finance);
      exec("UPDATE users SET status = 'suspended' WHERE email = ?", [A.finance]);
      restore.push(() => exec("UPDATE users SET status = 'active' WHERE email = ?", [A.finance]));
      const dm = await me(d);
      check('account suspended while signed in: 401 account_inactive, every session revoked', dm.status === 401 && dm.json()?.code === 'account_inactive' && Number(q('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = (SELECT id FROM users WHERE email = ?) AND revoked_at IS NULL', [A.finance])[0].n) === 0, `${dm.status} ${dm.json()?.code}`);
      exec("UPDATE users SET status = 'active' WHERE email = ?", [A.finance]);
      restore.pop();
      const pre = await api('/api/auth/me', { headers: { Cookie: `tst_session=${fx.sessions.suspended}` } });
      check('a session of a suspended account -> 401', pre.status === 401, `${pre.status}`);
      resetAttempts();
      S.finance = await login(A.finance);
    }

    begin('Application access: checked at sign-in and on every later request');
    for (const k of ['support', 'affiliate', 'agent', 'learner']) {
      const p = PORTALS[k];
      const rv = await setApp(A[k], p.app, 'revoke');
      restore.push(() => setApp(A[k], p.app, 'default'));
      const live = await api(p.own, { headers: H(S[k]) });
      const m = await me(S[k]);
      resetAttempts();
      const fresh = await login(A[k], { password: PASS_OF[k] || PW });
      await setApp(A[k], p.app, 'default');
      restore.pop();
      const back = await api(p.own, { headers: H(S[k]) });
      check(`${k}: access to ${p.app} revoked -> live session ${p.own} 403 application_access_denied; /me 200 with no applications (the portal explains); new sign-in 403; reset -> 200`,
        rv.status === 200 && live.status === 403 && live.json()?.code === 'application_access_denied' && m.status === 200 && arr(slugs(m.json()?.data?.user || {})) === '[]' && fresh.r.status === 403 && !fresh.token && back.status === 200,
        `${rv.status}/${live.status}/${m.status}/${fresh.r.status}/${back.status}`);
    }
    {
      const apps = q("SELECT slug, status FROM applications WHERE slug IN ('customer','iso') ORDER BY slug");
      check('Customer and ISO stay not_ready (not enabled)', arr(apps) === arr([{ slug: 'customer', status: 'not_ready' }, { slug: 'iso', status: 'not_ready' }]), arr(apps));
      const g1 = await setApp(A.admin, 'customer', 'grant', false), g2 = await setApp(A.admin, 'iso', 'grant', false);
      check('…and can\'t be granted to anyone (422 application_not_ready)', g1.status === 422 && g1.json()?.code === 'application_not_ready' && g2.json()?.code === 'application_not_ready', `${g1.status}/${g2.status}`);
      const prot = await setApp(A.sa, 'wesafety', 'revoke');
      check("the Super Admin's WeSafety access can't be revoked (403 protected_account)", prot.status === 403 && prot.json()?.code === 'protected_account', `${prot.status}`);
    }

    begin('Permissions: server-provided, changes apply on the next request');
    {
      const before = await api('/api/wallets', { headers: H(S.support) });
      const g = await api('/api/roles/support/permissions/wallets.view', { method: 'POST', headers: H(sa, true), body: {} });
      restore.push(() => api('/api/roles/support/permissions/wallets.view', { method: 'DELETE', headers: H(sa, true) }));
      const during = await api('/api/wallets', { headers: H(S.support) });
      const perms1 = (await me(S.support)).json()?.data?.user?.permissions || [];
      const rv = await api('/api/roles/support/permissions/wallets.view', { method: 'DELETE', headers: H(sa, true) });
      restore.pop();
      const after = await api('/api/wallets', { headers: H(S.support) });
      const perms2 = (await me(S.support)).json()?.data?.user?.permissions || [];
      check('Support without wallets.view -> Wallets 403 forbidden; granted -> 200 on the same session and listed by /me; revoked -> 403 again',
        before.status === 403 && before.json()?.code === 'forbidden' && g.status === 200 && during.status === 200 && perms1.includes('wallets.view') && rv.status === 200 && after.status === 403 && !perms2.includes('wallets.view'),
        `${before.status}/${g.status}/${during.status}/${rv.status}/${after.status}`);
      const fake = await api('/api/students/00000000-0000-0000-0000-000000000000', { method: 'DELETE', headers: { ...H(S.support, true), 'X-Permissions': 'students.delete', 'X-Role': 'super_admin' } });
      check('permission or role values sent by the browser are ignored (Support DELETE student -> 403)', fake.status === 403, `${fake.status}`);
    }

    begin('Cross-portal and Super Admin-only restrictions');
    {
      const cases = [
        ['affiliate', '/api/students'], ['agent', '/api/students'], ['learner', '/api/students'],
        ['learner', '/api/wallets'], ['affiliate', '/api/payouts'], ['agent', '/api/affiliates'],
        ['admin', '/api/applications'], ['support', '/api/permissions/catalogue'], ['finance', '/api/roles/support/history'],
        ['marketing', '/api/applications'], ['affiliate', '/api/applications'], ['learner', '/api/permissions/catalogue'],
      ];
      const bad = [];
      for (const [k, p] of cases) {
        const r = await api(p, { headers: H(S[k]) });
        if (r.status !== 403) bad.push(`${k} ${p} ${r.status}`);
      }
      check(`another portal's or the Super Admin's APIs -> 403 for every role (${cases.length} cases)`, bad.length === 0, bad.join('; '));
      const esc = await api('/api/roles/admin/permissions/roles.manage', { method: 'POST', headers: H(S.admin, true), body: {} });
      check('an Admin can\'t grant itself Super Admin permissions (403)', esc.status === 403, `${esc.status}`);
    }

    begin('Gateway: direct URLs without signing in');
    const SHELL = ['/dashboard', '/kpi', '/team', '/wesafety-platform-integrated.js', '/tst-kpi-module.js', '/culture-plan-intake-model.js'];
    const APPS = ['/iso/', '/v42/index.html', '/customers/', '/learner/', '/customer-plans/hse-2026-source.json', '/customer-plans/HSE_Objectives_2026.xlsx'];
    const plansShort = shortName(WESAFETY, 'customer-plans');
    const modelShort = shortName(WESAFETY, 'culture-plan-intake-model.js');
    const VARIANTS = ['/CUSTOMER-PLANS/hse-2026-source.json', '/Customer-Plans./hse-2026-prepared.json', '/customer-plans%2Fhse-2026-source.json', '/%63ustomer-plans/hse-2026-source.json',
      '/customer-plans/hse-objective-action-plan-2026-rev01.docx::$DATA', '/CULTURE-PLAN-INTAKE-MODEL.JS', '/culture-plan-intake-model.js.', '/culture-plan-intake-model.js%20', '/culture-plan-intake-model.js::$DATA',
      '/V42/INDEX.HTML', '/Learner./', '/ISO/',
      ...(plansShort ? [`/${plansShort}/hse-2026-source.json`] : []), ...(modelShort ? [`/${modelShort}`] : [])];
    {
      const bad = [];
      for (const p of [...SHELL, ...APPS]) {
        const html = await api(p, { headers: { Accept: 'text/html' } });
        const js = await api(p, { headers: { Accept: '*/*' } });
        const htmlOk = /\.js$/.test(p) ? html.status === 401 : html.status === 302 && html.headers.location === '/login';
        if (!htmlOk || js.status !== 401) bad.push(`${p} ${html.status}/${js.status}`);
      }
      check(`gated pages, scripts and folders (${SHELL.length + APPS.length}): a browser visit -> 302 /login, a script or fetch -> 401`, bad.length === 0, bad.join('; '));
      const leaked = [];
      for (const p of VARIANTS) {
        const r = await api(p, { headers: { Accept: '*/*' } });
        if (r.status === 200) leaked.push(`${p} ${r.status}`);
      }
      check(`other spellings (case, trailing dot/space, encoding, ::$DATA${plansShort ? ', 8.3 short names' : ''}; ${VARIANTS.length}): none served`, leaked.length === 0, leaked.join('; '));
      if (!plansShort) skipped('8.3 short names', 'short names are off on this volume');
      const open = [];
      for (const p of ['/login', '/affiliate/dashboard', '/sales-agent/dashboard', '/student/dashboard', '/admin/dashboard']) {
        const r = await api(p, { headers: { Accept: 'text/html' } });
        if (r.status !== 200 || /tst_session|csrf_hash/.test(r.text)) open.push(`${p} ${r.status}`);
      }
      check('React portal pages load their app shell (no data; the client guard and the API decide)', open.length === 0, open.join('; '));
    }

    begin('Gateway: signed in, without the application or the Super Admin role');
    {
      const bad = [];
      for (const k of ['admin', 'support', 'affiliate', 'agent', 'learner']) {
        for (const p of APPS) {
          const r = await api(p, { headers: { ...H(S[k]), Accept: 'text/html' } });
          if (r.status !== 403) bad.push(`${k} ${p} ${r.status}`);
        }
        for (const p of SHELL) {
          const r = await api(p, { headers: { ...H(S[k]), Accept: '*/*' } });
          if (r.status === 200) bad.push(`${k} ${p} ${r.status}`);
        }
      }
      check('every other role: gated folders -> 403 "no access" page; the WeSafety shell and scripts refused', bad.length === 0, bad.join('; '));
    }

    begin('Gateway: the Super Admin (WeSafety, Super Admin only)');
    {
      const bad = [];
      for (const p of [...SHELL, ...APPS]) {
        const r = await api(p, { headers: { ...H(sa), Accept: p.endsWith('/') || !/\.\w+$/.test(p) ? 'text/html' : '*/*' } });
        if (r.status !== 200) bad.push(`${p} ${r.status}`);
      }
      check('Super Admin: shell, scripts, gated folders and the customer plan files -> 200', bad.length === 0, bad.join('; '));
      exec('UPDATE users SET must_change_password = 1 WHERE email = ?', [A.sa]);
      restore.push(() => exec('UPDATE users SET must_change_password = 0 WHERE email = ?', [A.sa]));
      const d = await api('/dashboard', { headers: { ...H(sa), Accept: 'text/html' } });
      const c = await api('/customer-plans/hse-2026-source.json', { headers: { ...H(sa), Accept: '*/*' } });
      exec('UPDATE users SET must_change_password = 0 WHERE email = ?', [A.sa]);
      restore.pop();
      check('a Super Admin with a pending password change gets neither (302 / 403)', d.status === 302 && c.status === 403, `${d.status}/${c.status}`);
      const hidden = [];
      for (const p of ['/.htaccess', '/.HTACCESS', '/%2ehtaccess', '/iso/.htaccess', '/customer-plans/.htaccess', '/learner/.htaccess', '/customers/.htaccess', '/v42/.htaccess', '/.htaccess.', ...(plansShort ? [`/${plansShort}/.htaccess`] : [])]) {
        const r = await api(p, { headers: { ...H(sa), Accept: '*/*' } });
        if (r.status !== 404 || /Require all denied/.test(r.text)) hidden.push(`${p} ${r.status}`);
      }
      check('hidden files are never served, not even to the Super Admin (404)', hidden.length === 0, hidden.join('; '));
      const iso = await api('/iso/', { headers: { ...H(sa), Accept: 'text/html' } });
      check('ISO stays a Super Admin review demo (served to the Super Admin only, status not_ready)', iso.status === 200, `${iso.status}`);
    }

    begin('WeSafety backend (audited, not built)');
    {
      const r1 = await api('/api/culture/assessments', { headers: H(sa) });
      const r2 = await api('/api/culture/assessments', { method: 'POST', headers: H(sa, true), body: {} });
      check('the WeSafety shell\'s /api/culture/* backend does not exist (404); nothing was invented', r1.status === 404 && r2.status === 404, `${r1.status}/${r2.status}`);
      const routes = fs.readFileSync(path.join(API_ROOT, 'routes', 'api.php'), 'utf8');
      check('no /api/culture route in the API', !/\/api\/culture/.test(routes));
      const pub = await api('/shared-customers.js', { headers: { Accept: '*/*' } });
      check('public WeSafety assets are still served (no unrelated breakage)', pub.status === 200, `${pub.status}`);
    }

    begin('Frontend wiring (static)');
    {
      const guards = {
        'components/admin/AdminShell.tsx': 'getAdminSession', 'components/sales-agent/SalesAgentShell.tsx': 'getSalesAgentSession',
        'components/affiliate/AffiliateShell.tsx': 'getAffiliateSession', 'components/student/StudentShell.tsx': 'getStudentSession',
        'components/layout/SuperAdminGate.tsx': 'getSuperAdminSession',
      };
      const missing = Object.entries(guards).filter(([f, getter]) => {
        const s = read(f);
        const i = s.indexOf('restoreSession().then(');
        return i < 0 || s.indexOf(`${getter}()`, i) < 0;
      }).map(([f]) => f);
      check('all five portal guards ask restoreSession() before reading the local copy', missing.length === 0, missing.join(','));
      const signOuts = { 'lib/adminAuth.ts': 'signOutAdmin', 'lib/affiliateAuth.ts': 'signOutAffiliate', 'lib/salesAgentAuth.ts': 'signOutSalesAgent', 'lib/studentAuth.ts': 'signOutStudent', 'lib/superAdminAuth.ts': 'signOutSuperAdmin' };
      const notAwaited = Object.entries(signOuts).filter(([f, fn]) => {
        const s = read(f);
        const body = s.slice(s.indexOf(`export function ${fn}`), s.indexOf('}', s.indexOf(`export function ${fn}`)) + 1);
        return !/: Promise<boolean>/.test(body) || !/return endApiSession\(\)/.test(body) || /void authApi\.logout/.test(body);
      }).map(([f]) => f);
      check('every portal sign-out returns the API\'s answer (endApiSession) instead of firing and forgetting', notAwaited.length === 0, notAwaited.join(','));
      const sync = read('components/auth/ApiSessionSync.tsx');
      check('the session sync ends the session on a 401 from its refresh and checks application access there',
        /e\.status === 401 && currentRole\(\) === role\) endSession\(role\)/.test(sync) && /applicationClosed\(user, next\)/.test(sync) && /mayHaveApiSession\(\)/.test(sync));
      const restoreSrc = read('lib/sessionRestore.ts');
      check('a restore waits for a sign-out in progress and needs the CSRF cookie the API sets with the session',
        /await signOutSettled\(\)/.test(restoreSrc) && /hasCsrfCookie\(\)/.test(restoreSrc));
      const shells = ['components/affiliate/AffiliateShell.tsx', 'components/student/StudentShell.tsx'].filter((f) => !/onSessionChanged\(/.test(read(f)));
      check('Affiliate and Learner portals follow session changes like Admin and Sales Agent', shells.length === 0, shells.join(','));
    }

    begin('Apache (direct file access, local/test configuration)');
    if (!APACHE_BASE) {
      skipped('Apache probes', 'APACHE_BASE not set');
    } else {
      const P = '/apps/wesafety/public';
      const base = await apache(`${P}/shared-customers.js`, { headers: { Accept: '*/*' } });
      if (base.status !== 200) {
        check('Apache reachable and serving the public WeSafety files', false, `${base.status}`);
      } else {
        check('Apache serves ordinary public WeSafety files (parity with the gateway)', true);
        const denied = ['/index.html', '/INDEX.HTML', '/index.html.', '/index.html%20', '/wesafety-platform-integrated.js', '/WESAFETY-PLATFORM-INTEGRATED.JS', '/tst-kpi-module.js',
          '/culture-plan-intake-model.js', '/culture-plan-intake-model.js.', ...(modelShort ? [`/${modelShort}`] : []),
          '/customer-plans/hse-2026-source.json', '/customer-plans/hse-objective-action-plan-2026-rev01.docx', '/Customer-Plans/HSE_Objectives_2026.xlsx', ...(plansShort ? [`/${plansShort}/hse-2026-source.json`] : []),
          '/iso/', '/iso/index.html', '/v42/index.html', '/customers/', '/customers/index.html', '/learner/', '/learner/index.html', '/LEARNER/INDEX.HTML',
          '/.htaccess', '/iso/.htaccess', '/'];
        const served = [];
        for (const p of denied) {
          const r = await apache(P + p, { headers: { Accept: '*/*' } });
          if (r.status === 200 || (r.status >= 200 && r.status < 300)) served.push(`${p} ${r.status}`);
        }
        check(`Apache: shell, gated scripts, gated folders, customer plans, hidden files and the folder listing refused (${denied.length} URLs, every spelling)`, served.length === 0, served.join('; '));
        const stream = await apache(`${P}/index.html::$DATA`, { headers: { Accept: '*/*' } });
        check('Apache: NTFS stream spelling refused', stream.status !== 200, `${stream.status}`);
      }
    }
  } catch (e) {
    check('suite ran to completion', false, e.stack || e.message);
  } finally {
    begin('Clean-up and leak check');
    for (const fn of restore.reverse()) { try { await fn(); } catch { /* keep going */ } }
    const now = rolePerms('support');
    check('Support\'s permissions are back to the starting list', arr(now) === arr(supportStart), `${now.length}/${supportStart.length}`);
    const leaked = bodies.filter((b) => /password_hash|token_hash|csrf_hash|SQLSTATE|Stack trace/.test(b) || tokens.some((t) => b.includes(t)));
    check('no API response contained a session token, password hash, token hash or internal error text', leaked.length === 0, `${leaked.length}`);
    try { execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' }); check('fixtures removed', Number(q("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@sec-test.invalid' AND deleted_at IS NULL")[0].n) === 0); } catch (e) { check('fixtures removed', false, e.message); }
    const out = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-5-test-results.json');
    fs.writeFileSync(out, JSON.stringify({ suite: 'Stage 1.3.5 portal integration', base: BASE, apache: APACHE_BASE || null, ranAt: new Date().toISOString(), pass, fail, skip, results }, null, 2));
    console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped. Results: ${path.relative(ROOT, out)}`);
    process.exit(fail ? 1 : 0);
  }
})();
