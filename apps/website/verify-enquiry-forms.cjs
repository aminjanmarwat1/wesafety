// Stage 1.3.10 self-check: the website's enquiry module (dist/enquiry-forms.js) maps all eight forms to the central
// enquiry API exactly as the server accepts them, keeps no secret, sends no cookie, stores nothing, and every text it
// shows has a Vietnamese translation. Run from apps/website: node verify-enquiry-forms.cjs
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');

const SRC = fs.readFileSync('dist/enquiry-forms.js', 'utf8');
const ctx = {}; vm.createContext(ctx); vm.runInContext(SRC, ctx); // no document: only the pure helpers load
const F = ctx.TSTEnquiryForms;
assert(F && typeof F.buildPayload === 'function' && typeof F.outcome === 'function', 'module exports');
assert.equal(F.MAX_MESSAGE, 2000);
let checks = 0; const ok = (cond, msg) => { assert(cond, msg); checks++; };
// Values from the vm sandbox have that realm's prototypes: compare them as plain JSON.
const plain = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const eq = (a, b, msg) => { assert.deepEqual(plain(a), plain(b), msg); checks++; };

// Server rules (Stage 1.3.8). Kept in step with EnquiryValidator::DETAILS when the platform is beside the website.
let DETAILS = {
  contact: ['role', 'service'], course_interest: ['month', 'location', 'format'], quotation: ['format', 'preferred_date', 'seats', 'payment_method'],
  consultant: ['role', 'location', 'specialism', 'experience', 'availability'], partner: ['role', 'location', 'audience', 'market'],
  careers_candidate: ['role', 'location', 'experience'], careers_employer: ['role', 'location', 'company_size'], careers_expert: ['role', 'location', 'specialism', 'experience'],
};
const validatorPath = path.join('..', 'platform', 'api', 'app', 'Services', 'Enquiries', 'EnquiryValidator.php');
const validator = fs.existsSync(validatorPath) ? fs.readFileSync(validatorPath, 'utf8') : '';
if (validator) {
  const block = /public const DETAILS = \[([\s\S]*?)\];/.exec(validator)[1];
  const server = {};
  for (const m of block.matchAll(/'([a-z_]+)' => \[([^\]]*)\]/g)) server[m[1]] = [...m[2].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
  for (const t of Object.keys(DETAILS)) eq(server[t], DETAILS[t], `details keys for ${t} match the server`);
  DETAILS = server;
}
const TOP = new Set(['enquiry_type', 'market', 'currency', 'language', 'source_page', 'full_name', 'email', 'phone', 'organisation', 'country', 'course_interest', 'course_ref', 'message', 'preferred_contact', 'details', 'submission_id', 'consent', 'marketing_consent', 'turnstile_token', 'website']);

// --- form → enquiry type (8 forms)
eq(F.typeOf('enquiry-form', {}), 'contact');
eq(F.typeOf('tst-course-interest', {}), 'course_interest');
eq(F.typeOf('co-form', {}), 'quotation');
eq(F.typeOf('network-application', { networkType: 'consultant' }), 'consultant');
eq(F.typeOf('network-application', { networkType: 'partner' }), 'partner');
eq(F.typeOf('ca-enquiry', { kind: 'candidates' }), 'careers_candidate');
eq(F.typeOf('ca-enquiry', { kind: 'experts' }), 'careers_expert');
eq(F.typeOf('ca-enquiry', { kind: 'employers' }), 'careers_employer');
eq(F.typeOf('some-other-form', {}), null, 'other forms are left alone');

// --- market suggestion
eq(F.suggestMarket('PK', ''), 'pk'); eq(F.suggestMarket('VN', ''), 'vn'); eq(F.suggestMarket('', 'Lahore, Punjab'), 'pk');
eq(F.suggestMarket('', 'Ho Chi Minh City'), 'vn'); eq(F.suggestMarket(undefined, undefined), 'vn');

