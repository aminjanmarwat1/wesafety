/* Render-local memoization: never reuse calculated decisions across edits or refreshes. */
let cultureReadDepth=0,cultureReadCaches=null;
const CULTURE_MEMO_VALUE=Symbol('render result');
function cultureClearReadCache(){if(cultureReadCaches)cultureReadCaches.clear();}
function withCultureReadCache(run){const owner=cultureReadDepth===0;if(owner)cultureReadCaches=new Map();cultureReadDepth++;try{return run();}finally{cultureReadDepth--;if(owner)cultureReadCaches=null;}}
function cultureMemoRead(fn,keyOf){return function(...args){if(!cultureReadCaches)return fn.apply(this,args);let tree=cultureReadCaches.get(fn);if(!tree)cultureReadCaches.set(fn,tree=new Map());for(const arg of keyOf?keyOf(args):args){if(!tree.has(arg))tree.set(arg,new Map());tree=tree.get(arg);}if(tree.has(CULTURE_MEMO_VALUE))return tree.get(CULTURE_MEMO_VALUE);const value=fn.apply(this,args);tree.set(CULTURE_MEMO_VALUE,value);return value;};}
tstEvidenceSources=cultureMemoRead(tstEvidenceSources,args=>{const p=args[0],e=p?.cultureEvidence;return [p?.id,p?.clientId,p?.cultureFollow,e?.sources,e?.collectionFindings,e?.collectionSessions,e?.interviewSessions,e?.attachments,S.current,wsCultureCloud.files[p?.id]];});
tstSourceFingerprint=cultureMemoRead(tstSourceFingerprint);
sourceCheckCurrent=cultureMemoRead(sourceCheckCurrent);
tstEvidenceOutcome=cultureMemoRead(tstEvidenceOutcome);
resultsSourceKey=cultureMemoRead(resultsSourceKey);
tstEvidenceKey=cultureMemoRead(tstEvidenceKey);
calExcelResult=cultureMemoRead(calExcelResult);
completeTestCalculation=cultureMemoRead(completeTestCalculation);
surveyResultSnapshot=cultureMemoRead(surveyResultSnapshot);
decisionRows=cultureMemoRead(decisionRows);
resultsCoverage=cultureMemoRead(resultsCoverage);
evidenceResultSummary=cultureMemoRead(evidenceResultSummary);
cultureWorkflowState=cultureMemoRead(cultureWorkflowState);
const responsiveSaveBase=save;save=function(...args){cultureClearReadCache();return responsiveSaveBase.apply(this,args);};
const responsiveRenderBase=render;render=function(...args){return withCultureReadCache(()=>responsiveRenderBase.apply(this,args));};
const responsiveShellBase=uxCultureShell;uxCultureShell=function(...args){return withCultureReadCache(()=>responsiveShellBase.apply(this,args));};
// Bulk example creation persists once, rather than uploading the workspace for every answer.
let cultureBatchDepth=0;
function cultureBatchWrite(run){if(cultureBatchDepth)return run();const originalSave=save;let dirty=false;cultureBatchDepth++;save=function(){dirty=true;cultureClearReadCache();};try{return run();}finally{save=originalSave;cultureBatchDepth--;if(dirty)save();}}
const responsivePrepareBase=prepareTstReviewTest;prepareTstReviewTest=function(p){return cultureBatchWrite(()=>responsivePrepareBase(p));};
ACT['tst-prepare-review']=async d=>{const p=getP(d.id);if(!wsCultureFollowAllowed(p,true))return;toast('Preparing missing test records…');await new Promise(resolve=>setTimeout(resolve,0));try{prepareTstReviewTest(p);rerender();}catch(error){toast('Test preparation incomplete: '+error.message);}};
// Connect the workspace without the previous cascade of automatic demo writers and syncs.
// cpCloudInit is the original workspace reader, captured before the demo-init wrappers.
wsCultureCloudInit=async function(){await cpCloudInit();};
