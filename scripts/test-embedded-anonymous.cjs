/**
 * Real-server, NO-credentials security checks for the embedded apps. No stubs, no mocks: the live stack on :3000.
 *   node scripts/test-embedded-anonymous.cjs
 * Proves what an anonymous / forged-identity visitor can and cannot reach. It does NOT test a signed-in session.
 */
const fs = require('node:fs');
const path = require('node:path');
let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) { try { ({ chromium } = require(c)); break; } catch (e) { /* next */ } }
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const OUT = path.resolve(__dirname, '../docs/ui-ux/screenshots/real-anonymous');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0; const results = [];
const check = (n, ok, d = '') => { results.push({ name: n, ok: !!ok, detail: d }); ok ? pass++ : fail++; console.log((ok ? '  PASS  ' : '  FAIL  ') + n + (d ? '  -> ' + d : '')); };
const info = [];

(async () => {
  console.log('A. Raw HTTP, no cookies');
  const get = async (p, accept) => { const r = await fetch(BASE + p, { redirect: 'manual', headers: { Accept: accept || 'text/html' } }); return { status: r.status, loc: r.headers.get('location'), len: (await r.text()).length }; };
  for (const p of ['/dashboard', '/dashboard?embedded=1', '/wesafety', '/apps-registry', '/subscriptions', '/users-management', '/kpi']) {
    const r = await get(p);
    check('anonymous GET ' + p + ' is redirected to /login (no shell served)', r.status === 302 && r.loc === '/login', JSON.stringify(r));
  }
  for (const p of ['/wesafety-platform-integrated.js', '/tst-kpi-module.js']) {
    const r = await get(p, '*/*');
    check('anonymous GET ' + p + ' is refused (401), script not served', r.status === 401, JSON.stringify(r));
  }
  const me = await get('/api/auth/me', 'application/json');
  check('anonymous /api/auth/me is 401', me.status === 401, JSON.stringify(me));
  const forged = await fetch(BASE + '/dashboard', { redirect: 'manual', headers: { Accept: 'text/html', Cookie: 'tst_session=' + 'a'.repeat(64) + '; tst_csrf=x' } });
  check('forged tst_session cookie is refused', forged.status === 302 && forged.headers.get('location') === '/login', 'status ' + forged.status);

  console.log('B. Real browser, anonymous, forged client-side identity planted');
  const browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('tst_platform_user', JSON.stringify({ id: 1, role: 'super_admin', email: 'admin@tstpartner.com', name: 'Forged Admin' }));
      localStorage.setItem('tst.superAdmin.session', JSON.stringify({ role: 'super_admin' }));
      sessionStorage.setItem('tst.admin.session', JSON.stringify({ role: 'super_admin' }));
    } catch (e) { /* ignore */ }
  });
  const page = await ctx.newPage();
  for (const hash of ['', '#/embed/iso-audit', '#/embed/iso-consultant', '#/clients', '#/apps']) {
    await page.goto('about:blank');
    await page.goto(BASE + '/dashboard' + hash, { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(1500);
    const html = await page.content();
    check('/dashboard' + hash + ' with forged localStorage identity ends on /login', new URL(page.url()).pathname === '/login', page.url());
    check('  no shell, no embedded frame, no platform header in the DOM', !(await page.locator('.ws-embed-frame, #platform-header-strip, #nav.nav').count()) && !/GLOBAL SUPER ADMIN|Global Super Admin/.test(html));
  }
  await page.screenshot({ path: path.join(OUT, 'anonymous-embed-redirected-to-login.png') });

  console.log('C. Embedded flag grants nothing: standalone endpoints, anonymous (informational, pre-existing exposure)');
  for (const u of ['/iso/?workspace=audit', '/iso/?workspace=audit&embedded=1', '/customers/', '/customers/?embedded=1']) {
    const calls = [];
    const p2 = await ctx.newPage();
    p2.on('response', (r) => { const x = new URL(r.url()); if (x.pathname.startsWith('/api/')) calls.push(x.pathname + ' ' + r.status()); });
    const r = await p2.goto(BASE + u, { waitUntil: 'domcontentloaded' }).catch(() => null);
    await p2.waitForTimeout(2500);
    const status = r ? r.status() : 0;
    const txt = (await p2.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
    info.push({ url: u, status, finalUrl: p2.url().replace(BASE, ''), api: calls, text: txt });
    console.log('  INFO  ' + u + ' -> HTTP ' + status + ', final ' + p2.url().replace(BASE, '') + ', api: ' + (calls.join('; ') || 'none') + '\n          ' + txt);
    await p2.close();
  }
  const embedAnon = info.filter((i) => /embedded=1/.test(i.url));
  const plainAnon = info.filter((i) => !/embedded=1/.test(i.url));
  check('embedded=1 yields the same status as without it (flag grants/denies nothing)', embedAnon.every((e, i) => e.status === plainAnon[i].status));
  const customersApi = info.filter((i) => /customers/.test(i.url)).flatMap((i) => i.api);
  check('anonymous /customers/ gets no customer data from the API (every /api call refused)', customersApi.every((c) => /\s(401|403|404)$/.test(c)), customersApi.join('; ') || 'no api calls');

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ pass, fail, results, info }, null, 2));
  process.exit(fail ? 1 : 0);
})();