// --- payloads for all eight forms
const SID = '3f2b8c1e-5d4a-4b7c-9e1f-2a3b4c5d6e7f';
const base = { language: 'en', page: '/en/contact/', token: 'ok-token', submissionId: SID };
const common = { name: '  Test   Person ', email: 'Test.Person@Example.com', consent: true, marketing_consent: false, website: '' };
const cases = {
  contact: [{ ...common, organisation: 'Acme Safety', role: 'HSE Manager', country: 'vn', phone: '+84 912 345 678', service: 'Training', message: 'Please call me.' }, { ...base, market: 'vn' }],
  course_interest: [{ ...common, course: 'IOSH Managing Safely', month: 'March 2027', location: 'Karachi', notes: 'Group of 8' }, { ...base, market: 'pk' }],
  quotation: [{ ...common, country: 'PK', phone: '+92 300 1234567', date: '2027-03-01', payment: 'bank', invoice: true, company: 'Acme PK', taxCode: '123', address: 'Lahore', invoiceEmail: 'ap@acme.example', windaId: 'W-1', note: 'Two seats' }, { ...base, market: 'pk', course: 'GWO Basic Safety Training', format: 'Classroom', currency: 'PKR', fee: '' }],
  consultant: [{ ...common, organisation: 'Independent', location: 'Hanoi', specialism: 'Process safety', experience: '10+ years', availability: 'Part time', message: 'Interested.', profile: 'https://example.com/cv' }, { ...base, market: 'vn' }],
  partner: [{ ...common, organisation: 'Partner Co', location: 'Islamabad', specialism: 'Referral partner', audience: 'Construction firms', market: 'Pakistan', message: 'Let us talk.' }, { ...base, market: 'pk' }],
  careers_candidate: [{ ...common, phone: '', location: 'Da Nang', role: 'HSE Officer', experience: '3-5 years', arrangement: 'Full time', skills: 'NEBOSH IGC', interests: 'Available in April', profile: 'https://example.com/me' }, { ...base, market: 'vn' }],
  careers_expert: [{ ...common, location: 'Peshawar', role: 'Fire engineering', experience: '10+ years', arrangement: 'Project based', skills: 'CFPS', interests: '' }, { ...base, market: 'pk' }],
  careers_employer: [{ ...common, company: 'Hiring Ltd', location: 'Hai Phong', role: 'Site HSE Lead', arrangement: 'Full time', pay: '30-40m VND', deadline: '2027-01-31', skills: 'Lead site safety.' }, { ...base, market: 'vn' }],
};
for (const [type, [v, c]] of Object.entries(cases)) {
  const p = F.buildPayload(type, v, c);
  for (const k of Object.keys(p)) ok(TOP.has(k), `${type}: unknown field ${k}`);
  eq(p.enquiry_type, type, `${type}: type`);
  eq(p.market, c.market, `${type}: market`);
  eq(p.language, 'en', `${type}: language`);
  eq(p.full_name, 'Test Person', `${type}: name trimmed`);
  eq(p.email, 'test.person@example.com', `${type}: email lower-cased`);
  eq(p.consent, true, `${type}: consent`); eq(p.marketing_consent, false, `${type}: marketing consent separate`);
  eq(p.website, '', `${type}: honeypot sent empty`); eq(p.turnstile_token, 'ok-token', `${type}: token`); eq(p.submission_id, SID, `${type}: submission id`);
  ok(!JSON.stringify(p).includes('example.com/cv') && !JSON.stringify(p).includes('example.com/me'), `${type}: no CV/profile link sent (D7)`);
  ok(!('profile' in p) && !(p.details && 'profile' in p.details), `${type}: no profile field`);
  if (p.details) for (const [k, val] of Object.entries(p.details)) { ok(DETAILS[type].includes(k), `${type}: detail ${k} is accepted by the server`); ok(val.length <= 120, `${type}: detail ${k} ≤120`); }
  ok(!p.message || p.message.length <= 2000, `${type}: message ≤2000`);
  if (type === 'course_interest' || type === 'quotation') ok(Boolean(p.course_interest), `${type}: course required`);
  if (type === 'contact') ok(Boolean(p.message), 'contact: message required');
}
const q = F.buildPayload('quotation', cases.quotation[0], cases.quotation[1]);
eq(q.currency, 'PKR'); eq(q.country, 'PK'); eq(q.organisation, 'Acme PK'); eq(q.course_interest, 'GWO Basic Safety Training');
eq(q.details, { format: 'Classroom', preferred_date: '2027-03-01', payment_method: 'Company bank transfer' });
ok(q.message.includes('Company invoice requested.') && q.message.includes('WINDA ID: W-1') && q.message.includes('Note:\nTwo seats') && !q.message.includes('Listed fee'), 'quotation message');
const q2 = F.buildPayload('quotation', { ...cases.quotation[0], invoice: false, payment: 'gateway' }, { ...cases.quotation[1], market: 'vn', currency: 'VND', fee: '12.000.000 ₫' });
ok(!('organisation' in q2) && q2.message.startsWith('Listed fee: 12.000.000 ₫') && !q2.message.includes('Tax code') && q2.details.payment_method === 'Online payment', 'quotation without invoice');
eq(F.buildPayload('quotation', { ...cases.quotation[0], payment: 'gateway' }, cases.quotation[1]).details.payment_method, 'Company bank transfer', 'PKR is always a bank transfer (no PKR online payment)');
const ci = F.buildPayload('course_interest', cases.course_interest[0], cases.course_interest[1]);
eq(ci.details, { month: 'March 2027', location: 'Karachi', format: 'Classroom' }); eq(ci.message, 'Group of 8');
const ct = F.buildPayload('contact', cases.contact[0], cases.contact[1]);
eq(ct.country, 'VN'); eq(ct.details, { role: 'HSE Manager', service: 'Training' }); eq(ct.organisation, 'Acme Safety'); eq(ct.phone, '+84 912 345 678');
const pa = F.buildPayload('partner', cases.partner[0], cases.partner[1]);
eq(pa.details, { location: 'Islamabad', role: 'Referral partner', audience: 'Construction firms', market: 'Pakistan' });
const cc = F.buildPayload('careers_candidate', cases.careers_candidate[0], cases.careers_candidate[1]);
ok(!('phone' in cc), 'empty optional phone omitted');
eq(cc.message, 'Work arrangement: Full time\n\nKey skills / qualifications:\nNEBOSH IGC\n\nAvailability and career interests:\nAvailable in April');
eq(F.buildPayload('careers_expert', cases.careers_expert[0], cases.careers_expert[1]).details, { specialism: 'Fire engineering', location: 'Peshawar', experience: '10+ years' });
const ce = F.buildPayload('careers_employer', cases.careers_employer[0], cases.careers_employer[1]);
eq(ce.organisation, 'Hiring Ltd'); ok(ce.message.includes('Pay range: 30-40m VND') && ce.message.includes('Responsibilities and requirements:\nLead site safety.'), 'employer message');
const long = F.buildPayload('consultant', { ...common, location: 'x'.repeat(300) }, { ...base, market: 'vn' });
eq(long.details.location.length, 120, 'long detail clipped to 120');
eq(F.buildPayload('contact', { ...common, consent: 'true' }, { ...base, market: 'xx' }).consent, false, 'consent must be a real tick');
eq(F.buildPayload('contact', common, { ...base, market: 'xx', language: 'fr' }).market, 'vn');

