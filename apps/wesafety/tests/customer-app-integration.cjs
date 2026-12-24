const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
(async()=>{
const master={id:'CUST-1',code:'TST-0001',name:'Shared Manufacturing',industry:'Manufacturing',address:'Registered office',status:'Active',totalEmployees:85,updatedAt:'2026-10-13',sites:[{id:'SITE-1',name:'Factory',employees:85}],contacts:[{id:'CONTACT-1',name:'Sponsor',email:'sponsor@example.com',position:'Director',primary:true}]};
let selected=null,saves=0;
const api={read:()=>[structuredClone(master)],match:n=>n===master.name?structuredClone(master):null,ready:Promise.resolve(),subscribe:fn=>{api.changed=fn;},directory:()=>'<div>shared-directory</div>',editor:()=>{}};
const state={clients:['Old client'],customerProfiles:[],audits:[{id:'OLD-ISSUED',client:'Old client',issued:true,reportSnapshot:{company:'Original issued company'}}],intakeRequests:[]},before=JSON.stringify(state.audits);
const ctx={window:null,TSTCustomers:api,state,role:'consultant',page:'dashboard',persist:()=>{saves++;return true;},intake:{show(){},client(){},customer(){},request(index,_,service){selected={index,service};state.intakeRequests.push({id:'NEW',client:state.clients[index]});ctx.persist();}},navigate(){},document:{getElementById:()=>({innerHTML:''}),querySelector:()=>null},location:{},toast(){}};ctx.window=ctx;vm.runInNewContext(fs.readFileSync('public/customer-iso-integration.js','utf8'),ctx);await Promise.resolve();
assert(state.clients.includes(master.name));assert.equal(state.customerProfiles.find(c=>c.client===master.name).customerId,master.id);assert.equal(state.customerProfiles.find(c=>c.client===master.name).contacts[0].fullName,'Sponsor');api.onSelect(master);assert.equal(selected.service,'consult');assert.equal(state.intakeRequests[0].customerId,master.id);assert.equal(JSON.stringify(state.audits),before);assert(saves>0);
console.log('PASS: ISO uses canonical customer ID/contact profile, creates linked service requests and preserves issued report data.');
const html=fs.readFileSync('public/index.html','utf8');assert(html.indexOf('src="/shared-customers.js"')<html.indexOf("const KEY='tst-audit-manager-demo-v17'"));
})();
