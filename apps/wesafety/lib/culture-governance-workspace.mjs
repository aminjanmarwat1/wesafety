import {systemAction} from './culture-system-improvement.mjs';
import {policyAction} from './culture-policy-review.mjs';
import {planIntakeAction} from './culture-plan-intake.mjs';
import {hoshinAction} from './culture-hoshin.mjs';
import {objectiveAction} from './culture-objectives.mjs';
import {cultureIntegrityFingerprint,cultureEvidenceInputs} from './culture-integrity.mjs';
export const GOV_TOOLS={
 policy:{name:'Policy & Objectives Review',description:'Review a diagnosed policy or objective gap, agree a revision and verify its use in real decisions.',fields:[['policy','Existing policy / objective and reference'],['gap','Diagnosed gap and affected people'],['change','Proposed policy / objective change'],['application','How the revised policy will be communicated and applied'],['measure','How application and outcomes will be checked']]},
 roles:{name:'Roles & Authority',description:'Agree operational responsibilities, decision rights and escalation routes.',fields:[['activity','Operational activity / decision'],['authority','Decision authority and limits'],['trigger','Escalation trigger'],['escalateTo','Escalation recipient / role']]},
 resources:{name:'Resources & Capacity',description:'Identify shortages, agree allocation and confirm resources reach the work.',fields:[['need','Required people, supervision, time or budget'],['available','Current available resources'],['gap','Shortfall and impact'],['allocation','Proposed allocation / alternative'],['competenceReference','A4 competence assurance reference · if applicable']]},
 decisions:{name:'Decisions & Escalations',description:'Resolve issues through accountable decisions and verified follow-through.',fields:[['issue','Issue and impact'],['decisionNeeded','Decision required'],['trigger','Reason for escalation / delivery pressure'],['criteria','Safety decision criteria'],['decision','Proposed decision and reasons'],['actions','Actions to implement'],['controlReference','A3 operational control reference · if applicable']]}
};
export function govData(p){return p.cultureGovernanceTools||{version:1,records:[],history:[]};}
export function govSourceKey(p,x){const r=p.cultureWorkflow?.records?.find(r=>r.id===x.programme&&!r.archived),f=p.cultureEvidence?.analysisFindings?.find(f=>f.id===r?.sourceFindingId&&!f.archived),dependencies=(x.links||[]).map(id=>{const d=govData(p).records.find(d=>d.id===id&&!d.archived);return d?{id:d.id,revision:d.revision,status:d.status}:null;});return cultureIntegrityFingerprint({programme:r,finding:f,evidence:cultureEvidenceInputs(p),dependencies});}
export function govCurrent(p,x){return !!x.sourceKey&&x.sourceKey===govSourceKey(p,x);}
export function governanceWorkspaceAction(project,actor,role,input,members=[]){
 if(input.operation?.startsWith('toolkit-gov-system-'))return systemAction(project,actor,role,input,members);
 if(input.operation?.startsWith('toolkit-gov-policy-'))return policyAction(project,actor,role,input,members);
 if(input.operation?.startsWith('toolkit-gov-responsibility-'))return responsibilityAction(project,actor,role,input,members);
 if(input.operation?.startsWith('toolkit-gov-intake-'))return planIntakeAction(project,actor,role,input,members);
 if(input.operation?.startsWith('toolkit-gov-hoshin-'))return hoshinAction(project,actor,role,input,members);
 if(input.operation?.startsWith('toolkit-gov-objective-'))return objectiveAction(project,actor,role,input,members);
 const p=structuredClone(project),mail=v=>String(v||'').trim().toLowerCase(),clean=v=>String(v??'').trim(),who=mail(actor.email),editor=['owner','consultant'].includes(role),fail=(m,status=422)=>{throw Object.assign(Error(m),{status});},today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date()),at=new Date().toISOString(),op=input.operation.replace('toolkit-gov-','');
 if(!['owner','consultant','client','reviewer'].includes(role))fail('Your project role is read-only.',403);
 p.cultureGovernanceTools??={version:1,records:[],history:[]};const g=p.cultureGovernanceTools;let x=g.records.find(r=>r.id===input.id);
 const date=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(new Date(d+'T00:00:00Z').getTime())&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 const active=(e,roles)=>members.some(m=>mail(m.email)===e&&m.active!==0&&(!roles||roles.includes(m.role)))||(role==='owner'&&e===who&&(!roles||roles.includes('owner')));
 const list=v=>[...new Set((Array.isArray(v)?v:v?[v]:[]).map(clean).filter(Boolean))];
 const archive=()=>{x.revisions??=[];x.revisions.push({...x,revisions:undefined});};
 if(op==='save'){
  if(x?.archived)fail('Restore this record before editing.');if(!editor&&(!x||x.responsible!==who))fail('Only consultants or the assigned responsible person can edit.',403);
  const tool=x?.tool||clean(input.tool);if(!GOV_TOOLS[tool])fail('Select a Governance tool.');const programme=clean(input.programme),r=p.cultureWorkflow?.records?.find(r=>r.id===programme&&r.kind==='programmes'&&!r.archived&&(r.improvement?.pillar==='A2'||r.cultureDimension?.startsWith('A2')));if(!r)fail('Link a Governance diagnostic intervention from this project.');
  const title=clean(input.title);if(!title)fail('Enter a clear record title.');if(clean(input.due)&&!date(clean(input.due)))fail('Choose a valid due date.');
  const candidate={tool,programme,title,objective:clean(input.objective),baseline:clean(input.baseline),target:clean(input.target),criterion:clean(input.criterion),due:clean(input.due),reviewDate:clean(input.reviewDate),responsible:mail(input.responsible),accountable:mail(input.accountable),approver:mail(input.approver),verifier:mail(input.verifier),consulted:list(input.consulted).map(mail),informed:list(input.informed).map(mail),links:list(input.links),evidenceIds:list(input.evidenceIds),fields:Object.fromEntries(GOV_TOOLS[tool].fields.map(([k])=>[k,clean(input[k])]))};
  if(candidate.reviewDate&&(!date(candidate.reviewDate)||candidate.due&&candidate.reviewDate<candidate.due))fail('Review date must be valid and on or after the delivery due date.');
  for(const e of [candidate.responsible,candidate.accountable,candidate.approver,candidate.verifier,...candidate.consulted,...candidate.informed].filter(Boolean))if(!active(e))fail('Choose active project members.');
  if(candidate.approver&&!active(candidate.approver,['client']))fail('Select a client approver.');if(candidate.verifier&&!active(candidate.verifier,['owner','consultant','reviewer']))fail('Select a consultant or reviewer to verify implementation.');if(candidate.verifier&&candidate.verifier===candidate.responsible)fail('The verifier must differ from the responsible person.');
  if(candidate.links.some(id=>id===x?.id||!g.records.some(d=>d.id===id&&!d.archived)))fail('Select another available Governance record in this project.');
  const graph=new Map(g.records.map(d=>[d.id,d.id===x?.id?candidate.links:d.links||[]]));const seen=new Set(),visiting=new Set();function visit(id){if(visiting.has(id))fail('Linked record dependencies must not form a cycle.');if(seen.has(id))return;visiting.add(id);for(const next of graph.get(id)||[])visit(next);visiting.delete(id);seen.add(id);}for(const id of graph.keys())visit(id);
  if(candidate.evidenceIds.some(id=>!p.cultureEvidence?.sources?.some(s=>s.id===id&&!s.archived)))fail('Select evidence from this project.');
  if(x)archive();else{x={id:'GOV-'+crypto.randomUUID(),createdBy:who,createdAt:at,revisions:[]};g.records.push(x);}Object.assign(x,candidate,{status:'Draft',revision:(x.revision||0)+1,approval:null,delivery:null,verification:null,handover:null,sourceKey:null,editedBy:who,updatedAt:at});
 }else{
  if(!x)fail('Governance record not found.',404);if(x.archived&&op!=='restore')fail('This record is archived.');
  archive();const note=clean(input.note);
  if(op==='submit'){
   if(!editor&&who!==x.responsible)fail('Only the consultant or responsible person can submit.',403);
   if(!['Draft','Changes requested'].includes(x.status))fail('Only a draft or returned record can be submitted.');
   if(['objective','baseline','target','criterion','due','reviewDate','responsible','accountable','approver','verifier'].some(k=>!x[k]))fail('Complete the goal, baseline, target, verification criteria, dates and assignments.');
   if(GOV_TOOLS[x.tool].fields.filter(([k])=>!['competenceReference','controlReference'].includes(k)).some(([k])=>!x.fields[k]))fail('Complete the tool-specific fields.');
   for(const e of [x.responsible,x.accountable,x.approver,x.verifier,...x.consulted,...x.informed])if(!active(e))fail('Review inactive assignments.');
   const r=p.cultureWorkflow.records.find(r=>r.id===x.programme&&!r.archived),f=p.cultureEvidence?.analysisFindings?.find(f=>f.id===r?.sourceFindingId&&!f.archived);if(!r||r.alignment!=='Selected'||f?.status!=='Approved'||r.sourceFindingVersion!==f.version)fail('Link a selected intervention with a current approved diagnosis.');if(p._server&&p._server.findingInputs?.[f.id]!==cultureIntegrityFingerprint({evidence:cultureEvidenceInputs(p),finding:f}))fail('Review the current diagnosis evidence before submitting.');
   if(x.links.some(id=>!g.records.some(d=>d.id===id&&!d.archived&&['Approved','Awaiting verification','Implementation verified','Effectiveness verified','Handed over'].includes(d.status)&&govCurrent(p,d))))fail('Approve and review linked source records first.');
   x.sourceKey=govSourceKey(p,x);x.status='Awaiting approval';x.submittedBy=who;
  }else if(op==='approve'||op==='return'){
   if(who!==x.approver||!active(who,['client']))fail('Only the assigned client approver can decide.',403);if(x.status!=='Awaiting approval'||!govCurrent(p,x))fail('Submit a current plan before approval.');if(who===x.submittedBy)fail('Client approval must be separate from submission.');if(!note)fail('Record the decision and reasons.');x.status=op==='approve'?'Approved':'Changes requested';x.approval={by:who,at,note,accepted:op==='approve'};
  }else if(op==='deliver'){
   if(who!==x.responsible)fail('Only the responsible person can record implementation.',403);if(!['Approved','Changes required'].includes(x.status)||!govCurrent(p,x)||!x.approval?.accepted)fail('A current approved record is required.');if(!note||!clean(input.evidence)||!date(clean(input.date))||input.date>today)fail('Record a valid date, actual work and evidence references.');x.delivery={date:input.date,note,evidence:clean(input.evidence),by:who,at};x.status='Awaiting verification';x.verification=null;x.handover=null;
  }else if(op==='verify'){
   if(who!==x.verifier||who===x.responsible)fail('Only the assigned independent verifier can verify.',403);if(!['Awaiting verification','Implementation verified','Effectiveness verified'].includes(x.status)||!govCurrent(p,x))fail('Review delivered work against current sources.');if(!['Changes required','Implementation verified','Effectiveness verified'].includes(input.result))fail('Choose a verification result.');if(!note||!clean(input.evidence)||!clean(input.actual)||!date(clean(input.date))||input.date>today)fail('Record actual results, evidence, a valid review date and conclusion.');if(input.result==='Effectiveness verified'&&input.date<x.reviewDate)fail('Complete measurement on or after the agreed effectiveness review date.');
   x.verification={result:input.result,actual:clean(input.actual),date:input.date,evidence:clean(input.evidence),note,by:who,at,previous:x.verification||null};x.status=input.result;x.handover=null;
  }else if(op==='handover'){
   if(who!==x.accountable)fail('Only the accountable person can accept handover.',403);if(x.status!=='Effectiveness verified'||!govCurrent(p,x))fail('Verify effectiveness against current sources before handover.');const nextOwner=mail(input.nextOwner);if(!note||!active(nextOwner)||!date(clean(input.nextDate))||input.nextDate<today)fail('Assign an active maintenance owner, future review date and acceptance note.');x.handover={by:who,at,note,nextOwner,nextDate:input.nextDate};x.status='Handed over';
  }else if(op==='archive'||op==='restore'){
   if(!editor)fail('Only consultants can archive or restore records.',403);archive();x.archived=op==='archive';if(op==='restore'){x.status='Draft';x.approval=null;x.delivery=null;x.verification=null;x.handover=null;x.sourceKey=null;}
  }else fail('Unknown Governance action.');x.updatedAt=at;
 }
 g.history.push({id:x.id,operation:op,by:who,at,note:clean(input.note),revision:x.revision});return p;
}

