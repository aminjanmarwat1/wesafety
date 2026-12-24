/**
 * Real-browser test of the secured Super Admin shell and the native TST KPI module.
 * Uses the live stack on :3000 and a real session. Requires playwright-core and Microsoft Edge:
 *   PLAYWRIGHT_CORE=<path to playwright-core> node scripts/test-kpi-browser.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

const CANDIDATES = [process.env.PLAYWRIGHT_CORE, process.env.AUDIT_PLAYWRIGHT, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean);
let chromium;
for (const c of CANDIDATES) { try { ({ chromium } = require(c)); break; } catch (e) { /* try next */ } }
if (!chromium) { console.error('playwright-core not found (set PLAYWRIGHT_CORE)'); process.exit(2); }

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'integration', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

function envValue(name) {
  try { const m = fs.readFileSync(path.join(ROOT, 'apps/platform/api/.env'), 'utf8').match(new RegExp('^' + name + '=(.*)$', 'm')); return m ? m[1].trim() : ''; } catch { return ''; }
}
const EMAIL = process.env.TEST_SUPER_ADMIN_EMAIL || envValue('SEED_SUPER_ADMIN_EMAIL') || 'admin@tstpartner.com';
const PASSWORD = process.env.TEST_SUPER_ADMIN_PASSWORD || envValue('SEED_SUPER_ADMIN_PASSWORD');

let pass = 0, fail = 0;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); ok ? pass++ : fail++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (!ok && detail ? '  -> ' + detail : '')); };

