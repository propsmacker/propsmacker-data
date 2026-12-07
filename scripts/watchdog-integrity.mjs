// Independent supervision of archived outcomes and recent captured recommendations.
// These are warnings, not automatic model changes or proof of causal effects.
const finite=x=>typeof x==="number"&&Number.isFinite(x),time=x=>Date.parse(x);
const odds=x=>finite(x)&&Math.abs(x)>=100;
const validRate=x=>finite(x)&&x>=0&&x<=1;
const grade=(v,line,dir)=>dir==="dd"?(v===1?"W":"L"):v===line?"P":(dir==="under"?v<line:v>line)?"W":"L";
const unit=(price,r)=>r==="W"?(price>0?price/100:100/-price):r==="L"?-1:0;
const verified=r=>r?.verification?.version===1&&r.verification.source==="ESPN event summary + player gamelog"&&r.verification.final===true;
const key=p=>[p.lg,p.eid,p.pid,p.k].join("|");
const round=x=>Math.round(x*100)/100;
export function integrityWatchdog({latest=[],settled=[],scorecard=null,scorecardExpected=false},now){
 const checks=[],add=(name,status,detail)=>checks.push({name,status,detail});
 let gradeErrors=0,unverified=0,priceErrors=0,missing=0;
 const totals={all:{W:0,L:0,P:0,V:0,units:0,priced:0},strong:{W:0,L:0,P:0,V:0,units:0,priced:0},topPicks:{W:0,L:0,P:0,V:0,units:0,priced:0}};
 for(const {pick:p,result:r} of settled){
  if(!p||!r)continue;
  if(!verified(r)){unverified++;continue;}
  const f=p.first||p,originalRating=f.rating??p.rating??(finite(f.ai)?f.ai>=80?"Strong":f.ai>=65?"Good":"Lean":null);
  if(!["W","L","P","V"].includes(r.r)||!["over","under","dd"].includes(p.dir)||(p.first&&(!(time(f.at)<time(p.time))||!finite(f.line)||f.line!==p.line))||!(time(p.time)<time(r.at))||time(r.verification.verifiedAt)<time(r.at)||(r.r==="V"?r.verification.participation!=="explicit_dnp":r.verification.participation!=="boxscore_active"||!finite(r.v)||!finite(f.line)||grade(r.v,f.line,p.dir)!==r.r)){gradeErrors++;continue;}
  if(r.r!=="V"&&!odds(f.price))missing++;
  if(odds(f.price)&&r.r!=="V"&&finite(r.units)&&Math.abs(r.units-unit(f.price,r.r))>.011)priceErrors++;
  for(const name of ["all",...(originalRating==="Strong"?["strong"]:[]),...(f.top===true?["topPicks"]:[])]){
   const t=totals[name];t[r.r]++;if(r.r!=="V"&&odds(f.price)){t.units+=unit(f.price,r.r);t.priced++;}
  }
 }
 if(gradeErrors)add("watchdog_grade_mismatch","warning",gradeErrors+" verified archived grades disagree with original line, outcome or timestamps");
 if(unverified)add("watchdog_grade_verification","warning",unverified+" archived grades lack final verification");
 if(missing)add("watchdog_original_price","warning",missing+" settled grades lack original valid prices");
 if(scorecardExpected){
  if(scorecard?.version!==2||!scorecard.all||!scorecard.strong||!scorecard.topPicks)add("watchdog_scorecard_missing","warning","Version 2 scorecard unavailable; independent reconciliation incomplete");
  else for(const [name,t] of Object.entries(totals)){
   const b=scorecard[name];
   if(!b||["W","L","P","V","priced"].some(k=>b[k]!==t[k]))add("watchdog_scorecard_counts","warning",name+" counts differ from independently recomputed verified archive");
   if(!finite(b?.units)||Math.abs(b.units-round(t.units))>.011)priceErrors++;
  }
 }
 if(priceErrors)add("watchdog_scorecard_price","warning",priceErrors+" reported unit totals disagree with original-price independent reconciliation; later quote must not be substituted");
 const sides=new Map(),inactive=new Set(),usage=new Set();
 for(const p of latest){
  const l=p?.last,t=time(l?.at),start=time(p?.time);
  if(!p?.lg||!p.eid||!p.pid||!p.k||!(t<=now&&now<start)||now-t>6*36e5||!(l.top===true||finite(l.ai)&&l.ai>=65))continue;
  const k=key(p),i=l.injuryContext;
  if(i?.version===1&&i.source==="ESPN"&&i.ownStatus==="out"&&i.capturedAt===l.at&&time(i.sourceAt)<=t&&t-time(i.sourceAt)<=12*36e5&&now-time(i.sourceAt)<=12*36e5&&i.line===l.line&&i.side===p.dir)inactive.add(k);
  // Only comparable simultaneous captures of opposite recommendations at the same line.
  if(["over","under"].includes(p.dir)&&finite(l.line)){
   const q=k+"|"+l.at+"|"+l.line,a=sides.get(q)||new Set();a.add(p.dir);sides.set(q,a);
  }
  // A material divergence between a matched first-snapshot workload challenger and the live
  // probability is a review signal, not proof that the live context coefficient ignored usage.
  const w=p.evolutionRole,f=p.first;
  if(w?.version===1&&w.source==="ESPN"&&w.capturedAt===f?.at&&w.line===f.line&&w.side===p.dir&&time(w.sourceAt)<=time(f.at)&&time(f.at)-time(w.sourceAt)<=24*36e5&&time(f.at)<start&&now-time(f.at)<=6*36e5&&l.line===f.line&&validRate(f.prob)&&validRate(w.probability)&&finite(w.recentExposure)&&finite(w.priorExposure)&&w.priorExposure>0&&Math.abs(w.recentExposure/w.priorExposure-1)>=.2&&Math.abs(w.probability-f.prob)>=.10)usage.add(k);
 }
 const opposite=[...sides.values()].filter(s=>s.size>1).length;
 if(opposite)add("watchdog_opposite_sides","warning",opposite+" simultaneous same-line opposite recommendations; check ranking and snapshot selection");
 if(inactive.size)add("watchdog_inactive_player","warning",inactive.size+" recent promoted player-market records with matched ESPN out status; not confirmed official lineups");
 if(usage.size)add("watchdog_disconnected_usage","warning",usage.size+" promoted markets with material matched workload-challenger divergence; review context wiring, not proof of an ignored input");
 return checks;
}
