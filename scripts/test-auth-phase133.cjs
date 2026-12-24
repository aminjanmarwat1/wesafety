/**
 * Stage 1.3.3 suite: application access control (deny by default, Super Admin management, API and URL
 * enforcement). Black box against a LOCAL stack (Node proxy BASE_URL -> PHP API -> MySQL); nothing mocked.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-auth-phase133.cjs
 *
 * The process environment must point PHP (fixtures, DB checks) at the same TEST database as the stack.
 * SIDE EFFECTS (test database only): temporary @sec-test.invalid accounts, their application overrides and
 * login attempts (removed), and temporary changes to role defaults / application status that the suite
 * restores. Never run it against production.
 * Output: console + docs/architecture/phase-1-3-3-test-results.json. Exit 1 if any check FAILS.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');

if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(BASE).hostname) && process.env.ALLOW_NON_LOOPBACK !== '1') {
  console.error('Refusing to run against a non-loopback BASE_URL (this suite writes test data).');
  process.exit(2);
}

const bodies = [];
async function api(p, opts = {}) {
  const first = await once(p, opts);
  if (typeof first.status === 'number') return first;
  await new Promise((r) => setTimeout(r, 500));
  return once(p, opts);
}
function once(p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const u = new URL(BASE);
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
const cookieOf = (set, name) => ((([].concat(set || [])).find((c) => c.startsWith(name + '=')) || '').split(';')[0]).slice(name.length + 1);

let pass = 0, fail = 0;
const results = [];
let section = '';
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
  return !!ok;
}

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
const userId = (email) => Number(q('SELECT id FROM users WHERE email = ?', [email])[0].id);
const slugs = (u) => (u.applications || []).map((a) => a.slug);
const arr = JSON.stringify;
const ALL_APPS = ['admin', 'affiliate', 'sales_agent', 'learner', 'wesafety', 'customer', 'iso'];
const removeDefault = (role, app) => exec('DELETE ra FROM role_applications ra JOIN roles r ON r.id = ra.role_id JOIN applications a ON a.id = ra.application_id WHERE r.slug = ? AND a.slug = ?', [role, app]);
const addDefault = (role, app) => exec('INSERT IGNORE INTO role_applications (role_id, application_id) SELECT r.id, a.id FROM roles r, applications a WHERE r.slug = ? AND a.slug = ?', [role, app]);

(async () => {
  console.log(`Stage 1.3.3 application-access suite against ${BASE}`);
  if (typeof (await api('/api/health')).status !== 'number') { console.error('Stack not reachable'); process.exit(2); }
  let fx;
  const restore = [];
  try {
    fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
    resetAttempts();
    const PW = fx.password, A = fx.accounts;
    const login = async (email, extra = {}, password = PW) => {
      const r = await api('/api/auth/login', { method: 'POST', body: { email, password, entry: 'common', ...extra } });
      return { r, token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf'), user: r.json()?.data?.user || {} };
    };
    const H = (s, csrf = false) => ({ Cookie: `tst_session=${s.token}`, ...(csrf ? { 'X-CSRF-Token': s.csrf } : {}) });
    const me = async (s) => (await api('/api/auth/me', { headers: H(s) }));
    const sa = await login(A.sa);
    const set = (email, app, access, confirm = false, session = sa) =>
      api(`/api/users/${uuidOf(email)}/applications/${app}`, { method: 'PUT', headers: H(session, true), body: { access, confirm } });
    // A learner, created through the public sign-up.
    const tag = crypto.randomBytes(3).toString('hex');
    const learnerPw = 'P133-' + crypto.randomBytes(9).toString('base64url') + 'aA1!';
    const learnerEmail = `learner_${tag}@sec-test.invalid`;
    await api('/api/auth/register', { method: 'POST', body: { firstName: 'Sec', lastName: 'Learner', email: learnerEmail, phone: '+923001234567', password: learnerPw } });
    const OWN = { admin: '/api/students', support: '/api/students', finance: '/api/payouts', marketing: '/api/affiliates', affiliate: '/api/affiliates/me', agent: '/api/sales/dashboard', learner: '/api/learner/dashboard' };
    const APP_OF = { admin: 'admin', support: 'admin', finance: 'admin', marketing: 'admin', affiliate: 'affiliate', agent: 'sales_agent', learner: 'learner' };
    const S = {};
    for (const k of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) S[k] = await login(A[k]);
    S.learner = await login(learnerEmail, {}, learnerPw);
    A.learner = learnerEmail;

    begin('Schema, catalogue and defaults');
    {
      const tables = q("SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('applications','role_applications','user_applications') ORDER BY 1").map((r) => r.t);
      check('applications, role_applications and user_applications exist', arr(tables) === arr(['applications', 'role_applications', 'user_applications']), arr(tables));
      const apps = q('SELECT slug, status, portal FROM applications ORDER BY sort_order');
      check('7 applications; Customer and ISO are not ready, the rest active',
        arr(apps.map((a) => a.slug)) === arr(ALL_APPS) && apps.filter((a) => a.status === 'not_ready').map((a) => a.slug).join() === 'customer,iso' && apps.filter((a) => a.status === 'active').length === 5, arr(apps));
      const defs = q('SELECT r.slug AS role, a.slug AS app FROM role_applications ra JOIN roles r ON r.id = ra.role_id JOIN applications a ON a.id = ra.application_id ORDER BY r.id').map((x) => `${x.role}:${x.app}`);
      check('role defaults reproduce today\'s access (8 roles, one application each)',
        arr(defs) === arr(['super_admin:wesafety', 'admin:admin', 'sales_agent:sales_agent', 'affiliate:affiliate', 'student:learner', 'support:admin', 'finance:admin', 'marketing:admin']), arr(defs));
      const uq = q("SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_applications' AND INDEX_NAME = 'uq_user_applications_user_app'")[0].n;
      check('one override per (user, application): unique key', Number(uq) === 2, `${uq}`);
      const cat = await api('/api/applications', { headers: H(sa) });
      check('GET /api/applications (Super Admin): 7 entries with default roles', cat.status === 200 && cat.json()?.data?.length === 7 && arr(cat.json().data.find((a) => a.slug === 'admin').defaultRoles) === arr(['admin', 'support', 'finance', 'marketing']), `status ${cat.status}`);
    }

    begin('Existing access preserved (authorized application access)');
    for (const k of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent', 'learner']) {
      const u = S[k].user;
      const r = await api(OWN[k], { headers: H(S[k]) });
      check(`${k}: signs in; application ${APP_OF[k]}; applications [${APP_OF[k]}]; own API ${OWN[k]} 200`,
        S[k].r.status === 200 && u.application === APP_OF[k] && arr(slugs(u)) === arr([APP_OF[k]]) && r.status === 200, `${S[k].r.status} ${arr(slugs(u))} ${r.status}`);
    }
    {
      check('Super Admin: every application (incl. not-ready ones, for review)', arr(slugs(sa.user).sort()) === arr([...ALL_APPS].sort()) && sa.user.application === 'wesafety', arr(slugs(sa.user)));
      const shell = await api('/dashboard', { headers: { ...H(sa), Accept: 'text/html' } });
      check('Super Admin: WeSafety dashboard served by the gate', shell.status === 200 && shell.text.includes('wesafety-platform-integrated.js'), `status ${shell.status}`);
    }

    begin('Revoked access (API enforcement, existing sessions, sign-in)');
    {
      const noConfirm = await set(A.support, 'admin', 'revoke');
      check('revoking the application someone signs in to needs confirmation (409)', noConfirm.status === 409 && noConfirm.json()?.code === 'confirmation_required', `status ${noConfirm.status}`);
      const rv = await set(A.support, 'admin', 'revoke', true);
      check('Super Admin revokes Admin portal for Support -> 200', rv.status === 200 && rv.json()?.data?.applications?.find((a) => a.slug === 'admin')?.reason === 'revoked', `status ${rv.status}`);
      const api1 = await api('/api/students', { headers: H(S.support) });
      check('existing Support session: module API -> 403 application_access_denied', api1.status === 403 && api1.json()?.code === 'application_access_denied', `status ${api1.status}`);
      const other = await api('/api/notifications', { headers: H(S.support) });
      check('…every other API too (notifications) -> 403', other.status === 403, `status ${other.status}`);
      const m = await me(S.support);
      check('/api/auth/me still answers (so the portal can explain): application admin, applications []',
        m.status === 200 && m.json()?.data?.user?.application === 'admin' && arr(slugs(m.json().data.user)) === '[]', `status ${m.status}`);
      resetAttempts();
      const again = await login(A.support);
      check('new sign-in -> 403 application_access_denied, no session', again.r.status === 403 && again.r.json()?.code === 'application_access_denied' && !again.token, `status ${again.r.status}`);
      const audit = q("SELECT metadata FROM user_activity_logs WHERE action = 'applications.access_revoked' AND target_id = ? ORDER BY id DESC LIMIT 1", [userId(A.support)]);
      const meta = audit[0] ? JSON.parse(audit[0].metadata) : {};
      check('revocation audited with access before and after', meta.application === 'admin' && meta.before?.access === true && meta.after?.access === false && meta.after?.override === 'revoke', arr(meta));
      const out = await api('/api/auth/logout', { method: 'POST', headers: H(S.support, true), body: {} });
      check('the revoked user can still sign out (200)', out.status === 200, `status ${out.status}`);
      const rs = await set(A.support, 'admin', 'default');
      resetAttempts();
      S.support = await login(A.support);
      check('reset to role defaults -> access back (sign-in 200, Students 200); audited',
        rs.status === 200 && S.support.r.status === 200 && (await api('/api/students', { headers: H(S.support) })).status === 200 && q("SELECT COUNT(*) AS n FROM user_activity_logs WHERE action = 'applications.access_reset' AND target_id = ?", [userId(A.support)])[0].n > 0,
        `status ${rs.status}/${S.support.r.status}`);
      for (const k of ['affiliate', 'agent', 'learner']) {
        const r = await set(A[k], APP_OF[k], 'revoke', true);
        const blocked = await api(OWN[k], { headers: H(S[k]) });
        await set(A[k], APP_OF[k], 'default');
        const back = await api(OWN[k], { headers: H(S[k]) });
        check(`${k}: revoke ${APP_OF[k]} -> own API 403; reset -> 200 again`, r.status === 200 && blocked.status === 403 && blocked.json()?.code === 'application_access_denied' && back.status === 200, `${r.status}/${blocked.status}/${back.status}`);
      }
    }

    begin('Deny by default: role permissions alone open nothing');
    {
      removeDefault('marketing', 'admin');
      restore.push(() => addDefault('marketing', 'admin'));
      resetAttempts();
      const m = await login(A.marketing);
      const view = (await api(`/api/users/${uuidOf(A.marketing)}/applications`, { headers: H(sa) })).json()?.data || {};
      check('Marketing keeps its permissions but no Admin-portal default: sign-in 403 application_access_denied',
        m.r.status === 403 && m.r.json()?.code === 'application_access_denied', `status ${m.r.status}`);
      check('…its live session is refused too (Affiliates 403)', (await api('/api/affiliates', { headers: H(S.marketing) })).status === 403);
      check('…the Super Admin sees why: not_granted', view.applications?.find((a) => a.slug === 'admin')?.reason === 'not_granted');
      const g = await set(A.marketing, 'admin', 'grant');
      resetAttempts();
      const m2 = await login(A.marketing);
      check('an individual grant opens it (sign-in 200, source granted, Affiliates 200)',
        g.status === 200 && m2.r.status === 200 && (await api('/api/affiliates', { headers: H(m2) })).status === 200 && g.json()?.data?.applications?.find((a) => a.slug === 'admin')?.source === 'granted', `${g.status}/${m2.r.status}`);
      S.marketing = m2;
      const dup = await set(A.marketing, 'admin', 'grant');
      check('granting again -> 409 already_granted', dup.status === 409 && dup.json()?.code === 'already_granted', `status ${dup.status}`);
      addDefault('marketing', 'admin');
      restore.pop();
      await set(A.marketing, 'admin', 'default');
    }

    begin('Unauthorized changes and privilege escalation');
    {
      for (const [app, code] of [['sales_agent', 'application_unavailable_for_role'], ['affiliate', 'application_unavailable_for_role'], ['wesafety', 'application_unavailable_for_role'], ['iso', 'application_not_ready'], ['customer', 'application_not_ready']]) {
        const r = await set(A.admin, app, 'grant');
        check(`granting ${app} to an Admin -> 422 ${code} (a grant never adds a role)`, r.status === 422 && r.json()?.code === code, `status ${r.status} ${r.json()?.code || ''}`);
      }
      const prot = await set(A.sa, 'wesafety', 'revoke', true);
      check("the Super Admin's access can't be changed (403 protected_account)", prot.status === 403 && prot.json()?.code === 'protected_account', `status ${prot.status}`);
      const bad = [];
      for (const [who, s] of [['admin', S.admin], ['support', S.support], ['finance', S.finance]]) {
        const a = await api('/api/applications', { headers: H(s) });
        const b = await api(`/api/users/${uuidOf(A.marketing)}/applications`, { headers: H(s) });
        const c = await set(A.marketing, 'admin', 'revoke', true, s);
        const d = await set(A[who], 'admin', 'grant', true, s); // their own access
        if ([a, b, c, d].some((x) => x.status !== 403)) bad.push(`${who}: ${a.status}/${b.status}/${c.status}/${d.status}`);
      }
      check('only the Super Admin can view or change application access (others 403, incl. their own)', bad.length === 0, bad.join('; '));
      const noCsrf = await api(`/api/users/${uuidOf(A.admin)}/applications/admin`, { method: 'PUT', headers: H(sa), body: { access: 'revoke', confirm: true } });
      check('change without the CSRF token -> 419', noCsrf.status === 419, `status ${noCsrf.status}`);
      check('unknown application -> 404', (await set(A.admin, 'nope', 'grant')).status === 404);
      check('unknown user -> 404', (await api(`/api/users/${crypto.randomUUID()}/applications/admin`, { method: 'PUT', headers: H(sa, true), body: { access: 'grant' } })).status === 404);
      check('invalid access value -> 422', (await set(A.admin, 'admin', 'everything')).status === 422);
      check('reset without an individual setting -> 409 no_override', (await set(A.admin, 'admin', 'default')).json()?.code === 'no_override');
      resetAttempts();
      const claim = await login(A.finance, { applications: ['wesafety', 'iso', 'customer'], application: 'wesafety' });
      check('applications claimed in the sign-in request are ignored', claim.r.status === 200 && arr(slugs(claim.user)) === arr(['admin']), arr(slugs(claim.user)));
      exec("INSERT INTO user_applications (user_id, application_id, access, assigned_at) SELECT ?, id, 'grant', UTC_TIMESTAMP() FROM applications WHERE slug IN ('wesafety','iso')", [userId(A.admin)]);
      const u = (await me(S.admin)).json()?.data?.user || {};
      const shell = await api('/dashboard', { headers: { ...H(S.admin), Accept: 'text/html' } });
      const iso = await api('/iso/', { headers: { ...H(S.admin), Accept: 'text/html' } });
      check('grants written straight to the database for WeSafety / ISO open nothing (applications [admin]; dashboard and /iso refused)',
        arr(slugs(u)) === arr(['admin']) && shell.status !== 200 && iso.status === 403, `${arr(slugs(u))} ${shell.status}/${iso.status}`);
      exec('DELETE FROM user_applications WHERE user_id = ?', [userId(A.admin)]);
    }

    begin('Application switched off, suspended users');
    {
      exec("UPDATE applications SET status = 'inactive' WHERE slug = 'affiliate'");
      restore.push(() => exec("UPDATE applications SET status = 'active' WHERE slug = 'affiliate'"));
      exec("INSERT INTO user_applications (user_id, application_id, access, assigned_at) SELECT ?, id, 'grant', UTC_TIMESTAMP() FROM applications WHERE slug = 'affiliate'", [userId(A.affiliate)]);
      const r = await api('/api/affiliates/me', { headers: H(S.affiliate) });
      resetAttempts();
      const l = await login(A.affiliate);
      check('an inactive application is closed even with an individual grant (API 403, sign-in 403)', r.status === 403 && l.r.status === 403, `${r.status}/${l.r.status}`);
      check('…the Super Admin is unaffected', (await api('/api/team', { headers: H(sa) })).status === 200);
      exec("UPDATE applications SET status = 'active' WHERE slug = 'affiliate'");
      restore.pop();
      exec('DELETE FROM user_applications WHERE user_id = ?', [userId(A.affiliate)]);
      check('…switched back on: the affiliate works again', (await api('/api/affiliates/me', { headers: H(S.affiliate) })).status === 200);
      exec("INSERT INTO user_applications (user_id, application_id, access, assigned_at) SELECT ?, id, 'grant', UTC_TIMESTAMP() FROM applications WHERE slug = 'admin'", [userId(A.suspended)]);
      resetAttempts();
      const s = await login(A.suspended);
      const live = await api('/api/auth/me', { headers: { Cookie: `tst_session=${fx.sessions.suspended}` } });
      check('a suspended account stays locked out even with an application grant (sign-in 403 account_inactive, session 401)',
        s.r.status === 403 && s.r.json()?.code === 'account_inactive' && live.status === 401, `${s.r.status}/${live.status}`);
    }

    begin('Multiple roles');
    {
      const g = await api(`/api/team/${uuidOf(A.support)}/roles`, { method: 'POST', headers: H(sa, true), body: { role: 'finance', confirm: true } });
      check('setup: Support + Finance (Stage 1.3.2)', g.status === 201, `status ${g.status}`);
      removeDefault('support', 'admin');
      restore.push(() => addDefault('support', 'admin'));
      const viaFinance = await api('/api/payouts', { headers: H(S.support) });
      check("Support's own default removed: still allowed through Finance's default (union of role defaults)", viaFinance.status === 200, `status ${viaFinance.status}`);
      removeDefault('finance', 'admin');
      restore.push(() => addDefault('finance', 'admin'));
      const none = await api('/api/payouts', { headers: H(S.support) });
      check('no role default left -> denied although both roles have permissions', none.status === 403 && none.json()?.code === 'application_access_denied', `status ${none.status}`);
      addDefault('finance', 'admin'); restore.pop();
      addDefault('support', 'admin'); restore.pop();
      await set(A.support, 'admin', 'revoke', true);
      const rev = await api('/api/payouts', { headers: H(S.support) });
      check('an individual revoke wins over every role default', rev.status === 403, `status ${rev.status}`);
      await set(A.support, 'admin', 'default');
      check('…reset: Support + Finance work again', (await api('/api/payouts', { headers: H(S.support) })).status === 200);
    }

    begin('Direct URLs (proxy)');
    {
      for (const p of ['/iso/', '/v42/', '/customers/', '/learner/', '/ISO/index.html', '/V42/index.html', '/Learner/', '/customers/index.html']) {
        const r = await api(p, { headers: { Accept: 'text/html' } });
        check(`anonymous ${p} -> sign-in redirect (302 /login), nothing served`, r.status === 302 && /\/login$/.test(r.headers.location || ''), `status ${r.status}`);
      }
      for (const p of ['/iso/', '/v42/', '/customers/', '/learner/']) {
        const r = await api(p, { headers: { ...H(S.admin), Accept: 'text/html' } });
        check(`Admin ${p} -> 403 "no access" page`, r.status === 403 && /access to this application/.test(r.text), `status ${r.status}`);
      }
      // /v42 is a plain folder: the proxy serves it by file name (/v42/ itself was never served).
      for (const p of ['/iso/', '/v42/index.html', '/customers/', '/learner/']) {
        const r = await api(p, { headers: { ...H(sa), Accept: 'text/html' } });
        check(`Super Admin ${p} -> 200 (review)`, r.status === 200 && /<html/i.test(r.text), `status ${r.status}`);
      }
      const staff = await api('/dashboard', { headers: { ...H(S.finance), Accept: 'text/html' } });
      check('staff /dashboard (WeSafety) still refused', staff.status === 302 || staff.status === 401, `status ${staff.status}`);
    }

    begin('Login and logout');
    {
      resetAttempts();
      const a = await login(A.agent);
      const out = await api('/api/auth/logout', { method: 'POST', headers: H(a, true), body: {} });
      check('sign-in and sign-out unchanged for an account with access', a.r.status === 200 && out.status === 200 && (await me(a)).status === 401);
      const pre = await api('/api/auth/me', { headers: { Cookie: `tst_session=${fx.sessions.adminPreexisting}` } });
      check('a session created before this change keeps working (application admin)', pre.status === 200 && pre.json()?.data?.user?.application === 'admin', `status ${pre.status}`);
    }
  } catch (e) {
    check('suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    for (const step of restore.reverse()) { try { step(); } catch { /* ignore */ } }
    try { exec("UPDATE applications SET status = 'active' WHERE slug IN ('admin','affiliate','sales_agent','learner','wesafety')"); } catch { /* ignore */ }
    try { resetAttempts(); } catch { /* ignore */ }
    try { execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' }); } catch (e) { console.error('WARNING: teardown failed: ' + e.message); }
  }

  begin('Leak check');
  const leaked = bodies.filter((b) => /password_hash|token_hash|SQLSTATE|Stack trace/.test(b));
  check('no API response contained a password hash, token hash or internal error text', leaked.length === 0, `${leaked.length}`);

  console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} checks`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'architecture', 'phase-1-3-3-test-results.json'),
    JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
