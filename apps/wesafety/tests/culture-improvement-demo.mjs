import assert from 'node:assert/strict';
import fs from 'node:fs';
import {seedImprovementDemo,IMPROVEMENT_DEMO_VERSION} from '../lib/culture-improvement-demo.mjs';
import {pdcaAction} from '../lib/culture-pdca.mjs';
const original=JSON.parse(fs.readFileSync(new URL('../lib/tst-complete-simulation.json',import.meta.url))),actor={userId:'owner',email:'owner@example.test'};
const p=seedImprovementDemo(original,actor);assert.equal(p.cultureImprovementDemo.programmes,18);assert.equal(p.cultureImprovementDemo.tasks,74);assert.equal(p.cultureImprovementDemo.version,IMPROVEMENT_DEMO_VERSION);assert.equal(seedImprovementDemo(p,actor),p);
for(const k of ['cultureEvidence','culture7','cultureEnterpriseScenario','cultureReportPack','culturePhaseReports'])assert.deepEqual(p[k],original[k]);
for(const id of p.cultureImprovementDemo.programmeIds){const w=p.culturePDCA[id];assert(w.plan.baseline&&w.plan.target&&w.plan.resources);assert(w.planApproval.simulated);assert(w.check.note&&w.decision.nextOwner);for(const t of w.tasks){assert.equal(t.status,'Reviewed');assert(t.sessions[0].attachment.text.includes('SIMULATED'));assert.equal(t.sessions[0].attachment.text.split('\n').length,12);assert(t.review.simulated);}}
const preserved=structuredClone(original),id=preserved.cultureWorkflow.records.find(r=>r.kind==='programmes').id;preserved.culturePDCA={[id]:{real:'Do not overwrite'}};const result=seedImprovementDemo(preserved,actor);assert.deepEqual(result.culturePDCA[id],preserved.culturePDCA[id]);assert.equal(result.cultureImprovementDemo.programmes,17);
assert.throws(()=>seedImprovementDemo({...original,id:'REAL-PROJECT'},actor),/restricted/);assert.throws(()=>pdcaAction(original,actor,'client',{operation:'toolkit-demo'}),/owner/);
const empty={id:original.id,exampleData:true,cultureWorkflow:{records:[]}};const six=seedImprovementDemo(empty,actor);assert.equal(six.cultureImprovementDemo.programmes,6);assert.equal(six.cultureImprovementDemo.tasks,25);assert(!six.cultureEvidence);
fs.writeFileSync('/tmp/tst-step3-seeded-test.json',JSON.stringify(p));
console.log('PASS 18 programmes / 74 guided tasks, 6-pillar fallback, evidence files, simulated approvals, idempotence, owner-only scope and preserved assessment/existing work.');
