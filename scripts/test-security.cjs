/**
 * Security regression suite for the unified platform. Runs against the LIVE stack on :3000
 * (reverse proxy -> PHP API -> MySQL). Nothing is mocked.
 *
 *   node scripts/test-security.cjs
 *
 * Needs the Super Admin test password: TEST_SUPER_ADMIN_PASSWORD, or SEED_SUPER_ADMIN_PASSWORD
 * from apps/platform/api/.env (local dev only). Temporary fixtures are created and removed by
 * scripts/security-fixtures.php.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const ROOT = path.resolve(__dirname, '..');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const ENV_FILE = path.join(ROOT, 'apps', 'platform', 'api', '.env');

function envValue(name) {
  try {
    const m = fs.readFileSync(ENV_FILE, 'utf8').match(new RegExp('^' + name + '=(.*)$', 'm'));
    return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
  } catch { return ''; }
}
let SA_EMAIL = process.env.TEST_SUPER_ADMIN_EMAIL || envValue('SEED_SUPER_ADMIN_EMAIL') || 'admin@tstpartner.com';
let SA_PASSWORD = process.env.TEST_SUPER_ADMIN_PASSWORD || envValue('SEED_SUPER_ADMIN_PASSWORD');

function req(p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(p, BASE);
    const payload = body === undefined ? null : JSON.stringify(body);
    const r = http.request(
      { method, hostname: url.hostname, port: url.port, path: url.pathname + url.search,
        headers: { Accept: 'text/html,application/json', ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}), ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, headers: res.headers, text, json: () => { try { return JSON.parse(text); } catch { return null; } } });
        });
      },
    );
    r.setTimeout(20000, () => r.destroy(new Error('timeout ' + p)));
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
}
const cookie = (t) => ({ Cookie: 'tst_session=' + t });
const SHELL_MARKER = 'wesafety-platform-integrated.js'; // present in the shell document

/** A shell document request is "denied" when it is redirected to /login or refused, and leaks no shell. */
function shellDenied(r) {
  const redirected = r.status === 302 && /\/login$/.test(r.headers.location || '');
  const refused = r.status === 401 || r.status === 403;
  return (redirected || refused) && !r.text.includes(SHELL_MARKER) && !r.text.includes('CultureSAFE');
}
const apiDenied = (r) => r.status === 401 || r.status === 403;

const SHELL_ROUTES = ['/dashboard', '/kpi', '/team', '/apps-registry', '/subscriptions', '/users-management', '/wesafety', '/safety-culture'];
// The shell's own index.html is reachable ONLY through the shell routes; every other spelling must never return it.
const SHELL_INDEX_SPELLINGS = ['/index.html', '/INDEX.HTML', '/Index.Html.', '/index.html::$DATA', '/index.html%20', '/./index.html'];
const notTheShell = (r) => !r.text.includes('wesafety-platform-integrated.js') && !r.text.includes('window.__WS') && !r.text.includes('TST KPI MANAGEMENT');
const PROTECTED_APIS = ['/api/team', '/api/analytics/overview', '/api/analytics', '/api/analytics/timeseries', '/api/reports/overview', '/api/sales/dashboard', '/api/auth/me', '/api/settings/mail'];

