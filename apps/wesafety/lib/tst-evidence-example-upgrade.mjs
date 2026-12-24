import fixture from './tst-evidence-example-data.mjs';
const clone=x=>JSON.parse(JSON.stringify(x));
export function upgradeTstEvidenceExample(payload){
 const p=payload.projects?.find(p=>p.id==='TST-EXAMPLE-2026-001'&&p.exampleData);
 if(!p||p.cultureEvidenceExampleVersion===fixture.version)return false;
 p.cultureEvidence??={};const e=p.cultureEvidence;e.sources??=[];e.ratings??={};e.conclusions??={};e.history??=[];
 for(const source of fixture.evidence.sources)if(!e.sources.some(s=>s.id===source.id))e.sources.push(clone(source));
 for(const [id,rating] of Object.entries(fixture.evidence.ratings))if(!e.ratings[id])e.ratings[id]=clone(rating);
 for(const [id,conclusion] of Object.entries(fixture.evidence.conclusions))if(!e.conclusions[id])e.conclusions[id]=clone(conclusion);
 payload.incidents??=[];payload.incidentActions??=[];
 for(const incident of fixture.incidents)if(!payload.incidents.some(i=>i.id===incident.id))payload.incidents.push(clone(incident));
 for(const action of fixture.actions)if(!payload.incidentActions.some(i=>i.id===action.id))payload.incidentActions.push(clone(action));
 p.cultureEvidenceExampleVersion=fixture.version;
 return true;
}
