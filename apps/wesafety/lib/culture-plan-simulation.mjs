import {planIntakeSeed} from './culture-plan-intake.mjs';
export const PLAN_SIM_ID='PQ-HSE-2026-REV01-SIM';
export function planSimulationSeed(project){
 if(project.id!=='TST-EXAMPLE-2026-001'||project.cultureGovernanceTools?.phuQuocRetired)return project;
 const existing=project.cultureGovernanceTools?.plans?.find(x=>x.id===PLAN_SIM_ID);
 if(existing){if(existing.simulationVersion>=2)return project;const migrated=structuredClone(project),mg=migrated.cultureGovernanceTools,task=mg.hoshin.actions.find(x=>x.id===PLAN_SIM_ID+'-A21');mg.plans.find(x=>x.id===PLAN_SIM_ID).simulationVersion=2;if(task?.effectiveness?.note?.startsWith('SIM: follow-up sampling indicates')){Object.assign(task.effectiveness,{result:'Partly effective',note:'SIM: repeat audit findings remain open; corrective task A23 must be reworked and checked.',followup:PLAN_SIM_ID+'-A23'});const event=task.history?.findLast(x=>x.op==='effectiveness');if(event)Object.assign(event,task.effectiveness);}return migrated;}
 const p=planIntakeSeed(project),g=p.cultureGovernanceTools,source='PQ-HSE-2026-REV01',map=id=>id.replace(source,PLAN_SIM_ID),clone=x=>structuredClone(x);
 const consultant='consultant@simulation.invalid',owner='client.owner@simulation.invalid',sponsor='sponsor@simulation.invalid',reviewer='reviewer@simulation.invalid',at='2026-09-30T09:00:00.000Z';
 const programme=p.cultureWorkflow?.records?.find(x=>x.kind==='programmes'&&x.cultureDimension==='A2D1'&&!x.archived)?.id;
 if(!programme)return project;
 const plan={...clone(g.plans.find(x=>x.id===source)),id:PLAN_SIM_ID,title:'HSE Objectives & Action Plan 2026 · Simulation',simulation:true,simulationAsOf:'2026-09-30',simulationVersion:2,sourcePlanId:source,status:'Approved for delivery',version:1,approval:{by:consultant,at:'2026-01-05T09:00:00.000Z',note:'SIMULATED client delegation and release for workflow testing only.',authorityReference:'SIM-AUTH-2026-001 (fictional)',capacity:'Simulated consultant acting on behalf of client'},history:[{op:'simulation-created',by:consultant,at,note:'Fictional test scenario. Original Word and prepared Excel remain unchanged.',version:1}]};g.plans.push(plan);
 const configs=[
  ['Number of HSE legal or regulatory penalties','SIM baseline 2025: 1 penalty.','SIM legal compliance and penalty register',[0,0,0,0,0,0,0,0,0],15],
  ['Number of lost-time injuries','SIM baseline 2025: 1 LTI.','SIM incident register and lost-time classification',[0,0,0,0,0,0,0,0,0],20],
  ['Recordable cases × 200,000 / hours worked','SIM baseline 2025: TRIR 0.6 using 200,000 hours.','SIM incident classification register and exposure-hour ledger',[0,0,1,0,0,0,0,0,0],20],
  ['Number of major environmental incidents','SIM baseline 2025: 1 major event.','SIM environmental incident register',[0,0,0,0,0,0,0,0,0],15],
  ['Fit clearances / eligible pre-mobilisation clearance checks × 100','SIM baseline 2025: 95% of clearance checks met requirements.','SIM occupational-health clearance ledger. YTD weights clearance checks, not unique people.',[100,100,99,100,100,100,100,100,98],20],
  ['Number of trees planted and accepted','SIM baseline 2025: 2,000 accepted trees.','SIM planting acceptance records and plot inventory',[0,0,0,0,3000,0,0,0,1000],10]
 ];
 for(const raw of g.objectives.filter(x=>x.sourcePlanId===source&&!x.kpiOf)){
  const x=clone(raw),n=raw.sourceOriginal.number,c=configs[n-1];Object.assign(x,{id:map(x.id),sourcePlanId:PLAN_SIM_ID,simulation:true,sourceReview:'Reviewed',programme,owner,accountable:sponsor,status:'Approved',revision:1,measure:c[0],baseline:c[1],source:c[2],actions:'SIM: execute the linked source activities; verify output and review KPI performance separately.',resources:'SIM: consulting lead, client HSE team, departmental PICs and scheduled management review.',weight:c[4],rateFactor:n===3?200000:null,approval:{by:consultant,at:'2026-01-05T08:00:00.000Z',note:'SIM: scope, calculation and monthly targets agreed for testing.',authorityReference:'SIM-AUTH-2026-001',onBehalfOf:sponsor},consultantReview:{by:consultant,at,note:'SIM: original objective retained; definitions and monthly plan completed for testing.'}});
  x.months=Array.from({length:12},(_,i)=>{const target=n===6?(i===4?5000:0):n===5?100:n===3?0.3:0,m={target,actual:null,review:null};if(i>8)return m;const value=c[3][i],num=n===3||n===5?value:null,den=n===3?100000:n===5?100:null;return {...m,actual:n===3?value*2:value,numerator:num,denominator:den,evidence:`SIM-KPI-O${n}-${String(i+1).padStart(2,'0')} — fictional ledger for workflow testing`,remarks:'SIMULATED monthly result; not client performance.',followup:n===6?'SIM: reconcile planting acceptance and complete outstanding quantity.':n===5&&i===8?'SIM: resolve outstanding clearances before mobilisation.':'',by:consultant,at:`2026-${String(i+1).padStart(2,'0')}-${i===1?'28':'30'}T08:00:00.000Z`,review:{by:sponsor,at,note:'SIM: reviewed ledger, calculation and any shortfall.'}};});g.objectives.push(x);
 }
 for(const r of g.hoshin.priorities.filter(x=>x.sourcePlanId===source)){g.hoshin.priorities.push({...clone(r),id:map(r.id),sourcePlanId:PLAN_SIM_ID,objectives:r.objectives.map(map),owner:sponsor,due:'2027-01-31',programme,simulation:true});}
 const verified=[1,2,3,6,11,15,16,21,22,27,28,29,32,33,40],waiting=[7,8,9,17,18,19,20,37],returned=[10,23,30,41],progress=[4,14,24,25,31,34,38,39];
 const monthNames={Jan:1,Feb:2,Mar:3,Apr:4,May:5,June:6,Aug:8,Sept:9,Dec:12};
 for(const raw of g.hoshin.actions.filter(x=>x.sourcePlanId===source)){
  const x=clone(raw),n=x.sourceOriginal.number,t=x.title.toLowerCase(),schedule=x.sourceOriginal.timeline;
  const linkedApp=/observation card/.test(t)?'safety-card':/training|induction/.test(t)?'training':/risk and opportunity/.test(t)?'risk':/inspection/.test(t)?'inspection':/audit/.test(t)?'audit':'other';
  const tool=linkedApp==='other'?(/health check|alcohol/.test(t)?'Occupational health register (planned app; use test ledger)':/emergency|medevac|drill\/exercise|ecc room/.test(t)?'Emergency preparedness log (planned app; use test ledger)':/document|procedure/.test(t)?'HSE document control register (planned app; use test ledger)':'Client HSE action register'):'';
  const month=monthNames[schedule.split(' ')[0]]||9,year=schedule.includes('2027')?2027:2026,due=`${year}-${String(month).padStart(2,'0')}-${month===2?'28':'30'}`;
  const recurrence=schedule==='Weekly'?'Weekly':schedule==='Per 6 months'?'Half-yearly':/Through|Monthly/.test(schedule)?'Monthly':'Once';
  const status=verified.includes(n)?'Verified':waiting.includes(n)?'Awaiting verification':returned.includes(n)?'Changes required':progress.includes(n)?'In progress':'Open';
  const check=linkedApp==='training'?'Observe a participant demonstrate the required task and confirm the training matrix is updated.':linkedApp==='risk'?'Sample the named work area and confirm the identified controls are in use.':linkedApp==='safety-card'?'Trace a reported observation through assignment, corrective action and feedback to the reporter.':linkedApp==='audit'||linkedApp==='inspection'?'Sample findings and verify closure evidence at the work location.':n===41?'Reconcile accepted planting quantity and check survival at the agreed follow-up date.':/health|alcohol/.test(t)?'Check aggregate clearance coverage and confirm unresolved cases are withheld from mobilisation.':'Sample the approved output with its intended users and confirm the required practice is applied.';
  Object.assign(x,{id:map(x.id),priority:map(x.priority),objectives:x.objectives.map(map),sourcePlanId:PLAN_SIM_ID,simulation:true,sourceReview:'Reviewed',owner,accountable:sponsor,verifier:reviewer,collaborators:[consultant],start:'2026-01-05',due,recurrence,recurrenceConfirmed:true,linkedApp,customTool:tool,sourceReference:'SIM-REF-A'+String(n).padStart(2,'0'),resources:(x.resources||'Client team and consulting support')+'; SIM allocation: 1 client PIC and 1 consultant review session.',budget:2000000+n*100000,currency:'VND',budgetApproval:{by:sponsor,at:'2026-01-05T09:00:00.000Z',note:'SIM: fictional resources approved for testing.'},effectivenessMeasure:check,status,consultantReview:{by:consultant,at,note:'SIM: source schedule interpreted as one tracked cycle; recurring cycles need separate delivery records.'},history:[{op:'assignment',by:consultant,at:'2026-01-05T09:00:00.000Z',note:'SIM: responsibility, schedule and acceptance criteria assigned.',status:'Open'}]});
  if(status==='In progress'){x.progress={by:consultant,at,note:'SIM: working draft prepared; departmental input and acceptance checks remain outstanding.',nextStep:'Complete '+x.deliverable+' and submit the test evidence.'};x.recordedBy=consultant;x.onBehalfOf=owner;x.history.push({op:'progress',by:consultant,at,note:x.progress.note,status});}
  if(['Verified','Awaiting verification','Changes required'].includes(status)){x.note='SIM: prepared '+x.deliverable+'. Submitted for independent review against the action scope.';x.evidence=`SIM-EVIDENCE-A${String(n).padStart(2,'0')} — fictional output: ${x.deliverable}. Source department: ${x.department}. This is a test narrative, not an uploaded client document.`;x.recordedBy=consultant;x.onBehalfOf=owner;x.history.push({op:'deliver',by:consultant,at,note:x.note,evidence:x.evidence,status:'Awaiting verification'});}
  if(status==='Verified'||status==='Changes required'){x.verification={by:reviewer,at,note:status==='Verified'?'SIM: sampled the test output and accepted delivery. Effectiveness assessed separately.':'SIM: returned — output does not yet demonstrate complete coverage; revise evidence and resubmit.'};x.history.push({op:'verify',by:reviewer,at,note:x.verification.note,status});}
  if(status==='Verified'&&n!==40){x.effectiveness={by:reviewer,at,result:'Effective',note:'SIM: follow-up sampling indicates the required practice is applied. '+check,evidence:'SIM-FOLLOWUP-A'+n,followup:''};x.history.push({op:'effectiveness',...x.effectiveness});}
  if(n===21&&x.effectiveness){x.effectiveness.result='Partly effective';x.effectiveness.note='SIM: repeat audit findings remain open; corrective task A23 must be reworked and checked.';x.effectiveness.followup=PLAN_SIM_ID+'-A23';x.history[x.history.length-1]={op:'effectiveness',...x.effectiveness};}
  g.hoshin.actions.push(x);
 }
 return p;
}

