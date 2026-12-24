import {cultureIntegrityFingerprint} from './culture-integrity.mjs';
export function applicationKey(p,r,w){return cultureIntegrityFingerprint({programme:r,plan:w.plan,team:w.team,tasks:w.tasks,findings:p.cultureEvidence?.analysisFindings,evidence:p.cultureEvidence?.sources});}
export function applicationCurrent(p,r,w){return !!w.application&&w.application.result==='Applied'&&w.application.sourceKey===applicationKey(p,r,w);}
export function applicationReview(p,r,w,actor,input){
 const fail=m=>{throw Object.assign(Error(m),{status:422})},clean=x=>String(x??'').trim();
 if(actor.email?.toLowerCase()!==w.team.reviewer||w.team.reviewer===w.team.clientOwner)fail('Only the separate assigned effectiveness reviewer can verify application.');
 if(!w.tasks.length||w.tasks.some(t=>t.status!=='Reviewed'))fail('Review the task outputs before verifying workplace application.');
 const date=clean(input.date),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(new Date(date+'T00:00:00Z').getTime())||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||date>today)fail('Use a valid application review date, not in the future.');
 if(!['Applied','Partly applied','Not applied','Insufficient evidence'].includes(input.result))fail('Select an application result.');
 const evidence=clean(input.evidence),note=clean(input.note);if(!evidence||!note)fail('Record observed application, worker feedback or other evidence, and the verification conclusion.');
 const previous=w.application;w.application={result:input.result,date,evidence,note,by:actor.userId,email:actor.email,at:new Date().toISOString(),sourceKey:applicationKey(p,r,w),revisions:previous?[...(previous.revisions||[]),{...previous,revisions:undefined}]:[]};
}
