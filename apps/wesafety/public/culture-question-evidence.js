/* Question-level evidence actions reuse the project's original files. */
function collectionQuestionContext(p,sessionId,questionId){
  const session=(p.cultureEvidence?.collectionSessions||[]).find(s=>s.id===sessionId&&!s.archived);
  const question=ebaLibrary(p).questions.find(q=>q.id===questionId&&!q.archived&&q.kind===session?.kind);
  if(!session||!question)throw Error('Select an active collection session and question.');
  return {session,question};
}
function collectionQuestionSelect(p,sessionId,questionId){
  const {session,question}=collectionQuestionContext(p,sessionId,questionId);
  ui.collectionSession??={};ui.collectionSession[p.id]=session.id;
  ui.ebaCollectKind??={};ui.ebaCollectKind[p.id]=session.kind;
  ui.ebaPrivateCategory??={};ui.ebaPrivateCategory[p.id]=question.category;
  ui.ebaCollectionQuestion??={};ui.ebaCollectionQuestion[p.id]=question.id;
  ui.collectionEditing??={};ui.collectionEditing[p.id]=true;
}
function collectionAttachFile(p,sessionId,questionId,file){
  calCan(p);const {session,question}=collectionQuestionContext(p,sessionId,questionId);
  if(!(wsCultureCloud.files[p.id]||[]).some(f=>f.id===file.id&&!f.archived))throw Error('Choose an available file from this project.');
  collectionQuestionSelect(p,sessionId,questionId);
  const stored=p.cultureEvidence?.collectionFindings?.find(f=>f.sessionId===sessionId&&f.questionId===questionId&&!f.archived);
  const draft={...stored,...collectionDraft(p.id,sessionId,questionId)};
  if(session.kind==='Observation')draft.evidenceFileId=file.id;
  else {const source=registerCustomerFile(p,session.kind,file);draft.sourceIds=[...new Set([...(draft.sourceIds||[]),source.id])];}
  sessionStorage.setItem(collectionDraftKey(p.id,sessionId,questionId),JSON.stringify(draft));
  return draft;
}
ACT['collection-evaluate']=d=>{try{collectionQuestionSelect(getP(d.id),d.session,d.question);rerender();setTimeout(()=>document.getElementById('collection-question-editor')?.scrollIntoView({behavior:'smooth',block:'nearest'}),0);}catch(err){toast(err.message);}};
function collectionKeepDraft(){const form=document.querySelector('[data-collection-finding]');if(form)collectionRemember({target:form.querySelector('textarea')||form});}
ACT['collection-question-upload']=d=>{try{const p=getP(d.id);calCan(p);collectionQuestionContext(p,d.session,d.question);collectionKeepDraft();modal('Upload evidence for this question',`<p>${esc(ebaLibrary(p).questions.find(q=>q.id===d.question).text)}</p><p>The file will be selected for this question. Save the findings to complete its evidence link.</p><input type="file" data-question-upload-file accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx,.csv,.txt"><p>Maximum 10 MB per file.</p><button type="button" class="btn primary" data-act="collection-question-upload-save" data-id="${p.id}" data-session="${d.session}" data-question="${d.question}">Upload and link to question</button><p role="status" data-question-upload-status></p>`,'Close',()=>closeModal());}catch(err){toast(err.message);}};
ACT['collection-question-upload-save']=async d=>{
  const form=document.getElementById('mform'),msg=form.querySelector('[data-question-upload-status]'),button=form.querySelector('[data-act=collection-question-upload-save]'),file=form.querySelector('[data-question-upload-file]')?.files?.[0];
  if(!file){msg.textContent='Choose a file.';return;}if(file.size>10*1024*1024){msg.textContent='Maximum file size is 10 MB.';return;}button.disabled=true;
  try{const p=getP(d.id);calCan(p);collectionQuestionContext(p,d.session,d.question);msg.textContent='Uploading…';await wsCultureCloudSync();const fd=new FormData();fd.set('project',p.id);fd.set('file',file);const uploaded=await wsCultureCloudApi('evidence',{method:'POST',body:fd});
    wsCultureCloud.files[p.id]??=[];if(!wsCultureCloud.files[p.id].some(f=>f.id===uploaded.id))wsCultureCloud.files[p.id].push({id:uploaded.id,filename:uploaded.filename,archived:false});
    collectionAttachFile(p,d.session,d.question,{id:uploaded.id,filename:uploaded.filename});
    try{await wsCultureCloudSync();closeModal();rerender();toast('Evidence selected for this question. Save the findings to complete the link.');}catch(err){closeModal();rerender();toast('File uploaded and selected locally. Shared sync pending: '+err.message);}
  }catch(err){msg.textContent=err.message;}finally{if(button.isConnected)button.disabled=false;}
};
ACT['collection-question-reuse']=async d=>{try{const p=getP(d.id);calCan(p);collectionQuestionContext(p,d.session,d.question);collectionKeepDraft();const files=(await wsCultureCloudApi('evidence?project='+encodeURIComponent(p.id))).files;wsCultureCloud.files[p.id]=files;modal('Link existing evidence to this question',`<label>Project evidence file<select name="file"><option value="">Select a file</option>${files.filter(f=>!f.archived).map(f=>`<option value="${f.id}">${esc(f.filename)}</option>`).join('')}</select></label><p>Reuse the original file. Save the findings to complete the question link.</p>`,'Link to question',fd=>{try{const file=files.find(f=>f.id===fd.get('file')&&!f.archived);if(!file)return 'Select a project file.';collectionAttachFile(p,d.session,d.question,file);closeModal();rerender();}catch(err){return err.message;}});}catch(err){toast(err.message);}};
function collectionQuestionTable(p,kind,session,qs,selected){
  const ed=wsCultureFollowAllowed(p,true),e=p.cultureEvidence||{},available=tstEvidenceSources(p);
  return `<div class="tbl"><table><thead><tr><th>Category / topic</th><th>Assessment question</th><th>Status / evidence</th><th>Actions</th></tr></thead><tbody>${qs.map(q=>{
    const f=e.collectionFindings?.find(f=>f.sessionId===session?.id&&f.questionId===q.id&&!f.archived),draft=session?collectionDraft(p.id,session.id,q.id):null;
    const linked=(f?.sourceIds||[]).map(id=>available.find(s=>s.id===id)).filter(Boolean),files=[...new Set([f?.evidenceFileId,draft?.evidenceFileId,...linked.map(s=>s.evidenceFileId),...(draft?.sourceIds||[]).map(id=>available.find(s=>s.id===id)?.evidenceFileId)].filter(Boolean))];
    const status=f?(linked.length&&linked.every(s=>sourceCheckCurrent(p,s.key,available))?'Verified for use':'Findings recorded · awaiting verification'):'Not recorded';
    return `<tr ${q.id===selected?.id?'style="background:var(--surface-soft,#f5f8fc)"':''}><td>${esc(ebaLibrary(p).categories.find(c=>c.id===q.category)?.name||'')}<p class="small muted">${esc(q.guideDimension||'')}</p></td><td>${esc(f?.questionSnapshot||q.text)}</td><td>${esc(status)}<p class="small">${linked.length} linked evidence record(s)</p>${draft?'<p class="small muted">Unsaved draft</p>':''}${files.map(id=>`<p><a href="/api/culture/evidence/${encodeURIComponent(id)}" target="_blank" rel="noopener">${esc((wsCultureCloud.files[p.id]||[]).find(x=>x.id===id)?.filename||'Open evidence file')}</a></p>`).join('')}</td><td>${ed?`<div class="btns"><button class="btn sm primary" data-act="collection-evaluate" data-id="${p.id}" data-kind="${kind}" data-session="${session?.id||''}" data-question="${q.id}">Add evidence</button><button class="btn sm" data-act="collection-question-upload" data-id="${p.id}" data-kind="${kind}" data-session="${session?.id||''}" data-question="${q.id}">Upload evidence</button><button class="btn sm" data-act="collection-question-reuse" data-id="${p.id}" data-kind="${kind}" data-session="${session?.id||''}" data-question="${q.id}">Link existing evidence</button>${f||draft?`<button class="btn sm" data-act="collection-evaluate" data-id="${p.id}" data-kind="${kind}" data-session="${session?.id||''}" data-question="${q.id}">Edit evidence</button><button class="btn sm" data-act="collection-question-delete" data-id="${p.id}" data-session="${session?.id||''}" data-question="${q.id}">Delete evidence</button>`:''}</div>`:session?`<button class="btn sm" data-act="collection-evaluate" data-id="${p.id}" data-session="${session.id}" data-question="${q.id}">View evidence</button>`:'No evidence recorded'}</td></tr>`;
  }).join('')||'<tr><td colspan="4">No questions in this category. Add a question to begin.</td></tr>'}</tbody></table></div>`;
}

