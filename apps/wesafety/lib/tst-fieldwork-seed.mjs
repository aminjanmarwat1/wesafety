/* Fictional fieldwork for the existing TST test project; never replaces user records. */
export function fillTstFieldwork(p,library,actor='TST consultant · sample',at='2026-10-15T02:00:00.000Z'){
 if(p?.id!=='TST-EXAMPLE-2026-001'||!p.exampleData||!library)return false;
 p.cultureEvidence??={};const e=p.cultureEvidence;e.sources??=[];e.collectionSessions??=[];e.collectionFindings??=[];e.history??=[];let changed=false;
 const data={
 'Incident report':{code:'INC',title:'TST · Incident record review · sample',scope:'SYNTHETIC · training rooms and equipment store',periodFrom:'2026-09-01',periodTo:'2026-10-14',activity:'Review injury, near-miss and unsafe-event records',sample:'Three fictional event records: injury, near miss and equipment fault',dimension:'A4D2',file:'/fieldwork-examples/incident-reports.txt',findings:[
 'SYNTHETIC: Incident IR-01 (minor handling injury, 05 Sep) identifies trolley condition, task planning and supervision, beyond the immediate handling error. The review records responsible owners and due dates.',
 'SYNTHETIC: IR-01 action closure is signed, but a follow-up sample still found one unsuitable trolley in use. Closure does not establish sustained effectiveness; further control checks are needed.',
 'SYNTHETIC: NM-02 (trip near miss, 10 Sep) was reported within the shift. The fictional report records a supervisor thanking the reporter, without blaming the individual.',
 'SYNTHETIC: The briefing attendance list exists for NM-02, but feedback to all affected staff and understanding on the second shift were not demonstrated.',
 'SYNTHETIC: UE-03 (equipment fault, 15 Sep) records a missed pre-use check, a change in setup and time pressure. Isolation was applied before further use.',
 'SYNTHETIC: Two repeated cable-management events point to a planning/control-verification gap. Actions require a repeat-task effectiveness check; do not infer improvement from fewer reports.'
 ]},
 Document:{code:'DOC',title:'TST · Document review · sample',scope:'SYNTHETIC · safety arrangements and training operations',periodFrom:'',periodTo:'',activity:'Review policy, competence records and safety meeting actions',sample:'Policy POL-01 rev 2, competence matrix CM-01 rev 1 and meeting minutes SM-09',dimension:'A2D1',file:'/fieldwork-examples/documents.txt',findings:[
 'SYNTHETIC: POL-01 rev 2 defines director, supervisor and worker responsibilities, resources and stop-work authority. The current controlled copy is accessible in the sample training-room folder.',
 'SYNTHETIC: PROC-02 rev 3 matches the sample equipment setup; an old printed rev 1 remains in the store and must be withdrawn. Document availability alone does not prove consistent application.',
 'SYNTHETIC: CM-01 rev 1 includes an observed practical check as well as attendance. Three trainers have signed competence checks; one assistant still requires supervised practice.',
 'SYNTHETIC: The competence-gap log names an owner and due date for the assistant. Follow-up evidence has not yet established independent competence.',
 'SYNTHETIC: SM-09 minutes record worker concerns, decisions, owners and deadlines. One concern about reporting feedback remains open and must be compared with worker interviews.',
 'SYNTHETIC: A learning bulletin and attendance sheet are available. The later workplace sample shows one missed check; effectiveness is partly demonstrated, not organisation-wide.'
 ]},
 Observation:{code:'OBS',title:'TST · Workplace observation · sample',scope:'SYNTHETIC · practical training room, store and exit route',periodFrom:'',periodTo:'',activity:'Practical-class preparation, equipment checks and supervisor interaction',sample:'Three fictional task preparations; two trainers and one assistant; day shift only',dimension:'A3D1',file:'/fieldwork-examples/observations.txt',findings:[
 'SYNTHETIC: At 09:05 the exit route was clear and training equipment isolated; a loose extension cable crossed a preparation route. These are observed conditions, not a culture-level conclusion.',
 'SYNTHETIC: The assistant raised the cable concern. The supervisor paused preparation, rerouted the cable and checked the route before restarting.',
 'SYNTHETIC: Two of three sampled preparations used the pre-class checklist. One assistant omitted the isolation confirmation; the supervisor intervened before equipment use.',
 'SYNTHETIC: A changed room layout prompted a task review and a revised cable route. Handover to the next shift was not sampled.',
 'SYNTHETIC: The trainer invited questions and an assistant challenged the cable route. The concern was acknowledged; the sample is too small to generalise to the whole organisation.',
 'SYNTHETIC: The supervisor supported the pause despite the class schedule. The observer did not verify whether earlier reported concerns received feedback.'
 ]}}
 for(const [kind,d] of Object.entries(data)){
  const sid='FW26-'+d.code+'-SESSION',prior=e.collectionSessions.find(s=>s.id===sid);if(prior?.archived)continue;
  const questions=library.questions.filter(q=>q.kind===kind&&!q.archived&&/^(EC-\d+-Q[12]|OS-Q\d+)$/.test(q.id)&&library.categories.some(c=>c.id===q.category&&!c.archived));
  if(!questions.length)continue;
  let session=prior;if(!session){session={id:sid,kind,title:d.title,assessor:actor,date:'2026-10-15',scope:d.scope,periodFrom:d.periodFrom,periodTo:d.periodTo,activity:d.activity,start:'09:00',end:'10:10',sample:d.sample,sourceIds:[],version:1,by:actor,at,fieldworkExample:true};e.collectionSessions.push(session);changed=true;}
  for(const [i,q] of questions.entries()){
   const id='FW26-'+d.code+'-'+q.id,old=e.sources.find(s=>s.id===id),oldFinding=e.collectionFindings.find(f=>f.sessionId===sid&&f.questionId===q.id);if(old?.archived||oldFinding?.archived)continue;
   const dimension=q.guideDimension||d.dimension,text=d.findings[i%6],notes='SYNTHETIC: one training centre and one shift. Compare with worker/supervisor interviews and the other evidence techniques. No actual people, events or observations are asserted.',section=kind==='Observation'?'':'Section '+(i%6+1)+' · '+q.id;
   if(!old){const status=kind==='Document'&&i%6===5||kind==='Incident report'&&i%6===3?'Needs clarification':'Verified for use';const src={id,kind,title:'SYNTHETIC · '+(library.categories.find(c=>c.id===q.category)?.name||kind)+' · '+q.id,date:'2026-10-15',scope:d.scope,content:text+'\n\nSampling / contrary evidence:\n'+notes,reference:'FW26-'+d.code+' · '+section,href:d.file,dimension,category:dimension.slice(0,2),collectionCategory:q.category,collectionQuestion:q.id,questionSnapshot:q.text,suggestedCriteria:[],version:1,by:actor,at,fieldworkExample:true,exampleVerification:{status,note:'SYNTHETIC CONSULTANT REVIEW: '+(status==='Verified for use'?'The supplied example record, section, date and scope are traceable. Findings and limitations are recorded; usability does not establish that a culture criterion is Met.':'The supplied record is traceable, but confirmation of learning/application is incomplete. Obtain follow-up evidence before relying on the claimed effectiveness.')}};
    if(kind==='Observation'){src.collectionSessionId=sid;src.assessmentDetails={observer:actor,activity:d.activity,start:'09:00',end:'10:10',shift:'Day',method:'Direct',sampleSize:3,sampleUnit:'Tasks',control:'Pre-class checks, isolation, cable routing and clear exits',practice:i%6===2?'Deviation observed':'Consistent with control',focus:i%6<2?'Conditions and controls':i%6<4?'Management system implementation':'Behaviour and interactions',responseToIssue:'SYNTHETIC: supervisor paused preparation, corrected the deviation and checked before restart.',limitations:notes};}
    else src.recordReview={section,version:kind==='Document'?'Sample revision as stated in supplied record':'',status:kind==='Document'?'Current':'',periodFrom:d.periodFrom,periodTo:d.periodTo,findings:text,limitations:notes};
    e.sources.push(src);changed=true;
   }
   if(!session.sourceIds.includes(id)){session.sourceIds.push(id);changed=true;}
   if(!oldFinding){e.collectionFindings.push({id:'FW26-FIND-'+d.code+'-'+q.id,sessionId:sid,kind,questionId:q.id,questionSnapshot:q.text,evidenceFileId:'',sourceIds:[id],section,findings:text,notes,dimension,version:1,by:actor,at,fieldworkExample:true});changed=true;}
  }
 }
 if(changed){e.workflowVersion=2;e.review=null;e.history.push({action:'Complete fictional incident, document and observation fieldwork added',by:actor,at});}
 return changed;
}
