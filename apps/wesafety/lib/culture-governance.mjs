import referenceCriteria from './culture-criteria.json' with {type:'json'};
import slots from './culture-slots.json' with {type:'json'};
import {cultureEvidenceInputs,cultureReportInputs,culturePhaseInputs,cultureIntegrityFingerprint,cultureServerCurrent,cultureDimensionLimitationCurrent} from './culture-integrity.mjs';
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
const copy=x=>JSON.parse(JSON.stringify(x));
const empty=v=>v===''||Array.isArray(v)&&!v.length?null:v??null;
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
function consultingInput(p,f){return cultureIntegrityFingerprint({evidence:cultureEvidenceInputs(p),finding:f});}
export function cultureConsultingIssues(p,criteria=referenceCriteria){const issues=[],e=p.cultureEvidence||{},dimensions=[...new Set(criteria.map(c=>c.dimension))];for(const d of dimensions){if(cultureDimensionLimitationCurrent(p,d))continue;const f=(e.analysisFindings||[]).find(f=>!f.archived&&f.dimension===d&&f.status==='Approved'&&f.quote&&f.quoteAnonymous&&f.quoteSource&&f.support?.length&&f.analysis&&f.action&&f.owner&&f.due&&f.measure&&p._server?.findingInputs?.[f.id]===consultingInput(p,f));if(!f)issues.push('Complete current approved consulting content for '+d);}return issues;}
export function secureCultureProject(previous,next,actor,{transition=false,pdcaTransition=false}={}){
 if(!pdcaTransition&&(!same(previous?.cultureGovernanceTools,next?.cultureGovernanceTools)||!same(previous?.leaderStandard,next?.leaderStandard)||!same(previous?.culturePDCA,next?.culturePDCA)||!same(previous?.cultureConsultingDelivery,next?.cultureConsultingDelivery)))fail('Use authenticated PDCA actions.');
 const p=copy(next),meta=copy(previous?._server||{revision:0,authors:{},reviews:{}});meta.authors??={};meta.reviews??={};meta.sourceInputs??={};meta.conclusionInputs??={};
 if(!transition&&!same(previous?.cultureReportPack?.status||'Draft',p.cultureReportPack?.status||'Draft'))fail('Use the authenticated report review and issue actions.');
 if(!transition&&!same(previous?.cultureEvidence?.review,p.cultureEvidence?.review)&&p.cultureEvidence?.review)fail('Use the authenticated independent review action.');
 if(!transition&&!same(previous?.cultureReportPack?.history||[],p.cultureReportPack?.history||[]))fail('Report history is managed by authenticated transitions.');
 if(previous?.cultureReportPack?.snapshot&&!same(previous.cultureReportPack.snapshot,p.cultureReportPack?.snapshot)&&!transition)fail('Issued report snapshots are immutable. Create a revision.');
 for(const field of ['snapshot','reviewSnapshot','reviewKey','reviewer','reviewNote','reviewedAt','issuedAt','issuedBy','acceptedBy','acceptanceReference','acceptedAt','serverReview','audit'])if(!transition&&!same(empty(previous?.cultureReportPack?.[field]),empty(p.cultureReportPack?.[field])))fail('Report review, issue and acceptance fields are server managed.');
 for(const [phase,record]of Object.entries(p.culturePhaseReports||{})){const old=previous?.culturePhaseReports?.[phase]||{};for(const field of ['status','snapshot','reviewSnapshot','reviewer','reviewKey','history','audit','issuedAt','acceptedBy'])if(!transition&&!same(old[field]??(field==='status'?'Draft':null),record[field]??(field==='status'?'Draft':null)))fail('Use authenticated phase report actions.');}
 if(!same(culturePhaseInputs(previous||{}),culturePhaseInputs(p))||!meta.authors.programme)meta.authors.programme=actor.userId;
 for(const section of ['sourceChecks','ratings','conclusions','dimensionLimitations'])for(const [id,record]of Object.entries(p.cultureEvidence?.[section]||{}))if(!same(record,previous?.cultureEvidence?.[section]?.[id])||!meta.authors[section+':'+id])meta.authors[section+':'+id]=actor.userId;
 if(p.cultureConsultingReport&&(!meta.authors.report||!same(previous?.cultureConsultingReport,p.cultureConsultingReport)))meta.authors.report=actor.userId;
 if(!same(previous?.cultureWorkbookMap,p.cultureWorkbookMap))meta.authors.mapping=actor.userId;
 for(const [dimension,conclusion]of Object.entries(p.cultureEvidence?.conclusions||{}))if(!same(conclusion,previous?.cultureEvidence?.conclusions?.[dimension])||!meta.conclusionInputs[dimension])meta.conclusionInputs[dimension]=cultureDecisionInput(p,dimension);
 for(const [key,check]of Object.entries(p.cultureEvidence?.sourceChecks||{}))if(!same(check,previous?.cultureEvidence?.sourceChecks?.[key])||!meta.sourceInputs[key])meta.sourceInputs[key]=cultureRawSourceKey(p,key);
 meta.findingInputs??={};for(const f of p.cultureEvidence?.analysisFindings||[])if(f.status==='Approved'&&(!same(f,previous?.cultureEvidence?.analysisFindings?.find(x=>x.id===f.id))||!meta.findingInputs[f.id]))meta.findingInputs[f.id]=consultingInput(p,f);
 p._server={...meta,revision:Number(meta.revision||0)+1,lastEditor:actor.userId,lastSavedAt:new Date().toISOString()};
 if(!cultureServerCurrent(p,'evidence'))delete p._server.reviews.evidence;
 if(!cultureServerCurrent(p,'report'))delete p._server.reviews.report;
 return p;
}
export function cultureStructuralReadiness(p,criteria){
 const issues=[],b=p.cultureInstrument?.bank,e=p.cultureEvidence||{};
 if(!b||b.scale!=='agreement-3')issues.push('Current three-choice instrument required');
 if(p.cultureMeta?.status!=='Closed')issues.push('Close survey collection');
 if(['objective','scope','sampling','reference'].some(k=>!p.scopePlanning?.[k]?.trim()))issues.push('Complete assessment scope');
 if(!b||['m','s','w'].some(g=>(p.culture7?.responses?.[g]||[]).filter(r=>r.version===b.version&&b.questions[g].every(q=>['A','D','N'].includes(r.answers?.[q.id]))).length<5))issues.push('Complete survey sample for each role');
 const map=p.cultureWorkbookMap;for(const g of ['m','s','w'])for(const slot of slots[g]){const rows=(map?.rows||[]).filter(x=>x.role===g&&Number(x.slot)===slot.slot);if(rows.length!==1||!b?.questions[g]?.some(q=>q.id===rows[0]?.question)||!rows[0]?.rationale?.trim()){issues.push('Complete current question crosswalk');break;}}if(map?.status!=='Reviewed'||map.bankFingerprint!==JSON.stringify(b))issues.push('Review the current question crosswalk');
 const v=p.cultureMethodValidation;if(v?.status!=='Approved for scope'||v.bankFingerprint!==JSON.stringify(b)||!v.reference?.trim()||!v.limitations?.trim())issues.push('Record questionnaire validation evidence');
 if(!p.cultureSampling?.coverage?.trim()||!Number.isInteger(p.cultureSampling?.population)||p.cultureSampling.population<1||!p.cultureQualityReview?.note?.trim()||!p.cultureQualityReview?.limitations?.trim()||p.cultureQualityReview?.status!=='Reviewed'||p.cultureQualityReview.sourceKey!==cultureIntegrityFingerprint({bank:b,responses:p.culture7,plan:p.scopePlanning,sampling:p.cultureSampling}))issues.push('Review survey data quality');
 if((e.requests||[]).some(x=>x.status!=='Resolved'))issues.push('Resolve evidence requests');
 const activeSources=(e.sources||[]).filter(s=>!s.archived);if(!activeSources.length||activeSources.some(s=>{const key='record:'+s.id;return e.sourceChecks?.[key]?.status!=='Verified for use'||p._server?.sourceInputs?.[key]!==cultureRawSourceKey(p,key);}))issues.push('Verify all current project evidence records');
 const enterprise=p.cultureEnterpriseDecision;if(enterprise&&(enterprise.status!=='Recorded'||enterprise.sourceKey!==cultureIntegrityFingerprint({inputs:cultureEvidenceInputs(p),findings:p.cultureEvidence?.analysisFindings,comparison:p.cultureComparisonSurvey,dimensions:p.cultureScenarioDimensions})))issues.push('Record the enterprise decision against current sources');
 const dimensions=[...new Set(criteria.map(c=>c.dimension))];
 for(const dimension of dimensions){if(cultureDimensionLimitationCurrent(p,dimension))continue;const conclusion=e.conclusions?.[dimension],selected=criteria.filter(c=>c.dimension===dimension&&c.level===Number(conclusion?.level));if(!conclusion?.rationale?.trim()||!selected.length||p._server?.conclusionInputs?.[dimension]!==cultureDecisionInput(p,dimension)){issues.push('Confirm '+dimension);continue;}const met=c=>{const r=e.ratings?.[c.id];return r?.status==='Y'&&r.sources?.length&&r.sources.every(k=>{const check=e.sourceChecks?.[k];return check?.status==='Verified for use'&&check.fingerprint===r.sourceVersions?.[k]&&cultureRawSourceKey(p,k)!==null&&p._server?.sourceInputs?.[k]===cultureRawSourceKey(p,k);});};const black=selected.filter(c=>c.type==='black'),blue=selected.filter(c=>c.type==='blue');if(!black.every(met)||(blue.length&&blue.filter(met).length<=blue.length/2))issues.push('Substantiate '+dimension);}
 return issues;
}
export function recordCultureReview(p,type,actor,note,criteria,snapshot){
 if(!['evidence','report'].includes(type)||!note?.trim())fail('Select a review type and enter the review findings.',422);
 const authors=p._server?.authors||{},ids=type==='report'?[authors.report]:['sourceChecks','ratings','conclusions','dimensionLimitations'].flatMap(section=>Object.keys(p.cultureEvidence?.[section]||{}).map(id=>authors[section+':'+id]));
 if(!ids.length||ids.some(x=>!x))fail('Assessment authors must be recorded by the server before independent review.');
 if(ids.includes(actor.userId))fail('A different authenticated person must perform this independent review.',403);
 const issues=cultureStructuralReadiness(p,criteria);if(issues.length)fail(issues.join('; '));
 if(type==='report'){const missing=cultureConsultingIssues(p,criteria);if(missing.length)fail(missing.join('; '));}
 if(type==='report'&&!cultureServerCurrent(p,'evidence'))fail('Obtain a current independent evidence review first.');
 if(type==='report'&&['summary','limitations','recommendations'].some(k=>!p.cultureConsultingReport?.[k]?.trim()))fail('Complete the report narrative.');
 if(type==='report'&&!p.cultureReportPack)p.cultureReportPack={version:1,status:'Draft',history:[]};
 p._server.reviews[type]={by:actor.userId,name:actor.displayName||actor.email,at:new Date().toISOString(),note:note.trim(),fingerprint:cultureIntegrityFingerprint(type==='evidence'?cultureEvidenceInputs(p):cultureReportInputs(p))};
 if(type==='report'){const r=p.cultureReportPack??={version:1,status:'Draft',history:[]};if(r.status!=='Draft')fail('Create a draft revision before review.');r.status='Reviewed';r.reviewer=actor.displayName||actor.email;r.reviewNote=note.trim();r.reviewedAt=new Date().toISOString();r.reviewSnapshot=copy(snapshot||{project:p.id,report:p.cultureConsultingReport});r.serverReview=true;}
 return p;
}