// Show question actions before setup; collect the required header once on first use.
for(const name of ['collection-evaluate','collection-question-upload','collection-question-reuse']){
  const run=ACT[name];ACT[name]=d=>{
    if(d.session)return run(d);
    try{const p=getP(d.id);calCan(p);collectionKeepDraft();
      const q=ebaLibrary(p).questions.find(q=>q.id===d.question&&!q.archived&&q.kind===d.kind);
      if(!q)throw Error('Question unavailable.');
      ACT['collection-session']({...d,next:name});
    }catch(err){toast(err.message);}
  };
}
function collectionFindingDelete(p,sessionId,questionId){
  calCan(p);const {session}=collectionQuestionContext(p,sessionId,questionId),e=p.cultureEvidence;
  const f=e.collectionFindings?.find(f=>f.sessionId===sessionId&&f.questionId===questionId&&!f.archived);
  if(f){e.history??=[];e.history.push({action:'Question evidence deleted',before:calClone(f),by:S.current,at:new Date().toISOString()});
    f.archived=true;f.archivedAt=new Date().toISOString();
    if(session.kind==='Observation')for(const id of f.sourceIds||[])if(e.sources?.some(s=>s.id===id&&!s.archived&&s.collectionSessionId===sessionId&&s.collectionQuestion===questionId))tstDeleteSource(p,id);
    for(const id of f.sourceIds||[]){const key='record:'+id,c=e.sourceChecks?.[key];if(c){e.history.push({action:'Source verification reopened after question evidence deletion',key,before:calClone(c),by:S.current,at:new Date().toISOString()});c.status='Needs clarification';}}
    e.review=null;calTouch(p,'Question evidence archived; original files retained');
  }
  sessionStorage.removeItem(collectionDraftKey(p.id,sessionId,questionId));
}
ACT['collection-question-delete']=d=>{try{const p=getP(d.id);calCan(p);collectionQuestionContext(p,d.session,d.question);
  modal('Delete question evidence','<p>Remove the findings and evidence links for this question. Original uploaded files and records used elsewhere remain available. The change is retained in History; linked verification will reopen.</p>','Delete evidence',()=>{try{collectionFindingDelete(p,d.session,d.question);closeModal();rerender();}catch(err){return err.message;}});
}catch(err){toast(err.message);}};

