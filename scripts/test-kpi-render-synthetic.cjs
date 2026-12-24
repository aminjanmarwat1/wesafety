/**
 * RENDER test for the native KPI module using SYNTHETIC API payloads.
 *
 * The live database currently holds no business data (no orders/revenue), so the live browser test
 * cannot exercise the code paths that draw rows, charts, pagination, sorting and escaped text.
 * This test intercepts the KPI endpoints in the browser and answers with payloads shaped like the
 * real responses (taken from the PHP API's actual output / the TS client types). It proves the
 * RENDERING handles populated data; it does NOT prove any server calculation.
 *
 *   node scripts/test-kpi-render-synthetic.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const CANDIDATES = [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean);
let chromium;
for (const c of CANDIDATES) { try { ({ chromium } = require(c)); break; } catch (e) { /* next */ } }
if (!chromium) { console.error('playwright-core not found (set PLAYWRIGHT_CORE)'); process.exit(2); }

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ROOT = path.resolve(__dirname, '..');
const envValue = (n) => { try { const m = fs.readFileSync(path.join(ROOT, 'apps/platform/api/.env'), 'utf8').match(new RegExp('^' + n + '=(.*)$', 'm')); return m ? m[1].trim() : ''; } catch { return ''; } };
const EMAIL = process.env.TEST_SUPER_ADMIN_EMAIL || envValue('SEED_SUPER_ADMIN_EMAIL') || 'admin@tstpartner.com';
const PASSWORD = process.env.TEST_SUPER_ADMIN_PASSWORD || envValue('SEED_SUPER_ADMIN_PASSWORD');

let pass = 0, fail = 0; const results = [];
const check = (n, ok, d = '') => { results.push({ name: n, ok: !!ok, detail: d }); ok ? pass++ : fail++; console.log((ok ? '  PASS  ' : '  FAIL  ') + n + (!ok && d ? '  -> ' + d : '')); };

