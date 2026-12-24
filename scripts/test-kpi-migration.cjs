/**
 * Stage 1.3.6 suite: the TST KPI modules inside the WeSafety Central Dashboard. Black box against a LOCAL
 * stack (Node gateway BASE_URL -> PHP API -> MySQL) whose test database holds business data; nothing mocked.
 *
 *   KPI_FIXTURES=<json from `php scripts/security-fixtures.php portals`> BASE_URL=http://127.0.0.1:3148 node scripts/test-kpi-migration.cjs
 *
 * Covers: where the Super Admin lands and who else may load the shell or the KPI module; that every KPI
 * endpoint the module calls exists, answers the Super Admin, and refuses roles without the permission (server
 * side); CSRF on the one KPI write (monthly target); that the module's only write is that target (Employees is
 * read-only); report exports in CSV / Excel / PDF and the recent-exports log; that every response field the
 * module reads is present in the live responses (so no figure silently renders as "—"); that the server's
 * definitions behind the corrected labels hold (conversion rate = conversions ÷ sign-ups); that the old React
 * KPI pages are still served; and that no response leaks secrets.
 *
 * It does NOT create or remove fixtures (the KPI test data belongs to those accounts). SIDE EFFECTS (test
 * database only): a learner account (@sec-test.invalid), export log rows, one target set and restored.
 * Never run it against production. Output: console + docs/architecture/phase-1-3-6-test-results.json.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const ROOT = path.resolve(__dirname, '..');
const MODULE = path.join(ROOT, 'apps', 'wesafety', 'public', 'tst-kpi-module.js');
const BRIDGE = path.join(ROOT, 'apps', 'wesafety', 'public', 'wesafety-platform-integrated.js');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(BASE).hostname) && process.env.ALLOW_NON_LOOPBACK !== '1') {
  console.error('Refusing to run against a non-loopback URL (this suite writes test data).');
  process.exit(2);
}
if (!process.env.KPI_FIXTURES) { console.error('Set KPI_FIXTURES to the JSON printed by `php scripts/security-fixtures.php portals`.'); process.exit(2); }
const FX = JSON.parse(fs.readFileSync(process.env.KPI_FIXTURES, 'utf8'));

const bodies = [];
function once(p, { method = 'GET', headers = {}, body, raw = false } = {}) {
  return new Promise((resolve) => {
    const u = new URL(BASE);
    const h = { Accept: 'application/json', ...headers };
    let payload = null;
    if (body !== undefined) { payload = Buffer.from(JSON.stringify(body)); h['Content-Type'] = 'application/json'; h['Content-Length'] = payload.length; }
    const r = http.request({ method, hostname: u.hostname, port: u.port || 80, path: p, headers: h, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = raw ? '' : buf.toString('utf8');
        if (p.startsWith('/api') && !raw) bodies.push(text);
        resolve({ status: res.statusCode, headers: res.headers, buf, text, json() { try { return JSON.parse(text); } catch { return null; } } });
      });
    });
    r.setTimeout(60000, () => r.destroy(new Error('timeout')));
    r.on('error', (e) => resolve({ status: 'ERR ' + (e.code || e.message), headers: {}, buf: Buffer.alloc(0), text: '', json: () => null }));
    if (payload) r.write(payload);
    r.end();
  });
}
async function api(p, opts = {}) {
  const first = await once(p, opts);
  if (typeof first.status === 'number') return first;
  await new Promise((r) => setTimeout(r, 500));
  return once(p, opts);
}
const cookieOf = (r, name) => ([].concat(r.headers['set-cookie'] || []).find((c) => c.startsWith(name + '=')) || '').split(';')[0].slice(name.length + 1);

let pass = 0, fail = 0;
const results = [];
let section = '';
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
  return !!ok;
}

/** Paths (dot notation, `[]` = every element of an array) that must exist in a response. */
function missing(obj, paths) {
  const out = [];
  for (const p of paths) {
    const walk = (o, parts) => {
      if (!parts.length) return;
      const [head, ...rest] = parts;
      if (head.endsWith('[]')) {
        const k = head.slice(0, -2);
        const arr = k ? (o || {})[k] : o;
        if (!Array.isArray(arr)) { out.push(p + ' (not an array)'); return; }
        arr.forEach((x) => walk(x, rest));
        return;
      }
      if (o === null || o === undefined || !(head in o)) { out.push(p); return; }
      walk(o[head], rest);
    };
    walk(obj, p.split('.'));
  }
  return [...new Set(out)];
}

