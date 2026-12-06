// Shadow-only workload verification. Never changes a prop grade or pick.
const finite=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=150;
const metricFields={minutes:"minutes",three_point_attempts:"threePointFieldGoalsAttempted",passing_attempts:"passingAttempts",receiving_targets:"receivingTargets",carries:"rushingAttempts",shots_on_goal:"shotsTotal"};
const metrics={nba:{points:"shot_opportunities",threes:"three_point_attempts",totalRebounds:"minutes",assists:"minutes"},nfl:{passingYards:"passing_attempts",completions:"passing_attempts",receivingYards:"receiving_targets",receptions:"receiving_targets",rushingYards:"carries"},nhl:{goals:"shots_on_goal",shotsTotal:"time_on_ice",assists:"time_on_ice",points:"time_on_ice"}};
const round=x=>Math.round(x*1e6)/1e6;
export function actualExposure(p,n,at){
 const w=p?.evolutionRole,metric=metrics[p?.lg]?.[p?.k];
 if(!w||w.version!==1||w.metric!==metric||w.capturedAt!==p.first?.at||w.line!==p.first?.line||w.side!==p.dir||!(Date.parse(w.sourceAt)<=Date.parse(w.capturedAt)&&Date.parse(w.capturedAt)<Date.parse(p.time)&&Date.parse(p.time)<Date.parse(at))||!n)return null;
 let v;
 if(metric==="shot_opportunities"){
  if(!Number.isInteger(n.fieldGoalsAttempted)||!finite(n.fieldGoalsAttempted)||!Number.isInteger(n.freeThrowsAttempted)||!finite(n.freeThrowsAttempted))return null;
  v=n.fieldGoalsAttempted+.44*n.freeThrowsAttempted;
 }else if(metric==="time_on_ice"){ // Do not compare ambiguous clock formats to the existing numeric history.
  v=n.workloadClockAmbiguous===true?null:n.minutes??n.timeOnIcePerGame;
 }else v=n.workloadClockAmbiguous===true&&metric==="minutes"?null:n[metricFields[metric]];
 if(!finite(v)||(!["minutes","time_on_ice","shot_opportunities"].includes(metric)&&!Number.isInteger(v)))return null;
 return {version:1,metric,value:round(v),verifiedAt:at,source:"ESPN verified event player gamelog"};
}
export function exposureReport(entries){
 const groups=new Map(),excluded={missing:0,unverified:0,invalid:0,duplicates:0,conflicts:0};
 for(const {pick:p,result:r,day} of entries){
  const w=p?.evolutionRole;if(!w)continue;
  const a=r?.workloadActual,v=r?.verification,metric=metrics[p.lg]?.[p.k];
  if(!a){excluded.missing++;continue}
  if(v?.version!==1||v.source!=="ESPN event summary + player gamelog"||v.final!==true||v.participation!=="boxscore_active"){excluded.unverified++;continue}
  if(!metric||!p.eid||!p.pid||w.version!==1||a.version!==1||a.source!=="ESPN verified event player gamelog"||w.metric!==metric||a.metric!==metric||w.line!==p.first?.line||w.side!==p.dir||w.capturedAt!==p.first?.at||!(Date.parse(w.sourceAt)<=Date.parse(w.capturedAt)&&Date.parse(w.capturedAt)-Date.parse(w.sourceAt)<=24*36e5&&Date.parse(w.capturedAt)<Date.parse(p.time)&&Date.parse(p.time)<Date.parse(r.at)&&Date.parse(r.at)<=Date.parse(a.verifiedAt))||!finite(a.value)||![w.projectedExposure,w.recentExposure,w.priorExposure].every(finite)||!Number.isInteger(w.n)||w.n<8||w.n>12||typeof day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(day)){excluded.invalid++;continue}
  const baseline=(3*w.recentExposure+(w.n-3)*w.priorExposure)/w.n;
  const row={league:p.lg,metric,event:String(p.eid),day,actual:a.value,projected:w.projectedExposure,baseline:round(baseline),at:w.capturedAt};
  const key=[p.lg,p.eid,p.pid,metric].join("|"),list=groups.get(key)||[];list.push(row);groups.set(key,list);
 }
 const clean=[];
 for(const rows of groups.values()){
  // Earliest captured workload only; same-time disagreements are quarantined.
  rows.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  if(rows.some(r=>r.actual!==rows[0].actual||r.day!==rows[0].day)||rows.some(r=>r.at===rows[0].at&&(r.projected!==rows[0].projected||r.baseline!==rows[0].baseline))){excluded.conflicts+=rows.length;continue}
  excluded.duplicates+=rows.length-1;clean.push(rows[0]);
 }
 const byMetric={};
 for(const r of clean){const key=r.league+":"+r.metric;(byMetric[key]||=[]).push(r)}
 const summaries=Object.fromEntries(Object.entries(byMetric).map(([key,rs])=>{
  const avg=f=>round(rs.reduce((s,r)=>s+f(r),0)/rs.length),events=new Set(rs.map(r=>r.event)).size,days=new Set(rs.map(r=>r.day)).size;
  return[key,{n:rs.length,events,days,baselineMAE:avg(r=>Math.abs(r.baseline-r.actual)),projectedMAE:avg(r=>Math.abs(r.projected-r.actual)),bias:avg(r=>r.projected-r.actual),status:rs.length>=200&&events>=30&&days>=14?"manual_review_required":"collecting_data"}];
 }));
 return {version:1,mode:"shadow_only",n:clean.length,byMetric:summaries,excluded,limitations:["One earliest forecast per player-event-metric; conflicting actuals or earliest forecasts excluded.","MAE compared with historical mean of the same captured window, not another fitted model.","Units differ across metrics; no pooled MAE or automatic promotion.","Verified participation is required; missing fields and ambiguous clock formats are excluded."]};
}
