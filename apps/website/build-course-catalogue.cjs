/*
 * Stage 1.3.12 — the website course catalogue the TST Platform needs to recognise course enquiries
 * (docs/architecture/PHASE_1_3_12_IMPLEMENTATION_REPORT.md).
 *
 *   node apps/website/build-course-catalogue.cjs           write apps/platform/api/config/website_courses.json
 *   node apps/website/build-course-catalogue.cjs --check   exit 1 if that file is out of date (nothing written)
 *
 * READ-ONLY for the website: it loads the built site's own scripts (dist/) in a sandbox, exactly as the browser
 * would define them, and never writes into apps/website. Run it again whenever the website's courses, titles or
 * published prices change, then deploy the API's config with it.
 *
 * What it records, per course that a website enquiry form can name:
 *   - ref: the website's own course id as the forms know it ("global-…" for the global catalogue, "training:…"
 *     for TST's training catalogue — the course-interest form sends the bare catalogue id, the course dialog the
 *     "training:" form);
 *   - the English title and, where the Vietnamese site shows a different one, that title (the course-interest
 *     form submits the visible, translated title on Vietnamese pages);
 *   - how the website registers it: the course registration / quotation dialog, the separate NEBOSH registration
 *     page (tst.edu.vn learner system), or no online registration;
 *   - the fees the website PUBLISHES (dist/course-offers.js), by learning format and currency. A 0 / missing fee
 *     is "not published" and is left out: nothing is invented. PKR is never published (quotation only).
 * Platform course ids are NOT here: the Super Admin links website courses to existing platform courses in the
 * platform itself (table website_course_map), because platform ids differ between databases.
 */
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const W = __dirname;
const DIST = path.join(W, 'dist');
const OUT = path.resolve(W, '../platform/api/config/website_courses.json');

// The page scripts, in the order the site loads them (as build-seo.cjs runs them).
const SCRIPTS = ['routing.js', 'app.js', 'enterprise.js', 'consulting.js', 'catalog-data.js', 'catalog.js', 'premium.js', 'product-demos.js',
  'studio-tst.js', 'network.js', 'sectors-clients.js', 'global-course-data.js', 'course-profiles-data.js', 'bcsp-pathway.js', 'course-profiles.js',
  'global-courses.js', 'course-offers.js', 'course-checkout.js', 'nebosh-registration.js', 'oe-programmes-data.js', 'oe-programmes.js',
  'iso-programmes-data.js', 'iso-programmes.js', 'consulting-narratives-data.js', 'programme-depth-data.js', 'programme-depth.js',
  'consulting-narratives.js', 'culture-marketing-data.js', 'culture-marketing.js', 'supply-programmes-data.js', 'supply-programmes.js',
  'culture-report-samples.js', 'risk-legal-marketing-data.js', 'risk-legal-marketing.js', 'sixs-consulting.js', 'consulting-visuals.js',
  'consulting-app-delivery.js', 'community.js', 'news-marketing-data.js', 'news.js', 'calendar-ui.js', 'short-course-data.js', 'short-courses.js',
  'careers-data.js', 'careers.js'];

function loadSite() {
  const elements = new Map();
  const el = () => ({ value: '', innerHTML: '', textContent: '', hidden: false, open: false, style: {}, dataset: {}, setAttribute() {}, removeAttribute() {},
    classList: { toggle() {}, add() {}, remove() {} }, focus() {}, scrollIntoView() {}, showModal() {}, close() {} });
  const get = (s) => { if (!elements.has(s)) elements.set(s, el()); return elements.get(s); };
  const ctx = { document: { body: el(), getElementById: (id) => get('#' + id), querySelector: get, querySelectorAll: () => [], addEventListener() {}, title: '' },
    location: { hash: '#home', pathname: '/' }, window: { addEventListener() {}, scrollTo() {} }, URLSearchParams, FormData: class {}, navigator: {}, console,
    Date, encodeURIComponent };
  vm.createContext(ctx);
  for (const f of SCRIPTS) vm.runInContext(fs.readFileSync(path.join(DIST, f), 'utf8'), ctx, { filename: f });
  const site = vm.runInContext('({ courses, GLOBAL_COURSES, TST_COURSE_OFFERS, interest: communityCourseOptions(), modeLabel: coModeLabel })', ctx);
  // The Vietnamese text the site shows (dist/i18n-data.js + dist/i18n-core.js), read-only.
  const i18n = {};
  vm.createContext(i18n);
  vm.runInContext(fs.readFileSync(path.join(DIST, 'i18n-data.js'), 'utf8') + '\n;globalThis.SITE_VI = SITE_VI;', i18n, { filename: 'i18n-data.js' });
  vm.runInContext(fs.readFileSync(path.join(DIST, 'i18n-core.js'), 'utf8'), i18n, { filename: 'i18n-core.js' });
  return { ...site, vi: (s) => i18n.i18nText(s) };
}

