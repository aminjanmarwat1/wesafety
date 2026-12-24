const reply=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const error=(message,status=422)=>{throw Object.assign(new Error(message),{status});};
const text=(v,max=300)=>String(v??'').trim().slice(0,max);
const norm=v=>text(v).toLowerCase().replace(/\s+/g,' ');
export function validateCustomer(input){
 const r={id:text(input.id,120),code:text(input.code,40),name:text(input.name,180),industry:text(input.industry,100),taxId:text(input.taxId,80),address:text(input.address,500),website:text(input.website,300),totalEmployees:input.totalEmployees===''||input.totalEmployees==null?'':Number(input.totalEmployees),status:input.status==='Archived'?'Archived':'Active',aliases:Array.isArray(input.aliases)?input.aliases.map(v=>text(v,180)).filter(Boolean).slice(0,40):[],sites:[],contacts:[]};
 if(r.totalEmployees!==''&&(!Number.isInteger(r.totalEmployees)||r.totalEmployees<0))error('Enter a valid total workforce count.');
 if(!r.id||!r.code||!r.name)error('Customer ID, code and legal name are required.');
 if(r.website&&!/^https?:\/\//i.test(r.website))error('Website must start with https:// or http://.');
 if(!Array.isArray(input.sites)||!Array.isArray(input.contacts)||input.sites.length>100||input.contacts.length>100)error('Invalid customer sites or contacts.');
 r.sites=input.sites.map(s=>{const x={id:text(s.id,120),name:text(s.name,180),address:text(s.address,500),employees:s.employees===''||s.employees==null?'':Number(s.employees),departments:text(s.departments,1000),shifts:text(s.shifts,500)};if(!x.id||!x.name||x.employees!==''&&(!Number.isInteger(x.employees)||x.employees<0))error('Sites need an ID, name and a valid workforce count.');return x;});
 r.contacts=input.contacts.map(c=>{const x={id:text(c.id,120),name:text(c.name,180),position:text(c.position,160),email:text(c.email,180),phone:text(c.phone,80),primary:!!c.primary};if(!x.id||!x.name||x.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email))error('Contacts need an ID, name and a valid email when supplied.');return x;});
 if(new Set(r.sites.map(s=>s.id)).size!==r.sites.length||new Set(r.contacts.map(c=>c.id)).size!==r.contacts.length||r.contacts.filter(c=>c.primary).length>1)error('Use unique site/contact IDs and at most one primary contact.');
 return {...r,updatedAt:text(input.updatedAt,40),createdAt:text(input.createdAt,40)};
}
export function validateDirectory(rows){if(!Array.isArray(rows)||rows.length>5000)error('Invalid customer directory.');const clean=rows.map(validateCustomer),names=new Map();for(const c of clean)for(const label of [c.name,...c.aliases]){const k=norm(label);if(names.has(k)&&names.get(k)!==c.id)error('Customer name or alias belongs to another profile.');names.set(k,c.id);}for(const key of ['id','code','name','taxId']){const values=clean.map(c=>norm(c[key])).filter(Boolean);if(new Set(values).size!==values.length)error('Duplicate customer '+key+'. Use the existing profile.');}return clean;}
export async function handleCustomerRequest(request,env,actor){try{
 if(!actor?.userId||!actor.email)return reply({error:'Sign in to access Customers.'},401);
 if(!env.CULTURE_OWNER_EMAIL||actor.email.toLowerCase()!==env.CULTURE_OWNER_EMAIL.toLowerCase())return reply({error:'Customer directory access is limited to the configured workspace owner.'},403);
 if(!env.DB)return reply({error:'Shared customer storage is not configured.'},503);
 if(request.method!=='GET'){const origin=request.headers.get('Origin');if(origin&&origin!==new URL(request.url).origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'Cross-origin writes are not permitted.'},403);}
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS customer_directory (owner TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
 const owner=actor.userId;
 if(request.method==='GET'){const row=await env.DB.prepare('SELECT revision,data,updated_at FROM customer_directory WHERE owner=?').bind(owner).first();return reply({revision:row?.revision||0,customers:row?JSON.parse(row.data):[],identity:actor.userId});}
 if(request.method!=='PUT')return reply({error:'Method not permitted.'},405);
 const raw=await request.text();if(raw.length>2000000)return reply({error:'Directory exceeds 2 MB.'},413);
 const body=JSON.parse(raw);if(!Number.isInteger(body.revision)||body.revision<0)error('Invalid directory revision.');
 const customers=validateDirectory(body.customers),at=new Date().toISOString(),next=body.revision+1;
 const q=body.revision===0?env.DB.prepare('INSERT OR IGNORE INTO customer_directory (owner,revision,data,updated_at) VALUES (?,?,?,?)').bind(owner,next,JSON.stringify(customers),at):env.DB.prepare('UPDATE customer_directory SET revision=?,data=?,updated_at=? WHERE owner=? AND revision=?').bind(next,JSON.stringify(customers),at,owner,body.revision);
 const result=await q.run();if(!result.meta?.changes)return reply({error:'Customers were updated elsewhere. Refresh the directory before saving.'},409);
 return reply({revision:next,customers,identity:owner,updatedAt:at});
 }catch(e){return reply({error:e.status?e.message:'Customer storage is unavailable. Your existing records remain unchanged.'},e.status||500);}}
