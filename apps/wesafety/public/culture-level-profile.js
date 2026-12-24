/* One interactive CultureSAFE assessment ladder; Hudson is explained separately as a text reference. */
const CULTURE_LEVEL_GUIDES = {
  culturesafe: {
    id: 'culturesafe', version: 'supplied-guide-2026-10-14', name: 'CultureSAFE',
    source: 'Supplied CultureSAFE User Guide, page 6; Evidence Based Assessment Form, Verification Interview.',
    levels: {
      1: { name: 'Reactive', meaning: 'Safety initiatives are mainly directed by management.' },
      2: { name: 'Participative', meaning: 'Employees take part in safety activities and improvement initiatives.' },
      3: { name: 'Proactive', meaning: 'Employees consider safety and health issues during their everyday work.' },
      4: { name: 'Progressive', meaning: 'Responsibility for safety and health is shared widely across the organisation.' },
      5: { name: 'Exemplary', meaning: 'Safety and health are embedded as values that are not traded away.' }
    }
  },
  hudson: {
    id: 'hudson', version: 'reference-only-2026-10-15', name: 'Hudson / Hearts and Minds',
    source: 'Energy Institute, Understanding your HSE culture.',
    url: 'https://heartsandminds.energyinst.org/toolkit/UYC',
    levels: {
      1: { name: 'Pathological', meaning: 'Attention centres on avoiding penalties rather than managing safety.' },
      2: { name: 'Reactive', meaning: 'Safety receives attention mainly after an incident.' },
      3: { name: 'Calculative', meaning: 'Procedures, systems and measured performance dominate safety management.' },
      4: { name: 'Proactive', meaning: 'People anticipate problems and act before harm occurs.' },
      5: { name: 'Generative', meaning: 'Safety is part of everyday decisions, with open reporting and continuous learning.' }
    }
  }
};

function cultureLevelMeaning(level, framework = 'culturesafe') {
  return CULTURE_LEVEL_GUIDES[framework]?.levels[Number(level)] || null;
}

function cultureProfileRows(p) {
  return decisionRows(p).filter(d => d.current && !d.requests.length &&
    String(d.conclusion?.rationale || '').trim() &&
    d.levels.some(l => Number(l.level) === Number(d.conclusion?.level) && l.status === 'Y'));
}

function cultureProfileFigure(p) {
  const all = decisionRows(p), current = cultureProfileRows(p);
  return {
    id: 'decisions', type: 'culture-pyramid', framework: 'culturesafe',
    frameworkVersion: CULTURE_LEVEL_GUIDES.culturesafe.version,
    title: 'CultureSAFE confirmed dimension profile',
    note: `${current.length} of ${all.length} dimensions have a current, supported consultant conclusion. ` +
      'The tiers show how confirmed dimensions are distributed. They do not assign one overall company Level. ' +
      (p.exampleData ? 'Fictional test assessment. ' : '') + CULTURE_LEVEL_GUIDES.culturesafe.source,
    rows: [5, 4, 3, 2, 1].map(level => ({
      level, label: `${level} · ${cultureLevelMeaning(level).name}`,
      meaning: cultureLevelMeaning(level).meaning,
      values: [current.filter(d => Number(d.conclusion.level) === level).length],
      dimensions: current.filter(d => Number(d.conclusion.level) === level).map(d => d.id),
      color: CULTURESAFE_LEVEL_COLORS[level]
    })),
    series: ['Confirmed dimensions'], total: current.length, pending: all.length - current.length,
    max: all.length, unit: 'dimensions'
  };
}

function cultureReferenceFigure(framework) {
  const guide = CULTURE_LEVEL_GUIDES[framework] || CULTURE_LEVEL_GUIDES.culturesafe;
  return {
    id: 'level-guide', type: 'culture-pyramid', framework: guide.id, referenceOnly: true,
    title: guide.name + ' level guide', note: guide.source,
    rows: [5, 4, 3, 2, 1].map(level => ({ level, label: `${level} · ${guide.levels[level].name}`,
      meaning: guide.levels[level].meaning, values: null, color: CULTURESAFE_LEVEL_COLORS[level] })),
    series: [], unit: 'reference'
  };
}

function cultureHudsonFigure() {
  return { ...cultureReferenceFigure('hudson'), id: 'decisions',
    title: 'Hudson’s Safety Culture Ladder',
    frameworkVersion: CULTURE_LEVEL_GUIDES.hudson.version,
    note: 'Hudson reference stages. A Hudson classification has not been assessed. Recorded CultureSAFE conclusions use a different scale and are shown separately.' };
}

