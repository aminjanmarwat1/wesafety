export function programmeManage(project,actor,role,input){
 const fail=m=>{throw Error(m)};if(!['owner','consultant'].includes(role))fail('Only project owners and consultants can manage programmes.');
 const p=structuredClone(project),at=new Date().toISOString();p.cultureWorkflow??={records:[]};p.cultureWorkflow.records??=[];p.culturePDCA??={};
 let r=p.cultureWorkflow.records.find(r=>r.id===input.programme&&r.kind==='programmes');const op=input.operation;
 if(op==='toolkit-programme-add'){r={id:'CW-'+crypto.randomUUID(),kind:'programmes',status:'Not started',alignment:'Proposed',improvement:{stage:'Draft',findingIds:[],sources:[]}};p.cultureWorkflow.records.push(r);}
 if(!r)fail('Programme not found.');
 let w=p.culturePDCA[r.id]??={cycle:1,status:'Draft',team:{consultant:actor.email,clientOwner:'',sponsor:'',reviewer:''},plan:{},tasks:[],history:[],cycles:[]};
 if(op==='toolkit-programme-delete'){if(r.archived)fail('Programme already deleted.');r.archived=true;r.archivedAt=at;}
 else if(op==='toolkit-programme-restore'){r.archived=false;}
 else if(['toolkit-programme-add','toolkit-programme-edit'].includes(op)){
 if(r.archived)fail('Restore this programme before editing.');const title=String(input.title||'').trim(),pillar=String(input.pillar||'');if(!title)fail('Enter a programme title.');if(!/^A[1-6]$/.test(pillar))fail('Select a pillar.');const existing=r.improvement?.pillar||r.cultureDimension?.slice(0,2);if(op.endsWith('edit')&&existing!==pillar&&(r.sourceFindingId||r.improvement?.findingIds?.length))fail('Keep the diagnosed pillar. Change diagnosis links before moving this programme.');
 const due=String(input.due||'');if(due&&(!/^\d{4}-\d{2}-\d{2}$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due))fail('Enter a valid due date.');
 w.history??=[];w.history.push({operation:'programme-before-edit',at,plan:structuredClone(w.plan),approval:w.planApproval,check:w.check,decision:w.decision});
 r.title=title;r.due=due;r.improvement??={};r.improvement.pillar=pillar;for(const k of ['title','due','problem','target'])w.plan[k]=String(input[k]||'').trim();w.planApproval=null;w.check=null;w.decision=null;w.sourceKey=null;w.status='Draft';
 }else fail('Unknown programme operation.');
 w.history??=[];w.history.push({operation:op,at,email:actor.email,by:actor.userId});w.updatedAt=at;return p;
}
