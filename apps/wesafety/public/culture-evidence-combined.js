/* One question workspace; collection and verification remain distinct records. */
function combinedQuestionSources(p,kind,session,question,input){
  const available=collectedVerifySources(p);
  if(kind==='Interview'||kind==='Observation')return collectionVerifySources(p,kind,session,question,available);
  const stored=p.cultureEvidence?.collectionFindings?.find(f=>f.sessionId===session?.id&&f.questionId===question?.id&&!f.archived);
  const draft=session&&question?collectionDraft(p.id,session.id,question.id):null;
  const ids=input?.sourceIds||draft?.sourceIds||stored?.sourceIds||[];
  return available.filter(s=>verifyType(s)===kind&&ids.includes(s.id));
}
function combinedVerificationFields(p,kind,session,question){
  const sources=combinedQuestionSources(p,kind,session,question),ed=wsCultureFollowAllowed(p,true);
  const rows=sources.length?sources:[{key:'new:'+kind+':'+session.id+':'+question.id,title:kind==='Interview'?'This interview response':kind==='Observation'?'This observation record':'First selected evidence record'}];
  return `<section class="panel" data-combined-verification><h3>Consultant verification</h3><p class="small muted">Review each evidence record below. To verify it now, select Apply verification and record your basis. Saving content alone does not verify it.</p>${rows.map(s=>{
    const stored=p.cultureEvidence?.sourceChecks?.[s.key],draft=sourceVerifyDraft(p.id,s.key),check={...stored,...draft},current=!s.key.startsWith('new:')&&sourceCheckCurrent(p,s.key);
    return `<fieldset data-combined-source data-key="${esc(s.key)}"><legend>${esc(s.title)}</legend><p class="small">${current?'Verified for use':stored?'Review / clarification required':'Not verified'}</p>${s.evidenceFileId?`<a class="btn sm" href="/api/culture/evidence/${encodeURIComponent(s.evidenceFileId)}" target="_blank" rel="noopener">Open evidence file</a>`:''}<label>Status<select data-combined-status ${ed?'':'disabled'}>${['Verified for use','Needs clarification','Insufficient information'].map(v=>`<option ${v===(check.status||'Verified for use')?'selected':''}>${v}</option>`).join('')}</select></label><label>Basis / points to clarify<textarea data-combined-note rows="2" ${ed?'':'disabled'}>${esc(check.note||'')}</textarea></label>${ed?'<label><input type="checkbox" data-combined-apply> Apply verification to this evidence</label>':''}</fieldset>`;
  }).join('')}<p class="small muted">Record whether this evidence can be used and why. The shared criterion assessment below combines verified interviews, incident reports, documents and observations. The final Level decision is recorded in step 4.</p></section>`;
}
function combinedSave(p,kind,sessionId,questionId,input,checks){
  calCan(p);
  for(const c of checks)if(!['Verified for use','Needs clarification','Insufficient information'].includes(c.status)||!String(c.note||'').trim())throw Error('Record a basis for each verification you apply.');
  if(['Document','Incident report'].includes(kind)&&checks.some(c=>c.key!=='new'&&!c.key.startsWith('new:')&&!(input.sourceIds||[]).some(id=>'record:'+id===c.key)))throw Error('The evidence selection changed. Review the currently linked evidence before verifying it.');
  let ids;
  if(kind==='Interview')ids=[interviewResponseSave(p,sessionId,questionId,input).id];
  else ids=collectionFindingSave(p,sessionId,questionId,{...input,kind}).sourceIds;
  for(const c of checks){const key=c.key==='new'||c.key.startsWith('new:')?'record:'+ids[0]:c.key;if(!ids.some(id=>'record:'+id===key))throw Error('The evidence selection changed. Review the currently linked evidence before verifying it.');sourceCheckSave(p,key,c);sessionStorage.removeItem('TST-SOURCE-CHECK-DRAFT:'+p.id+':'+c.key);}
  sessionStorage.removeItem(kind==='Interview'?interviewDraftKey(p.id,sessionId,questionId):collectionDraftKey(p.id,sessionId,questionId));
  return ids;
}
function combinedQuestionEditor(p,kind){
  let html=unifiedCollect(p,kind);const {question}=ebaSelectedCollection(p),session=collectionVerifySession(p,kind);
  if(!session||!question)return html;
  const marker=kind==='Interview'?'data-interview-response':'data-collection-finding',start=html.indexOf('<form ',html.indexOf(kind==='Interview'?'data-evidence-section="Interview"':'collection-question-editor'));
  if(start<0)return html;
  const end=html.indexOf('</form>',start);if(end<0)return html;
  let form=html.slice(start,end+7);if(!form.includes(marker))return html;
  form=form.replace(marker,marker+' data-combined-evidence').replace('<form ',`<form data-combined-kind="${kind}" `);
  const fields=combinedVerificationFields(p,kind,session,question);
  const errorMarker=kind==='Interview'?'<p role="alert" data-interview-error>':'<p role="alert" data-collection-error>';
  form=form.replace(errorMarker,fields+errorMarker);
  form=form.replace(/Save response/g,'Save').replace(/Save &amp; Next question|Save & Next question|Save & Next/g,'Save & Next');
  return html.slice(0,start)+form+html.slice(end+7);
}
uxCultureEvidence=function(p){
  const kind=evidenceKind(p),all=collectedVerifySources(p).filter(s=>verifyType(s)===kind),questions=ebaLibrary(p).questions.filter(q=>q.kind===kind&&!q.archived),unassigned=all.filter(s=>!questions.some(q=>collectionVerifySources(p,kind,null,q,[s]).length));
  return `<nav class="ux-evidence-tabs" aria-label="Evidence Based Assessment sections" style="justify-content:flex-end"><button class="btn sm" data-act="unified-register" data-id="${p.id}">All Evidence</button><button class="btn sm" data-act="unified-history" data-id="${p.id}">Change History</button></nav><nav class="btns" aria-label="Evidence collection types">${EBA_TYPES.map(([k,t],i)=>`<button class="btn ${kind===k?'primary':''}" data-act="unified-kind" data-id="${p.id}" data-kind="${k}">${i+1}. ${t}</button>`).join('')}</nav>${ui.unifiedRegister?.[p.id]?unifiedRegister(p):combinedQuestionEditor(p,kind)+`${unassigned.length?`<details class="panel"><summary>Other collected records · ${unassigned.length}</summary>${collectionVerifyRecord(p,kind,unassigned)}</details>`:''}<details class="panel"><summary>Shared criterion assessment · all relevant sources</summary>${unifiedVerifyCriterion(p)}</details>`}`;
};
document.addEventListener('submit',e=>{
  const form=e.target;if(!form.hasAttribute('data-combined-evidence'))return;e.preventDefault();
  const error=form.querySelector('[data-collection-error],[data-interview-error]');
  try{const p=getP(form.dataset.project),fd=new FormData(form),kind=form.dataset.combinedKind,input={...Object.fromEntries(fd),sourceIds:fd.getAll('sourceIds'),suggestedCriteria:fd.getAll('suggestedCriteria')};
    const checks=[...form.querySelectorAll('[data-combined-source]')].filter(x=>x.querySelector('[data-combined-apply]')?.checked).map(x=>({key:x.dataset.key,status:x.querySelector('[data-combined-status]').value,note:x.querySelector('[data-combined-note]').value,basisCode:x.querySelector('[data-combined-basis]')?.value,comment:x.querySelector('[data-combined-comment]')?.value}));
    combinedSave(p,kind,form.dataset.session,form.dataset.question,input,checks);
    if(e.submitter?.value==='next'){const list=ebaLibrary(p).questions.filter(q=>q.kind===kind&&!q.archived&&ebaLibrary(p).categories.some(c=>c.id===q.category&&!c.archived)),next=list[list.findIndex(q=>q.id===form.dataset.question)+1];if(next){ui.ebaPrivateCategory??={};ui.ebaPrivateCategory[p.id]=next.category;ui.ebaCollectionQuestion??={};ui.ebaCollectionQuestion[p.id]=next.id;}}
    rerender();toast(checks.length?'Evidence and consultant verification saved.':'Evidence saved. Verification remains separate.');
  }catch(err){error.textContent=err.message;}
});
// Keep verification notes as drafts; apply checkbox is never restored automatically.
document.addEventListener('input',e=>{const card=e.target.closest?.('[data-combined-source]'),form=card?.closest('[data-combined-evidence]');if(!form)return;try{sessionStorage.setItem('TST-SOURCE-CHECK-DRAFT:'+form.dataset.project+':'+card.dataset.key,JSON.stringify({status:card.querySelector('[data-combined-status]').value,note:card.querySelector('[data-combined-note]').value}));}catch{}});

