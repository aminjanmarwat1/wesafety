import {governanceWorkspaceAction} from './culture-governance-workspace.mjs';
import {leaderStandardAction} from './culture-leader-standard.mjs';
import {programmeManage} from './culture-programme-manage.mjs';
import {leadershipAction} from './culture-leadership.mjs';
import {taskRaci,listValues} from './culture-raci.mjs';
import {cultureIntegrityFingerprint,cultureEvidenceInputs} from './culture-integrity.mjs';
import catalogue from '../public/culture-improvement-toolkit.json' with {type:'json'};
const clean=x=>String(x??'').trim(),mail=x=>clean(x).toLowerCase();
const fail=(s,status=422)=>{throw Object.assign(Error(s),{status});};
const validDate=s=>{const d=new Date(s+'T00:00:00Z');return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;};
export function toolkitAction(project,actor,role,input,members=[],sourceKey){
 if(input.operation?.startsWith('toolkit-gov-'))return governanceWorkspaceAction(project,actor,role,input,members);
 if(input.operation?.startsWith('toolkit-lsw-'))return leaderStandardAction(project,actor,role,input,members,sourceKey);
 if(input.operation?.startsWith('toolkit-programme-'))return programmeManage(project,actor,role,input);
 if(['toolkit-leadership-save','toolkit-leadership-verify'].includes(input.operation))return leadershipAction(project,actor,role,input,members,sourceKey);
 const p=structuredClone(project),op=input.operation,who=mail(actor.email),at=new Date().toISOString(),editor=['owner','consultant'].includes(role);
 if(!editor&&!['toolkit-session'].includes(op))fail('Only a consultant can prepare programmes and activities.',403);
 p.cultureWorkflow??={records:[],history:[]};p.culturePDCA??={};p.cultureWorkflow.records??=[];
 let r=p.cultureWorkflow.records.find(x=>x.kind==='programmes'&&x.id===input.programme);
 const draft=(record)=>({cycle:1,status:'Draft',team:{consultant:who,clientOwner:'',sponsor:'',reviewer:''},tasks:[],history:[],cycles:[],plan:{title:record.title,problem:record.current||'',target:record.metricTarget||record.required||'',baseline:record.metricBaseline||'',metric:record.metricDefinition||'',due:record.due||'',resources:record.resources||'',activities:record.steps||'',scope:record.scope||''}});
 const task=(t)=>({id:crypto.randomUUID(),title:t.title,tool:t.tool,side:'TST',assignee:'',reviewer:'',support:'',start:'',due:'',output:t.output,status:'Not started',evidence:'',progress:'',comments:[],sessions:[]});
 if(op==='toolkit-create'){
  const preset=catalogue.programmes.find(x=>x.id===input.template);if(input.template&&!preset)fail('Select a valid programme template.');
  const title=clean(input.title)||preset?.title;if(!title)fail('Enter a programme title.');const pillar=clean(input.pillar)||preset?.pillar;if(!/^A[1-6]$/.test(pillar))fail('Select one of the six pillars.');
  r={id:'CW-'+crypto.randomUUID(),kind:'programmes',title,current:'',required:preset?.purpose||'',alignment:'Proposed',status:'Not started',owner:'',due:'',source:'Consultant programme draft',improvement:{stage:'Draft',findingIds:[],sources:[],pillar,template:preset?.id||'',methods:[]}};
  p.cultureWorkflow.records.push(r);p.culturePDCA[r.id]=draft(r);p.culturePDCA[r.id].tasks=(preset?.tasks||[]).map(task);
 }else if(!r||r.archived)fail('Programme not found.',404);
 const w=p.culturePDCA[r.id]??=draft(r);
 const invalidate=()=>{w.planApproval=null;w.check=null;w.decision=null;w.sourceKey=null;w.status='Draft';};
 if(op==='toolkit-draft'){
  for(const k of ['title','problem','scope','baseline','target','metric','due','resources','activities','behaviourChange','consultantWork','clientWork','applicationCriteria','effectivenessCriteria','reviewDate','reviewPeriod'])if(input[k]!==undefined)w.plan[k]=clean(input[k]);
  if(input.behaviourChange!==undefined){w.consultingVersion=2;if(w.plan.reviewDate&&!validDate(w.plan.reviewDate))fail('Use a valid review date.');if(w.plan.due&&w.plan.reviewDate&&w.plan.reviewDate<w.plan.due)fail('The effectiveness review must be on or after the target date.');}
  if(!w.plan.title)fail('Enter a programme title.');if(w.plan.due&&!validDate(w.plan.due))fail('Use a valid target date.');
  if(input.measureSource!==undefined){const id=clean(input.measureSource);if(id&&!p.cultureWorkflow.records.some(x=>x.id===id&&x.kind==='programmes'&&!x.archived)&&!p.cultureEvidence?.analysisFindings?.some(f=>f.id===id&&!f.archived))fail('Choose a measurement source in this project.');w.plan.measureSource=id;}
  if(input.linkedRecords!==undefined)w.plan.linkedRecords=listValues(input.linkedRecords).map(id=>{const source=p.cultureWorkflow.records.find(x=>x.id===id&&x.id!==r.id&&!x.archived);if(!source)fail('Choose an available supporting record from this project.');return {id,title:source.title||id,fingerprint:cultureIntegrityFingerprint(source)};});r.title=w.plan.title;r.due=w.plan.due;invalidate();
 }else if(op==='toolkit-link'){
  const ids=listValues(input.findings||input.finding);if(!ids.length)fail('Select at least one approved finding.');const findings=ids.map(id=>{const f=p.cultureEvidence?.analysisFindings?.find(f=>f.id===id&&!f.archived),priority=p.cultureWorkflow.alignment?.priorities?.find(x=>x.findingId===id&&x.decision==='Selected');
  const legacy=p.cultureWorkflow.records.some(x=>x.kind==='programmes'&&x.sourceFindingId===f?.id&&x.sourceFindingVersion===f?.version&&x.alignment==='Selected');const key=JSON.stringify([f?.id,f?.version,'Approved',f?.title,f?.analysis,f?.action,f?.support,f?.contrary]);const agreed=priority?.status==='Agreed'&&priority.sourceKey===key;if(!f||f.status!=='Approved'||(!agreed&&!legacy))fail('Choose approved findings selected in Align.');if(p._server&&p._server.findingInputs?.[f.id]!==cultureIntegrityFingerprint({evidence:cultureEvidenceInputs(p),finding:f}))fail('Review the current evidence before linking the finding.');return {f,key};});
  const f=findings[0].f;r.sourceFindingId=f.id;r.sourceFindingVersion=f.version;r.cultureDimension=f.dimension;r.alignment='Selected';r.improvement??={};r.improvement.findingIds=ids;r.improvement.sources=findings.map(x=>({id:x.f.id,key:x.key}));
  r.current=findings.map(x=>x.f.analysis||'').join('\n');r.required=findings.map(x=>x.f.action||'').join('\n');if(!w.plan.problem)w.plan.problem=r.current;invalidate();
 }else if(op==='toolkit-raci'){
  const t=w.tasks.find(t=>t.id===input.task);if(!t)fail('Task not found.');const before=t.assignee;Object.assign(t,taskRaci(w,t,input,members,actor,role));if(t.assignee&&t.assignee===t.reviewer)fail('The responsible person and output reviewer must differ.');if(before!==t.assignee){t.review=null;t.status='Not started';}w.raciVersion=1;invalidate();
 }else if(op==='toolkit-task'){
  const old=w.tasks.find(t=>t.id===input.task);if(input.task&&!old)fail('Task not found.');if(old?.sessions?.length&&old.tool!==input.tool)fail('Keep the tool type once sessions have been recorded.');
  if(!catalogue.tools[input.tool])fail('Select a tool.');const title=clean(input.title),output=clean(input.output);if(!title||!output)fail('Enter a task title and required output.');
  const side=clean(input.side);if(!['TST','Client'].includes(side))fail('Select TST or Client.');
  const allowed=(address,s)=>!address||members.some(m=>mail(m.email)===address&&m.active!==0&&(s==='Client'?m.role==='client':['consultant','reviewer'].includes(m.role)))||(s==='TST'&&role==='owner'&&address===who);
  const assignee=mail(input.assignee),reviewer=mail(input.reviewer);if(!allowed(assignee,side)||!allowed(reviewer,'TST')||(assignee&&assignee===reviewer))fail('Assign active project accounts and a separate TST reviewer.');
  for(const k of ['start','due'])if(input[k]&&!validDate(input[k]))fail('Use valid activity dates.');if(input.start&&input.due&&input.start>input.due)fail('Due date must follow the start date.');
  const t=old||task({title,output,tool:input.tool});Object.assign(t,{title,output,tool:input.tool,side,assignee,reviewer,support:clean(input.support),start:clean(input.start),due:clean(input.due),status:'Not started',review:null});Object.assign(t,taskRaci(w,t,input,members,actor,role));if(!old)w.tasks.push(t);w.raciVersion=1;invalidate();
 }else if(op==='toolkit-session'){
  const t=w.tasks.find(t=>t.id===input.task),spec=catalogue.tools[t?.tool];if(!t||!spec)fail('Choose a task with an execution tool.');if(who!==t.assignee)fail('Only the assigned task owner can record a session.',403);
  if(!w.planApproval||w.sourceKey!==sourceKey(p,r))fail('A current client-approved plan is required to record delivery.');
  const e={id:input.entry||crypto.randomUUID(),date:clean(input.date),participants:clean(input.participants),evidence:clean(input.evidence)||(listValues(input.linkedEvidence).length?'Linked project evidence: '+listValues(input.linkedEvidence).join(', '):''),nextActions:clean(input.nextActions),fields:{},by:actor.userId,email:who,at};
  if(!validDate(e.date)||e.date>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date())||!e.participants||!e.evidence)fail('Record a valid activity date, participants and evidence.');
  for(const [key]of spec.fields)e.fields[key]=clean(input[key]);if(spec.fields.some(([k])=>!e.fields[k]))fail('Complete the tool observations and conclusions.');
  e.linkedEvidence=listValues(input.linkedEvidence).map(id=>{const source=p.cultureEvidence?.sources?.find(x=>x.id===id&&!x.archived);if(!source)fail('Selected evidence is no longer available in this project.');return {id,fingerprint:cultureIntegrityFingerprint(source),title:source.title||source.name||source.id};});
  t.sessions??=[];if(input.entry){const prior=t.sessions.find(s=>s.id===input.entry);if(!prior)fail('Session not found.');e.revisions=[...(prior.revisions||[]),{...prior,revisions:undefined}];t.sessions=t.sessions.map(s=>s.id===e.id?e:s);}else t.sessions.push(e);
  t.evidence=[...new Set(t.sessions.map(s=>s.evidence))].join('\n');t.progress=t.sessions.length+' recorded session(s)';t.status='In progress';t.review=null;w.check=null;w.decision=null;w.status='Implementing';
 }else if(!['toolkit-create'].includes(op))fail('Unknown toolkit action.');
 w.history.push({operation:op,by:actor.userId,email:who,at,note:op==='toolkit-session'?'Session recorded for '+input.task:clean(input.title)});w.updatedAt=at;return p;
}
