/**
 * Real-browser role-routing test: fresh browser context per sign-in, real login forms.
 *   TEST_SUPER_ADMIN_PASSWORD=... node scripts/test-role-routing.cjs
 * Accounts: Super Admin (existing), TST Admin/"Manager" (manager@tstpartner.com, role `admin`) and Student (existing,
 * default dev passwords overridable via env), plus temporary affiliate + sales-agent accounts created and removed by
 * scripts/security-fixtures.php.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) { try { ({ chromium } = require(c)); break; } catch (e) { /* next */ } }
if (!chromium) { console.error('playwright-core not found'); process.exit(2); }

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ROOT = path.resolve(__dirname, '..');
const PHP = fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php';
const OUT = path.join(ROOT, 'docs', 'integration', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
let SA = null; // a temporary Super Admin created by the fixture (the real account is not used)
const ADMIN = { email: 'manager@tstpartner.com', password: process.env.TEST_ADMIN_PASSWORD || 'Manager@123' };
const STUDENT = { email: 'student@example.com', password: process.env.TEST_STUDENT_PASSWORD || 'Student@123' };

let pass = 0, fail = 0; const results = [];
const check = (n, ok, d = '') => { results.push({ name: n, ok: !!ok, detail: d }); ok ? pass++ : fail++; console.log((ok ? '  PASS  ' : '  FAIL  ') + n + (!ok && d ? '  -> ' + d : '')); };
const OLD_TST_SIDEBAR = /Education Platform[\s\S]*Help & Support/; // the old TST React shell's brand + footer (always visible; its menu groups are collapsed)

async function signIn(browser, loginPath, creds, idPrefix, shot) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => { if (!/WS_APPS is not defined/.test(e.message)) errors.push(e.message); });
  await page.goto(BASE + loginPath, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForSelector(`#${idPrefix}-email`, { timeout: 30000 });
  await page.waitForTimeout(1500); // let React hydrate; an early click would submit the form natively (GET /login?)
  await page.fill(`#${idPrefix}-email`, creds.email);
  await page.fill(`#${idPrefix}-password`, creds.password);
  await page.getByRole('button', { name: /sign in/i }).first().click();
  await page.waitForURL((u) => !/\/(login|admin|secure-admin-login)\/?$/.test(u.pathname) || /dashboard/.test(u.pathname), { timeout: 25000 }).catch(() => {});
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  if (shot) await page.screenshot({ path: path.join(OUT, shot) });
  return { ctx, page, errors, url: new URL(page.url()) };
}
const isWeSafety = (page) => page.locator('#platform-header-strip').count().then((n) => n === 1);

