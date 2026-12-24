/**
 * Phase 1.3.1 suite: data-driven portal routing, Support/Finance/Marketing in the Admin portal,
 * and the single centralized sign-in request. Black box against a LOCAL stack (nothing mocked):
 * the Node proxy (BASE_URL) -> PHP API -> MySQL.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-auth-phase131.cjs
 *
 * Optional environment:
 *   NO_STAFF_API_URL  a second PHP instance on the SAME database started with STAFF_PORTAL_ENABLED=false
 *                     (e.g. http://127.0.0.1:8132): checks that the switch closes sign-in and live sessions.
 *   PHP_BIN           PHP CLI (default C:\xampp\php\php.exe). The process environment must point the PHP
 *                     fixture script at the same TEST database as the stack (DB_* variables).
 *   ALLOW_NON_LOOPBACK=1  required to target anything but localhost (don't: it writes test data).
 *
 * SIDE EFFECTS (test database only): temporary @sec-test.invalid accounts (removed by
 * security-fixtures.php teardown) and login_attempts rows for those addresses (cleared by this suite).
 * Output: console + docs/architecture/phase-1-3-1-test-results.json. Exit 1 if any check FAILS.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const NO_STAFF = (process.env.NO_STAFF_API_URL || '').replace(/\/+$/, '');
const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const NONE = '999999999';

if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(BASE).hostname) && process.env.ALLOW_NON_LOOPBACK !== '1') {
  console.error('Refusing to run against a non-loopback BASE_URL (this suite writes test data).');
  process.exit(2);
}

// ------------------------------------------------------------------ http
const bodies = []; // every API response body, for the leak check
async function request(base, p, opts = {}) {
  const first = await requestOnce(base, p, opts);
  if (typeof first.status === 'number') return first;
  await new Promise((r) => setTimeout(r, 500));
  return requestOnce(base, p, opts);
}
function requestOnce(base, p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const u = new URL(base);
    const h = { Accept: 'application/json', ...headers };
    let payload = null;
    if (body !== undefined) { payload = Buffer.from(JSON.stringify(body)); h['Content-Type'] = 'application/json'; h['Content-Length'] = payload.length; }
    const r = http.request({ method, hostname: u.hostname, port: u.port || 80, path: p, headers: h, agent: false }, (res) => {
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
const api = (p, o) => request(BASE, p, o);
const cookieOf = (set, name) => ((([].concat(set || [])).find((c) => c.startsWith(name + '=')) || '').split(';')[0]).slice(name.length + 1);
const rawCookie = (set, name) => ([].concat(set || [])).find((c) => c.startsWith(name + '=')) || '';

// ------------------------------------------------------------------ reporting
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

// ------------------------------------------------------------------ local helpers (test database)
function phpCode(code) {
  const r = spawnSync(PHP, [], { input: code, encoding: 'utf8', env: process.env });
  if (r.status !== 0) throw new Error('php failed: ' + (r.stderr || r.stdout).slice(0, 300));
  return r.stdout;
}
const BOOT = `<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
function dbJson(sql, params = []) {
  return JSON.parse(phpCode(`${BOOT} echo json_encode(DB::all(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)));`));
}
const attemptsFor = (email) => Number(dbJson('SELECT COUNT(*) AS n FROM login_attempts WHERE email = ?', [email])[0].n);
/** Clears only this suite's own failed-attempt rows (test addresses), so the per-IP limit isn't reached. */
const resetAttempts = () => phpCode(`${BOOT} DB::query("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");`);
const permissionsOf = (slug) => dbJson('SELECT p.name FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id JOIN roles r ON r.id = rp.role_id WHERE r.slug = ? ORDER BY p.name', [slug]).map((r) => r.name);

