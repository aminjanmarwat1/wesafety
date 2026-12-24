import baseline from './tst-evidence-example-data.mjs';
const clone=x=>JSON.parse(JSON.stringify(x));
export function upgradeTstDecisionExample(payload){
 const p=payload.projects?.find(x=>x.id==='TST-EXAMPLE-2026-001'&&x.exampleData);
 if(!p||p.cultureDecisionExampleVersion==='TST-DECISION-EXAMPLE-v1')return false;
 const e=p.cultureEvidence;e.requests??=[];
 const contrary={id:'EX-DECISION-COUNTER-A6D2',kind:'Interview',title:'EXAMPLE · contradictory reporting feedback',date:'2026-10-13',scope:'SYNTHETIC · Workers · three fictional reporting examples',content:'SYNTHETIC EXAMPLE ONLY. Three fictional workers said they received no feedback after reporting concerns. This conflicts with the general interview claim that feedback is routine. Further records and supervisor clarification are required for A6D2.',by:'example-assessor',at:'2026-10-14T04:00:00.000Z'};
 if(!e.sources.some(x=>x.id===contrary.id))e.sources.push(contrary);
 for(const [dimension,status] of [['A3D1','U'],['A6D2','N']]){
  const id=Object.keys(baseline.evidence.ratings).find(id=>id.startsWith(dimension+'-')&&baseline.evidence.ratings[id].status==='Y');
  if(id&&JSON.stringify(e.ratings[id])===JSON.stringify(baseline.evidence.ratings[id])){
   e.history.push({action:'Synthetic decision example scenario',criterion:id,before:clone(e.ratings[id])});
   e.ratings[id]={...e.ratings[id],status,note:status==='U'?'SYNTHETIC · verification record missing; request additional evidence.':'SYNTHETIC · reporting feedback was inconsistent; resolve contrary examples before concluding.'};
   if(status==='N'){const key='record:'+contrary.id;e.ratings[id].sources.push(key);e.ratings[id].sourceVersions[key]=JSON.stringify({...contrary,key});}
   if(JSON.stringify(e.conclusions[dimension])===JSON.stringify(baseline.evidence.conclusions[dimension]))delete e.conclusions[dimension];
  }
 }
 e.requests.push({id:'EX-REQUEST-A3D1',dimension:'A3D1',title:'EXAMPLE · obtain task control verification records',owner:'EXAMPLE Operations Manager',due:'2026-10-20',status:'Open',note:'SYNTHETIC · three recent task records needed before a dimension conclusion.',by:'example-assessor',at:'2026-10-14T04:00:00.000Z'});
 p.cultureExampleSurveyComparison=Object.keys(baseline.evidence.conclusions).map((dimension,i)=>({dimension,roles:{m:dimension==='A6D2'?4:3,s:i%4===0?4:3,w:3},note:'SYNTHETIC comparison signal for workflow testing; not a calculated workbook result.'}));
 p.cultureDecisionExampleVersion='TST-DECISION-EXAMPLE-v1';e.review=null;return true;
}