document.addEventListener('change',e=>{const form=e.target.closest?.('[data-combined-evidence]');if(form&&e.target.name==='sourceIds'){collectionRemember(e);rerender();}});

ACT['unified-verify-source']=d=>{const p=getP(d.id),source=tstEvidenceSources(p).find(s=>s.key===d.key);if(!source)return toast('Evidence unavailable.');
  ui.ebaCollectKind??={};ui.ebaCollectKind[p.id]=verifyType(source);ui.unifiedRegister??={};ui.unifiedRegister[p.id]=false;
  const finding=source.collectionFindings?.[0],questionId=finding?.questionId||source.collectionQuestion,q=ebaLibrary(p).questions.find(q=>q.id===questionId&&!q.archived);
  if(q){if(source.kind==='Interview'){ui.interviewSession??={};ui.interviewSession[p.id]=source.sessionId;}else{ui.collectionSession??={};ui.collectionSession[p.id]=finding?.sessionId||source.collectionSessionId;}ui.ebaPrivateCategory??={};ui.ebaPrivateCategory[p.id]=q.category;ui.ebaCollectionQuestion??={};ui.ebaCollectionQuestion[p.id]=q.id;ui.collectionEditing??={};ui.collectionEditing[p.id]=true;}
  ui.sourceVerify??={};ui.sourceVerify[p.id]=d.key;rerender();
};
