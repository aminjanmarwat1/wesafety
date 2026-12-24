const assert=require('node:assert/strict'),T=require('../scripts/culture-vm.cjs'),p=structuredClone(require('../public/culture-step3-complete-example.json'));
T.setStep3Example(p);T.getState().projects.push({id:p.id,service:'culture',exampleData:true,cultureWorkflow:{records:[]}});
for(const dim of ['A2D1','A2D2','A2D3']){
 Object.assign(T.govUi(p.id),{open:true,dimension:dim,selected:'',editing:false});
 const html=T.govRender(p);assert(!html.includes('data-act="gov-stage"'));assert(!html.includes('Earlier Governance'));assert(!html.includes('retained history'));
 if(dim==='A2D1'){assert(html.includes('Hoshin Kanri'));continue;}
 for(const x of p.cultureGovernanceTools.records)assert.equal(html.includes('data-id="'+x.id+'"'),T.govDimension(p,x)===dim);
 const form=T.govEditor(p);assert(!form.includes('Commit ·'));assert(!form.includes('Plan ·'));
}
T.govUi(p.id).dimension='A2D1';for(const view of ['strategy','targets','actions']){T.hsUi(p.id).view=view;assert(T.govRender(p).includes(view==='strategy'?'Objectives & KPIs':view==='targets'?'YTD through':'Action Plan'));}
const sections=T.step3WithExample(()=>T.consultReportSections(p));assert(sections.some(s=>s.title==='A2D1 · Hoshin Kanri strategy deployment'));assert(sections.some(s=>s.title==='A2D1 · HSE objectives and targets'&&s.rows.length===4));
console.log('PASS diagnosis groups, Hoshin views, monthly data, no legacy workflow and linked reports.');