// ---------------------------------------------------------------- synthetic payloads
const XSS = '<img src=x onerror="window.__xss=1">';
const metric = (label, value, format = 'number') => ({ label, value, previous: value * 0.8, change: 25, changePercent: 25, delta: value * 0.2, trend: 'up', format, hint: 'hint ' + label });
const metrics = () => [metric('A', 10), metric('B', 2000, 'currency'), metric('C', 33.3, 'percent'), metric('D', 4)];
const pts = (n) => Array.from({ length: n }, (_, i) => ({ label: 'D' + i, current: i * 10, previous: i * 8 }));
const items = [{ label: 'Direct', current: 100, previous: 80 }, { label: 'Affiliate ' + XSS, current: 50, previous: null }];
const analytics = {
  period: { label: '01 Oct 2026 – 30 Oct 2026', previousLabel: 'prev', granularity: 'day', days: 30, from: '2026-10-01', to: '2026-10-30', compare: 'previous' },
  headline: [metric('Net revenue', 1200000, 'currency'), metric('Paid orders', 40), metric('New students', 12), metric('Enrollments', 30), metric('Commission earned', 90000, 'currency')],
  revenue: { metrics: metrics(), trend: pts(30), byChannel: items, byCourse: items },
  students: { metrics: metrics(), growth: pts(30), bySource: items },
  courses: { metrics: metrics(), enrollments: pts(30), performance: [{ id: 'c1', course: 'NEBOSH ' + XSS, revenue: 1000, previousRevenue: 900, enrollments: 5, completionRate: 80, orders: 5 }] },
  orders: { metrics: metrics(), trend: pts(30), statusMix: items, byMethod: items },
  affiliates: { metrics: metrics(), funnel: [{ stage: 'Clicks', current: 100, previous: 80 }], conversion: pts(30), top: [{ id: 'a1', name: 'Kamran Ali', clicks: 10, orders: 2, conversion: 20, revenue: 5000, previousRevenue: null }] },
  agents: { metrics: metrics(), trend: pts(30), performance: [{ id: 'AGT-0003', name: 'Ali Raza', revenue: 5000, previousRevenue: null, target: 10000, attainment: 50, deals: 2, leads: 9, winRate: 22 }] },
  commissions: { metrics: metrics(), trend: pts(30), byStatus: items },
};
const kpiv = (v) => ({ value: v, change: 5, hint: 'h' });
const dashboard = {
  rangeLabel: 'Last 30 days', period: { preset: '30d', label: 'x', days: 30 }, generatedAt: '2026-11-02T00:00:00Z',
  kpis: { totalStudents: kpiv(100), activeStudents: kpiv(40), newStudents: kpiv(5), activeCourses: kpiv(9), ordersToday: kpiv(2), pendingEnrollments: kpiv(3), affiliateConversions: kpiv(1), pendingTasks: kpiv(1) },
  trend: [], recentOrders: [], recentEnrollments: [], recentActivity: [], topCourses: [], topAffiliates: [],
  pendingTasks: [{ id: 't1', title: 'Verify payment ' + XSS, detail: 'ORD-1', type: 'payment', priority: 'high', dueLabel: 'Today', link: { to: 'order', id: '1' } }], today: {},
};
const reportTable = { id: 'orders', title: 'Orders', description: 'All orders', columns: [{ key: 'id', label: 'Order' }, { key: 'date', label: 'Date', format: 'date' }, { key: 'amount', label: 'Amount', format: 'currency' }, { key: 'status', label: 'Status', format: 'status' }], sort: 'date', dir: 'desc', page: 1, pageSize: 10, total: 25, totalPages: 3 };
const orderRows = (p) => Array.from({ length: 10 }, (_, i) => ({ id: `ORD-${p}-${i}${i === 0 ? XSS : ''}`, date: '2026-10-05', amount: 1500 * (i + 1), status: 'paid' }));
const report = {
  type: 'sales', title: 'Sales Report', period: '30d', range: { preset: '30d', label: 'Last 30 days', days: 30 }, previousPeriod: null, generatedAt: '2026-11-02T08:00:00Z', scope: 'staff',
  kpis: [metric('Net revenue', 90000, 'currency'), metric('Orders', 25)],
  trend: { title: 'Revenue', description: 'By month', format: 'currency', series: [{ key: 'revenue', label: 'Net revenue', color: 'x' }, { key: 'refunds', label: 'Refunds', color: 'y' }], data: [{ label: 'Sep', revenue: 5, refunds: 1 }, { label: 'Oct', revenue: 9, refunds: 0 }] },
  breakdowns: [{ title: 'By channel', description: 'where', format: 'currency', items: [{ label: 'Direct', value: 100, sub: '60%' }] }],
  tables: [{ ...reportTable, rows: orderRows(1) }], unused: [],
};
const affPerf = {
  range: { from: '2026-10-01', to: '2026-10-30', granularity: 'day' },
  totals: { clicks: 100, uniqueVisitors: 80, leads: 20, signups: 10, conversions: 5, orders: 6, paidOrders: 5, revenue: 50000, conversionRate: 6.2, commission: { earned: 5000, count: 5, pending: 1000, available: 2000, paid: 2000, reversed: 0, cancelled: 0 } },
  previous: { clicks: 80, uniqueVisitors: 60, leads: 10, signups: 5, conversions: 3, orders: 4, paidOrders: 3, revenue: 30000, conversionRate: 5, commission: { earned: 3000, count: 3, pending: 0, available: 0, paid: 3000, reversed: 0, cancelled: 0 } },
  series: Array.from({ length: 30 }, (_, i) => ({ date: '2026-10-' + String(i + 1).padStart(2, '0'), label: 'O' + i, clicks: i, leads: 1, signups: 1, conversions: i % 3, revenue: i * 100, commission: i * 10, granularity: 'day' })),
  links: [], courses: [{ courseId: 1, code: 'NEB', title: 'NEBOSH ' + XSS, orders: 3, paidOrders: 2, revenue: 9000 }], recentReferrals: [],
  leaderboard: [{ id: 'AFF-1', name: 'Kamran Ali', code: 'KAMRAN31', status: 'active', orders: 5, revenue: 40000, commission: 4000 }],
  commission: { earned: 5000, count: 5, pending: 1000, available: 2000, paid: 2000, reversed: 0, cancelled: 0, validationDays: 14 },
};
const agentRow = { id: 'AGT-0003', name: 'Ali Raza', email: 'a@x', region: 'Lahore', status: 'active', commissionRate: 5, monthlyTarget: 100000, leads: 10, customers: 4, sales: 3, revenue: 80000, commission: 4000, target: 100000, attainment: 80, conversion: 30 };
const team = { period: 'month', totals: { leads: 10, customers: 4, sales: 3, revenue: 80000, commission: 4000, target: 100000, attainment: 80, conversion: 30, avgDeal: 26666 }, previous: { leads: 5, customers: 2, sales: 2, revenue: 40000, commission: 2000, target: 100000, attainment: 40, conversion: 20 },
  months: Array.from({ length: 12 }, (_, i) => ({ label: 'M' + i, month: '2026-' + (i + 1), revenue: i * 1000, target: 5000, sales: i, leads: i * 2, commission: i * 50 })), leaderboard: [agentRow],
  pipeline: [{ stage: 'new', count: 4, value: 1000 }, { stage: 'won', count: 1, value: 5000 }], topCourses: [{ title: 'IOSH ' + XSS, sales: 2, revenue: 20000 }] };

