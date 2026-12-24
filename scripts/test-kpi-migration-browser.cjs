/**
 * Stage 1.3.6 browser suite (real Microsoft Edge via playwright-core): the TST KPI modules inside the WeSafety
 * Central Dashboard, against a LOCAL stack whose test database holds business data. Nothing mocked.
 *
 *   KPI_FIXTURES=<json from `php scripts/security-fixtures.php portals`> BASE_URL=http://127.0.0.1:3148 \
 *   PLAYWRIGHT_CORE=<path to playwright-core> node scripts/test-kpi-migration-browser.cjs
 *
 * The Super Admin signs in through the real /login form and must land on the WeSafety Central Dashboard
 * (WeSafety home, not a React dashboard), reach the KPI app from WeSafety's own navigation rail, and move
 * through the eight KPI pages with the module's sidebar. On every page the figures on screen are compared
 * with the API response the page is built from, fetched in the same session (data accuracy). Also: exports
 * (CSV / Excel / PDF / activity CSV) downloaded and inspected, the monthly-target write round trip, read-only
 * Employees (no write request is sent), two figures cross-checked against the old React pages, a narrow
 * viewport and keyboard use, other roles refused, and sign-out.
 *
 * SIDE EFFECTS (test database only): export log rows; one target changed and restored.
 * Output: console + docs/architecture/phase-1-3-6-browser-results.json (+ screenshots in
 * docs/architecture/phase-1-3-6-screenshots/). Exit 1 if any check fails.
 */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CANDIDATES = [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean);
let chromium;
for (const c of CANDIDATES) { try { ({ chromium } = require(c)); break; } catch { /* next */ } }
if (!chromium) { console.error('playwright-core not found (set PLAYWRIGHT_CORE)'); process.exit(2); }

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(BASE).hostname)) { console.error('Refusing a non-loopback BASE_URL.'); process.exit(2); }
if (!process.env.KPI_FIXTURES) { console.error('Set KPI_FIXTURES.'); process.exit(2); }
const FX = JSON.parse(fs.readFileSync(process.env.KPI_FIXTURES, 'utf8'));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-6-screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const DL = fs.mkdtempSync(path.join(os.tmpdir(), 'p136-dl-'));

let pass = 0, fail = 0;
const results = [];
let section = '';
const begin = (n) => { section = n; console.log('\n' + n); };
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
  return !!ok;
}

// Same formatting as tst-kpi-module.js fmt(), so screen text can be compared with API values.
function fmtBy(v, f) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  switch (f) {
    case 'currency': return 'PKR ' + Math.round(n).toLocaleString('en-US');
    case 'percent': return n.toFixed(1) + '%';
    case 'points': return n.toLocaleString('en-US') + ' pts';
    case 'number': return Math.round(n).toLocaleString('en-US');
    default: return String(v);
  }
}
const cur = (v) => fmtBy(v, 'currency'), num = (v) => fmtBy(v, 'number'), pct = (v) => fmtBy(v, 'percent');