function cultureProfileSvg(f) {
  const E = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  const text = (x, y, value, size, color = '#203b53') => `<text x="${x}" y="${y}" text-anchor="middle" font-size="${size}" fill="${color}">${E(value)}</text>`;
  const wrap = (value, max = 66) => {
    const lines = [];
    for (const word of String(value).split(' ')) {
      if (!lines.length || (lines.at(-1) + ' ' + word).length > max) lines.push(word);
      else lines[lines.length - 1] += ' ' + word;
    }
    return lines;
  };
  let body = '<rect width="800" height="520" fill="white"/>';
  f.rows.forEach((r, i) => {
    const y = 16 + i * 92, left = 142 - i * 27, bottomLeft = left - 24, right = 800 - left;
    const count = Number(r.values?.[0] || 0), color = [1, 5].includes(r.level) ? '#fff' : '#161616';
    body += `<polygon points="${left},${y} ${right},${y} ${800 - bottomLeft},${y + 85} ${bottomLeft},${y + 85}" fill="${E(r.color)}" stroke="${count && !f.referenceOnly ? '#203b53' : 'white'}" stroke-width="${count && !f.referenceOnly ? 2.5 : 1}"/>`;
    body += text(400, y + 23, r.label, 18, color);
    wrap(r.meaning, i === 0 ? 60 : 69).forEach((line, j) => { body += text(400, y + 43 + j * 15, line, 12, color); });
    if (!f.referenceOnly) body += text(400, y + 75, count ? `${count} confirmed dimension${count === 1 ? '' : 's'}` : 'No confirmed dimensions', 12, color);
  });
  body += text(400, 499, f.referenceOnly ? 'Reference descriptions only · no assessment result' : `${f.total} / ${f.max} confirmed · ${f.pending} awaiting confirmation or review`, 13);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520" viewBox="0 0 800 520" role="img" aria-label="${E(f.title)}"><title>${E(f.title)}</title><desc>${E(f.note)}</desc><g font-family="Arial, sans-serif">${body}</g></svg>`;
}

function cultureLevelGuidePanel() {
  return `<details class="culture-level-guide"><summary>About the assessment scale</summary><p>The chart and level selector use the supplied CultureSAFE evidence criteria.</p><p>Hudson reference names: 1 · Pathological; 2 · Reactive; 3 · Calculative; 4 · Proactive; 5 · Generative. CultureSAFE scores and conclusions have not been converted into Hudson levels.</p></details>`;
}

function cultureDecisionMarker(state, label) {
  const name = state === 'confirmed' ? 'shield-check' : state === 'review' ? 'review-clock' : 'selection-target';
  const drawing = state === 'confirmed' ? '<path d="M12 3 4.5 6v5.5c0 4.5 3.3 7.6 7.5 9.5 4.2-1.9 7.5-5 7.5-9.5V6L12 3Z"/><path d="m8 12 2.7 2.7L16 9.4"/>' :
    state === 'review' ? '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>' :
    '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>';
  return `<span class="culture-decision-marker" data-choice-state="${state}" role="img" aria-label="${esc(label)}"><svg data-decision-icon="${name}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" style="display:block;width:24px;height:24px;min-width:24px;max-width:24px;margin:0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg></span>`;
}

const cultureProfilePyramidBase = surveyLevelPyramid;
surveyLevelPyramid = function(p, d, selected) {
  selected = Number(selected);
  const meaning = cultureLevelMeaning(selected);
  const draft = typeof focusedDraft === 'function' ? focusedDraft(p, d.id) : null;
  const draftChanged = !!draft && (Number(draft.level) !== Number(d.conclusion?.level) ||
    String(draft.rationale || '').trim() !== String(d.conclusion?.rationale || '').trim());
  const confirmed = !draftChanged && cultureProfileRows(p).some(row => row.id === d.id && Number(row.conclusion.level) === selected);
  const stale = !d.current && Number(d.conclusion?.level) === selected;
  const state = confirmed ? 'confirmed' : stale ? 'review' : 'proposed';
  const label = confirmed ? 'Consultant-confirmed' : stale ? 'Review required' : 'Selected · not confirmed';
  let html = cultureProfilePyramidBase(p, d, selected)
    .replace('Five-Level Culture Profile', 'CultureSAFE dimension profile')
    .replace(/ · Consultant (confirmed|proposal)/g, ' · ' + label)
    .replace(/<span class="culture-level-choice-icon"[^>]*>[\s\S]*?<\/svg><\/span>/g,
      cultureDecisionMarker(state, label));
  const explanation = meaning ? `<section class="culture-level-meaning" data-culture-framework="culturesafe" aria-live="polite"><p>CultureSAFE · ${label} Level ${selected} · ${esc(meaning.name)}</p><p>${esc(meaning.meaning)}</p><p class="small muted">Interpretation applies to ${esc(d.id + ' · ' + d.name)} within the assessed scope.</p>${confirmed ? `<p><span class="muted">Consultant rationale:</span> ${esc(d.conclusion.rationale)}</p>` : ''}</section>` : '';
  return html + explanation + cultureLevelGuidePanel();
};

