/* Simple programme sections; no parallel PDCA navigation. Stored workflow operations are preserved. */
const improvementWorkviewBase=compactProgramme;
compactProgramme=function(pid,r){
 if(r.improvement?.pillar==='A1'||r.cultureDimension?.startsWith('A1'))return improvementWorkviewBase(pid,r);
 const u=improveUi(pid),previous=u.step,parts=[],historyMarker='<details><summary>Existing programme information and audit history</summary>';let prefix='',history='';
 try{for(let step=1;step<=4;step++){u.step=step;const html=improvementWorkviewBase(pid,r),nav=html.indexOf('<nav class="improve-nav" aria-label="Programme PDCA">'),start=html.indexOf('</nav>',nav)+6,end=html.indexOf(historyMarker,start);if(nav<0||end<0)return html;if(step===1){prefix=html.slice(0,nav);history=html.slice(end);}parts.push(html.slice(start,end).replace(/^<h3>[\s\S]*?<\/h3>/,''));}}finally{u.step=previous;}
 const labels=['Agreement & plan','Tasks & delivery','Results & next actions'],contents=[parts[0],parts[1],parts[2]+parts[3]],active=previous===2?1:previous>=3?2:0;
 return prefix+contents.map((body,i)=>`<details class="ux-disclosure" ${i===active?'open':''}><summary>${labels[i]}</summary>${body}</details>`).join('')+history;
};
function improvementPlainLabels(html){return html.replace('Review all four PDCA tabs and open any task to inspect its session and downloadable evidence.','Expand a section and select a task to inspect its session and downloadable evidence.').replaceAll('Start next PDCA cycle','Start next improvement cycle').replaceAll('Programmes, PDCA and tools inside tasks','Programmes, schedules and guided delivery').replaceAll('Open programme → Plan / Do / Check / Act. In Do, select Open tool to read the completed session and download evidence.','Select a programme, expand Tasks & delivery and choose a task to inspect its session and evidence.');}
const improvementWorkviewPhaseBase=cxPhase;
cxPhase=function(pid,n){const html=improvementWorkviewPhaseBase(pid,n);return n===3?improvementPlainLabels(html):html;};
const improvementWorkviewReportBase=consultReportSections;
consultReportSections=function(p){return improvementWorkviewReportBase(p).map(section=>({...section,title:section.title?.replace(' · PDCA plan and decisions',' · Improvement plan and decisions')}));};
