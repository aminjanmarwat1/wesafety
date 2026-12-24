/**
 * Stage 1.3.2 suite: multiple roles per user, role resolution and permission aggregation.
 * Black box against a LOCAL stack (Node proxy BASE_URL -> PHP API -> MySQL); nothing mocked.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-auth-phase132.cjs
 *
 * The process environment must point PHP (fixtures, DB checks) at the same TEST database as the stack.
 * SIDE EFFECTS (test database only): temporary @sec-test.invalid accounts and their role grants (removed by
 * security-fixtures.php teardown), login_attempts rows for those addresses, and role-status / account-status
 * toggles that the suite restores. Never run it against production.
 * Output: console + docs/architecture/phase-1-3-2-test-results.json. Exit 1 if any check FAILS.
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
const NONE = '999999999';

if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(BASE).hostname) && process.env.ALLOW_NON_LOOPBACK !== '1') {
  console.error('Refusing to run against a non-loopback BASE_URL (this suite writes test data).');
  process.exit(2);
}

// ------------------------------------------------------------------ http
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

// ------------------------------------------------------------------ reporting
let pass = 0, fail = 0;
const results = [];
let section = '';
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
  return !!ok;
}

// ------------------------------------------------------------------ test-database helpers
function phpCode(code) {
  const r = spawnSync(PHP, [], { input: code, encoding: 'utf8', env: process.env });
  if (r.status !== 0) throw new Error('php failed: ' + (r.stderr || r.stdout).slice(0, 400));
  return r.stdout;
}
const BOOT = `<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
const q = (sql, params = []) => JSON.parse(phpCode(`${BOOT} echo json_encode(DB::all(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)));`));
const exec = (sql, params = []) => phpCode(`${BOOT} DB::query(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)); echo 'ok';`);
const resetAttempts = () => exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
const rolePerms = (slugs) => q(`SELECT p.name FROM permissions p WHERE p.id IN (SELECT rp.permission_id FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.slug IN (${slugs.map(() => '?').join(',')})) ORDER BY p.id`, slugs).map((r) => r.name);
const uuidOf = (email) => q('SELECT uuid FROM users WHERE email = ?', [email])[0].uuid;
const userId = (email) => Number(q('SELECT id FROM users WHERE email = ?', [email])[0].id);
const roleId = (slug) => Number(q('SELECT id FROM roles WHERE slug = ?', [slug])[0].id);
const setRoleStatus = (slug, status) => exec('UPDATE roles SET status = ? WHERE slug = ?', [status, slug]);
const arr = (x) => JSON.stringify(x);

(async () => {
  console.log(`Stage 1.3.2 multi-role suite against ${BASE}`);
  if (typeof (await api('/api/health')).status !== 'number') { console.error('Stack not reachable'); process.exit(2); }

  const routesCode = `<?php final class R { public array $r = [];
      function add($m,$p,$h,$mw=[]){ $this->r[] = [$m,$p,array_values($mw)]; }
      function get($p,$h,$mw=[]){ $this->add('GET',$p,$h,$mw); } function post($p,$h,$mw=[]){ $this->add('POST',$p,$h,$mw); }
      function put($p,$h,$mw=[]){ $this->add('PUT',$p,$h,$mw); } function delete($p,$h,$mw=[]){ $this->add('DELETE',$p,$h,$mw); } }
    $router = new R(); require ${JSON.stringify(path.join(API_ROOT, 'routes', 'api.php').replace(/\\/g, '/'))}; echo json_encode($router->r);`;
  const routes = JSON.parse(phpCode(routesCode)).map(([method, pattern, mw]) => ({ method, pattern, mw, path: pattern.replace(/\{\w+\}/g, NONE) }));
  const SERVICE_RULES = [ // stricter-than-permission rules the services add (verified in Stage 1.3.1)
    { match: (p) => p.startsWith('/api/sales/'), allows: () => false },
    { match: (p) => p === '/api/referrals/rewards', allows: (perms) => perms.has('commissions.view') },
  ];

  let fx;
  const restore = []; // cleanup steps run in finally
  try {
    fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
    resetAttempts();
    const PW = fx.password, A = fx.accounts;
    const login = async (email, extra = {}) => {
      const r = await api('/api/auth/login', { method: 'POST', body: { email, password: PW, entry: 'common', ...extra } });
      return { r, token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf'), user: r.json()?.data?.user || {} };
    };
    const H = (s, withCsrf = false) => ({ Cookie: `tst_session=${s.token}`, ...(withCsrf ? { 'X-CSRF-Token': s.csrf } : {}) });
    const me = async (s) => (await api('/api/auth/me', { headers: H(s) })).json()?.data?.user || {};

    const sa = await login(A.sa);
    const S = {};
    for (const k of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) S[k] = await login(A[k]);
    const team = (email) => `/api/team/${uuidOf(email)}/roles`;
    const grant = (email, role, confirm = false, session = sa) => api(team(email), { method: 'POST', headers: H(session, true), body: { role, confirm } });
    const revoke = (email, role, session = sa) => api(`${team(email)}/${role}`, { method: 'DELETE', headers: H(session, true) });

    // ---------------------------------------------------------------- schema
    begin('Schema: user_roles and the Super Admin guard');
    {
      const cols = q("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_roles' ORDER BY ORDINAL_POSITION").map((r) => r.c);
      check('user_roles exists with id, user_id, role_id, assigned_by, assigned_at', arr(cols) === arr(['id', 'user_id', 'role_id', 'assigned_by', 'assigned_at']), arr(cols));
      const uq = q("SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_roles' AND INDEX_NAME = 'uq_user_roles_user_role' AND NON_UNIQUE = 0")[0].n;
      check('one row per (user, role): unique key present', Number(uq) === 2, `${uq} key columns`);
      const fks = q("SELECT CONSTRAINT_NAME AS c FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'user_roles' ORDER BY 1").map((r) => r.c);
      check('foreign keys to users (cascade), roles (restrict) and the assigner', fks.length === 3, arr(fks));
      const refused = phpCode(`${BOOT} try { DB::query("UPDATE roles SET status = 'inactive' WHERE slug = 'super_admin'"); echo 'updated'; } catch (Throwable $e) { echo 'refused'; }`);
      check('the database refuses to disable the Super Admin role (CHECK constraint)', refused.trim() === 'refused', refused.trim());
      const rows = Number(q('SELECT COUNT(*) AS n FROM user_roles')[0].n);
      check('existing accounts keep their single primary role (no rows copied or moved)', rows === 0, `${rows} rows`);
    }

    // ---------------------------------------------------------------- single-role users unchanged
    begin('Single-role users: unchanged access');
    for (const [k, slug, portal] of [['sa', 'super_admin', 'super_admin'], ['admin', 'admin', 'admin'], ['support', 'support', 'admin'], ['finance', 'finance', 'admin'], ['marketing', 'marketing', 'admin'], ['affiliate', 'affiliate', 'affiliate'], ['agent', 'sales_agent', 'sales_agent']]) {
      const u = k === 'sa' ? sa.user : S[k].user;
      check(`${k}: role ${slug}, roles [${slug}] (primary, granting), portals [${portal}]`,
        u.role === slug && u.roles?.length === 1 && u.roles[0].slug === slug && u.roles[0].primary && u.roles[0].granting && arr(u.portals) === arr([portal]) && u.portal === portal,
        arr({ role: u.role, roles: u.roles, portals: u.portals }));
      if (['admin', 'support', 'finance', 'marketing', 'agent'].includes(k)) {
        check(`${k}: permissions exactly the role's own, same order`, arr(u.permissions) === arr(rolePerms([slug])), `${u.permissions?.length}`);
      }
    }

    // ---------------------------------------------------------------- grants
    begin('Multiple roles: adding a role (Super Admin)');
    {
      const view = await api(team(A.support), { headers: H(sa) });
      const v = view.json()?.data || {};
      const addable = (v.assignable || []).map((a) => a.slug).sort();
      check('GET roles: primary listed, portals [admin], addable = admin, finance, marketing only',
        view.status === 200 && v.roles?.[0]?.slug === 'support' && v.roles?.[0]?.primary && arr(v.portals) === arr(['admin']) && arr(addable) === arr(['admin', 'finance', 'marketing']) && v.multiRole?.supported === true,
        arr({ status: view.status, addable, portals: v.portals }));
      const before = await me(S.support);
      // Finance brings payouts.approve / payouts.process (sensitive): refused until confirmed.
      const unconfirmed = await grant(A.support, 'finance', false);
      check('adding Finance without confirm -> 409 confirmation_required naming payouts.approve, nothing granted',
        unconfirmed.status === 409 && unconfirmed.json()?.code === 'confirmation_required' && unconfirmed.text.includes('payouts.approve') && (await me(S.support)).roles.length === 1,
        `status ${unconfirmed.status}`);
      const g = await grant(A.support, 'finance', true);
      const gd = g.json()?.data || {};
      check('add Finance to Support -> 201, Finance now granting', g.status === 201 && gd.roles?.some((r) => r.slug === 'finance' && r.granting && !r.primary), `status ${g.status} ${g.json()?.code || ''}`);
      const after = await me(S.support);
      const union = rolePerms(['support', 'finance']);
      check("Support's EXISTING session now has the union of Support + Finance permissions (no re-login)",
        arr(after.permissions) === arr(union) && after.permissions.length > before.permissions.length, `${before.permissions?.length} -> ${after.permissions?.length} (expected ${union.length})`);
      check('`role` stays the primary role; roles lists both; session stays common', after.role === 'support' && after.roles?.length === 2 && after.session?.portal === 'common', arr({ role: after.role, roles: after.roles?.map((r) => r.slug) }));
      const payouts = await api('/api/payouts', { headers: H(S.support) });
      const students = await api('/api/students', { headers: H(S.support) });
      const affiliates = await api('/api/affiliates', { headers: H(S.support) });
      check('module access follows the union: Payouts (Finance) 200, Students (Support) 200, Affiliates (neither) 403',
        payouts.status === 200 && students.status === 200 && affiliates.status === 403, `${payouts.status}/${students.status}/${affiliates.status}`);
      const audit = q("SELECT metadata FROM user_activity_logs WHERE action = 'team.role_granted' AND target_id = ? ORDER BY id DESC LIMIT 1", [userId(A.support)]);
      const meta = audit[0] ? JSON.parse(audit[0].metadata) : {};
      check('grant audited (team.role_granted) with the resulting role combination', meta.role === 'finance' && arr(meta.roles) === arr(['support', 'finance']) && arr(meta.portals) === arr(['admin']), arr(meta));
      const noConfirm = await grant(A.support, 'admin', false);
      check('adding Admin (sensitive permissions) without confirm -> 409 confirmation_required, nothing granted',
        noConfirm.status === 409 && noConfirm.json()?.code === 'confirmation_required' && /delete|refund|import/.test(noConfirm.text) && !(await me(S.support)).roles.some((r) => r.slug === 'admin'), `status ${noConfirm.status}`);
    }

    begin('Duplicate assignments');
    {
      const again = await grant(A.support, 'finance', true);
      check('adding Finance again -> 409 duplicate_role', again.status === 409 && again.json()?.code === 'duplicate_role', `status ${again.status}`);
      const primary = await grant(A.support, 'support', true);
      check('adding the primary role -> 409 duplicate_role', primary.status === 409 && primary.json()?.code === 'duplicate_role', `status ${primary.status}`);
      const [p1, p2] = await Promise.all([grant(A.support, 'marketing', true), grant(A.support, 'marketing', true)]);
      const codes = [p1.status, p2.status].sort();
      const n = Number(q('SELECT COUNT(*) AS n FROM user_roles WHERE user_id = ? AND role_id = ?', [userId(A.support), roleId('marketing')])[0].n);
      check('two parallel identical grants -> one 201, one 409; exactly one row', arr(codes) === arr([201, 409]) && n === 1, `${codes} rows=${n}`);
    }

    // ---------------------------------------------------------------- aggregation & Super Admin isolation
    begin('Permission aggregation and Super Admin isolation');
    {
      const g = await grant(A.support, 'admin', true);
      check('adding Admin with confirm -> 201 (Support now holds Support + Finance + Marketing + Admin)', g.status === 201, `status ${g.status} ${g.json()?.code || ''}`);
      const u = await me(S.support);
      const union = rolePerms(['support', 'finance', 'marketing', 'admin']);
      check('permissions = exact union of the four roles', arr(u.permissions) === arr(union), `${u.permissions?.length} vs ${union.length}`);
      check('no team.* or roles.* permission, role is not super_admin, session stays common',
        !u.permissions.some((p) => /^(team|roles)\./.test(p)) && u.role === 'support' && u.session?.portal === 'common');
      const bad = [];
      for (const p of ['/api/team', '/api/roles', '/api/permissions', '/api/settings/mail', '/api/lms/settings', team(A.marketing)]) {
        const r = await api(p, { headers: H(S.support) });
        if (r.status !== 403) bad.push(`${p} -> ${r.status}`);
      }
      check('all staff roles combined still get 403 on every Super-Admin-only route (incl. role management)', bad.length === 0, bad.join('; '));
      const perms = new Set(u.permissions);
      const allowed = (r) => !r.mw.includes('auth:super_admin') && r.mw.filter((m) => m.startsWith('can:')).every((m) => perms.has(m.slice(4))) && SERVICE_RULES.filter((x) => x.match(r.pattern)).every((x) => x.allows(perms));
      const wrong = [];
      let open = 0, refused = 0;
      for (const r of routes.filter((x) => x.method === 'GET' && !x.pattern.includes('{') && x.mw.some((m) => m.startsWith('can:') || m === 'auth:super_admin'))) {
        const res = await api(r.path, { headers: H(S.support) });
        if (allowed(r)) { open++; if (res.status === 401 || res.status === 403 || res.status >= 500) wrong.push(`refused/err ${r.pattern} -> ${res.status}`); }
        else { refused++; if (res.status !== 403) wrong.push(`opened ${r.pattern} -> ${res.status}`); }
      }
      check(`combined-role matrix: ${open} permitted module GETs open, ${refused} others 403`, wrong.length === 0, wrong.slice(0, 6).join('; '));
      const leaks = [];
      let n = 0;
      for (const r of routes.filter((x) => x.method !== 'GET' && x.mw.some((m) => m.startsWith('can:') || m === 'auth:super_admin') && !allowed(x))) {
        n++;
        const res = await api(r.path, { method: r.method, headers: H(S.support, true), body: {} });
        if (res.status !== 403) leaks.push(`${r.method} ${r.pattern} -> ${res.status}`);
      }
      check(`all ${n} state-changing routes outside the combined permissions -> 403`, leaks.length === 0, leaks.slice(0, 6).join('; '));
    }

    // ---------------------------------------------------------------- unauthorized assignment
    begin('Unauthorized role assignment');
    {
      const bad = [];
      for (const [who, s] of [['admin', S.admin], ['support (holds Admin as additional role)', S.support], ['finance', S.finance]]) {
        const v = await api(team(A.marketing), { headers: H(s) });
        const g = await grant(A.marketing, 'finance', true, s);
        const d = await revoke(A.support, 'finance', s);
        if (v.status !== 403 || g.status !== 403 || d.status !== 403) bad.push(`${who}: ${v.status}/${g.status}/${d.status}`);
      }
      check('only the Super Admin can view, add or remove roles (others 403)', bad.length === 0, bad.join('; '));
      for (const role of ['super_admin', 'sales_agent', 'affiliate', 'student', 'no_such_role']) {
        const r = await grant(A.marketing, role, true);
        check(`Super Admin adding "${role}" as an additional role -> 422`, r.status === 422, `status ${r.status} ${r.json()?.code || ''}`);
      }
      for (const [label, email] of [['the Super Admin account', A.sa], ['an affiliate (not a team member)', A.affiliate]]) {
        const r = await grant(email, 'finance', true);
        check(`adding a role to ${label} -> 404`, r.status === 404, `status ${r.status}`);
      }
      const agent = await grant(A.agent, 'support', true);
      check('adding a staff role to a Sales Agent -> 422 multi_role_unsupported (segregation of duties)', agent.status === 422 && agent.json()?.code === 'multi_role_unsupported', `status ${agent.status}`);
      const av = (await api(team(A.agent), { headers: H(sa) })).json()?.data || {};
      check('GET roles for a Sales Agent: multi-role not supported, nothing addable', av.multiRole?.supported === false && (av.assignable || []).length === 0);
      const noCsrf = await api(team(A.marketing), { method: 'POST', headers: H(sa), body: { role: 'finance', confirm: true } });
      check('adding a role without the CSRF token -> 419', noCsrf.status === 419, `status ${noCsrf.status}`);
      resetAttempts();
      const claim = await login(A.marketing, { roles: ['super_admin', 'admin'], role: 'super_admin' });
      check('roles claimed in the sign-in request are ignored', claim.r.status === 200 && arr(claim.user.roles?.map((r) => r.slug)) === arr(['marketing']) && claim.user.role === 'marketing', arr(claim.user.roles));
      S.marketing = claim;
    }

    begin('Grants written directly to the database (bypassing the API) never grant');
    {
      const before = await me(S.marketing);
      exec('INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, UTC_TIMESTAMP())', [userId(A.marketing), roleId('super_admin')]);
      const u = await me(S.marketing);
      const t = await api('/api/team', { headers: H(S.marketing) });
      const sr = u.roles?.find((r) => r.slug === 'super_admin');
      check('Super Admin role as an additional role: listed as not granting, no new permission, /api/team 403',
        sr && !sr.granting && arr(u.permissions) === arr(before.permissions) && t.status === 403, arr({ sr, team: t.status }));
      const sav = (await api(team(A.marketing), { headers: H(sa) })).json()?.data || {};
      check('…the Super Admin sees why (reason: protected)', sav.roles?.find((r) => r.slug === 'super_admin')?.reason === 'protected');
      exec('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [userId(A.marketing), roleId('super_admin')]);

      exec('INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, UTC_TIMESTAMP())', [userId(A.agent), roleId('support')]);
      const ag = await me(S.agent);
      const st = await api('/api/students', { headers: H(S.agent) });
      check('staff role on a Sales Agent (cross-portal): not granting, portals stay [sales_agent], Students 403',
        ag.roles?.find((r) => r.slug === 'support')?.granting === false && arr(ag.portals) === arr(['sales_agent']) && arr(ag.permissions) === arr(rolePerms(['sales_agent'])) && st.status === 403, arr({ portals: ag.portals, students: st.status }));
      exec('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [userId(A.agent), roleId('support')]);

      exec('INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, UTC_TIMESTAMP())', [userId(A.sa), roleId('finance')]);
      const s = await me(sa);
      check('additional role on the Super Admin: ignored (super_admin_exclusive), Super Admin unchanged',
        s.role === 'super_admin' && s.roles?.find((r) => r.slug === 'finance')?.granting === false && arr(s.portals) === arr(['super_admin']));
      exec('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [userId(A.sa), roleId('finance')]);
    }

    // ---------------------------------------------------------------- disabled roles
    begin('Disabled roles grant nothing');
    {
      const g = await grant(A.marketing, 'finance', true);
      check('setup: Marketing + Finance', g.status === 201, `status ${g.status}`);
      check('…Payouts open for Marketing via Finance', (await api('/api/payouts', { headers: H(S.marketing) })).status === 200);
      setRoleStatus('finance', 'inactive');
      restore.push(() => setRoleStatus('finance', 'active'));
      const u = await me(S.marketing);
      const p = await api('/api/payouts', { headers: H(S.marketing) });
      check('Finance disabled: Marketing loses Finance permissions immediately (Payouts 403)',
        p.status === 403 && arr(u.permissions) === arr(rolePerms(['marketing'])) && u.roles?.find((r) => r.slug === 'finance')?.granting === false, `payouts ${p.status}`);
      const add = await grant(A.admin, 'finance', true);
      check('a disabled role cannot be added (422)', add.status === 422, `status ${add.status}`);
      resetAttempts();
      const fin = await login(A.finance);
      check('an account whose only role is disabled cannot sign in (403 no_portal)', fin.r.status === 403 && fin.r.json()?.code === 'no_portal', `status ${fin.r.status}`);
      const live = await api('/api/auth/me', { headers: H(S.finance) });
      check("…and its live session is refused (403 no_portal)", live.status === 403 && live.json()?.code === 'no_portal', `status ${live.status}`);
      setRoleStatus('finance', 'active');
      restore.pop();
      check('Finance re-enabled: Marketing has Payouts again', (await api('/api/payouts', { headers: H(S.marketing) })).status === 200);
      setRoleStatus('marketing', 'inactive');
      restore.push(() => setRoleStatus('marketing', 'active'));
      resetAttempts();
      const m = await login(A.marketing);
      check('primary role disabled but an additional role active: signs in to the Admin portal with only the active role\'s permissions',
        m.r.status === 200 && m.user.portal === 'admin' && arr(m.user.permissions) === arr(rolePerms(['finance'])), `status ${m.r.status} ${arr(m.user.permissions?.length)}`);
      setRoleStatus('marketing', 'active');
      restore.pop();
    }

    // ---------------------------------------------------------------- removal
    begin('Removing roles');
    {
      const r = await revoke(A.marketing, 'finance');
      check('remove Finance from Marketing -> 200', r.status === 200 && !r.json()?.data?.roles?.some((x) => x.slug === 'finance'), `status ${r.status}`);
      const p = await api('/api/payouts', { headers: H(S.marketing) });
      check('…effective immediately in the existing session (Payouts 403)', p.status === 403, `status ${p.status}`);
      const audit = q("SELECT metadata FROM user_activity_logs WHERE action = 'team.role_revoked' AND target_id = ? ORDER BY id DESC LIMIT 1", [userId(A.marketing)]);
      check('removal audited (team.role_revoked) with the resulting roles', audit[0] && JSON.parse(audit[0].metadata).role === 'finance' && arr(JSON.parse(audit[0].metadata).roles) === arr(['marketing']));
      const primary = await revoke(A.marketing, 'marketing');
      check('removing the primary role -> 409 primary_role', primary.status === 409 && primary.json()?.code === 'primary_role', `status ${primary.status}`);
      const missing = await revoke(A.marketing, 'support');
      check('removing a role that is not assigned -> 404', missing.status === 404, `status ${missing.status}`);
      const unknown = await revoke(A.marketing, 'no_such_role');
      check('removing an unknown role -> 404', unknown.status === 404, `status ${unknown.status}`);
      exec("UPDATE users SET status = 'inactive' WHERE email = ?", [A.admin]);
      restore.push(() => exec("UPDATE users SET status = 'active' WHERE email = ?", [A.admin]));
      const last = await revoke(A.support, 'admin');
      check('removing Admin from the last active Admin-role holder -> 409 last_admin', last.status === 409 && last.json()?.code === 'last_admin', `status ${last.status}`);
      exec("UPDATE users SET status = 'active' WHERE email = ?", [A.admin]);
      restore.pop();
      const ok = await revoke(A.support, 'admin');
      check('with another active Admin, removing it works -> 200', ok.status === 200, `status ${ok.status}`);
    }

    // ---------------------------------------------------------------- primary role change keeps the table clean
    begin('Primary role change (existing Edit) cleans up grants');
    {
      const member = (await api(`/api/team/${uuidOf(A.support)}`, { headers: H(sa) })).json()?.data?.member || {};
      const body = (role) => ({ name: member.name, email: member.email, phone: '+923001234567', department: 'finance', jobTitle: 'Test', role, status: 'active' });
      const toFinance = await api(`/api/team/${uuidOf(A.support)}`, { method: 'PUT', headers: H(sa, true), body: body('finance') });
      const left = q('SELECT r.slug FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? ORDER BY r.slug', [userId(A.support)]).map((x) => x.slug);
      check('primary Support -> Finance: the Finance grant is removed (now primary), Marketing stays', toFinance.status === 200 && arr(left) === arr(['marketing']), `status ${toFinance.status} ${arr(left)}`);
      const toAgent = await api(`/api/team/${uuidOf(A.support)}`, { method: 'PUT', headers: H(sa, true), body: body('sales_agent') });
      const after = q('SELECT COUNT(*) AS n FROM user_roles WHERE user_id = ?', [userId(A.support)])[0].n;
      check('primary -> Sales Agent: Admin-portal grants removed (cross-portal never kept)', toAgent.status === 200 && Number(after) === 0, `status ${toAgent.status} rows=${after}`);
      const audit = q("SELECT COUNT(*) AS n FROM user_activity_logs WHERE action = 'team.role_revoked' AND target_id = ? AND metadata LIKE '%primary_role_changed%'", [userId(A.support)])[0].n;
      check('…each removal audited (reason primary_role_changed)', Number(audit) === 2, `${audit}`);
      const old = await api('/api/auth/me', { headers: H(S.support) });
      check('…and, as before, a primary-role change signs the member out (401)', old.status === 401, `status ${old.status}`);
    }

    // ---------------------------------------------------------------- sessions, login, logout
    begin('Session persistence, login and logout with multiple roles');
    {
      resetAttempts();
      await grant(A.admin, 'finance', true);
      const a = await login(A.admin);
      check('multi-role sign-in: 200, role = primary (admin), roles [admin, finance], portals [admin]',
        a.r.status === 200 && a.user.role === 'admin' && arr(a.user.roles?.map((r) => r.slug)) === arr(['admin', 'finance']) && arr(a.user.portals) === arr(['admin']));
      let same = true;
      for (let i = 0; i < 3; i++) same = same && arr((await me(a)).permissions) === arr(a.user.permissions);
      check('the session keeps the same resolved permissions across requests', same);
      const pre = await api('/api/auth/me', { headers: { Cookie: `tst_session=${fx.sessions.adminPreexisting}` } });
      check('a session created before this change (inserted directly) sees the new roles too', pre.status === 200 && pre.json()?.data?.user?.roles?.length === 2, `status ${pre.status}`);
      const b = await login(A.admin); // second device
      const out = await api('/api/auth/logout', { method: 'POST', headers: H(a, true), body: {} });
      check('logout -> 200, that cookie is dead, the other device stays signed in',
        out.status === 200 && (await api('/api/auth/me', { headers: H(a) })).status === 401 && (await api('/api/auth/me', { headers: H(b) })).status === 200);
      const g = await grant(A.marketing, 'support', false);
      check('a role without sensitive permissions (Support) needs no confirmation -> 201; Super Admin Team still works',
        g.status === 201 && (await api('/api/team', { headers: H(sa) })).status === 200, `status ${g.status}`);
    }
  } catch (e) {
    check('suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    for (const step of restore.reverse()) { try { step(); } catch { /* ignore */ } }
    try { setRoleStatus('finance', 'active'); setRoleStatus('marketing', 'active'); } catch { /* ignore */ }
    try { resetAttempts(); } catch { /* ignore */ }
    try { execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' }); } catch (e) { console.error('WARNING: teardown failed: ' + e.message); }
  }

  begin('Leak check');
  const leaked = bodies.filter((b) => /password_hash|token_hash|SQLSTATE|Stack trace/.test(b));
  check('no API response contained a password hash, token hash or internal error text', leaked.length === 0, `${leaked.length}`);

  console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} checks`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'architecture', 'phase-1-3-2-test-results.json'),
    JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
