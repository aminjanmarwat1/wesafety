const scaleClone=x=>JSON.parse(JSON.stringify(x));
export function needsThreeChoiceUpgrade(p){const i=p?.cultureInstrument;return !!i&&!p.cultureMeta?.archived&&(i.bank.scale!=='agreement-3'||JSON.stringify(i.bank.options)!==JSON.stringify([['A','Agree'],['D','Disagree'],['N',"I don't know"]])||i.maturity.questions.length>0);}
export function makeThreeChoiceInstrument(instrument){const i=scaleClone(instrument);i.bank.version=instrument.bank.version+'-ADN-v1';i.bank.scale='agreement-3';i.bank.options=[['A','Agree'],['D','Disagree'],['N',"I don't know"]];i.maturity={version:'TST-NO-EXTRA-PRACTICE-v1',method:'CultureSAFE-workbook-reference',questions:[]};return i;}
export function upgradeThreeChoiceProject(p,at=new Date().toISOString(),id=crypto.randomUUID()){
 if(!needsThreeChoiceUpgrade(p))return false;
 const instrument=makeThreeChoiceInstrument(p.cultureInstrument);
 p.cultureSurveyHistory??=[];p.cultureSurveyHistory.push({id,at,reason:'Three-choice survey policy; old responses are not recoded.',instrument:scaleClone(p.cultureInstrument),baseline:scaleClone(p.culture7||null),pulse:scaleClone(p.cultureFollow?.pulse||{}),metadata:scaleClone(p.cultureMeta||{}),scoringMap:scaleClone(p.cultureWorkbookMap||null),legacyLevelRules:scaleClone(p.cultureLevelRules||null)});
 p.cultureInstrument=instrument;p.culture7={version:instrument.bank.version,responses:{m:[],s:[],w:[]}};
 p.cultureMeta??={};Object.assign(p.cultureMeta,{version:instrument.bank.version,maturityVersion:instrument.maturity.version,scoringVersion:instrument.maturity.method});
 if(p.cultureFollow)p.cultureFollow.pulse={};delete p.cultureWorkbookMap;delete p.cultureLevelRules;
 if(p.cultureEvidence){p.cultureEvidence.review=null;p.cultureEvidence.reviewSubmission=null;}
 p.cultureScaleUpgrade={version:'ADN-v1',at,archive:id};
 if(p.exampleData){for(const [g,n] of [['m',10],['s',15],['w',35]])for(let k=0;k<n;k++)p.culture7.responses[g].push({id:'EX-ADN-'+g+'-'+k,version:instrument.bank.version,at,source:'SYNTHETIC new three-choice cohort; not converted from old answers',answers:Object.fromEntries(instrument.bank.questions[g].map((q,j)=>[q.id,(k+j)%11===0?'N':(k+j)%5===0?(q.reverse?'A':'D'):(q.reverse?'D':'A')])),maturity:{version:instrument.maturity.version,method:instrument.maturity.method,answers:{}}});}
 return true;
}
export function validThreeChoiceUpgrade(previous,next){
 if(!needsThreeChoiceUpgrade(previous)||JSON.stringify(next.cultureInstrument)!==JSON.stringify(makeThreeChoiceInstrument(previous.cultureInstrument)))return false;
 const old=next.cultureSurveyHistory?.find(x=>JSON.stringify(x.instrument)===JSON.stringify(previous.cultureInstrument)&&JSON.stringify(x.baseline)===JSON.stringify(previous.culture7||null)&&JSON.stringify(x.pulse)===JSON.stringify(previous.cultureFollow?.pulse||{}));
 if(!old||next.culture7?.version!==next.cultureInstrument.bank.version||!next.culture7?.responses||JSON.stringify(old.metadata)!==JSON.stringify(previous.cultureMeta||{})||JSON.stringify(old.scoringMap)!==JSON.stringify(previous.cultureWorkbookMap||null)||JSON.stringify(old.legacyLevelRules)!==JSON.stringify(previous.cultureLevelRules||null))return false;
 return ['m','s','w'].every(g=>Array.isArray(next.culture7.responses[g])&&next.culture7.responses[g].every(r=>r.version===next.cultureInstrument.bank.version&&next.cultureInstrument.bank.questions[g].every(q=>['A','D','N'].includes(r.answers?.[q.id]))));
}