/* Organisation responsibility register; approvals are separate from task completion. */
export function responsibilityAction(project,actor,role,input,members=[]){
 const p=structuredClone(project),g=p.cultureGovernanceTools??={records:[],history:[]},rows=g.responsibilities??=[],who=String(actor.email||'').toLowerCase(),s=v=>String(v??'').trim(),mail=v=>s(v).toLowerCase(),op=input.operation.replace('toolkit-gov-responsibility-',''),at=new Date().toISOString(),editor=['owner','consultant'].includes(role),fail=m=>{throw Object.assign(Error(m),{status:422});},active=e=>members.some(m=>mail(m.email)===e&&m.active!==0),list=v=>[...new Set((Array.isArray(v)?v:v?[v]:[]).map(mail).filter(Boolean))];
 if(!['owner','consultant','client','reviewer'].includes(role))fail('Read-only project access.');
 let x=rows.find(r=>r.id===input.id);const note=s(input.note);
 if(op==='save'){
  if(!editor)fail('Only the consultant or project owner can define responsibilities.');
  const data={scope:s(input.scope),department:s(input.department),position:s(input.position),responsible:mail(input.responsible),accountable:mail(input.accountable),approver:mail(input.approver),backup:mail(input.backup),reportsTo:s(input.reportsTo),authority:s(input.authority),trigger:s(input.trigger),escalateTo:mail(input.escalateTo),consulted:list(input.consulted),informed:list(input.informed)};
  if(!data.scope||!data.department||!data.position)fail('Enter scope, department and position.');
  for(const e of [data.responsible,data.accountable,data.approver,data.backup,data.escalateTo,...data.consulted,...data.informed].filter(Boolean))if(!active(e))fail('Select active project members.');
  if(data.approver&&!members.some(m=>mail(m.email)===data.approver&&m.role==='client'&&m.active!==0))fail('Choose a client approver.');
  if(data.backup&&data.backup===data.responsible)fail('Backup must differ from the responsible person.');
  let cursor=data.reportsTo,seen=new Set(x?[x.id]:[]);while(cursor){if(seen.has(cursor))fail('Reporting lines cannot form a cycle.');seen.add(cursor);const parent=rows.find(r=>r.id===cursor&&!r.archived);if(!parent)fail('Select an available reporting scope.');cursor=parent.reportsTo;}
  if(x?.archived)fail('Archived assignments cannot be edited.');
  if(!x){x={id:'RA-'+crypto.randomUUID(),history:[],revision:0};rows.push(x);}else x.history.push({op:'previous-version',at,by:who,snapshot:{...x,history:undefined}});
  Object.assign(x,data,{revision:x.revision+1,status:'Draft',approval:null,verification:null,updatedAt:at});
 }else{
  if(!x||x.archived)fail('Responsibility assignment unavailable.');
  if(op==='submit'){
   if(!editor||!['Draft','Changes requested'].includes(x.status))fail('Consultant must submit a draft assignment.');
   if(['responsible','accountable','approver','authority','trigger','escalateTo'].some(k=>!x[k]))fail('Complete R, A, client approver, authority and escalation route.');
   for(const e of [x.responsible,x.accountable,x.approver,x.escalateTo,x.backup,...x.consulted,...x.informed].filter(Boolean))if(!active(e))fail('Review inactive assignments.');
   x.status='Awaiting approval';x.submittedBy=who;
  }else if(op==='approve'||op==='return'){
   if(role!=='client'||who!==x.approver||who===x.submittedBy||x.status!=='Awaiting approval'||!note)fail('Assigned client approver must record an independent decision.');
   x.status=op==='approve'?'Approved':'Changes requested';x.approval={by:who,at,note,revision:x.revision};
  }else if(op==='apply'){
   if(!editor||!['Approved','Verified'].includes(x.status))fail('Only approved assignments can be applied by the consultant.');
   if(!active(x.responsible)||!active(x.accountable))fail('Review inactive assignments.');
   const task=g.hoshin?.actions?.find(t=>t.id===input.taskId&&!t.archived);if(!task||task.status!=='Draft')fail('Choose a draft task.');
   if(task.verifier===x.responsible)fail('Task verifier must remain independent of the responsible person.');
   if(!note)fail('Record why this scope applies to the task.');
   task.history??=[];task.history.push({op:'responsibility-applied',by:who,at,note,previous:{owner:task.owner,accountable:task.accountable,department:task.department,governanceAssignment:task.governanceAssignment}});
   task.owner=x.responsible;task.accountable=x.accountable;task.department=x.department;task.governanceAssignment={id:x.id,revision:x.revision,scope:x.scope,by:who,at};task.updatedAt=at;
  }else if(op==='verify'){
   if(!['owner','consultant','reviewer'].includes(role)||who===x.responsible||!['Approved','Verified'].includes(x.status)||!note||!s(input.evidence))fail('Independent reviewer must record evidence that responsibilities are understood and used.');
   x.verification={by:who,at,note,evidence:s(input.evidence)};x.status='Verified';
  }else if(op==='archive'){
   if(!editor||!note)fail('Consultant must record the reason for archiving.');if(rows.some(r=>!r.archived&&r.reportsTo===x.id))fail('Reassign reporting scopes before archiving.');x.archived=true;
  }else fail('Unknown responsibility action.');
 }
 x.history??=[];x.history.push({op,by:who,at,note,revision:x.revision});g.history??=[];g.history.push({id:x.id,operation:'responsibility-'+op,by:who,at,note});return p;
}
