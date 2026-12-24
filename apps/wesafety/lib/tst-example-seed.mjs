import fieldworkLibrary from './tst-fieldwork-library.mjs';
import {fillTstFieldwork} from './tst-fieldwork-seed.mjs';
import {upgradeTstSurveyRespondents} from './tst-survey-respondent-example.mjs';
import fixture from './tst-example-data.mjs';
import {validateDirectory} from './customer-service.mjs';
import {upgradeTstEvidenceExample} from './tst-evidence-example-upgrade.mjs';
import {upgradeTstDecisionExample} from './tst-decision-example-upgrade.mjs';
import {upgradeThreeChoiceProject} from './culture-scale-policy.mjs';
const clone=x=>JSON.parse(JSON.stringify(x));
export async function seedTstExample(env,owner,actor,helpers){
 const {readWorkspace,registerInstrument,audit,fail}=helpers,state=await readWorkspace(env,owner),projectId=fixture.project.id;
 const marker=await env.DB.prepare('SELECT id FROM culture_audit WHERE owner=? AND project=? AND action=? LIMIT 1').bind(owner,projectId,'example.seeded').first();
 const existing=state.payload?.projects?.find(p=>p.id===projectId);
 if(marker&&!existing)return {...state,created:false,removed:true};
 if(!existing){
  let directory=await env.DB.prepare('SELECT revision,data FROM customer_directory WHERE owner=?').bind(owner).first();
  const customers=directory?JSON.parse(directory.data):[];
  if(!customers.some(c=>c.id===fixture.customer.id)){
   const next=validateDirectory([...customers,clone(fixture.customer)]),revision=directory?.revision||0,at=new Date().toISOString();
   const query=revision===0?env.DB.prepare('INSERT OR IGNORE INTO customer_directory (owner,revision,data,updated_at) VALUES (?,?,?,?)').bind(owner,1,JSON.stringify(next),at):env.DB.prepare('UPDATE customer_directory SET revision=?,data=?,updated_at=? WHERE owner=? AND revision=?').bind(revision+1,JSON.stringify(next),at,owner,revision);
   const write=await query.run();if(!write.meta?.changes)fail('Customer data changed during example creation. Reload and try again.',409);
  }
  const payload=clone(state.payload||{version:'TST-CULTURE-WORKSPACE-v1',projects:[],clients:[],wcms:{version:'TST-WCMS-v1',profiles:[],development:[],history:[]},training:{}}),p=clone(fixture.project);
  p.lead=payload.projects.find(p=>p.service==='culture'&&p.lead)?.lead||p.lead;p.team=[];
  await registerInstrument(env,p.cultureInstrument);
  payload.projects.push(p);if(!payload.clients.some(c=>c.id===fixture.client.id))payload.clients.push(clone(fixture.client));
  payload.wcms??={version:'TST-WCMS-v1',profiles:[],development:[],history:[]};payload.wcms.profiles??=[];for(const profile of fixture.wcms?.profiles||[])if(!payload.wcms.profiles.some(x=>x.id===profile.id))payload.wcms.profiles.push(clone(profile));
  payload.training??={};payload.training.tdEmp??=[];for(const employee of fixture.employees||[])if(!payload.training.tdEmp.some(x=>x.id===employee.id))payload.training.tdEmp.push(clone(employee));
  upgradeTstEvidenceExample(payload);
  upgradeTstDecisionExample(payload);
  upgradeThreeChoiceProject(p);upgradeTstSurveyRespondents(p);p.cultureEvidence.collectionLibrary??=clone(fieldworkLibrary);fillTstFieldwork(p,p.cultureEvidence.collectionLibrary);await registerInstrument(env,p.cultureInstrument);
  const revision=state.revision+1,at=new Date().toISOString(),key=`workspace/${owner}/${revision}-${crypto.randomUUID()}.json`;
  await env.BUCKET.put(key,JSON.stringify(payload),{httpMetadata:{contentType:'application/json'}});
  await env.DB.prepare('INSERT OR IGNORE INTO culture_workspace (owner,revision,bucket_key,updated_at) VALUES (?,0,\'\',\'\')').bind(owner).run();
  const changed=await env.DB.prepare('UPDATE culture_workspace SET revision=?,bucket_key=?,updated_at=? WHERE owner=? AND revision=?').bind(revision,key,at,owner,state.revision).run();
  if(!changed.meta?.changes){const latest=await readWorkspace(env,owner);if(!latest.payload?.projects?.some(p=>p.id===projectId))fail('The workspace changed during example creation. Reload and try again.',409);}
  else await audit(env,owner,projectId,'example.seeded',actor.email,fixture.version);
 }
 if(existing){
  const payload=clone(state.payload);
  const evidenceChanged=upgradeTstEvidenceExample(payload),decisionChanged=upgradeTstDecisionExample(payload),scaleChanged=upgradeThreeChoiceProject(payload.projects.find(p=>p.id===projectId));
  const respondentsChanged=upgradeTstSurveyRespondents(payload.projects.find(p=>p.id===projectId));
  const fieldworkProject=payload.projects.find(p=>p.id===projectId);fieldworkProject.cultureEvidence??={};fieldworkProject.cultureEvidence.collectionLibrary??=clone(fieldworkLibrary);const fieldworkChanged=fillTstFieldwork(fieldworkProject,fieldworkProject.cultureEvidence.collectionLibrary);
  if(evidenceChanged||decisionChanged||scaleChanged||respondentsChanged||fieldworkChanged){
   await registerInstrument(env,payload.projects.find(p=>p.id===projectId).cultureInstrument);
   const revision=state.revision+1,at=new Date().toISOString(),key=`workspace/${owner}/${revision}-${crypto.randomUUID()}.json`;
   await env.BUCKET.put(key,JSON.stringify(payload),{httpMetadata:{contentType:'application/json'}});
   const changed=await env.DB.prepare('UPDATE culture_workspace SET revision=?,bucket_key=?,updated_at=? WHERE owner=? AND revision=?').bind(revision,key,at,owner,state.revision).run();
   if(!changed.meta?.changes)fail('The workspace changed during example upgrade. Reload and try again.',409);
   await audit(env,owner,projectId,'example.evidence.upgraded',actor.email,'TST-EVIDENCE-EXAMPLE-v2');
  }
 }
 // Three downloadable text evidence files; no fabricated real-company documents.
 const ownerHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(owner))),x=>x.toString(16).padStart(2,'0')).join('').slice(0,16);
 const documents=[['EX-TST-Interview-Notes.txt',fixture.project.cultureFollow.eba],['EX-TST-Safety-Control-Review.txt',fixture.project.cultureFollow.checkBaseline],['EX-TST-Action-and-Follow-up.txt',fixture.project.cultureFollow.check]];
 for(let i=0;i<documents.length;i++){
  const [filename,records]=documents[i],id=`EX-EVID-${ownerHash}-${i+1}`,found=await env.DB.prepare('SELECT id FROM culture_evidence WHERE id=? AND owner=?').bind(id,owner).first();if(found)continue;
  const body='TST EDUCATION — SYNTHETIC EXAMPLE ONLY\nNot a real assessment, interview or company record.\n\n'+Object.entries(records).map(([key,x])=>`${key}\nStatus: ${x.status}\n${x.evidence}\nAction: ${x.action}\nOwner: ${x.owner}\nDue: ${x.due}\nVerification: ${x.verification}\n`).join('\n'),key=`evidence/${owner}/${projectId}/${id}`;
  await env.BUCKET.put(key,body,{httpMetadata:{contentType:'text/plain;charset=utf-8'}});
  await env.DB.prepare('INSERT OR IGNORE INTO culture_evidence (id,owner,project,filename,bucket_key,size,created_at) VALUES (?,?,?,?,?,?,?)').bind(id,owner,projectId,filename,key,new TextEncoder().encode(body).length,new Date().toISOString()).run();
 }
 return {...await readWorkspace(env,owner),created:!existing,project:projectId};
}
