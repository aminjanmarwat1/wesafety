const clean=x=>String(x||'').trim().toLowerCase(),fail=m=>{throw Object.assign(Error(m),{status:422});};
export const listValues=x=>[...new Set((Array.isArray(x)?x:x?[x]:[]).map(v=>String(v).trim()).filter(Boolean))];
export function taskRaci(w,t,input,members,actor,role){
 const allowed=(email,side)=>members.some(m=>clean(m.email)===email&&m.active!==0&&(side==='TST'?['consultant','reviewer'].includes(m.role):side==='Client'?m.role==='client':true))||(role==='owner'&&email===clean(actor.email)&&side!=='Client');
 const responsible=input.assignee===undefined?t.assignee:clean(input.assignee),accountable=input.accountable===undefined?t.accountable||'':clean(input.accountable);
 if(responsible&&!allowed(responsible,t.side))fail('Choose an active account for the responsible team.');if(accountable&&!allowed(accountable))fail('Choose one active accountable person.');
 const consulted=listValues(input.consulted===undefined?t.consulted:input.consulted).map(clean),informed=listValues(input.informed===undefined?t.informed:input.informed).map(clean);
 if([...consulted,...informed].some(e=>!allowed(e)))fail('Consulted and informed people must be active project members.');
 const dependsOn=listValues(input.dependsOn===undefined?t.dependsOn:input.dependsOn);if(dependsOn.some(id=>id===t.id||!w.tasks.some(x=>x.id===id)))fail('Choose another task in this programme.');
 const graph=new Map(w.tasks.map(x=>[x.id,x.id===t.id?dependsOn:x.dependsOn||[]]));graph.set(t.id,dependsOn);const seen=new Set(),stack=new Set();function visit(id){if(stack.has(id))fail('Task dependencies must not form a cycle.');if(seen.has(id))return;stack.add(id);for(const d of graph.get(id)||[])visit(d);stack.delete(id);seen.add(id);}for(const id of graph.keys())visit(id);
 return {assignee:responsible,accountable,consulted,informed,dependsOn};
}
