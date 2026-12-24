/**
 * Stage 1.3.5 browser check (Microsoft Edge via playwright-core, real UI through the local gateway):
 *   - every active portal (Admin, Affiliate, Sales Agent, Learner): sign in without "remember me", reload,
 *     open the portal in a NEW TAB (the session must be restored from the API, not bounce to /login),
 *     sign out from the portal's own menu (then the portal URL goes to /login and the API says 401);
 *   - the Super Admin: signed in, a Super Admin page opened in a new tab is restored too;
 *   - direct URLs without signing in (React portals, the Super Admin pages, the gateway's gated pages);
 *   - a stale cookie pair (session already ended) fails closed;
 *   - cross-portal: an Affiliate's session opening /admin/dashboard in a new tab lands on its own home;
 *   - while a portal is open: an expired session ends on focus; a revoked application shows the no-access
 *     screen; a sign-out the server can't confirm warns and doesn't come back in a new tab;
 *   - no JavaScript errors.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-portal-integration-browser.cjs
 *
 * Temporary fixture accounts (security-fixtures.php portals + one learner sign-up) are removed afterwards.
 * Test database only. Writes docs/architecture/phase-1-3-5-browser-results.json.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* next */ }
}
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const ROOT = path.resolve(__dirname, '..');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const BOOT = `<?php require ${JSON.stringify(path.join(ROOT, 'apps', 'platform', 'api', 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
const php = (code) => execFileSync(PHP, [], { input: `${BOOT} ${code}`, encoding: 'utf8', env: process.env });
const sql = (statement, params = []) => php(`DB::query(${JSON.stringify(statement)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true));`);

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
}
const visible = (locator, timeout = 20000) => locator.first().waitFor({ timeout }).then(() => true, () => false);
const pathOf = (page) => new URL(page.url()).pathname;
const settle = (page, ms = 5000) => page.waitForLoadState('networkidle').catch(() => {}).then(() => page.waitForTimeout(ms));

async function apiCall(method, p, { cookie, csrf, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (csrf) headers['X-CSRF-Token'] = csrf;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = r.headers.getSetCookie();
  const get = (n) => (set.find((c) => c.startsWith(n + '=')) || '').split(';')[0].slice(n.length + 1);
  let json = null;
  try { json = await r.json(); } catch { /* not json */ }
  return { status: r.status, json, token: get('tst_session'), csrf: get('tst_csrf') };
}

async function signIn(context, email, password, home) {
  const p = await context.newPage();
  await p.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500); // hydration
  await p.fill('#login-email', email);
  await p.fill('#login-password', password);
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => u.pathname.startsWith(home), { timeout: 30000 });
  return p;
}

/** Opens the portal's account menu and chooses "Sign out". */
async function uiSignOut(page) {
  const triggers = page.locator('button[aria-haspopup="menu"]:visible');
  const n = await triggers.count();
  for (let i = n - 1; i >= 0; i--) {
    await triggers.nth(i).click().catch(() => {});
    const item = page.getByRole('menuitem', { name: 'Sign out' });
    if (await visible(item, 1500)) {
      await item.first().click();
      return true;
    }
    await page.keyboard.press('Escape').catch(() => {});
  }
  return false;
}

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage 1.3.5 portal-integration browser check against ${BASE}`);
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
  sql("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
  const A = fx.accounts, PW = fx.password;
  const learnerPw = 'P135-' + crypto.randomBytes(9).toString('base64url') + 'aA1!';
  A.learner = `learner_${crypto.randomBytes(3).toString('hex')}@sec-test.invalid`;
  await apiCall('POST', '/api/auth/register', { body: { firstName: 'Sec', lastName: 'Learner', email: A.learner, phone: '+923001234567', password: learnerPw } });
  const pwOf = (k) => (k === 'learner' ? learnerPw : PW);
  const sa = await apiCall('POST', '/api/auth/login', { body: { email: A.sa, password: PW, entry: 'common' } });
  const saCookie = `tst_session=${sa.token}; tst_csrf=${sa.csrf}`;
  const setApp = (email, app, access) => {
    const uuid = JSON.parse(php(`echo json_encode(DB::first('SELECT uuid FROM users WHERE email = ?', [${JSON.stringify(email)}]));`)).uuid;
    return apiCall('PUT', `/api/users/${uuid}/applications/${app}`, { cookie: saCookie, csrf: sa.csrf, body: { access, confirm: true } });
  };

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  // Uncaught errors, and errors React's boundaries catch (logged to the console), both count.
  const watch = (ctx) => ctx.on('page', (p) => {
    p.on('pageerror', (e) => errors.push(`${p.url()}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && /TypeError|ReferenceError|Application Error|Error in route match|Uncaught/.test(m.text())) errors.push(`${p.url()}: ${m.text().slice(0, 200)}`); });
  });
  try {
    const PORTALS = [
      ['admin', '/admin/dashboard'], ['affiliate', '/affiliate/dashboard'], ['agent', '/sales-agent/dashboard'], ['learner', '/student/dashboard'],
    ];
    console.log('\nEvery active portal: sign-in, reload, new tab, sign-out');
    for (const [k, home] of PORTALS) {
      const ctx = await browser.newContext();
      watch(ctx);
      const p = await signIn(ctx, A[k], pwOf(k), home);
      await settle(p, 2500);
      const landed = pathOf(p);
      await p.reload({ waitUntil: 'networkidle' });
      await settle(p, 2500);
      const afterReload = pathOf(p);
      const tab = await ctx.newPage();
      await tab.goto(BASE + home, { waitUntil: 'networkidle' });
      await settle(tab, 4000);
      const inTab = pathOf(tab);
      const shown = await visible(tab.locator('main, [role="main"]'), 5000);
      check(`${k}: signs in to ${home}, stays after a reload, and a NEW TAB opens the portal (restored from the API session)`,
        landed.startsWith(home) && afterReload.startsWith(home) && inTab.startsWith(home) && shown, `${landed} | ${afterReload} | ${inTab}`);
      await tab.close();
      const clicked = await uiSignOut(p);
      await p.waitForURL((u) => u.pathname === '/login', { timeout: 15000 }).catch(() => {});
      await settle(p, 1500);
      const atLogin = pathOf(p);
      const cookies = (await ctx.cookies()).map((c) => c.name);
      const me = await p.request.get(BASE + '/api/auth/me');
      const back = await ctx.newPage();
      await back.goto(BASE + home, { waitUntil: 'networkidle' });
      await settle(back, 3000);
      check(`${k}: Sign out from the portal menu -> /login, both cookies gone, /api/auth/me 401, the portal URL then goes to /login`,
        clicked && atLogin === '/login' && !cookies.includes('tst_session') && !cookies.includes('tst_csrf') && me.status() === 401 && pathOf(back) === '/login',
        `menu ${clicked}, ${atLogin}, cookies [${cookies}], me ${me.status()}, then ${pathOf(back)}`);
      await ctx.close();
    }

    console.log('\nSuper Admin');
    {
      const ctx = await browser.newContext();
      watch(ctx);
      const p = await signIn(ctx, A.sa, PW, '/dashboard');
      await settle(p, 2000);
      const shell = await p.content();
      const tab = await ctx.newPage();
      await tab.goto(BASE + '/audit-logs', { waitUntil: 'networkidle' });
      await settle(tab, 4000);
      check('Super Admin: signs in to the WeSafety shell (/dashboard); a Super Admin page in a new tab is restored, not sent to sign-in',
        pathOf(p) === '/dashboard' && shell.includes('wesafety-platform-integrated.js') && pathOf(tab) === '/audit-logs', `${pathOf(p)} | ${pathOf(tab)}`);
      await ctx.close();
    }

    console.log('\nDirect URLs without signing in');
    {
      const ctx = await browser.newContext();
      watch(ctx);
      const p = await ctx.newPage();
      const bad = [];
      for (const url of ['/admin/dashboard', '/affiliate/dashboard', '/sales-agent/dashboard', '/student/dashboard', '/audit-logs', '/admin/team', '/dashboard', '/kpi', '/iso/', '/v42/index.html', '/customers/', '/learner/', '/customer-plans/hse-2026-source.json']) {
        await p.goto(BASE + url, { waitUntil: 'networkidle' });
        await settle(p, 1500);
        if (pathOf(p) !== '/login') bad.push(`${url} -> ${pathOf(p)}`);
      }
      check('13 portal, Super Admin and gated URLs without a session all end on /login (no portal content)', bad.length === 0, bad.join('; '));
      await ctx.addCookies([
        { name: 'tst_session', value: crypto.randomBytes(32).toString('hex'), url: BASE },
        { name: 'tst_csrf', value: crypto.randomBytes(32).toString('hex'), url: BASE },
      ]);
      await p.goto(BASE + '/affiliate/dashboard', { waitUntil: 'networkidle' });
      await settle(p, 3000);
      const left = (await ctx.cookies()).map((c) => c.name);
      check('a stale cookie pair (session already ended): the restore asks once, gets 401, goes to /login and the cookies are cleared',
        pathOf(p) === '/login' && !left.includes('tst_session') && !left.includes('tst_csrf'), `${pathOf(p)} [${left}]`);
      await ctx.close();
    }

    console.log('\nCross-portal (a session restored in a new tab opens only its own portal)');
    for (const [k, home, wrong] of [
      ['affiliate', '/affiliate/dashboard', ['/admin/dashboard', '/sales-agent/dashboard', '/student/dashboard', '/audit-logs']],
      ['agent', '/sales-agent/dashboard', ['/affiliate/dashboard', '/admin/team']],
      ['learner', '/student/dashboard', ['/admin/dashboard', '/sales-agent/leads']],
      ['admin', '/admin/dashboard', ['/student/dashboard', '/affiliate/dashboard', '/audit-logs']],
    ]) {
      const ctx = await browser.newContext();
      watch(ctx);
      await signIn(ctx, A[k], pwOf(k), home);
      const bad = [];
      for (const url of wrong) {
        const before = errors.length;
        const tab = await ctx.newPage();
        await tab.goto(BASE + url);
        const toast = await visible(tab.getByText("You don't have access to that page."), 15000);
        await settle(tab, 1000);
        if (!pathOf(tab).startsWith(home) || !toast || errors.length > before) bad.push(`${url} -> ${pathOf(tab)} toast ${toast}${errors.length > before ? ' ERROR' : ''}`);
        await tab.close();
      }
      check(`${k}: ${wrong.join(', ')} opened in a new tab -> restored as ${k}, back on ${home} with "You don't have access to that page.", no error`, bad.length === 0, bad.join('; '));
      await ctx.close();
    }

    console.log('\nWhile a portal is open: expiry, revoked application');
    {
      const ctxA = await browser.newContext();
      const ctxL = await browser.newContext();
      watch(ctxA); watch(ctxL);
      const pa = await signIn(ctxA, A.affiliate, PW, '/affiliate/dashboard');
      const pl = await signIn(ctxL, A.learner, learnerPw, '/student/dashboard');
      await pa.waitForTimeout(16000); // the focus refresh runs at most every 15 seconds
      sql("UPDATE user_sessions SET expires_at = '2000-01-01 00:00:00' WHERE user_id = (SELECT id FROM users WHERE email = ?) AND revoked_at IS NULL", [A.affiliate]);
      const rv = await setApp(A.learner, 'learner', 'revoke');
      await pa.evaluate(() => window.dispatchEvent(new Event('focus')));
      await pl.evaluate(() => window.dispatchEvent(new Event('focus')));
      await pa.waitForURL((u) => u.pathname === '/login', { timeout: 10000 }).catch(() => {});
      const ended = await visible(pa.getByText('Your session has ended. Please sign in again.'), 8000);
      check('Affiliate: the session expires while the portal is open -> on focus, /login with "Your session has ended" (it used to stay signed in)',
        pathOf(pa) === '/login' && ended, `${pathOf(pa)} toast ${ended}`);
      const noAccess = await visible(pl.getByText("You don't have access to this application"), 10000);
      check('Learner: access to the Learner application revoked while open -> the no-access screen on focus', rv.status === 200 && noAccess, `revoke ${rv.status}, screen ${noAccess}`);
      await setApp(A.learner, 'learner', 'default');
      await ctxA.close(); await ctxL.close();
    }

    console.log('\nSign-out the server cannot confirm');
    {
      const ctx = await browser.newContext();
      watch(ctx);
      const p = await signIn(ctx, A.agent, PW, '/sales-agent/dashboard');
      await settle(p, 2000);
      await ctx.route('**/api/auth/logout', (route) => route.abort('connectionrefused'));
      const clicked = await uiSignOut(p);
      await p.waitForURL((u) => u.pathname === '/login', { timeout: 15000 }).catch(() => {});
      const warned = await visible(p.getByText("You're signed out on this device, but the server couldn't confirm it."), 10000);
      const names = (await ctx.cookies()).map((c) => c.name);
      const tab = await ctx.newPage();
      await tab.goto(BASE + '/sales-agent/dashboard', { waitUntil: 'networkidle' });
      await settle(tab, 3000);
      check('Sales Agent: sign-out while the API is unreachable -> /login with a warning; the CSRF cookie is removed so a new tab does NOT restore the session',
        clicked && pathOf(p) === '/login' && warned && !names.includes('tst_csrf') && pathOf(tab) === '/login', `menu ${clicked}, ${pathOf(p)}, warned ${warned}, cookies [${names}], tab ${pathOf(tab)}`);
      sql('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = (SELECT id FROM users WHERE email = ?) AND revoked_at IS NULL', [A.agent]);
      await ctx.close();
    }

    check('no JavaScript errors on any page', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check('browser check ran to completion', false, e.stack || e.message);
  } finally {
    await browser.close().catch(() => {});
    try { await setApp(A.learner, 'learner', 'default'); } catch { /* fine */ }
    execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' });
    const out = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-5-browser-results.json');
    fs.writeFileSync(out, JSON.stringify({ suite: 'Stage 1.3.5 portal integration (browser)', base: BASE, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
    console.log(`\n${pass} passed, ${fail} failed. Results: ${path.relative(ROOT, out)}`);
    process.exit(fail ? 1 : 0);
  }
})();
