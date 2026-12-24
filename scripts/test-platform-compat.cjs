/**
 * Compatibility smoke test: existing WeSafety modules, sub-apps and public pages still load
 * after the security gate and KPI integration. Every route the shell itself lists on its "Apps"
 * page is visited as a signed-in Super Admin; each must render content with no new page errors.
 * This is a smoke test (loads + renders + no script errors), not a functional test of each module.
 */
const fs = require('node:fs');
const path = require('node:path');
let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) { try { ({ chromium } = require(c)); break; } catch (e) { /* next */ } }
if (!chromium) { console.error('playwright-core not found (set PLAYWRIGHT_CORE)'); process.exit(2); }

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ROOT = path.resolve(__dirname, '..');
const envValue = (n) => { try { const m = fs.readFileSync(path.join(ROOT, 'apps/platform/api/.env'), 'utf8').match(new RegExp('^' + n + '=(.*)$', 'm')); return m ? m[1].trim() : ''; } catch { return ''; } };
const EMAIL = process.env.TEST_SUPER_ADMIN_EMAIL || envValue('SEED_SUPER_ADMIN_EMAIL') || 'admin@tstpartner.com';
const PASSWORD = process.env.TEST_SUPER_ADMIN_PASSWORD || envValue('SEED_SUPER_ADMIN_PASSWORD');
const KNOWN = [/WS_APPS is not defined/]; // pre-existing: WeSafety's ISO route-bridge script runs outside the app closure

let pass = 0, fail = 0; const results = [];
const check = (n, ok, d = '') => { results.push({ name: n, ok: !!ok, detail: d }); ok ? pass++ : fail++; console.log((ok ? '  PASS  ' : '  FAIL  ') + n + (!ok && d ? '  -> ' + d : '')); };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const login = await ctx.request.post(BASE + '/api/auth/admin-login', { data: { email: EMAIL, password: PASSWORD } });
    check('Super Admin login', login.ok());
    const page = await ctx.newPage();
    let errs = [];
    page.on('pageerror', (e) => { if (!KNOWN.some(r => r.test(e.message))) errs.push(e.message); });
    await page.goto(BASE + '/dashboard#/apps', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#platform-header-strip', { timeout: 30000 }); // bridge has verified the session and re-rendered
    await page.waitForSelector('.wsac a', { timeout: 30000 });
    const apps = await page.$$eval('.wsac a', (as) => as.map(a => ({ name: a.textContent.trim().replace(/\s+/g, ' ').slice(0, 40), href: a.getAttribute('href') })));
    check('Apps page lists the WeSafety applications', apps.length >= 10, 'found ' + apps.length);
    check('Apps page lists TST KPI Management', apps.some(a => /TST KPI/.test(a.name) && a.href === '#/kpi'));

    const hashApps = apps.filter(a => a.href && a.href.startsWith('#/'));
    for (const a of hashApps) {
      errs = [];
      await page.evaluate((h) => { location.hash = h; }, a.href);
      await page.waitForTimeout(900);
      const stillOnShell = new URL(page.url()).pathname === '/dashboard';
      const len = stillOnShell ? await page.locator('#main').innerText().then(t => t.trim().length).catch(() => 0) : -1;
      check(`app "${a.name}" (${a.href}) renders content with no script errors`, (!stillOnShell || len > 20) && errs.length === 0, errs.slice(0, 2).join(' | ') || ('content length ' + len));
    }
    for (const a of apps.filter(a => a.href && !a.href.startsWith('#/'))) {
      const r = await ctx.request.get(new URL(a.href, BASE).toString());
      check(`app "${a.name}" external route ${a.href} responds`, r.status() < 400, 'status ' + r.status());
    }

    // sub-apps and public pages (no Super Admin needed; use a clean context)
    const anon = await browser.newContext();
    for (const [route, needle] of [['/', 'TST'], ['/login', ''], ['/iso/', ''], ['/customers/', ''], ['/learner/', '']]) {
      const r = await anon.request.get(BASE + route);
      const body = await r.text();
      check(`public/sub-app ${route} -> 200${needle ? ' and mentions ' + needle : ''}`, r.status() === 200 && (!needle || body.includes(needle)), 'status ' + r.status());
    }
    for (const asset of ['/shared-customers.js', '/culture-workspace.js', '/survey.html']) {
      const r = await anon.request.get(BASE + asset);
      check(`shared WeSafety asset ${asset} still served`, r.status() === 200, 'status ' + r.status());
    }
    const api = await anon.request.get(BASE + '/api/auth/password-policy');
    check('existing public TST API (/api/auth/password-policy) works', api.status() === 200);
  } catch (e) {
    check('compat suite completed without an unexpected error', false, e.stack || e.message);
  } finally { await browser.close(); }
  console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} total`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'integration', 'compat-test-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