/* Additive example-only migration. Source intake and existing deliveries are immutable. */
export function planSimulationCycles(project){
 if(project.id!=='TST-EXAMPLE-2026-001'||project.cultureGovernanceTools?.phuQuocRetired)return project;
 const seeded=planSimulationSeed(project),plan=seeded.cultureGovernanceTools?.plans?.find(x=>x.id===PLAN_SIM_ID);
 if(!plan||plan.cycleSeedVersion>=1)return seeded;
 const p=structuredClone(seeded),g=p.cultureGovernanceTools,roots=g.hoshin.actions.filter(x=>x.sourcePlanId===PLAN_SIM_ID&&!x.cycleRootId),asOf='2026-09-30';
 const key=d=>d.toISOString().slice(0,10),add=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return key(d);};
 for(const root of roots){
  if(!['Weekly','Monthly','Half-yearly'].includes(root.recurrence))continue;
  const dates=[];
  if(root.recurrence==='Weekly'){for(let day='2026-01-09';day<='2026-12-31';day=add(day,7))dates.push(day);}
  else for(let m=1;m<=12;m++){if(root.recurrence==='Half-yearly'&&![3,9].includes(m))continue;dates.push(key(new Date(Date.UTC(2026,m,0,12))));}
  const sourceWeek=d=>{const date=new Date(d+'T12:00:00Z');return add(d,-((date.getUTCDay()+6)%7));};
  for(const due of dates){
   if(root.recurrence==='Weekly'?sourceWeek(due)===sourceWeek(root.due):due.slice(0,7)===root.due.slice(0,7))continue;
   const id=root.id+'-C'+due.replaceAll('-','');if(g.hoshin.actions.some(x=>x.id===id||(x.cycleRootId===root.id&&x.due===due)))continue;
   const future=due>asOf,n=root.sourceOriginal.number,recent=due>='2026-09-01',status=future?'Open':recent?(['In progress','Awaiting verification','Changes required','Verified'][n%4]):'Verified';
   const x=structuredClone(root),start=root.recurrence==='Weekly'?add(due,-4):due.slice(0,8)+'01',at=due+'T09:00:00.000Z';
   Object.assign(x,{id,cycleRootId:root.id,cyclePeriod:due.slice(0,7),title:root.title+' · '+due,start,due,status,previousCycle:null,nextCycle:null,linkedResults:[],note:'',evidence:'',verification:null,effectiveness:null,progress:null,history:[],recordedBy:'',onBehalfOf:'',sourceReference:'SIM-CYCLE-A'+n+'-'+due,simulationScheduleAssumption:'Fictional scheduling for testing: '+root.recurrence+'. Source wording: '+root.sourceOriginal.timeline+'. Dates require client agreement before real use.'});
   x.executionSteps=[`Confirm the scope and current records with ${root.department}.`,`Carry out: ${root.title}.`,`Produce: ${root.deliverable}. Record coverage, exceptions and responsible follow-up owners.`,`Submit the dated output to ${root.verifier}. Resolve review comments.`,root.effectivenessMeasure];
   x.history.push({op:'schedule',by:'consultant@simulation.invalid',at:'2026-01-05T09:00:00.000Z',status:'Open',note:x.simulationScheduleAssumption});
   if(status==='In progress')x.progress={by:x.owner,at,note:'SIM: records collected for '+due+'; departmental confirmation remains outstanding.',nextStep:'Complete '+root.deliverable+' and submit the dated evidence.'};
   if(['Awaiting verification','Changes required','Verified'].includes(status)){
    x.note='SIM '+due+': completed '+root.title+'. Prepared '+root.deliverable+' for '+root.department+'.';
    x.evidence='SIM-EVIDENCE-A'+n+'-'+due+': fictional '+root.deliverable+'; period '+start+' to '+due+'. '+(status==='Changes required'?'Coverage missing for one operating area; resubmission required.':'Recorded coverage and departmental acknowledgement available in this fictional scenario.');
    x.recordedBy=x.owner;x.history.push({op:'deliver',by:x.owner,at,note:x.note,evidence:x.evidence,status:'Awaiting verification'});
   }
   if(['Verified','Changes required'].includes(status)){x.verification={by:x.verifier,at:due+'T10:00:00.000Z',note:status==='Verified'?'SIM: checked scope, dated output and traceability; delivery accepted.':'SIM: return for correction — add evidence for the missing operating area.'};x.history.push({op:'verify',...x.verification,status});}
   if(status==='Verified'&&due<'2026-09-01'){x.effectiveness={by:x.verifier,at:due+'T11:00:00.000Z',result:'Effective',note:'SIM: sampled implementation during this period. '+root.effectivenessMeasure,evidence:'SIM-FOLLOWUP-A'+n+'-'+due,followup:''};x.history.push({op:'effectiveness',...x.effectiveness});}
   g.hoshin.actions.push(x);
  }
 }
 const updated=g.plans.find(x=>x.id===PLAN_SIM_ID);updated.cycleSeedVersion=1;updated.cycleScheduleNote='SIMULATION: additional independent delivery cycles for 2026. Through-year activities use a monthly test cadence, ECC checks weekly, and six-monthly reviews March/September. Original 41 task records and all client intake remain unchanged.';return p;
}