(async () => {
  const fx = JSON.parse(execFileSync(PHP, [path.join(__dirname, 'security-fixtures.php'), 'logins'], { encoding: 'utf8' }));
  SA = { email: fx.superAdmin, password: fx.password };
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    // TEST 7 first: anonymous
    console.log('TEST 7 — anonymous /dashboard');
    {
      const ctx = await browser.newContext(); const p = await ctx.newPage();
      await p.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' }); await p.waitForLoadState('networkidle').catch(() => {});
      check('anonymous /dashboard ends on /login', new URL(p.url()).pathname === '/login', p.url());
      check('no protected content exposed', !(await p.content()).includes('TST KPI MANAGEMENT') && (await p.locator('#platform-header-strip').count()) === 0);
      await ctx.close();
    }

    console.log('\nTEST 1 — Super Admin signs in on /login');
    {
      const r = await signIn(browser, '/login', SA, 'login', 'role-1-superadmin-login.png');
      check('lands on /dashboard', r.url.pathname === '/dashboard', r.url.href);
      await r.page.waitForSelector('#platform-header-strip', { timeout: 30000 }).catch(() => {});
      check('shows the WeSafety central dashboard', await isWeSafety(r.page));
      check('shows GLOBAL SUPER ADMIN and TST KPI Management in the WeSafety rail', (await r.page.content()).includes('GLOBAL SUPER ADMIN') && (await r.page.locator('#nav a[href="#/kpi"]').count()) >= 1);
      check('old TST sidebar is NOT shown', !OLD_TST_SIDEBAR.test(await r.page.locator('body').innerText()));
      await r.page.screenshot({ path: path.join(OUT, 'role-1-superadmin-dashboard.png') });

      console.log('\nTEST 8 — refresh keeps the WeSafety dashboard');
      await r.page.reload({ waitUntil: 'domcontentloaded' });
      await r.page.waitForSelector('#platform-header-strip', { timeout: 30000 }).catch(() => {});
      check('after refresh still /dashboard with WeSafety', new URL(r.page.url()).pathname === '/dashboard' && (await isWeSafety(r.page)));
      check('KPI deep link survives refresh (#/kpi/analytics)', await (async () => { await r.page.goto(BASE + '/dashboard#/kpi/analytics'); await r.page.waitForSelector('#kpi-side', { timeout: 30000 }).catch(() => {}); return (await r.page.locator('#kpi-side').count()) === 1; })());

      console.log('\nIn-app route conflict — Super Admin inside the old React shell clicks "Dashboard"');
      await r.page.goto(BASE + '/orders', { waitUntil: 'domcontentloaded' });
      await r.page.waitForLoadState('networkidle').catch(() => {});
      await r.page.waitForFunction(() => /Help & Support/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
      const oldShell = OLD_TST_SIDEBAR.test(await r.page.locator('body').innerText());
      if (oldShell) {
        await r.page.getByRole('link', { name: /^dashboard$/i }).first().click().catch(() => {});
        await r.page.waitForSelector('#platform-header-strip', { timeout: 30000 }).catch(() => {});
        check('client-side "Dashboard" link from the old shell opens WeSafety', new URL(r.page.url()).pathname === '/dashboard' && (await isWeSafety(r.page)), r.page.url());
      } else {
        check('old React shell reachable at /orders for the Super Admin (precondition)', false, 'sidebar text not found');
      }
      check('no uncaught page errors (SA flow)', r.errors.length === 0, r.errors.slice(0, 2).join(' | '));
      await r.ctx.close();
    }

    console.log('\nSuper Admin signs in on /secure-admin-login (the private page)');
    {
      const r = await signIn(browser, '/secure-admin-login', SA, 'sa', 'role-1b-superadmin-private-login.png');
      await r.page.waitForSelector('#platform-header-strip', { timeout: 30000 }).catch(() => {});
      check('private page also lands on /dashboard with WeSafety', r.url.pathname === '/dashboard' && (await isWeSafety(r.page)), r.url.href);
      await r.ctx.close();
    }

    console.log('\nTEST 2/3 — TST Admin / Manager (role "admin")');
    {
      const r = await signIn(browser, '/login', ADMIN, 'login', 'role-2-tst-admin.png');
      check('opens the existing TST React admin portal (/admin/…)', /^\/admin\//.test(r.url.pathname), r.url.href);
      check('is NOT the WeSafety dashboard', !(await isWeSafety(r.page)) && r.url.pathname !== '/dashboard');
      await r.page.waitForFunction(() => /Help & Support/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
      check('React admin shell with TST modules visible', OLD_TST_SIDEBAR.test(await r.page.locator('body').innerText()));
      const direct = await r.page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' }); await r.page.waitForLoadState('networkidle').catch(() => {});
      check('TST Admin typing /dashboard does NOT get the WeSafety shell', !(await isWeSafety(r.page)) && new URL(r.page.url()).pathname === '/login', r.page.url());
      await r.ctx.close();
    }
    console.log('\nTEST 4 — Affiliate');
    { const r = await signIn(browser, '/login', { email: fx.affiliate, password: fx.password }, 'login', 'role-4-affiliate.png'); check('affiliate portal opens', /^\/affiliate\//.test(r.url.pathname), r.url.href); await r.ctx.close(); }
    console.log('\nTEST 5 — Sales Agent');
    { const r = await signIn(browser, '/login', { email: fx.salesAgent, password: fx.password }, 'login', 'role-5-sales-agent.png'); check('sales-agent portal opens', /^\/sales-agent\//.test(r.url.pathname), r.url.href); await r.ctx.close(); }
    console.log('\nTEST 6 — Student');
    { const r = await signIn(browser, '/login', STUDENT, 'login', 'role-6-student.png'); check('learner portal opens', /^\/student\//.test(r.url.pathname), r.url.href); await r.ctx.close(); }

    console.log('\nWrong password still fails');
    { const r = await signIn(browser, '/login', { email: SA.email, password: 'definitely-wrong-1' }, 'login'); check('Super Admin with a wrong password stays on /login with an error', r.url.pathname === '/login' && /invalid email or password/i.test(await r.page.locator('body').innerText()), r.url.href); await r.ctx.close(); }
  } catch (e) {
    check('suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    await browser.close();
    try { execFileSync(PHP, [path.join(__dirname, 'security-fixtures.php'), 'teardown'], { encoding: 'utf8' }); } catch (e) { console.error('WARNING: fixture teardown failed: ' + e.message); }
  }
  console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} total`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'integration', 'role-routing-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
