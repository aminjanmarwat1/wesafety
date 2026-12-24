/**
 * Stage 1.3.3 migration lifecycle check, against a LOCAL TEST stack and its TEST database only:
 *   029 rollback script -> the platform still works without the tables (fallback) -> 029 re-applied onto a
 *   database that already has accounts and live sessions -> the seeder adds no duplicate defaults.
 *
 *   BASE_URL=http://127.0.0.1:3000 DB_DATABASE=<test db> node scripts/test-app-access-migration.cjs
 *
 * Uses the MySQL client as root on 127.0.0.1 (MYSQL_BIN; XAMPP default) and the process environment for PHP.
 * Temporary @sec-test.invalid accounts are removed afterwards. Never run it against production.
 * Writes docs/architecture/phase-1-3-3-migration-results.json.
 */
'use strict';
const http = require('node:http');
const { execFileSync, spawnSync } = require('node:child_process');
const BASE = process.env.BASE_URL;
const PHP = process.env.PHP_BIN || 'C:/xampp/php/php.exe';
const ROOT = require('node:path').resolve(__dirname, '..').replace(/\\/g, '/');
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const DB = process.env.DB_DATABASE;
if (!BASE || !DB || !['127.0.0.1', 'localhost'].includes(new URL(BASE).hostname)) { console.error('Set BASE_URL (loopback) and DB_DATABASE (test database).'); process.exit(2); }
function api(p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const u = new URL(BASE); const h = { Accept: 'application/json', ...headers }; let payload = null;
    if (body !== undefined) { payload = Buffer.from(JSON.stringify(body)); h['Content-Type'] = 'application/json'; h['Content-Length'] = payload.length; }
    const r = http.request({ method, hostname: u.hostname, port: u.port, path: p, headers: h, agent: false }, (res) => {
      const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => { const text = Buffer.concat(c).toString(); resolve({ status: res.statusCode, headers: res.headers, text, json: () => { try { return JSON.parse(text); } catch { return null; } } }); });
    });
    r.on('error', (e) => resolve({ status: 'ERR ' + e.message, headers: {}, text: '', json: () => null }));
    if (payload) r.write(payload); r.end();
  });
}
const ck = (set, n) => ((([].concat(set || [])).find((c) => c.startsWith(n + '=')) || '').split(';')[0]).slice(n.length + 1);
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', DB, '-e', q], { encoding: 'utf8' }).trim();
let pass = 0, fail = 0; const out = [];
const check = (name, ok, d = '') => { out.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(d) }); ok ? pass++ : fail++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (ok ? '' : '  -> ' + d)); };
(async () => {
  const fx = JSON.parse(execFileSync(PHP, [ROOT + '/scripts/security-fixtures.php', 'portals'], { encoding: 'utf8' }));
  const login = async (email) => { const r = await api('/api/auth/login', { method: 'POST', body: { email, password: fx.password, entry: 'common' } }); return { r, token: ck(r.headers['set-cookie'], 'tst_session'), csrf: ck(r.headers['set-cookie'], 'tst_csrf'), user: r.json()?.data?.user || {} }; };
  const H = (s) => ({ Cookie: `tst_session=${s.token}` });
  try {
    const before = await login(fx.accounts.admin);
    check('before rollback: Admin signs in with applications [admin]', before.r.status === 200 && before.user.applications?.map((a) => a.slug).join() === 'admin');
    // 1. Roll back 029.
    const rb = spawnSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', DB], { input: require('node:fs').readFileSync(ROOT + '/apps/platform/api/database/rollbacks/029_application_access.rollback.sql'), encoding: 'utf8' });
    const left = sql("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('applications','role_applications','user_applications')");
    const mig = sql("SELECT COUNT(*) FROM schema_migrations WHERE migration = '029_application_access.sql'");
    check('rollback script: exit 0, the three tables and the 029 migration row are gone', rb.status === 0 && left === '0' && mig === '0', `exit ${rb.status} tables ${left} row ${mig}`);
    // 2. Without the tables the platform behaves as before Stage 1.3.3.
    const s = await api('/api/students', { headers: H(before) });
    check('without the tables: existing Admin session still works (Students 200)', s.status === 200, `status ${s.status}`);
    const res = {};
    for (const k of ['admin', 'support', 'affiliate', 'agent', 'sa']) { const l = await login(fx.accounts[k]); res[k] = l; }
    check('without the tables: Admin, Support, Affiliate, Agent and Super Admin sign in (200), application null, applications null (not known)',
      Object.values(res).every((l) => l.r.status === 200 && l.user.application === null && l.user.applications === null),
      Object.entries(res).map(([k, l]) => `${k}:${l.r.status}/${l.user.application}`).join(' '));
    check('without the tables: affiliate and agent APIs answer (200)',
      (await api('/api/affiliates/me', { headers: H(res.affiliate) })).status === 200 && (await api('/api/sales/dashboard', { headers: H(res.agent) })).status === 200);
    const cat = await api('/api/applications', { headers: H(res.sa) });
    check('without the tables: management endpoint answers with the generic 503 (no SQL detail)', cat.status === 503 && !/SQLSTATE|applications'/.test(cat.text), `status ${cat.status}`);
    const shell = await api('/dashboard', { headers: { ...H(res.sa), Accept: 'text/html' } });
    check('without the tables: Super Admin still reaches the WeSafety dashboard via the proxy', shell.status === 200, `status ${shell.status}`);
    const isoSa = await api('/iso/', { headers: { ...H(res.sa), Accept: 'text/html' } });
    const isoAdmin = await api('/iso/', { headers: { ...H(res.admin), Accept: 'text/html' } });
    const isoAnon = await api('/iso/', { headers: { Accept: 'text/html' } });
    check('without the tables: /iso/ stays gated (Super Admin 200, Admin 403, anonymous 302)', isoSa.status === 200 && isoAdmin.status === 403 && isoAnon.status === 302, `${isoSa.status}/${isoAdmin.status}/${isoAnon.status}`);
    // 3. Re-apply 029 onto a database that already has accounts and sessions.
    const m = spawnSync(PHP, ['database/migrate.php'], { cwd: ROOT + '/apps/platform/api', encoding: 'utf8', env: process.env });
    check('re-apply: migrate.php applies 029 only', m.status === 0 && /Migrated 029_application_access\.sql/.test(m.stdout) && /1 migration\(s\) applied/.test(m.stdout), (m.stdout + m.stderr).trim().split('\n').slice(-2).join(' | '));
    const defs = sql('SELECT COUNT(*) FROM role_applications');
    check('re-apply: the migration itself writes the 8 role defaults when roles exist', defs === '8', defs);
    const again = await api('/api/auth/me', { headers: H(before) });
    check('re-apply: the Admin session opened before the rollback still works, application admin', again.status === 200 && again.json()?.data?.user?.application === 'admin', `status ${again.status}`);
    const st = await api('/api/students', { headers: H(before) });
    check('re-apply: Students 200 for that session', st.status === 200, `status ${st.status}`);
    const seed = spawnSync(PHP, ['database/migrate.php', '--seed'], { cwd: ROOT + '/apps/platform/api', encoding: 'utf8', env: process.env });
    check('re-running the seeder adds no duplicate defaults (still 8)', seed.status === 0 && sql('SELECT COUNT(*) FROM role_applications') === '8', `exit ${seed.status}`);
  } catch (e) { check('lifecycle completed without an unexpected error', false, e.message); }
  finally { execFileSync(PHP, [ROOT + '/scripts/security-fixtures.php', 'teardown'], { encoding: 'utf8' }); sql("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'"); }
  console.log(`${pass} passed, ${fail} failed`);
  require('node:fs').writeFileSync(ROOT + '/docs/architecture/phase-1-3-3-migration-results.json', JSON.stringify({ ranAt: new Date().toISOString(), pass, fail, results: out }, null, 2));
  process.exit(fail ? 1 : 0);
})();