export function cultureReportAction(p,action,actor,input={}){
 const r=p.cultureReportPack??={version:1,status:'Draft',history:[]};const at=new Date().toISOString();
 if(action==='issue'){if(r.status!=='Reviewed'||!cultureServerCurrent(p,'report')||!r.reviewSnapshot)fail('Review the current report before issue.');r.snapshot=copy(r.reviewSnapshot);r.status='Issued';r.issuedAt=at;r.issuedBy=actor.userId;}
 else if(action==='accept'){if(r.status!=='Issued'||!input.name?.trim()||!input.reference?.trim())fail('Issue the report and provide the client representative and acceptance evidence.');Object.assign(r,{status:'Accepted',acceptedBy:input.name.trim(),acceptanceReference:input.reference.trim(),acceptedAt:at,recordedBy:actor.userId});}
 else if(action==='revision'){const history=[...(r.history||[]),{...r,history:undefined,snapshot:r.snapshot||r.reviewSnapshot||null,archivedAt:at}];p.cultureReportPack={version:Number(r.version||1)+1,status:'Draft',reference:r.reference,title:r.title,preparedBy:actor.displayName||actor.email,history};delete p._server.reviews.report;}
 else fail('Unknown report transition.',422);
 (p.cultureReportPack.audit??=[]).push({action,by:actor.userId,email:actor.email,at});return p;
}

