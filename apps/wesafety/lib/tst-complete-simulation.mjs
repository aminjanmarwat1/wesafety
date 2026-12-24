import template from './tst-complete-simulation.json' with {type:'json'};
import {secureCultureProject,cultureConsultingIssues} from './culture-governance.mjs';
import {cultureEvidenceInputs,cultureReportInputs,culturePhaseInputs,cultureIntegrityFingerprint} from './culture-integrity.mjs';
export const COMPLETE_SIM_VERSION=template.cultureSimulationVersion;
export function completeSimulationProject(previous,actor){
 if(previous?.id!==template.id||!previous.exampleData)throw Object.assign(Error('Only the authorised TST simulation can be prepared.'),{status:422});
 if(previous.cultureSimulationVersion===COMPLETE_SIM_VERSION)return previous;
 const responses=Object.values(previous.culture7?.responses||{}).flat();
 if(responses.some(r=>!r.synthetic&&!/synthetic|fictional|example/i.test(r.source||'')))throw Object.assign(Error('Non-simulated responses exist. They must not be replaced by a simulation.'),{status:409});
 if(JSON.stringify(previous.cultureInstrument)!==JSON.stringify(template.cultureInstrument))throw Object.assign(Error('The pinned instrument differs; preserve it and review the simulation migration.'),{status:409});
 const p=structuredClone(template);
 for(const field of ['culturePDCA','cultureConsultingDelivery'])if(previous[field]!==undefined)p[field]=structuredClone(previous[field]);
 const existingIds=new Set(p.cultureWorkflow.records.map(r=>r.id));
 for(const record of previous.cultureWorkflow?.records||[])if(!existingIds.has(record.id))p.cultureWorkflow.records.push(structuredClone(record));
 if(previous.cultureWorkflow?.alignment)p.cultureWorkflow.alignment=structuredClone(previous.cultureWorkflow.alignment);

 for(const k of ['id','clientId','customerId','lead','team','title','createdAt','createdBy','cultureReportPack','culturePhaseReports'])if(previous[k]!==undefined)p[k]=structuredClone(previous[k]);
 p.cultureMeta.site=previous.cultureMeta.site;p.cultureMeta.company=previous.cultureMeta.company;
 p.cultureEnterpriseScenario.sourceKey=cultureIntegrityFingerprint({inputs:cultureEvidenceInputs(p),findings:p.cultureEvidence.analysisFindings});
 p.cultureScenarioApproval.fingerprint=cultureIntegrityFingerprint({report:cultureReportInputs(p),phases:culturePhaseInputs(p),interpretations:p.cultureResultsReviews});
 const saved=secureCultureProject(previous,p,actor);if(cultureConsultingIssues(saved).length)throw Error('Simulation consulting content failed validation.');return saved;
}
export function completeSimulationSummary(p){return {version:p.cultureSimulationVersion,responses:Object.fromEntries(['m','s','w'].map(g=>[g,p.culture7.responses[g].length])),approvedFindings:p.cultureEvidence.analysisFindings.filter(f=>f.status==='Approved'&&!f.archived).length,linkedInterventions:p.cultureWorkflow.records.filter(r=>r.kind==='programmes'&&r.sourceFindingId).length,level:p.cultureEnterpriseScenario.level,commonCoreQuestions:p.cultureComparisonSurvey.questions.length};}
export async function saveCompleteSimulation(env,owner,actor,{readWorkspace,audit,fail}){
 for(let attempt=0;attempt<3;attempt++){
 const state=await readWorkspace(env,owner),old=state.payload?.projects?.find(p=>p.id===template.id);if(!old)fail('TST simulation project not found.',404);
 const p=completeSimulationProject(old,actor);if(p===old)return {...state,simulation:completeSimulationSummary(p),changed:false};
 const revision=state.revision+1,at=new Date().toISOString(),backup=`simulation-backups/${owner}/${template.id}/${revision}-${crypto.randomUUID()}.json`,key=`workspace/${owner}/${revision}-${crypto.randomUUID()}.json`;
 await env.BUCKET.put(backup,JSON.stringify(old),{httpMetadata:{contentType:'application/json'}});
 p.cultureSimulationBackup=backup;state.payload.projects=state.payload.projects.map(x=>x.id===p.id?p:x);
 await env.BUCKET.put(key,JSON.stringify(state.payload),{httpMetadata:{contentType:'application/json'}});
 const result=await env.DB.prepare('UPDATE culture_workspace SET revision=?,bucket_key=?,updated_at=? WHERE owner=? AND revision=?').bind(revision,key,at,owner,state.revision).run();
 if(!result.meta?.changes){await env.BUCKET.delete(key);continue;}
 await audit(env,owner,p.id,'simulation.completed',actor.email,JSON.stringify({revision,backup,version:COMPLETE_SIM_VERSION}));
 const readback=await readWorkspace(env,owner),verified=readback.payload.projects.find(x=>x.id===p.id);if(verified.cultureSimulationVersion!==COMPLETE_SIM_VERSION||cultureConsultingIssues(verified).length)fail('Saved simulation could not be verified after reading it back.',409);
 return {...readback,simulation:completeSimulationSummary(verified),changed:true};
 }fail('Workspace changed while preparing the simulation; retry with current data.',409);
}