const ok = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'ok', data }) });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  const known = [/^pageerror: WS_APPS is not defined$/]; // pre-existing, unrelated (WeSafety ISO route bridge)
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const login = await ctx.request.post(BASE + '/api/auth/admin-login', { data: { email: EMAIL, password: PASSWORD } });
    check('Super Admin login', login.ok());
    const seen = [];
    await ctx.route(/\/api\/(analytics|reports|affiliates\/performance|sales-agents\/team)/, async (route) => {
      const u = new URL(route.request().url()); const p = u.pathname; seen.push(p + u.search);
      if (p === '/api/analytics') return route.fulfill(ok(analytics));
      if (p === '/api/analytics/dashboard') return route.fulfill(ok(dashboard));
      if (p === '/api/reports/sales') return route.fulfill(ok(report));
      if (p === '/api/reports/options') return route.fulfill(ok({ types: ['sales'], scope: 'staff', courses: [], affiliates: [], agents: [], statuses: { sales: [{ id: 'paid', label: 'Paid' }] } }));
      if (p === '/api/reports/exports') return route.fulfill(ok([]));
      if (/\/api\/reports\/sales\/tables\/orders$/.test(p)) { const pg = Number(u.searchParams.get('page') || 1); return route.fulfill(ok({ items: orderRows(pg), page: pg, pageSize: 10, total: 25, totalPages: 3, sort: u.searchParams.get('sort'), dir: u.searchParams.get('dir') })); }
      if (p === '/api/affiliates/performance') return route.fulfill(ok(affPerf));
      if (p === '/api/sales-agents/team') return route.fulfill(ok(team));
      return route.continue();
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { const t = 'pageerror: ' + e.message; if (!known.some(r => r.test(t))) errors.push(t); });
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#platform-header-strip', { timeout: 30000 });

    const go = async (hash, waitFor) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForFunction((t) => { const b = document.getElementById('kpi-body'); return b && !/Loading live data/.test(b.textContent) && (!t || b.textContent.includes(t)); }, waitFor, { timeout: 20000 }).catch(() => {}); return page.locator('#kpi-body').innerText(); };
    const noXss = async () => !(await page.evaluate(() => window.__xss));

    // overview
    let t = await go('#/kpi', 'Pending tasks');
    check('overview: headline metrics render with formatted values', /PKR 1,200,000/.test(t) && /Paid orders/.test(t), t.slice(0, 120));
    check('overview: tables render populated rows (agents, tasks)', /Ali Raza/.test(t) && /Verify payment/.test(t));
    check('overview: charts drawn on canvases', (await page.locator('#kpi-body canvas').count()) >= 2);
    check('overview: API text is escaped (no HTML injection)', await noXss() && !(await page.locator('#kpi-body img[src="x"]').count()));

    // analytics: every section
    for (const [sec, needle] of [['revenue', 'Revenue by channel'], ['students', 'Learners by source'], ['courses', 'Course performance'], ['orders', 'Orders by status'], ['affiliates', 'Top affiliates'], ['agents', 'Agent performance'], ['commissions', 'Commissions by status']]) {
      t = await go('#/kpi/analytics?section=' + sec, needle);
      check(`analytics/${sec}: renders table + chart`, t.includes(needle) && (await page.locator('#kpi-body canvas').count()) >= 1, t.slice(0, 100));
    }
    check('analytics: escaped text safe', await noXss());

    // reports with data, pagination, sorting, export wiring
    t = await go('#/kpi/reports?type=sales', 'Orders');
    check('reports: KPIs, breakdown and table render', /Net revenue/.test(t) && /By channel/.test(t) && /ORD-1-1/.test(t) && /Page 1 of 3/.test(t), t.slice(0, 160));
    check('reports: formatted currency/date/status cells', /PKR 1,500/.test(t) && /05 Oct 2026/.test(t));
    await page.locator('button:has-text("Next ›")').first().click();
    await page.waitForFunction(() => /Page 2 of 3/.test(document.getElementById('kpi-body').textContent), null, { timeout: 8000 }).catch(() => {});
    check('reports: Next fetches page 2 from the table endpoint', /Page 2 of 3/.test(await page.locator('#kpi-body').innerText()) && seen.some(s => /tables\/orders.*page=2/.test(s)));
    await page.locator('.kpisort:has-text("Amount")').first().click();
    await page.waitForFunction(() => /Page 1 of 3/.test(document.getElementById('kpi-body').textContent), null, { timeout: 8000 }).catch(() => {});
    check('reports: sorting by a column re-queries with sort+dir and resets to page 1', seen.some(s => /tables\/orders.*sort=amount/.test(s)) && /Page 1 of 3/.test(await page.locator('#kpi-body').innerText()));
    check('reports: table ids with API text are escaped', await noXss());

    // affiliates, sales team
    t = await go('#/kpi/affiliates', 'Leaderboard');
    check('affiliates: totals, leaderboard and course rows render', /Kamran Ali/.test(t) && /KAMRAN31/.test(t) && /PKR 50,000/.test(t), t.slice(0, 140));
    check('affiliates: chart drawn', (await page.locator('#kpi-body canvas').count()) >= 1 && await noXss());
    t = await go('#/kpi/sales-team', 'Leaderboard');
    check('sales-team: totals, change vs previous, leaderboard, top courses render', /PKR 80,000/.test(t) && /Ali Raza/.test(t) && /IOSH/.test(t));
    check('sales-team: two charts drawn', (await page.locator('#kpi-body canvas').count()) >= 2 && await noXss());

    // layout sanity: sidebar block is compact
    const h = await page.evaluate(() => document.querySelector('.kpis-h').getBoundingClientRect().height);
    check('sidebar header is a compact bar (not stretched by shell CSS)', h > 20 && h < 80, 'height ' + Math.round(h));
    check('no uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await page.screenshot({ path: path.join(ROOT, 'docs', 'integration', 'screenshots', 'kpi-synthetic-sales-team.png') });
  } catch (e) {
    check('render suite completed without an unexpected error', false, e.stack || e.message);
  } finally { await browser.close(); }
  console.log(`\n${pass} passed, ${fail} failed, ${pass + fail} total`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'integration', 'render-synthetic-test-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), note: 'synthetic payloads; rendering only', pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