export function culturePhaseReportAction(p,phase,action,actor,input={}){
 if(![2,3,4,5].includes(phase))fail('Select a valid project phase.',422);p.culturePhaseReports??={};let r=p.culturePhaseReports[phase]??={version:1,status:'Draft',history:[]};const at=new Date().toISOString(),fingerprint=cultureIntegrityFingerprint(culturePhaseInputs(p));
 if(action==='review'){if(r.status!=='Draft')fail('Create a draft revision first.');if(!p._server?.authors?.programme||p._server.authors.programme===actor.userId)fail('Another authenticated reviewer must review programme records.',403);if(!input.note?.trim()||!input.snapshot)fail('Review findings and a report snapshot are required.',422);Object.assign(r,{status:'Reviewed',reviewer:actor.displayName||actor.email,reviewNote:input.note.trim(),reviewedAt:at,serverFingerprint:fingerprint,reviewKey:input.reviewKey||'',reviewSnapshot:copy(input.snapshot),reportExtent:'Progress report; phase closure is checked separately'});}
 else if(action==='issue'){if(r.status!=='Reviewed'||r.serverFingerprint!==fingerprint)fail('Review the current phase records before issue.');Object.assign(r,{snapshot:copy(r.reviewSnapshot),status:'Issued',issuedAt:at});}
 else if(action==='accept'){if(r.status!=='Issued'||!input.name?.trim()||!input.reference?.trim())fail('Issue first and provide client acceptance evidence.');Object.assign(r,{status:'Accepted',acceptedBy:input.name.trim(),acceptanceReference:input.reference.trim(),acceptedAt:at});}
 else if(action==='revision'){p.culturePhaseReports[phase]={version:Number(r.version)+1,status:'Draft',title:r.title,reference:r.reference,history:[...(r.history||[]),{...r,history:undefined,snapshot:r.snapshot||r.reviewSnapshot||null,archivedAt:at}]};r=p.culturePhaseReports[phase];}
 else fail('Unknown phase report action.',422);(r.audit??=[]).push({action,by:actor.userId,email:actor.email,at});return p;
}

export function cultureRawSourceKey(p,key){const e=p.cultureEvidence||{},s=key.startsWith('record:')?(e.sources||[]).find(s=>'record:'+s.id===key&&!s.archived):null;if(!s)return null;return cultureIntegrityFingerprint({source:s,attachments:(e.attachments||[]).filter(a=>a.sessionId===s.sessionId&&a.questionId===s.questionId)});}

export function cultureDecisionInput(p,dimension){const e=p.cultureEvidence||{},ids=referenceCriteria.filter(c=>c.dimension===dimension).map(c=>c.id),ratings=Object.fromEntries(Object.entries(e.ratings||{}).filter(([id])=>ids.includes(id))),keys=[...new Set(Object.values(ratings).flatMap(r=>r.sources||[]))];return cultureIntegrityFingerprint({instrument:p.cultureInstrument,answers:p.culture7,map:p.cultureWorkbookMap,ratings,sources:keys.map(key=>[key,cultureRawSourceKey(p,key)]),checks:keys.map(key=>e.sourceChecks?.[key]||null),requests:(e.requests||[]).filter(r=>r.dimension===dimension)});}