/* Verify mirrors collection categories/questions and reads the same saved sources. */
function collectionVerifySession(p,kind){return kind==='Interview'?interviewActive(p):evidenceActiveSession(p,kind);}
function collectionVerifySources(p,kind,session,question,available){
  if(!question)return [];
  return (available||collectedVerifySources(p)).filter(s=>verifyType(s)===kind&&(
    s.collectionFindings?.some(f=>!f.archived&&f.questionId===question.id&&(!session||f.sessionId===session.id))||
    (s.collectionQuestion===question.id&&(!session||(kind==='Interview'?s.sessionId===session.id:s.collectionSessionId===session.id)))
  ));
}
function collectionVerifySelect(p,questionId){
  const kind=evidenceKind(p),q=ebaLibrary(p).questions.find(q=>q.id===questionId&&!q.archived&&q.kind===kind);
  if(!q)throw Error('Question unavailable.');
  ui.ebaPrivateCategory??={};ui.ebaPrivateCategory[p.id]=q.category;
  ui.ebaCollectionQuestion??={};ui.ebaCollectionQuestion[p.id]=q.id;
  ui.verifyCollectionEditing??={};ui.verifyCollectionEditing[p.id]=true;
  const sources=collectionVerifySources(p,kind,collectionVerifySession(p,kind),q);
  ui.sourceVerify??={};ui.sourceVerify[p.id]=sources[0]?.key||'';if(q.guideDimension){ui.uxEvidenceDimension??={};ui.uxEvidenceDimension[p.id]=q.guideDimension;}
}
ACT['collection-verify-question']=d=>{try{collectionVerifySelect(getP(d.id),d.question);rerender();setTimeout(()=>document.getElementById('collection-verification-editor')?.scrollIntoView({behavior:'smooth',block:'nearest'}),0);}catch(err){toast(err.message);}};
ACT['collection-return-collect']=d=>{const p=getP(d.id);collectionVerifySelect(p,d.question);ui.uxEvidenceTab??={};ui.uxEvidenceTab[p.id]='collect';ui.collectionEditing??={};ui.collectionEditing[p.id]=true;rerender();};
function collectionVerifyNext(p){
  const kind=evidenceKind(p),session=collectionVerifySession(p,kind),current=ebaSelectedCollection(p).question,available=collectedVerifySources(p);
  const list=ebaLibrary(p).questions.filter(q=>q.kind===kind&&!q.archived&&ebaLibrary(p).categories.some(c=>c.id===q.category&&!c.archived)&&collectionVerifySources(p,kind,session,q,available).length);
  const same=collectionVerifySources(p,kind,session,current,available),following=same[same.findIndex(s=>s.key===ui.sourceVerify?.[p.id])+1];if(following){ui.sourceVerify??={};ui.sourceVerify[p.id]=following.key;return;}const next=list[list.findIndex(q=>q.id===current?.id)+1];if(next)collectionVerifySelect(p,next.id);
}
const collectionVerifyRecord=unifiedVerify;
unifiedVerify=function(p,kind){
  const {cats,category,qs,question}=ebaSelectedCollection(p),session=collectionVerifySession(p,kind),available=collectedVerifySources(p).filter(s=>verifyType(s)===kind),linked=collectionVerifySources(p,kind,session,question,available);
  const sessions=kind==='Interview'?interviewSessions(p):evidenceSessions(p,kind),allQuestions=ebaLibrary(p).questions.filter(q=>q.kind===kind&&!q.archived);
  const unassigned=available.filter(s=>!allQuestions.some(q=>collectionVerifySources(p,kind,null,q,[s]).length));
  return `<section class="panel"><h3>Verify ${EBA_TYPES.find(x=>x[0]===kind)[1]}</h3>${ebaSelect('Selected set / session',kind==='Interview'?'data-interview-session':'data-collection-session',p,sessions.map(s=>[s.id,kind==='Interview'?s.date+' · '+s.group+' · '+s.participantCodes:s.title]),session?.id)}${session?`<p class="small muted">${esc(session.assessor+' · '+session.date+' · '+(session.scope||session.location||''))}</p>`:''}<p>Review the same questions and evidence recorded in Collect. Record source verification here; assess culture criteria using the shared assessment below.</p></section><div class="eba-iso-workspace"><aside class="panel"><h3>Categories and questions</h3>${ebaSelect('Category','data-eba-private-category',p,cats.map(c=>[c.id,c.name]),category?.id)}${ebaSelect('Question','data-eba-collection-question',p,qs.map((q,i)=>[q.id,(i+1)+'. '+q.text]),question?.id)}<p class="small muted">Collection content is read only. Add or correct evidence in Collect.</p></aside><section class="panel"><h3>Assessment questions</h3><div class="tbl"><table><thead><tr><th>Category / topic</th><th>Assessment question</th><th>Status / evidence</th><th>Actions</th></tr></thead><tbody>${qs.map(q=>{
    const rows=collectionVerifySources(p,kind,session,q,available),files=[...new Set(rows.map(s=>s.evidenceFileId).filter(Boolean))];
    const status=!rows.length?'Not collected':rows.every(s=>sourceCheckCurrent(p,s.key,available))?'Verified for use':rows.some(s=>p.cultureEvidence?.sourceChecks?.[s.key])?'Review / clarification required':'Awaiting verification';
    return `<tr ${q.id===question?.id?'style="background:var(--surface-soft,#f5f8fc)"':''}><td>${esc(category?.name||'')}<p class="small muted">${esc(q.guideDimension||'')}</p></td><td>${esc(rows[0]?.collectionFindings?.find(f=>f.questionId===q.id)?.questionSnapshot||rows[0]?.questionSnapshot||q.text)}</td><td>${esc(status)}<p class="small">${rows.length} linked evidence record(s)</p>${files.map(id=>`<p><a href="/api/culture/evidence/${encodeURIComponent(id)}" target="_blank" rel="noopener">${esc((wsCultureCloud.files[p.id]||[]).find(f=>f.id===id)?.filename||'Open evidence file')}</a></p>`).join('')}</td><td>${rows.length?`<button class="btn sm primary" data-act="collection-verify-question" data-id="${p.id}" data-question="${q.id}">Evaluate / update</button>`:`<button class="btn sm" data-act="collection-return-collect" data-id="${p.id}" data-question="${q.id}">Collect evidence</button>`}</td></tr>`;
  }).join('')||'<tr><td colspan="4">No questions in this category.</td></tr>'}</tbody></table></div><details id="collection-verification-editor" ${ui.verifyCollectionEditing?.[p.id]?'open':''}><summary>Evaluate / update · selected question</summary><h3>${esc(question?.text||'Select a question')}</h3>${linked.length?collectionVerifyRecord(p,kind,linked):'<p>No saved evidence for this question. Record evidence in Collect first.</p>'}</details></section></div>${unassigned.length?`<details class="panel"><summary>Other collected records · ${unassigned.length}</summary><p>These earlier records have no collection-question link. They retain their original content and remain available for verification.</p>${collectionVerifyRecord(p,kind,unassigned)}</details>`:''}<details class="panel"><summary>Shared criterion assessment · all relevant sources</summary>${unifiedVerifyCriterion(p)}</details>`;
};
