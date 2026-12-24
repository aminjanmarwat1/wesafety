/* Stage 1.3.10 — the website's eight enquiry forms send to the central enquiry intake (POST /api/public/enquiries,
 * Stage 1.3.8) instead of preparing an email draft, but ONLY while GET /api/public/enquiries/config reports that
 * the intake is accepting (switched on, fully configured, Turnstile site key set). Otherwise — today's default,
 * and whenever the settings cannot be read — every form keeps its existing email-draft behaviour, unchanged.
 *
 * Online mode adds to each form: the enquiry consent (required) and a separate, optional marketing consent; a short
 * privacy notice with the notice version recorded by the server; the TST office (market: Vietnam or Pakistan); a
 * hidden honeypot field; a Cloudflare Turnstile widget (its script is loaded only in online mode, only once a form
 * is on screen); loading, success and error states; and a once-per-enquiry submission id, so a retry after a
 * network failure is never stored twice. The server validates and verifies everything again; nothing here is
 * trusted. No secret is used: the Turnstile SITE key is public by design and comes from the server's settings.
 * Requests are sent without cookies, and nothing is kept in browser storage.
 *
 * Stage 1.3.12: course forms also send the website course reference (course_ref: "training:…" / "global-…"), so the
 * platform recognises the exact catalogue course whatever language the page shows. Optional: the server checks it
 * against its own copy of the catalogue and otherwise falls back to the course name.
 */
