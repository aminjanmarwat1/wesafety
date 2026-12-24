import {leadershipNextDate,leadershipScheduleDates} from './culture-leadership-schedule.mjs';
import {cultureIntegrityFingerprint} from './culture-integrity.mjs';
const clean=x=>String(x??'').trim(),mail=x=>clean(x).toLowerCase();
const fail=(message,status=422)=>{throw Object.assign(Error(message),{status});};
export const leadershipCriteria=['questions','listening','response','support','followthrough'];
const date=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(new Date(x+'T12:00:00Z'))&&new Date(x+'T12:00:00Z').toISOString().slice(0,10)===x;
export function leadershipAction(project,actor,role,input,members,sourceKey){
 const p=structuredClone(project),r=p.cultureWorkflow?.records?.find(x=>x.id===input.programme&&x.kind==='programmes'&&!x.archived),w=p.culturePDCA?.[r?.id];
 if(!r||!w||!(r.improvement?.pillar==='A1'||r.cultureDimension?.startsWith('A1')))fail('Select a Leadership & Commitment programme.');
 const who=mail(actor.email),editor=['owner','consultant'].includes(role),at=new Date().toISOString(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
 const active=e=>members.some(m=>mail(m.email)===e&&m.active!==0)||(role==='owner'&&e===who);
 const reviewer=e=>members.some(m=>mail(m.email)===e&&m.active!==0&&['consultant','reviewer','client'].includes(m.role))||(role==='owner'&&e===who);
 const l=w.leadership??={plans:[],walks:[],commitments:[],coaching:[]};
 const key={plan:'plans',walk:'walks',commitment:'commitments',coaching:'coaching'}[input.kind];if(!key)fail('Select a leadership record type.');
 const prior=l[key].find(x=>x.id===input.entry);if(input.entry&&!prior)fail('Leadership record not found.',404);
 const current=()=>w.planApproval&&w.sourceKey===sourceKey(p,r)&&!(w.plan?.linkedRecords||[]).some(link=>{const src=p.cultureWorkflow.records.find(x=>x.id===link.id&&!x.archived);return !src||cultureIntegrityFingerprint(src)!==link.fingerprint;});
 if(input.kind!=='plan'&&!current())fail('A current client-approved programme plan is required.');
 let e={id:prior?.id||crypto.randomUUID(),createdAt:prior?.createdAt||prior?.at||at,by:actor.userId,email:who,at};
 const fields={plan:['title','leader','accountable','behaviour','area','frequency','due','success','resources','checklist','startTime','duration','weekdays'],walk:['plan','date','area','participants','positive','constraints','dialogue','response','evidence','followupDate','workerFeedback','feedbackBasis','noActionReason','recordSource','feedbackSource','scheduledFor','checklistReview'],commitment:['title','walk','owner','accountable','reviewer','due','resources','status','evidence','feedback','reviewerBasis','importance','importanceReason'],coaching:['plan','walk','date','observed','feedback','practice','nextDate','evidence',...leadershipCriteria.flatMap(k=>['rating_'+k,'basis_'+k])]};
 if(input.operation==='toolkit-leadership-verify'){
  if(input.kind!=='commitment'||!prior)fail('Select a commitment.');if(!reviewer(who)||who!==prior.reviewer||who===prior.owner)fail('Only the separate assigned reviewer can verify closure.',403);
  if(prior.status!=='Awaiting verification'||!prior.evidence||!prior.feedback)fail('Record delivery evidence and feedback before verification.');if(!clean(input.note))fail('Record how effectiveness and feedback were checked.');e={...prior,status:'Verified',verification:{by:actor.userId,email:who,at,note:clean(input.note)},at,email:who};
 }else{
  if(input.kind==='walk'&&input.captureMode==='quick'&&!prior){
   if(!['yes','no'].includes(input.actionChoice))fail('Choose whether a new commitment was agreed.');
   if(input.actionChoice==='yes'&&!clean(input.actionTitle))fail('Describe the agreed commitment.');
   if(input.actionChoice==='no'&&clean(input.actionTitle))fail('Clear the commitment or select Yes.');
   input={...input,constraints:clean(input.dialogue),participants:clean(input.participants)||'Participant roles not recorded',evidence:clean(input.evidence)||'Conversation account recorded by '+who+'; no independent supporting evidence attached.'};
  }
  for(const k of fields[input.kind])e[k]=clean(input[k]);
  const required={plan:['title','leader','accountable','behaviour','area','frequency','due','success'],walk:['plan','date','area','participants','constraints','dialogue','response','evidence','followupDate','workerFeedback'],commitment:['title','owner','accountable','reviewer','due','status'],coaching:['plan','date','observed','feedback','practice','nextDate','evidence']}[input.kind];
  if(required.some(k=>!e[k]))fail('Complete the required leadership fields.');
  for(const k of ['leader','accountable','owner','reviewer'])if(e[k]){e[k]=mail(e[k]);if(!active(e[k]))fail('Choose active project accounts.');}
  for(const k of ['date','due','nextDate','followupDate'])if(e[k]&&!date(e[k]))fail('Use valid dates.');if(e.date&&e.date>today)fail('A completed activity cannot be dated in the future.');if(e.nextDate&&e.nextDate<e.date)fail('The next practice date must follow the coaching date.');
  const plan=e.plan?l.plans.find(x=>x.id===e.plan):null;if(e.plan&&!plan)fail('Choose a leadership plan in this programme.');if(e.walk&&!l.walks.some(x=>x.id===e.walk&&(!e.plan||x.plan===e.plan)))fail('Choose a walk from the same programme and leadership plan.');
  if(input.kind==='plan'){if(!editor)fail('Only the consultant can prepare leadership plans.',403);if(!['Daily','Weekly','Fortnightly','Monthly','One-off','Selected weekdays'].includes(e.frequency))fail('Choose a valid cadence.');for(const k of ['startTime','duration','weekdays'])if(input[k]===undefined)e[k]=prior?.[k]||'';if(e.startTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.startTime))fail('Choose a valid start time.');if(e.duration&&!['10','15','30','60'].includes(e.duration))fail('Choose a valid duration.');if(e.frequency==='Selected weekdays'&&!/^[0-6](,[0-6])*$/.test(e.weekdays))fail('Select at least one weekday.');if(e.weekdays)e.weekdays=[...new Set(e.weekdays.split(','))].sort().join(',');e.scheduleStart=prior&&(prior.frequency===e.frequency&&prior.due===e.due&&prior.weekdays===e.weekdays)?prior.scheduleStart||e.due:e.due;if(prior&&l.walks.some(x=>x.plan===prior.id&&x.scheduledFor)&&((prior.frequency!==e.frequency)||(prior.due!==e.due)||(['weekdays','startTime','duration'].some(k=>(prior[k]||'')!==e[k]))))fail('Create a new routine to change the schedule after delivery; previous occurrences must remain traceable.');}
  if(input.kind==='walk'){if(!editor&&who!==plan.leader)fail('Only the named leader or consultant can record this walk.',403);if(prior&&!editor&&prior.email!==who)fail('Only the author or consultant can revise this walk.',403);e.leader=plan.leader;e.recordSource=clean(input.recordSource)||prior?.recordSource||(editor?'Consultant observation':'Leader self-record');e.feedbackSource=clean(input.feedbackSource)||prior?.feedbackSource||'Not obtained';if(!['Leader self-record','Consultant observation'].includes(e.recordSource)||e.recordSource==='Consultant observation'&&!editor)fail('Select an account source appropriate to your role.');if(!['Not obtained','Direct worker account','Relayed by leader','Relayed by supervisor'].includes(e.feedbackSource))fail('Select a valid worker feedback source.');if(e.workerFeedback!=='Not asked yet'&&e.feedbackSource==='Not obtained')fail('Identify the source of recorded worker feedback.');
   if(!e.followupDate||!date(e.followupDate)||e.followupDate<e.date)fail('Set a feedback date on or after the walk.');
   if(!['Not asked yet','Useful response received','Response received; concern remains','No response received'].includes(e.workerFeedback))fail('Select the recorded worker feedback.');
   if(e.workerFeedback!=='Not asked yet'&&!e.feedbackBasis)fail('Record how worker feedback was obtained.');
   if(prior?.commitmentId)e.commitmentId=prior.commitmentId;
   if(!prior&&clean(input.actionTitle)){
    const c={id:crypto.randomUUID(),createdAt:at,title:clean(input.actionTitle),walk:e.id,owner:mail(input.actionOwner),accountable:mail(input.actionAccountable),reviewer:mail(input.actionReviewer),due:clean(input.actionDue),resources:clean(input.actionResources),status:'Open',reviewerBasis:clean(input.actionReviewerBasis),importance:'Critical to goal',importanceReason:'',evidence:'',feedback:'',verification:null,revisions:[],by:actor.userId,email:who,at};
    if(!c.owner||!c.accountable||!active(c.owner)||!active(c.accountable)||!reviewer(c.reviewer)||!c.reviewerBasis||c.owner===c.reviewer||!date(c.due)||c.due<e.date)fail('Complete the linked commitment with active R/A, a separate qualified verifier, competence basis and valid due date.');
    l.commitments.push(c);e.commitmentId=c.id;
   }
   if(!e.commitmentId&&!e.noActionReason)fail('Add an agreed commitment or explain why no new action is needed.');
   e.scheduledFor=prior?.scheduledFor||e.scheduledFor||(!prior&&e.date>=plan.due?plan.due:'');
   if(e.scheduledFor){if(!date(e.scheduledFor)||e.scheduledFor>e.date||!leadershipScheduleDates(plan,e.scheduledFor,e.scheduledFor).includes(e.scheduledFor))fail('Choose a scheduled occurrence on or before the walk date.');if(l.walks.some(x=>x.id!==e.id&&x.plan===e.plan&&x.scheduledFor===e.scheduledFor))fail('This scheduled occurrence already has a walk record. Revise that record instead.');}
   e.checklistSnapshot=prior?.checklistSnapshot??plan.checklist??'';
   if(e.checklistSnapshot&&!e.checklistReview)fail('Record the outcome or exception for each routine checklist item.');
   if(!prior&&e.scheduledFor&&plan.frequency!=='One-off'&&e.date>=plan.due){plan.scheduleStart??=plan.due;let next=plan.due;while(next&&next<=e.date)next=leadershipNextDate(next,plan.frequency,plan.scheduleStart,plan.weekdays);plan.revisions??=[];plan.revisions.push({...plan,revisions:undefined});plan.due=next;plan.at=at;plan.email=who;plan.scheduleNote='Next routine date advanced; earlier missed occurrences remain in Track.';}

  }
  if(input.kind==='commitment'){
   if(!editor&&(!prior||who!==prior.owner))fail('Only the consultant creates commitments; the assigned owner can update delivery.',403);
   e.importance=e.importance||prior?.importance||'Critical to goal';e.reviewerBasis=e.reviewerBasis||prior?.reviewerBasis||'';
   if(!editor&&['title','walk','owner','accountable','reviewer','due','resources','reviewerBasis','importanceReason'].some(k=>e[k]!==clean(prior[k])))fail('Ask the consultant to change scope, assignments or dates.',403);
   if(!editor&&e.importance!==(prior.importance||'Critical to goal'))fail('Ask the consultant to change goal criticality.',403);if(!reviewer(e.reviewer)||e.reviewer===e.owner)fail('Choose a separate qualified client or TST verifier.');if(!e.reviewerBasis)fail('Record why the verifier is competent for this commitment.');if(!['Critical to goal','Supporting'].includes(e.importance)||e.importance==='Supporting'&&!e.importanceReason)fail('Record goal criticality and explain any supporting classification.');if(!['Open','In progress','Awaiting verification'].includes(e.status))fail('Submit completion for separate verification.');if(e.status==='Awaiting verification'&&(!e.evidence||!e.feedback))fail('Provide delivery evidence and feedback to the affected workers.');e.verification=null;
  }
  if(input.kind==='coaching'){for(const k of leadershipCriteria){if(!['Observed','Not demonstrated','No opportunity to observe'].includes(e['rating_'+k])||!e['basis_'+k])fail('Record a rating and observation basis for each coaching behaviour.');}}
  if(input.kind==='coaching'&&!editor&&who!==w.team.reviewer)fail('Only the consultant or programme reviewer records coaching.',403);
 }
 e.revisions=prior?[...(prior.revisions||[]),{...prior,revisions:undefined}]:[];l[key]=prior?l[key].map(x=>x.id===e.id?e:x):[...l[key],e];
 if(input.kind==='plan'){w.planApproval=null;w.status='Draft';}
 const reviewedTo=w.check?.leadershipReview?.periodTo,outsidePeriod=reviewedTo&&(input.kind==='walk'||input.kind==='coaching'?e.date>reviewedTo&&(!prior||prior.date>reviewedTo):input.kind==='commitment'?e.due>reviewedTo&&(!prior||prior.due>reviewedTo):false);
 if(!outsidePeriod){if(w.check){l.reviewHistory??=[];l.reviewHistory.push({check:w.check,decision:w.decision,invalidatedAt:at,reason:'Leadership evidence or scope revised'});}w.check=null;w.decision=null;}w.history??=[];w.history.push({operation:input.operation,kind:input.kind,entry:e.id,by:actor.userId,email:who,at,note:'Leadership record '+(prior?'revised':'created')});w.updatedAt=at;if(input.kind!=='plan'&&!outsidePeriod)w.status='Implementing';return p;
}

