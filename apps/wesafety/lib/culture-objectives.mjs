export function objectiveDeliveryDates(x,daysText){
 const days=String(daysText||'').split(',').map(v=>Number(v.trim())).sort((a,b)=>a-b);
 if(x.method!=='sum'||x.months.some(m=>!Number.isInteger(m.target)||m.target>28)||days.some(d=>!Number.isInteger(d)||d<1||d>28)||new Set(days).size!==days.length||days.length<Math.max(...x.months.map(m=>m.target)))throw Error('For a count schedule, choose distinct days 1–28 and enough dates for each monthly target.');
 return x.months.flatMap((m,i)=>Array.from({length:m.target},(_,j)=>`${x.year}-${String(i+1).padStart(2,'0')}-${String(days[j]).padStart(2,'0')}`));
}
export function objectiveVerifiedCount(project,x,month){
 const period=`${x.year}-${String(month+1).padStart(2,'0')}`,seen=new Set(),records=[];
 for(const a of project.cultureGovernanceTools?.hoshin?.actions||[]){if(a.archived||a.status!=='Verified'||a.kpiScheduleId!==x.id||a.sourcePlanId!==x.sourcePlanId||!a.completionDate?.startsWith(period)||!a.resultKey||!a.evidence||a.verification?.by===a.owner||!a.verification?.by)continue;const key=a.resultKey.trim().toLowerCase();if(seen.has(key))continue;seen.add(key);records.push({id:a.id,key:a.resultKey,date:a.completionDate,evidence:a.evidence,verifiedBy:a.verification.by,verifiedAt:a.verification.at});}
 return {actual:records.length,records,signature:JSON.stringify(records)};
}
export function objectiveSummary(x,month=12){
 const rows=(x.months||[]).slice(0,month),available=rows.filter(m=>m&&m.actual!==null&&m.actual!==undefined),targets=rows.map(m=>m?.target).filter(v=>typeof v==='number');
 let actual=null,target=null;
 if(x.method==='sum'){actual=available.length?available.reduce((s,m)=>s+m.actual,0):null;target=targets.length?targets.reduce((a,b)=>a+b,0):null;}
 else if(['ratio','rate'].includes(x.method)){const denominator=available.reduce((s,m)=>s+(m.denominator||0),0);actual=denominator?(x.method==='rate'?x.rateFactor:100)*available.reduce((s,m)=>s+(m.numerator||0),0)/denominator:null;target=x.annualTarget;}
 else if(x.method==='average'){actual=available.length?available.reduce((s,m)=>s+m.actual,0)/available.length:null;target=x.annualTarget;}
 else {actual=available.length?available.at(-1).actual:null;target=x.annualTarget;}
 const complete=available.length===month,status=actual===null?'No data':!complete?'Incomplete data':(x.direction==='lower'?actual<=target:actual>=target)?'On target':'Below target';
 return {actual,target,status,reported:available.length,expected:month};
}
export function objectiveAction(project,actor,role,input,members=[]){
 const p=structuredClone(project);p.cultureGovernanceTools??={version:1,records:[],history:[]};const g=p.cultureGovernanceTools;g.objectives??=[];
 const op=input.operation.replace('toolkit-gov-objective-',''),who=String(actor.email||'').toLowerCase(),editor=['owner','consultant'].includes(role),str=v=>String(v??'').trim(),fail=m=>{throw Object.assign(Error(m),{status:422});},active=e=>members.some(m=>m.active!==0&&m.email.toLowerCase()===e),num=(v,label)=>{if(v===''||v===null||v===undefined||!Number.isFinite(Number(v))||Number(v)<0)fail('Enter a non-negative number: '+label);return Number(v);};
 if(!['owner','consultant','client','reviewer'].includes(role))fail('Your project role is read-only.');
 let x=g.objectives.find(x=>x.id===input.id);const at=new Date().toISOString();
 if(op==='define'){
  if(!editor)fail('Only consultants can define objectives.');
  const plan=str(input.plan||x?.sourcePlanId),year=Number(input.year);if(!g.plans?.some(v=>v.id===plan)||!str(input.title)||!Number.isInteger(year)||year<2000||year>2100)fail('Select a plan, enter the objective and a valid year.');
  if(x&&(x.kpiOf||x.recordKind!=='objective'))fail('Use the existing measurement editor for this record.');
  if(x&&year!==x.year&&g.objectives.some(o=>o.kpiOf===x.id&&!o.archived))fail('Keep the objective and its activities in the same year.');
  if(!x){x={id:'OBJ-'+crypto.randomUUID(),recordKind:'objective',status:'Draft',sourceReview:'Needs clarification',method:'latest',direction:'higher',annualTarget:null,unit:'',months:Array.from({length:12},()=>({target:null,actual:null,review:null})),revisions:[]};g.objectives.push(x);}
  Object.assign(x,{title:str(input.title),baseline:str(input.baseline),year,sourcePlanId:plan,revision:(x.revision||0)+1});
 }else if(op==='save'){
  if(!editor)fail('Only consultants can define objectives.');if(x?.archived)fail('Restore the objective first.');
  const kpiOf=str(input.kpiOf??x?.kpiOf),parent=kpiOf?g.objectives.find(o=>o.id===kpiOf&&!o.archived&&!o.kpiOf):null;
  if(input.unifiedActivity==='true'&&!kpiOf)fail('Select an objective before defining the activity.');
  if(kpiOf&&(!parent||parent.id===input.id||parent.year!==Number(input.year)))fail('Choose a primary objective in the same year.');
  if(x&&g.objectives.some(o=>!o.archived&&o.kpiOf===x.id)&&(kpiOf||Number(input.year)!==x.year))fail('Keep the parent objective and its KPIs in the same year; revise child KPIs first.');
  const sourcePlanId=str(x?.sourcePlanId||input.plan);if(parent&&(parent.sourcePlanId||'')!==sourcePlanId)fail('Keep the KPI in the same plan as its objective.');if(sourcePlanId&&!g.plans?.some(r=>r.id===sourcePlanId))fail('Select a plan in this project.');
  const programme=p.cultureWorkflow?.records?.find(r=>r.id===input.programme&&r.kind==='programmes'&&!r.archived&&r.cultureDimension==='A2D1');if(!programme&&!sourcePlanId)fail('Link a diagnosis or select a client plan.');if(str(input.programme)&&!programme)fail('Select a valid diagnosis.');
  const owner=str(input.owner).toLowerCase(),accountable=str(input.accountable).toLowerCase();if(!active(owner)||!active(accountable))fail('Select active project members for owner and accountable roles.');
  const year=num(input.year,'year');if(!Number.isInteger(year)||year<2000||year>2100)fail('Select a valid year.');
  const method=str(input.method),direction=str(input.direction);if(!['sum','ratio','rate','average','latest'].includes(method)||!['higher','lower'].includes(direction))fail('Choose a calculation and target direction.');
  for(const k of ['title','measure','unit','baseline','source','actions','resources'])if(!str(input[k]))fail('Complete '+k+'.');
  if(x&&(x.year!==year||x.method!==method)&&(x.months||[]).some(m=>m.actual!==null))fail('Create a new objective to change year or calculation after results are recorded.');
  const rateFactor=method==='rate'?num(input.rateFactor,'rate multiplier'):null;if(x&&x.method==='rate'&&rateFactor!==x.rateFactor&&x.months.some(m=>m.actual!==null))fail('Create a new KPI to change the rate multiplier after results exist.');if(method==='rate'&&!rateFactor)fail('Rate multiplier must be positive.');
  const annualTarget=num(input.annualTarget,'annual target'),weight=input.weight===''?null:num(input.weight??0,'weight');if(weight>100||method==='ratio'&&annualTarget>100)fail('Percentage must be between 0 and 100.');
  const targets=Array.from({length:12},(_,i)=>num(input['target'+i],'month '+(i+1)+' target'));if(method==='ratio'&&targets.some(v=>v>100))fail('Ratio targets cannot exceed 100%.');
  if(method==='sum'&&Math.abs(targets.reduce((a,b)=>a+b,0)-annualTarget)>0.001)fail('Monthly targets must total the annual target.');
  if(x){x.revisions??=[];x.revisions.push(structuredClone({...x,revisions:undefined}));}else{x={id:'OBJ-'+crypto.randomUUID(),months:[],revisions:[]};g.objectives.push(x);}
  Object.assign(x,{kpiOf,hoshinEnabled:input.hoshinEnabled===undefined?!!x.hoshinEnabled:String(input.hoshinEnabled)==='true',sourcePlanId,simulation:!!g.plans?.find(r=>r.id===sourcePlanId)?.simulation,programme:programme?.id||'',year,activityName:str(input.activityName??x.activityName),kpiName:str(input.kpiName??x.kpiName),linkedApp:str(input.linkedApp??x.linkedApp),title:str(input.title),category:str(input.category),measure:str(input.measure),unit:method==='ratio'?'%':str(input.unit),baseline:str(input.baseline),source:str(input.source),actions:str(input.actions),resources:str(input.resources),owner,accountable,method,rateFactor,direction,annualTarget,weight,status:'Draft',approval:null,revision:(x.revision||0)+1});
  if(x.sourcePlanId){const plan=g.plans?.find(r=>r.id===x.sourcePlanId);if(plan){plan.version++;}x.sourceReview='Needs revision';}
  x.months=targets.map((target,i)=>({...x.months[i],target,actual:x.months[i]?.actual??null,review:null}));
  if(input.deliveryEnabled!==undefined){x.deliveryPlan={enabled:String(input.deliveryEnabled)==='true',days:str(input.deliveryDays),verifier:str(input.deliveryVerifier).toLowerCase()};}x.submission=null;
  if(input.submit==='yes'){if(x.kpiOf&&(!x.activityName||!x.kpiName||!x.category))fail('Complete activity, KPI and category.');if(x.kpiOf&&(!active(x.deliveryPlan?.verifier)||x.deliveryPlan.verifier===owner))fail('Choose an independent verifier.');if(x.deliveryPlan?.enabled){objectiveDeliveryDates(x,x.deliveryPlan.days);if(!active(x.deliveryPlan.verifier)||x.deliveryPlan.verifier===owner)fail('Choose an independent active verifier.');}x.submission={by:who,at,revision:x.revision};}

 }else{
  if(!x)fail('Objective not found.');if(x.archived&&op!=='restore')fail('This objective is archived.');
  if(op==='schedule'){
   if(!editor&&who!==x.accountable)fail('Only consultants or the KPI approver can schedule delivery.');if(x.status!=='Approved'||x.sourcePlanId&&x.sourceReview!=='Reviewed')fail('Approve and review the KPI before scheduling.');
   if(x.method!=='sum'||x.months.some(m=>!Number.isInteger(m.target)||m.target>28))fail('Scheduling requires whole-number monthly counts, up to 28.');
   const verifier=str(input.verifier).toLowerCase();if(!active(verifier)||verifier===x.owner)fail('Select an independent active verifier.');
   const days=str(input.days).split(',').map(v=>Number(v.trim()));if(!days.length||days.some(d=>!Number.isInteger(d)||d<1||d>28)||new Set(days).size!==days.length||days.length<Math.max(...x.months.map(m=>m.target)))fail('Enter distinct days 1–28, enough for the largest monthly target.');days.sort((a,b)=>a-b);
   g.hoshin??={goals:[],priorities:[],actions:[]};g.hoshin.actions??=[];
   if(g.hoshin.actions.some(a=>a.kpiScheduleId===x.id))fail('A schedule already exists for this KPI. Edit its tasks in Work.');
   for(let i=0;i<12;i++)for(let j=0;j<x.months[i].target;j++){
    const due=`${x.year}-${String(i+1).padStart(2,'0')}-${String(days[j]).padStart(2,'0')}`;
    g.hoshin.actions.push({id:'HA-'+crypto.randomUUID(),kpiScheduleId:x.id,title:(x.activityName||x.kpiName||x.title)+' · '+due,objectives:[x.id],priority:'',sourcePlanId:x.sourcePlanId,sourceReview:'Reviewed',simulation:!!x.simulation,owner:x.owner,accountable:x.accountable,verifier,collaborators:[],start:due,due,recurrence:'Once',recurrenceConfirmed:true,deliverable:x.source,resources:x.resources,effectivenessMeasure:'Check the review is complete, controls are updated and resulting actions are assigned. '+x.measure,linkedApp:x.linkedApp||'',customTool:'',sourceReference:'',status:'Open',note:'',evidence:'',linkedResults:[],history:[{op:'schedule',by:who,at,status:'Open',note:'Created from approved KPI target; no actual result assumed.'}]});
   }
  }else if(op==='approve'){if(who!==x.accountable&&!(editor&&x.sourcePlanId&&str(input.authorityReference)))fail('Only the accountable person or an authorised consultant can approve.');if(x.sourcePlanId&&(!active(x.owner)||!active(x.accountable)||!x.baseline||!x.source||x.months.some(m=>m.target===null)||(x.method==='rate'&&!x.rateFactor)))fail('Complete the objective definition and responsibilities first.');if(x.hoshinEnabled&&(!x.strategicGoals?.length||x.strategicGoals.some(id=>!g.hoshin?.goals?.some(g=>g.id===id&&!g.archived))))fail('Link the annual objective to active breakthrough objectives first.');if(x.hoshinEnabled&&!x.catchball?.some(c=>c.kind==='Feasibility confirmed'&&c.by===x.owner&&c.revision===x.revision))fail('The responsible owner must confirm feasibility for this revision through Catchball.');if(!str(input.note))fail('Record approval reasons.');x.approval={by:who,at,note:str(input.note),authorityReference:str(input.authorityReference),onBehalfOf:who!==x.accountable?x.accountable:''};x.status='Approved';if(g.plans?.find(r=>r.id===x.sourcePlanId)?.nativePlan)x.sourceReview='Reviewed';if(x.deliveryPlan?.enabled){objectiveDeliveryDates(x,x.deliveryPlan.days);if(!active(x.deliveryPlan.verifier)||x.deliveryPlan.verifier===x.owner)fail('Select an independent active verifier.');x.sourceReview='Reviewed';}}
  else if(op==='collect'){
   if(!editor&&who!==x.owner)fail('Only the owner or consultant can collect results.');if(x.status!=='Approved'||x.sourceReview!=='Reviewed'||x.method!=='sum')fail('Use an approved, reviewed count KPI.');const i=Number(input.month);if(!Number.isInteger(i)||i<0||i>11)fail('Select a month.');const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());if(`${x.year}-${String(i+1).padStart(2,'0')}`>today.slice(0,7))fail('Future actuals cannot be recorded.');const result=objectiveVerifiedCount(p,x,i);if(!result.records.length)fail('No independently verified results in this period.');const m=x.months[i];m.history??=[];m.history.push({...m,history:undefined});Object.assign(m,{actual:result.actual,evidence:result.records.map(r=>r.key).join('; '),rollup:result,by:who,at,review:null});
  }else if(op==='month'){
   if(!editor&&who!==x.owner)fail('Only the owner or consultant can update results.');if(x.status!=='Approved')fail('Approve the objective before recording results.');if(x.sourcePlanId&&x.sourceReview!=='Reviewed')fail('Review this objective before recording results.');const i=Number(input.month);if(!Number.isInteger(i)||i<0||i>11)fail('Select a month.');
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());if(`${x.year}-${String(i+1).padStart(2,'0')}`>today.slice(0,7))fail('Future actuals cannot be recorded.');
   if(!str(input.evidence))fail('Add a result evidence reference.');let actual,numerator=null,denominator=null;
   if(['ratio','rate'].includes(x.method)){numerator=num(input.numerator,'numerator');denominator=num(input.denominator,'denominator');if(!denominator||(x.method==='ratio'&&numerator>denominator))fail('Denominator must be positive and numerator cannot exceed it.');actual=(x.method==='rate'?x.rateFactor:100)*numerator/denominator;}else actual=num(input.actual,'actual');
   const m=x.months[i];m.history??=[];m.history.push({...m,history:undefined});Object.assign(m,{actual,numerator,denominator,rollup:null,evidence:str(input.evidence),remarks:str(input.remarks),followup:str(input.followup),by:who,at,review:null});
  }else if(op==='review'){if(who!==x.accountable)fail('Only the accountable person can review results.');const m=x.months[Number(input.month)];if(!m||m.actual===null)fail('Record the result first.');if(!str(input.note))fail('Record a review conclusion.');m.review={by:who,at,note:str(input.note)};}
  else if(op==='archive'||op==='restore'){if(!editor)fail('Only consultants can archive or restore.');if(op==='restore'&&x.kpiOf&&!g.objectives.some(o=>o.id===x.kpiOf&&!o.archived))fail('Restore the primary objective first.');if(op==='archive'&&g.objectives.some(o=>!o.archived&&o.kpiOf===x.id))fail('Archive additional KPIs first.');x.archived=op==='archive';if(x.sourcePlanId){const plan=g.plans?.find(r=>r.id===x.sourcePlanId);if(plan){plan.version++;}}}else fail('Unknown objective action.');
 }
 x.updatedAt=at;g.history.push({id:x.id,operation:'objective-'+op,by:who,at,revision:x.revision});if(op==='approve'&&x.deliveryPlan?.enabled&&!g.hoshin?.actions?.some(a=>a.kpiScheduleId===x.id))return objectiveAction(p,actor,role,{operation:'toolkit-gov-objective-schedule',id:x.id,days:x.deliveryPlan.days,verifier:x.deliveryPlan.verifier},members);return p;
}