/** Published fees only: { eLearning: { USD: 310 }, … }; a 0 or missing fee is left out. */
function published(offer) {
  const out = {};
  if (!offer || offer.priceStatus === 'quotation') return out;
  for (const [mode, fees] of Object.entries(offer)) {
    if (!fees || typeof fees !== 'object') continue;
    for (const cur of ['USD', 'VND']) {
      const n = fees[cur];
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) (out[mode] ||= {})[cur] = n;
    }
  }
  return out;
}

function build() {
  const s = loadSite();
  const interestIds = new Set(s.interest.map((o) => o.id));
  const formats = (offer) => (offer ? Object.keys(offer).filter((k) => offer[k] && typeof offer[k] === 'object') : []);
  const entry = (ref, catalogue, c, registration, extra) => {
    const offer = s.TST_COURSE_OFFERS[ref];
    const vi = s.vi(c.title);
    const e = { ref, catalogue, title: c.title };
    if (vi && vi !== c.title) e.titleVi = vi;
    Object.assign(e, extra, {
      registration,
      interestForm: interestIds.has(c.id),
      formats: formats(offer),
      quotationOnly: Boolean(offer && offer.priceStatus === 'quotation'),
      prices: published(offer),
    });
    return e;
  };
  const courses = [
    ...s.courses.map((c) => entry('training:' + c.id, 'training', c, 'dialog', {})),
    // Same rule as course-checkout.js coRegister(): NEBOSH courses use the separate NEBOSH registration page
    // (tst.edu.vn learner system), global-156 has no online registration, every other course has the dialog.
    ...s.GLOBAL_COURSES.map((c) => entry(c.id, 'global', c, c.provider === 'NEBOSH' ? 'nebosh_page' : c.id === 'global-156' ? 'none' : 'dialog',
      { provider: c.provider || null, code: c.code || null })),
  ];
  const refs = new Set();
  for (const c of courses) {
    if (refs.has(c.ref)) throw new Error('duplicate course ref ' + c.ref);
    refs.add(c.ref);
  }
  // The dialog stores the learning format as its label; map labels that differ from the fee key back to it.
  const formatLabels = {};
  for (const c of s.GLOBAL_COURSES) {
    for (const mode of formats(s.TST_COURSE_OFFERS[c.id])) {
      const label = s.modeLabel(c, mode);
      if (label !== mode) formatLabels[label] = mode;
    }
  }
  return {
    version: 1,
    generatedBy: 'apps/website/build-course-catalogue.cjs (Stage 1.3.12)',
    source: 'apps/website/dist: courses (app.js / catalogue scripts), GLOBAL_COURSES (global-course-data.js), fees (course-offers.js), '
      + 'registration rules (course-checkout.js), course-interest options (community.js), Vietnamese titles (i18n-data.js, i18n-core.js)',
    notes: [
      'Fees are the website\'s published fees only (0 or missing = not published, left out). PKR fees are never published: quotation only.',
      'Platform course ids are not stored here: the Super Admin maps website courses to existing platform courses in the platform.',
    ],
    currencies: { USD: 'published where listed', VND: 'published where listed', PKR: 'never published (quotation only)' },
    formatLabels,
    counts: {
      courses: courses.length,
      training: courses.filter((c) => c.catalogue === 'training').length,
      global: courses.filter((c) => c.catalogue === 'global').length,
      withPublishedFee: courses.filter((c) => Object.keys(c.prices).length > 0).length,
    },
    courses,
  };
}

const json = JSON.stringify(build(), null, 2) + '\n';
if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (current !== json) {
    console.error('website_courses.json is out of date: run node apps/website/build-course-catalogue.cjs');
    process.exit(1);
  }
  console.log('website_courses.json is up to date (' + JSON.parse(json).counts.courses + ' courses).');
} else {
  fs.writeFileSync(OUT, json);
  const c = JSON.parse(json).counts;
  console.log(`Wrote ${path.relative(process.cwd(), OUT)}: ${c.courses} courses (${c.training} training, ${c.global} global), ${c.withPublishedFee} with a published fee.`);
}