export function leadershipEffectiveness(w,input,today){
 const from=clean(input.periodFrom),to=clean(input.periodTo);
 if(!date(from)||!date(to)||from>to||to>today)fail('Choose a valid completed assessment period.');
 const review={periodFrom:from,periodTo:to,baseline:clean(input.reviewBaseline),target:clean(input.reviewTarget),actual:clean(input.reviewActual),evidence:clean(input.reviewEvidence),limitations:clean(input.reviewLimitations)};
 if(['baseline','target','actual','evidence','limitations'].some(k=>!review[k]))fail('Record baseline, target, actual result, evidence and limitations for this period.');
 const l=w.leadership,critical=(l.commitments||[]).filter(c=>(c.importance||'Critical to goal')==='Critical to goal'&&c.due<=to&&(c.createdAt||c.at||'').slice(0,10)<=to);
 const pending=critical.filter(c=>c.status!=='Verified'||!c.verification?.at||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(c.verification.at))>to);
 review.criticalIds=critical.map(c=>c.id);review.unverifiedIds=pending.map(c=>c.id);review.excludedCommitments=(l.commitments||[]).filter(c=>!critical.includes(c)).map(c=>({id:c.id,reason:c.importance==='Supporting'?'Supporting: '+c.importanceReason:c.due>to?'Due after assessment period':'Created after assessment period'}));
 if(input.result==='Achieved'&&(!(l.walks||[]).some(e=>e.date>=from&&e.date<=to)||!(l.coaching||[]).some(e=>e.date>=from&&e.date<=to)||pending.length))fail('Achieved requires practice and coaching in the period and verified goal-critical commitments due by its end.');
 return review;
}