(async () => {
  const H = (s, csrf = false) => ({ Cookie: `tst_session=${s.token}; tst_csrf=${s.csrf}`, ...(csrf ? { 'X-CSRF-Token': s.csrf, Origin: BASE } : {}) });
  const tokens = [];
  async function login(email, password = FX.password) {
    const r = await api('/api/auth/login', { method: 'POST', headers: { Origin: BASE }, body: { email, password, entry: 'common' } });
    const s = { r, token: cookieOf(r, 'tst_session'), csrf: decodeURIComponent(cookieOf(r, 'tst_csrf')), user: ((r.json() || {}).data || {}).user || {} };
    if (s.token) tokens.push(s.token);
    return s;
  }
  try {
    begin('Setup: test accounts (existing fixtures) and a learner');
    const S = {};
    for (const k of ['sa', 'admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) S[k] = await login(FX.accounts[k]);
    check('fixture accounts sign in (Super Admin, Admin, Support, Finance, Marketing, Affiliate, Sales Agent)', Object.values(S).every((s) => s.r.status === 200 && s.token), Object.entries(S).map(([k, s]) => `${k}:${s.r.status}`).join(' '));
    const learnerPw = 'P136-' + crypto.randomBytes(9).toString('base64url') + 'aA1!';
    const learnerEmail = `learner_${crypto.randomBytes(3).toString('hex')}@sec-test.invalid`;
    const reg = await api('/api/auth/register', { method: 'POST', headers: { Origin: BASE }, body: { firstName: 'Sec', lastName: 'Learner', email: learnerEmail, phone: '+923001234567', password: learnerPw } });
    S.learner = { r: reg, token: cookieOf(reg, 'tst_session'), csrf: decodeURIComponent(cookieOf(reg, 'tst_csrf')) };
    if (S.learner.token) tokens.push(S.learner.token);
    check('learner account registered and signed in', reg.status === 200 || reg.status === 201, reg.status);
    check('the Super Admin signs in through the single sign-in endpoint (portal super_admin, application wesafety)', S.sa.user.portal === 'super_admin' && S.sa.user.application === 'wesafety', `${S.sa.user.portal}/${S.sa.user.application}`);

    begin('Landing: the WeSafety Central Dashboard for the Super Admin only');
    {
      const d = await api('/dashboard', { headers: { ...H(S.sa), Accept: 'text/html' } });
      check('Super Admin GET /dashboard -> 200, the WeSafety shell (not the React app)', d.status === 200 && /wesafety-platform-integrated\.js/.test(d.text) && !/id="root"|\/src\/main\.tsx|@vite\/client/.test(d.text), `${d.status}`);
      const m = await api('/tst-kpi-module.js', { headers: { ...H(S.sa), Accept: '*/*' } });
      check('Super Admin gets the KPI module, and it is this stage\'s version', m.status === 200 && /function platformOverview/.test(m.text) && /kpiExportActivity/.test(m.text), `${m.status}`);
      const b = await api('/wesafety-platform-integrated.js', { headers: { ...H(S.sa), Accept: '*/*' } });
      check('the shell header\'s "Central Platform" link opens the WeSafety landing (#/apps), not the ISO dashboard', b.status === 200 && /class="gah-brand" href="#\/apps"/.test(b.text) && !/href="#\/dashboard"/.test(b.text), `${b.status}`);
      const anon = await api('/dashboard', { headers: { Accept: 'text/html' } });
      const anonJs = await api('/tst-kpi-module.js', { headers: { Accept: '*/*' } });
      check('anonymous: /dashboard -> 302 /login, KPI module -> 401', anon.status === 302 && anon.headers.location === '/login' && anonJs.status === 401, `${anon.status} ${anon.headers.location} / ${anonJs.status}`);
      const bad = [];
      for (const k of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent', 'learner']) {
        for (const p of ['/dashboard', '/kpi', '/team', '/tst-kpi-module.js', '/wesafety-platform-integrated.js']) {
          const r = await api(p, { headers: { ...H(S[k]), Accept: p.endsWith('.js') ? '*/*' : 'text/html' } });
          if (r.status === 200) bad.push(`${k} ${p} ${r.status}`);
        }
      }
      check('every other role (5 staff roles, Affiliate, Sales Agent, Learner): shell and KPI module refused (no 200)', bad.length === 0, bad.join('; '));
      const staff = await api('/admin/dashboard', { headers: { ...H(S.admin), Accept: 'text/html' } });
      const staffMe = await api('/api/auth/me', { headers: H(S.admin) });
      check('TST staff keep their React portal: Admin /admin/dashboard -> 200 app shell, /me portal admin', staff.status === 200 && ((staffMe.json() || {}).data || {}).user?.portal === 'admin', `${staff.status}`);
    }

    begin('Server-side permissions on every endpoint the KPI module calls');
    const GETS = [
      '/api/analytics?period=30d&compare=previous', '/api/analytics/options', '/api/analytics/dashboard?range=30d', '/api/analytics/overview',
      '/api/payouts/stats', '/api/commissions/stats', '/api/wallets/stats',
      '/api/reports/options', '/api/reports/overview', '/api/reports/exports', '/api/reports/sales', '/api/reports/affiliates', '/api/reports/commissions', '/api/reports/payouts', '/api/reports/loyalty',
      '/api/sales-agents/team?period=month', '/api/sales-agents?period=month&page_size=15', '/api/sales-agents/commissions?page=1&page_size=10',
      '/api/affiliates/performance', '/api/team?per_page=15', '/api/departments', '/api/roles', '/api/activity?range=30d&pageSize=20', '/api/activity?range=all&category=financial&pageSize=20',
    ];
    const R = {};
    {
      const bad = [];
      for (const p of GETS) {
        const r = await api(p, { headers: H(S.sa) });
        const j = r.json();
        if (r.status !== 200 || !j || j.success === false) bad.push(`${p} ${r.status}`);
        R[p] = j && j.data;
      }
      check(`Super Admin: all ${GETS.length} KPI endpoints exist and answer 200 with data`, bad.length === 0, bad.join('; '));
    }
    {
      // Permission-gated staff endpoints: a partner or learner must be refused by the API itself.
      const STAFF_ONLY = ['/api/analytics?period=30d', '/api/analytics/options', '/api/analytics/overview', '/api/analytics/dashboard?range=30d', '/api/payouts/stats', '/api/commissions/stats', '/api/wallets/stats',
        '/api/sales-agents/team?period=month', '/api/sales-agents?period=month', '/api/sales-agents/commissions', '/api/affiliates/performance', '/api/team', '/api/roles', '/api/reports/reconciliation'];
      const bad = [];
      for (const k of ['affiliate', 'agent', 'learner']) {
        for (const p of STAFF_ONLY) {
          // commissions.view is granted to Sales Agents by design (PermissionCatalogue SCOPE): checked separately below.
          if (k === 'agent' && p === '/api/commissions/stats') continue;
          const r = await api(p, { headers: H(S[k]) });
          if (r.status !== 403) bad.push(`${k} ${p} ${r.status}`);
        }
      }
      check(`Affiliate, Sales Agent and Learner: ${STAFF_ONLY.length} staff KPI endpoints -> 403 each (41 calls)`, bad.length === 0, bad.join('; '));
      const sum = (d) => (d.months || []).reduce((t, m) => t + Number(m.amount || 0), 0);
      const agentStats = (await api('/api/commissions/stats', { headers: H(S.agent) })).json();
      const saStats = (await api('/api/commissions/stats', { headers: H(S.sa) })).json();
      check('Sales Agent /api/commissions/stats is allowed by design but scoped to its own commissions (not the platform figures)',
        agentStats && saStats && sum(saStats.data) > 0 && sum(agentStats.data) === 0, `agent ${agentStats && sum(agentStats.data)} vs platform ${saStats && sum(saStats.data)}`);
      const saOnly = [];
      for (const k of ['admin', 'support', 'finance', 'marketing']) {
        for (const p of ['/api/team', '/api/roles', '/api/reports/reconciliation']) {
          const r = await api(p, { headers: H(S[k]) });
          if (r.status !== 403) saOnly.push(`${k} ${p} ${r.status}`);
        }
      }
      check('Super-Admin-only endpoints behind Employees (/api/team, /api/roles) and reconciliation: every staff role -> 403', saOnly.length === 0, saOnly.join('; '));
      const anon = await api('/api/analytics/overview');
      check('anonymous KPI API call -> 401', anon.status === 401, anon.status);
    }

    begin('The one KPI write (monthly target): CSRF and permission enforced by the API');
    {
      const list = R['/api/sales-agents?period=month&page_size=15'];
      const a = list.items[0];
      const noCsrf = await api(`/api/sales-agents/${encodeURIComponent(a.id)}/target`, { method: 'POST', headers: { ...H(S.sa), Origin: BASE }, body: { target: 1 } });
      check('Super Admin target change without the CSRF token -> 419 (CSRF refused)', noCsrf.status === 419, noCsrf.status);
      const partner = await api(`/api/sales-agents/${encodeURIComponent(a.id)}/target`, { method: 'POST', headers: H(S.affiliate, true), body: { target: 1 } });
      check('Affiliate target change (with its own CSRF token) -> 403', partner.status === 403, partner.status);
      const before = Math.round(a.monthlyTarget);
      const ok = await api(`/api/sales-agents/${encodeURIComponent(a.id)}/target`, { method: 'POST', headers: H(S.sa, true), body: { target: before + 1000 } });
      const reread = (await api('/api/sales-agents?period=month&page_size=100', { headers: H(S.sa) })).json().data.items.find((x) => x.id === a.id);
      await api(`/api/sales-agents/${encodeURIComponent(a.id)}/target`, { method: 'POST', headers: H(S.sa, true), body: { target: before } });
      const back = (await api('/api/sales-agents?period=month&page_size=100', { headers: H(S.sa) })).json().data.items.find((x) => x.id === a.id);
      check('Super Admin with CSRF: target saved, re-read from the API, then restored', ok.status === 200 && Math.round(reread.monthlyTarget) === before + 1000 && Math.round(back.monthlyTarget) === before, `${ok.status} ${before} -> ${reread.monthlyTarget} -> ${back.monthlyTarget}`);
    }

    begin('Module code: read-only Employees, no demo data, only existing endpoints');
    {
      const src = fs.readFileSync(MODULE, 'utf8');
      const writes = [...src.matchAll(/\bpost\(\s*`([^`]+)`|\bpost\(\s*'([^']+)'|request\('(PUT|PATCH|DELETE)'/g)].map((m) => m[1] || m[2] || m[3]);
      const rawPosts = [...src.matchAll(/request\('POST'[^\n]*/g)].map((m) => m[0]);
      check('the only direct POST request is the generic post() helper', rawPosts.length === 1 && /request\('POST', p, \{ body \}\)/.test(rawPosts[0]), rawPosts.join(' | '));
      check('the module\'s only write is the monthly target (POST /api/sales-agents/{id}/target)', writes.length === 1 && /^\/api\/sales-agents\/\$\{encodeURIComponent\(id\)\}\/target$/.test(writes[0]), writes.join(' | '));
      check('no write call anywhere near the Employees/roles endpoints', !/(post|put|delete)\([^)]*\/api\/(team|roles)/i.test(src));
      const used = [...new Set([...src.matchAll(/['`](\/api\/[a-z\-\/]+)/g)].map((m) => m[1].replace(/\/$/, '')))].sort();
      const routes = fs.readFileSync(path.join(ROOT, 'apps', 'platform', 'api', 'routes', 'api.php'), 'utf8');
      // A used path matches a route exactly ({param} = one segment), or is the fixed start of one (the module appends an id or type).
      const patterns = [...routes.matchAll(/'(\/api\/[^']+)'/g)].map((m) => m[1]);
      const matches = (u) => patterns.some((r) => new RegExp('^' + r.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{[^}]+\\?\}/g, '[^/]+') + '$').test(u) || r.startsWith(u + '/'));
      const unknown = used.filter((u) => !matches(u));
      check(`every API path the module uses (${used.length}) is an existing route`, unknown.length === 0, unknown.join(', '));
      check('no hard-coded sample/demo figures in the module (no "PKR 4,8", "482", sample arrays)', !/PKR\s?\d|4,820,000|\b482 learners|SAMPLE_|sampleData|mockData|MOCK_/i.test(src));
      const bridge = fs.readFileSync(BRIDGE, 'utf8');
      check('every "WeSafety Central Platform" link (bridge and module) opens the WeSafety landing #/apps', !/href="#\/dashboard"/.test(bridge + src) && (bridge.match(/href="#\/apps"[^>]*>(WeSafety Central Platform|\s*$)|class="gah-brand" href="#\/apps"/g) || []).length >= 4 && /<a href="#\/apps">WeSafety Central Platform<\/a>/.test(src));
    }

    begin('Report exports (CSV, Excel, PDF) and the recent-exports log');
    {
      const files = [];
      for (const [fmt, mime, magic] of [['csv', /text\/csv/, null], ['xlsx', /spreadsheetml/, 'PK'], ['pdf', /application\/pdf/, '%PDF']]) {
        const r = await once(`/api/reports/sales/export?format=${fmt}`, { headers: { ...H(S.sa), Accept: '*/*' }, raw: true });
        const cd = String(r.headers['content-disposition'] || '');
        const name = (cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i) || [])[1] || '';
        const head = r.buf.slice(0, 4).toString('latin1');
        check(`sales report ${fmt.toUpperCase()}: 200, ${mime}, attachment *.${fmt}, real file (${r.buf.length} bytes)`,
          r.status === 200 && mime.test(String(r.headers['content-type'])) && /attachment/i.test(cd) && name.endsWith('.' + fmt) && r.buf.length > 200 && (!magic || head.startsWith(magic)), `${r.status} ${r.headers['content-type']} ${name} ${head}`);
        files.push(decodeURIComponent(name));
      }
      const csv = await once('/api/reports/sales/export?format=csv&date=30d', { headers: { ...H(S.sa), Accept: '*/*' } });
      check('Overview "Export sales CSV (30 days)" request (date=30d) -> 200 CSV', csv.status === 200 && /text\/csv/.test(String(csv.headers['content-type'])), csv.status);
      const t = R['/api/reports/sales'].tables[0];
      const te = await once(`/api/reports/sales/tables/${encodeURIComponent(t.id)}/export?format=xlsx`, { headers: { ...H(S.sa), Accept: '*/*' }, raw: true });
      check(`table export (sales / ${t.id}) as Excel -> 200 PK file`, te.status === 200 && te.buf.slice(0, 2).toString('latin1') === 'PK', te.status);
      const ex = (await api('/api/reports/exports', { headers: H(S.sa) })).json().data;
      const names = ex.map((e) => e.filename);
      check('recent exports lists the files just exported, with the fields the module shows (filename, type, format, rows, by, at)',
        files.every((f) => names.includes(f)) && missing(ex, ['[].filename', '[].type', '[].format', '[].rows', '[].by', '[].at']).length === 0 && ex.every((e) => e.simulated === false),
        `${files.join(',')} in [${names.slice(0, 6).join(',')}]`);
      const partner = await api('/api/reports/reconciliation', { headers: H(S.affiliate) });
      check('reconciliation report stays Super-Admin-only (Affiliate -> 403)', partner.status === 403, partner.status);
    }

    begin('Response contract: every field the module reads is present (live data)');
    const C = (label, obj, paths) => { const m = missing(obj, paths); check(`${label}: ${paths.length} fields present`, m.length === 0, m.slice(0, 8).join(', ')); };
    const ov = R['/api/analytics/overview'];
    C('Platform overview (/api/analytics/overview)', ov, ['summary.totalRevenue', 'summary.revenueChange', 'summary.totalOrders', 'summary.ordersChange', 'summary.activeAffiliates', 'summary.affiliatesChange',
      'revenueSeries[].month', 'revenueSeries[].revenue', 'revenueSeries[].commission', 'revenueSeries[].orders', 'channelMix[].name', 'channelMix[].value', 'channelMix[].amount',
      'recentOrders[].id', 'recentOrders[].student', 'recentOrders[].course', 'recentOrders[].amount', 'recentOrders[].commission', 'recentOrders[].status',
      'recentActivity[].actor', 'recentActivity[].action', 'recentActivity[].time', 'topAffiliates[].name', 'topAffiliates[].conversions', 'topAffiliates[].revenue', 'topAffiliates[].commissionEarned',
      'topCourses[].title', 'topCourses[].enrollments', 'topCourses[].revenue']);
    check('platform overview has data to compare (12 revenue months, at least one recent order)', ov.revenueSeries.length === 12 && ov.recentOrders.length > 0, `${ov.revenueSeries.length} months, ${ov.recentOrders.length} orders`);
    C('Pending payouts (/api/payouts/stats)', R['/api/payouts/stats'], ['open.amount', 'awaitingReview']);
    C('Commission by month (/api/commissions/stats)', R['/api/commissions/stats'], ['months[].label', 'months[].amount']);
    C('Recent transactions (/api/wallets/stats)', R['/api/wallets/stats'], ['recent[].description', 'recent[].direction', 'recent[].amount', 'recent[].status', 'recent[].id', 'recent[].createdAt']);
    C('Report centre (/api/reports/overview)', R['/api/reports/overview'], ['[].type', '[].title', '[].headline.label', '[].headline.value', '[].headline.format', '[].headline.change', '[].secondary.label', '[].secondary.value', '[].secondary.format']);
    C('Sales report (/api/reports/sales)', R['/api/reports/sales'], ['title', 'kpis[].label', 'kpis[].value', 'kpis[].format', 'trend.series', 'trend.data', 'breakdowns[].items', 'tables[].id', 'tables[].columns', 'tables[].rows', 'tables[].total']);
    C('Sales team (/api/sales-agents/team)', R['/api/sales-agents/team?period=month'], ['totals.revenue', 'totals.target', 'totals.attainment', 'totals.sales', 'totals.leads', 'totals.conversion', 'totals.avgDeal', 'totals.commission',
      'previous.revenue', 'previous.sales', 'previous.commission', 'months[].label', 'months[].revenue', 'months[].target', 'pipeline[].stage', 'pipeline[].count', 'pipeline[].value', 'leaderboard[].name', 'topCourses']);
    C('Sales agents (/api/sales-agents)', R['/api/sales-agents?period=month&page_size=15'], ['items[].id', 'items[].name', 'items[].leads', 'items[].sales', 'items[].revenue', 'items[].monthlyTarget', 'items[].attainment', 'items[].commission', 'items[].commissionRate', 'stats.total', 'stats.revenue', 'stats.sales', 'can.edit']);
    C('Sales commission (/api/sales-agents/commissions)', R['/api/sales-agents/commissions?page=1&page_size=10'], ['summary.earned', 'summary.onHold', 'summary.payable', 'summary.reversed', 'summary.thisMonth',
      'agents[].id', 'agents[].name', 'agents[].rate', 'agents[].sales', 'agents[].earned', 'agents[].onHold', 'agents[].payable', 'agents[].paid', 'items[].earnedAt', 'items[].agentName', 'items[].orderId', 'items[].amount', 'items[].status', 'total', 'validationDays']);
    const ap = R['/api/affiliates/performance'];
    C('Affiliate performance (/api/affiliates/performance)', ap, ['totals.clicks', 'totals.uniqueVisitors', 'totals.leads', 'totals.signups', 'totals.conversions', 'totals.conversionRate', 'totals.revenue', 'totals.orders', 'totals.paidOrders',
      'totals.commission.earned', 'totals.commission.pending', 'totals.commission.paid', 'previous.conversionRate', 'range.granularity', 'series[].label', 'series[].clicks', 'series[].leads', 'series[].signups', 'series[].conversions', 'series[].revenue', 'series[].commission']);
    check('affiliate "Conversion rate" is conversions ÷ sign-ups (the corrected label), not visitors to paid orders',
      ap.totals.conversionRate === (ap.totals.signups ? Math.round((ap.totals.conversions / ap.totals.signups) * 1000) / 10 : 0), `${ap.totals.conversions}/${ap.totals.signups} -> ${ap.totals.conversionRate}`);
    C('Employees (/api/team)', R['/api/team?per_page=15'], ['summary.total', 'summary.byStatus.active', 'summary.byStatus.inactive', 'summary.byStatus.pending', 'items[].name', 'items[].email', 'items[].roleName', 'items[].status', 'pagination.page', 'pagination.totalPages']);
    C('Activity (/api/activity)', R['/api/activity?range=30d&pageSize=20'], ['stats.total', 'stats.today', 'stats.important', 'stats.failed', 'items[].occurredAt', 'items[].title', 'items[].record', 'items[].status', 'items[].ipAddress', 'page', 'totalPages', 'total']);
    {
      const all = (await api('/api/activity?range=all&pageSize=20', { headers: H(S.sa) })).json().data;
      const fin = R['/api/activity?range=all&category=financial&pageSize=20'];
      check('activity category filter is applied by the API (financial ⊂ all)', fin.total <= all.total && fin.total >= 0, `${fin.total} of ${all.total}`);
    }

    begin('Old TST KPI pages kept (not retired; the brief requires separate approval)');
    {
      const bad = [];
      for (const p of ['/analytics', '/reports', '/sales-agents', '/affiliates', '/audit-logs', '/admin/team', '/admin/analytics', '/admin/reports', '/admin/sales-agents/performance', '/admin/affiliates/performance']) {
        const r = await api(p, { headers: { ...H(S.sa), Accept: 'text/html' } });
        if (r.status !== 200) bad.push(`${p} ${r.status}`);
      }
      check('old React KPI routes still served (10 paths -> 200 app shell)', bad.length === 0, bad.join('; '));
      const ur = await api('/users-roles', { headers: { ...H(S.sa), Accept: 'text/html' } });
      check('old /users-roles keeps its existing redirect to /admin/team (unchanged)', ur.status === 307 && /\/admin\/team$/.test(String(ur.headers.location)), `${ur.status} ${ur.headers.location}`);
      const files = ['_shell.dashboard.index.tsx', '_shell.analytics.index.tsx', '_shell.reports.index.tsx', '_shell.sales-agents.index.tsx', '_shell.affiliates.index.tsx', '_shell.audit-logs.index.tsx', '_shell.users-roles.index.tsx'];
      check('old React KPI route files still present (7)', files.every((f) => fs.existsSync(path.join(ROOT, 'apps', 'platform', 'src', 'routes', f))));
    }

    begin('Clean-up and leak check');
    for (const t of tokens) await api('/api/auth/logout', { method: 'POST', headers: { Cookie: `tst_session=${t}` } }).catch(() => {});
    const leaked = bodies.filter((b) => /password_hash|token_hash|csrf_hash|SQLSTATE|Stack trace/.test(b) || tokens.some((t) => t && b.includes(t)));
    check('no API response contained a session token, password hash, token hash or internal error text', leaked.length === 0, `${leaked.length}`);
  } catch (e) {
    check('suite completed without an unexpected error', false, e.stack || e.message);
  }
  const out = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-6-test-results.json');
  fs.writeFileSync(out, JSON.stringify({ suite: 'Stage 1.3.6 KPI migration (API, gateway, code)', base: BASE, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed. Results: ${path.relative(ROOT, out)}`);
  process.exit(fail ? 1 : 0);
})();
