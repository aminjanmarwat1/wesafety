const fail=(message,status=403)=>{throw Object.assign(new Error(message),{status});};
export async function cultureAccess(env,actor){
 if(!actor?.userId||!actor.email)fail('Sign in through the site to continue.',401);
 if(!env.CULTURE_OWNER_EMAIL)fail('Workspace owner configuration is missing.',503);
 if(actor.email.toLowerCase()===env.CULTURE_OWNER_EMAIL.toLowerCase())return {owner:actor.userId,role:'owner',projects:{},actor};
 const rows=(await env.DB.prepare('SELECT owner,project,role FROM culture_members WHERE email=? AND active=1').bind(actor.email.toLowerCase()).all()).results||[];
 const owners=[...new Set(rows.map(r=>r.owner))];if(!owners.length)fail('No project access has been granted to this account.');if(owners.length!==1)fail('This account belongs to multiple workspaces. Select a workspace before continuing.',409);
 return {owner:owners[0],role:'member',projects:Object.fromEntries(rows.map(r=>[r.project,r.role])),actor};
}
export function culturePermit(access,project,action='read'){
 if(access.role==='owner')return true;const role=access.projects[project];
 if(!role||action==='edit'&&role!=='consultant'||action==='review'&&role!=='reviewer'||action==='admin')fail('Your account does not have permission for this project action.');return true;
}
export function cultureVisiblePayload(access,payload){if(!payload||access.role==='owner')return payload;const projects=payload.projects.filter(p=>access.projects[p.id]);return {version:payload.version,projects,clients:(payload.clients||[]).filter(c=>projects.some(p=>p.clientId===c.id)),wcms:{profiles:[],development:[],history:[]},training:{}};}