(async () => {
  console.log('Security suite against ' + BASE);
  try { await req('/api/health'); } catch (e) { console.error('Stack not reachable on ' + BASE + ': ' + e.message); process.exit(2); }

  let fx;
  try { fx = JSON.parse(execFileSync(PHP, [path.join(__dirname, 'security-fixtures.php'), 'setup'], { encoding: 'utf8' })); if (!SA_PASSWORD) { const sa = JSON.parse(execFileSync(PHP, [path.join(__dirname, 'security-fixtures.php'), 'sa'], { encoding: 'utf8' })); SA_EMAIL = sa.email; SA_PASSWORD = sa.password; } }
  catch (e) { console.error('Fixture setup failed: ' + e.message); process.exit(2); }

  try {
    // ------------------------------------------------------------------ 1. anonymous
    console.log('\n1. Unauthenticated visitor');
    for (const p of SHELL_ROUTES) { const r = await req(p); check(`anonymous GET ${p} is redirected/refused and leaks no shell`, shellDenied(r), `status ${r.status}, ${r.text.length}B`); }
    for (const p of SHELL_INDEX_SPELLINGS) { const r = await req(p); check(`anonymous GET ${p} never returns the shell document`, notTheShell(r), `status ${r.status}`); }
    { const r = await req('/wesafety-platform-integrated.js'); check('anonymous cannot fetch the integration bridge script', r.status === 401 && !r.text.includes('KPI'), `status ${r.status}`); }
    { const r = await req('/dashboard?period=month#/kpi'); check('deep link /dashboard#/kpi (query/hash) is denied', shellDenied(r)); }
    { const r = await req('/dashboard', { method: 'POST', body: {} }); check('non-GET to the shell route does not serve it', !r.text.includes(SHELL_MARKER) && r.status !== 200, `status ${r.status}`); }
    for (const p of PROTECTED_APIS) { const r = await req(p, { headers: { Accept: 'application/json' } }); check(`anonymous GET ${p} -> 401/403`, apiDenied(r), `status ${r.status}`); }
    for (const sub of ['iso', 'customers', 'learner']) {
      for (const enc of ['..%2f..%2f..%2fplatform%2fapi%2f.env', '..%5c..%5c..%5cplatform%5capi%5c.env']) {
        const r = await req(`/${sub}/${enc}`);
        check(`path traversal /${sub}/${enc.slice(0, 14)}… does not expose .env`, !/DB_PASSWORD|DB_HOST|SEED_SUPER_ADMIN/.test(r.text));
      }
    }
    { const r = await req('/'); check('public website still loads', r.status === 200); }
    { const r = await req('/login'); check('login page still loads', r.status === 200); }

    // ------------------------------------------------------------------ 2. invalid / tampered
    console.log('\n2. Invalid, tampered and malformed sessions');
    const forged = 'a'.repeat(64);
    for (const [label, c] of [['malformed short token', 'deadbeef'], ['forged well-formed token', forged], ['SQL-ish token', "' OR 1=1 --"], ['empty token', '']]) {
      const s = await req('/dashboard', { headers: { Cookie: 'tst_session=' + c } });
      const a = await req('/api/team', { headers: { Cookie: 'tst_session=' + c, Accept: 'application/json' } });
      check(`${label}: shell denied`, shellDenied(s), `status ${s.status}`);
      check(`${label}: API denied`, apiDenied(a), `status ${a.status}`);
    }
    for (const [label, key] of [['expired Super Admin session', 'superadmin_expired'], ['revoked Super Admin session', 'superadmin_revoked']]) {
      if (!fx[key]) { check(label + ' (fixture)', false, 'no super_admin user to build fixture'); continue; }
      const s = await req('/dashboard', { headers: cookie(fx[key].token) });
      const a = await req('/api/team', { headers: { ...cookie(fx[key].token), Accept: 'application/json' } });
      check(`${label}: shell denied`, shellDenied(s), `status ${s.status}`);
      check(`${label}: API denied`, apiDenied(a), `status ${a.status}`);
    }
    {
      const s = await req('/dashboard', { headers: cookie(fx.inactive_user.token) });
      const a = await req('/api/team', { headers: { ...cookie(fx.inactive_user.token), Accept: 'application/json' } });
      check('deactivated account with live session row: shell denied', shellDenied(s), `status ${s.status}`);
      check('deactivated account with live session row: API denied', apiDenied(a), `status ${a.status}`);
    }

    // ------------------------------------------------------------------ 3. role matrix
    console.log('\n3. Non-Super-Admin roles never obtain Super Admin access');
    const roles = [['student (customer/learner)', 'student'], ['affiliate', 'affiliate'], ['sales agent', 'sales_agent'], ['staff admin (non-super)', 'staff_admin'],
      ['affiliate with forged super_admin portal', 'affiliate_forged_portal'], ['staff admin with forged super_admin portal', 'staff_admin_forged_portal']];
    for (const [label, key] of roles) {
      const h = { ...cookie(fx[key].token), Accept: 'application/json' };
      for (const p of ['/dashboard', '/kpi', '/team']) { const r = await req(p, { headers: { ...cookie(fx[key].token), Accept: 'text/html' } }); check(`${label}: shell ${p} denied`, shellDenied(r), `status ${r.status}`); }
      { const r = await req('/wesafety-platform-integrated.js', { headers: cookie(fx[key].token) }); check(`${label}: bridge script denied`, r.status === 401, `status ${r.status}`); }
      for (const p of ['/api/team', '/api/settings/mail', '/api/reports/reconciliation']) { const r = await req(p, { headers: h }); check(`${label}: GET ${p} forbidden`, apiDenied(r), `status ${r.status}`); }
    }
    { const r = await req('/api/team', { headers: { ...cookie(fx.student.token), Accept: 'application/json' } }); check('student cannot read employee data (/api/team)', apiDenied(r), `status ${r.status}`); }
    for (const [label, key] of [['affiliate', 'affiliate'], ['sales agent', 'sales_agent'], ['student', 'student']]) {
      const r = await req('/api/analytics/overview', { headers: { ...cookie(fx[key].token), Accept: 'application/json' } });
      check(`${label}: internal KPI/analytics overview forbidden`, apiDenied(r), `status ${r.status}`);
    }
    {
      const r = await req('/api/auth/admin-login', { method: 'POST', body: { email: 'student@example.com', password: 'wrong-password-xyz' } });
      check('non-super-admin credentials cannot use the Super Admin login', r.status >= 400 && r.status < 500, `status ${r.status}`);
    }

    // ------------------------------------------------------------------ 4. Super Admin + logout
    console.log('\n4. Authenticated Super Admin');
    const login = await req('/api/auth/admin-login', { method: 'POST', body: { email: SA_EMAIL, password: SA_PASSWORD } });
    check('Super Admin signs in through /api/auth/admin-login', login.status === 200, `status ${login.status}`);
    if (login.status !== 200) throw new Error('cannot continue without a Super Admin session');
    const setCookies = [].concat(login.headers['set-cookie'] || []);
    const pick = (n) => ((setCookies.find((c) => c.startsWith(n + '=')) || '').split(';')[0].split('=')[1]) || '';
    const token = pick('tst_session'), csrf = pick('tst_csrf');
    check('session cookie is HttpOnly', setCookies.some((c) => c.startsWith('tst_session=') && /httponly/i.test(c)));
    const sa = { Cookie: `tst_session=${token}; tst_csrf=${csrf}` };

    { const r = await req('/api/auth/me', { headers: { ...sa, Accept: 'application/json' } }); const u = (r.json() || {}).data?.user; check('/api/auth/me reports role super_admin', u?.role === 'super_admin', JSON.stringify(u?.role)); }
    for (const p of SHELL_ROUTES) {
      const r = await req(p, { headers: sa });
      check(`Super Admin GET ${p} serves the shell`, r.status === 200 && r.text.includes(SHELL_MARKER), `status ${r.status}`);
      if (p === '/dashboard') check('shell is served with Cache-Control: no-store', /no-store/.test(r.headers['cache-control'] || ''));
    }
    { const r = await req('/wesafety-platform-integrated.js', { headers: sa }); check('Super Admin receives the bridge script', r.status === 200 && r.text.includes('verifyServerSession')); }
    // (/api/sales/* is the sales agent's own portal and is scoped to the signed-in agent, so it is not a staff endpoint.)
    for (const p of ['/api/team', '/api/analytics/overview', '/api/analytics', '/api/reports/overview', '/api/sales-agents']) {
      const r = await req(p, { headers: { ...sa, Accept: 'application/json' } });
      check(`Super Admin GET ${p} -> 200`, r.status === 200, `status ${r.status}`);
    }

    console.log('\n5. Logout invalidates the session on the server');
    {
      const noCsrf = await req('/api/auth/logout', { method: 'POST', headers: { ...sa, Accept: 'application/json' }, body: {} });
      check('logout without the CSRF token is rejected (so the client MUST send it)', noCsrf.status === 419, `status ${noCsrf.status}`);
      const still = await req('/api/auth/me', { headers: { ...sa, Accept: 'application/json' } });
      check('session survives a rejected (CSRF-less) logout', still.status === 200);
      const out = await req('/api/auth/logout', { method: 'POST', headers: { ...sa, 'X-CSRF-Token': csrf, Accept: 'application/json' }, body: {} });
      check('logout with CSRF token succeeds', out.status === 200, `status ${out.status}`);
      const s = await req('/dashboard', { headers: sa });
      const a = await req('/api/team', { headers: { ...sa, Accept: 'application/json' } });
      const b = await req('/wesafety-platform-integrated.js', { headers: sa });
      check('after logout: the SAME cookie no longer opens the dashboard', shellDenied(s), `status ${s.status}`);
      check('after logout: the SAME cookie no longer opens the API', apiDenied(a), `status ${a.status}`);
      check('after logout: the SAME cookie no longer fetches the bridge', b.status === 401, `status ${b.status}`);
    }

    // ------------------------------------------------------------------ 6. static source checks
    console.log('\n6. No client-side bypass left in the bridge source');
    const src = fs.readFileSync(path.join(ROOT, 'apps', 'wesafety', 'public', 'wesafety-platform-integrated.js'), 'utf8');
    check('bridge has no hardcoded default Super Admin identity', !/u_super_admin|Default Super Admin/.test(src));
    check('bridge does not read identity from localStorage/sessionStorage', !/getItem\(['"](tst_platform_user|tst\.superAdmin\.session)/.test(src));
    check('bridge does not grant privilege by e-mail address', !/email\s*===\s*['"]admin@tstpartner\.com['"]/.test(src));
    check('bridge contains no password literal', !/Admin@123/.test(src));
    check('bridge validates the session via /api/auth/me', /\/api\/auth\/me/.test(src));
    check('bridge sends the CSRF header on logout', /X-CSRF-Token/.test(src));
  } catch (e) {
    check('suite completed without an unexpected error', false, e.message);
  } finally {
    try { execFileSync(PHP, [path.join(__dirname, 'security-fixtures.php'), 'teardown'], { encoding: 'utf8' }); }
    catch (e) { console.error('WARNING: fixture teardown failed: ' + e.message); }
  }

  console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} total`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'integration', 'security-test-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
