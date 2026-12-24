/**
 * Real-browser test: every app opened inside the WeSafety Central Platform shows ONE global header and ONE sidebar;
 * embedded apps keep only their local workspace navigation; standalone URLs keep their own header.
 *   node scripts/test-header-integration.cjs      (screenshots -> docs/ui-ux/screenshots/dup-after)
 * Mock Super Admin session (real index.html + real bridge script from disk, identity API stubbed), like test-admin-header.cjs.
 */
const fs = require('node:fs');
const path = require('node:path');
let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) { try { ({ chromium } = require(c)); break; } catch (e) { /* next */ } }
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'apps/wesafety/public');
const OUT = path.join(ROOT, 'docs/ui-ux/screenshots/dup-after');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0; const results = [];
const check = (n, ok, d = '') => { results.push({ name: n, ok: !!ok, detail: d }); ok ? pass++ : fail++; console.log((ok ? '  PASS  ' : '  FAIL  ') + n + (!ok && d ? '  -> ' + d : '')); };

async function mock(ctx) {
  await ctx.addCookies([{ name: 'tst_csrf', value: 'x', url: BASE }]);
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(BASE).origin) return route.continue();
    const json = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.pathname === '/dashboard') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(PUB, 'index.html')) });
    if (u.pathname === '/wesafety-platform-integrated.js') return route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(PUB, 'wesafety-platform-integrated.js')) });
    if (u.pathname === '/tst-kpi-module.js') return route.fulfill({ contentType: 'application/javascript', body: 'window.__tstKpiModuleLoaded=true;' });
    if (u.pathname === '/api/auth/me') return json({ data: { user: { id: 'u', email: 'superadmin@example.test', name: 'Amina Rahman', role: 'super_admin', session: { portal: 'super_admin' }, profile: {}, mustChangePassword: false } } });
    if (u.pathname.startsWith('/api/')) return json({ error: 'not stubbed' }, 404); // 404 keeps optional cloud features (culture workspace sync) inactive
    for (const sub of ['iso', 'customers', 'learner']) if (u.pathname === '/' + sub || u.pathname === '/' + sub + '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(PUB, sub, 'index.html')) });
    return route.continue();
  });
}