// --- API answers → what the visitor sees
eq(F.outcome(null).kind, 'network'); eq(F.outcome({ status: 202, body: { success: true } }).kind, 'success');
eq(F.outcome({ status: 422, body: { errors: { email: 'Enter a valid email address.' } } }).errors.email, 'Enter a valid email address.');
eq(F.outcome({ status: 403, body: { code: 'verification_failed' } }).kind, 'verify'); eq(F.outcome({ status: 403, body: { code: 'forbidden' } }).kind, 'error');
eq(F.outcome({ status: 429, body: {}, retryAfter: '120' }).retryAfter, 120); eq(F.outcome({ status: 429, body: {}, retryAfter: null }).retryAfter, 0);
eq(F.outcome({ status: 413, body: null }).kind, 'too_large'); eq(F.outcome({ status: 503, body: { code: 'verification_unavailable' } }).kind, 'verify_unavailable');
eq(F.outcome({ status: 503, body: { code: 'enquiries_unavailable' } }).kind, 'unavailable'); eq(F.outcome({ status: 500, body: null }).kind, 'error');

// --- source rules: no secret, no cookie, no storage, the right endpoints, Turnstile from Cloudflare only
ok(!/TURNSTILE_SECRET|secret_key|secretKey|0x4AAAA/i.test(SRC), 'no secret key value or name');
ok(!/localStorage|sessionStorage|document\.cookie|indexedDB/.test(SRC), 'nothing stored in the browser');
ok(/credentials: 'omit'/.test(SRC) && !/credentials: '(include|same-origin)'/.test(SRC), 'requests sent without cookies');
ok(SRC.includes("const INTAKE = '/api/public/enquiries';") && SRC.includes("const CONFIG = '/api/public/enquiries/config';"), 'endpoints');
ok((SRC.match(/https:\/\/[a-z.]+/g) || []).every((u) => u === 'https://challenges.cloudflare.com'), 'only Cloudflare Turnstile is loaded from outside');
ok(!/mailto:/.test(SRC), 'the module itself never builds an email draft (fallback hands over to the original handler)');
ok(/accepting === true/.test(SRC), 'online mode only when the server reports accepting');

