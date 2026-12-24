/**
 * TST KPI MANAGEMENT — native WeSafety module.
 *
 * Every number on every page comes from the existing TST PHP REST API (/api/*) with the Super
 * Admin's own session. Nothing here is hard-coded, mocked or defaulted; when the API has no data
 * the page says so. All authorization is enforced by the API — this file only presents.
 *
 * Loaded by wesafety-platform-integrated.js AFTER the server has confirmed a Super Admin session,
 * and itself served only to such a session (see apps/website/local-server.cjs).
 *
 * Routes:  #/kpi (overview) · #/kpi/analytics · #/kpi/reports · #/kpi/sales-team
 *          #/kpi/sales-agents · #/kpi/affiliates · #/kpi/employees (alias #/team) · #/kpi/activity
 */
(function () {
  'use strict';
  if (window.__tstKpiModuleLoaded) return;
  window.__tstKpiModuleLoaded = true;

  // The WeSafety app runs in a closure; it exports exactly this API (see window.__WS in index.html).
  const W = window.__WS;
  if (!W) { throw new Error('WeSafety extension API (window.__WS) is missing; refusing to run.'); }
  const WS_APPS = W.apps, WS_SUITES = W.suites, WS_EXTRA_VIEWS = W.views;
  const esc = (s) => W.esc(s), toast = (m) => W.toast(m), render = () => W.render(), renderNav = (c) => W.renderNav(c);
  const isClientUser = () => W.isClientUser(), isAdmin = () => W.isAdmin(), denied = () => W.denied(), wsPins = (v) => W.pins(v);
  const cssv = (v) => W.cssv(v);

  // ------------------------------------------------------------------ navigation model
  const NAV_GROUPS = [
    ['Performance', [
      ['overview', 'KPI Overview', '#/kpi'],
      ['analytics', 'Business Analytics', '#/kpi/analytics'],
      ['reports', 'KPI Reports & Exports', '#/kpi/reports'],
    ]],
    ['Sales & partners', [
      ['sales-team', 'Sales Team Performance', '#/kpi/sales-team'],
      ['sales-agents', 'Sales Agents & Targets', '#/kpi/sales-agents'],
      ['affiliates', 'Affiliate Performance', '#/kpi/affiliates'],
      ['affiliate-manage', 'Affiliate Management', '#/kpi/affiliate-manage'],
    ]],
    ['People', [
      ['employees', 'Employees & Teams', '#/kpi/employees'],
    ]],
    ['Audit', [
      ['activity', 'Activity Log', '#/kpi/activity'],
    ]],
  ];
  const PAGE_TITLES = Object.fromEntries(NAV_GROUPS.flatMap(g => g[1]).map(p => [p[0], p[1]]));

  // ------------------------------------------------------------------ helpers
  const E = (s) => esc(s);
  const state = { token: 0, reports: null };
  const css = (v, fb) => { try { return cssv(v) || fb; } catch (e) { return fb; } };

  function fmt(v, f) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    switch (f) {
      case 'currency': return Number.isFinite(n) ? 'PKR ' + Math.round(n).toLocaleString('en-US') : E(v);
      case 'percent': return Number.isFinite(n) ? n.toFixed(1) + '%' : E(v);
      case 'points': return Number.isFinite(n) ? n.toLocaleString('en-US') + ' pts' : E(v);
      case 'number': return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : E(v);
      case 'date': return fmtDate(v);
      default: return E(v);
    }
  }
  function fmtDate(v) {
    const d = new Date(v);
    return isNaN(d) ? E(v) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fmtDateTime(v) {
    const d = new Date(v);
    return isNaN(d) ? E(v) : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  const cookie = (n) => { const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; };

  const KEEP_ALL = new Set(['period', 'range']); // for these, "all" is a real value, not "no filter"
  class ApiError extends Error { constructor(status, message, errors) { super(message); this.status = status; this.errors = errors || {}; } }

  async function request(method, path, { params, body } = {}) {
    const url = new URL(path, location.origin);
    Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && (v !== 'all' || KEEP_ALL.has(k))) url.searchParams.set(k, v); });
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') headers['X-CSRF-Token'] = cookie('tst_csrf');
    const res = await fetch(url, { method, credentials: 'same-origin', headers, body: body === undefined ? undefined : JSON.stringify(body) });
    let json = null;
    try { json = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok || !json || json.success === false) throw new ApiError(res.status, (json && json.message) || ('Request failed (' + res.status + ')'), json && json.errors);
    return json.data;
  }
  const get = (p, params) => request('GET', p, { params });
  const post = (p, body) => request('POST', p, { body });
  const put = (p, body) => request('PUT', p, { body });
  const del = (p) => request('DELETE', p, {});

  async function download(path, params, fallbackName) {
    const url = new URL(path, location.origin);
    Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && v !== 'all') url.searchParams.set(k, v); });
    const res = await fetch(url, { credentials: 'same-origin', headers: { Accept: '*/*' } });
    if (!res.ok) { let m = 'The download failed.'; try { m = (await res.json()).message || m; } catch (e) {} throw new ApiError(res.status, m); }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const name = (cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i) || [])[1] || fallbackName;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = decodeURIComponent(name);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  const notify = (m) => toast(m);

  // ------------------------------------------------------------------ shared UI pieces
  function arrow(change, invert) {
    if (change === null || change === undefined || change === 0) return '';
    const up = change > 0, flat = change === 0;
    const good = flat ? null : (invert ? !up : up);
    const cls = flat ? '' : (good ? 'ok' : 'major');
    return `<span class="pill ${cls}" title="Change versus the comparison period">${flat ? '＝' : up ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}%</span>`;
  }
  function metricCard(m) {
    const ch = m.changePercent !== undefined ? m.changePercent : m.change;
    return `<div class="panel kpic"><div class="kpic-l">${E(m.label)}</div><div class="kpic-v">${fmt(m.value, m.format)}</div>
      <div class="kpic-f">${arrow(ch, m.invert)} <span class="muted small">${E(m.hint || '')}</span></div></div>`;
  }
  function stat(label, value, hint, change) {
    return `<div class="panel kpic"><div class="kpic-l">${E(label)}</div><div class="kpic-v">${value}</div><div class="kpic-f">${arrow(change)} <span class="muted small">${E(hint || '')}</span></div></div>`;
  }
  const grid = (cards) => `<div class="kpig">${cards.join('')}</div>`;
  function table(cols, rows, empty) {
    if (!rows.length) return `<div class="empty small muted" style="padding:14px">${E(empty || 'No records for this selection.')}</div>`;
    return `<div class="tbl"><table><thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''}">${E(c.h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.v(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function select(name, value, options, extra) {
    return `<select data-kf="${name}" ${extra || ''} aria-label="${E(name)}">${options.map(([v, l]) => `<option value="${E(v)}" ${String(v) === String(value) ? 'selected' : ''}>${E(l)}</option>`).join('')}</select>`;
  }
  function errorPanel(e) {
    const msg = e instanceof ApiError ? e.message : 'The data could not be loaded.';
    return `<div class="panel" role="alert"><h2>Could not load this page</h2><p>${E(msg)}</p>
      <p class="small muted">${e && e.status ? 'API status ' + e.status + '. ' : ''}Nothing has been changed.</p>
      <button class="btn sm" onclick="window.kpiReload()">Try again</button></div>`;
  }
  // A secondary source that may fail on its own: its panel says so and the rest of the page still loads
  // (the old TST dashboard handled each card the same way). Nothing is substituted for the missing data.
  const soft = (p) => p.catch((e) => ({ __error: e }));
  const failed = (x) => !!(x && x.__error);
  function softError(x, title) {
    const e = x.__error;
    return `<div class="panel" role="alert"><h2>${E(title)}</h2><p class="small">Could not load: ${E(e instanceof ApiError ? e.message : 'the request failed.')}</p>
      <p class="small muted">${e && e.status ? 'API status ' + e.status + '. ' : ''}No figure is shown in its place.</p></div>`;
  }
  const panel = (title, desc, inner) => `<div class="panel"><h2>${E(title)}</h2>${desc ? `<p class="muted small">${E(desc)}</p>` : ''}${inner}</div>`;
  function noDataNote(isEmpty) {
    return isEmpty ? `<div class="panel kpinote" role="status"><b>No activity recorded for this period.</b>
      <span class="muted"> The figures below are live from the database and are zero because nothing has been recorded yet.</span></div>` : '';
  }

  function chart(id, cfg) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!window.Chart) {
      // As on WeSafety's own pages: say the chart could not load instead of leaving an empty frame.
      const box = el.parentElement;
      box.style.height = 'auto';
      box.innerHTML = '<p class="muted small kpi-nochart" role="status">This chart could not load. Check your connection.</p>';
      return;
    }
    const c = new Chart(el, cfg);
    W.addChart(c);
  }
  const PALETTE = () => [css('--primary', '#1D4E89'), css('--ok', '#2D6F46'), css('--obs', '#1F6B79'), css('--focus', '#E0A100'), '#8E4B9B', '#C0504D'];
  function lineCfg(labels, datasets, yFmt) {
    const P = PALETTE();
    return {
      type: 'line',
      data: { labels, datasets: datasets.map((d, i) => ({ tension: .25, borderWidth: 2, pointRadius: labels.length > 40 ? 0 : 2, borderColor: P[i % P.length], backgroundColor: P[i % P.length], ...d })) },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { callback: (v) => (yFmt === 'currency' ? Number(v).toLocaleString('en-US') : v) } } } },
    };
  }
  function barCfg(labels, datasets, stacked) {
    const P = PALETTE();
    return { type: 'bar', data: { labels, datasets: datasets.map((d, i) => ({ backgroundColor: P[i % P.length], borderRadius: 3, ...d })) },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { x: { stacked: !!stacked }, y: { beginAtZero: true, stacked: !!stacked } } } };
  }
  const chartBox = (id, h) => `<div style="height:${h || 260}px;position:relative"><canvas id="${id}" role="img" aria-label="${E(id)}"></canvas></div>`;

  // ------------------------------------------------------------------ layout (sidebar section + content)
  const NAV_KEY = 'tst-kpi-nav-collapsed';
  const navCollapsed = () => { try { return localStorage.getItem(NAV_KEY) === '1'; } catch (e) { return false; } };

  window.kpiToggleNav = function () {
    const side = document.getElementById('kpi-side');
    if (!side) return;
    const collapsed = !side.classList.contains('collapsed');
    side.classList.toggle('collapsed', collapsed);
    const btn = side.querySelector('.kpis-h');
    if (btn) btn.setAttribute('aria-expanded', String(!collapsed));
    try { localStorage.setItem(NAV_KEY, collapsed ? '1' : '0'); } catch (e) {}
  };

  function sidebar(cur) {
    const collapsed = navCollapsed();
    return `<nav class="kpis ${collapsed ? 'collapsed' : ''}" id="kpi-side" aria-label="TST KPI Management">
      <button type="button" class="kpis-h" aria-expanded="${!collapsed}" aria-controls="kpi-side-list" onclick="window.kpiToggleNav()">
        <span>TST KPI MANAGEMENT</span><span class="kpis-chev" aria-hidden="true">▾</span></button>
      <div class="kpis-list" id="kpi-side-list">${NAV_GROUPS.map(([g, items]) => `<div class="kpis-g">${E(g)}</div>${items.map(([k, l, href]) =>
        `<a href="${href}" ${k === cur ? 'aria-current="page"' : ''}>${E(l)}</a>`).join('')}`).join('')}</div></nav>`;
  }

  function frame(cur, title, sub, actions) {
    return `<div class="kpiw">${sidebar(cur)}<section class="kpim">
      <div class="phead"><div><div class="crumb"><a href="#/apps">WeSafety Central Platform</a> / TST KPI Management</div>
      <h1>${E(title)}</h1><p class="sub">${E(sub)}</p></div><div class="btns">${actions || ''}</div></div>
      <div id="kpi-body"><div class="panel muted" role="status" aria-live="polite">Loading live data…</div></div></section></div>`;
  }

  window.kpiReload = () => render();

  /** Runs an async loader for the current render; ignores the result if the user has navigated on. */
  function load(fn) {
    const token = ++state.token;
    setTimeout(async () => {
      const body = () => (token === state.token ? document.getElementById('kpi-body') : null);
      try {
        const html = await fn(token);
        const b = body();
        if (b && html !== null) { b.innerHTML = html; if (b._after) { b._after(); b._after = null; } }
      } catch (e) {
        const b = body();
        if (b) b.innerHTML = errorPanel(e);
        console.warn('[kpi]', e);
      }
    }, 0);
  }
  /** Registers code to run once the loader's HTML is in the DOM (charts etc.). */
  function after(fn) { const b = document.getElementById('kpi-body'); if (b) b._after = fn; }

  // Navigate by changing one or more query values on the current page.
  window.kpiSet = function (page, patch) {
    const hash = location.hash.split('?');
    const q = new URLSearchParams(hash[1] || '');
    Object.entries(patch).forEach(([k, v]) => { if (v === '' || v === null || v === undefined || v === 'all') q.delete(k); else q.set(k, v); });
    if (!('page' in patch) && !('tp' in patch)) q.delete('page');
    const s = q.toString();
    location.hash = page + (s ? '?' + s : '');
  };
  // Delegated change handler for filter <select>/<input> carrying data-kf
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!el || !el.dataset || !el.dataset.kf || !el.closest('.kpim')) return;
    const page = el.closest('[data-kpage]') ? el.closest('[data-kpage]').dataset.kpage : location.hash.split('?')[0];
    const patch = { [el.dataset.kf]: el.value };
    if (el.dataset.kf === 'type') patch.status = ''; // a status belongs to one report type
    window.kpiSet(page, patch);
  });

  // ------------------------------------------------------------------ pages
  const ANALYTICS_PERIODS = [['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['6m', 'Last 6 months'], ['12m', 'Last 12 months'], ['month', 'This month'], ['year', 'This year'], ['custom', 'Custom range']];

  // ---- Platform overview: the content of the Super Admin's former TST dashboard (React /dashboard, Overview tab),
  // from the same endpoints. Changes are the server's percentages; "affiliatesChange" is the server's count of
  // affiliates approved this month (shown as a count, as before). Quick actions are operations and stay in TST.
  function platformOverview(ov, pay, com, wal) {
    const vsLabel = (c) => (c === null || c === undefined ? 'Last 30 days' : 'vs previous 30 days');
    let cards;
    if (failed(ov)) cards = softError(ov, 'Platform overview');
    else {
      const s = ov.summary;
      cards = grid([
        stat('Net revenue', fmt(s.totalRevenue, 'currency'), vsLabel(s.revenueChange), s.revenueChange),
        stat('Total orders', fmt(s.totalOrders, 'number'), vsLabel(s.ordersChange), s.ordersChange),
        stat('Active affiliates', fmt(s.activeAffiliates, 'number'), `Active now; ${Number(s.affiliatesChange) || 0} new approvals this month`),
        failed(pay) ? stat('Pending payouts', '—', 'Could not load the payout figures') : stat('Pending payouts', fmt(pay.open.amount, 'currency'), `Current open requests: ${Number(pay.awaitingReview) || 0} awaiting review`),
      ]);
    }
    const lists = failed(ov) ? '' : `
      <div class="kpi2">${panel('Revenue, last 12 months', 'Net revenue (payments minus refunds), commission and orders per month', table([
        { h: 'Month', v: r => E(r.month) }, { h: 'Net revenue', num: 1, v: r => fmt(r.revenue, 'currency') },
        { h: 'Commission', num: 1, v: r => fmt(r.commission, 'currency') }, { h: 'Orders', num: 1, v: r => fmt(r.orders, 'number') },
      ], ov.revenueSeries || [], 'No revenue recorded.'))}
      ${panel('Revenue by channel', 'Share of net revenue, last 30 days (each order counted once)', table([
        { h: 'Channel', v: r => `<b>${E(r.name)}</b>` }, { h: 'Share', num: 1, v: r => fmt(r.value, 'percent') }, { h: 'Net revenue', num: 1, v: r => fmt(r.amount, 'currency') },
      ], ov.channelMix || [], 'No revenue in the last 30 days.'))}</div>
      <div class="kpi2">${panel('Recent orders', 'Latest orders and attributed commission across all dates', table([
        { h: 'Order', v: r => `<b>${E(r.student)}</b><div class="muted small">${E(r.id)}</div>` }, { h: 'Course', v: r => E(r.course) },
        { h: 'Amount', num: 1, v: r => fmt(r.amount, 'currency') }, { h: 'Commission', num: 1, v: r => fmt(r.commission, 'currency') },
        { h: 'Status', v: r => `<span class="pill">${E(r.status)}</span>` },
      ], ov.recentOrders || [], 'No orders yet.'))}
      ${panel('Recent activity', 'Latest actions across the platform', table([
        { h: 'Who', v: r => `<b>${E(r.actor)}</b>` }, { h: 'Action', v: r => E(r.action) }, { h: 'When', v: r => E(r.time) },
      ], ov.recentActivity || [], 'No activity yet.'))}</div>
      <div class="kpi2">${panel('Affiliate performance', 'Top partners by paid referred orders, last 30 days', table([
        { h: 'Affiliate', v: r => `<b>${E(r.name)}</b><div class="muted small">${E(r.tier || r.code)}</div>` }, { h: 'Paid orders', num: 1, v: r => fmt(r.conversions, 'number') },
        { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') }, { h: 'Commission earned', num: 1, v: r => fmt(r.commissionEarned, 'currency') },
      ], ov.topAffiliates || [], 'No referred sales in the last 30 days.'))}
      ${panel('Top courses', 'By net revenue, last 30 days', table([
        { h: 'Course', v: r => `<b>${E(r.title)}</b><div class="muted small">${E(r.category || 'Course')}</div>` }, { h: 'Enrolments', num: 1, v: r => fmt(r.enrollments, 'number') },
        { h: 'Net revenue', num: 1, v: r => fmt(r.revenue, 'currency') },
      ], ov.topCourses || [], 'No course sales in the last 30 days.'))}</div>`;
    const money = `<div class="kpi2">${failed(com) ? softError(com, 'Commission earned') : panel('Commission earned', 'Payable affiliate commission by month; independent of the 30-day overview', table([
        { h: 'Month', v: r => E(r.label) }, { h: 'Commission earned', num: 1, v: r => fmt(r.amount, 'currency') },
      ], com.months || [], 'No commission recorded.'))}
      ${failed(wal) ? softError(wal, 'Recent transactions') : panel('Recent transactions', 'Latest wallet credits and debits across all dates', table([
        { h: 'Date', v: r => (r.createdAt ? fmtDateTime(r.createdAt) : '—') }, { h: 'Description', v: r => `<b>${E(r.description)}</b><div class="muted small">${E((r.commission && r.commission.id) || r.id)}</div>` },
        { h: 'Direction', v: r => E(r.direction) }, { h: 'Amount', num: 1, v: r => fmt(r.amount, 'currency') }, { h: 'Status', v: r => `<span class="pill">${E(r.status)}</span>` },
      ], (wal.recent || []).slice(0, 5), 'No wallet transactions yet.'))}</div>`;
    return `<h2 class="kpih">Platform overview <span class="muted small">· last 30 days, as on the former TST dashboard</span></h2>${cards}${lists}${money}`;
  }
  window.kpiExportSales30 = async function () {
    try { await download('/api/reports/sales/export', { date: '30d', format: 'csv' }, 'sales-report.csv'); notify('Export downloaded.'); }
    catch (e) { notify(e.message); }
  };

  // ---- Overview
  function pageOverview(q) {
    const period = q.get('period') || '30d';
    const from = q.get('from') || '', to = q.get('to') || '';
    load(async () => {
      const [a, d, ov, pay, com, wal] = await Promise.all([
        get('/api/analytics', { period, from: period === 'custom' ? from : '', to: period === 'custom' ? to : '', compare: 'previous' }),
        get('/api/analytics/dashboard', { range: '30d' }),
        // The Super Admin's former TST dashboard (React /dashboard): same endpoints, same server calculations.
        soft(get('/api/analytics/overview')), soft(get('/api/payouts/stats')), soft(get('/api/commissions/stats')), soft(get('/api/wallets/stats')),
      ]);
      const empty = a.headline.every(m => !Number(m.value));
      const k = d.kpis;
      const tiles = [
        ['Total learners', k.totalStudents], ['Active learners', k.activeStudents], ['New learners', k.newStudents], ['Active courses', k.activeCourses],
        ['Orders today', k.ordersToday], ['Pending enrolments', k.pendingEnrollments], ['Affiliate conversions', k.affiliateConversions], ['Pending tasks', k.pendingTasks],
      ].map(([l, m]) => stat(l, fmt(m.value, 'number'), m.hint, m.change));
      const ag = a.agents;
      after(() => {
        const t = a.revenue.trend;
        chart('kpi-rev', lineCfg(t.map(x => x.label), [{ label: 'Revenue', data: t.map(x => x.current) }, ...(t.some(x => x.previous !== null) ? [{ label: 'Previous period', data: t.map(x => x.previous), borderDash: [5, 4] }] : [])], 'currency'));
        const o = a.orders.trend;
        chart('kpi-ord', barCfg(o.map(x => x.label), [{ label: 'Orders', data: o.map(x => x.current) }]));
      });
      return `${platformOverview(ov, pay, com, wal)}${noDataNote(empty)}
        <h2 class="kpih">Headline performance <span class="muted small">· ${E(a.period.label)}${a.period.previousLabel ? ' vs ' + E(a.period.previousLabel) : ''}</span></h2>
        ${grid(a.headline.map(metricCard))}
        <div class="kpi2"><div class="panel"><h2>Revenue trend</h2>${chartBox('kpi-rev')}</div><div class="panel"><h2>Orders</h2>${chartBox('kpi-ord')}</div></div>
        <h2 class="kpih">Operational snapshot <span class="muted small">· ${E(d.rangeLabel)}</span></h2>${grid(tiles)}
        <h2 class="kpih">Sales target attainment</h2>${grid(ag.metrics.map(metricCard))}
        <div class="panel">${table([
          { h: 'Sales agent', v: r => `<b>${E(r.name)}</b><div class="muted small">${E(r.id)}</div>` },
          { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') }, { h: 'Target', num: 1, v: r => fmt(r.target, 'currency') },
          { h: 'Attainment', num: 1, v: r => `<span class="pill ${r.attainment >= 100 ? 'ok' : r.attainment >= 60 ? 'obs' : 'minor'}">${fmt(r.attainment, 'percent')}</span>` },
          { h: 'Deals', num: 1, v: r => fmt(r.deals, 'number') }, { h: 'Leads', num: 1, v: r => fmt(r.leads, 'number') }, { h: 'Win rate', num: 1, v: r => fmt(r.winRate, 'percent') },
        ], ag.performance, 'No sales agents have targets in this period.')}</div>
        <div class="kpi2"><div class="panel"><h2>Top courses</h2>${table([
          { h: 'Course', v: r => `<b>${E(r.course)}</b>` }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') }, { h: 'Enrolments', num: 1, v: r => fmt(r.enrollments, 'number') }, { h: 'Completion', num: 1, v: r => fmt(r.completionRate, 'percent') },
        ], a.courses.performance.slice(0, 8), 'No course revenue in this period.')}</div>
        <div class="panel"><h2>Top affiliates</h2>${table([
          { h: 'Affiliate', v: r => `<b>${E(r.name)}</b>` }, { h: 'Clicks', num: 1, v: r => fmt(r.clicks, 'number') }, { h: 'Orders', num: 1, v: r => fmt(r.orders, 'number') }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') },
        ], a.affiliates.top.slice(0, 8), 'No affiliate orders in this period.')}</div></div>
        ${d.pendingTasks.length ? `<div class="panel"><h2>Pending tasks</h2>${table([
          { h: 'Task', v: r => `<b>${E(r.title)}</b><div class="muted small">${E(r.detail)}</div>` }, { h: 'Type', v: r => E(r.type) },
          { h: 'Priority', v: r => `<span class="pill ${r.priority === 'high' ? 'major' : r.priority === 'medium' ? 'minor' : 'obs'}">${E(r.priority)}</span>` }, { h: 'Due', v: r => E(r.dueLabel) },
        ], d.pendingTasks)}</div>` : ''}`;
    });
    const periodSel = select('period', period, ANALYTICS_PERIODS);
    const custom = period === 'custom' ? `<input type="date" data-kf="from" value="${E(from)}" aria-label="From"><input type="date" data-kf="to" value="${E(to)}" aria-label="To">` : '';
    return frame('overview', 'TST KPI Overview', 'Live business performance from the TST platform database: revenue, orders, learners, sales targets, partners.',
      `${periodSel}${custom}<button class="btn sm" onclick="window.kpiReload()">Refresh</button><button class="btn sm" onclick="window.kpiExportSales30()" title="Sales report for the last 30 days (CSV)">Export sales CSV (30 days)</button>`).replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi">');
  }

  // ---- Analytics
  const SECTIONS = [['revenue', 'Revenue'], ['students', 'Learners'], ['courses', 'Courses'], ['orders', 'Orders'], ['affiliates', 'Affiliates'], ['agents', 'Sales agents'], ['commissions', 'Commissions']];
  function pageAnalytics(q) {
    const f = { period: q.get('period') || '30d', from: q.get('from') || '', to: q.get('to') || '', compare: q.get('compare') || 'previous', course: q.get('course') || 'all', affiliate: q.get('affiliate') || 'all', agent: q.get('agent') || 'all', channel: q.get('channel') || 'all' };
    const section = SECTIONS.some(s => s[0] === q.get('section')) ? q.get('section') : 'revenue';
    load(async () => {
      const [a, opt] = await Promise.all([
        get('/api/analytics', { period: f.period, from: f.period === 'custom' ? f.from : '', to: f.period === 'custom' ? f.to : '', compare: f.compare, course: f.course, affiliate: f.affiliate, agent: f.agent, channel: f.channel }),
        state.analyticsOptions ? Promise.resolve(state.analyticsOptions) : get('/api/analytics/options').then(o => (state.analyticsOptions = o)),
      ]);
      const filters = `<div class="panel kpif">
        <label>Compare ${select('compare', f.compare, [['previous', 'Previous period'], ['last_year', 'Same period last year'], ['none', 'No comparison']])}</label>
        <label>Course ${select('course', f.course, [['all', 'All courses'], ...opt.courses.map(c => [c.id, c.label])])}</label>
        <label>Affiliate ${select('affiliate', f.affiliate, [['all', 'All affiliates'], ...opt.affiliates.map(c => [c.id, c.label])])}</label>
        <label>Sales agent ${select('agent', f.agent, [['all', 'All agents'], ...opt.agents.map(c => [c.id, c.label])])}</label>
        <label>Channel ${select('channel', f.channel, [['all', 'All channels'], ['direct', 'Direct'], ['affiliate', 'Affiliate'], ['sales_agent', 'Sales agent']])}</label></div>`;
      const tabs = `<nav class="tdsub wsmodnav" aria-label="Analytics section">${SECTIONS.map(([k, l]) => `<a href="javascript:void(0)" onclick="window.kpiSet('#/kpi/analytics',{section:'${k}'})" ${k === section ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
      const cmpItems = (items, title, fm) => `<div class="panel"><h2>${E(title)}</h2>${table([
        { h: 'Item', v: r => `<b>${E(r.label)}</b>` }, { h: 'Current', num: 1, v: r => fmt(r.current, fm) }, ...(a.period.compare !== 'none' ? [{ h: 'Previous', num: 1, v: r => fmt(r.previous, fm) }] : []),
      ], items, 'No data for this selection.')}</div>`;
      const trendPanel = (title, id, pts) => `<div class="panel"><h2>${E(title)}</h2>${pts.length ? chartBox(id) : '<div class="empty small muted" style="padding:14px">No data.</div>'}</div>`;
      let sec = '', draw = () => {};
      const S = a[section];
      const cmpSet = (pts, label) => [{ label, data: pts.map(x => x.current) }, ...(a.period.compare !== 'none' && pts.some(x => x.previous !== null) ? [{ label: label + ' (comparison)', data: pts.map(x => x.previous), borderDash: [5, 4] }] : [])];
      if (section === 'revenue') { sec = trendPanel('Revenue trend', 'ka1', S.trend) + cmpItems(S.byChannel, 'Revenue by channel', 'currency') + cmpItems(S.byCourse, 'Revenue by course', 'currency'); draw = () => chart('ka1', lineCfg(S.trend.map(x => x.label), cmpSet(S.trend, 'Revenue'), 'currency')); }
      if (section === 'students') { sec = trendPanel('New learners', 'ka1', S.growth) + cmpItems(S.bySource, 'Learners by source', 'number'); draw = () => chart('ka1', lineCfg(S.growth.map(x => x.label), cmpSet(S.growth, 'New learners'))); }
      if (section === 'courses') { sec = trendPanel('Enrolments', 'ka1', S.enrollments) + `<div class="panel"><h2>Course performance</h2>${table([
        { h: 'Course', v: r => `<b>${E(r.course)}</b>` }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') }, { h: 'Orders', num: 1, v: r => fmt(r.orders, 'number') }, { h: 'Enrolments', num: 1, v: r => fmt(r.enrollments, 'number') }, { h: 'Completion', num: 1, v: r => fmt(r.completionRate, 'percent') },
      ], S.performance, 'No course activity in this period.')}</div>`; draw = () => chart('ka1', lineCfg(S.enrollments.map(x => x.label), cmpSet(S.enrollments, 'Enrolments'))); }
      if (section === 'orders') { sec = trendPanel('Orders', 'ka1', S.trend) + cmpItems(S.statusMix, 'Orders by status', 'number') + cmpItems(S.byMethod, 'Orders by payment method', 'number'); draw = () => chart('ka1', lineCfg(S.trend.map(x => x.label), cmpSet(S.trend, 'Orders'))); }
      if (section === 'affiliates') { sec = trendPanel('Affiliate conversion', 'ka1', S.conversion) + `<div class="panel"><h2>Referral funnel</h2>${table([
        { h: 'Stage', v: r => `<b>${E(r.stage)}</b>` }, { h: 'Current', num: 1, v: r => fmt(r.current, 'number') }, { h: 'Previous', num: 1, v: r => fmt(r.previous, 'number') },
      ], S.funnel)}</div><div class="panel"><h2>Top affiliates</h2>${table([
        { h: 'Affiliate', v: r => `<b>${E(r.name)}</b>` }, { h: 'Clicks', num: 1, v: r => fmt(r.clicks, 'number') }, { h: 'Orders', num: 1, v: r => fmt(r.orders, 'number') }, { h: 'Conversion', num: 1, v: r => fmt(r.conversion, 'percent') }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') },
      ], S.top, 'No affiliate activity in this period.')}</div>`; draw = () => chart('ka1', lineCfg(S.conversion.map(x => x.label), cmpSet(S.conversion, 'Conversion'))); }
      if (section === 'agents') { sec = trendPanel('Sales-agent revenue', 'ka1', S.trend) + `<div class="panel"><h2>Agent performance</h2>${table([
        { h: 'Agent', v: r => `<b>${E(r.name)}</b><div class="muted small">${E(r.id)}</div>` }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') }, { h: 'Target', num: 1, v: r => fmt(r.target, 'currency') }, { h: 'Attainment', num: 1, v: r => fmt(r.attainment, 'percent') }, { h: 'Deals', num: 1, v: r => fmt(r.deals, 'number') }, { h: 'Leads', num: 1, v: r => fmt(r.leads, 'number') }, { h: 'Win rate', num: 1, v: r => fmt(r.winRate, 'percent') },
      ], S.performance)}</div>`; draw = () => chart('ka1', lineCfg(S.trend.map(x => x.label), cmpSet(S.trend, 'Revenue'), 'currency')); }
      if (section === 'commissions') { sec = trendPanel('Commissions', 'ka1', S.trend) + cmpItems(S.byStatus, 'Commissions by status', 'currency'); draw = () => chart('ka1', lineCfg(S.trend.map(x => x.label), cmpSet(S.trend, 'Commissions'), 'currency')); }
      after(draw);
      return `${filters}${tabs}${noDataNote(a.headline.every(m => !Number(m.value)))}
        <p class="muted small">${E(a.period.label)} · ${a.period.days} days · ${E(a.period.granularity)}ly buckets${a.period.previousLabel ? ' · compared with ' + E(a.period.previousLabel) : ''}</p>
        ${grid(S.metrics.map(metricCard))}${sec}`;
    });
    const periodSel = select('period', f.period, ANALYTICS_PERIODS);
    const custom = f.period === 'custom' ? `<input type="date" data-kf="from" value="${E(f.from)}" aria-label="From"><input type="date" data-kf="to" value="${E(f.to)}" aria-label="To">` : '';
    return frame('analytics', 'Business Analytics', 'Revenue, learners, courses, orders, partners, sales agents and commissions, with period comparison and filters.', `${periodSel}${custom}`).replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi/analytics">');
  }

  // ---- Reports
  const REPORT_TYPES = [['sales', 'Sales'], ['affiliates', 'Affiliates'], ['commissions', 'Commissions'], ['payouts', 'Payouts'], ['loyalty', 'Loyalty']];
  const DATE_PRESETS = [['all', 'All time'], ['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['custom', 'Custom range']];
  function pageReports(q) {
    const type = REPORT_TYPES.some(t => t[0] === q.get('type')) ? q.get('type') : 'sales';
    const f = { date: q.get('date') || 'all', from: q.get('from') || '', to: q.get('to') || '', course: q.get('course') || 'all', affiliate: q.get('affiliate') || 'all', agent: q.get('agent') || 'all', status: q.get('status') || 'all' };
    const rq = { date: f.date === 'all' ? '' : f.date, from: f.date === 'custom' ? f.from : '', to: f.date === 'custom' ? f.to : '', course: f.course, affiliate: f.affiliate, agent: f.agent, status: f.status };
    state.reports = { type, rq, tables: {} };
    load(async () => {
      const [r, opt, exp, centre] = await Promise.all([get('/api/reports/' + type, rq), get('/api/reports/options'), get('/api/reports/exports').catch(() => []),
        soft(get('/api/reports/overview', { ...rq, status: 'all' }))]);
      state.reports.data = r;
      r.tables.forEach(t => { state.reports.tables[t.id] = { page: t.page, pageSize: t.pageSize, sort: t.sort, dir: t.dir, columns: t.columns }; });
      const statuses = (opt.statuses && opt.statuses[type]) || [];
      const filters = `<div class="panel kpif">
        <label>Report ${select('type', type, REPORT_TYPES)}</label>
        <label>Date ${select('date', f.date, DATE_PRESETS)}</label>
        ${f.date === 'custom' ? `<label>From <input type="date" data-kf="from" value="${E(f.from)}"></label><label>To <input type="date" data-kf="to" value="${E(f.to)}"></label>` : ''}
        ${type === 'sales' || type === 'affiliates' ? `<label>Course ${select('course', f.course, [['all', 'All courses'], ...opt.courses.map(c => [c.id, c.label])])}</label>` : ''}
        <label>Affiliate ${select('affiliate', f.affiliate, [['all', 'All affiliates'], ...opt.affiliates.map(c => [c.id, c.label])])}</label>
        <label>Sales agent ${select('agent', f.agent, [['all', 'All agents'], ...opt.agents.map(c => [c.id, c.label])])}</label>
        ${statuses.length ? `<label>Status ${select('status', f.status, [['all', 'All statuses'], ...statuses.map(s => [s.id, s.label])])}</label>` : ''}</div>`;
      const exportBtns = `<div class="btns">${['csv', 'xlsx', 'pdf'].map(x => `<button class="btn sm" onclick="window.kpiExport('${x}')">Export ${x.toUpperCase()}</button>`).join('')}</div>`;
      const series = r.trend.series;
      after(() => chart('kr-trend', lineCfg(r.trend.data.map(d => d.label || d.month || d.date), series.map(s => ({ label: s.label, data: r.trend.data.map(d => d[s.key]) })), r.trend.format)));
      // Report centre (React Reports landing): one row per report with its headline and secondary figure.
      const known = new Set(REPORT_TYPES.map(t => t[0]));
      const centreHtml = failed(centre) ? softError(centre, 'Report centre') : panel('Report centre', 'Headline figures of every report for the selected filters', table([
        { h: 'Report', v: x => `<b>${E(x.title)}</b>` },
        { h: 'Headline', v: x => `${E(x.headline.label)}: <b>${fmt(x.headline.value, x.headline.format)}</b>${x.headline.change !== null && x.headline.change !== undefined ? ` ${arrow(x.headline.change)} <span class="muted small">vs previous</span>` : ''}` },
        { h: 'Secondary', v: x => `${E(x.secondary.label)}: <b>${fmt(x.secondary.value, x.secondary.format)}</b>` },
        { h: '', v: x => (known.has(x.type) && x.type !== type ? `<button class="btn sm ghost" onclick="window.kpiSet('#/kpi/reports',{type:'${x.type}',status:''})">Open report</button>` : (x.type === type ? '<span class="muted small">Shown below</span>' : '')) },
      ], Array.isArray(centre) ? centre : [], 'No reports available.'));
      return `${filters}${centreHtml}
        <div class="phead" style="margin:6px 0 10px"><div><h2 style="margin:0">${E(r.title)}</h2><span class="muted small">${E(r.range && r.range.label)} · generated ${fmtDateTime(r.generatedAt)}</span></div>${exportBtns}</div>
        ${grid(r.kpis.map(metricCard))}
        <div class="panel"><h2>${E(r.trend.title)}</h2><p class="muted small">${E(r.trend.description)}</p>${chartBox('kr-trend')}</div>
        <div class="kpi2">${r.breakdowns.map(b => `<div class="panel"><h2>${E(b.title)}</h2><p class="muted small">${E(b.description)}</p>${table([
          { h: 'Item', v: x => `<b>${E(x.label)}</b>${x.sub ? `<div class="muted small">${E(x.sub)}</div>` : ''}` }, { h: 'Value', num: 1, v: x => fmt(x.value, b.format) },
        ], b.items, 'Nothing to show for this selection.')}</div>`).join('')}</div>
        ${r.tables.map(t => `<div class="panel" id="krt-${E(t.id)}">${reportTableHtml(type, t.id, t, t.rows)}</div>`).join('')}
        <div class="panel"><h2>Recent exports</h2>${table([
          { h: 'File', v: x => `<b>${E(x.filename || x.file || x.name || '')}</b>` }, { h: 'Report', v: x => E(x.report || x.type || '') }, { h: 'Format', v: x => E((x.format || '').toUpperCase()) }, { h: 'Rows', num: 1, v: x => fmt(x.rows, 'number') }, { h: 'By', v: x => E(x.by || x.exportedBy || '') }, { h: 'When', v: x => fmtDateTime(x.createdAt || x.at || x.time) },
        ], Array.isArray(exp) ? exp : [], 'No exports yet.')}</div>`;
    });
    return frame('reports', 'KPI Reports & Exports', 'Sales, affiliate, commission, payout and loyalty reports with filters, sortable paginated tables and CSV / Excel / PDF export.', '').replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi/reports">');
  }

  function reportTableHtml(type, id, meta, rows) {
    const st = state.reports.tables[id];
    const cols = meta.columns;
    const total = meta.total, pages = Math.max(1, Math.ceil(total / st.pageSize));
    const head = cols.map(c => {
      const on = st.sort === c.key, dir = on ? (st.dir === 'asc' ? ' ▲' : ' ▼') : '';
      const num = ['currency', 'number', 'percent', 'points'].includes(c.format);
      return `<th class="${num ? 'num' : ''}"><button type="button" class="kpisort" onclick="window.kpiTable('${E(id)}',{sort:'${E(c.key)}'})">${E(c.label || c.key)}${dir}</button></th>`;
    }).join('');
    const body = rows.length ? rows.map(r => `<tr>${cols.map(c => {
      const num = ['currency', 'number', 'percent', 'points'].includes(c.format);
      const v = r[c.key];
      return `<td class="${num ? 'num' : ''}">${c.format === 'status' ? `<span class="pill">${E(v)}</span>` : fmt(v, c.format)}</td>`;
    }).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" class="muted small" style="padding:14px">No rows for this selection.</td></tr>`;
    return `<div class="phead" style="margin-bottom:8px"><div><h2 style="margin:0">${E(meta.title)}</h2><span class="muted small">${E(meta.description || '')} · ${fmt(total, 'number')} rows</span></div>
      <div class="btns">${['csv', 'xlsx', 'pdf'].map(x => `<button class="btn sm ghost" onclick="window.kpiExportTable('${E(id)}','${x}')">${x.toUpperCase()}</button>`).join('')}</div></div>
      <div class="tbl"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
      <div class="kpipg"><button class="btn sm" ${st.page <= 1 ? 'disabled' : ''} onclick="window.kpiTable('${E(id)}',{page:${st.page - 1}})">‹ Previous</button>
      <span class="small muted">Page ${st.page} of ${pages}</span>
      <button class="btn sm" ${st.page >= pages ? 'disabled' : ''} onclick="window.kpiTable('${E(id)}',{page:${st.page + 1}})">Next ›</button></div>`;
  }
  window.kpiTable = async function (id, patch) {
    const R = state.reports; if (!R) return;
    const st = R.tables[id];
    if (patch.sort) { st.dir = st.sort === patch.sort && st.dir === 'asc' ? 'desc' : (st.sort === patch.sort ? 'asc' : 'desc'); st.sort = patch.sort; st.page = 1; }
    if (patch.page) st.page = patch.page;
    const box = document.getElementById('krt-' + id);
    try {
      const d = await get(`/api/reports/${R.type}/tables/${id}`, { ...R.rq, page: st.page, pageSize: st.pageSize, sort: st.sort, dir: st.dir });
      const meta = R.data.tables.find(t => t.id === id);
      if (box) box.innerHTML = reportTableHtml(R.type, id, { ...meta, total: d.total }, d.items);
    } catch (e) { notify(e.message || 'Could not load the table.'); }
  };
  window.kpiExport = async function (format) {
    const R = state.reports; if (!R) return;
    try { await download(`/api/reports/${R.type}/export`, { ...R.rq, format }, `${R.type}-report.${format}`); notify('Export downloaded.'); }
    catch (e) { notify(e.message); }
  };
  window.kpiExportTable = async function (id, format) {
    const R = state.reports; if (!R) return;
    try { await download(`/api/reports/${R.type}/tables/${id}/export`, { ...R.rq, format }, `${R.type}-${id}.${format}`); notify('Export downloaded.'); }
    catch (e) { notify(e.message); }
  };

  // ---- Sales team performance
  const AGENT_PERIODS = [['month', 'This month'], ['last_month', 'Last month'], ['90d', 'Last 90 days'], ['12m', 'Last 12 months'], ['all', 'All time']];
  function pageSalesTeam(q) {
    const period = q.get('period') || 'month';
    load(async () => {
      const t = await get('/api/sales-agents/team', { period });
      const T = t.totals, P = t.previous;
      const chg = (k) => (P && P[k] ? ((T[k] - P[k]) / P[k]) * 100 : null);
      after(() => {
        chart('kst-m', barCfg(t.months.map(m => m.label), [{ label: 'Revenue', data: t.months.map(m => m.revenue) }, { label: 'Target', data: t.months.map(m => m.target), backgroundColor: css('--rule-strong', '#B9C2C0') }]));
        chart('kst-p', barCfg(t.pipeline.map(p => p.stage), [{ label: 'Leads', data: t.pipeline.map(p => p.count) }]));
      });
      return `${noDataNote(!T.revenue && !T.leads && !T.sales)}
        ${grid([stat('Revenue', fmt(T.revenue, 'currency'), 'Sales recorded by agents', chg('revenue')), stat('Target', fmt(T.target, 'currency'), 'Combined target for the period'),
          stat('Target attainment', fmt(T.attainment, 'percent'), 'Revenue ÷ target'), stat('Sales', fmt(T.sales, 'number'), 'Closed sales', chg('sales')),
          stat('Leads', fmt(T.leads, 'number'), 'Leads handled'), stat('Conversion', fmt(T.conversion, 'percent'), 'Leads that became customers'),
          stat('Average deal', fmt(T.avgDeal, 'currency'), 'Revenue ÷ sales'), stat('Commission', fmt(T.commission, 'currency'), 'Earned by agents', chg('commission'))])}
        <p class="muted small">Change versus the previous period is shown for revenue, sales and commission, as on the TST sales performance page.</p>
        <div class="kpi2"><div class="panel"><h2>Revenue vs target, last 12 months</h2>${chartBox('kst-m')}</div><div class="panel"><h2>Pipeline by stage</h2>${chartBox('kst-p')}
          ${table([{ h: 'Stage', v: p => E(String(p.stage).replace(/_/g, ' ')) }, { h: 'Leads', num: 1, v: p => fmt(p.count, 'number') }, { h: 'Expected value', num: 1, v: p => fmt(p.value, 'currency') }], t.pipeline, 'No leads in this period.')}</div></div>
        <div class="panel"><h2>Leaderboard</h2>${table([
          { h: 'Agent', v: r => `<b>${E(r.name)}</b><div class="muted small">${E(r.id)} · ${E(r.region)}</div>` }, { h: 'Leads', num: 1, v: r => fmt(r.leads, 'number') }, { h: 'Customers', num: 1, v: r => fmt(r.customers, 'number') },
          { h: 'Sales', num: 1, v: r => fmt(r.sales, 'number') }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') }, { h: 'Target', num: 1, v: r => fmt(r.target, 'currency') },
          { h: 'Attainment', num: 1, v: r => `<span class="pill ${r.attainment >= 100 ? 'ok' : r.attainment >= 60 ? 'obs' : 'minor'}">${fmt(r.attainment, 'percent')}</span>` }, { h: 'Conversion', num: 1, v: r => fmt(r.conversion, 'percent') },
        ], t.leaderboard, 'No sales agents yet.')}</div>
        ${t.topCourses.length ? `<div class="panel"><h2>Top courses sold by agents</h2>${table([{ h: 'Course', v: r => `<b>${E(r.title)}</b>` }, { h: 'Sales', num: 1, v: r => fmt(r.sales, 'number') }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') }], t.topCourses)}</div>` : ''}`;
    });
    return frame('sales-team', 'Sales Team Performance', 'Team totals against target, 12-month trend, pipeline and agent leaderboard.', select('period', period, AGENT_PERIODS)).replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi/sales-team">');
  }

  // ---- Sales agents & targets (the only editable KPI data in TST: monthly revenue target)
  function pageSalesAgents(q) {
    const f = { search: q.get('search') || '', status: q.get('status') || 'all', region: q.get('region') || 'all', period: q.get('period') || 'month', sort: q.get('sort') || 'revenue', page: Number(q.get('page') || 1) };
    load(async () => {
      const [r, cm] = await Promise.all([
        get('/api/sales-agents', { search: f.search, status: f.status, region: f.region, period: f.period, sort: f.sort, dir: 'desc', page: f.page, page_size: 15 }),
        // Read-only commission summary (the TST sales-agents "Commission" tab), from its existing endpoint.
        soft(get('/api/sales-agents/commissions', { page: 1, page_size: 10 })),
      ]);
      const can = r.can || {};
      const rows = r.items.map(a => `<tr>
        <td><b>${E(a.name)}</b><div class="muted small">${E(a.id)} · ${E(a.email)}</div></td><td>${E(a.region)}</td><td><span class="pill ${a.status === 'active' ? 'ok' : 'minor'}">${E(a.status)}</span></td>
        <td class="num">${fmt(a.leads, 'number')}</td><td class="num">${fmt(a.sales, 'number')}</td><td class="num">${fmt(a.revenue, 'currency')}</td>
        <td class="num">${can.edit ? `<input class="kpitgt" type="number" min="0" step="1000" value="${Math.round(a.monthlyTarget)}" data-agent="${E(a.id)}" aria-label="Monthly target for ${E(a.name)}">
          <button class="btn sm" data-agent="${E(a.id)}" onclick="window.kpiSaveTarget(this.dataset.agent, this)">Save</button>` : fmt(a.monthlyTarget, 'currency')}</td>
        <td class="num"><span class="pill ${a.attainment >= 100 ? 'ok' : a.attainment >= 60 ? 'obs' : 'minor'}">${fmt(a.attainment, 'percent')}</span></td><td class="num">${fmt(a.commission, 'currency')}</td><td class="num">${fmt(a.commissionRate, 'percent')}</td></tr>`).join('');
      const S2 = failed(cm) ? null : cm.summary;
      const commissionHtml = failed(cm) ? softError(cm, 'Sales commission') : `<h2 class="kpih">Sales commission <span class="muted small">· all agents, all dates; separate from affiliate commission</span></h2>
        ${grid([stat('Earned (all agents)', fmt(S2.earned, 'currency'), `${fmt(S2.thisMonth, 'currency')} this month`), stat('Pending validation', fmt(S2.onHold, 'currency'), `Validation period: ${Number(cm.validationDays) || 0} days`),
          stat('Available in wallets', fmt(S2.payable, 'currency'), 'Ready to pay'), stat('Reversed by refunds', fmt(S2.reversed, 'currency'), 'Taken back after a refund')])}
        <div class="kpi2">${panel('Commission by agent', '', table([
          { h: 'Agent', v: x => `<b>${E(x.name)}</b><div class="muted small">${E(x.id)}</div>` }, { h: 'Rate', num: 1, v: x => fmt(x.rate, 'percent') }, { h: 'Sales', num: 1, v: x => fmt(x.sales, 'number') },
          { h: 'Earned', num: 1, v: x => fmt(x.earned, 'currency') }, { h: 'On hold', num: 1, v: x => fmt(x.onHold, 'currency') }, { h: 'Payable', num: 1, v: x => fmt(x.payable, 'currency') }, { h: 'Paid', num: 1, v: x => fmt(x.paid, 'currency') },
        ], cm.agents || [], 'No sales agents yet.'))}
        ${panel('Latest sales commissions', `Newest ${Math.min(10, cm.total || 0)} of ${fmt(cm.total, 'number')}`, table([
          { h: 'Earned', v: x => (x.earnedAt ? fmtDate(x.earnedAt) : '—') }, { h: 'Agent', v: x => E(x.agentName) }, { h: 'Order', v: x => `<b>${E(x.orderId)}</b><div class="muted small">${E(x.customerName)} · ${E(x.courseTitle)}</div>` },
          { h: 'Rate', num: 1, v: x => fmt(x.rate, 'percent') }, { h: 'Amount', num: 1, v: x => fmt(x.amount, 'currency') }, { h: 'Status', v: x => `<span class="pill">${E(x.status)}</span>` },
        ], cm.items || [], 'No sales commission recorded yet.'))}</div>`;
      const pages = r.pageCount || 1;
      return `<div class="panel kpif">
        <label>Search <input type="search" data-kf="search" value="${E(f.search)}" placeholder="Name or e-mail"></label>
        <label>Status ${select('status', f.status, [['all', 'All'], ['active', 'Active'], ['on_leave', 'On leave'], ['inactive', 'Inactive']])}</label>
        <label>Region ${select('region', f.region, [['all', 'All regions'], ...(r.regions || []).map(x => [x, x])])}</label>
        <label>Period ${select('period', f.period, AGENT_PERIODS)}</label></div>
        ${grid([stat('Agents', fmt(r.stats.total, 'number'), `${r.stats.active} active, ${r.stats.onLeave} on leave`), stat('Revenue', fmt(r.stats.revenue, 'currency'), 'For the period'), stat('Sales', fmt(r.stats.sales, 'number'), 'For the period')])}
        <div class="panel"><h2>Agents &amp; monthly revenue targets</h2>
        <p class="muted small">${can.edit ? 'Edit a monthly target and press Save. The change is recorded in the activity log.' : 'Targets are read-only for your role.'}</p>
        ${r.items.length ? `<div class="tbl"><table><thead><tr><th>Agent</th><th>Region</th><th>Status</th><th class="num">Leads</th><th class="num">Sales</th><th class="num">Revenue</th><th class="num">Monthly target (PKR)</th><th class="num">Attainment</th><th class="num">Commission earned</th><th class="num">Commission rate</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty small muted" style="padding:14px">No sales agents match.</div>'}
        <div class="kpipg"><button class="btn sm" ${f.page <= 1 ? 'disabled' : ''} onclick="window.kpiSet('#/kpi/sales-agents',{page:${f.page - 1}})">‹ Previous</button><span class="small muted">Page ${f.page} of ${pages} · ${fmt(r.total, 'number')} agents</span>
        <button class="btn sm" ${f.page >= pages ? 'disabled' : ''} onclick="window.kpiSet('#/kpi/sales-agents',{page:${f.page + 1}})">Next ›</button></div>
        <p class="muted small" style="margin-top:8px">Attainment and commission earned are for the selected period; the target column is this month's target.</p></div>
        ${commissionHtml}`;
    });
    return frame('sales-agents', 'Sales Agents & Targets', 'Agent roster with live performance and editable monthly revenue targets.', '').replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi/sales-agents">');
  }
  window.kpiSaveTarget = async function (id, btn) {
    const input = document.querySelector(`.kpitgt[data-agent="${window.CSS && CSS.escape ? CSS.escape(String(id)) : String(id)}"]`);
    if (!input) return;
    const target = Number(input.value);
    if (!Number.isFinite(target) || target < 0) return notify('Enter a target of zero or more.');
    btn.disabled = true;
    try { await post(`/api/sales-agents/${encodeURIComponent(id)}/target`, { target }); notify('Target saved for ' + id + '.'); window.kpiReload(); }
    catch (e) { btn.disabled = false; notify((e.errors && e.errors.target) || e.message); }
  };

  // ---- Affiliate performance
  function pageAffiliates(q) {
    const from = q.get('from') || '', to = q.get('to') || '', affiliate = q.get('affiliate') || 'all';
    load(async () => {
      const [p, opt] = await Promise.all([get('/api/affiliates/performance', { date_from: from, date_to: to, affiliate }), state.analyticsOptions ? Promise.resolve(state.analyticsOptions) : get('/api/analytics/options').then(o => (state.analyticsOptions = o))]);
      const T = p.totals, P = p.previous || {};
      const chg = (k) => (P[k] ? ((T[k] - P[k]) / P[k]) * 100 : null);
      after(() => chart('kaf', lineCfg(p.series.map(s => s.label), [{ label: 'Clicks', data: p.series.map(s => s.clicks) }, { label: 'Conversions', data: p.series.map(s => s.conversions) }])));
      return `<div class="panel kpif"><label>Affiliate ${select('affiliate', affiliate, [['all', 'All affiliates'], ...opt.affiliates.map(c => [c.id, c.label])])}</label>
        <label>From <input type="date" data-kf="from" value="${E(from || p.range.from)}"></label><label>To <input type="date" data-kf="to" value="${E(to || p.range.to)}"></label></div>
        <p class="muted small">${fmtDate(p.range.from)} – ${fmtDate(p.range.to)} (compared with the previous period of equal length)</p>
        ${noDataNote(!T.clicks && !T.orders && !T.revenue)}
        ${grid([stat('Clicks', fmt(T.clicks, 'number'), `${fmt(T.uniqueVisitors, 'number')} unique visitors`, chg('clicks')), stat('Leads', fmt(T.leads, 'number'), 'Referrals recorded', chg('leads')),
          stat('Sign-ups', fmt(T.signups, 'number'), 'Referred student sign-ups', chg('signups')), stat('Conversions', fmt(T.conversions, 'number'), 'Referrals converted', chg('conversions')),
          stat('Conversion rate', fmt(T.conversionRate, 'percent'), p.previous ? `Conversions ÷ sign-ups · was ${fmt(P.conversionRate, 'percent')}` : 'Conversions ÷ sign-ups'),
          stat('Revenue', fmt(T.revenue, 'currency'), 'Attributed revenue', chg('revenue')),
          stat('Orders', fmt(T.orders, 'number'), `${fmt(T.paidOrders, 'number')} paid`), stat('Commission earned', fmt(T.commission.earned, 'currency'), `${fmt(T.commission.pending, 'currency')} pending · ${fmt(T.commission.paid, 'currency')} paid`)])}
        <p class="muted small">Change versus the previous period is shown for clicks, leads, sign-ups, conversions and revenue, as on the TST affiliate performance page.</p>
        <div class="kpi2"><div class="panel"><h2>Clicks and conversions</h2>${chartBox('kaf')}</div>
        ${panel('Conversion funnel', 'From link click to paid order', table([
          { h: 'Step', v: x => `<b>${E(x[0])}</b>` }, { h: 'Count', num: 1, v: x => fmt(x[1], 'number') },
          { h: 'Of the step before', num: 1, v: x => (x[2] === null ? '—' : x[2] ? fmt((x[1] / x[2]) * 100, 'percent') : '—') },
        ], [['Clicks', T.clicks, null], ['Leads', T.leads, T.clicks], ['Student sign-ups', T.signups, T.leads], ['Paid conversions', T.conversions, T.signups]]))}</div>
        <details class="panel"><summary><b>Breakdown by ${E(p.range.granularity || 'day')}</b> <span class="muted small">· attributed revenue and payable commission per period</span></summary>${table([
          { h: 'Period', v: x => E(x.label) }, { h: 'Clicks', num: 1, v: x => fmt(x.clicks, 'number') }, { h: 'Leads', num: 1, v: x => fmt(x.leads, 'number') }, { h: 'Sign-ups', num: 1, v: x => fmt(x.signups, 'number') },
          { h: 'Conversions', num: 1, v: x => fmt(x.conversions, 'number') }, { h: 'Revenue', num: 1, v: x => fmt(x.revenue, 'currency') }, { h: 'Commission', num: 1, v: x => fmt(x.commission, 'currency') },
        ], p.series || [], 'No activity in this range.')}</details>
        <div class="panel"><h2>Leaderboard</h2>${table([
          { h: 'Affiliate', v: r => `<b>${E(r.name)}</b><div class="muted small">${E(r.code)}</div>` }, { h: 'Status', v: r => `<span class="pill">${E(r.status)}</span>` },
          { h: 'Orders', num: 1, v: r => fmt(r.orders, 'number') }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') }, { h: 'Commission', num: 1, v: r => fmt(r.commission, 'currency') },
        ], p.leaderboard || [], 'No affiliate revenue in this range.')}</div>
        <div class="panel"><h2>Revenue by course</h2>${table([
          { h: 'Course', v: r => `<b>${E(r.title)}</b><div class="muted small">${E(r.code)}</div>` }, { h: 'Orders', num: 1, v: r => fmt(r.orders, 'number') }, { h: 'Paid', num: 1, v: r => fmt(r.paidOrders, 'number') }, { h: 'Revenue', num: 1, v: r => fmt(r.revenue, 'currency') },
        ], p.courses, 'No referred course orders in this range.')}</div>`;
    });
    return frame('affiliates', 'Affiliate Performance', 'Referral clicks, sign-ups, orders, revenue and commission for the partner programme.', '').replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi/affiliates">');
  }

  // ---- Shared dialog (add / edit / confirm). Validation and permissions are enforced by the API; this only collects input.
  function fieldHtml(f) {
    const id = 'kd-' + f.name.replace(/\W/g, '-'), v = f.value === undefined || f.value === null ? '' : f.value, req = f.required ? ' required' : '';
    let input;
    if (f.type === 'select') {
      input = `<select id="${id}" name="${E(f.name)}"${req}>${f.options.map(([val, l]) => `<option value="${E(val)}" ${String(val) === String(v) ? 'selected' : ''}>${E(l)}</option>`).join('')}</select>`;
    } else if (f.type === 'textarea') {
      input = `<textarea id="${id}" name="${E(f.name)}" rows="3"${req}>${E(v)}</textarea>`;
    } else {
      input = `<input id="${id}" name="${E(f.name)}" type="${f.type || 'text'}" value="${E(v)}"${req} autocomplete="${f.type === 'password' ? 'new-password' : 'off'}"${f.step ? ` step="${f.step}"` : ''}${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}>`;
    }
    return `<label class="kd-f ${f.wide ? 'wide' : ''}" for="${id}"><span>${E(f.label)}${f.required ? ' *' : ''}</span>${input}${f.hint ? `<small class="muted">${E(f.hint)}</small>` : ''}<small class="kd-e" data-err="${E(f.name)}"></small></label>`;
  }

  /** onSubmit(values) returns the success message; throwing an ApiError keeps the dialog open and shows the API's messages. */
  function openDialog({ title, intro, fields, submit, danger, onSubmit }) {
    const old = document.getElementById('kpi-dlg');
    if (old) old.remove();
    fields = fields || [];
    const dlg = document.createElement('dialog');
    dlg.id = 'kpi-dlg';
    dlg.className = 'kd';
    dlg.setAttribute('aria-labelledby', 'kd-title');
    dlg.innerHTML = `<form novalidate><h2 id="kd-title">${E(title)}</h2>${intro ? `<p class="small muted">${intro}</p>` : ''}
      ${fields.length ? `<div class="kd-grid">${fields.map(fieldHtml).join('')}</div>` : ''}<p class="kd-err" role="alert" hidden></p>
      <div class="kd-foot"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${E(submit)}</button></div></form>`;
    document.body.appendChild(dlg);
    const form = dlg.querySelector('form'), err = dlg.querySelector('.kd-err'), btn = form.querySelector('[type=submit]');
    dlg.querySelector('[data-cancel]').onclick = () => dlg.close();
    dlg.addEventListener('close', () => dlg.remove());
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      err.hidden = true;
      form.querySelectorAll('.kd-e').forEach((n) => { n.textContent = ''; });
      const values = {};
      fields.forEach((f) => { const el = form.elements[f.name]; values[f.name] = el ? el.value : ''; });
      btn.disabled = true;
      try {
        const msg = await onSubmit(values);
        dlg.close();
        if (typeof msg === 'string' && msg) notify(msg);
        render();
      } catch (e) {
        let shown = 0;
        Object.entries((e instanceof ApiError && e.errors) || {}).forEach(([k, m]) => {
          const n = form.querySelector(`[data-err="${k}"]`);
          if (n) { n.textContent = m; shown++; }
        });
        err.textContent = e instanceof ApiError ? (shown ? 'Please correct the highlighted fields.' : e.message) : 'Something went wrong. Nothing was changed.';
        err.hidden = false;
        btn.disabled = false;
      }
    });
    dlg.showModal();
    const first = form.querySelector('input,select,textarea');
    if (first) first.focus();
  }

  const PASSWORD_HINT = 'At least the length and character mix required by the platform password policy.';

  // ---- Employees & teams (staff directory with add / edit / suspend / reset password / delete)
  state.team = { items: {}, roles: [], deps: [] };

  function teamFields(m) {
    const t = state.team, creating = !m;
    const f = [
      { name: 'name', label: 'Full name', value: m && m.name, required: true },
      { name: 'email', label: 'E-mail', type: 'email', value: m && m.email, required: true },
      { name: 'phone', label: 'Phone', type: 'tel', value: m && m.phone, required: true, hint: 'e.g. +92 300 1234567' },
      { name: 'department', label: 'Department', type: 'select', value: m && m.department, required: true, options: [['', 'Choose…'], ...t.deps.map((d) => [d.name, d.name])] },
      { name: 'jobTitle', label: 'Job title', value: m && m.jobTitle, required: true },
      { name: 'role', label: 'Role', type: 'select', value: m && m.role, required: true, options: [['', 'Choose…'], ...t.roles.map((r) => [r.slug, r.name])] },
      { name: 'status', label: 'Status', type: 'select', value: (m && m.status) || 'active', options: [['active', 'Active'], ['inactive', 'Suspended (cannot sign in)'], ['pending', 'Pending']] },
    ];
    if (creating) {
      f.splice(2, 0, { name: 'username', label: 'Username', required: true, hint: 'Letters, numbers and dots.' });
      f.push({ name: 'password', label: 'Temporary password', type: 'password', required: true, wide: true, hint: 'They must change it at first sign-in. ' + PASSWORD_HINT });
    }
    return f;
  }

  window.kpiTeam = function (action, id) {
    const m = state.team.items[id];
    if (action === 'add') {
      return openDialog({ title: 'Add team member', fields: teamFields(null), submit: 'Create member',
        onSubmit: async (v) => { await post('/api/team', v); return 'Team member created.'; } });
    }
    if (!m) { notify('That member is no longer in the list. Reload the page.'); return; }
    const who = `<b>${E(m.name)}</b> (${E(m.email)})`;
    if (action === 'edit') {
      return openDialog({ title: 'Edit team member', fields: teamFields(m), submit: 'Save changes',
        onSubmit: async (v) => { await put('/api/team/' + id, v); return 'Changes saved.'; } });
    }
    if (action === 'suspend') {
      return openDialog({ title: 'Suspend team member', intro: `${who} will be signed out everywhere and can't sign in until you activate them again.`, submit: 'Suspend', danger: true,
        onSubmit: async () => { await post('/api/team/' + id + '/deactivate', {}); return 'Member suspended.'; } });
    }
    if (action === 'activate') {
      return openDialog({ title: 'Activate team member', intro: `${who} will be able to sign in again.`, submit: 'Activate',
        onSubmit: async () => { await post('/api/team/' + id + '/activate', {}); return 'Member activated.'; } });
    }
    if (action === 'password') {
      return openDialog({ title: 'Reset password', intro: `Set a temporary password for ${who}. They are signed out everywhere and must choose a new password at next sign-in. The password is never shown or stored in readable form.`,
        fields: [{ name: 'temporaryPassword', label: 'Temporary password', type: 'password', required: true, wide: true, hint: PASSWORD_HINT }], submit: 'Reset password',
        onSubmit: async (v) => { await post('/api/team/' + id + '/reset-password', v); return 'Password reset.'; } });
    }
    if (action === 'delete') {
      return openDialog({ title: 'Delete team member', intro: `${who} will be removed from the directory and signed out. This can be undone only by restoring the account through the API.`, submit: 'Delete member', danger: true,
        onSubmit: async () => { await del('/api/team/' + id); return 'Member deleted.'; } });
    }
  };

  function pageEmployees(q) {
    const f = { q: q.get('q') || '', role: q.get('role') || 'all', department: q.get('department') || 'all', status: q.get('status') || 'all', page: Number(q.get('page') || 1) };
    load(async () => {
      const [t, deps, roles] = await Promise.all([
        get('/api/team', { q: f.q, role: f.role, department: f.department, status: f.status, sort: 'name', dir: 'asc', page: f.page, per_page: 15 }),
        get('/api/departments'), get('/api/roles').catch(() => []),
      ]);
      const S = t.summary, pg = t.pagination, assignable = Array.isArray(roles) ? roles.filter((r) => r.isAssignable) : [];
      state.team = { items: Object.fromEntries(t.items.map((r) => [r.id, r])), roles: assignable, deps };
      const act = (a, id, label, cls) => `<button type="button" class="btn sm ${cls || ''}" onclick="window.kpiTeam('${a}','${E(id)}')">${label}</button>`;
      return `<div class="panel kpif"><label>Search <input type="search" data-kf="q" value="${E(f.q)}" placeholder="Name, e-mail, phone"></label>
        <label>Role ${select('role', f.role, [['all', 'All roles'], ...assignable.map((r) => [r.slug, r.name])])}</label>
        <label>Department ${select('department', f.department, [['all', 'All departments'], ...deps.map((d) => [d.slug, d.name])])}</label>
        <label>Status ${select('status', f.status, [['all', 'All'], ['active', 'Active'], ['inactive', 'Suspended'], ['pending', 'Pending']])}</label>
        <button type="button" class="btn primary" onclick="window.kpiTeam('add')">+ Add team member</button></div>
        ${grid([stat('Team members', fmt(S.total, 'number'), 'All staff accounts'), stat('Active', fmt(S.byStatus.active, 'number'), 'Can sign in'), stat('Suspended', fmt(S.byStatus.inactive, 'number'), 'Sign-in disabled'), stat('Pending', fmt(S.byStatus.pending, 'number'), 'Not yet activated'), stat('Departments', fmt(deps.length, 'number'), 'Configured')])}
        <div class="panel"><h2>Employee directory</h2>${table([
          { h: 'Name', v: (r) => `<b>${E(r.name)}</b><div class="muted small">${E(r.email)}</div>` }, { h: 'Role', v: (r) => E(r.roleName) }, { h: 'Department', v: (r) => E(r.department || '—') },
          { h: 'Job title', v: (r) => E(r.jobTitle || '—') }, { h: 'Status', v: (r) => `<span class="pill ${r.status === 'active' ? 'ok' : 'minor'}">${E(r.status === 'inactive' ? 'suspended' : r.status)}</span>` },
          { h: 'Last sign-in', v: (r) => (r.lastLoginAt ? fmtDateTime(r.lastLoginAt) : 'Never') },
          { h: 'Actions', v: (r) => `<div class="kd-act">${act('edit', r.id, 'Edit')}${r.status === 'active' ? act('suspend', r.id, 'Suspend') : act('activate', r.id, 'Activate')}${act('password', r.id, 'Reset password')}${act('delete', r.id, 'Delete', 'danger')}</div>` },
        ], t.items, 'No team members match.')}
        <div class="kpipg"><button class="btn sm" ${pg.page <= 1 ? 'disabled' : ''} onclick="window.kpiSet('#/kpi/employees',{page:${pg.page - 1}})">‹ Previous</button><span class="small muted">Page ${pg.page} of ${pg.totalPages} · ${fmt(pg.total, 'number')} members</span>
        <button class="btn sm" ${pg.page >= pg.totalPages ? 'disabled' : ''} onclick="window.kpiSet('#/kpi/employees',{page:${pg.page + 1}})">Next ›</button></div>
        <p class="muted small" style="margin-top:10px">Every change is checked by the TST platform and recorded in the Activity Log. You can't change your own account here, and the primary Super Admin can't be suspended or deleted.</p></div>`;
    });
    return frame('employees', 'Employees & Teams', 'Staff directory, departments, roles and status from the TST platform.', '').replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi/employees">');
  }

  // ---- Affiliate management (add / edit / approve / suspend / deactivate)
  state.aff = { items: {} };
  const AFF_TYPES = [['individual', 'Individual'], ['influencer', 'Influencer'], ['agency', 'Agency'], ['corporate', 'Corporate']];
  const AFF_PILL = { active: 'ok', pending: 'obs', suspended: 'minor', inactive: 'minor', rejected: 'major' };

  function affFields(a) {
    const f = [
      { name: 'name', label: 'Full name', value: a && a.name, required: true },
      { name: 'email', label: 'E-mail', type: 'email', value: a && a.email, required: true },
      { name: 'phone', label: 'Phone', type: 'tel', value: a && a.phone, required: true, hint: 'e.g. +92 300 1234567' },
      { name: 'city', label: 'City', value: a && a.city },
      { name: 'partnerType', label: 'Partner type', type: 'select', value: (a && a.partnerType) || 'individual', options: AFF_TYPES },
      { name: 'contactPerson', label: 'Contact person', value: a && a.contactPerson },
      { name: 'website', label: 'Website / profile link', value: a && a.website },
      { name: 'tier', label: 'Tier', value: a && a.tier },
      { name: 'commissionRate', label: 'Commission rate (%)', type: 'number', step: '0.01', min: 0, max: 100, value: a && a.commissionRate, hint: 'Leave blank to use the programme default.' },
    ];
    if (!a) {
      f.push({ name: 'referralCode', label: 'Referral code', hint: '4–16 letters/numbers. Leave blank to generate one. Cannot be changed later.' });
      f.push({ name: 'status', label: 'Start as', type: 'select', value: 'active', options: [['active', 'Active (approved now)'], ['pending', 'Pending approval']] });
      f.push({ name: 'temporaryPassword', label: 'Temporary password (optional)', type: 'password', wide: true, hint: 'If set, they must change it at first sign-in. ' + PASSWORD_HINT });
    }
    f.push({ name: 'notes', label: 'Internal notes', type: 'textarea', value: a && a.notes, wide: true });
    return f;
  }
  // Blank numbers are sent as null so the API treats them as "no custom rate", not "0".
  const affBody = (v) => ({ ...v, commissionRate: v.commissionRate === '' ? null : Number(v.commissionRate) });

  window.kpiAff = function (action, id) {
    const a = state.aff.items[id];
    if (action === 'add') {
      return openDialog({ title: 'Add affiliate', fields: affFields(null), submit: 'Create affiliate',
        onSubmit: async (v) => { const b = affBody(v); if (!b.referralCode) delete b.referralCode; if (!b.temporaryPassword) delete b.temporaryPassword; await post('/api/affiliates', b); return 'Affiliate created.'; } });
    }
    if (!a) { notify('That affiliate is no longer in the list. Reload the page.'); return; }
    const who = `<b>${E(a.name)}</b> (${E(a.code)})`;
    const reason = [{ name: 'reason', label: 'Reason', required: true, wide: true, hint: 'The affiliate and other staff will see this.' }];
    const status = (path, title, intro, submit, danger, needsReason, msg) => openDialog({ title, intro, fields: needsReason ? reason : [], submit, danger,
      onSubmit: async (v) => { await post('/api/affiliates/' + id + '/' + path, needsReason ? { reason: v.reason } : {}); return msg; } });
    if (action === 'edit') {
      return openDialog({ title: 'Edit affiliate', fields: affFields(a), submit: 'Save changes',
        onSubmit: async (v) => { await put('/api/affiliates/' + id, affBody(v)); return 'Changes saved.'; } });
    }
    if (action === 'approve') return status('approve', 'Approve affiliate', `${who} will be activated and can start earning commission.`, 'Approve', false, false, 'Affiliate approved.');
    if (action === 'reject') return status('reject', 'Reject application', `${who} will not be approved.`, 'Reject', true, true, 'Application rejected.');
    if (action === 'suspend') return status('suspend', 'Suspend affiliate', `${who} stays on record but new referrals stop counting until you reactivate them.`, 'Suspend', true, true, 'Affiliate suspended.');
    if (action === 'activate') return status('activate', 'Reactivate affiliate', `${who} will be active again.`, 'Reactivate', false, false, 'Affiliate reactivated.');
    if (action === 'deactivate') return status('deactivate', 'Deactivate affiliate', `${who} will be signed out and their login disabled. Their referral and commission history is kept for your records. This is how affiliates are removed.`, 'Deactivate', true, false, 'Affiliate deactivated.');
  };

  function pageAffiliateManage(q) {
    const f = { search: q.get('search') || '', status: q.get('status') || 'all', type: q.get('type') || 'all', page: Number(q.get('page') || 1) };
    load(async () => {
      const t = await get('/api/affiliates', { search: f.search, status: f.status, type: f.type, page: f.page, per_page: 15, sort: 'joined', direction: 'desc' });
      const S = t.stats, pg = t.pagination;
      state.aff = { items: Object.fromEntries(t.items.map((r) => [r.id, r])) };
      const act = (a, id, label, cls) => `<button type="button" class="btn sm ${cls || ''}" onclick="window.kpiAff('${a}','${E(id)}')">${label}</button>`;
      const actions = (r) => {
        const b = [act('edit', r.id, 'Edit')];
        if (r.status === 'pending' || r.status === 'rejected') b.push(act('approve', r.id, 'Approve'));
        if (r.status === 'pending') b.push(act('reject', r.id, 'Reject'));
        if (r.status === 'active') b.push(act('suspend', r.id, 'Suspend'));
        if (r.status === 'suspended' || r.status === 'inactive') b.push(act('activate', r.id, 'Reactivate'));
        if (['pending', 'active', 'suspended'].includes(r.status)) b.push(act('deactivate', r.id, 'Deactivate', 'danger'));
        return `<div class="kd-act">${b.join('')}</div>`;
      };
      return `<div class="panel kpif"><label>Search <input type="search" data-kf="search" value="${E(f.search)}" placeholder="Name, e-mail, code"></label>
        <label>Status ${select('status', f.status, [['all', 'All'], ['pending', 'Pending'], ['active', 'Active'], ['suspended', 'Suspended'], ['inactive', 'Inactive'], ['rejected', 'Rejected']])}</label>
        <label>Type ${select('type', f.type, [['all', 'All types'], ...AFF_TYPES])}</label>
        <button type="button" class="btn primary" onclick="window.kpiAff('add')">+ Add affiliate</button></div>
        ${grid([stat('Affiliates', fmt(S.total, 'number'), 'All partners'), stat('Active', fmt(S.active, 'number'), 'Earning now'), stat('Pending', fmt(S.pending, 'number'), 'Awaiting approval'), stat('Suspended', fmt(S.suspended, 'number'), 'Paused')])}
        <div class="panel"><h2>Affiliates</h2>${table([
          { h: 'Affiliate', v: (r) => `<b>${E(r.name)}</b><div class="muted small">${E(r.email)}</div>` }, { h: 'Code', v: (r) => E(r.code) }, { h: 'Type', v: (r) => E(r.partnerTypeLabel) },
          { h: 'Status', v: (r) => `<span class="pill ${AFF_PILL[r.status] || ''}">${E(r.status)}</span>${r.statusReason ? `<div class="muted small">${E(r.statusReason)}</div>` : ''}` },
          { h: 'Commission', num: true, v: (r) => (r.commissionRate === null ? 'Default' : fmt(r.commissionRate, 'percent')) },
          { h: 'Revenue', num: true, v: (r) => fmt(r.metrics && r.metrics.revenue, 'currency') }, { h: 'Joined', v: (r) => fmtDate(r.joinedAt) },
          { h: 'Actions', v: actions },
        ], t.items, 'No affiliates match.')}
        <div class="kpipg"><button class="btn sm" ${pg.page <= 1 ? 'disabled' : ''} onclick="window.kpiSet('#/kpi/affiliate-manage',{page:${pg.page - 1}})">‹ Previous</button><span class="small muted">Page ${pg.page} of ${pg.totalPages} · ${fmt(pg.total, 'number')} affiliates</span>
        <button class="btn sm" ${pg.page >= pg.totalPages ? 'disabled' : ''} onclick="window.kpiSet('#/kpi/affiliate-manage',{page:${pg.page + 1}})">Next ›</button></div>
        <p class="muted small" style="margin-top:10px">Affiliates are deactivated rather than erased so referral and commission history stays intact. Payout details are managed by the affiliate or in the TST admin portal.</p></div>`;
    });
    return frame('affiliate-manage', 'Affiliate Management', 'Add, edit, approve, suspend and deactivate affiliate partners.', '').replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi/affiliate-manage">');
  }

  // ---- Activity log
  // The TST audit-log tabs: All / Admin actions (category "staff") / Financial logs (category "financial").
  const ACTIVITY_CATEGORIES = [['all', 'All'], ['staff', 'Admin actions'], ['financial', 'Financial logs']];
  const ACTIVITY_EXPORT_NAME = { all: 'audit-log', staff: 'admin-actions-log', financial: 'financial-log' };
  const activityTarget = (r) => (r.record ? `${r.record.id}${r.record.label !== r.record.id ? ` · ${r.record.label}` : ''}` : '—');
  const pkt = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  // CSV cell as in the TST audit log, plus a guard so a value starting with = + - @ is not run as a spreadsheet formula.
  function csvCell(value) {
    let text = String(value === null || value === undefined ? '' : value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }
  /** Same as the TST audit log's "Export all": every matching entry, read page by page (at most 50 × 100 rows). */
  window.kpiExportActivity = async function (btn) {
    const A = state.activity; if (!A) return;
    const PAGE = 100, MAX_PAGES = 50;
    if (btn) btn.disabled = true;
    try {
      const rows = [];
      let totalPages = 1, total = 0;
      for (let page = 1; page <= Math.min(totalPages, MAX_PAGES); page++) {
        const r = await get('/api/activity', { ...A, page, pageSize: PAGE });
        totalPages = r.totalPages; total = r.total;
        r.items.forEach((e) => rows.push([e.id, e.actor && e.actor.name, e.actor && e.actor.role, e.title, e.description, activityTarget(e), e.ipAddress || '—', pkt(e.occurredAt), e.status]));
      }
      const csv = [['Log ID', 'Actor', 'Role', 'Action', 'Description', 'Target', 'IP', 'Time (PKT)', 'Status'], ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `${ACTIVITY_EXPORT_NAME[A.category] || 'audit-log'}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      notify(rows.length < total ? `Exported the newest ${rows.length} of ${total} entries. Narrow the filters to export the rest.` : `Exported ${rows.length} entries.`);
    } catch (e) { notify(e.message || 'Could not export the activity log.'); }
    finally { if (btn) btn.disabled = false; }
  };
  function pageActivity(q) {
    const cat = ACTIVITY_CATEGORIES.some(c => c[0] === q.get('category')) ? q.get('category') : 'all';
    const f = { range: q.get('range') || '30d', type: q.get('type') || 'all', search: q.get('search') || '', category: cat, page: Number(q.get('page') || 1) };
    state.activity = { range: f.range, type: f.type, search: f.search, category: f.category };
    load(async () => {
      const a = await get('/api/activity', { range: f.range, type: f.type, search: f.search, category: f.category, page: f.page, pageSize: 20 });
      const sev = { info: 'obs', success: 'ok', warning: 'minor', error: 'major', critical: 'major' };
      return `<div class="panel kpif"><label>Search <input type="search" data-kf="search" value="${E(f.search)}" placeholder="Search activity"></label>
        <label>Log ${select('category', f.category, ACTIVITY_CATEGORIES)}</label>
        <label>Range ${select('range', f.range, [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['all', 'All time']])}</label>
        <label>Type ${select('type', f.type, [['all', 'All types'], ...(a.types || []).map(t => [t, t.replace('_', ' ')])])}</label>
        <button class="btn sm" onclick="window.kpiExportActivity(this)" ${a.total ? '' : 'disabled'} title="Exports every entry matching these filters (times in PKT)">Export all (CSV)</button></div>
        ${grid([stat('Events', fmt(a.stats.total, 'number'), a.period.label), stat('Today', fmt(a.stats.today, 'number'), 'Since midnight'),
          stat('Financial & security', fmt(a.stats.important, 'number'), 'Payments, payouts, sign-ins, roles'), stat('Failed or flagged', fmt(a.stats.failed, 'number'), 'Failures, rejections, mismatches')])}
        <div class="panel"><h2>Activity</h2>${table([
          { h: 'When', v: r => fmtDateTime(r.occurredAt) }, { h: 'Who', v: r => `<b>${E(r.actor && r.actor.name)}</b><div class="muted small">${E(r.actor && r.actor.role)}</div>` },
          { h: 'Event', v: r => `<b>${E(r.title)}</b><div class="muted small">${E(r.description)}</div>` }, { h: 'Record', v: r => E(activityTarget(r)) }, { h: 'Module', v: r => E(r.module) },
          { h: 'Status', v: r => `<span class="pill ${r.status === 'failed' ? 'major' : r.status === 'pending' ? 'minor' : ''}">${E(r.status || '')}</span>` },
          { h: 'Severity', v: r => `<span class="pill ${sev[r.severity] || ''}">${E(r.severity)}</span>` }, { h: 'IP', v: r => E(r.ipAddress || '') },
        ], a.items, 'No activity matches.')}
        <div class="kpipg"><button class="btn sm" ${a.page <= 1 ? 'disabled' : ''} onclick="window.kpiSet('#/kpi/activity',{page:${a.page - 1}})">‹ Previous</button><span class="small muted">Page ${a.page} of ${a.totalPages} · ${fmt(a.total, 'number')} events</span>
        <button class="btn sm" ${a.page >= a.totalPages ? 'disabled' : ''} onclick="window.kpiSet('#/kpi/activity',{page:${a.page + 1}})">Next ›</button></div></div>`;
    });
    return frame('activity', 'Activity Log', 'Audit trail of staff, partner and system actions across the TST platform.', '').replace('<div class="kpiw">', '<div class="kpiw" data-kpage="#/kpi/activity">');
  }

  // ------------------------------------------------------------------ router entry points
  const PAGES = { overview: pageOverview, analytics: pageAnalytics, reports: pageReports, 'sales-team': pageSalesTeam, 'sales-agents': pageSalesAgents, affiliates: pageAffiliates, 'affiliate-manage': pageAffiliateManage, employees: pageEmployees, activity: pageActivity };

  WS_EXTRA_VIEWS['kpi'] = function (parts, q) {
    if (typeof isPlatformSuperAdmin !== 'function' || !isPlatformSuperAdmin()) return denied();
    const page = parts[1] || 'overview';
    if (!PAGES[page]) return `<div class="panel empty">Unknown KPI page. <a href="#/kpi">Go to the KPI overview</a></div>`;
    return PAGES[page](q || new URLSearchParams());
  };
  // Backward compatibility: the earlier Employee Management route.
  WS_EXTRA_VIEWS['team'] = function () { location.replace('#/kpi/employees'); return ''; };

  // ------------------------------------------------------------------ styles (use the shell's theme tokens)
  const style = document.createElement('style');
  style.textContent = `
  .kpiw{display:grid;grid-template-columns:240px minmax(0,1fr);gap:18px;align-items:start}
  .kpis{position:sticky;top:8px;background:var(--surface);border:1px solid var(--rule);border-radius:10px;overflow:hidden}
  .kpis-h{all:unset;box-sizing:border-box;display:flex;justify-content:space-between;align-items:center;width:100%;padding:12px 14px;cursor:pointer;font-weight:700;font-size:12px;letter-spacing:.06em;color:var(--on-primary);background:var(--primary)}
  .kpis-h:focus-visible{outline:2px solid var(--focus);outline-offset:-3px}
  .kpis-chev{transition:transform .15s}.kpis.collapsed .kpis-chev{transform:rotate(-90deg)}.kpis.collapsed .kpis-list{display:none}
  .kpis-g{padding:10px 14px 4px;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}
  .kpis-list a{display:block;padding:8px 14px;color:var(--ink);text-decoration:none;font-size:13.5px;border-left:3px solid transparent}
  .kpis-list a:hover{background:var(--primary-soft)}.kpis-list a[aria-current="page"]{background:var(--primary-soft);border-left-color:var(--primary);font-weight:600;color:var(--primary)}
  .kpim{min-width:0}.kpim .phead .btns{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .kpig{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:0 0 16px}
  .kpic{margin:0}.kpic-l{font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.03em}.kpic-v{font-size:24px;font-weight:700;margin:4px 0 2px}.kpic-f{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .kpi2{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px;margin-bottom:16px}
  .kpih{margin:18px 0 10px;font-size:15px}.kpif{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;margin-bottom:14px}
  .kpif label{display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--muted);font-weight:600}
  .kpim select,.kpim input[type=search],.kpim input[type=date],.kpim input[type=number]{padding:6px 10px;border:1px solid var(--rule-strong);border-radius:6px;background:var(--surface);color:var(--ink);font:inherit;font-size:13px;min-height:34px}
  .kpitgt{width:120px;text-align:right}.kpinote{border-left:4px solid var(--focus);margin-bottom:14px}
  .kpipg{display:flex;align-items:center;gap:12px;justify-content:flex-end;margin-top:10px}
  .kpisort{all:unset;cursor:pointer;font-weight:inherit}.kpisort:focus-visible{outline:2px solid var(--focus)}
  .kd{border:1px solid var(--rule-strong);border-radius:12px;padding:0;max-width:min(640px,calc(100vw - 24px));width:100%;background:var(--surface);color:var(--ink)}
  .kd::backdrop{background:rgba(0,0,0,.45)}.kd form{padding:20px}.kd h2{margin:0 0 6px;font-size:18px}
  .kd-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}.kd-f{display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:600;color:var(--muted)}.kd-f.wide{grid-column:1/-1}
  .kd-f input,.kd-f select,.kd-f textarea{padding:8px 10px;border:1px solid var(--rule-strong);border-radius:6px;background:var(--surface);color:var(--ink);font:inherit;font-size:14px;font-weight:400;min-height:36px;width:100%;box-sizing:border-box}
  .kd-f small{font-weight:400}.kd-e{color:var(--major)}.kd-err{margin:12px 0 0;padding:8px 10px;border-radius:6px;background:var(--major-soft);color:var(--major);font-size:13px}
  .kd-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}.kd-act{display:flex;gap:6px;flex-wrap:wrap}.kpif .btn.primary{align-self:flex-end}
  @media (max-width:600px){.kd-grid{grid-template-columns:1fr}}
  @media (max-width:900px){.kpiw{grid-template-columns:1fr}.kpis{position:static}}`;
  document.head.appendChild(style);
})();