/** Platform chrome that must not repeat inside the shell (page or frame). */
const SCAN = () => {
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const dup = [];
  document.querySelectorAll('.ws-main-app-link, .shh').forEach((e) => vis(e) && dup.push(e.className));
  document.querySelectorAll('body > header').forEach((e) => vis(e) && /WeSafety|TST/.test(e.textContent) && dup.push('header:' + e.textContent.slice(0, 30)));
  const sn = document.getElementById('site-nav');
  if (sn && vis(sn)) dup.push('site-nav');
  return dup;
};
const SIZES = [[1920, 1080], [1440, 900], [1366, 768], [1024, 768], [834, 1112], [768, 1024], [430, 932], [390, 844], [360, 800], [320, 640]];

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await mock(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const open = async (hash) => { await page.goto('about:blank'); await page.goto(BASE + '/dashboard' + hash, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#platform-header-strip .gah', { timeout: 20000 }); await page.waitForTimeout(1800); };
  const frameOf = async () => { const h = await page.waitForSelector('.ws-embed-frame', { timeout: 10000 }); const f = await h.contentFrame(); await f.waitForSelector('#nav', { timeout: 15000 }); await page.waitForTimeout(600); return f; };

  console.log('A. Every app opened from the shell');
  await open('');
  const apps = await page.evaluate(() => window.__WS.apps.filter((a) => a.href).map((a) => ({ k: a.k, name: a.en, href: a.href })));
  for (const a of apps) {
    check(a.k + ': opens inside the shell (hash route, no page navigation)', a.href[0] === '#', a.href);
    await open(a.href);
    const nStrip = await page.locator('#platform-header-strip').count();
    const nSide = await page.locator('#nav').count();
    let dups = await page.evaluate(SCAN);
    for (const f of page.frames()) if (f !== page.mainFrame()) { try { dups = dups.concat(await f.evaluate(SCAN)); } catch (e) { /* */ } }
    const sideVisible = await page.locator('#nav').isVisible();
    check(a.k + ': ONE global header, sidebar present, no duplicate chrome', nStrip === 1 && nSide === 1 && sideVisible && dups.length === 0, 'strip=' + nStrip + ' side=' + nSide + ' dups=' + dups.join('|'));
    const gap = await page.evaluate(() => { const t = document.querySelector('#top .gwt'); const m = document.getElementById('main'); const first = m && [...m.children].find((c) => c.getBoundingClientRect().height > 0); return t && first ? Math.round(first.getBoundingClientRect().top - t.getBoundingClientRect().bottom) : -999; });
    check(a.k + ': content starts directly under the toolbar (gap ' + gap + 'px)', gap >= 0 && gap <= 48, 'gap ' + gap);
    await page.screenshot({ path: path.join(OUT, 'app-' + a.k + '.png') });
  }

  console.log('B. ISO Audit / ISO Consultant (embedded)');
  for (const [hash, ws] of [['#/embed/iso-audit', 'audit'], ['#/embed/iso-consultant', 'consultant']]) {
    await open(hash);
    const f = await frameOf();
    check(ws + ': iframe is loaded with the explicit embedded flag', (await page.locator('.ws-embed-frame').getAttribute('src')).includes('embedded=1') && (await f.evaluate(() => document.documentElement.hasAttribute('data-ws-embedded'))));
    check(ws + ': page brand header removed from the DOM (not just hidden)', (await f.locator('body > header').count()) === 0);
    check(ws + ': "Apps & Services" link bar not created', (await f.locator('.ws-main-app-link').count()) === 0);
    check(ws + ': local workspace tabs kept', (await f.locator('.ws-local-bar #nav button').allInnerTexts()).join(',').includes('Home') && (await f.locator('.ws-local-bar #nav button').count()) >= 3, (await f.locator('#nav').innerText()).replace(/\n/g, ' '));
    check(ws + ': role switcher kept (moved into the local bar)', (await f.locator('.ws-local-bar #role').count()) === 1);
    const tops = await f.evaluate(() => Math.round(document.querySelector('.ws-local-bar').getBoundingClientRect().top));
    check(ws + ': no reserved empty header height (local bar at top ' + tops + 'px)', tops <= 2, 'top ' + tops);
    check(ws + ': sidebar highlights this app', await page.evaluate((w) => { const a = document.querySelector('#nav a[aria-current="page"]'); return !!a && a.textContent.includes(w === 'audit' ? 'ISO Audit' : 'ISO Consultant'); }, ws));
    await page.screenshot({ path: path.join(OUT, 'embedded-iso-' + ws + '-1440.png') });
    await f.locator('.ws-local-bar #nav button', { hasText: 'Home' }).click(); await page.waitForTimeout(300);
    check(ws + ': local tab "Home" works', (await f.locator('main').innerText()).trim().length > 20);
    await f.locator('.ws-local-bar #nav button', { hasText: 'Customers' }).click(); await page.waitForTimeout(700);
    check(ws + ': local tab "Customers" works and stays in the frame', (await f.locator('main').innerText()).length > 10 && (await page.locator('.ws-embed-frame').count()) === 1);
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.ws-embed-frame'); const f2 = await frameOf();
    check(ws + ': refresh keeps embedded mode and one header', (await page.locator('#platform-header-strip').count()) === 1 && (await f2.locator('body > header').count()) === 0);
    await page.locator('#top [aria-controls="gwt-appsmenu"]').click(); await page.locator('#gwt-appsmenu a[href="#/apps"]').click(); await page.waitForTimeout(600);
    check(ws + ': back to Apps & Services', (await page.evaluate(() => location.hash)) === '#/apps' && (await page.locator('.ws-embed-frame').count()) === 0);
  }
  await open('#/apps');
  check('Apps & Services card for ISO Audit points at the embedded route', (await page.locator('a.wsacl[href="#/embed/iso-audit"]').count()) === 1);
  check('Apps & Services card for ISO Consultant points at the embedded route', (await page.locator('a.wsacl[href="#/embed/iso-consultant"]').count()) === 1);
  check('Apps & Services card for Customers points at the in-shell view', (await page.locator('a.wsacl[href="#/clients"]').count()) === 1);
  await page.locator('a.wsacl[href="#/embed/iso-audit"]').click(); await page.waitForSelector('.ws-embed-frame');
  check('clicking the ISO Audit card opens it embedded', (await page.evaluate(() => location.hash)) === '#/embed/iso-audit');
  for (const h of ['#/iso-auditor', '#/iso-system-builder']) {
    await open(h);
    check('legacy ' + h + ' still opens the shell-native ISO view (unchanged), one global header', (await page.locator('#platform-header-strip').count()) === 1 && (await page.locator('.ws-embed-frame').count()) === 0 && (await page.evaluate(() => location.hash)) === h && (await page.locator('#main').innerText()).length > 40);
  }

  console.log('C. Customers (in-shell native view)');
  await open('#/clients');
  check('Customers renders the shared directory inside the shell', (await page.locator('#main [data-shared-customers]').count()) === 1 && (await page.locator('.ws-embed-frame').count()) === 0);

  console.log('D. Standalone mode is preserved');
  for (const [url, label] of [['/iso/?workspace=audit', 'ISO Audit'], ['/iso/?workspace=consultant', 'ISO Consultant']]) {
    await page.goto('about:blank'); await page.goto(BASE + url, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500);
    check('standalone ' + label + ': own header + Apps & Services bar + tabs', (await page.locator('body > header .brand').count()) === 1 && (await page.locator('.ws-main-app-link').count()) === 1 && (await page.locator('#nav button').count()) >= 3);
    check('standalone ' + label + ': not in embedded mode', !(await page.evaluate(() => document.documentElement.hasAttribute('data-ws-embedded'))));
    if (label === 'ISO Audit') await page.screenshot({ path: path.join(OUT, 'standalone-iso-1440.png') });
  }
  await page.goto('about:blank'); await page.goto(BASE + '/iso/?workspace=audit&embedded=1', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200);
  check('embedded flag is ignored when the page is not framed by the shell', (await page.locator('body > header .brand').count()) === 1);
  await page.goto('about:blank'); await page.goto(BASE + '/customers/', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(800);
  check('standalone /customers/ keeps its navigation', (await page.locator('#site-nav').count()) === 1);
  for (const u of ['/learner/?module=training&lang=en#/hv/learn', '/learner/?module=safety&lang=en#/hv/safe', '/survey.html']) {
    await page.goto('about:blank'); await page.goto(BASE + u, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(800);
    check('standalone ' + u + ' still loads', (await page.locator('body').innerText()).length > 20);
  }

  console.log('E. Responsive: embedded ISO + in-shell Customers');
  for (const [w, h] of SIZES) {
    for (const hash of ['#/embed/iso-consultant', '#/clients']) {
      await page.setViewportSize({ width: w, height: h });
      await open(hash);
      const key = w + 'x' + h + ' ' + hash;
      const r = await page.evaluate(() => {
        const vw = innerWidth;
        const zone = [...document.querySelectorAll('#platform-header-strip, #platform-header-strip *, #top, #top *')].filter((e) => !e.closest('.gah-pop') && e.getBoundingClientRect().width > 0).map((e) => Math.ceil(e.getBoundingClientRect().right - vw));
        const fr = document.querySelector('.ws-embed-frame');
        return { zoneOverflow: Math.max(0, ...zone), page: document.documentElement.scrollWidth - vw, frameRight: fr ? Math.ceil(fr.getBoundingClientRect().right - vw) : 0, frameH: fr ? Math.round(fr.getBoundingClientRect().height) : 0 };
      });
      check(key + ': header + toolbar no overflow', r.zoneOverflow <= 0, JSON.stringify(r));
      if (hash.includes('embed')) {
        const f = await frameOf();
        const inner = await f.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, hdr: document.querySelectorAll('body > header, .ws-main-app-link').length, nav: !!document.querySelector('.ws-local-bar #nav button'), role: !!document.querySelector('.ws-local-bar #role') }));
        check(key + ': app has no horizontal overflow, no duplicate header, local nav + role reachable', inner.over <= 0 && inner.hdr === 0 && inner.nav && inner.role, JSON.stringify(inner));
        check(key + ': frame fits the viewport width', r.frameRight <= 0 && r.frameH >= 480, JSON.stringify(r));
        if ([1440, 1024, 768, 390, 320].includes(w)) await page.screenshot({ path: path.join(OUT, 'embedded-iso-consultant-' + w + '.png') });
      } else if (r.page > 0) console.log('        info: page content overflows by ' + r.page + 'px (Customers directory; header/toolbar do not)');
    }
  }

  const KNOWN = [/WS_APPS is not defined/, /is not valid JSON/, /setting 'innerHTML'/, /Invalid or unexpected token/];
  const real = [...new Set(errors.filter((e) => !KNOWN.some((k) => k.test(e))))];
  check('no new page errors (known pre-existing/mock errors excluded)', real.length === 0, real.slice(0, 4).join(' | '));
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
