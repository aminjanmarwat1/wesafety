/**
 * Duplicate-header audit/test for the WeSafety Central Platform shell.
 *   node scripts/audit-duplicate-headers.cjs [outDir]    (default: docs/ui-ux/screenshots/dup-before)
 * Opens every integrated app inside the shell (mock Super Admin session: real index.html + real bridge script
 * from disk, identity API stubbed) and every standalone entry point, screenshots them and scans the page and any
 * iframe for a second platform header (brand bar, "Apps & Services" bar, app brand header, account controls).
 */
const fs = require('node:fs');
const path = require('node:path');
let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) { try { ({ chromium } = require(c)); break; } catch (e) { /* next */ } }
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'apps/wesafety/public');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'docs/ui-ux/screenshots/dup-before'));
fs.mkdirSync(OUT, { recursive: true });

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
    if (u.pathname === '/iso' || u.pathname.startsWith('/iso/') || u.pathname.startsWith('/customers') || u.pathname.startsWith('/learner')) {
      const sub = u.pathname.split('/')[1];
      const f = path.join(PUB, sub, 'index.html');
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(f) });
    }
    if (/\.(js|css|json|png|svg|jpg|woff2?)$/.test(u.pathname) && fs.existsSync(path.join(PUB, u.pathname))) return route.continue();
    return route.continue();
  });
}

/** Scan a frame for platform-level chrome that must not repeat inside the shell. */
const SCAN = () => {
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const found = [];
  const inShellChrome = (e) => e.closest('#platform-header-strip, #top, aside, #nav');
  const add = (kind, e) => { const r = e.getBoundingClientRect(); found.push({ kind, h: Math.round(r.height), text: (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 70) }); };
  document.querySelectorAll('.ws-main-app-link').forEach((e) => vis(e) && add('apps-and-services-bar', e));
  document.querySelectorAll('header.shh, .shh').forEach((e) => vis(e) && add('role-shell-brand-header', e));
  document.querySelectorAll('body > header, body > nav, #app-header').forEach((e) => { if (!inShellChrome(e) && vis(e) && /WeSafety|TST/.test(e.textContent)) add(e.tagName.toLowerCase() + '-brand', e); });
  const nav = document.getElementById('nav');
  if (nav && nav.classList.contains('mainnav') && vis(nav)) add('app-local-nav(keep)', nav);
  return found;
};

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await mock(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', () => {});
  await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#platform-header-strip .gah', { timeout: 20000 });
  await page.waitForTimeout(800);
  const apps = await page.evaluate(() => window.__WS.apps.filter((a) => a.href).map((a) => ({ k: a.k, name: a.en, href: a.href })));
  const EXTRA = [['legacy-iso-auditor', 'Legacy hash #/iso-auditor', '#/iso-auditor'], ['legacy-iso-builder', 'Legacy hash #/iso-system-builder', '#/iso-system-builder'], ['direct-iso-audit', 'Direct /iso/?workspace=audit', '/iso/?workspace=audit'], ['direct-iso-consultant', 'Direct /iso/?workspace=consultant', '/iso/?workspace=consultant'], ['direct-customers', 'Direct /customers/', '/customers/'], ['direct-learner-training', 'Direct /learner/?module=training', '/learner/?module=training&lang=en#/hv/learn'], ['direct-learner-safety', 'Direct /learner/?module=safety', '/learner/?module=safety&lang=en#/hv/safe'], ['direct-v42', 'Direct /v42/', '/v42/'], ['direct-survey', 'Direct /survey.html', '/survey.html']];
  const seen = new Set(apps.map((a) => a.k));
  for (const [k, name, href] of EXTRA) if (!seen.has(k)) apps.push({ k, name, href });
  const rows = [];
  const scanAll = async (label, mode) => {
    const entries = [];
    entries.push({ where: 'top', found: await page.evaluate(SCAN) });
    for (const f of page.frames()) { if (f === page.mainFrame()) continue; try { entries.push({ where: 'iframe ' + f.url().replace(BASE, ''), found: await f.evaluate(SCAN) }); } catch (e) { /* cross-origin */ } }
    return entries;
  };
  for (const a of apps) {
    const standalone = a.href[0] === '/';
    await page.goto('about:blank');
    if (standalone) { await page.goto(BASE + a.href, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1500); }
    else { await page.goto(BASE + '/dashboard' + a.href, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#platform-header-strip .gah', { timeout: 20000 }); await page.waitForTimeout(1500); }
    const e = await scanAll();
    const shot = 'app-' + a.k + '.png';
    await page.screenshot({ path: path.join(OUT, shot) });
    const dups = e.flatMap((x) => x.found.filter((f) => !/keep/.test(f.kind)).map((f) => ({ where: x.where, ...f })));
    rows.push({ k: a.k, name: a.name, href: a.href, opensAs: standalone ? 'STANDALONE PAGE (leaves shell)' : 'in-shell route', frames: page.frames().length - 1, url: page.url().replace(BASE, ''), globalHeaderPresent: !!(await page.$('#platform-header-strip')), dups, shot });
    console.log((dups.length ? 'DUP ' : 'ok  ') + a.k.padEnd(22) + (standalone ? 'standalone ' : 'in-shell   ') + dups.map((d) => d.kind + '@' + d.where).join(', '));
  }
  fs.writeFileSync(path.join(OUT, 'scan.json'), JSON.stringify(rows, null, 2));
  await browser.close();
})();