(function (global) {
  'use strict';

  const VERSION = '1.3.12';
  const INTAKE = '/api/public/enquiries';
  const CONFIG = '/api/public/enquiries/config';
  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=tstEnquiryTurnstileReady';
  const MAX_MESSAGE = 2000;
  const FORM_IDS = ['enquiry-form', 'tst-course-interest', 'co-form', 'network-application', 'ca-enquiry'];
  const PK_WORDS = /\b(pakistan|lahore|karachi|islamabad|rawalpindi|faisalabad|peshawar|multan)\b/i;

  // ------------------------------------------------------------------ pure helpers (tested by verify-enquiry-forms.cjs)
  const line = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const block = (v) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const clip = (s, n) => (s.length > n ? s.slice(0, n).trim() : s);
  const section = (label, text) => (block(text) ? label + ':\n' + block(text) : '');
  const labelled = (label, text) => (line(text) ? label + ': ' + line(text) : '');
  const joinParts = (parts, sep) => parts.filter(Boolean).join(sep);

  /** Short details, only the keys the server keeps for that form; empty values dropped. */
  function details(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const t = clip(line(v), 120);
      if (t) out[k] = t;
    }
    return Object.keys(out).length ? out : undefined;
  }

  /** Which TST office a contact belongs to, from a country code or a free-text location ('vn' unless Pakistan). */
  function suggestMarket(country, location) {
    if (line(country).toUpperCase() === 'PK') return 'pk';
    return PK_WORDS.test(line(location)) ? 'pk' : 'vn';
  }

  /** The enquiry type of a form element id (+ its data-network-type / data-kind). */
  function typeOf(id, data) {
    data = data || {};
    if (id === 'enquiry-form') return 'contact';
    if (id === 'tst-course-interest') return 'course_interest';
    if (id === 'co-form') return 'quotation';
    if (id === 'network-application') return data.networkType === 'partner' ? 'partner' : 'consultant';
    if (id === 'ca-enquiry') return { employers: 'careers_employer', experts: 'careers_expert' }[data.kind] || 'careers_candidate';
    return null;
  }

  /**
   * Maps one form's values to the API body (Stage 1.3.8 schema). `v`: field values by input name (strings;
   * consent / marketing_consent / invoice as booleans). `ctx`: market, language, page, token, submissionId and,
   * for a quotation, course, format, currency and fee. Field mapping: PHASE_1_3_10_IMPLEMENTATION_REPORT.md §3.
   */
  function buildPayload(type, v, ctx) {
    const p = {
      enquiry_type: type,
      market: ctx.market === 'pk' ? 'pk' : 'vn',
      language: ctx.language === 'en' ? 'en' : 'vi',
      source_page: ctx.page || undefined,
      full_name: line(v.name),
      email: line(v.email).toLowerCase() || undefined,
      phone: line(v.phone) || undefined,
    };
    const careersText = joinParts([
      labelled('Work arrangement', v.arrangement),
      section('Key skills / qualifications', v.skills),
      section('Availability and career interests', v.interests),
    ], '\n\n');
    switch (type) {
      case 'contact':
        p.organisation = line(v.organisation) || undefined;
        p.country = line(v.country).toUpperCase() || undefined;
        p.message = block(v.message);
        p.details = details({ role: v.role, service: v.service });
        break;
      case 'course_interest':
        p.course_interest = clip(line(v.course), 150);
        p.course_ref = ctx.courseRef || undefined;
        p.message = block(v.notes) || undefined;
        p.details = details({ month: v.month, location: v.location, format: 'Classroom' });
        break;
      case 'quotation':
        p.course_interest = clip(line(ctx.course), 150);
        p.course_ref = ctx.courseRef || undefined;
        p.currency = ctx.currency || undefined;
        p.country = line(v.country).toUpperCase() || undefined;
        p.organisation = v.invoice ? line(v.company) || undefined : undefined;
        // No online payment exists for PKR: like the email draft, a PKR registration is a company bank transfer.
        p.details = details({ format: ctx.format, preferred_date: v.date, payment_method: v.payment === 'bank' || ctx.currency === 'PKR' ? 'Company bank transfer' : 'Online payment' });
        p.message = joinParts([
          ctx.fee ? labelled('Listed fee', ctx.fee) : '',
          v.invoice ? joinParts(['Company invoice requested.', labelled('Tax code', v.taxCode), labelled('Billing address', v.address), labelled('Invoice email', v.invoiceEmail)], '\n') : '',
          labelled('WINDA ID', v.windaId),
          section('Note', v.note),
        ], '\n\n') || undefined;
        break;
      case 'consultant':
        p.organisation = line(v.organisation) || undefined;
        p.message = block(v.message);
        p.details = details({ location: v.location, specialism: v.specialism, experience: v.experience, availability: v.availability });
        break;
      case 'partner':
        p.organisation = line(v.organisation) || undefined;
        p.message = block(v.message);
        // The partnership model is kept as the "role" the partner proposes (the server's partner details).
        p.details = details({ location: v.location, role: v.specialism, audience: v.audience, market: v.market });
        break;
      case 'careers_candidate':
        p.message = careersText || undefined;
        p.details = details({ role: v.role, location: v.location, experience: v.experience });
        break;
      case 'careers_expert':
        p.message = careersText || undefined;
        p.details = details({ specialism: v.role, location: v.location, experience: v.experience });
        break;
      case 'careers_employer':
        p.organisation = line(v.company) || undefined;
        p.message = joinParts([
          joinParts([labelled('Work arrangement', v.arrangement), labelled('Pay range', v.pay), labelled('Application deadline', v.deadline)], '\n'),
          section('Responsibilities and requirements', v.skills),
        ], '\n\n') || undefined;
        p.details = details({ role: v.role, location: v.location });
        break;
      default:
        break;
    }
    p.consent = v.consent === true;
    p.marketing_consent = v.marketing_consent === true;
    p.website = typeof v.website === 'string' ? v.website : '';
    p.turnstile_token = ctx.token || '';
    p.submission_id = ctx.submissionId;
    for (const k of Object.keys(p)) if (p[k] === undefined || p[k] === '') if (!['full_name', 'website', 'turnstile_token'].includes(k)) delete p[k];
    return p;
  }

  /** What an API answer means for the visitor. `res`: {status, body, retryAfter} or null (network failure). */
  function outcome(res) {
    if (!res) return { kind: 'network' };
    const code = res.body && res.body.code;
    const errors = (res.body && res.body.errors && typeof res.body.errors === 'object') ? res.body.errors : {};
    if (res.status === 202 || res.status === 200) return { kind: 'success' };
    if (res.status === 422) return { kind: 'invalid', errors };
    if (res.status === 403 && code === 'verification_failed') return { kind: 'verify' };
    if (res.status === 429) return { kind: 'rate', retryAfter: Math.max(0, parseInt(res.retryAfter, 10) || 0) };
    if (res.status === 413) return { kind: 'too_large' };
    if (res.status === 503 && code === 'verification_unavailable') return { kind: 'verify_unavailable' };
    if (res.status === 503) return { kind: 'unavailable' };
    return { kind: 'error' };
  }

  const api = { VERSION, buildPayload, outcome, suggestMarket, typeOf, MAX_MESSAGE };
  global.TSTEnquiryForms = api;
  if (typeof document === 'undefined' || typeof document.addEventListener !== 'function' || typeof MutationObserver === 'undefined') return;

  // ------------------------------------------------------------------ browser part
  // English text; the site's translation layer (i18n.js + content/vi.tsv) shows it in Vietnamese on Vietnamese pages.
  const MSG = {
    office: 'TST office',
    consent: 'I agree that TST may use these details to answer my enquiry.',
    marketing: 'Also send me occasional TST news and course updates (optional). I can unsubscribe at any time.',
    notice: 'TST uses these details only to handle this enquiry and keeps them for the period described in our privacy policy. A security check by Cloudflare Turnstile confirms that the form is sent by a person.',
    policy: 'Read our privacy policy',
    noticeVersion: 'Notice version',
    sending: 'Sending…',
    sentSecurely: 'Your details are sent securely to TST. You do not need an email application.',
    applicationNote: 'Your application is sent securely to TST. Please do not include identity documents, medical information or confidential client records.',
    careersNote: 'Your details are sent securely to TST. Please do not include links to your CV: if TST needs it, we will tell you how to send it.',
    quotationNote: 'Your registration enquiry is sent securely to TST. No payment is taken and no course place is confirmed here.',
    thanks: 'Thank you. We have received your enquiry.',
    thanksGeneral: 'The TST team will reply soon. No account has been created.',
    thanksQuotation: 'No payment has been taken and no course place is confirmed yet. TST will reply with a quotation and the next steps.',
    thanksApplication: 'TST will review your details and contact you if there is a suitable opportunity.',
    again: 'Send another enquiry',
    close: 'Close',
    verifyFirst: 'Please complete the security check.',
    consentRequired: 'Please agree to the privacy notice so we can answer your enquiry.',
    tooLong: 'The message is too long. Please keep it under 2000 characters.',
    invalid: 'Please check the highlighted fields.',
    verify: 'We could not confirm that this form was sent by a person. Please complete the security check again.',
    rate: 'Too many enquiries have been sent from your connection. Please wait a while and try again.',
    rateAt: 'You can try again after',
    unavailable: 'Online enquiries are not available right now. You can prepare an email to TST instead.',
    verifyUnavailable: 'The security check is temporarily unavailable. Please try again in a minute.',
    network: 'We could not reach TST. Check your internet connection and try again. Your details are still in the form.',
    error: 'Something went wrong. Please try again, or prepare an email to TST instead.',
    verifyLoad: 'The security check could not be loaded. You can prepare an email to TST instead.',
    fallback: 'Prepare an email instead',
  };
  const BUTTON = { contact: 'Send enquiry', course_interest: 'Send enquiry', quotation: 'Send registration enquiry', consultant: 'Send application', partner: 'Send application' };
  const NOTE_SELECTORS = { contact: '.form-note', course_interest: '.ws-note', quotation: '.co-help', consultant: 'p.nw-small', partner: 'p.nw-small', careers: '.ca-email-note' };
  const FIELD_FOR = { full_name: ['name'], email: ['email'], phone: ['phone'], organisation: ['organisation', 'company'], country: ['country'], course_interest: ['course'], message: ['message', 'notes', 'skills', 'note'], consent: ['consent'], marketing_consent: ['marketing_consent'], market: ['tst_market'], currency: ['currency'] };
  const LIMITS = { name: 120, email: 190, organisation: 150, company: 150, role: 120, location: 120, market: 120, phone: 30, windaId: 80, message: MAX_MESSAGE, notes: MAX_MESSAGE, note: 900, skills: 900, interests: 900, pay: 120 };

  const states = new WeakMap();
  const live = new Set();
  let cfgPromise = null;
  let cfg = null;
  let tsPromise = null;
  let uid = 0;

  /* global siteLanguage */
  const lang = () => (typeof siteLanguage !== 'undefined' ? (siteLanguage === 'en' ? 'en' : 'vi') : (location.pathname.startsWith('/en/') ? 'en' : 'vi'));
  const apiBase = () => (document.documentElement.getAttribute('data-tst-api') || '').replace(/\/+$/, '');
  function uuid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    const b = new Uint8Array(16);
    global.crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  function make(tag, attrs, children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children || []) if (c) n.append(c);
    return n;
  }
  async function request(method, url, body, timeoutMs) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        method,
        credentials: 'omit', // the intake needs no session; no cookie is sent
        cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl ? ctl.signal : undefined,
      });
      let json = null;
      try { json = await res.json(); } catch (_) { json = null; }
      return { status: res.status, body: json, retryAfter: res.headers.get('Retry-After') };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  function loadConfig() {
    if (!cfgPromise) {
      cfgPromise = request('GET', apiBase() + CONFIG, null, 8000)
        .then((r) => (r.status === 200 && r.body && r.body.data && r.body.data.accepting === true && r.body.data.turnstile && r.body.data.turnstile.siteKey ? r.body.data : { accepting: false }))
        .catch(() => ({ accepting: false }))
        .then((c) => { cfg = c; return c; });
    }
    return cfgPromise;
  }
  function loadTurnstile() {
    if (global.turnstile && typeof global.turnstile.render === 'function') return Promise.resolve(global.turnstile);
    if (!tsPromise) {
      tsPromise = new Promise((resolve, reject) => {
        const done = () => (global.turnstile && typeof global.turnstile.render === 'function' ? resolve(global.turnstile) : reject(new Error('turnstile')));
        global.tstEnquiryTurnstileReady = done;
        const s = document.createElement('script');
        s.src = TURNSTILE_SRC;
        s.async = true;
        s.onerror = () => reject(new Error('turnstile'));
        document.head.append(s);
        setTimeout(() => reject(new Error('turnstile timeout')), 20000);
      });
      tsPromise.catch(() => { tsPromise = null; });
    }
    return tsPromise;
  }

  // ------------------------------------------------------------------ decorating a form for online sending
  function decorate(form) {
    const type = typeOf(form.id, form.dataset);
    if (!type || states.has(form)) return;
    const st = { type, token: '', widgetId: null, widgetPending: false, busy: false, marketTouched: false, submissionId: uuid() };
    states.set(form, st);
    live.add(form);
    form.classList.add('enq-online');
    form.setAttribute('data-enquiry-mode', 'online');

    // CV and profile links are not accepted online while the owner's decision on them is open (Stage 1.3.8, D7).
    for (const input of form.querySelectorAll('input[name="profile"]')) (input.closest('label') || input).remove();
    for (const [name, max] of Object.entries(LIMITS)) {
      const c = form.elements[name];
      if (c && c.tagName && (!c.maxLength || c.maxLength < 0 || c.maxLength > max)) c.maxLength = max;
    }

    // The TST office (market). A quotation's market follows its currency instead (PKR = Pakistan).
    const emailLabel = form.querySelector('[name="email"]') && form.querySelector('[name="email"]').closest('label');
    if (type === 'quotation') {
      const cur = form.elements.currency;
      if (cur && ![...cur.options].some((o) => o.value === 'PKR')) cur.append(make('option', { value: 'PKR', text: 'PKR' }));
    } else if (emailLabel) {
      const select = make('select', { name: 'tst_market', 'data-enq-added': true }, [make('option', { value: 'vn', text: 'Vietnam' }), make('option', { value: 'pk', text: 'Pakistan' })]);
      const label = make('label', { class: emailLabel.className || false, 'data-enq-added': true }, [document.createTextNode(MSG.office), select]);
      const after = (form.querySelector('[name="country"]') || form.querySelector('[name="location"]') || form.querySelector('[name="email"]')).closest('label');
      after.after(label);
      select.addEventListener('change', () => { st.marketTouched = true; });
      const follow = () => { if (!st.marketTouched) select.value = suggestMarket(form.elements.country && form.elements.country.value, form.elements.location && form.elements.location.value); };
      form.addEventListener('change', (e) => { if (e.target.name === 'country' || e.target.name === 'location') follow(); });
      form.addEventListener('input', (e) => { if (e.target.name === 'location') follow(); });
      follow();
    }

    // Consent: reuse the form's own checkbox where it has one (new wording), otherwise add one.
    const submit = form.querySelector('[type="submit"]');
    const box = make('div', { class: 'enq-block', 'data-enq-added': true });
    let consent = form.querySelector('input[name="consent"]');
    if (consent) {
      const text = consent.parentElement.querySelector('span') || consent.nextSibling;
      if (text && text.nodeType === 1) text.textContent = MSG.consent;
      else consent.parentElement.append(make('span', { text: MSG.consent }));
    } else {
      // Not "required" in the two-step registration dialog: its first step is validated on its own (checked on send).
      consent = make('input', { type: 'checkbox', name: 'consent', required: type !== 'quotation' });
      box.append(make('label', { class: 'enq-check' }, [consent, make('span', { text: MSG.consent })]));
    }
    box.append(make('label', { class: 'enq-check' }, [make('input', { type: 'checkbox', name: 'marketing_consent' }), make('span', { text: MSG.marketing })]));
    box.append(make('p', { class: 'enq-privacy' }, [
      make('span', { text: MSG.notice }), document.createTextNode(' '),
      make('a', { href: lang() === 'en' ? '/en/privacy-policy/' : '/privacy-policy/', target: '_blank', rel: 'noopener', text: MSG.policy }), document.createTextNode(' '),
      make('span', { class: 'enq-version' }, [make('span', { text: MSG.noticeVersion }), document.createTextNode(': '), make('span', { 'data-no-translate': true, text: cfg.privacyNoticeVersion || '' })]),
    ]));
    // Honeypot: hidden from people and assistive technology; bots that fill every field are ignored by the server.
    box.append(make('div', { class: 'enq-hp', 'aria-hidden': 'true' }, [make('label', {}, [document.createTextNode('Leave this field empty'), make('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' })])]));
    box.append(make('div', { class: 'enq-turnstile', 'data-enq-turnstile': true }));
    const alert = make('div', { class: 'enq-alert', role: 'alert', hidden: true, 'data-enq-alert': true });

    if (type === 'quotation') {
      const stage2 = form.querySelector('[data-co-stage="2"]') || form;
      stage2.append(box);
      (form.querySelector('.co-actions') || submit).before(alert);
    } else {
      submit.before(box);
      submit.before(alert);
    }
    // Network forms: the LAST small print is the email-draft note (the first is the engagement disclaimer, kept).
    const notes = form.querySelectorAll(NOTE_SELECTORS[type.startsWith('careers') ? 'careers' : type]);
    const note = notes.length ? notes[notes.length - 1] : null;
    if (note) {
      const text = type.startsWith('careers') ? MSG.careersNote : type === 'quotation' ? MSG.quotationNote : (type === 'consultant' || type === 'partner') ? MSG.applicationNote : MSG.sentSecurely;
      note.replaceChildren(type.startsWith('careers') ? make('p', { text }) : document.createTextNode(text));
    }
    if (type.startsWith('careers')) {
      // One privacy notice: the form's general line is replaced by the enquiry notice above.
      const p = form.querySelector('.ca-privacy');
      if (p) { p.hidden = true; if (p.nextElementSibling && p.nextElementSibling.tagName === 'A') p.nextElementSibling.hidden = true; }
    }
    if (submit) {
      const label = BUTTON[type] || 'Send to TST';
      submit.dataset.enqLabel = label;
      buttonText(submit, label);
    }
    watchWidget(form, st);
  }

  // The widget is rendered when its place is on screen (and again after a form step change makes it visible).
  const seen = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { const form = e.target.closest('form'); const st = form && states.get(form); if (st) renderWidget(form, st); }
  }, { rootMargin: '200px' }) : null;
  function watchWidget(form, st) {
    const place = form.querySelector('[data-enq-turnstile]');
    if (seen && place) seen.observe(place);
    else renderWidget(form, st);
  }
  async function renderWidget(form, st) {
    if (st.widgetId != null || st.widgetPending) return;
    const place = form.querySelector('[data-enq-turnstile]');
    if (!place || !place.isConnected) return;
    st.widgetPending = true;
    try {
      const ts = await loadTurnstile();
      if (!place.isConnected) return;
      st.widgetId = ts.render(place, {
        sitekey: cfg.turnstile.siteKey,
        action: cfg.turnstile.action || 'enquiry',
        language: lang(),
        theme: 'light',
        size: 'flexible',
        'refresh-expired': 'auto',
        callback: (token) => { st.token = token; if (form.querySelector('[data-enq-alert]').dataset.kind === 'verifyFirst') hideAlert(form); },
        'expired-callback': () => { st.token = ''; },
        'error-callback': () => { st.token = ''; return true; },
      });
    } catch (_) {
      showAlert(form, MSG.verifyLoad, { fallback: true, kind: 'verifyLoad' });
    } finally {
      st.widgetPending = false;
    }
  }
  function resetWidget(st) {
    st.token = '';
    if (st.widgetId != null && global.turnstile) { try { global.turnstile.reset(st.widgetId); } catch (_) { /* gone */ } }
  }

  // ------------------------------------------------------------------ messages
  function showAlert(form, text, opts) {
    opts = opts || {};
    const a = form.querySelector('[data-enq-alert]');
    if (!a) return;
    a.dataset.kind = opts.kind || '';
    a.replaceChildren(make('p', { text }));
    if (opts.retryAt) a.append(make('p', {}, [make('span', { text: MSG.rateAt }), document.createTextNode(' '), make('strong', { 'data-no-translate': true, text: opts.retryAt })]));
    if (opts.fallback) a.append(make('button', { type: 'button', class: 'button outline', 'data-enq-fallback': true, text: MSG.fallback }));
    a.hidden = false;
    if (opts.focus !== false) a.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function hideAlert(form) {
    const a = form.querySelector('[data-enq-alert]');
    if (a) { a.hidden = true; a.replaceChildren(); a.dataset.kind = ''; }
  }
  function control(form, names) {
    for (const n of names) { const c = form.elements[n]; if (c && c.tagName) return c; }
    return null;
  }
  function fieldError(form, apiField, text) {
    const c = control(form, FIELD_FOR[apiField] || []);
    if (!c) return false;
    const id = 'enq-err-' + (++uid);
    const msg = make('span', { class: 'enq-field-error', id, text });
    c.setAttribute('aria-invalid', 'true');
    c.setAttribute('aria-describedby', id);
    (c.type === 'checkbox' ? c.parentElement : c).after(msg);
    return c;
  }
  function clearErrors(form) {
    form.querySelectorAll('.enq-field-error').forEach((n) => n.remove());
    form.querySelectorAll('[aria-invalid="true"]').forEach((n) => { n.removeAttribute('aria-invalid'); n.removeAttribute('aria-describedby'); });
  }
  /** Replaces a button's words, keeping its icon (the site's arrow / svg). */
  function buttonText(b, text) {
    const nodes = [...b.childNodes].filter((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (nodes.length) { nodes[0].nodeValue = text + ' '; nodes.slice(1).forEach((n) => { n.nodeValue = ''; }); } else b.prepend(document.createTextNode(text + ' '));
    for (const n of b.querySelectorAll('span')) if (/^[\s↗→]*$/.test(n.textContent) === false) n.textContent = '';
  }
  function setBusy(form, st, busy) {
    st.busy = busy;
    const b = form.querySelector('[type="submit"]');
    form.setAttribute('aria-busy', String(busy));
    if (b) {
      b.disabled = busy;
      b.setAttribute('aria-busy', String(busy));
      buttonText(b, busy ? MSG.sending : (b.dataset.enqLabel || 'Send'));
    }
  }
  function showSuccess(form, st) {
    const type = st.type;
    const text = type === 'quotation' ? MSG.thanksQuotation : (type === 'consultant' || type === 'partner' || type.startsWith('careers')) ? MSG.thanksApplication : MSG.thanksGeneral;
    const panel = make('div', { class: 'enq-success', role: 'status', tabindex: '-1', 'data-enq-success': true }, [
      make('h3', { text: MSG.thanks }), make('p', { text }),
      type === 'quotation'
        ? make('button', { type: 'button', class: 'button', 'data-co-close': true, text: MSG.close })
        : make('button', { type: 'button', class: 'button outline', 'data-enq-again': true, text: MSG.again }),
    ]);
    form.append(panel);
    form.classList.add('enq-sent');
    panel.focus({ preventScroll: true });
    // The form above collapses, so the page gets shorter: bring the confirmation to the middle of the screen at once.
    // The site's CSS asks for smooth scrolling; older browsers only know 'auto' / 'smooth' and throw on 'instant'.
    try { panel.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (_) { panel.scrollIntoView({ block: 'center' }); }
  }

  // ------------------------------------------------------------------ reading a form
  function values(form) {
    const v = {};
    for (const [k, val] of new FormData(form).entries()) if (typeof val === 'string') v[k] = val;
    for (const k of ['consent', 'marketing_consent', 'invoice']) v[k] = Boolean(form.elements[k] && form.elements[k].checked);
    return v;
  }
  function context(form, st, v) {
    const ctx = { language: lang(), page: location.pathname, token: st.token, submissionId: st.submissionId, market: v.tst_market };
    if (st.type === 'quotation') {
      /* global coDraft, coCourse, coModeLabel, coMoney, coPrice */
      const draft = typeof coDraft !== 'undefined' ? coDraft : null;
      const c = draft && typeof coCourse === 'function' ? coCourse(draft.id) : null;
      const currency = (form.elements.currency && form.elements.currency.value) || (draft && draft.currency) || 'VND';
      const mode = (form.elements.mode && form.elements.mode.value) || (draft && draft.mode) || '';
      ctx.course = c ? c.title : '';
      ctx.courseRef = c && draft ? String(draft.id) : '';
      ctx.format = c && typeof coModeLabel === 'function' ? coModeLabel(c, mode) : mode;
      ctx.currency = currency;
      ctx.market = currency === 'PKR' ? 'pk' : 'vn';
      const price = draft && typeof coPrice === 'function' ? coPrice(draft.id, mode, currency) : null;
      ctx.fee = price != null && price > 0 && typeof coMoney === 'function' ? coMoney(price, currency) : '';
    } else if (st.type === 'course_interest') {
      // The course list is built from communityCourseOptions() in the same order (community.js); the option text may be
      // translated on Vietnamese pages, so the reference comes from the chosen position, not the text.
      /* global communityCourseOptions, courses */
      const sel = form.elements.course;
      const list = typeof communityCourseOptions === 'function' ? communityCourseOptions() : [];
      const o = sel && sel.options && sel.options.length === list.length && sel.selectedIndex >= 0 ? list[sel.selectedIndex] : null;
      const training = o && typeof courses !== 'undefined' && Array.isArray(courses) && courses.some((c) => c.id === o.id);
      ctx.courseRef = o ? (training ? 'training:' + o.id : String(o.id)) : '';
    }
    return ctx;
  }

  // ------------------------------------------------------------------ sending
  async function onSubmit(e) {
    const form = e.target;
    const st = form instanceof HTMLFormElement ? states.get(form) : null;
    if (!st) return; // not an online form: its own (email-draft) handler runs as before
    if (form.dataset.enqFallback === '1') { delete form.dataset.enqFallback; return; } // the visitor chose the email draft
    e.preventDefault();
    e.stopPropagation();
    if (st.busy) return; // one request at a time
    const stage2 = st.type === 'quotation' ? form.querySelector('[data-co-stage="2"]') : null;
    if (stage2 && stage2.hidden) {
      // Enter pressed in a first-step field: go to the review step, as "Review & payment" does (consent and the check are there).
      if (form.reportValidity() && typeof coStage === 'function') coStage(2); // global from course-checkout.js
      return;
    }
    clearErrors(form);
    hideAlert(form);
    const v = values(form);
    if (!v.consent) {
      const c = fieldError(form, 'consent', MSG.consentRequired);
      showAlert(form, MSG.consentRequired, { focus: false });
      if (c) c.focus();
      return;
    }
    const ctx = context(form, st, v);
    const payload = buildPayload(st.type, v, ctx);
    if ((payload.message || '').length > MAX_MESSAGE) {
      const c = fieldError(form, 'message', MSG.tooLong);
      showAlert(form, MSG.tooLong, { focus: false });
      if (c) c.focus();
      return;
    }
    if (!st.token) {
      showAlert(form, MSG.verifyFirst, { kind: 'verifyFirst' });
      renderWidget(form, st);
      return;
    }
    setBusy(form, st, true);
    let res = null;
    try { res = await request('POST', apiBase() + INTAKE, payload, 20000); } catch (_) { res = null; }
    setBusy(form, st, false);
    const out = outcome(res);
    switch (out.kind) {
      case 'success':
        form.reset();
        st.submissionId = uuid();
        st.marketTouched = false;
        resetWidget(st);
        showSuccess(form, st);
        break;
      case 'invalid': {
        // Validation runs before Turnstile on the server, so the visitor's token is still unused.
        let first = null;
        for (const [field, text] of Object.entries(out.errors)) {
          const c = fieldError(form, field, String(text));
          if (c && !first) first = c;
        }
        const general = Object.entries(out.errors).filter(([f]) => !FIELD_FOR[f]).map(([, t]) => String(t));
        showAlert(form, general[0] || MSG.invalid, { focus: false });
        if (first && st.type === 'quotation' && first.closest('[data-co-stage="1"]') && typeof coStage === 'function') coStage(1); // global from course-checkout.js
        if (first) first.focus();
        break;
      }
      case 'verify':
        resetWidget(st);
        showAlert(form, MSG.verify, { kind: 'verify' });
        break;
      case 'rate': {
        resetWidget(st);
        const at = out.retryAfter ? new Date(Date.now() + out.retryAfter * 1000).toLocaleTimeString(lang() === 'vi' ? 'vi-VN' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
        showAlert(form, MSG.rate, { retryAt: at });
        break;
      }
      case 'too_large': {
        const c = fieldError(form, 'message', MSG.tooLong);
        showAlert(form, MSG.tooLong, { focus: false });
        if (c) c.focus();
        break;
      }
      case 'verify_unavailable':
        resetWidget(st);
        showAlert(form, MSG.verifyUnavailable);
        break;
      case 'unavailable':
        resetWidget(st);
        showAlert(form, MSG.unavailable, { fallback: true });
        break;
      case 'network':
        // The same submission id is kept: if the request did arrive, a retry is recognised and not stored twice.
        resetWidget(st);
        showAlert(form, MSG.network, { fallback: true });
        break;
      default:
        resetWidget(st);
        showAlert(form, MSG.error, { fallback: true });
    }
  }
  document.addEventListener('submit', onSubmit, true);

  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    const again = t.closest('[data-enq-again]');
    if (again) {
      const form = again.closest('form');
      form.classList.remove('enq-sent');
      again.closest('[data-enq-success]').remove();
      hideAlert(form);
      const first = form.querySelector('input:not([type="hidden"]):not([tabindex="-1"]),select,textarea');
      if (first) first.focus();
      return;
    }
    const fb = t.closest('[data-enq-fallback]');
    if (fb) {
      // Hand over to the form's original email-draft handler, without the online-only fields.
      const form = fb.closest('form');
      const added = [...form.querySelectorAll('[name="website"],[name="tst_market"],[name="marketing_consent"],[name="cf-turnstile-response"],.enq-block [name="consent"]')];
      added.forEach((c) => { c.disabled = true; });
      form.dataset.enqFallback = '1';
      try {
        if (typeof form.requestSubmit === 'function') form.requestSubmit(form.querySelector('[type="submit"]'));
        else if (form.reportValidity()) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      } finally {
        delete form.dataset.enqFallback;
        setTimeout(() => added.forEach((c) => { c.disabled = false; }), 0);
      }
    }
  });

  // ------------------------------------------------------------------ finding forms (pages re-render on navigation)
  let queued = false;
  function scan() {
    queued = false;
    for (const form of live) {
      if (form.isConnected) continue;
      const st = states.get(form);
      if (st && st.widgetId != null && global.turnstile) { try { global.turnstile.remove(st.widgetId); } catch (_) { /* gone */ } }
      live.delete(form);
    }
    const forms = FORM_IDS.flatMap((id) => [...document.querySelectorAll('form#' + id)]).filter((f) => !states.has(f));
    if (!forms.length) {
      // Course pages open the registration dialog on demand: read the settings early so it is ready at once.
      if (!cfgPromise && document.querySelector('[data-course-checkout]')) loadConfig();
      return;
    }
    loadConfig().then((c) => { if (c.accepting) forms.forEach((f) => { if (f.isConnected) decorate(f); }); });
  }
  new MutationObserver(() => { if (!queued) { queued = true; queueMicrotask(scan); } }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})(typeof window !== 'undefined' ? window : globalThis);
