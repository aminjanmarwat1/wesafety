/**
 * WeSafety Central Platform — integration bridge (SECURED).
 *
 * Served only to a Super Admin session verified by the unified server (apps/website/local-server.cjs),
 * and re-verified here on every load, every minute and whenever the page returns to the foreground.
 *
 *  1. Identity: comes ONLY from the PHP API session (GET /api/auth/me, HttpOnly cookie). Nothing is read
 *     from localStorage, nothing defaults to an admin, and no privilege is derived from an e-mail address.
 *  2. Registers the "TST KPI Management" app (its pages live in tst-kpi-module.js, all live API data).
 *  3. Central application registry / subscriptions / role matrix views (reference views, labelled as such).
 *  4. Premium two-level admin header (global header + workspace toolbar) with server-side sign-out (CSRF-protected, fails loudly).
 *
 * The WeSafety app runs inside a closure, so none of its internals are global. It exports exactly one
 * object for extensions, window.__WS (see the end of index.html); this file uses only that.
 */
(function () {
  'use strict';

  const W = window.__WS;
  if (!W) { throw new Error('WeSafety extension API (window.__WS) is missing; refusing to run.'); }
  const WS_APPS = W.apps, WS_SUITES = W.suites, WS_EXTRA_VIEWS = W.views;
  const esc = (s) => W.esc(s), toast = (m) => W.toast(m), render = () => W.render();
  const isClientUser = () => W.isClientUser(), isAdmin = () => W.isAdmin(), denied = () => W.denied(), wsPins = (v) => W.pins(v);

  // -------------------------------------------------------------------------
  // 1. Identity: server session only
  // -------------------------------------------------------------------------
  const ANON = Object.freeze({ id: null, email: '', name: '', role: 'anonymous', dept: '', title: '', clientId: null });
  let currentUser = ANON;
  let identityVerified = false;

  function hidePage(hidden) {
    try { document.documentElement.style.visibility = hidden ? 'hidden' : ''; } catch (e) { /* ignore */ }
  }
  hidePage(true); // fail closed: nothing is visible before the server vouches for the session

  function goToLogin() {
    identityVerified = false;
    currentUser = ANON;
    hidePage(true);
    try { if (document.body) document.body.innerHTML = ''; } catch (e) { /* ignore */ }
    window.location.replace('/login');
  }

  function clearLegacyClientSessions() {
    // Older builds trusted these keys. They are never a source of identity now.
    ['tst_platform_user', 'tst.superAdmin.session', 'tst.admin.session', 'tst.student.session',
      'tst.affiliate.session', 'tst.salesAgent.session'].forEach((k) => {
      try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) { /* ignore */ }
    });
  }

  /** Validates the session with the server. Resolves to the user, or redirects to /login. */
  async function verifyServerSession() {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!res.ok) return goToLogin();
      const u = ((await res.json()).data || {}).user;
      if (!u || u.role !== 'super_admin' || !u.session || u.session.portal !== 'super_admin' || u.mustChangePassword) return goToLogin();
      currentUser = Object.freeze({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        dept: (u.profile && u.profile.department) || 'Management',
        title: (u.profile && u.profile.jobTitle) || 'Super Admin',
        permissions: u.permissions || [],
        clientId: null
      });
      identityVerified = true;
      return currentUser;
    } catch (e) {
      return goToLogin(); // cannot prove identity => no access
    }
  }

  // Privilege = the role the server reported, nothing else.
  window.isPlatformSuperAdmin = function () { return identityVerified && currentUser.role === 'super_admin'; };
  window.isPlatformStaff = function () { return window.isPlatformSuperAdmin(); };
  const isPlatformSuperAdmin = () => window.isPlatformSuperAdmin();
  const isPlatformStaff = () => window.isPlatformStaff();

  // Make the WeSafety app act as the verified user.
  function syncWeSafetyIdentity() {
    const S = W.state();
    if (!S || !S.users) return;
    let target = S.users.find((u) => u.email === currentUser.email || u.id === currentUser.id);
    if (!target) {
      target = { id: currentUser.id, email: currentUser.email, name: currentUser.name, role: 'admin', dept: currentUser.dept, title: currentUser.title, clientId: currentUser.clientId };
      S.users.unshift(target);
    } else {
      target.name = currentUser.name;
      target.dept = currentUser.dept;
      target.title = currentUser.title;
      target.clientId = currentUser.clientId;
    }
    S.current = target.id;
  }

  // -------------------------------------------------------------------------
  // 2. Register TST applications in WeSafety navigation
  // -------------------------------------------------------------------------
  function registerPlatformApps() {
    if (!WS_SUITES.some((s) => s[0] === 'tst')) {
      WS_SUITES.push(['tst', 'Hệ thống TST & KPI', 'TST Platform & KPI', 'Chỉ số hiệu suất kinh doanh, nhân sự và quản trị nền tảng', 'Business KPI analytics, staff roster and platform administration']);
    }

    // TST KPI Management: one rail app; its section navigation lives inside the module.
    if (!WS_APPS.some((a) => a.k === 'kpi')) {
      WS_APPS.push({
        k: 'kpi', suite: 'tst',
        vi: 'Quản lý KPI TST', en: 'TST KPI Management',
        svi: 'KPI kinh doanh, báo cáo, hiệu suất bán hàng, đối tác và nhân sự',
        sen: 'Business KPIs, reports, sales performance, partners and employees',
        icon: 'target', color: '#1D4E89', href: '#/kpi',
        m: (r) => r.v === 'kpi' || r.v === 'team',
        ok: () => isPlatformSuperAdmin()
      });
    }

    // List it on the Apps page too (that page is driven by the shell's own catalogue).
    try {
      const cat = W.catalogue();
      if (!cat.groups.some((g) => g[0] === 'tst-work')) cat.groups.push(['tst-work', 'TST Platform', 'TST KPI management and business performance', '#1D4E89']);
      if (!cat.services.some((s) => s.k === 'kpi')) {
        const app = WS_APPS.find((a) => a.k === 'kpi');
        cat.services.push({ k: 'kpi', suite: 'tst-work', planned: false, vi: app.en, en: app.en, svi: app.sen, sen: app.sen, icon: app.icon, color: app.color, href: '#/kpi', m: app.m, ok: app.ok, sourceHref: null, ready: true });
      }
    } catch (e) { console.warn('Could not list TST KPI on the Apps page:', e); }

    const adminApp = (k, vi, en, svi, sen, icon, color, href, view, ok) => {
      if (!WS_APPS.some((a) => a.k === k)) WS_APPS.push({ k, suite: 'adm', vi, en, svi, sen, icon, color, href, m: (r) => r.v === view, ok });
    };
    adminApp('plat-registry', 'Quản lý ứng dụng (Registry)', 'Application Registry', 'Danh mục ứng dụng, trạng thái kích hoạt và phân quyền', 'Registered platform applications, active status and roles', 'grid', '#6A1B9A', '#/apps-registry', 'apps-registry', () => isPlatformSuperAdmin());
    adminApp('plat-subs', 'Quản lý gói dịch vụ SaaS', 'Subscription Management', 'Gói thuê bao khách hàng, thời hạn và phân quyền ứng dụng', 'Customer SaaS subscriptions, tiers, validity and entitlements', 'award', '#2E7D32', '#/subscriptions', 'subscriptions', () => isPlatformSuperAdmin());
    adminApp('plat-users', 'Người dùng & Phân quyền', 'Platform Users & RBAC', 'Quản lý tài khoản toàn hệ thống và ma trận phân quyền', 'Central user accounts, role definitions and permission matrix', 'user', '#37474F', '#/users-management', 'users-management', () => isPlatformSuperAdmin());

    // Pin the KPI app for quick access (and drop the retired separate Employee app).
    try {
      if (isPlatformSuperAdmin() && !isClientUser()) {
        let pins = wsPins().filter((k) => k !== 'tst-team');
        if (!pins.includes('kpi')) pins.splice(1, 0, 'kpi');
        wsPins(pins);
      }
    } catch (e) { /* pinning is a convenience only */ }
  }

  // -------------------------------------------------------------------------
  // 3. Reference views (NOT connected to a backend; labelled as such on screen)
  // -------------------------------------------------------------------------
  const SAMPLE_NOTE = (what) => `<div class="panel" role="note" style="border-left:4px solid var(--focus);margin-bottom:16px"><b>Illustrative sample data.</b> <span class="muted">${what} is not connected to a backend yet: the rows below are hand-written examples and the table is read-only.</span></div>`;

  const PLATFORM_REGISTRY_DATA = [
    { name: 'CultureSAFE', category: 'Safety Culture', status: 'Active', tier: 'Enterprise', roles: ['super_admin', 'wesafety_admin', 'customer'], desc: 'Workplace safety culture maturity assessment and roadmap.' },
    { name: 'ISO Audits & Assessment', category: 'Audit Management', status: 'Active', tier: 'Professional', roles: ['super_admin', 'wesafety_admin', 'customer'], desc: 'ISO 45001, 9001 and management system compliance audits.' },
    { name: 'Risk Assessment & Register', category: 'OHSE Risk', status: 'Active', tier: 'Standard', roles: ['super_admin', 'wesafety_admin', 'customer'], desc: 'Task hazard evaluation, risk matrix and hierarchy of controls.' },
    { name: 'Safety Equipment & Inspection', category: 'Workplace Safety', status: 'Active', tier: 'Standard', roles: ['super_admin', 'wesafety_admin', 'customer'], desc: 'Statutory inspection schedules, certification and equipment logs.' },
    { name: 'Permit to Work (PTW)', category: 'Safety Operations', status: 'Active', tier: 'Professional', roles: ['super_admin', 'wesafety_admin', 'customer'], desc: 'Hazardous work permitting, JSA verification and isolation checks.' },
    { name: 'Training & Learner Portal', category: 'Education & Capability', status: 'Active', tier: 'Standard', roles: ['super_admin', 'wesafety_admin', 'customer'], desc: 'Competency matrix, courses, certifications and student records.' },
    { name: 'TST KPI Management', category: 'Business Intelligence', status: 'Active', tier: 'Internal Only', roles: ['super_admin'], desc: 'Live business KPIs, reports, sales targets, partners and employees.' }
  ];

  const SAAS_SUBSCRIPTIONS_DATA = [
    { client: 'Công ty Cổ phần Thép Hòa Phát', plan: 'Enterprise Suite', status: 'Active', validUntil: '2027-12-31', users: '120/150', apps: ['CultureSAFE', 'ISO Audits', 'Risk Assessment', 'Training'] },
    { client: 'Tập đoàn Điện lực Việt Nam (EVN)', plan: 'Enterprise Suite', status: 'Active', validUntil: '2027-06-30', users: '450/500', apps: ['CultureSAFE', 'Risk Assessment', 'Permit to Work', 'Inspection'] },
    { client: 'Coats Phong Phú Ltd', plan: 'Professional Suite', status: 'Active', validUntil: '2026-11-30', users: '65/80', apps: ['ISO Audits', 'Inspection', 'Training'] }
  ];

  WS_EXTRA_VIEWS['apps-registry'] = function () {
    if (!isPlatformSuperAdmin()) return denied();
    return `<section class="platform-apps-registry">
      <div class="phead"><div><div class="crumb"><a href="#/apps">WeSafety Central Platform</a> / Platform Administration</div>
        <h1>Central Application Registry</h1>
        <p class="sub">Catalogue of platform applications, tiers and authorised roles.</p></div></div>
      ${SAMPLE_NOTE('The application registry')}
      <div class="panel"><h2>Registered Applications Catalogue</h2>
        <div class="tbl"><table><thead><tr><th>Application</th><th>Category</th><th>Status</th><th>Subscription Tier</th><th>Authorized Roles</th><th>Actions</th></tr></thead><tbody>
        ${PLATFORM_REGISTRY_DATA.map((a) => `<tr><td><b>${esc(a.name)}</b><div class="muted small">${esc(a.desc)}</div></td><td>${esc(a.category)}</td><td><span class="pill ok">${esc(a.status)}</span></td><td><span class="pill obs">${esc(a.tier)}</span></td><td><code>${esc(a.roles.join(', '))}</code></td><td><span class="muted small">Read-only</span></td></tr>`).join('')}
        </tbody></table></div></div></section>`;
  };

  WS_EXTRA_VIEWS['subscriptions'] = function () {
    if (!isPlatformSuperAdmin()) return denied();
    return `<section class="platform-subscriptions-module">
      <div class="phead"><div><div class="crumb"><a href="#/apps">WeSafety Central Platform</a> / Commercial SaaS</div>
        <h1>Customer Subscriptions & Entitlements</h1>
        <p class="sub">Customer subscriptions, entitlement boundaries and licensed module packages.</p></div></div>
      ${SAMPLE_NOTE('Subscription management')}
      <div class="panel"><h2>Corporate Client Subscriptions</h2>
        <div class="tbl" style="margin-top:12px"><table><thead><tr><th>Client Organization</th><th>Plan</th><th>Status</th><th>Valid Until</th><th>Seats Used</th><th>Entitled Applications</th></tr></thead><tbody>
        ${SAAS_SUBSCRIPTIONS_DATA.map((s) => `<tr><td><b>${esc(s.client)}</b></td><td><span class="pill obs">${esc(s.plan)}</span></td><td><span class="pill ok">${esc(s.status)}</span></td><td>${esc(s.validUntil)}</td><td class="num">${esc(s.users)}</td><td><small class="muted">${esc(s.apps.join(', '))}</small></td></tr>`).join('')}
        </tbody></table></div></div></section>`;
  };

  WS_EXTRA_VIEWS['users-management'] = function () {
    if (!isPlatformSuperAdmin()) return denied();
    const row = (role, scope, ws, tst, priv) => `<tr><td><b>${role[0]}</b> (<code>${role[1]}</code>)</td><td>${scope}</td><td>${ws}</td><td>${tst}</td><td>${priv}</td></tr>`;
    return `<section class="platform-rbac-module">
      <div class="phead"><div><div class="crumb"><a href="#/apps">WeSafety Central Platform</a> / Platform Administration</div>
        <h1>Global Platform Roles & Permissions Matrix</h1>
        <p class="sub">Reference of platform role boundaries. Enforcement is done by the PHP API on every request, not by this table.</p></div></div>
      <div class="panel"><h2>Central Role Hierarchy & Boundaries</h2><div class="tbl" style="margin-top:10px"><table>
        <thead><tr><th>Platform Role</th><th>Access Scope</th><th>WeSafety Modules</th><th>TST KPI & Platform</th><th>Administrative Privileges</th></tr></thead><tbody>
        ${row(['Super Admin', 'super_admin'], 'Global', 'Full access', 'Full access (all KPI pages)', 'Platform settings, all users')}
        ${row(['TST Admin', 'admin'], 'TST operations (React admin portal)', 'None in this shell', 'Per assigned permissions (admin portal)', 'Operational management')}
        ${row(['Sales Agent', 'sales_agent'], 'Own sales portal', 'None', 'Own performance only', 'None')}
        ${row(['Affiliate', 'affiliate'], 'Partner portal', 'None', 'Own referrals only', 'None')}
        ${row(['Learner / Customer', 'student'], 'Learner portal', 'Subscribed portals only', 'Forbidden', 'None')}
        </tbody></table></div></div></section>`;
  };

  // -------------------------------------------------------------------------
  // 4. Premium admin header: global platform header + workspace toolbar
  //    Level 1 (#platform-header-strip): identity, global admin navigation, account menu.
  //    Level 2 (#top, rebuilt by WeSafety on every render): workspace scope, client selector,
  //    demo "view as" selector, notifications, applications launcher. The original controls
  //    (#clientsel, #who, a.bell, .ecomenu links) are MOVED, never recreated, so the app's
  //    delegated change handlers and business behaviour are untouched.
  // -------------------------------------------------------------------------
  const LANG_NOW = () => {
    try {
      const q = new URLSearchParams(location.search).get('lang');
      if (q === 'en' || q === 'vi') return q;
      return localStorage.getItem('tst-am-lang') || 'en';
    } catch (e) { return 'en'; }
  };
  const L = (en, vi) => (LANG_NOW() === 'vi' ? vi : en);

  const GI = {
    shield: '<path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
    ops: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    registry: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    subs: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.3 6.8 19l1-5.8L3.5 9.2l5.9-.9z"/>',
    rbac: '<path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/><circle cx="12" cy="10" r="2"/><path d="M8.5 16c.6-1.6 2-2.4 3.5-2.4s2.9.8 3.5 2.4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    devices: '<rect x="2" y="5" width="14" height="10" rx="2"/><path d="M6 19h6M9 15v4"/><rect x="18" y="8" width="4" height="9" rx="1"/>',
    out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
    chev: '<path d="M6 9l6 6 6-6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    grid: '<circle cx="5" cy="5" r="1.6"/><circle cx="12" cy="5" r="1.6"/><circle cx="19" cy="5" r="1.6"/><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/><circle cx="5" cy="19" r="1.6"/><circle cx="12" cy="19" r="1.6"/><circle cx="19" cy="19" r="1.6"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
  };
  const gi = (n) => `<svg class="gah-i" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${GI[n]}</svg>`;

  const GAH_CSS = `
:root{--gah-navy:#0B2035;--gah-navy-2:#102D46;--gah-blue:#2563EB;--gah-cyan:#38BDF8;--gah-ease:cubic-bezier(.2,.7,.2,1);--gah-dur:200ms;--gah-r:10px}
.gah-i{flex:none;transition:transform var(--gah-dur) var(--gah-ease)}
#platform-header-strip{position:sticky;top:0;z-index:70;margin:-20px -32px 14px;container-type:inline-size;container-name:gah;
  background:linear-gradient(180deg,var(--gah-navy-2),var(--gah-navy));color:#E8F1F8;border-bottom:1px solid rgba(56,189,248,.18);
  box-shadow:0 1px 0 rgba(255,255,255,.04) inset,0 6px 18px -10px rgba(11,32,53,.55)}
.gah{display:flex;align-items:center;gap:14px;min-height:56px;padding:0 20px;position:relative}
.gah::before{content:"";position:absolute;left:0;right:0;bottom:-1px;height:1px;background:linear-gradient(90deg,transparent,rgba(56,189,248,.55),transparent);opacity:.6;pointer-events:none}
.gah a,.gah button{font:inherit}
.gah-brand{display:flex;align-items:center;gap:10px;min-width:0;flex:none;text-decoration:none;color:#fff}
.gah-mark{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:linear-gradient(135deg,var(--gah-blue),var(--gah-cyan));color:#fff;box-shadow:0 4px 12px -4px rgba(37,99,235,.7)}
.gah-mark .gah-i{width:18px;height:18px}
.gah-bt{display:flex;flex-direction:column;line-height:1.15;min-width:0}
.gah-bt b{font-size:14.5px;font-weight:700;letter-spacing:-.01em;white-space:nowrap}
.gah-bt small{font-size:11px;color:rgba(232,241,248,.62);white-space:nowrap}
.gah-status{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px 0 8px;border-radius:999px;font-size:11.5px;font-weight:600;letter-spacing:.01em;white-space:nowrap;
  color:#BFE9FB;background:rgba(56,189,248,.1);border:1px solid rgba(56,189,248,.28)}
.gah-status::before{content:"";width:6px;height:6px;border-radius:50%;background:#34D399;box-shadow:0 0 0 3px rgba(52,211,153,.18)}
.gah-nav{display:flex;align-items:center;gap:2px;margin-left:auto;min-width:0}
.gah-nav a{position:relative;display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 12px;border-radius:var(--gah-r);color:rgba(232,241,248,.78);text-decoration:none;font-size:13.5px;font-weight:500;white-space:nowrap;
  transition:background-color var(--gah-dur) var(--gah-ease),color var(--gah-dur) var(--gah-ease)}
.gah-nav a:hover{background:rgba(255,255,255,.07);color:#fff}
.gah-nav a:hover .gah-i{transform:translateY(-1px)}
.gah-nav a[aria-current="page"]{color:#fff;background:rgba(56,189,248,.12)}
.gah-nav a[aria-current="page"]::after{content:"";position:absolute;left:12px;right:12px;bottom:-9px;height:2px;border-radius:2px;background:linear-gradient(90deg,var(--gah-blue),var(--gah-cyan))}
.gah-sep{width:1px;height:22px;background:rgba(255,255,255,.14);margin:0 6px;flex:none}
.gah-right{display:flex;align-items:center;gap:6px;flex:none}
.gah-btn{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 12px;border-radius:var(--gah-r);border:1px solid transparent;background:transparent;color:rgba(232,241,248,.85);cursor:pointer;font-size:13.5px;font-weight:500;white-space:nowrap;
  transition:background-color var(--gah-dur) var(--gah-ease),border-color var(--gah-dur) var(--gah-ease),color var(--gah-dur) var(--gah-ease)}
.gah-btn:hover,.gah-btn[aria-expanded="true"]{background:rgba(255,255,255,.08);color:#fff}
.gah-btn[aria-expanded="true"] .gah-chev{transform:rotate(180deg)}
.gah-chev{width:14px;height:14px;opacity:.7}
.gah-signout:hover{background:rgba(248,113,113,.14);border-color:rgba(248,113,113,.35);color:#FECACA}
.gah-acct{padding:0 8px 0 4px;gap:10px;border-color:rgba(255,255,255,.1);background:rgba(255,255,255,.04)}
.gah-av{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--gah-blue),#0EA5E9);box-shadow:0 0 0 2px rgba(56,189,248,.28)}
.gah-who{display:flex;flex-direction:column;align-items:flex-start;line-height:1.15;text-align:left;max-width:150px}
.gah-who b{font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.gah-who small{font-size:10.5px;color:rgba(232,241,248,.6)}
.gah :focus-visible,.gwt :focus-visible,.gah-pop :focus-visible{outline:2px solid var(--gah-cyan);outline-offset:2px}
.gah-menubtn{display:none;width:40px;padding:0;justify-content:center}
.gah-dd{position:relative;display:inline-flex}
.gah-pop{position:absolute;top:calc(100% + 8px);right:0;min-width:240px;max-width:min(92vw,340px);z-index:80;padding:6px;border-radius:12px;background:var(--surface,#fff);color:var(--ink,#172B3A);border:1px solid var(--rule,#E2E8F0);
  box-shadow:0 18px 40px -12px rgba(11,32,53,.35),0 2px 6px rgba(11,32,53,.08);visibility:hidden;opacity:0;transform:translateY(-6px) scale(.985);transform-origin:top right;pointer-events:none;
  transition:opacity var(--gah-dur) var(--gah-ease),transform var(--gah-dur) var(--gah-ease),visibility 0s linear var(--gah-dur)}
.gah-pop.is-open{visibility:visible;opacity:1;transform:none;pointer-events:auto;transition-delay:0s}
.gah-pop.left{right:auto;left:0;transform-origin:top left}
.gah-pop [role=menuitem]{display:flex;align-items:center;gap:10px;width:100%;min-height:40px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:inherit;font-size:13.5px;font-weight:500;text-align:left;text-decoration:none;cursor:pointer;
  transition:background-color var(--gah-dur) var(--gah-ease),color var(--gah-dur) var(--gah-ease)}
.gah-pop [role=menuitem]:hover,.gah-pop [role=menuitem]:focus-visible{background:var(--primary-soft,#E2EBF5);color:var(--primary,#1D4E89)}
.gah-pop [role=menuitem][aria-current="page"]{background:var(--primary-soft,#E2EBF5);color:var(--primary,#1D4E89);font-weight:700}
.gah-pop .gah-danger{color:var(--major,#B3261E)}
.gah-pop .gah-danger:hover,.gah-pop .gah-danger:focus-visible{background:var(--major-soft,#F9E4E2);color:var(--major,#B3261E)}
.gah-pop hr{border:0;border-top:1px solid var(--rule,#E2E8F0);margin:6px 2px}
.gah-pop .gah-ph{padding:10px 10px 8px;display:flex;flex-direction:column;gap:2px;min-width:0}
.gah-pop .gah-ph b{font-size:14px;overflow:hidden;text-overflow:ellipsis}
.gah-pop .gah-ph span{font-size:12px;color:var(--muted,#64748B);overflow:hidden;text-overflow:ellipsis}
.gah-pop .gah-ph em{font-style:normal;align-self:flex-start;margin-top:6px;font-size:11px;font-weight:700;color:var(--primary,#1D4E89);background:var(--primary-soft,#E2EBF5);border-radius:999px;padding:2px 8px}
.gah-pop .gah-sec{padding:6px 10px 2px;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#64748B)}
.gah-pop .gah-only-narrow{display:none}
/* Level 1 responsive (container based, so it follows the space beside the sidebar) */
@container gah (max-width:1180px){.gah-nav{display:none}.gah-menubtn{display:inline-flex}.gah-right{margin-left:auto}.gah-pop .gah-only-narrow{display:flex}.gah-pop .gah-sep-narrow{display:block}}
@container gah (max-width:1180px){.gah-signout .gah-lbl{display:none}.gah-signout{width:38px;padding:0;justify-content:center}}
@container gah (max-width:1240px){.gah-status{display:none}}
@container gah (max-width:1180px){.gah-who{display:none}.gah-acct{padding:0 6px 0 4px}}
@container gah (max-width:640px){.gah{padding:0 12px;gap:8px}.gah-bt small{display:none}.gah-chev.acct{display:none}.gah-signout{display:none}}
@container gah (max-width:380px){.gah-bt b{font-size:13px}}
/* Level 2: workspace toolbar */
#top.gwt-host{display:block;margin-bottom:16px}
.gwt{display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 12px;background:var(--surface,#fff);border:1px solid var(--rule,#E2E8F0);border-radius:14px;box-shadow:0 1px 2px rgba(11,32,53,.04);position:relative;z-index:30}
.gwt-l{display:flex;align-items:center;gap:10px;min-width:0;flex:0 1 auto}
.gwt-c{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 auto;justify-content:center}
.gwt-r{display:flex;align-items:center;gap:8px;flex:none;margin-left:auto}
.gwt .wsscope{display:flex;align-items:center;gap:10px;margin:0;min-width:0;font-size:13px;color:var(--muted,#64748B);flex-wrap:nowrap}
.gwt .wsscope .wsbrand{display:inline-flex;align-items:center;gap:8px;color:var(--primary,#1D4E89);font-weight:700}
.gwt .wsscope .wsbrand svg{width:18px;height:18px}
.gwt .wsscope strong{font-weight:600;font-size:13px;color:var(--ink,#172B3A)!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;padding-left:10px;border-left:1px solid var(--rule,#E2E8F0)}
.gwt .wsscope small{display:block!important;margin:0!important;font-size:11.5px!important;opacity:1!important;color:var(--muted,#64748B);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px}
.gwt-wsi{display:none;width:36px;height:36px;border-radius:10px;place-items:center;background:var(--primary-soft,#E2EBF5);color:var(--primary,#1D4E89);flex:none}
.gwt label.who,.gwt span.who:not(.wsscope){display:inline-flex;align-items:center;gap:0;height:40px;margin:0;min-width:0;border:1px solid var(--rule,#E2E8F0);border-radius:var(--gah-r);background:var(--paper,#F5F8FC);padding:0 4px 0 12px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted,#64748B);white-space:nowrap;
  transition:border-color var(--gah-dur) var(--gah-ease),box-shadow var(--gah-dur) var(--gah-ease),background-color var(--gah-dur) var(--gah-ease)}
.gwt label.who:hover{border-color:var(--rule-strong,#CBD5E1)}
.gwt label.who:focus-within{border-color:var(--primary,#2563EB);box-shadow:0 0 0 3px color-mix(in srgb,var(--primary,#2563EB) 22%,transparent);background:var(--surface,#fff)}
.gwt label.who select{width:auto;min-width:0;max-width:240px;height:36px;border:0;background-color:transparent;box-shadow:none;font-size:13.5px;font-weight:500;letter-spacing:0;text-transform:none;color:var(--ink,#172B3A);padding-left:10px;margin:0;outline:0;text-overflow:ellipsis}
.gwt span.who:not(.wsscope) strong{margin-left:10px;padding-right:10px;text-transform:none;letter-spacing:0;font-size:13.5px;font-weight:600}
.gwt .gwt-demo{display:inline-flex;align-items:center;gap:8px}
.gwt .gwt-demo label.who{border-style:dashed;border-color:#D9A441;background:color-mix(in srgb,#F5B93B 9%,var(--surface,#fff))}
.gwt .gwt-demo label.who:focus-within{border-color:#B7791F;box-shadow:0 0 0 3px rgba(217,164,65,.28)}
.gwt-ic{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;min-width:40px;padding:0 10px;border-radius:var(--gah-r);border:1px solid var(--rule,#E2E8F0);background:var(--surface,#fff);color:var(--ink,#172B3A);font-size:13.5px;font-weight:500;text-decoration:none;cursor:pointer;
  transition:background-color var(--gah-dur) var(--gah-ease),border-color var(--gah-dur) var(--gah-ease),color var(--gah-dur) var(--gah-ease)}
.gwt-ic:hover,.gwt-ic[aria-expanded="true"]{background:var(--primary-soft,#E2EBF5);border-color:color-mix(in srgb,var(--primary,#2563EB) 35%,var(--rule,#E2E8F0));color:var(--primary,#1D4E89)}
.gwt-ic:hover .gah-i{transform:scale(1.06)}
.gwt a.bell{margin:0}
.gwt a.bell .dot{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;line-height:18px;padding:0 5px;text-align:center;font-size:10.5px;font-weight:700;border-radius:999px;background:var(--major,#B3261E);color:#fff;box-shadow:0 0 0 2px var(--surface,#fff)}
.gwt .gwt-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.gwt .gwt-apps-pop{min-width:260px}
.gwt .gwt-apps-pop .gah-sec{padding-top:8px}
.gwt .gwt-apps-pop a[role=menuitem]{min-height:40px}
.gwt .gwt-apps-pop .gah-ext{margin-left:auto;opacity:.55}
.gwt-toggle{display:none}
.gwt-fields{display:contents}
@media (max-width:1180px){.gwt .wsscope small{display:none!important}.gwt .wsscope strong{max-width:120px}}
@media (max-width:1000px){.gwt{gap:8px;padding:8px}.gwt-l .wsscope strong,.gwt-l .wsscope small{display:none!important}.gwt-l .wsscope .wsbrand b{display:none}.gwt label.who select{max-width:150px}.gwt-ic .gwt-lbl{display:none}.gwt-ic{width:40px;padding:0}.gwt-c{justify-content:flex-start}}
@media (max-width:900px){#platform-header-strip{margin:-16px -16px 12px}.gwt label.who select{max-width:170px}}
@media (max-width:720px){
  .gwt{flex-wrap:wrap}.gwt-l{flex:1 1 auto}.gwt-l .wsscope .wsbrand b{display:inline}.gwt-l .wsscope strong{display:inline-block!important;max-width:120px}
  .gwt-r{margin-left:0}
  .gwt .gah-dd{position:static}.gwt .gwt-apps-pop{left:0;right:0;top:calc(100% + 6px);max-width:none;min-width:0;transform-origin:top center}
  .gwt-toggle{display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 12px;border-radius:var(--gah-r);border:1px solid var(--rule,#E2E8F0);background:var(--surface,#fff);color:var(--ink,#172B3A);font:inherit;font-size:13.5px;font-weight:500;cursor:pointer}
  .gwt-toggle[aria-expanded="true"] .gah-chev{transform:rotate(180deg)}
  .gwt-c{order:5;flex:1 1 100%;flex-direction:column;align-items:stretch;display:none;padding-top:8px;border-top:1px solid var(--rule,#E2E8F0);gap:8px}
  .gwt.is-expanded .gwt-c{display:flex}
  .gwt-c label.who,.gwt-c span.who:not(.wsscope),.gwt .gwt-demo{width:100%}
  .gwt .gwt-demo{display:flex}.gwt .gwt-demo label.who{flex:1 1 auto}
  .gwt-c label.who{height:auto;min-height:56px;flex-direction:column;align-items:stretch;justify-content:center;padding:6px 10px 2px;gap:0}
  .gwt-c label.who select{max-width:none;width:100%;height:32px;padding-left:0;flex:none}
}
@media (prefers-reduced-motion:reduce){.gah *,.gwt *,.gah-pop{transition:none!important;animation:none!important}}
@media print{#platform-header-strip{display:none!important}}
`;

  function injectHeaderCss() {
    if (document.getElementById('gah-css')) return;
    const st = document.createElement('style');
    st.id = 'gah-css';
    st.textContent = GAH_CSS;
    document.head.appendChild(st);
  }

  const NAV_ITEMS = () => [
    { id: 'ops', href: '/orders', icon: 'ops', label: L('TST Operations', 'Vận hành TST'), title: L('Orders, students, courses, payouts and other TST operations (existing TST admin pages)', 'Đơn hàng, học viên, khoá học, chi trả và các nghiệp vụ TST khác'), external: true },
    { id: 'registry', href: '#/apps-registry', icon: 'registry', label: L('App Registry', 'Danh mục ứng dụng'), title: L('Application Registry', 'Danh mục ứng dụng') },
    { id: 'subs', href: '#/subscriptions', icon: 'subs', label: L('Subscriptions', 'Gói dịch vụ'), title: L('Subscription Management', 'Quản lý gói dịch vụ') },
    { id: 'rbac', href: '#/users-management', icon: 'rbac', label: L('Roles & RBAC', 'Vai trò & RBAC'), title: L('Role matrix', 'Ma trận phân quyền') }
  ];
  const navCurrent = (it) => !it.external && location.hash.indexOf(it.href) === 0;

  function initials(name, email) {
    const src = (name || email || '?').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function enhanceWeSafetyHeader() {
    const topBar = document.getElementById('top');
    if (!topBar) return;
    injectHeaderCss();
    const existing = document.getElementById('platform-header-strip');
    if (existing) { refreshHeaderState(); return; }

    const nav = NAV_ITEMS();
    const strip = document.createElement('div');
    strip.id = 'platform-header-strip';
    strip.setAttribute('role', 'banner');
    const navLink = (it, role) => `<a ${role ? 'role="menuitem"' : ''} data-gah-nav="${it.id}" href="${it.href}" title="${esc(it.title)}">${gi(it.icon)}<span>${esc(it.label)}</span></a>`;
    const ini = initials(currentUser.name, currentUser.email);
    const roleLbl = L('Global Super Admin', 'Super Admin toàn cục');
    strip.innerHTML = `
      <div class="gah">
        <div class="gah-dd" data-gah-dd>
          <button type="button" class="gah-btn gah-menubtn" data-dd aria-haspopup="menu" aria-expanded="false" aria-controls="gah-navmenu" aria-label="${esc(L('Administration menu', 'Menu quản trị'))}">${gi('menu')}</button>
          <div class="gah-pop left" id="gah-navmenu" role="menu" aria-label="${esc(L('Administration', 'Quản trị'))}">
            <div class="gah-sec">${esc(L('Platform administration', 'Quản trị nền tảng'))}</div>
            ${nav.map((it) => navLink(it, true)).join('')}
          </div>
        </div>
        <a class="gah-brand" href="#/apps" aria-label="TST + WeSafety Central Platform">
          <span class="gah-mark">${gi('shield')}</span>
          <span class="gah-bt"><b>TST + WeSafety</b><small>${esc(L('Central Platform', 'Nền tảng trung tâm'))}</small></span>
        </a>
        <span class="gah-status" title="${esc(L('Verified by the server session', 'Đã được máy chủ xác minh'))}">${esc(roleLbl)}</span>
        <nav class="gah-nav" aria-label="${esc(L('Platform administration', 'Quản trị nền tảng'))}">${nav.map((it) => navLink(it, false)).join('')}</nav>
        <div class="gah-right">
          <span class="gah-sep" aria-hidden="true"></span>
          <div class="gah-dd" data-gah-dd>
            <button type="button" class="gah-btn gah-acct" data-dd aria-haspopup="menu" aria-expanded="false" aria-controls="gah-acctmenu" aria-label="${esc(L('Account menu', 'Menu tài khoản'))}: ${esc(currentUser.name)}">
              <span class="gah-av" aria-hidden="true">${esc(ini)}</span>
              <span class="gah-who"><b>${esc(currentUser.name || currentUser.email)}</b><small>Super Admin</small></span>
              <svg class="gah-i gah-chev acct" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GI.chev}</svg>
            </button>
            <div class="gah-pop" id="gah-acctmenu" role="menu" aria-label="${esc(L('Account', 'Tài khoản'))}">
              <div class="gah-ph"><b>${esc(currentUser.name)}</b><span>${esc(currentUser.email)}</span><em>${esc(roleLbl)}</em></div>
              <hr>
              <a role="menuitem" href="/admin/profile">${gi('user')}<span>${esc(L('My Profile', 'Hồ sơ của tôi'))}</span></a>
              <a role="menuitem" href="/admin/profile#contact">${gi('gear')}<span>${esc(L('Profile Settings', 'Cài đặt hồ sơ'))}</span></a>
              <a role="menuitem" href="/admin/profile#security">${gi('lock')}<span>${esc(L('Account Security', 'Bảo mật tài khoản'))}</span></a>
              <a role="menuitem" href="/admin/profile#security">${gi('devices')}<span>${esc(L('Active Sessions', 'Phiên đang hoạt động'))}</span></a>
              <hr>
              <a role="menuitem" href="/settings">${gi('gear')}<span>${esc(L('Website settings', 'Cài đặt website'))}</span></a>
              <hr>
              <button type="button" role="menuitem" class="gah-danger" data-gah-signout>${gi('out')}<span>${esc(L('Sign Out', 'Đăng xuất'))}</span></button>
            </div>
          </div>
          <button type="button" class="gah-btn gah-signout" data-gah-signout title="${esc(L('Sign out of the platform', 'Đăng xuất khỏi nền tảng'))}" aria-label="${esc(L('Sign Out', 'Đăng xuất'))}">${gi('out')}<span class="gah-lbl">${esc(L('Sign Out', 'Đăng xuất'))}</span></button>
        </div>
      </div>`;
    const host = topBar.parentNode;
    host.insertBefore(strip, topBar);
    refreshHeaderState();
    decorateWorkspaceToolbar();
  }

  function refreshHeaderState() {
    document.querySelectorAll('[data-gah-nav]').forEach((a) => {
      const it = NAV_ITEMS().find((n) => n.id === a.getAttribute('data-gah-nav'));
      if (it && navCurrent(it)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  // ---- Level 2: restructure the WeSafety #top into the workspace toolbar -----------------------
  function decorateWorkspaceToolbar() {
    const t = document.getElementById('top');
    if (!t || !document.getElementById('platform-header-strip')) return;
    if (t.querySelector(':scope > .gwt')) return; // already decorated for this render
    injectHeaderCss();

    const scope = t.querySelector('.wsscope');
    const clientSel = t.querySelector('#clientsel');
    const clientField = clientSel ? clientSel.closest('label') : null;
    const clientStatic = !clientField ? [...t.querySelectorAll(':scope > .who:not(.wsscope)')].find((n) => !n.querySelector('#who') && !/Signed in/.test(n.textContent)) : null;
    const whoSel = t.querySelector('#who');
    const whoField = whoSel ? whoSel.closest('label') : [...t.querySelectorAll(':scope > .who:not(.wsscope)')].find((n) => /Signed in/.test(n.textContent));
    const bell = t.querySelector('a.bell');
    const eco = t.querySelector('details.ecomenu');

    const root = document.createElement('div');
    root.className = 'gwt';
    root.setAttribute('role', 'toolbar');
    root.setAttribute('aria-label', L('Workspace controls', 'Điều khiển không gian làm việc'));
    const left = document.createElement('div'); left.className = 'gwt-l';
    const center = document.createElement('div'); center.className = 'gwt-c';
    const right = document.createElement('div'); right.className = 'gwt-r';

    if (scope) left.appendChild(scope);
    else left.innerHTML = `<span class="wsscope"><span class="wsbrand">${gi('shield')}<b>WeSafety</b></span></span>`;

    // Field labels: keep the original text node (the app's translator relies on it) but make it a styled caption.
    if (clientField) center.appendChild(clientField);
    else if (clientStatic) center.appendChild(clientStatic);
    if (whoField) {
      const demo = document.createElement('span');
      demo.className = 'gwt-demo';
      if (whoSel) whoField.setAttribute('title', L('Development / testing feature: view the app as another user. Not a production workspace control.', 'Tính năng phát triển/kiểm thử: xem ứng dụng dưới vai trò người dùng khác. Không phải điều khiển sản xuất.'));
      demo.appendChild(whoField);
      center.appendChild(demo);
    }

    // Mobile disclosure for the selectors
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'gwt-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', L('Workspace filters', 'Bộ lọc không gian'));
    toggle.innerHTML = `${gi('sliders')}<span>${esc(L('Filters', 'Bộ lọc'))}</span><svg class="gah-i gah-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GI.chev}</svg>`;
    toggle.setAttribute('data-gwt-toggle', '');
    if (center.children.length) right.appendChild(toggle);

    // Notifications: same link, same aria-label (carries the unread count), refined icon + badge
    if (bell) {
      const n = (bell.querySelector('.dot') || {}).textContent || '';
      const al = bell.getAttribute('aria-label') || L('Notifications', 'Thông báo');
      bell.className = 'gwt-ic bell';
      bell.setAttribute('title', L('Notifications', 'Thông báo'));
      bell.innerHTML = `${gi('bell')}<span class="gwt-sr">${esc(al)}</span>${n ? `<span class="dot" aria-hidden="true">${esc(n)}</span>` : ''}`;
      right.appendChild(bell);
    }

    // Applications launcher: the existing ecosystem links, plus the Apps & Services destination
    {
      const links = eco ? [...eco.querySelectorAll('a')] : [];
      const dd = document.createElement('div');
      dd.className = 'gah-dd';
      dd.setAttribute('data-gah-dd', '');
      dd.innerHTML = `<button type="button" class="gwt-ic" data-dd aria-haspopup="menu" aria-expanded="false" aria-controls="gwt-appsmenu" title="${esc(L('Applications', 'Ứng dụng'))}" aria-label="${esc(L('Applications', 'Ứng dụng'))}">${gi('grid')}<span class="gwt-lbl">${esc(L('Apps', 'Ứng dụng'))}</span></button>
        <div class="gah-pop gwt-apps-pop" id="gwt-appsmenu" role="menu" aria-label="${esc(L('Applications', 'Ứng dụng'))}">
          <a role="menuitem" href="#/apps">${gi('registry')}<span>${esc(L('Apps & Services', 'Ứng dụng & dịch vụ'))}</span></a>
          ${links.length ? `<hr><div class="gah-sec">${esc(L('TST ecosystem', 'Hệ sinh thái TST'))}</div>` : ''}
        </div>`;
      const pop = dd.querySelector('.gah-pop');
      links.forEach((a) => {
        a.setAttribute('role', 'menuitem');
        a.insertAdjacentHTML('beforeend', `<span class="gah-ext" aria-hidden="true">${gi('ext')}</span>`);
        pop.appendChild(a);
      });
      right.appendChild(dd);
    }

    root.append(left, center, right);
    t.className = 'top gwt-host';
    t.replaceChildren(root);
  }

  // ---- delegated behaviour: menus, keyboard, mobile toggle (bound once) ------------------------
  function closeMenus(except) {
    document.querySelectorAll('.gah-pop.is-open').forEach((p) => {
      if (except && p === except) return;
      p.classList.remove('is-open');
      const b = p.parentNode && p.parentNode.querySelector('[data-dd]');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  function openMenu(btn, focusFirst) {
    const dd = btn.closest('[data-gah-dd]');
    const pop = dd && dd.querySelector('.gah-pop');
    if (!pop) return;
    closeMenus(pop);
    pop.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
    if (focusFirst) { const first = pop.querySelector('[role=menuitem]'); if (first) first.focus(); }
  }
  function bindHeaderBehaviour() {
    if (window.__gahBound) return;
    window.__gahBound = true;
    document.addEventListener('click', (e) => {
      const so = e.target.closest && e.target.closest('[data-gah-signout]');
      if (so) { closeMenus(); window.platformSignOut(); return; }
      const tg = e.target.closest && e.target.closest('[data-gwt-toggle]');
      if (tg) {
        const root = tg.closest('.gwt');
        const on = !root.classList.contains('is-expanded');
        root.classList.toggle('is-expanded', on);
        tg.setAttribute('aria-expanded', on ? 'true' : 'false');
        return;
      }
      const btn = e.target.closest && e.target.closest('[data-dd]');
      if (btn) {
        const pop = btn.closest('[data-gah-dd]').querySelector('.gah-pop');
        if (pop.classList.contains('is-open')) closeMenus(); else openMenu(btn, e.detail === 0);
        return;
      }
      if (e.target.closest && e.target.closest('.gah-pop [role=menuitem]')) { closeMenus(); return; }
      if (!(e.target.closest && e.target.closest('.gah-pop'))) closeMenus();
    });
    document.addEventListener('keydown', (e) => {
      const dd = e.target.closest && e.target.closest('[data-gah-dd]');
      if (e.key === 'Escape') {
        const open = document.querySelector('.gah-pop.is-open');
        if (open) { const b = open.parentNode.querySelector('[data-dd]'); closeMenus(); if (b) b.focus(); e.stopPropagation(); }
        return;
      }
      if (!dd) return;
      const pop = dd.querySelector('.gah-pop');
      const btn = dd.querySelector('[data-dd]');
      if (e.target === btn && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); openMenu(btn, true); return; }
      if (pop.contains(e.target)) {
        const items = [...pop.querySelectorAll('[role=menuitem]')].filter((n) => n.offsetParent !== null);
        const i = items.indexOf(document.activeElement);
        let n = -1;
        if (e.key === 'ArrowDown') n = (i + 1) % items.length;
        else if (e.key === 'ArrowUp') n = (i - 1 + items.length) % items.length;
        else if (e.key === 'Home') n = 0;
        else if (e.key === 'End') n = items.length - 1;
        else if (e.key === 'Tab') { closeMenus(); return; }
        if (n >= 0) { e.preventDefault(); items[n].focus(); }
      }
    }, true);
    window.addEventListener('hashchange', refreshHeaderState);
    // WeSafety rebuilds #top on every render; restructure it again as soon as it does.
    const top = document.getElementById('top');
    if (top && 'MutationObserver' in window) {
      new MutationObserver(() => { if (identityVerified && !top.querySelector(':scope > .gwt')) decorateWorkspaceToolbar(); })
        .observe(top, { childList: true });
    }
  }

  function readCookie(name) {
    const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  // Revokes the session ON THE SERVER (needs the CSRF token). If the server does not confirm,
  // the user is told: we never pretend to be signed out while the session is still live.
  window.platformSignOut = async function () {
    let revoked = false;
    try {
      const res = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-CSRF-Token': readCookie('tst_csrf'), Accept: 'application/json' }
      });
      revoked = res.ok || res.status === 401; // 401 = already gone
    } catch (e) { /* network error: not confirmed */ }
    if (!revoked) {
      toast('Sign-out failed: the server did not end your session. Please try again.');
      return;
    }
    clearLegacyClientSessions();
    window.location.replace('/login');
  };

  // -------------------------------------------------------------------------
  // 5. Lifecycle
  // -------------------------------------------------------------------------
  // Any 401 from the API (expired / revoked / tampered session) ends the visit immediately.
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const res = await nativeFetch(input, init);
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const p = url.replace(location.origin, '');
      if (res.status === 401 && p.indexOf('/api/') === 0 && p.indexOf('/api/auth/login') !== 0 && p.indexOf('/api/auth/admin-login') !== 0) goToLogin();
    } catch (e) { /* ignore */ }
    return res;
  };

  function loadKpiModule() {
    return new Promise((resolve) => {
      if (window.__tstKpiModuleLoaded) return resolve();
      const el = document.createElement('script');
      el.src = '/tst-kpi-module.js';
      el.onload = () => resolve();
      el.onerror = () => { console.warn('TST KPI module could not be loaded.'); resolve(); };
      document.head.appendChild(el);
    });
  }

  function initBridge() {
    // NB: the React portal's local display copy of the session is left alone: this bridge never reads it
    // (identity comes from /api/auth/me), and wiping it would lock the Super Admin out of the TST operations pages.
    syncWeSafetyIdentity();
    registerPlatformApps();
    enhanceWeSafetyHeader();
    bindHeaderBehaviour();
    try { render(); } catch (e) { console.error(e); }
  }

  async function boot() {
    const user = await verifyServerSession();
    if (!user) return; // already redirecting
    await loadKpiModule();
    initBridge();
    hidePage(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // Re-prove the session whenever the page returns (back/forward cache, tab refocus) and every minute.
  window.addEventListener('pageshow', (e) => { if (e.persisted) { hidePage(true); verifyServerSession().then((u) => u && hidePage(false)); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) verifyServerSession(); });
  setInterval(() => { verifyServerSession(); }, 60000);
  window.addEventListener('hashchange', () => { if (identityVerified) setTimeout(enhanceWeSafetyHeader, 10); });
})();
