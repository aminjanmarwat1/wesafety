const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const events = {};
const ctx = {
  ui: {}, document: { head: { insertAdjacentHTML() {} }, addEventListener(n, fn) { events[n] = fn; } },
  rerender() {}, esc: x => String(x).replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  CULTURESAFE_LEVEL_COLORS: { 1: '#9A6600', 2: '#FF2929', 3: '#FE9900', 4: '#FFFF01', 5: '#008001' },
  decisionRows: p => p.rows,
  surveyResultSnapshot: p => ({ dimensions: p.rows.map(d => ({ id: d.id, roles: { m: { level: 5 }, s: { level: 4 }, w: { level: 3 } } })), groups: { m: { name: 'Senior Leadership' }, s: { name: 'Managers and Supervisors' }, w: { name: 'Workers' } } }),
  cultureReportVisuals: () => ({ figures: [{ id: 'decisions', type: 'bars' }, { id: 'other', type: 'donut' }] }),
  cultureChartSvg: () => 'LEGACY CHART',
  cultureClientReport: r => r
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/culture-survey-results.js'), 'utf8').split('\n').find(line => line.startsWith('function surveyLevelPyramid(')), ctx);
ctx.TST_LEVEL_NAMES = ['', 'Reactive', 'Participative', 'Proactive', 'Progressive', 'Exemplary'];
vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/culture-level-reference-colors.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/culture-level-profile.js'), 'utf8'), ctx);
const row = (id, level, changes = {}) => ({ id, name: 'Dimension ' + id, current: true, requests: [],
  conclusion: { level, rationale: 'Survey and verified sources support this dimension.', by: 'Consultant', at: '2026-10-15' },
  levels: [1, 2, 3, 4, 5].map(n => ({ level: n, status: n === level ? 'Y' : 'U' })), ...changes });
const p = { id: 'QA', exampleData: true, rows: [
  row('A1D1', 3), row('A1D2', 4), row('A1D3', 4),
  row('STALE', 5, { current: false }), row('REQUEST', 5, { requests: [{ id: 'missing' }] }),
  row('UNSUPPORTED', 5, { levels: [{ level: 5, status: 'U' }] }),
  row('NO-RATIONALE', 5, { conclusion: { level: 5, rationale: ' ' } })
] };
const before = JSON.stringify(p), f = ctx.cultureProfileFigure(p);
assert.equal(f.total, 3); assert.equal(f.pending, 4);
assert.equal(f.rows.find(r => r.level === 4).values[0], 2);
assert.equal(f.rows.find(r => r.level === 5).values[0], 0);
assert(f.note.includes('do not assign one overall company Level'));
assert.equal(ctx.cultureLevelMeaning(3).name, 'Proactive');
assert.equal(ctx.cultureLevelMeaning(3, 'hudson').name, 'Calculative');
assert.equal(ctx.cultureLevelMeaning(0), null);
const ref = ctx.cultureReferenceFigure('hudson');
assert(ref.referenceOnly && ref.rows.every(r => r.values === null));
assert.equal(ref.rows[0].label, '5 · Generative');
assert.equal(ref.rows[4].label, '1 · Pathological');
const svg = ctx.cultureChartSvg(f);
assert.equal((svg.match(/<polygon /g) || []).length, 5);
assert(svg.includes('3 / 7 confirmed') && svg.includes('2 confirmed dimensions'));
assert(!svg.includes('Calculative') && !svg.includes('Generative'));
assert.equal(ctx.cultureChartSvg({ type: 'donut' }), 'LEGACY CHART');
const unsafe = ctx.cultureChartSvg({ ...f, title: '<script>', rows: [{ ...f.rows[0], meaning: '<script>alert(1)</script>' }] });
assert(!unsafe.includes('<script>'));
const r = ctx.cultureClientReport({ kind: 'assessment', clientSummary: true, figures: [f], sections: [{
  title: 'Evidence and consultant conclusions', paragraphs: [], rows: [['A1D1', '3', 'Reason']]
}] }, p);
assert.equal(r.levelProfile.overallLevel, null);
assert.equal(r.levelProfile.confirmed.length, 3);
assert(r.sections[0].paragraphs.join(' ').includes('Proactive'));
assert(r.sections[0].rows[0][1].includes('Proactive'));
const reportLadder = r.figures.find(f => f.id === 'decisions');
assert.equal(reportLadder.framework, 'culturesafe');
assert(!reportLadder.referenceOnly);assert.equal(reportLadder.total,3);
assert.equal(r.referenceFramework, undefined);
assert.equal(r.levelProfile.framework, 'culturesafe');
assert.equal(r.levelProfile.confirmed[0].levelName, 'Proactive', 'Stored CultureSAFE Level 3 must not become Hudson Calculative');
const frozen = { ...r, frozen: true }, frozenBefore = JSON.stringify(frozen);
p.rows = [row('NEW', 5)];
assert.equal(JSON.stringify(ctx.cultureClientReport(frozen, p)), frozenBefore, 'Saved result must not read current decisions');
p.rows = JSON.parse(before).rows;
const selected = ctx.surveyLevelPyramid(p, p.rows[0], 3);
assert(selected.includes('Consultant-confirmed') && selected.includes('Consultant rationale'));
const main = selected.split('</section>')[0];
assert(main.includes('CultureSAFE dimension profile'));
assert.equal((selected.match(/class="survey-level-pyramid"/g) || []).length, 1);
assert(!selected.includes('culture-hudson-ladder'));
assert.equal((selected.match(/<svg /g) || []).length, 1, 'The only SVG is the decision icon, not a second chart');
assert(main.includes('data-choice-state="confirmed"') && main.includes('data-decision-icon="shield-check"'));
assert(main.includes('width:24px;height:24px;min-width:24px;max-width:24px;margin:0'));
assert(main.includes('Survey: Senior Leadership') && main.includes('Evidence:'));
assert(selected.indexOf('CultureSAFE dimension profile') < selected.indexOf('<details'));
assert(selected.includes('CultureSAFE · Consultant-confirmed Level 3 · Proactive'));
const proposed = ctx.surveyLevelPyramid(p, p.rows[0], '2');
assert.equal((proposed.match(/class="culture-decision-marker"/g) || []).length, 1);
assert(proposed.includes('data-culture-level="2"') && proposed.includes('data-choice-state="proposed"'));
assert(proposed.includes('data-decision-icon="selection-target"'));
assert(proposed.includes('Selected · not confirmed Level 2 · Participative'));
assert(!proposed.includes('Consultant-confirmed'));
assert(!ctx.surveyLevelPyramid(p, p.rows[0], 0).includes('class="culture-decision-marker"'));
const stale = ctx.surveyLevelPyramid(p, p.rows[3], 5);
assert(stale.includes('data-choice-state="review"') && stale.includes('Review required'));
assert(stale.includes('data-decision-icon="review-clock"'));
ctx.focusedDraft = () => ({ level: 3, rationale: 'Unsaved changed rationale' });
assert(ctx.surveyLevelPyramid(p, p.rows[0], 3).includes('data-choice-state="proposed"'));
delete ctx.focusedDraft;
assert(ctx.cultureLevelGuidePanel(p).includes('have not been converted into Hudson levels'));
assert.equal(JSON.stringify(p), before, 'Rendering and reference selection must not alter source records');
assert.equal(ctx.cultureProfileFigure({ id: 'EMPTY', rows: [] }).total, 0);
if (process.env.CULTURE_PROFILE_QA_DIR) {
  fs.mkdirSync(process.env.CULTURE_PROFILE_QA_DIR, { recursive: true });
  fs.writeFileSync(path.join(process.env.CULTURE_PROFILE_QA_DIR, 'profile.svg'), svg);
  fs.writeFileSync(path.join(process.env.CULTURE_PROFILE_QA_DIR, 'hudson.svg'), ctx.cultureProfileSvg(ref));
}
console.log('PASS: supported current decisions only; stale, unresolved and unsubstantiated conclusions excluded; separate framework names; escaped SVG; immutable saved reports; no project mutation.');
