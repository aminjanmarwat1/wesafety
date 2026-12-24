/**
 * Stage 1.3.4 suite: centralized permission management (catalogue, Super Admin grant/revoke, backend
 * enforcement, multi-role aggregation, refusals, audit). Black box against a LOCAL stack (Node proxy
 * BASE_URL -> PHP API -> MySQL); nothing mocked.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-auth-phase134.cjs
 *
 * The process environment must point PHP (fixtures, DB checks) at the same TEST database as the stack.
 * SIDE EFFECTS (test database only): temporary @sec-test.invalid accounts (removed), audit rows, and
 * temporary changes to role permissions, role status and user_roles that the suite restores (each role's
 * permission list is compared with its starting list at the end). Never run it against production.
 * Output: console + docs/architecture/phase-1-3-4-test-results.json. Exit 1 if any check FAILS.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const SRC_ROOT = path.join(ROOT, 'apps', 'platform', 'src');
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
const roleId = (slug) => Number(q('SELECT id FROM roles WHERE slug = ?', [slug])[0].id);
const rolePerms = (slug) => q('SELECT p.name FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id JOIN roles r ON r.id = rp.role_id WHERE r.slug = ? ORDER BY p.name', [slug]).map((r) => r.name);
const insertGrant = (slug, perm) => exec('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.slug = ? AND p.name = ?', [slug, perm]);
const deleteGrant = (slug, perm) => exec('DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id WHERE r.slug = ? AND p.name = ?', [slug, perm]);
const lastAudit = (action, roleSlug) => q("SELECT id, user_id, description, metadata FROM user_activity_logs WHERE action = ? AND target_type = 'role' AND target_id = ? ORDER BY id DESC LIMIT 1", [action, roleId(roleSlug)])[0];
const auditCount = (roleSlug) => Number(q("SELECT COUNT(*) AS n FROM user_activity_logs WHERE target_type = 'role' AND target_id = ? AND action LIKE 'roles.%'", [roleId(roleSlug)])[0].n);
const arr = JSON.stringify;
const ROLES = ['super_admin', 'admin', 'sales_agent', 'affiliate', 'student', 'support', 'finance', 'marketing'];

/** Every file under dir with one of the extensions. */
function files(dir, exts) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p, exts));
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

