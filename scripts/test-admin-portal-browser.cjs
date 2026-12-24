/**
 * Phase 1.3.1 browser check of the real React UI through the local proxy (Microsoft Edge via
 * playwright-core; nothing mocked). Every role signs in on the shared /login form:
 *   - lands in its own portal;
 *   - Admin-portal roles (Admin, Support, Finance, Marketing) see only their permitted sidebar sections;
 *   - opening a module outside the role's permissions shows the access-denied panel;
 *   - no JavaScript errors.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-admin-portal-browser.cjs
 *
 * Uses the same temporary fixture accounts as scripts/test-auth-phase131.cjs (removed afterwards).
 * Writes docs/architecture/phase-1-3-1-browser-results.json.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* next */ }
}
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const ROOT = path.resolve(__dirname, '..');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const DENIED = "You don't have access to this page";

const SECTIONS = ['Management', 'Partners', 'Financial', 'Loyalty', 'Analytics', 'Communication', 'System'];
const ROLES = {
  admin: { sections: SECTIONS, allowed: '/admin/students', forbidden: null },
  support: { sections: ['Management', 'Communication', 'System'], allowed: '/admin/students', forbidden: '/admin/payouts' },
  finance: { sections: ['Management', 'Financial', 'Analytics', 'Communication', 'System'], allowed: '/admin/payouts', forbidden: '/admin/students' },
  marketing: { sections: ['Partners', 'Analytics', 'Communication', 'System'], allowed: '/admin/affiliates', forbidden: '/admin/orders' },
};

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
}

async function signIn(browser, email, password) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('button[type="submit"]');
  return { context, page, errors };
}

// textContent (not innerText): the section labels are upper-cased by CSS.
const sidebarSections = async (page) => {
  const texts = await page.$$eval('nav[aria-label="Main Navigation Menu"] button, nav[aria-label="Main Navigation Menu"] [aria-controls]',
    (els) => els.map((e) => (e.textContent || '').trim().toLowerCase()).filter(Boolean));
  return SECTIONS.filter((s) => texts.includes(s.toLowerCase()));
};

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Phase 1.3.1 browser check against ${BASE}`);
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const [key, spec] of Object.entries(ROLES)) {
      const { context, page, errors } = await signIn(browser, fx.accounts[key], fx.password);
      try {
        await page.waitForURL(/\/admin\/dashboard/, { timeout: 20000 });
        await page.waitForSelector('nav[aria-label="Main Navigation Menu"]', { timeout: 20000 });
        await page.waitForTimeout(800); // permission-filtered sidebar settles after mount
        check(`${key}: /login lands on /admin/dashboard`, /\/admin\/dashboard/.test(page.url()), page.url());
        const shown = await sidebarSections(page);
        check(`${key}: sidebar shows exactly ${spec.sections.join(', ')}`, JSON.stringify(shown) === JSON.stringify(spec.sections), JSON.stringify(shown));
        check(`${key}: dashboard renders without the access-denied panel`, !(await page.getByText(DENIED).count()));
        await page.goto(`${BASE}${spec.allowed}`, { waitUntil: 'networkidle' });
        // The shell (header search) renders only once the session is known; then judge the page.
        await page.waitForSelector('nav[aria-label="Main Navigation Menu"]', { timeout: 20000 });
        await page.waitForTimeout(1000);
        check(`${key}: permitted module ${spec.allowed} opens`, !(await page.getByText(DENIED).count()) && page.url().endsWith(spec.allowed), page.url());
        if (spec.forbidden) {
          await page.goto(`${BASE}${spec.forbidden}`, { waitUntil: 'networkidle' });
          const shown = await page.getByText(DENIED).waitFor({ timeout: 15000 }).then(() => true, () => false);
          check(`${key}: ${spec.forbidden} shows the access-denied panel`, shown && page.url().endsWith(spec.forbidden), page.url());
        }
        await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
        const html = await page.content();
        check(`${key}: the Super Admin WeSafety dashboard is not served`, !html.includes('wesafety-platform-integrated.js'), page.url());
        check(`${key}: no JavaScript errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
      } catch (e) {
        check(`${key}: browser flow completed`, false, e.message);
      } finally {
        await context.close();
      }
    }
    for (const [key, target] of [['affiliate', /\/affiliate\/dashboard/], ['agent', /\/sales-agent\/dashboard/]]) {
      const { context, page, errors } = await signIn(browser, fx.accounts[key], fx.password);
      try {
        await page.waitForURL(target, { timeout: 20000 });
        check(`${key}: /login lands on its own portal`, target.test(page.url()), page.url());
        await page.goto(`${BASE}/admin/students`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(800);
        check(`${key}: opening /admin/students sends it back to its own portal`, target.test(page.url()), page.url());
        check(`${key}: no JavaScript errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
      } catch (e) {
        check(`${key}: browser flow completed`, false, e.message);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, errors } = await signIn(browser, fx.accounts.sa, fx.password);
      try {
        await page.waitForURL(/\/dashboard/, { timeout: 25000 });
        await page.waitForLoadState('networkidle');
        const html = await page.content();
        check('Super Admin: /login opens the WeSafety central dashboard (one request, no fallback)',
          /\/dashboard/.test(page.url()) && html.includes('wesafety-platform-integrated.js'), page.url());
        check('Super Admin: no JavaScript errors from the React sign-in', errors.filter((m) => !/WS_APPS is not defined/.test(m)).length === 0,
          errors.slice(0, 3).join(' | '));
      } catch (e) {
        check('Super Admin: browser flow completed', false, e.message);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
    try { execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' }); } catch (e) { console.error('WARNING: teardown failed: ' + e.message); }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'architecture', 'phase-1-3-1-browser-results.json'),
    JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
