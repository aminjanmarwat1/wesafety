const fs=require('node:fs'),T=require('./culture-vm.cjs');
(async()=>{const fixture=(await import('../lib/tst-example-data.mjs')).default,p=structuredClone(fixture.project),S=T.getState();p.lead=S.current;
const {upgradeThreeChoiceProject}=await import('../lib/culture-scale-policy.mjs');upgradeThreeChoiceProject(p);
p.cultureEvidence=structuredClone((await import('../lib/tst-evidence-example-data.mjs')).default.evidence);
// Replace only synthetic response fixtures in this build; do not append a second cohort.
p.culture7.responses={m:[],s:[],w:[]};delete p.cultureRespondentExampleVersion;
(await import('../lib/tst-survey-respondent-example.mjs')).upgradeTstSurveyRespondents(p);
S.projects.push(p);S.clients.push(structuredClone(fixture.client));
p.cultureMeta.status='Closed';p.cultureMeta.closedDate='2026-10-15';p.cultureMeta.close='2026-10-15';
p.cultureSampling={population:60,coverage:'Census of 60 synthetic staff: 10 senior leaders, 15 managers/supervisors, 35 workers; one training centre.'};
p.cultureComparisonSurvey=(await import('../lib/tst-common-core.mjs')).createTstCommonCore(T.CULTURE_POSITIONAL_THEMES,p.culture7.responses);
T.repairTstReportData(p);
// Remove unrelated old delivery examples from the complete scenario; earlier snapshots remain available.
p.cultureWorkflow.records=p.cultureWorkflow.records.filter(r=>r.sourceFindingId||['readiness','charter','commitments','preparation'].includes(r.kind));
const measurements=[[4,4,100,'safe restart logs'],[2,4,100,'leadership visits with feedback'],[6,10,90,'post-procurement uses'],[3,5,100,'manager control demonstrations'],[1,3,100,'handover exercises'],[3,4,100,'independent staff competence checks'],[4,6,100,'class schedules with resource checks'],[2,3,100,'pre-class control checks'],[2,4,100,'change reviews before implementation'],[7,10,100,'staff practical demonstrations'],[1,3,100,'incident lessons verified in practice'],[2,5,80,'teams receiving relevant learning'],[3,6,100,'shift handovers with safety information'],[3,5,100,'cross-team coordination checks'],[1,4,100,'closed actions passing effectiveness checks'],[5,8,90,'worker challenge scenarios'],[2,6,90,'reports receiving timely feedback'],[3,7,90,'fair-response case reviews']];
let i=0;for(const r of p.cultureWorkflow.records.filter(r=>r.kind==='programmes')){const [good,total,target,label]=measurements[i++];r.metricDefinition='Count '+label+' meeting the finding-specific success criteria. Review the source record and sample workplace application; retain any failed critical controls.';r.metricBaseline='SIMULATED: '+good+' / '+total+' '+label+' met the criteria on 2026-10-15; observation IDs '+r.id+'-BASE-1 to '+r.id+'-BASE-'+total+'.';r.metricTarget=target+'% of '+label+' meet criteria at the next three monthly checks (2026-11-15, 2026-12-15, 2027-01-15). Safety-critical failures require correction before work proceeds.';r.simulatedBaselineObservations=Array.from({length:total},(_,j)=>({id:r.id+'-BASE-'+(j+1),date:'2026-10-15',criterion:r.assessment,met:j<good,provenance:'Synthetic scenario observation'}));r.profiles=(fixture.wcms?.profiles||[]).filter(x=>x.project===p.id).slice(0,3).map(x=>x.id);}
p.cultureSimulationVersion='TST-COMPLETE-SIM-2026-10-15-v1';
const integrity=await import('../lib/culture-integrity.mjs');p.cultureScenarioApproval.fingerprint=integrity.cultureIntegrityFingerprint({report:integrity.cultureReportInputs(p),phases:integrity.culturePhaseInputs(p),interpretations:p.cultureResultsReviews});

console.log(JSON.stringify({bank:p.cultureInstrument.bank.version,site:p.cultureMeta.site,ready:T.cultureReportReadiness(p),bytes:JSON.stringify(p).length}));
fs.writeFileSync('lib/tst-complete-simulation.json',JSON.stringify(p));
fs.writeFileSync('/tmp/tst-complete-project.json',JSON.stringify(p));
fs.writeFileSync('/tmp/tst-complete-report.html',T.cultureExportReportHtml(T.withCultureReadCache(()=>T.cultureReportData(p,'assessment'))));
})().catch(e=>{console.error(e);process.exit(1)});