// --- page wiring: every page that loads the careers script also loads the enquiry module and its stylesheet
const tpl = fs.readFileSync('site-template.html', 'utf8');
ok(/<script src="enquiry-forms\.js\?v=[^"]+" defer><\/script>/.test(tpl) && /<link rel="stylesheet" href="enquiry-forms\.css\?v=[^"]+">/.test(tpl), 'template loads module + stylesheet');
const pages = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'assets') walk(p); } else if (e.name.endsWith('.html')) pages.push(p); } })('dist');
const shell = pages.filter((p) => fs.readFileSync(p, 'utf8').includes('careers.js?v='));
const wired = shell.filter((p) => { const h = fs.readFileSync(p, 'utf8'); return h.includes('enquiry-forms.js?v=') && h.includes('enquiry-forms.css?v='); });
ok(shell.length >= 500 && wired.length === shell.length, `all built pages wired (${wired.length}/${shell.length})`);

// --- Vietnamese: every visible text of the module and every server validation message is translated
const vi = new Set(fs.readFileSync('content/vi.tsv', 'utf8').split('\n').map((l) => l.split('\t')[0].replace(/\s+/g, ' ').trim()).filter(Boolean));
const msgBlock = /const MSG = \{([\s\S]*?)\n  \};/.exec(SRC)[1];
const texts = [...msgBlock.matchAll(/^\s+\w+: '((?:[^'\\]|\\.)*)',?$/gm)].map((m) => m[1]);
const buttons = [.../const BUTTON = \{([^}]*)\}/.exec(SRC)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const extra = ['Send to TST', 'Leave this field empty', 'Vietnam', 'Pakistan'];
ok(texts.length >= 28, 'messages found');
for (const t of [...texts, ...buttons, ...extra]) ok(vi.has(t), `Vietnamese translation for: ${t}`);
if (validator) {
  const server = [...validator.matchAll(/\$e\['[a-z_]+'\] = '([^']+)';/g)].map((m) => m[1])
    .concat(['Keep the message under 2000 characters.', 'The additional details are invalid.', 'Keep each additional detail under 120 characters, without special symbols.']);
  for (const t of new Set(server)) ok(vi.has(t), `Vietnamese translation for server message: ${t}`);
  const ctl = fs.readFileSync(path.join('..', 'platform', 'api', 'app', 'Controllers', 'PublicEnquiryController.php'), 'utf8');
  for (const m of ctl.matchAll(/'(Thank you\. We have received your enquiry and will reply soon\.)'/g)) ok(vi.has(m[1]), 'Vietnamese translation for the success message');
}
console.log(`PASS: ${checks} checks — eight forms mapped to the server's enquiry schema (types, markets, currencies, details keys and limits), consent and marketing consent separate, honeypot and Turnstile token sent, no CV links, answers mapped to visitor states, no secret / cookie / browser storage, all pages wired, every text translated.`);
