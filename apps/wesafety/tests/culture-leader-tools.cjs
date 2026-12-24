const assert=require('node:assert/strict'),T=require('../scripts/culture-vm.cjs'),p=structuredClone(require('../public/culture-step3-complete-example.json'));
T.setStep3Example(p);T.getState().projects.push({id:p.id,service:'culture',exampleData:true,cultureWorkflow:{records:[]}});
for(const type of ['standup','walk','dashboard','escalation','incident','hold','recognition','coaching']){const html=T.lsActivityTools(p,type);assert(!html.includes('#/ptw'));assert(!html.includes('undefined'));}
assert(T.lsActivityTools(p,'walk').includes('Listen'));assert(T.lsActivityTools(p,'incident').includes('#/incident'));assert(T.lsActivityTools(p,'recognition').includes('SIM-CARD-001'));assert(!T.lsActivityTools(p,'recognition').includes('SIM-CARD-002'));assert(T.lsActivityTools(p,'coaching').includes('/engagement/4'));assert(T.lsActivityTools(p,'coaching').includes('#/train'));
assert(T.lsActivityTools(p,'dashboard').includes('Health &amp; Safety')||T.lsActivityTools(p,'dashboard').includes('Health & Safety'));
assert.equal(T.lsOperationalSources({id:'OTHER',clientId:''}).length,0);
T.getState().inc=[{id:'private',clientId:'DIFFERENT',title:'Do not disclose'}];assert(!JSON.stringify(T.lsOperationalSources({id:'OTHER',clientId:'TARGET'})).includes('Do not disclose'));
const u=T.lsUi(p.id);Object.assign(u,{form:'record',id:'shared-walk',day:'2026-10-12'});const form=T.lsOpenForm(p);for(const name of ['location','participants','goodPractice','feedbackDue','sourceReference'])assert(form.includes('name="'+name+'"'));
console.log('PASS operational source mapping, customer isolation, recognition candidates, Step 4/training links, Gemba fields and no PTW in A1');