const cultureProfileVisualsBase = cultureReportVisuals;
cultureReportVisuals = function(p, kind) {
  const r = cultureProfileVisualsBase(p, kind);
  if (r.figures.some(f => f.id === 'decisions')) r.figures = r.figures.map(f => f.id === 'decisions' ? cultureProfileFigure(p) : f);
  return r;
};

const cultureProfileChartBase = cultureChartSvg;
cultureChartSvg = function(f) { return f.type === 'culture-pyramid' ? cultureProfileSvg(f) : cultureProfileChartBase(f); };

const cultureProfileClientBase = cultureClientReport;
cultureClientReport = function(r, p) {
  const result = cultureProfileClientBase(r, p);
  if (result.frozen || !['assessment', 'results', 'project'].includes(result.kind)) return result;
  const current = cultureProfileRows(p);
  result.levelProfile = {
    framework: 'culturesafe', version: CULTURE_LEVEL_GUIDES.culturesafe.version,
    overallLevel: null, confirmed: current.map(d => ({ dimension: d.id, name: d.name,
      level: d.conclusion.level, levelName: cultureLevelMeaning(d.conclusion.level).name,
      meaning: cultureLevelMeaning(d.conclusion.level).meaning, rationale: d.conclusion.rationale,
      by: d.conclusion.by, at: d.conclusion.at }))
  };
  const section = result.sections.find(s => s.title === 'Evidence and consultant conclusions' || s.title === 'Consultant decisions');
  if (section && current.length) {
    section.paragraphs.push('Recorded CultureSAFE conclusions: ' + [1, 2, 3, 4, 5]
      .filter(l => current.some(d => Number(d.conclusion.level) === l))
      .map(l => `Level ${l} · ${cultureLevelMeaning(l).name} (${current.filter(d => Number(d.conclusion.level) === l).length} dimensions): ${cultureLevelMeaning(l).meaning}`).join(' '));
    section.paragraphs.push('These conclusions apply to the individual dimensions and assessment scope. A single overall company Level has not been established.');
    if (result.clientSummary) section.rows = section.rows.map(row => [row[0], `${row[1]} · ${cultureLevelMeaning(row[1])?.name || ''}`, row[2]]);
  }
  const figure = cultureProfileFigure(p);
  result.figures = [...(result.figures || []).filter(f => f.id !== 'decisions'), figure];
  delete result.referenceFramework;
  if (section && result.clientSummary && !section.figureIds?.includes('decisions')) section.figureIds = [...(section.figureIds || []), 'decisions'];
  return result;
};

document.head.insertAdjacentHTML('beforeend', '<style>.culture-level-meaning{background:#f3f7fa;border-left:3px solid #285979;padding:12px 16px;margin:12px 0}.culture-level-meaning p{margin:6px 0}.culture-level-guide{margin:12px 0;padding:12px;border:1px solid #dce6ee;border-radius:8px}.culture-level-guide summary{cursor:pointer}.culture-level-guide label{margin-top:12px;display:block;max-width:430px}.culture-level-guide svg{display:block;width:100%;max-width:800px;height:auto;margin:14px auto}.culture-level-guide h3{font-weight:400}</style>');
document.head.insertAdjacentHTML('beforeend', '<style>.survey-pyramid-tier>span{display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap;font-weight:400}.survey-pyramid-tier .culture-decision-marker{display:inline-flex;align-items:center;justify-content:center;flex:0 0 36px;box-sizing:border-box;width:36px;min-width:36px;height:36px;min-height:36px;line-height:1;border:2px solid #fff;border-radius:50%;background:#203b53;color:#fff;font-weight:400;vertical-align:middle}.survey-pyramid-tier .culture-decision-marker[data-choice-state="proposed"]{border-style:dashed}.survey-pyramid-tier .culture-decision-marker[data-choice-state="review"]{background:#654410}.survey-pyramid-tier.selected{box-shadow:inset 0 3px #203b53,inset 0 -3px #203b53}</style>');