(async () => {
  console.log(`Stage 1.3.4 permission-management suite against ${BASE}`);
  if (typeof (await api('/api/health')).status !== 'number') { console.error('Stack not reachable'); process.exit(2); }
  let fx;
  const restore = [];
  const startPerms = Object.fromEntries(ROLES.map((r) => [r, rolePerms(r)]));
  try {
    fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
    resetAttempts();
    const PW = fx.password, A = fx.accounts;
    const login = async (email, password = PW) => {
      const r = await api('/api/auth/login', { method: 'POST', body: { email, password, entry: 'common' } });
      return { r, token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf'), user: r.json()?.data?.user || {} };
    };
    const H = (s, csrf = false) => ({ Cookie: `tst_session=${s.token}`, ...(csrf ? { 'X-CSRF-Token': s.csrf } : {}) });
    const permsOf = async (s) => (await api('/api/auth/me', { headers: H(s) })).json()?.data?.user?.permissions || null;
    const sa = await login(A.sa);
    const S = {};
    for (const k of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) S[k] = await login(A[k]);
    const grant = (role, perm, body = {}, session = sa) => api(`/api/roles/${role}/permissions/${perm}`, { method: 'POST', headers: H(session, true), body });
    const revoke = (role, perm, session = sa) => api(`/api/roles/${role}/permissions/${perm}`, { method: 'DELETE', headers: H(session, true) });
    const roleInfo = async (role) => (await api(`/api/roles/${role}`, { headers: H(sa) })).json()?.data;
    const save = (role, permissions, extra = {}, session = sa) => api(`/api/roles/${role}/permissions`, { method: 'PUT', headers: H(session, true), body: { permissions, ...extra } });

    let catalogue = null;
    begin('Central catalogue (definitions in one place, served by the API)');
    {
      const r = await api('/api/permissions/catalogue', { headers: H(sa) });
      catalogue = r.json()?.data;
      const perms = (catalogue?.modules || []).flatMap((m) => m.permissions);
      const stored = Number(q('SELECT COUNT(*) AS n FROM permissions')[0].n);
      check('GET /api/permissions/catalogue (Super Admin) -> 200, every stored permission described once',
        r.status === 200 && perms.length === stored && new Set(perms.map((p) => p.name)).size === stored && arr(catalogue.unrecognised) === '[]', `status ${r.status}, ${perms.length}/${stored}`);
      const mods = (catalogue?.modules || []).map((m) => m.slug);
      check('Announcements and Materials are in the catalogue (the old browser list dropped them on save)', mods.includes('announcements') && mods.includes('materials'), arr(mods));
      const reserved = (catalogue?.modules || []).filter((m) => m.reserved).map((m) => m.slug).sort();
      check('Team and Roles are flagged reserved (Super Admin only)', arr(reserved) === arr(['roles', 'team']), arr(reserved));
      const byName = Object.fromEntries(perms.map((p) => [p.name, p]));
      check('each permission carries scope, sensitive, enforced and requires',
        perms.every((p) => Array.isArray(p.scope) && typeof p.sensitive === 'boolean' && typeof p.enforced === 'boolean' && 'requires' in p), '');
      check('portal scope: students.view admin only; leads.create sales only; orders.create both',
        arr(byName['students.view']?.scope) === arr(['admin']) && arr(byName['leads.create']?.scope) === arr(['sales_agent']) && arr([...(byName['orders.create']?.scope || [])].sort()) === arr(['admin', 'sales_agent']), '');
      check('sensitive flags: payouts.approve and students.delete yes, students.edit no',
        byName['payouts.approve']?.sensitive === true && byName['students.delete']?.sensitive === true && byName['students.edit']?.sensitive === false);
      const cat2 = await api('/api/permissions/catalogue', { headers: H(S.admin) });
      check('the catalogue is Super Admin only: Admin -> 403', cat2.status === 403, `status ${cat2.status}`);
      const all = await api('/api/permissions', { headers: H(sa) });
      check('GET /api/permissions keeps its shape and adds the catalogue flags (known, enforced, scope)',
        all.status === 200 && all.json()?.data?.every((p) => p.name && p.module && 'known' in p && 'enforced' in p && Array.isArray(p.scope)), `status ${all.status}`);
    }

    begin('Super Admin views permissions per role');
    {
      const r = await api('/api/roles', { headers: H(sa) });
      const roles = r.json()?.data || [];
      const by = Object.fromEntries(roles.map((x) => [x.slug, x]));
      check('GET /api/roles -> all 8 roles with permissions, version, applicable list and manageable flag',
        r.status === 200 && ROLES.every((s) => by[s] && Array.isArray(by[s].permissions) && typeof by[s].permissionsVersion === 'string' && Array.isArray(by[s].applicable) && typeof by[s].manageable === 'boolean'), `status ${r.status}`);
      check('each role lists exactly its stored permissions', ROLES.every((s) => arr([...by[s].permissions].sort()) === arr(startPerms[s])), '');
      check('Admin holds the Announcements and Materials permissions it was seeded with', ['announcements.view', 'announcements.create', 'materials.view'].every((p) => by.admin.permissions.includes(p)), '');
      check('Super Admin role: read-only (protected), every permission', by.super_admin.manageable === false && /protected/.test(by.super_admin.reason) && by.super_admin.permissions.length === Number(q('SELECT COUNT(*) AS n FROM permissions')[0].n), by.super_admin.reason);
      check('Affiliate and Student: read-only, nothing applies (their portals scope records themselves)',
        ['affiliate', 'student'].every((s) => by[s].manageable === false && by[s].applicable.length === 0 && /No permissions apply/.test(by[s].reason)), '');
      check('Admin, Support, Finance, Marketing and Sales Agent are manageable', ['admin', 'support', 'finance', 'marketing', 'sales_agent'].every((s) => by[s].manageable === true), '');
      check('applicable lists follow the portal: Sales Agent has leads.create, not students.view; Support the reverse',
        by.sales_agent.applicable.includes('leads.create') && !by.sales_agent.applicable.includes('students.view') && by.support.applicable.includes('students.view') && !by.support.applicable.includes('leads.create'), '');
      check('no role but the Super Admin can be given team.* or roles.*', roles.filter((x) => x.slug !== 'super_admin').every((x) => !x.applicable.some((p) => /^(team|roles)\./.test(p))), '');
      check('defaults are shown for Restore defaults (Support: 8)', by.support.defaults.length === 8, arr(by.support.defaults));
    }

    begin('Grant and revoke one permission: effective at once, audited');
    {
      check('Support starts without wallets.view: Wallets API 403 forbidden', !rolePerms('support').includes('wallets.view') && (await api('/api/wallets', { headers: H(S.support) })).status === 403);
      const g = await grant('support', 'wallets.view');
      check('Super Admin grants wallets.view to Support -> 200, listed', g.status === 200 && g.json()?.data?.permissions?.includes('wallets.view'), `status ${g.status} ${g.json()?.code || ''}`);
      const live = await api('/api/wallets', { headers: H(S.support) });
      check('the SAME Support session (no new sign-in) opens Wallets -> 200', live.status === 200, `status ${live.status}`);
      check('/api/auth/me now lists wallets.view', (await permsOf(S.support))?.includes('wallets.view'));
      const a = lastAudit('roles.permission_granted', 'support');
      const meta = a ? JSON.parse(a.metadata) : {};
      check('grant audited: actor, role target, permission, added', a && Number(a.user_id) === userId(A.sa) && meta.permission === 'wallets.view' && arr(meta.added) === arr(['wallets.view']), arr(meta));
      const dup = await grant('support', 'wallets.view');
      check('granting it again -> 409 already_granted', dup.status === 409 && dup.json()?.code === 'already_granted', `status ${dup.status}`);
      const rv = await revoke('support', 'wallets.view');
      check('Super Admin revokes wallets.view -> 200', rv.status === 200 && !rv.json()?.data?.permissions?.includes('wallets.view'), `status ${rv.status}`);
      const after = await api('/api/wallets', { headers: H(S.support) });
      check('the same session is refused at once -> 403 forbidden', after.status === 403 && after.json()?.code === 'forbidden', `status ${after.status} ${after.json()?.code}`);
      const ar = lastAudit('roles.permission_revoked', 'support');
      check('revoke audited with removed list', ar && arr(JSON.parse(ar.metadata).removed) === arr(['wallets.view']), ar?.metadata);
      const again = await revoke('support', 'wallets.view');
      check('revoking what the role lacks -> 409 not_granted', again.status === 409 && again.json()?.code === 'not_granted', `status ${again.status}`);
      const h = await api('/api/roles/support/history', { headers: H(sa) });
      const hist = h.json()?.data || [];
      check('GET /api/roles/support/history: newest first, actor named, added/removed', h.status === 200 && hist[0]?.action === 'roles.permission_revoked' && arr(hist[0].removed) === arr(['wallets.view']) && hist[0].actor === 'Sec Test sa' && hist[1]?.action === 'roles.permission_granted', `status ${h.status} ${arr(hist.slice(0, 2))}`);
      check('history is Super Admin only: Admin -> 403', (await api('/api/roles/support/history', { headers: H(S.admin) })).status === 403);
    }

    begin('Dependencies and sensitive permissions');
    {
      const g = await grant('support', 'payments.create');
      check('granting payments.create also grants the payments.view it needs', g.status === 200 && ['payments.create', 'payments.view'].every((p) => g.json()?.data?.permissions?.includes(p)), `status ${g.status}`);
      const blocked = await revoke('support', 'payments.view');
      check('revoking payments.view while payments.create depends on it -> 409 permission_required', blocked.status === 409 && blocked.json()?.code === 'permission_required', `status ${blocked.status}`);
      check('…unwinds in order: payments.create then payments.view -> 200', (await revoke('support', 'payments.create')).status === 200 && (await revoke('support', 'payments.view')).status === 200);
      const s1 = await grant('support', 'payouts.approve');
      check('sensitive grant (payouts.approve) without confirmation -> 409 confirmation_required, nothing stored', s1.status === 409 && s1.json()?.code === 'confirmation_required' && !rolePerms('support').includes('payouts.approve'), `status ${s1.status}`);
      const s2 = await grant('support', 'payouts.approve', { confirm: true });
      check('…with confirm: true -> 200 (payouts.view added with it), audited as sensitive', s2.status === 200 && rolePerms('support').includes('payouts.view') && arr(JSON.parse(lastAudit('roles.permission_granted', 'support').metadata).sensitiveAdded) === arr(['payouts.approve']), `status ${s2.status}`);
      check('Support can now list payouts (live) -> 200', (await api('/api/payouts', { headers: H(S.support) })).status === 200);
      await revoke('support', 'payouts.approve');
      await revoke('support', 'payouts.view');
      check('…revoked again: payouts 403', (await api('/api/payouts', { headers: H(S.support) })).status === 403);
    }

    begin('Full save (PUT): version check, confirmation, audit');
    {
      const info = await roleInfo('support');
      const base = info.permissions;
      const before = auditCount('support');
      const noop = await save('support', base, { version: info.permissionsVersion });
      check('saving an unchanged list -> 200, no audit row', noop.status === 200 && auditCount('support') === before, `status ${noop.status}`);
      const next = [...base.filter((p) => p !== 'support.create'), 'transactions.view'];
      const r = await save('support', next, { version: info.permissionsVersion, confirm: true });
      check('save with the current version: +transactions.view −support.create -> 200', r.status === 200 && r.json()?.data?.permissions?.includes('transactions.view') && !r.json()?.data?.permissions?.includes('support.create'), `status ${r.status} ${r.json()?.code || ''}`);
      const a = lastAudit('roles.permissions_updated', 'support');
      const meta = a ? JSON.parse(a.metadata) : {};
      check('audited: roles.permissions_updated with added, removed and version before/after', arr(meta.added) === arr(['transactions.view']) && arr(meta.removed) === arr(['support.create']) && meta.version?.[0] === info.permissionsVersion, arr(meta));
      check('the change is live: Transactions 200 for Support', (await api('/api/transactions', { headers: H(S.support) })).status === 200);
      const stale = await save('support', base, { version: info.permissionsVersion });
      check('a save based on the old version -> 409 permissions_changed, nothing changed', stale.status === 409 && stale.json()?.code === 'permissions_changed' && rolePerms('support').includes('transactions.view'), `status ${stale.status}`);
      const cur = await roleInfo('support');
      const sens = await save('support', [...cur.permissions, 'students.delete'], { version: cur.permissionsVersion });
      check('adding a sensitive permission without confirm -> 409 confirmation_required', sens.status === 409 && sens.json()?.code === 'confirmation_required', `status ${sens.status}`);
      const req = await save('support', [...cur.permissions, 'payments.create'], { version: cur.permissionsVersion });
      check('a View is added for what needs it (payments.create -> payments.view)', req.status === 200 && req.json()?.data?.permissions?.includes('payments.view'), `status ${req.status}`);
      const cur2 = await roleInfo('support');
      const back = await save('support', base, { version: cur2.permissionsVersion });
      check('restore the original list -> 200, identical to the start', back.status === 200 && arr(rolePerms('support')) === arr(startPerms.support), `status ${back.status}`);
      const bad = await save('support', 'students.view');
      check('a malformed list -> 422', bad.status === 422, `status ${bad.status}`);
    }

    begin('Refusals: privilege escalation and invalid changes');
    {
      for (const [who, s] of [['Admin', S.admin], ['Support', S.support], ['Sales Agent', S.agent]]) {
        const list = await api('/api/roles', { headers: H(s) });
        const g = await grant('support', 'wallets.view', {}, s);
        const p = await save(s === S.support ? 'support' : 'admin', ['students.view'], {}, s);
        check(`${who}: GET /api/roles, POST grant and PUT save -> 403 (Super Admin only)`, list.status === 403 && g.status === 403 && p.status === 403, `${list.status}/${g.status}/${p.status}`);
      }
      const noCsrf = await api('/api/roles/support/permissions/wallets.view', { method: 'POST', headers: H(sa), body: {} });
      check('Super Admin without the CSRF token -> 419', noCsrf.status === 419, `status ${noCsrf.status}`);
      const prot = [await grant('super_admin', 'wallets.view'), await revoke('super_admin', 'students.view'), await save('super_admin', [])];
      check('Super Admin role: grant / revoke / save -> 403 protected_role', prot.every((r) => r.status === 403 && r.json()?.code === 'protected_role'), prot.map((r) => r.status).join('/'));
      const res1 = await grant('admin', 'team.view');
      const res2 = await save('marketing', [...startPerms.marketing, 'roles.edit'], { confirm: true });
      check('team.view / roles.edit to another role -> 422 reserved_permission', res1.status === 422 && res1.json()?.code === 'reserved_permission' && res2.status === 422 && res2.json()?.code === 'reserved_permission', `${res1.status}/${res2.status}`);
      const out1 = await grant('sales_agent', 'students.view');
      const out2 = await grant('support', 'leads.create');
      const out3 = await grant('affiliate', 'payouts.view');
      const out4 = await grant('student', 'students.view');
      const out5 = await save('sales_agent', [...startPerms.sales_agent, 'students.view']);
      check('outside the role\'s portal -> 422 permission_not_applicable (students.view to Sales Agent, leads.create to Support, anything to Affiliate / Student, bulk too)',
        [out1, out2, out3, out4, out5].every((r) => r.status === 422 && r.json()?.code === 'permission_not_applicable'), [out1, out2, out3, out4, out5].map((r) => r.status).join('/'));
      const unk1 = await grant('support', 'students.fly');
      const unk2 = await save('support', [...startPerms.support, 'students.fly']);
      const unk3 = await revoke('support', 'students.fly');
      check('unknown permission -> 404 / 422 unknown_permission', unk1.status === 404 && unk2.status === 422 && unk3.status === 404 && [unk1, unk2, unk3].every((r) => r.json()?.code === 'unknown_permission'), `${unk1.status}/${unk2.status}/${unk3.status}`);
      const nr = await grant('no_such_role', 'students.view');
      check('unknown role -> 404', nr.status === 404, `status ${nr.status}`);
      // A role the acting Super Admin holds (simulated: an additional Support grant on the Super Admin account).
      exec('INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, UTC_TIMESTAMP())', [userId(A.sa), roleId('support')]);
      restore.push(() => exec('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [userId(A.sa), roleId('support')]));
      const own = [await grant('support', 'wallets.view'), await revoke('support', 'students.view'), await save('support', startPerms.support)];
      const ownInfo = await roleInfo('support');
      check('own role: a Super Admin who holds Support can\'t change it -> 403 own_role (grant, revoke, save)', own.every((r) => r.status === 403 && r.json()?.code === 'own_role'), own.map((r) => `${r.status} ${r.json()?.code}`).join('/'));
      check('…and the role shows read-only with the reason', ownInfo.manageable === false && /You hold the/.test(ownInfo.reason), ownInfo.reason);
      exec('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [userId(A.sa), roleId('support')]);
      check('…released: the role is manageable again', (await roleInfo('support')).manageable === true);
      check('no refused request changed anything', ROLES.every((s) => arr(rolePerms(s)) === arr(startPerms[s])), '');
    }

    begin('Backend enforcement: stored grants outside the portal stay inert');
    {
      insertGrant('sales_agent', 'students.view');
      restore.push(() => deleteGrant('sales_agent', 'students.view'));
      const st = await api('/api/students', { headers: H(S.agent) });
      const agentPerms = await permsOf(S.agent);
      check('students.view stored for Sales Agent (bypassing the API): /api/students still 403', st.status === 403, `status ${st.status}`);
      check('…not in the agent\'s effective permissions', agentPerms && !agentPerms.includes('students.view'), '');
      const info = await roleInfo('sales_agent');
      check('…the Super Admin sees it as ineffective', info.ineffective.includes('students.view'), arr(info.ineffective));
      const rm = await revoke('sales_agent', 'students.view');
      check('…and can remove it (revoking is always allowed) -> 200', rm.status === 200 && !rolePerms('sales_agent').includes('students.view'), `status ${rm.status}`);
      insertGrant('admin', 'team.view');
      insertGrant('admin', 'roles.edit');
      restore.push(() => { deleteGrant('admin', 'team.view'); deleteGrant('admin', 'roles.edit'); });
      const t = await api('/api/team', { headers: H(S.admin) });
      const ap = await permsOf(S.admin);
      check('team.view / roles.edit stored for Admin: /api/team 403, not effective', t.status === 403 && !ap.includes('team.view') && !ap.includes('roles.edit'), `status ${t.status}`);
      deleteGrant('admin', 'team.view');
      deleteGrant('admin', 'roles.edit');
      insertGrant('affiliate', 'payouts.view');
      restore.push(() => deleteGrant('affiliate', 'payouts.view'));
      const afp = await permsOf(S.affiliate);
      const afr = await api('/api/payouts', { headers: H(S.affiliate) });
      check('payouts.view stored for Affiliate: not effective, /api/payouts 403', afp && !afp.includes('payouts.view') && afr.status === 403, `status ${afr.status}`);
      deleteGrant('affiliate', 'payouts.view');
      const fake = await api('/api/students', { headers: { ...H(S.support), 'X-Permissions': 'students.delete', 'X-Role': 'super_admin' } });
      const del = await api('/api/students/00000000-0000-0000-0000-000000000000', { method: 'DELETE', headers: { ...H(S.support, true), 'X-Permissions': 'students.delete' } });
      check('client-sent permission/role values are ignored (Support DELETE student -> 403)', fake.status === 200 && del.status === 403, `${fake.status}/${del.status}`);
    }

    begin('Super Admin keeps unrestricted authority');
    {
      exec("DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.slug = 'super_admin'");
      restore.push(() => exec("INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.slug = 'super_admin'"));
      const p = await permsOf(sa);
      const total = Number(q('SELECT COUNT(*) AS n FROM permissions')[0].n);
      const rs = await Promise.all(['/api/roles', '/api/payouts', '/api/students', '/api/team'].map((u) => api(u, { headers: H(sa) })));
      check('with every Super Admin role_permissions row deleted: still every permission and every module', p?.length === total && rs.every((r) => r.status === 200), `${p?.length}/${total} ${rs.map((r) => r.status).join('/')}`);
      exec("INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.slug = 'super_admin'");
      check('staff never inherit it: Admin /me has no team.* / roles.*', !(await permsOf(S.admin)).some((x) => /^(team|roles)\./.test(x)));
    }

    begin('Multiple roles: permissions aggregate; a revoke on one role keeps the other');
    {
      exec('INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, UTC_TIMESTAMP())', [userId(A.support), roleId('finance')]);
      restore.push(() => exec('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [userId(A.support), roleId('finance')]));
      const p = await permsOf(S.support);
      check('Support + Finance: effective = union of both roles', arr([...p].sort()) === arr([...new Set([...startPerms.support, ...startPerms.finance])].sort()), `${p?.length}`);
      check('Wallets (Finance) and Students (Support) both 200', (await api('/api/wallets', { headers: H(S.support) })).status === 200 && (await api('/api/students', { headers: H(S.support) })).status === 200);
      const g = await grant('support', 'wallets.view');
      const r1 = await revoke('finance', 'wallets.view');
      check('wallets.view granted to Support, revoked from Finance: still 200 through Support', g.status === 200 && r1.status === 200 && (await api('/api/wallets', { headers: H(S.support) })).status === 200, `${g.status}/${r1.status}`);
      check('…a Finance-only account loses it -> 403', (await api('/api/wallets', { headers: H(S.finance) })).status === 403);
      await revoke('support', 'wallets.view');
      check('…revoked from both -> 403', (await api('/api/wallets', { headers: H(S.support) })).status === 403);
      await grant('finance', 'wallets.view');
      check('…granted back to Finance -> 200 for both accounts', (await api('/api/wallets', { headers: H(S.support) })).status === 200 && (await api('/api/wallets', { headers: H(S.finance) })).status === 200);

      exec("UPDATE roles SET status = 'inactive' WHERE slug = 'finance'");
      restore.push(() => exec("UPDATE roles SET status = 'active' WHERE slug = 'finance'"));
      const dp = await permsOf(S.support);
      check('Finance role disabled: Support + Finance keeps only Support\'s permissions (Wallets 403, Students 200)',
        arr([...dp].sort()) === arr(startPerms.support) && (await api('/api/wallets', { headers: H(S.support) })).status === 403 && (await api('/api/students', { headers: H(S.support) })).status === 200, `${dp?.length}`);
      const fo = await api('/api/wallets', { headers: H(S.finance) });
      check('…a Finance-only account gets nothing (Wallets refused)', fo.status === 401 || fo.status === 403, `status ${fo.status}`);
      const gi = await grant('finance', 'wallets.edit');
      check('…a permission granted to the disabled role takes no effect while it is disabled', gi.status === 200 && !(await permsOf(S.support)).includes('wallets.edit'), `status ${gi.status}`);
      await revoke('finance', 'wallets.edit');
      exec("UPDATE roles SET status = 'active' WHERE slug = 'finance'");
      check('…re-enabled: Wallets 200 again', (await api('/api/wallets', { headers: H(S.support) })).status === 200);
      exec('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [userId(A.support), roleId('finance')]);
      check('additional role removed: Support back to its own permissions', arr([...(await permsOf(S.support))].sort()) === arr(startPerms.support));
    }

    begin('Suspended users');
    {
      const s = await api('/api/students', { headers: { Cookie: `tst_session=${fx.sessions.suspended}` } });
      check('a suspended Support account\'s live session -> 401, whatever its role grants', s.status === 401, `status ${s.status}`);
      const g = await grant('support', 'wallets.view');
      const s2 = await api('/api/wallets', { headers: { Cookie: `tst_session=${fx.sessions.suspended}` } });
      resetAttempts();
      const l = await login(A.suspended);
      check('granting its role more does not revive it (401) and it can\'t sign in', g.status === 200 && s2.status === 401 && l.r.status !== 200 && !l.token, `${s2.status}/${l.r.status}`);
      await revoke('support', 'wallets.view');
    }

    begin('Application access stays separate from permissions');
    {
      const before = Number(q('SELECT COUNT(*) AS n FROM role_applications')[0].n);
      await grant('support', 'wallets.view');
      const apps1 = (await api('/api/auth/me', { headers: H(S.support) })).json()?.data?.user?.applications?.map((a) => a.slug);
      check('a permission grant changes no application: role_applications and /me applications unchanged', Number(q('SELECT COUNT(*) AS n FROM role_applications')[0].n) === before && arr(apps1) === arr(['admin']), arr(apps1));
      const rv = await api(`/api/users/${uuidOf(A.support)}/applications/admin`, { method: 'PUT', headers: H(sa, true), body: { access: 'revoke', confirm: true } });
      restore.push(() => api(`/api/users/${uuidOf(A.support)}/applications/admin`, { method: 'PUT', headers: H(sa, true), body: { access: 'default' } }));
      const w = await api('/api/wallets', { headers: H(S.support) });
      check('Admin portal revoked for the user: the granted permission opens nothing (403 application_access_denied)', rv.status === 200 && w.status === 403 && w.json()?.code === 'application_access_denied', `${rv.status}/${w.status}`);
      await api(`/api/users/${uuidOf(A.support)}/applications/admin`, { method: 'PUT', headers: H(sa, true), body: { access: 'default' } });
      check('…application reset: Wallets 200 again', (await api('/api/wallets', { headers: H(S.support) })).status === 200);
      await revoke('support', 'wallets.view');
    }

    begin('Sales Agent portal: role permissions enforced live');
    {
      const pre = await api('/api/sales/customers', { method: 'POST', headers: H(S.agent, true), body: {} });
      check('agent POST /api/sales/customers with an empty form -> 422 (allowed, form invalid)', pre.status === 422, `status ${pre.status}`);
      const rv = await revoke('sales_agent', 'customers.create');
      const post = await api('/api/sales/customers', { method: 'POST', headers: H(S.agent, true), body: {} });
      check('customers.create revoked from Sales Agent: the same session -> 403 forbidden', rv.status === 200 && post.status === 403 && post.json()?.code === 'forbidden', `${rv.status}/${post.status}`);
      check('…Customers list still 200 (customers.view kept)', (await api('/api/sales/customers', { headers: H(S.agent) })).status === 200);
      const g = await grant('sales_agent', 'customers.create');
      check('…granted back -> 422 again', g.status === 200 && (await api('/api/sales/customers', { method: 'POST', headers: H(S.agent, true), body: {} })).status === 422, `status ${g.status}`);
    }

    begin('Existing sign-in and portal access unchanged');
    {
      const OWN = { admin: '/api/students', support: '/api/students', finance: '/api/payouts', marketing: '/api/affiliates', affiliate: '/api/affiliates/me', agent: '/api/sales/dashboard' };
      resetAttempts();
      for (const k of Object.keys(OWN)) {
        const s = await login(A[k]);
        const r = await api(OWN[k], { headers: H(s) });
        check(`${k}: signs in (200), own module ${OWN[k]} 200`, s.r.status === 200 && r.status === 200, `${s.r.status}/${r.status}`);
      }
      const pre = await api('/api/auth/me', { headers: { Cookie: `tst_session=${fx.sessions.adminPreexisting}` } });
      check('a session created before this change keeps working', pre.status === 200, `status ${pre.status}`);
    }

    begin('Static consistency: code and catalogue agree');
    {
      const perms = Object.fromEntries((catalogue?.modules || []).flatMap((m) => m.permissions).map((p) => [p.name, p]));
      const NAME = /^[a-z_]+\.[a-z_]+$/;
      const backend = new Set();
      const routes = fs.readFileSync(path.join(API_ROOT, 'routes', 'api.php'), 'utf8');
      for (const m of routes.matchAll(/'can:([a-z_]+\.[a-z_]+)'|\$(?:can|sa)\('([a-z_]+\.[a-z_]+)'/g)) backend.add(m[1] || m[2]);
      for (const f of files(path.join(API_ROOT, 'app'), ['.php'])) {
        if (/PermissionCatalogue\.php$|DatabaseSeeder\.php$/.test(f)) continue;
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
          // allows()/authorize() directly, or AffiliateService::scope($request, '…') which authorizes staff.
          if (!/(allows|authorize|::scope)\(/.test(line)) continue;
          for (const m of line.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) backend.add(m[1]);
        }
      }
      const unknownBackend = [...backend].filter((n) => !perms[n]);
      check('every permission the PHP code checks exists in the catalogue', unknownBackend.length === 0, arr(unknownBackend));
      const notEnforcedButChecked = [...backend].filter((n) => perms[n] && !perms[n].enforced);
      check('…and none of them is flagged "not used yet"', notEnforcedButChecked.length === 0, arr(notEnforcedButChecked));
      const enforcedUnchecked = Object.values(perms).filter((p) => p.enforced && !backend.has(p.name)).map((p) => p.name);
      check('every permission flagged enforced is checked somewhere in the PHP code', enforcedUnchecked.length === 0, arr(enforcedUnchecked));
      const MODULES = new Set((catalogue?.modules || []).map((m) => m.slug));
      const front = new Set();
      for (const f of files(SRC_ROOT, ['.ts', '.tsx'])) {
        if (/\.test\.tsx?$/.test(f)) continue;
        for (const m of fs.readFileSync(f, 'utf8').matchAll(/"([a-z_]+\.[a-z_]+)"/g)) {
          const [mod] = m[1].split('.');
          if (MODULES.has(mod) && !/^(team|roles)\./.test(m[1]) && NAME.test(m[1])) front.add(m[1]);
        }
      }
      const unknownFront = [...front].filter((n) => !perms[n]);
      check('every permission name in the React code exists in the catalogue', unknownFront.length === 0, arr(unknownFront));
      const src = fs.readFileSync(path.join(SRC_ROOT, 'api', 'roles.ts'), 'utf8');
      check('the browser no longer defines the permission list (no PERMISSION_MODULES / DEFAULT_PERMISSIONS)', !/PERMISSION_MODULES|DEFAULT_PERMISSIONS|EXTRA_PERMISSIONS/.test(src));
    }
  } catch (e) {
    check('suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    for (const step of restore.reverse()) { try { await step(); } catch { /* ignore */ } }
    try {
      // Put every role back exactly as it started.
      for (const r of ROLES) {
        exec('DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.slug = ?', [r]);
        for (const p of startPerms[r]) insertGrant(r, p);
      }
    } catch (e) { console.error('WARNING: restoring role permissions failed: ' + e.message); }
    try { resetAttempts(); } catch { /* ignore */ }
    try { execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' }); } catch (e) { console.error('WARNING: teardown failed: ' + e.message); }
  }

  begin('Clean-up and leak check');
  check('every role\'s permissions are back to the starting list', ROLES.every((r) => arr(rolePerms(r)) === arr(startPerms[r])));
  check('every role is active again', q("SELECT COUNT(*) AS n FROM roles WHERE status <> 'active'")[0].n == 0);
  const leaked = bodies.filter((b) => /password_hash|token_hash|SQLSTATE|Stack trace/.test(b));
  check('no API response contained a password hash, token hash or internal error text', leaked.length === 0, `${leaked.length}`);

  console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} checks`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'architecture', 'phase-1-3-4-test-results.json'),
    JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
