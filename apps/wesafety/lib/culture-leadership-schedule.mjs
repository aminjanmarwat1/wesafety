export function leadershipNextDate(day,frequency,anchor=day,weekdays=""){
 const d=new Date(day+'T12:00:00Z');
 if(frequency==='One-off')return '';
 if(frequency==='Selected weekdays'){const days=String(weekdays).split(',').map(Number);for(let i=0;i<7;i++){d.setUTCDate(d.getUTCDate()+1);if(days.includes(d.getUTCDay()))return d.toISOString().slice(0,10);}return '';} 
 if(frequency==='Monthly'){d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(Number(anchor.slice(8,10)),last));}
 else d.setUTCDate(d.getUTCDate()+({Daily:1,Weekly:7,Fortnightly:14}[frequency]||7));
 return d.toISOString().slice(0,10);
}
export function leadershipScheduleDates(plan,from,to){
 let d=plan.scheduleStart||plan.due;const out=[];if(!d||!to)return out;
 for(let i=0;i<20000&&d&&d<=to;i++){if(d>=from&&(plan.frequency!=='Selected weekdays'||String(plan.weekdays).split(',').map(Number).includes(new Date(d+'T12:00:00Z').getUTCDay())))out.push(d);d=leadershipNextDate(d,plan.frequency,plan.scheduleStart||plan.due,plan.weekdays);}return out;
}