const KNOWN_PREEXISTING = [/WS_APPS is not defined/];
let chartEnv = null;

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [], known = [];
  const watch = (p) => {
    p.on('pageerror', (e) => { const t = `${p.url()}: ${e.message}`; (KNOWN_PREEXISTING.some((r) => r.test(t)) ? known : errors).push(t); });
    p.on('console', (m) => { if (m.type() === 'error' && /TypeError|ReferenceError|Uncaught|\[kpi\]/.test(m.text())) errors.push(`${p.url()}: console ${m.text().slice(0, 200)}`); });
  };
  async function signIn(ctx, email, password, home) {
    const p = await ctx.newPage();
    watch(p);
    await p.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await p.waitForTimeout(1500);
    await p.fill('#login-email', email);
    await p.fill('#login-password', password);
    await p.click('button[type="submit"]');
    await p.waitForURL((u) => u.pathname.startsWith(home), { timeout: 45000 }).catch(() => {});
    return p;
  }
  try {
    // ------------------------------------------------------------------ A. landing
    begin('A. The Super Admin lands on the WeSafety Central Dashboard');
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await signIn(ctx, FX.accounts.sa, FX.password, '/dashboard');
    await page.waitForFunction(() => document.getElementById('platform-header-strip') && document.documentElement.style.visibility !== 'hidden', null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const u0 = new URL(page.url());
    check('sign-in through the /login form ends on /dashboard', u0.pathname === '/dashboard', page.url());
    check('it is the WeSafety shell (header strip, WeSafety app object), not a React dashboard', await page.evaluate(() => !!document.getElementById('platform-header-strip') && !!window.__WS && !document.getElementById('root')));
    check('the first view is WeSafety\'s own landing (Apps & Services, #/apps), not the ISO dashboard, a KPI page or React', await page.evaluate(() => location.hash === '#/apps' && !!document.querySelector('.wsapps')), await page.evaluate(() => location.hash));
    check('header "TST + WeSafety Central Platform" link opens that landing (#/apps)', (await page.getAttribute('#platform-header-strip a.gah-brand', 'href')) === '#/apps');
    check('WeSafety\'s own navigation rail carries the TST KPI Management app', (await page.locator('#nav a[href="#/kpi"]').count()) >= 1, await page.locator('#nav').innerText().catch(() => ''));
    await page.screenshot({ path: path.join(SHOTS, '01-super-admin-landing-wesafety.png') });

    // helpers bound to this page
    const apiGet = (p) => page.evaluate(async (u) => { const r = await fetch(u, { credentials: 'same-origin', headers: { Accept: 'application/json' } }); const j = await r.json(); return j.data; }, p);
    const waitBody = async () => {
      await page.waitForFunction(() => { const b = document.getElementById('kpi-body'); return b && !/Loading live data/.test(b.textContent); }, null, { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(300);
    };
    const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(150); await waitBody(); };
    const bodyText = () => page.locator('#kpi-body').innerText().catch(() => '');
    const grids = (after) => page.evaluate((after) => {
      const body = document.getElementById('kpi-body');
      let grid = null;
      if (after) { const h = [...body.querySelectorAll('h2.kpih')].find((x) => x.textContent.trim().startsWith(after)); let n = h && h.nextElementSibling; while (n && !n.classList.contains('kpig')) n = n.nextElementSibling; grid = n; } else grid = body.querySelector('.kpig');
      return grid ? [...grid.querySelectorAll('.kpic')].map((c) => ({ l: c.querySelector('.kpic-l').textContent.trim(), v: c.querySelector('.kpic-v').textContent.trim(), arrow: c.querySelector('.kpic-f .pill') ? c.querySelector('.kpic-f .pill').textContent.trim() : '', hint: c.querySelector('.kpic-f').textContent.trim() })) : [];
    }, after);
    const rowsOf = (title) => page.evaluate((title) => {
      const p = [...document.querySelectorAll('#kpi-body .panel, #kpi-body details')].find((x) => { const h = x.querySelector('h2, summary b'); return h && h.textContent.trim() === title; });
      return p ? [...p.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.trim())) : null;
    }, title);
    const cardMap = (list) => Object.fromEntries(list.map((c) => [c.l, c]));
    const sameCards = (list, metrics) => { const m = cardMap(list); const bad = metrics.filter((x) => !m[x.label] || m[x.label].v !== fmtBy(x.value, x.format)).map((x) => `${x.label}: screen ${m[x.label] && m[x.label].v} vs API ${fmtBy(x.value, x.format)}`); return bad; };

    // ------------------------------------------------------------------ B. navigation
    begin('B. Navigation: WeSafety rail -> KPI app -> module sidebar (8 pages)');
    await page.click('#nav a[href="#/kpi"]');
    await waitBody();
    check('clicking the rail app opens #/kpi (KPI Overview)', (await page.evaluate(() => location.hash)) === '#/kpi' && (await page.locator('#main h1').first().innerText()).trim() === 'TST KPI Overview');
    const PAGES = [
      ['KPI Overview', '#/kpi', 'TST KPI Overview'], ['Business Analytics', '#/kpi/analytics', 'Business Analytics'], ['KPI Reports & Exports', '#/kpi/reports', 'KPI Reports & Exports'],
      ['Sales Team Performance', '#/kpi/sales-team', 'Sales Team Performance'], ['Sales Agents & Targets', '#/kpi/sales-agents', 'Sales Agents & Targets'], ['Affiliate Performance', '#/kpi/affiliates', 'Affiliate Performance'],
      ['Employees & Teams', '#/kpi/employees', 'Employees & Teams'], ['Activity Log', '#/kpi/activity', 'Activity Log'],
    ];
    const labels = await page.locator('#kpi-side .kpis-list a').allInnerTexts();
    check('module sidebar lists the eight required modules in the brief\'s order', JSON.stringify(labels.map((s) => s.trim())) === JSON.stringify(PAGES.map((p) => p[0])), labels.join(' | '));
    for (const [label, hash, title] of PAGES) {
      await page.click(`#kpi-side a[href="${hash}"]`);
      await page.waitForTimeout(150);
      await waitBody();
      const h1 = (await page.locator('#main h1').first().innerText()).trim();
      const cur1 = (await page.locator('#kpi-side a[aria-current="page"]').innerText().catch(() => '')).trim();
      const body = await bodyText();
      check(`"${label}": opens ${hash}, title "${title}", marked current, live data without an error`, (await page.evaluate(() => location.hash)) === hash && h1 === title && cur1 === label && body.length > 40 && !/Could not load/.test(body), `${h1} / ${cur1} / ${body.slice(0, 120)}`);
      await page.screenshot({ path: path.join(SHOTS, `kpi-${hash === '#/kpi' ? 'overview' : hash.split('/').pop()}.png`), fullPage: true });
    }
    check('breadcrumb "WeSafety Central Platform" opens the WeSafety landing (#/apps)', (await page.getAttribute('#main .crumb a', 'href')) === '#/apps');
    await page.click('#main .crumb a');
    await page.waitForFunction(() => location.hash === '#/apps' && document.querySelector('.wsapps'), null, { timeout: 10000 }).catch(() => {});
    check('following the breadcrumb shows the WeSafety Apps page, which lists TST KPI Management', (await page.evaluate(() => location.hash)) === '#/apps' && /TST KPI Management/.test(await page.locator('.wsapps').innerText().catch(() => '')));
    await page.click('#nav a[href="#/kpi"]');
    await waitBody();
    await page.evaluate(() => { location.hash = '#/team'; });
    await page.waitForFunction(() => location.hash === '#/kpi/employees', null, { timeout: 10000 }).catch(() => {});
    check('old #/team link still redirects to #/kpi/employees', (await page.evaluate(() => location.hash)) === '#/kpi/employees');

    // ------------------------------------------------------------------ C. data accuracy
    begin('C1. Overview: screen = API (platform overview of the former TST dashboard, headline, snapshot)');
    await go('#/kpi');
    {
      const [ov, pay, com, wal, a, d] = await Promise.all([apiGet('/api/analytics/overview'), apiGet('/api/payouts/stats'), apiGet('/api/commissions/stats'), apiGet('/api/wallets/stats'),
        apiGet('/api/analytics?period=30d&compare=previous'), apiGet('/api/analytics/dashboard?range=30d')]);
      const P = cardMap(await grids('Platform overview'));
      const s = ov.summary;
      check('Net revenue, Total orders, Active affiliates, Pending payouts = API',
        P['Net revenue']?.v === cur(s.totalRevenue) && P['Total orders']?.v === num(s.totalOrders) && P['Active affiliates']?.v === num(s.activeAffiliates) && P['Pending payouts']?.v === cur(pay.open.amount),
        JSON.stringify({ screen: [P['Net revenue']?.v, P['Total orders']?.v, P['Active affiliates']?.v, P['Pending payouts']?.v], api: [cur(s.totalRevenue), num(s.totalOrders), num(s.activeAffiliates), cur(pay.open.amount)] }));
      const expArrow = (c) => (c === null || c === undefined || c === 0 ? '' : Math.abs(c).toFixed(1) + '%');
      check('revenue and order changes are the server\'s percentages (or none when there is no comparison)', P['Net revenue'].arrow.endsWith(expArrow(s.revenueChange)) && P['Total orders'].arrow.endsWith(expArrow(s.ordersChange)) && (s.revenueChange === null ? /Last 30 days/.test(P['Net revenue'].hint) : /vs previous 30 days/.test(P['Net revenue'].hint)),
        `${P['Net revenue'].arrow}/${s.revenueChange} ${P['Total orders'].arrow}/${s.ordersChange}`);
      check('Active affiliates hint shows the server\'s count of approvals this month; Pending payouts the awaiting-review count', P['Active affiliates'].hint.includes(`${s.affiliatesChange} new approvals this month`) && P['Pending payouts'].hint.includes(`${pay.awaitingReview} awaiting review`), `${P['Active affiliates'].hint} | ${P['Pending payouts'].hint}`);
      const months = await rowsOf('Revenue, last 12 months');
      check('Revenue, last 12 months: 12 rows, every month\'s net revenue, commission and orders = API', months && months.length === 12 && ov.revenueSeries.every((m, i) => months[i][0] === m.month && months[i][1] === cur(m.revenue) && months[i][2] === cur(m.commission) && months[i][3] === num(m.orders)), JSON.stringify(months && months.slice(-2)));
      const mix = await rowsOf('Revenue by channel');
      check('Revenue by channel rows = API (share and amount)', mix && (ov.channelMix.length ? ov.channelMix.every((c, i) => mix[i][0] === c.name && mix[i][1] === pct(c.value) && mix[i][2] === cur(c.amount)) : mix.length === 0), JSON.stringify(mix));
      const ro = await rowsOf('Recent orders');
      check('Recent orders rows = API (order, amount, commission)', ro && ro.length === ov.recentOrders.length && ov.recentOrders.every((o, i) => ro[i][0].includes(o.id) && ro[i][2] === cur(o.amount) && ro[i][3] === cur(o.commission)), `${ro && ro.length} vs ${ov.recentOrders.length}`);
      const ra = await rowsOf('Recent activity');
      check('Recent activity rows = API', ra && ra.length === ov.recentActivity.length && ov.recentActivity.every((x, i) => ra[i][0] === x.actor && ra[i][1] === x.action), `${ra && ra.length} vs ${ov.recentActivity.length}`);
      const ta = await rowsOf('Affiliate performance');
      check('Affiliate performance (top partners) rows = API', ta && ta.length === ov.topAffiliates.length && ov.topAffiliates.every((x, i) => ta[i][1] === num(x.conversions) && ta[i][2] === cur(x.revenue) && ta[i][3] === cur(x.commissionEarned)), `${ta && ta.length} vs ${ov.topAffiliates.length}`);
      const tc = await rowsOf('Top courses');
      check('Top courses rows = API', tc && tc.length === ov.topCourses.length && ov.topCourses.every((x, i) => tc[i][0].includes(x.title) && tc[i][1] === num(x.enrollments) && tc[i][2] === cur(x.revenue)), `${tc && tc.length} vs ${ov.topCourses.length}`);
      const cm = await rowsOf('Commission earned');
      check('Commission earned by month rows = API', cm && cm.length === com.months.length && com.months.every((m, i) => cm[i][0] === m.label && cm[i][1] === cur(m.amount)), `${cm && cm.length} vs ${com.months.length}`);
      const rt = await rowsOf('Recent transactions');
      check('Recent transactions: newest 5 = API', rt && rt.length === Math.min(5, wal.recent.length) && wal.recent.slice(0, 5).every((t, i) => rt[i][3] === cur(t.amount)), `${rt && rt.length} vs ${wal.recent.length}`);
      const bad = sameCards(await grids('Headline performance'), a.headline);
      check(`Headline performance cards (${a.headline.length}) = API`, bad.length === 0, bad.join('; '));
      const SN = cardMap(await grids('Operational snapshot'));
      check('Operational snapshot (learners, courses, orders today, pending enrolments) = API', SN['Total learners']?.v === num(d.kpis.totalStudents.value) && SN['Active courses']?.v === num(d.kpis.activeCourses.value) && SN['Pending enrolments']?.v === num(d.kpis.pendingEnrollments.value), JSON.stringify([SN['Total learners']?.v, d.kpis.totalStudents.value]));
      check('business data is present (the comparison is not all zeros)', s.totalRevenue > 0 && ov.recentOrders.length > 0, `${s.totalRevenue}`);
      const ch = await page.evaluate(() => ({ library: !!window.Chart, canvases: document.querySelectorAll('#kpi-body canvas').length, drawn: [...document.querySelectorAll('#kpi-body canvas')].filter((c) => window.Chart && window.Chart.getChart(c)).length, notes: document.querySelectorAll('#kpi-body .kpi-nochart').length }));
      chartEnv = ch;
      check('charts: drawn when the charting library loads, otherwise each chart frame says it could not load (no blank frame)', ch.library ? ch.canvases > 0 && ch.drawn === ch.canvases && ch.notes === 0 : ch.canvases === 0 && ch.notes >= 2, JSON.stringify(ch));
    }

    begin('C2. Analytics: screen = API for two sections');
    await go('#/kpi/analytics');
    {
      const a = await apiGet('/api/analytics?period=30d&compare=previous');
      let bad = sameCards(await grids(), a.revenue.metrics);
      check(`Revenue section metric cards (${a.revenue.metrics.length}) = API`, bad.length === 0, bad.join('; '));
      await page.click('#kpi-body nav.wsmodnav a:has-text("Orders")');
      await page.waitForFunction(() => /section=orders/.test(location.hash), null, { timeout: 10000 }).catch(() => {});
      await waitBody();
      bad = sameCards(await grids(), a.orders.metrics);
      check(`Orders section metric cards (${a.orders.metrics.length}) = API`, bad.length === 0, bad.join('; '));
      const st = await rowsOf('Orders by status');
      check('Orders by status rows = API', st && st.length === a.orders.statusMix.length && a.orders.statusMix.every((x, i) => st[i][0] === x.label && st[i][1] === num(x.current)), JSON.stringify(st && st.slice(0, 3)));
    }

    begin('C3. Reports & exports: screen = API; CSV / Excel / PDF downloads; recent exports');
    await go('#/kpi/reports');
    {
      const [r, centre] = await Promise.all([apiGet('/api/reports/sales'), apiGet('/api/reports/overview')]);
      const bad = sameCards(await grids(), r.kpis);
      check(`Sales report KPI cards (${r.kpis.length}) = API`, bad.length === 0, bad.join('; '));
      const rc = await rowsOf('Report centre');
      check('Report centre: one row per report (5) with the API\'s headline and secondary figures', rc && rc.length === centre.length && centre.every((x, i) => rc[i][0] === x.title && rc[i][1].includes(fmtBy(x.headline.value, x.headline.format)) && rc[i][2].includes(fmtBy(x.secondary.value, x.secondary.format))), JSON.stringify(rc && rc.map((x) => x.slice(0, 2))));
      const t0 = r.tables[0];
      const tr = await page.evaluate((id) => document.querySelectorAll(`#krt-${id} tbody tr`).length, t0.id);
      check(`first report table (${t0.id}) shows the API's page of rows`, tr === Math.max(1, t0.rows.length), `${tr} vs ${t0.rows.length}`);
      const got = [];
      for (const fmt of ['CSV', 'XLSX', 'PDF']) {
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }).catch(() => null), page.click(`#kpi-body button:has-text("Export ${fmt}")`)]);
        if (!dl) { got.push(null); continue; }
        const f = path.join(DL, dl.suggestedFilename());
        await dl.saveAs(f);
        const head = fs.readFileSync(f).slice(0, 4).toString('latin1');
        got.push({ name: dl.suggestedFilename(), size: fs.statSync(f).size, head });
      }
      check('Export CSV / XLSX / PDF each download a real file (.csv text, .xlsx PK zip, .pdf %PDF)',
        got.every(Boolean) && /\.csv$/.test(got[0].name) && /\.xlsx$/.test(got[1].name) && got[1].head.startsWith('PK') && /\.pdf$/.test(got[2].name) && got[2].head.startsWith('%PDF') && got.every((g) => g.size > 200), JSON.stringify(got));
      await go('#/kpi/reports?type=sales&date=30d');
      await page.evaluate(() => window.kpiReload());
      await waitBody();
      const ex = await rowsOf('Recent exports');
      check('Recent exports now lists the three downloaded files', ex && got.filter(Boolean).every((g) => ex.some((row) => row[0] === g.name)), JSON.stringify(ex && ex.slice(0, 4).map((x) => x[0])));
      await page.click('#kpi-body button:has-text("Open report") >> nth=0');
      await page.waitForFunction(() => /type=(affiliates|commissions|payouts|loyalty)/.test(location.hash), null, { timeout: 10000 }).catch(() => {});
      await waitBody();
      check('"Open report" in the report centre switches to that report', /type=(affiliates|commissions|payouts|loyalty)/.test(await page.evaluate(() => location.hash)) && !/Could not load/.test(await bodyText()));
    }

    begin('C4. Sales team performance: screen = API; change shown only where TST shows it');
    await go('#/kpi/sales-team');
    {
      const t = await apiGet('/api/sales-agents/team?period=month');
      const T = t.totals;
      const C = cardMap(await grids());
      const exp = { Revenue: cur(T.revenue), Target: cur(T.target), 'Target attainment': pct(T.attainment), Sales: num(T.sales), Leads: num(T.leads), Conversion: pct(T.conversion), 'Average deal': cur(T.avgDeal), Commission: cur(T.commission) };
      const bad = Object.entries(exp).filter(([k, v]) => !C[k] || C[k].v !== v).map(([k, v]) => `${k}: ${C[k] && C[k].v} vs ${v}`);
      check('all eight team cards = API', bad.length === 0, bad.join('; '));
      check('no invented "% change" on Target, Target attainment, Leads or Conversion', ['Target', 'Target attainment', 'Leads', 'Conversion'].every((k) => C[k] && !C[k].arrow), ['Target', 'Target attainment', 'Leads', 'Conversion'].map((k) => C[k] && C[k].arrow).join(','));
      const pl = await page.evaluate(() => { const p = [...document.querySelectorAll('#kpi-body .panel')].find((x) => /Pipeline by stage/.test(x.querySelector('h2')?.textContent || '')); return p ? [...p.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.trim())) : null; });
      check('pipeline table: leads and expected value per stage = API', pl && pl.length === t.pipeline.length && t.pipeline.every((x, i) => pl[i][1] === num(x.count) && pl[i][2] === cur(x.value)), JSON.stringify(pl));
      check('sales test data present (revenue > 0, target > 0)', T.revenue > 0 && T.target > 0, `${T.revenue}/${T.target}`);
    }

    begin('C5. Sales agents & targets: screen = API; commission; target write round trip');
    await go('#/kpi/sales-agents');
    {
      const [r, cm] = await Promise.all([apiGet('/api/sales-agents?search=&period=month&sort=revenue&dir=desc&page=1&page_size=15'), apiGet('/api/sales-agents/commissions?page=1&page_size=10')]);
      const rows = await page.evaluate(() => [...document.querySelectorAll('#kpi-body .tbl tbody tr')].filter((tr) => tr.querySelector('.kpitgt') || tr.cells.length === 10).map((tr) => [...tr.cells].map((td) => td.innerText.trim())));
      check('agent rows = API (revenue, attainment, commission earned, rate per agent)', rows.length === r.items.length && r.items.every((a, i) => rows[i][0].includes(a.id) && rows[i][5] === cur(a.revenue) && rows[i][7] === pct(a.attainment) && rows[i][8] === cur(a.commission) && rows[i][9] === pct(a.commissionRate)), JSON.stringify(rows.slice(0, 2)));
      const C = cardMap(await grids('Sales commission'));
      const s = cm.summary;
      check('sales commission summary = API (earned, pending validation, available, reversed)', C['Earned (all agents)']?.v === cur(s.earned) && C['Pending validation']?.v === cur(s.onHold) && C['Available in wallets']?.v === cur(s.payable) && C['Reversed by refunds']?.v === cur(s.reversed),
        JSON.stringify([C['Earned (all agents)']?.v, cur(s.earned)]));
      const ca = await rowsOf('Commission by agent');
      check('commission by agent rows = API', ca && ca.length === cm.agents.length && cm.agents.every((x, i) => ca[i][3] === cur(x.earned) && ca[i][5] === cur(x.payable)), `${ca && ca.length} vs ${cm.agents.length}`);
      const input = page.locator('.kpitgt').first();
      const agent = await input.getAttribute('data-agent');
      const original = Number(await input.inputValue());
      await input.fill(String(original + 1000));
      await page.locator(`button[data-agent="${agent}"]`).click();
      await page.waitForTimeout(2500); await waitBody();
      const saved = Number(await page.locator(`.kpitgt[data-agent="${agent}"]`).inputValue());
      const apiSaved = (await apiGet('/api/sales-agents?period=month&page_size=100')).items.find((x) => x.id === agent).monthlyTarget;
      await page.locator(`.kpitgt[data-agent="${agent}"]`).fill(String(original));
      await page.locator(`button[data-agent="${agent}"]`).click();
      await page.waitForTimeout(2500); await waitBody();
      const restored = Number(await page.locator(`.kpitgt[data-agent="${agent}"]`).inputValue());
      check('monthly target saved through the UI (CSRF-protected), re-read from the API, then restored', saved === original + 1000 && Math.round(apiSaved) === original + 1000 && restored === original, `${original} -> ${saved}/${apiSaved} -> ${restored}`);
    }

    begin('C6. Affiliate performance: screen = API; corrected conversion-rate label; funnel');
    await go('#/kpi/affiliates');
    {
      const p = await apiGet('/api/affiliates/performance');
      const T = p.totals, P = p.previous;
      const C = cardMap(await grids());
      const exp = { Clicks: num(T.clicks), Leads: num(T.leads), 'Sign-ups': num(T.signups), Conversions: num(T.conversions), 'Conversion rate': pct(T.conversionRate), Revenue: cur(T.revenue), Orders: num(T.orders), 'Commission earned': cur(T.commission.earned) };
      const bad = Object.entries(exp).filter(([k, v]) => !C[k] || C[k].v !== v).map(([k, v]) => `${k}: ${C[k] && C[k].v} vs ${v}`);
      check('all eight affiliate cards = API (incl. Leads and Conversions as on the TST page)', bad.length === 0, bad.join('; '));
      check('Conversion rate is described as conversions ÷ sign-ups with the previous rate, no % change of a %', C['Conversion rate'] && /Conversions ÷ sign-ups/.test(C['Conversion rate'].hint) && C['Conversion rate'].hint.includes('was ' + pct(P.conversionRate)) && !C['Conversion rate'].arrow && !/Visitors to paid orders/.test(await bodyText()), C['Conversion rate'] && C['Conversion rate'].hint);
      const fu = await rowsOf('Conversion funnel');
      const step = (a, b) => (b ? pct((a / b) * 100) : '—');
      check('funnel = API counts, each step as a share of the step before', fu && fu.length === 4 && fu[0][1] === num(T.clicks) && fu[1][1] === num(T.leads) && fu[2][1] === num(T.signups) && fu[3][1] === num(T.conversions) && fu[1][2] === step(T.leads, T.clicks) && fu[3][2] === step(T.conversions, T.signups), JSON.stringify(fu));
      const br = await page.evaluate(() => document.querySelectorAll('#kpi-body details tbody tr').length);
      const brOpen = await page.evaluate(() => [...document.querySelectorAll('#kpi-body details')].some((d) => d.open));
      check('per-period breakdown (revenue, commission) is collapsed by default and has one row per API bucket', !brOpen && br === Math.max(1, p.series.length), `${br} vs ${p.series.length}`);
    }

    begin('C7. Employees: screen = API; read-only (no write request, no edit controls)');
    {
      const writes = [];
      const onReq = (req) => { if (req.method() !== 'GET' && new URL(req.url()).pathname.startsWith('/api/')) writes.push(`${req.method()} ${new URL(req.url()).pathname}`); };
      page.on('request', onReq);
      await go('#/kpi/employees');
      const t = await apiGet('/api/team?sort=name&dir=asc&page=1&per_page=15');
      const C = cardMap(await grids());
      check('Team members, Active, Inactive, Pending = API', C['Team members']?.v === num(t.summary.total) && C.Active?.v === num(t.summary.byStatus.active) && C.Inactive?.v === num(t.summary.byStatus.inactive) && C.Pending?.v === num(t.summary.byStatus.pending), JSON.stringify([C['Team members']?.v, t.summary.total]));
      const dir = await rowsOf('Employee directory');
      check('employee directory rows = API (name/e-mail, role, status)', dir && dir.length === t.items.length && t.items.every((m, i) => dir[i][0].includes(m.email) && dir[i][1] === m.roleName && dir[i][4] === m.status), `${dir && dir.length} vs ${t.items.length}`);
      const controls = await page.evaluate(() => [...document.querySelectorAll('#kpi-body button, #kpi-body input:not([type=search]), #kpi-body a[href*="edit"]')].map((b) => b.textContent.trim() || b.type).filter((t) => !/Previous|Next/.test(t)));
      check('no create / edit / deactivate / delete / reset controls on Employees', controls.length === 0, controls.join(','));
      await page.selectOption('#kpi-body select[data-kf="status"]', 'active');
      await waitBody();
      page.off('request', onReq);
      check('using the Employees page (load, filter) sent no write request to the API', writes.length === 0, writes.join(','));
    }

    begin('C8. Activity log: screen = API; category filter; export all (CSV)');
    await go('#/kpi/activity');
    {
      const a = await apiGet('/api/activity?range=30d&page=1&pageSize=20');
      const C = cardMap(await grids());
      check('Events, Today, Financial & security, Failed or flagged = API', C.Events?.v === num(a.stats.total) && C.Today?.v === num(a.stats.today) && C['Financial & security']?.v === num(a.stats.important) && C['Failed or flagged']?.v === num(a.stats.failed), JSON.stringify([C.Events?.v, a.stats.total, C['Financial & security']?.v, a.stats.important]));
      const rows = await rowsOf('Activity');
      check('activity rows = API (event, record, status)', rows && rows.length === a.items.length && a.items.every((e, i) => rows[i][2].includes(e.title) && rows[i][5] === (e.status || '')), `${rows && rows.length} vs ${a.items.length}`);
      await page.selectOption('#kpi-body select[data-kf="category"]', 'financial');
      await page.waitForFunction(() => /category=financial/.test(location.hash), null, { timeout: 10000 }).catch(() => {});
      await waitBody();
      const f = await apiGet('/api/activity?range=30d&category=financial&page=1&pageSize=20');
      const CF = cardMap(await grids());
      check('"Financial logs" filter: the page shows the API\'s financial figures', CF.Events?.v === num(f.stats.total) && /category=financial/.test(await page.evaluate(() => location.hash)), `${CF.Events?.v} vs ${f.stats.total}`);
      await page.selectOption('#kpi-body select[data-kf="category"]', 'all');
      await waitBody();
      const all = await apiGet('/api/activity?range=30d&page=1&pageSize=20');
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }).catch(() => null), page.click('#kpi-body button:has-text("Export all (CSV)")')]);
      let csvOk = false, detail = 'no download';
      if (dl) {
        const file = path.join(DL, dl.suggestedFilename());
        await dl.saveAs(file);
        const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
        const lines = text.split('\n');
        csvOk = /^audit-log-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()) && lines[0] === 'Log ID,Actor,Role,Action,Description,Target,IP,Time (PKT),Status' && lines.length - 1 === Math.min(all.total, 5000);
        detail = `${dl.suggestedFilename()} ${lines.length - 1} rows vs ${all.total}; header ${lines[0]}`;
      }
      check('Export all (CSV): same columns as the TST audit log, one line per matching entry', csvOk, detail);
    }

    begin('D. The same figures on the old React pages (kept, not retired)');
    {
      const reactNumber = async (url, label) => {
        const p = await ctx.newPage();
        watch(p);
        await p.goto(BASE + url, { waitUntil: 'networkidle' });
        await p.waitForTimeout(3000);
        const v = await p.evaluate((label) => {
          const el = [...document.querySelectorAll('p, span, div, dt')].find((x) => x.childElementCount === 0 && x.textContent.trim() === label);
          let n = el; for (let i = 0; i < 4 && n; i++) { n = n.parentElement; const m = n && n.innerText.replace(label, '').match(/\d[\d,]*/); if (m) return m[0].replace(/,/g, ''); }
          return null;
        }, label);
        await p.close();
        return v;
      };
      const reactTeam = await reactNumber('/admin/team', 'Total Team Members');
      const t = await apiGet('/api/team?per_page=15');
      await go('#/kpi/employees');
      const C = cardMap(await grids());
      check('team size: old React Team page = WeSafety Employees = API', reactTeam !== null && Number(reactTeam) === t.summary.total && C['Team members']?.v === num(t.summary.total), `react ${reactTeam}, module ${C['Team members']?.v}, api ${t.summary.total}`);
      const reactEvents = await reactNumber('/audit-logs', 'Total Events Logged');
      const all = await apiGet('/api/activity?range=all&page=1&pageSize=25');
      await go('#/kpi/activity?range=all');
      const A = cardMap(await grids());
      check('events logged (all time): old React Audit Logs = WeSafety Activity Log = API', reactEvents !== null && Math.abs(Number(reactEvents) - all.stats.total) <= 1 && A.Events?.v === num(all.stats.total), `react ${reactEvents}, module ${A.Events?.v}, api ${all.stats.total}`);
    }

    begin('E. Narrow screen and keyboard');
    {
      await page.setViewportSize({ width: 390, height: 844 });
      await go('#/kpi/sales-agents');
      const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.kpiw')).gridTemplateColumns.split(' ').length);
      check('390 px wide: the KPI sidebar stacks above the content (one column) and the page still loads', cols === 1 && !/Could not load/.test(await bodyText()), `${cols} columns`);
      await page.screenshot({ path: path.join(SHOTS, 'kpi-narrow-390px.png'), fullPage: false });
      await page.setViewportSize({ width: 1440, height: 900 });
      await go('#/kpi');
      await page.focus('#kpi-side .kpis-h');
      await page.keyboard.press('Enter');
      const collapsed = await page.locator('#kpi-side.collapsed').count();
      await page.keyboard.press('Enter');
      const expanded = await page.locator('#kpi-side.collapsed').count();
      check('the module sidebar collapses and expands from the keyboard (Enter), with aria-expanded', collapsed === 1 && expanded === 0 && (await page.getAttribute('#kpi-side .kpis-h', 'aria-expanded')) === 'true', `${collapsed}/${expanded}`);
      await page.focus('#kpi-side a[href="#/kpi/activity"]');
      await page.keyboard.press('Enter');
      await waitBody();
      check('a sidebar link opens its page from the keyboard', (await page.evaluate(() => location.hash)) === '#/kpi/activity');
    }

    // ------------------------------------------------------------------ F. other roles
    begin('F. Other roles keep their React portal and cannot open the KPI dashboard');
    for (const [k, home] of [['admin', '/admin/dashboard'], ['affiliate', '/affiliate/dashboard'], ['agent', '/sales-agent/dashboard']]) {
      const c = await browser.newContext();
      const p = await signIn(c, FX.accounts[k], FX.password, home);
      const landed = new URL(p.url()).pathname;
      await p.goto(BASE + '/dashboard#/kpi', { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(3500);
      const shell = await p.evaluate(() => !!window.__WS || !!document.getElementById('platform-header-strip'));
      const mod = await p.evaluate(async () => (await fetch('/tst-kpi-module.js', { credentials: 'same-origin' })).status);
      check(`${k}: lands on ${home} (React), /dashboard#/kpi does not open the WeSafety KPI app, module fetch refused`, landed.startsWith(home) && !shell && mod !== 200, `${landed} shell=${shell} module=${mod} now ${new URL(p.url()).pathname}`);
      await c.close();
    }

    begin('G. Sign-out from the WeSafety header');
    {
      const token = (await ctx.cookies()).find((c) => c.name === 'tst_session').value;
      await page.locator('button.gah-signout').click();
      await page.waitForURL(/\/login/, { timeout: 20000 }).catch(() => {});
      check('Sign Out lands on /login', new URL(page.url()).pathname === '/login', page.url());
      const probe = await (await browser.newContext()).request.get(BASE + '/api/auth/me', { headers: { Cookie: 'tst_session=' + token } });
      check('the session is ended on the server', probe.status() === 401, probe.status());
      await page.goBack().catch(() => {});
      await page.waitForTimeout(2000);
      const back = await page.evaluate(() => ({ path: location.pathname, shell: !!window.__WS || !!document.getElementById('platform-header-strip'), kpi: !!document.getElementById('kpi-body') }));
      check('the Back button after Sign Out does not reveal the dashboard or KPI data', !back.shell && !back.kpi, JSON.stringify(back));
    }
    check('no uncaught page errors or KPI console errors during the run', errors.length === 0, errors.slice(0, 4).join(' | '));
  } catch (e) {
    check('browser suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    await browser.close();
  }
  const out = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-6-browser-results.json');
  fs.writeFileSync(out, JSON.stringify({ suite: 'Stage 1.3.6 KPI migration (browser, Microsoft Edge)', base: BASE, ranAt: new Date().toISOString(), pass, fail, results, pageErrors: errors, knownPreexistingPageErrors: [...new Set(known)], chartLibrary: chartEnv }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed. Results: ${path.relative(ROOT, out)}`);
  if (known.length) console.log('known pre-existing page errors (excluded): ' + [...new Set(known)].join(' | '));
  process.exit(fail ? 1 : 0);
})();