const KPI_PAGES = [
  ['overview', '#/kpi', 'TST KPI Overview'],
  ['analytics', '#/kpi/analytics', 'Business Analytics'],
  ['reports', '#/kpi/reports', 'KPI Reports & Exports'],
  ['sales-team', '#/kpi/sales-team', 'Sales Team Performance'],
  ['sales-agents', '#/kpi/sales-agents', 'Sales Agents & Targets'],
  ['affiliates', '#/kpi/affiliates', 'Affiliate Performance'],
  ['employees', '#/kpi/employees', 'Employees & Teams'],
  ['activity', '#/kpi/activity', 'Activity Log'],
];

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  // Pre-existing in WeSafety's own <script id="wesafety-iso-route-bridge"> (outside the app closure). Not caused by this work; reported, not hidden.
  const KNOWN_PREEXISTING = [/^pageerror: WS_APPS is not defined$/];
  const known = [];
  try {
    // ---------------------------------------------------------------- A. anonymous browser
    console.log('A. Anonymous browser (with a forged client-side "session" planted)');
    const anon = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await anon.addInitScript(() => {
      try {
        const forged = JSON.stringify({ id: 'u_super_admin', email: 'admin@tstpartner.com', name: 'TST Super Admin', role: 'super_admin' });
        localStorage.setItem('tst_platform_user', forged); localStorage.setItem('tst.superAdmin.session', forged);
        sessionStorage.setItem('tst_platform_user', forged);
      } catch (e) {}
    });
    const p0 = await anon.newPage();
    await p0.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
    await p0.waitForLoadState('networkidle').catch(() => {});
    check('anonymous /dashboard ends on /login', new URL(p0.url()).pathname === '/login', p0.url());
    check('anonymous page shows no dashboard content', !(await p0.content()).includes('TST KPI MANAGEMENT') && !(await p0.content()).includes('GLOBAL SUPER ADMIN'));
    await p0.goto(BASE + '/dashboard#/kpi', { waitUntil: 'domcontentloaded' });
    await p0.waitForLoadState('networkidle').catch(() => {});
    check('anonymous /dashboard#/kpi (with forged localStorage) still ends on /login', new URL(p0.url()).pathname === '/login', p0.url());
    await p0.screenshot({ path: path.join(OUT, '01-anonymous-redirected-to-login.png') });
    await anon.close();

    // ---------------------------------------------------------------- B. Super Admin
    console.log('\nB. Super Admin session');
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const login = await ctx.request.post(BASE + '/api/auth/admin-login', { data: { email: EMAIL, password: PASSWORD } });
    check('Super Admin login via API', login.ok(), 'status ' + login.status());
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { const t = 'pageerror: ' + e.message; (KNOWN_PREEXISTING.some(r => r.test(t)) ? known : errors).push(t); });
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });

    await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.style.visibility !== 'hidden' && document.getElementById('platform-header-strip'), null, { timeout: 30000 }).catch(() => {});
    check('Super Admin stays on /dashboard', new URL(page.url()).pathname === '/dashboard', page.url());
    check('page revealed only after server verification (header strip present)', await page.locator('#platform-header-strip').count() === 1);
    check('header shows GLOBAL SUPER ADMIN badge', (await page.locator('#platform-header-strip').innerText()).includes('GLOBAL SUPER ADMIN'));
    check('Chart.js available', await page.evaluate(() => !!window.Chart));
    check('TST KPI app is on the navigation rail', (await page.locator('#nav a[href="#/kpi"]').count()) >= 1);
    await page.screenshot({ path: path.join(OUT, '02-dashboard-super-admin.png') });

    for (const [key, hash, title] of KPI_PAGES) {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await page.waitForFunction(() => { const b = document.getElementById('kpi-body'); return b && !/Loading live data/.test(b.textContent); }, null, { timeout: 25000 }).catch(() => {});
      const h1 = await page.locator('#main h1').first().innerText().catch(() => '');
      const body = await page.locator('#kpi-body').innerText().catch(() => '');
      check(`KPI page "${key}" renders title "${title}"`, h1.trim() === title, h1);
      check(`KPI page "${key}" loaded live data without an error`, body.length > 20 && !/Could not load this page/.test(body), body.slice(0, 160));
      check(`KPI page "${key}" shows the TST KPI MANAGEMENT sidebar with it active`, (await page.locator(`#kpi-side a[aria-current="page"]`).innerText().catch(() => '')).length > 0 && (await page.locator('#kpi-side').innerText()).includes('TST KPI MANAGEMENT'));
      await page.screenshot({ path: path.join(OUT, `kpi-${key}.png`), fullPage: false });
    }

    // overview charts actually drawn
    await page.evaluate(() => { location.hash = '#/kpi'; });
    await page.waitForFunction(() => document.querySelectorAll('#kpi-body canvas').length >= 2, null, { timeout: 25000 }).catch(() => {});
    check('overview renders its charts', (await page.locator('#kpi-body canvas').count()) >= 2);

    // legacy route
    await page.evaluate(() => { location.hash = '#/team'; });
    await page.waitForFunction(() => location.hash === '#/kpi/employees', null, { timeout: 10000 }).catch(() => {});
    check('legacy #/team redirects to #/kpi/employees', await page.evaluate(() => location.hash) === '#/kpi/employees');

    // sidebar collapses / expands
    await page.locator('#kpi-side .kpis-h').click();
    check('sidebar section collapses', await page.locator('#kpi-side.collapsed').count() === 1);
    await page.locator('#kpi-side .kpis-h').click();
    check('sidebar section expands again', await page.locator('#kpi-side.collapsed').count() === 0);

    // reports: switch type, paginate/export
    await page.evaluate(() => { location.hash = '#/kpi/reports?type=affiliates'; });
    await page.waitForFunction(() => /Affiliate/i.test(document.querySelector('#kpi-body')?.textContent || '') && !/Loading live data/.test(document.querySelector('#kpi-body')?.textContent || ''), null, { timeout: 25000 }).catch(() => {});
    check('reports: switching type loads the affiliates report', (await page.locator('#kpi-body').innerText()).length > 50 && !/Could not load/.test(await page.locator('#kpi-body').innerText()));
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }).catch(() => null), page.locator('button:has-text("Export CSV")').first().click()]);
    check('reports: CSV export downloads a file', !!dl && /csv$/i.test(dl.suggestedFilename()), dl && dl.suggestedFilename());

    // sales target round-trip through the UI (real CSRF-protected write), then restore
    await page.evaluate(() => { location.hash = '#/kpi/sales-agents'; });
    await page.waitForSelector('.kpitgt', { timeout: 25000 }).catch(() => {});
    if (await page.locator('.kpitgt').count()) {
      const input = page.locator('.kpitgt').first();
      const agent = await input.getAttribute('data-agent');
      const original = await input.inputValue();
      await input.fill(String(Number(original) + 1000));
      await page.locator('button:has-text("Save")').first().click();
      await page.waitForTimeout(2500);
      const afterSave = await page.locator('.kpitgt[data-agent="' + agent + '"]').inputValue();
      check('sales target saved through the UI and re-read from the API', Number(afterSave) === Number(original) + 1000, original + ' -> ' + afterSave);
      await page.locator('.kpitgt[data-agent="' + agent + '"]').fill(original);
      await page.locator('.kpitgt[data-agent="' + agent + '"]').locator('xpath=following-sibling::button').click();
      await page.waitForTimeout(2500);
      const restored = await page.locator('.kpitgt[data-agent="' + agent + '"]').inputValue();
      check('sales target restored to its original value', Number(restored) === Number(original), original + ' vs ' + restored);
    } else {
      check('sales target round-trip (needs at least one sales agent)', false, 'no agent rows rendered');
    }

    // ---------------------------------------------------------------- C. server-side revocation reaches the open page
    console.log('\nC. Logout and revoked sessions');
    const cookies = await ctx.cookies();
    const csrf = (cookies.find(c => c.name === 'tst_csrf') || {}).value;
    const sess = (cookies.find(c => c.name === 'tst_session') || {}).value;
    // a second, independent client revokes the SAME session (as an admin ending it elsewhere would)
    const revoker = await browser.newContext();
    const out = await revoker.request.post(BASE + '/api/auth/logout', { headers: { Cookie: `tst_session=${sess}; tst_csrf=${csrf}`, 'X-CSRF-Token': csrf }, data: {} });
    check('session revoked server-side from elsewhere', out.ok(), 'status ' + out.status());
    await page.evaluate(() => fetch('/api/team', { credentials: 'same-origin' })).catch(() => {});
    await page.waitForURL(/\/login/, { timeout: 10000 }).catch(() => {});
    check('open dashboard is sent to /login on the next API call after revocation', new URL(page.url()).pathname === '/login', page.url());
    await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    check('new tab / refresh with the revoked session cannot open the dashboard', new URL(page.url()).pathname === '/login', page.url());
    await revoker.close();

    // fresh login, then use the UI sign-out button
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx2.request.post(BASE + '/api/auth/admin-login', { data: { email: EMAIL, password: PASSWORD } });
    const p2 = await ctx2.newPage();
    await p2.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector('#platform-header-strip', { timeout: 30000 });
    const tok = (await ctx2.cookies()).find(c => c.name === 'tst_session').value;
    await p2.locator('button:has-text("Sign Out")').click();
    await p2.waitForURL(/\/login/, { timeout: 15000 }).catch(() => {});
    check('Sign Out button lands on /login', new URL(p2.url()).pathname === '/login', p2.url());
    const probe = await (await browser.newContext()).request.get(BASE + '/api/auth/me', { headers: { Cookie: 'tst_session=' + tok } });
    check('the session cookie used before Sign Out is dead on the server', probe.status() === 401, 'status ' + probe.status());
    await p2.goBack().catch(() => {});
    await p2.waitForTimeout(1500);
    check('Back button after Sign Out does not reveal the dashboard', !(await p2.content()).includes('TST KPI MANAGEMENT') && !/\/dashboard/.test(new URL(p2.url()).pathname));

    check('no uncaught page errors during the run', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check('browser suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    await browser.close();
  }
  console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} total`);
  if (errors.length) console.log('page errors:\n  ' + errors.join('\n  '));
  fs.writeFileSync(path.join(ROOT, 'docs', 'integration', 'browser-test-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), pass, fail, results, pageErrors: errors, knownPreexistingPageErrors: [...new Set(known)] }, null, 2));
  process.exit(fail ? 1 : 0);
})();