function base32(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) { const v = A.indexOf(c); if (v >= 0) bits += v.toString(2).padStart(5, '0'); }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totp(secret, at = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = crypto.createHmac('sha1', base32(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}

const EXPECT = {
  sa: { role: 'super_admin', portal: 'super_admin', home: '/dashboard', session: 'super_admin' },
  admin: { role: 'admin', portal: 'admin', home: '/admin/dashboard', session: 'common' },
  support: { role: 'support', portal: 'admin', home: '/admin/dashboard', session: 'common' },
  finance: { role: 'finance', portal: 'admin', home: '/admin/dashboard', session: 'common' },
  marketing: { role: 'marketing', portal: 'admin', home: '/admin/dashboard', session: 'common' },
  affiliate: { role: 'affiliate', portal: 'affiliate', home: '/affiliate/dashboard', session: 'common' },
  agent: { role: 'sales_agent', portal: 'sales_agent', home: '/sales-agent/dashboard', session: 'common' },
};

(async () => {
  console.log(`Phase 1.3.1 portal-routing suite against ${BASE}${NO_STAFF ? ' | staff-disabled API ' + NO_STAFF : ''}`);
  const health = await api('/api/health');
  if (typeof health.status !== 'number') { console.error('Stack not reachable'); process.exit(2); }

  // Route table (read-only recording router), for the data-driven permission matrix.
  const routesCode = `<?php final class R { public array $r = [];
      function add($m,$p,$h,$mw=[]){ $this->r[] = [$m,$p,array_values($mw)]; }
      function get($p,$h,$mw=[]){ $this->add('GET',$p,$h,$mw); } function post($p,$h,$mw=[]){ $this->add('POST',$p,$h,$mw); }
      function put($p,$h,$mw=[]){ $this->add('PUT',$p,$h,$mw); } function delete($p,$h,$mw=[]){ $this->add('DELETE',$p,$h,$mw); } }
    $router = new R(); require ${JSON.stringify(path.join(API_ROOT, 'routes', 'api.php').replace(/\\/g, '/'))}; echo json_encode($router->r);`;
  const routes = JSON.parse(phpCode(routesCode)).map(([method, pattern, mw]) => ({ method, pattern, mw, path: pattern.replace(/\{\w+\}/g, NONE) }));

  let fx;
  const sessions = {}; // key -> {token, csrf}
  try {
    fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
    resetAttempts();
    const PW = fx.password, A = fx.accounts;
    const login = (email, extra = {}, headers = {}) => api('/api/auth/login', { method: 'POST', headers, body: { email, password: PW, rememberMe: false, secondFactor: '', ...extra } });

    // ---------------------------------------------------------------- 1-7. sign-in for every portal role
    begin('1-7. One sign-in request for every role (POST /api/auth/login {entry:"common"})');
    for (const key of ['sa', 'admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) {
      const e = EXPECT[key];
      const r = await login(A[key], { entry: 'common' });
      const u = r.json()?.data?.user || {};
      const token = cookieOf(r.headers['set-cookie'], 'tst_session');
      const csrf = cookieOf(r.headers['set-cookie'], 'tst_csrf');
      sessions[key] = { token, csrf };
      check(`${key}: signs in (200)`, r.status === 200, `status ${r.status} ${r.json()?.code || ''}`);
      check(`${key}: role ${e.role} -> portal ${e.portal}, home ${e.home}, ${e.session} session`,
        u.role === e.role && u.portal === e.portal && u.home === e.home && u.session?.portal === e.session,
        JSON.stringify({ role: u.role, portal: u.portal, home: u.home, session: u.session?.portal }));
      check(`${key}: session cookie is HttpOnly and its value is not in the response body`,
        /httponly/i.test(rawCookie(r.headers['set-cookie'], 'tst_session')) && token.length === 64 && !r.text.includes(token) && !/password_hash|"password"/.test(r.text));
      const me = await api('/api/auth/me', { headers: { Cookie: `tst_session=${token}` } });
      check(`${key}: /api/auth/me reports the same portal`, me.status === 200 && me.json()?.data?.user?.portal === e.portal, `status ${me.status}`);
    }
    for (const key of ['support', 'finance', 'marketing']) {
      const me = (await api('/api/auth/me', { headers: { Cookie: `tst_session=${sessions[key].token}` } })).json()?.data?.user || {};
      const db = permissionsOf(key);
      check(`${key}: permissions are exactly the role's own (${db.length}), no Super Admin permission`,
        JSON.stringify([...(me.permissions || [])].sort()) === JSON.stringify(db) && !(me.permissions || []).some((p) => /^(team|roles)\./.test(p)),
        `${(me.permissions || []).length} vs ${db.length}`);
    }
    {
      const tag = crypto.randomBytes(3).toString('hex');
      const pw = 'P131-' + crypto.randomBytes(9).toString('base64url') + 'aA1!';
      const email = `learner_${tag}@sec-test.invalid`;
      const reg = await api('/api/auth/register', { method: 'POST', body: { firstName: 'Sec', lastName: 'Learner', email, phone: '+923001234567', password: pw } });
      check('learner: sign-up response carries portal student', (reg.status === 200 || reg.status === 201) && reg.json()?.data?.user?.portal === 'student', `status ${reg.status}`);
      const r = await api('/api/auth/login', { method: 'POST', body: { email, password: pw, entry: 'common' } });
      sessions.learner = { token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf') };
      check('learner: signs in with the same request, portal student, home /student/dashboard',
        r.status === 200 && r.json()?.data?.user?.portal === 'student' && r.json()?.data?.user?.home === '/student/dashboard', `status ${r.status}`);
    }

    begin('1. Super Admin routing preserved');
    {
      const viaAdmin = await login(A.sa, { entry: 'admin' });
      check('Super Admin signs in on the private /admin page (entry admin) with a super_admin session',
        viaAdmin.status === 200 && viaAdmin.json()?.data?.user?.session?.portal === 'super_admin', `status ${viaAdmin.status}`);
      const legacy = await api('/api/auth/admin-login', { method: 'POST', body: { email: A.sa, password: PW } });
      check('legacy POST /api/auth/admin-login still signs the Super Admin in', legacy.status === 200 && legacy.json()?.data?.user?.portal === 'super_admin', `status ${legacy.status}`);
      const shell = await api('/dashboard', { headers: { Cookie: `tst_session=${sessions.sa.token}`, Accept: 'text/html' } });
      check('Super Admin session (from /login) opens the WeSafety central dashboard through the proxy gate',
        shell.status === 200 && shell.text.includes('wesafety-platform-integrated.js'), `status ${shell.status}`);
      const team = await api('/api/team', { headers: { Cookie: `tst_session=${sessions.sa.token}` } });
      check('Super Admin keeps Super-Admin-only API access (/api/team 200)', team.status === 200, `status ${team.status}`);
    }

    begin('5. Backward compatibility of the sign-in contract');
    {
      resetAttempts();
      const legacyAdmin = await login(A.admin); // no entry: older clients
      check('legacy /api/auth/login (no entry): Admin still signs in, response keeps role/permissions/session fields',
        legacyAdmin.status === 200 && ['id', 'name', 'email', 'role', 'roleName', 'permissions', 'mustChangePassword', 'profile', 'session'].every((k) => k in (legacyAdmin.json()?.data?.user || {})) && typeof legacyAdmin.json()?.data?.csrfToken === 'string',
        `status ${legacyAdmin.status}`);
      const legacySa = await login(A.sa);
      check('legacy /api/auth/login (no entry): Super Admin still gets the generic 401 (private login not revealed)',
        legacySa.status === 401 && legacySa.json()?.code === 'invalid_credentials', `status ${legacySa.status}`);
      const legacyAgent = await login(A.agent);
      check('legacy /api/auth/login: Sales Agent still signs in', legacyAgent.status === 200, `status ${legacyAgent.status}`);
      const legacyAff = await login(A.affiliate);
      check('legacy /api/auth/login: Affiliate still signs in', legacyAff.status === 200, `status ${legacyAff.status}`);
      const pre = await api('/api/auth/me', { headers: { Cookie: `tst_session=${fx.sessions.adminPreexisting}` } });
      check('a session created before this change (inserted directly) is still valid', pre.status === 200 && pre.json()?.data?.user?.portal === 'admin', `status ${pre.status}`);
    }

    // ---------------------------------------------------------------- 10. portal rules at sign-in
    begin('10a. Sign-in pages only open their own portals (no role can be claimed by the client)');
    resetAttempts();
    for (const key of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) {
      const r = await login(A[key], { entry: 'admin' });
      check(`${key}: private Super Admin page (entry admin) -> 403 wrong_portal, no session`,
        r.status === 403 && r.json()?.code === 'wrong_portal' && !cookieOf(r.headers['set-cookie'], 'tst_session'), `status ${r.status} ${r.json()?.code || ''}`);
    }
    resetAttempts();
    {
      const r = await api('/api/auth/admin-login', { method: 'POST', body: { email: A.support, password: PW } });
      check('support: legacy admin-login -> 403 wrong_portal', r.status === 403 && r.json()?.code === 'wrong_portal', `status ${r.status}`);
      const bad = await login(A.admin, { entry: 'super_admin' });
      check('an unknown entry value -> 422, no session', bad.status === 422 && !cookieOf(bad.headers['set-cookie'], 'tst_session'), `status ${bad.status}`);
      const obj = await login(A.admin, { entry: { x: 1 } });
      check('a non-string entry is not a crash (treated as the older contract)', obj.status === 200, `status ${obj.status}`);
      const tamper = await login(A.support, { entry: 'common', role: 'super_admin', portal: 'super_admin', roleId: 1, sessionPortal: 'super_admin' });
      const tu = tamper.json()?.data?.user || {};
      check('role/portal fields in the request are ignored (Support stays Support, common session)',
        tamper.status === 200 && tu.role === 'support' && tu.portal === 'admin' && tu.session?.portal === 'common', JSON.stringify({ role: tu.role, portal: tu.portal, s: tu.session?.portal }));
      const tteam = await api('/api/team', { headers: { Cookie: `tst_session=${cookieOf(tamper.headers['set-cookie'], 'tst_session')}` } });
      check('…and that session cannot reach Super-Admin-only routes', tteam.status === 403, `status ${tteam.status}`);
    }

    // ---------------------------------------------------------------- 8. invalid password (+ single attempt)
    begin('8. Invalid password: one request, one recorded attempt');
    resetAttempts();
    {
      const before = attemptsFor(A.sa);
      const r = await api('/api/auth/login', { method: 'POST', body: { email: A.sa, password: 'wrong-' + PW, entry: 'common' } });
      const after = attemptsFor(A.sa);
      check('wrong password at /login -> 401 invalid_credentials, no session', r.status === 401 && r.json()?.code === 'invalid_credentials' && !cookieOf(r.headers['set-cookie'], 'tst_session'), `status ${r.status}`);
      check('…recorded exactly once (the old client retry counted it twice)', after - before === 1, `${before} -> ${after}`);
      const r2 = await api('/api/auth/login', { method: 'POST', body: { email: A.support, password: 'wrong-' + PW, entry: 'common' } });
      check('wrong password for a staff account -> same generic 401', r2.status === 401 && r2.json()?.message === r.json()?.message, `status ${r2.status}`);
      const r3 = await api('/api/auth/login', { method: 'POST', body: { email: `nobody_${crypto.randomBytes(3).toString('hex')}@sec-test.invalid`, password: PW, entry: 'common' } });
      check('unknown e-mail -> same generic 401 (no account enumeration)', r3.status === 401 && r3.json()?.message === r.json()?.message, `status ${r3.status}`);
    }

    // ---------------------------------------------------------------- 9. suspended
    begin('9. Suspended account');
    resetAttempts();
    {
      const r = await login(A.suspended, { entry: 'common' });
      check('suspended account with the right password -> 403 account_inactive, no session',
        r.status === 403 && r.json()?.code === 'account_inactive' && !cookieOf(r.headers['set-cookie'], 'tst_session'), `status ${r.status} ${r.json()?.code || ''}`);
      const s = await api('/api/auth/me', { headers: { Cookie: `tst_session=${fx.sessions.suspended}` } });
      check('a live session of a suspended account is refused (401)', s.status === 401, `status ${s.status}`);
    }

    // ---------------------------------------------------------------- 10b. portal-level access on the API
    begin('10b. Unauthorized portal access (direct API requests)');
    const S = (key) => ({ Cookie: `tst_session=${sessions[key].token}` });
    for (const key of ['admin', 'support', 'finance', 'marketing']) {
      const bad = [];
      for (const p of ['/api/team', '/api/roles', '/api/permissions', '/api/settings/mail', '/api/reports/reconciliation', '/api/lms/settings']) {
        const r = await api(p, { headers: S(key) });
        if (r.status !== 403) bad.push(`${p} -> ${r.status}`);
      }
      check(`${key}: Super-Admin-only routes -> 403`, bad.length === 0, bad.join('; '));
    }
    for (const key of ['support', 'finance', 'marketing']) {
      const learner = await api('/api/learner/dashboard', { headers: S(key) });
      const shell = await api('/dashboard', { headers: { ...S(key), Accept: 'text/html' } });
      const bridge = await api('/wesafety-platform-integrated.js', { headers: S(key) });
      check(`${key}: learner portal API refused`, learner.status === 403, `status ${learner.status}`);
      check(`${key}: WeSafety central dashboard (Super Admin) refused by the gate`, (shell.status === 302 || shell.status === 401) && !shell.text.includes('wesafety-platform-integrated.js'), `status ${shell.status}`);
      check(`${key}: gated bridge script refused`, bridge.status === 401, `status ${bridge.status}`);
    }
    for (const key of ['affiliate', 'agent', 'learner']) {
      const bad = [];
      for (const p of ['/api/students', '/api/payouts', '/api/support/inbox', '/api/wallets', '/api/team']) {
        const r = await api(p, { headers: S(key) });
        if (r.status !== 403) bad.push(`${p} -> ${r.status}`);
      }
      check(`${key}: Admin-portal module APIs refused (403)`, bad.length === 0, bad.join('; '));
    }

    // ---------------------------------------------------------------- 11. module matrix from the database
    begin('11. Admin-portal module access follows each role\'s permissions (data-driven matrix)');
    const getPermRoutes = routes.filter((r) => r.method === 'GET' && !r.pattern.includes('{') && r.mw.some((m) => m.startsWith('can:') || m === 'auth:super_admin'));
    const unsafePermRoutes = routes.filter((r) => r.method !== 'GET' && r.mw.some((m) => m.startsWith('can:') || m === 'auth:super_admin'));
    // Rules the services add on top of a route's `can:` (verified in code, stricter than the permission):
    // the Sales Agent portal's own API needs the sales_agent role (SalesService::agentId), and referral
    // rewards also need commissions.view (ReferralRewardService::rewards).
    const SERVICE_RULES = [
      { match: (p) => p.startsWith('/api/sales/'), allows: (key) => key === 'agent' },
      { match: (p) => p === '/api/referrals/rewards', allows: (_key, perms) => perms.has('commissions.view') },
    ];
    for (const key of ['admin', 'support', 'finance', 'marketing']) {
      const perms = new Set(permissionsOf(EXPECT[key].role));
      const allowedFor = (r) => !r.mw.includes('auth:super_admin')
        && r.mw.filter((m) => m.startsWith('can:')).every((m) => perms.has(m.slice(4)))
        && SERVICE_RULES.filter((x) => x.match(r.pattern)).every((x) => x.allows(key, perms));
      const wrongAllow = [], wrongDeny = [], errors = [];
      let allowed = 0, denied = 0;
      for (const r of getPermRoutes) {
        const res = await api(r.path, { headers: S(key) });
        if (allowedFor(r)) { allowed++; if (res.status === 401 || res.status === 403) wrongDeny.push(`${r.pattern} -> ${res.status}`); else if (res.status >= 500) errors.push(`${r.pattern} -> ${res.status}`); }
        else { denied++; if (res.status !== 403) wrongAllow.push(`${r.pattern} -> ${res.status}`); }
      }
      check(`${key}: ${allowed} permitted module GETs open, ${denied} others -> 403`, wrongAllow.length === 0 && wrongDeny.length === 0,
        [...wrongAllow.map((x) => 'opened: ' + x), ...wrongDeny.map((x) => 'refused: ' + x)].slice(0, 6).join('; '));
      check(`${key}: no server error on the permitted module GETs`, errors.length === 0, errors.slice(0, 5).join('; '));
      if (key === 'admin') continue; // no unsafe calls with a role that holds the permission (side effects)
      const leaks = [];
      let n = 0;
      for (const r of unsafePermRoutes.filter((x) => !allowedFor(x))) {
        n++;
        const res = await api(r.path, { method: r.method, headers: { ...S(key), 'X-CSRF-Token': sessions[key].csrf }, body: {} });
        if (res.status !== 403) leaks.push(`${r.method} ${r.pattern} -> ${res.status}`);
      }
      check(`${key}: all ${n} state-changing routes outside its permissions -> 403 (valid CSRF sent)`, leaks.length === 0, leaks.slice(0, 6).join('; '));
    }

    // ---------------------------------------------------------------- 12. missing / invalid session
    begin('12. Missing or invalid session');
    for (const [label, h] of [['no cookie', {}], ['forged token', { Cookie: 'tst_session=' + crypto.randomBytes(32).toString('hex') }], ['malformed token', { Cookie: 'tst_session=abc' }]]) {
      const me = await api('/api/auth/me', { headers: h });
      const st = await api('/api/students', { headers: h });
      check(`${label}: /api/auth/me and /api/students -> 401`, me.status === 401 && st.status === 401, `${me.status}/${st.status}`);
    }

    // ---------------------------------------------------------------- 13. CSRF
    begin('13. CSRF protection on staff sessions');
    {
      const noHdr = await api('/api/auth/logout', { method: 'POST', headers: S('support'), body: {} });
      check('support: logout without X-CSRF-Token -> 419', noHdr.status === 419, `status ${noHdr.status}`);
      const wrong = await api('/api/account/preferences', { method: 'PUT', headers: { ...S('finance'), 'X-CSRF-Token': crypto.randomBytes(32).toString('hex') }, body: {} });
      check('finance: state change with a wrong token -> 419', wrong.status === 419, `status ${wrong.status}`);
      const other = await api('/api/account/preferences', { method: 'PUT', headers: { ...S('marketing'), 'X-CSRF-Token': sessions.support.csrf }, body: {} });
      check("marketing: another session's CSRF token -> 419", other.status === 419, `status ${other.status}`);
      const still = await api('/api/auth/me', { headers: S('support') });
      check('support: session survives the refused requests', still.status === 200, `status ${still.status}`);
    }

    // ---------------------------------------------------------------- 14. two-factor authentication
    begin('14. Two-factor authentication through the single sign-in');
    resetAttempts();
    {
      const none = await login(A.mfa, { entry: 'common' });
      check('2FA account without a code -> 428 mfa_required, no session', none.status === 428 && none.json()?.code === 'mfa_required' && !cookieOf(none.headers['set-cookie'], 'tst_session'), `status ${none.status}`);
      const wrong = await login(A.mfa, { entry: 'common', secondFactor: totp(fx.mfa.secret) === '000000' ? '111111' : '000000' });
      check('wrong code -> 401 mfa_invalid, no session', wrong.status === 401 && wrong.json()?.code === 'mfa_invalid' && !cookieOf(wrong.headers['set-cookie'], 'tst_session'), `status ${wrong.status}`);
      const code = totp(fx.mfa.secret);
      const ok = await login(A.mfa, { entry: 'common', secondFactor: code });
      check('current authenticator code -> 200, Admin portal (Finance)', ok.status === 200 && ok.json()?.data?.user?.portal === 'admin', `status ${ok.status} ${ok.json()?.code || ''}`);
      const replay = await login(A.mfa, { entry: 'common', secondFactor: code });
      check('the same code again (replay) -> 401 mfa_invalid', replay.status === 401 && replay.json()?.code === 'mfa_invalid', `status ${replay.status}`);
      const rec = await login(A.mfa, { entry: 'common', secondFactor: fx.mfa.recovery });
      check('single-use recovery code -> 200', rec.status === 200, `status ${rec.status}`);
      const recAgain = await login(A.mfa, { entry: 'common', secondFactor: fx.mfa.recovery });
      check('the same recovery code again -> 401', recAgain.status === 401, `status ${recAgain.status}`);
    }

    // ---------------------------------------------------------------- 15. session persistence
    begin('15. Session persistence');
    resetAttempts();
    {
      const rem = await login(A.marketing, { entry: 'common', rememberMe: true });
      const remCookie = rawCookie(rem.headers['set-cookie'], 'tst_session');
      const t = cookieOf(rem.headers['set-cookie'], 'tst_session');
      check('"remember me": persistent cookie (Expires/Max-Age) and session.remember = true',
        rem.status === 200 && /expires=|max-age=/i.test(remCookie) && rem.json()?.data?.user?.session?.remember === true, remCookie.replace(/tst_session=[^;]+/, 'tst_session=<redacted>'));
      const days = (Date.parse(rem.json()?.data?.user?.session?.expiresAt) - Date.now()) / 86400000;
      check('…expires in about 30 days', days > 29 && days <= 30.01, `${days.toFixed(2)} days`);
      let okAll = true;
      for (let i = 0; i < 3; i++) okAll = okAll && (await api('/api/auth/me', { headers: { Cookie: `tst_session=${t}` } })).status === 200;
      check('…the same session keeps working across requests', okAll);
      const plain = await login(A.marketing, { entry: 'common', rememberMe: false });
      const plainCookie = rawCookie(plain.headers['set-cookie'], 'tst_session');
      check('without "remember me": browser-session cookie (no Expires) and session.remember = false',
        plain.status === 200 && !/expires=|max-age=/i.test(plainCookie) && plain.json()?.data?.user?.session?.remember === false);
      const first = await login(A.agent, { entry: 'common' });
      const oldToken = cookieOf(first.headers['set-cookie'], 'tst_session');
      const second = await login(A.agent, { entry: 'common' }, { Cookie: `tst_session=${oldToken}` });
      const oldNow = await api('/api/auth/me', { headers: { Cookie: `tst_session=${oldToken}` } });
      check('signing in again in the same browser replaces that browser\'s session (old token -> 401)', second.status === 200 && oldNow.status === 401, `${second.status}/${oldNow.status}`);
    }

    // ---------------------------------------------------------------- 16. logout
    begin('16. Logout');
    resetAttempts();
    {
      const a = await login(A.support, { entry: 'common' });
      const b = await login(A.support, { entry: 'common' }); // a second device
      const ta = cookieOf(a.headers['set-cookie'], 'tst_session'), ca = cookieOf(a.headers['set-cookie'], 'tst_csrf');
      const tb = cookieOf(b.headers['set-cookie'], 'tst_session');
      const out = await api('/api/auth/logout', { method: 'POST', headers: { Cookie: `tst_session=${ta}`, 'X-CSRF-Token': ca }, body: {} });
      check('logout with the CSRF token -> 200', out.status === 200, `status ${out.status}`);
      const after = await api('/api/auth/me', { headers: { Cookie: `tst_session=${ta}` } });
      check('the signed-out cookie no longer works (401)', after.status === 401, `status ${after.status}`);
      const adminApi = await api('/api/students', { headers: { Cookie: `tst_session=${ta}` } });
      check('…not even for module APIs', adminApi.status === 401, `status ${adminApi.status}`);
      const other = await api('/api/auth/me', { headers: { Cookie: `tst_session=${tb}` } });
      check("the same user's other device stays signed in", other.status === 200, `status ${other.status}`);
    }

    // ---------------------------------------------------------------- staff switch (second API instance)
    begin('Rollout switch: STAFF_PORTAL_ENABLED=false');
    if (NO_STAFF) {
      resetAttempts();
      const s = await request(NO_STAFF, '/api/auth/login', { method: 'POST', body: { email: A.finance, password: PW, entry: 'common' } });
      check('with the switch off, Finance sign-in -> 403 no_portal', s.status === 403 && s.json()?.code === 'no_portal', `status ${s.status}`);
      const live = await request(NO_STAFF, '/api/auth/me', { headers: S('marketing') });
      check("…and Marketing's live session is refused (403 no_portal)", live.status === 403 && live.json()?.code === 'no_portal', `status ${live.status}`);
      const out = await request(NO_STAFF, '/api/auth/logout', { method: 'POST', headers: { ...S('marketing'), 'X-CSRF-Token': sessions.marketing.csrf }, body: {} });
      check('…sign-out still works', out.status === 200, `status ${out.status}`);
      const adm = await request(NO_STAFF, '/api/auth/login', { method: 'POST', body: { email: A.admin, password: PW, entry: 'common' } });
      check('…Admin is unaffected', adm.status === 200 && adm.json()?.data?.user?.portal === 'admin', `status ${adm.status}`);
    } else skipped('staff switch', 'NO_STAFF_API_URL not set');

    // ---------------------------------------------------------------- throttling preserved (last: it locks an address)
    begin('Login throttling preserved');
    resetAttempts();
    {
      const email = `throttle_${crypto.randomBytes(3).toString('hex')}@sec-test.invalid`;
      const codes = [];
      for (let i = 0; i < 6; i++) codes.push((await api('/api/auth/login', { method: 'POST', body: { email, password: 'wrong-' + i, entry: 'common' } })).status);
      check('6th failed attempt for one address -> 429', codes.slice(0, 5).every((c) => c === 401) && codes[5] === 429, codes.join(','));
    }
  } catch (e) {
    check('suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    try { resetAttempts(); } catch { /* ignore */ }
    try { execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' }); } catch (e) { console.error('WARNING: teardown failed: ' + e.message); }
  }

  begin('Leak check');
  const tokens = Object.values(sessions).map((s) => s && s.token).filter((t) => t && t.length === 64);
  const leaked = bodies.filter((b) => tokens.some((t) => b.includes(t)) || /password_hash|SQLSTATE|Stack trace/.test(b));
  check('no API response contained a session token, password hash or internal error text', leaked.length === 0, `${leaked.length} responses`);

  console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped, ${pass + fail} checks`);
  const out = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-1-test-results.json');
  fs.writeFileSync(out, JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, noStaffApi: NO_STAFF || null, pass, fail, skip, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
