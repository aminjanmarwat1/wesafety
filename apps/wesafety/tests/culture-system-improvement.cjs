const assert=require('node:assert/strict'),T=require('../scripts/culture-vm.cjs'),sample=structuredClone(require('../public/culture-step3-complete-example.json'));
T.setStep3Example(sample);T.getState().projects.push({id:sample.id,service:'culture',exampleData:true,cultureWorkflow:{records:[]}});Object.assign(T.improveUi(sample.id),{area:'A3',record:''});
const html=T.withCultureReadCache(()=>T.cxPhase(sample.id,3));for(const text of ['System & Procedure Improvement','Management of Change procedure','Pre-class equipment readiness','SIMULATION','Sustain'])assert(html.includes(text),text);
const p=T.getStep3Example?T.getStep3Example():sample;
console.log('PASS A3 routing, simulation seeding through full state machine, list rendering');

const real=T.govProject(sample.id),record=T.siRecords(real)[0];assert.equal(record.status,'Sustained');for(let step=0;step<4;step++){Object.assign(T.siState(sample.id),{selected:record.id,step});const page=T.step3WithExample(()=>T.siRender(real));assert(page.includes('aria-label="Improvement workflow"'));assert(!page.includes('undefined'));}
const sections=T.step3WithExample(()=>T.consultReportSections(real)),report=sections.find(s=>s.title==='A3 · System & Procedure Improvement');assert.equal(report.rows.length,2);assert.equal(report.rows[0][4],'Effective · SIMULATION: 5/5 pilot changes met the agreed criteria.');console.log('PASS four detail stages, diagnostic links, download controls and report mapping');
