// Independent Watchdog checks for unified shadow forecast integrity.
// No production scoring, promotion, provider requests or mutation.
const rate=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1;
const imp=x=>Number.isInteger(x)&&Math.abs(x)>=100?(x<0?-x/(100-x):100/(100+x)):null;
const id=x=>String(x??"");
const policy={market:.5,trend:.125,opportunityEfficiency:.25,environment:.125};
const close=(a,b)=>typeof a==="number"&&Number.isFinite(a)&&Math.abs(a-b)<=.000002;
export function auditUnified(p,w=p?.unifiedShadow,f=p?.first){
 const faults=[],add=k=>{if(!faults.includes(k))faults.push(k)};
 if(!w)return {status:"not_captured",faults};
 if(w.version!==1||w.model!=="unified-v1"||w.mode!=="shadow_only")add("invalid_shadow_identity");
 if(!f||!p||w.capturedAt!==f.at||!(Date.parse(f.at)<Date.parse(p.time)))add("first_snapshot_mismatch");
 if(w.league!==p?.lg||id(w.event)!==id(p?.eid)||id(w.player)!==id(p?.pid)||w.team!==p?.team||w.marketKey!==p?.k)add("candidate_identity_mismatch");
 if(w.reason!=="eligible"){
  if(!["unsupported_market","stale_or_missing_source","unmatched_market","unverified_fixture","invalid_history","insufficient_decided_history","missing_opportunity_efficiency","missing_game_environment","conflicting_signals","watchdog_quarantine"].includes(w.reason))add("unknown_exclusion_reason");
  if(Object.hasOwn(w,"probability"))add("probability_on_excluded_forecast");
  return {status:faults.length?"error":"excluded",faults};
 }
 const t=Date.parse(f?.at),s=Date.parse(w.sourceAt);
 if(!(s<=t&&t-s<=6*36e5))add("stale_or_future_evidence");
 if(w.line!==f?.line||w.side!==p?.dir||w.price!==f?.price||!["over","under"].includes(w.side))add("market_identity_mismatch");
 const o=imp(f?.overOdds),u=imp(f?.underOdds),market=o!==null&&u!==null?(w.side==="over"?o:u)/(o+u):null;
 if(market===null||f?.price!==(w.side==="over"?f?.overOdds:f?.underOdds)||!close(w.market,market))add("market_prior_mismatch");
 const sig=w.signals,values=[sig?.trend,sig?.opportunityEfficiency,sig?.environment];
 if(!values.every(rate))add("invalid_signal");
 else if(Math.min(...values)<.35&&Math.max(...values)>.65)add("conflicting_signals");
 if(!w.weights||Object.keys(w.weights).length!==4||Object.entries(policy).some(([k,v])=>w.weights[k]!==v))add("invalid_weights");
 if(!rate(w.probability)||market===null||!values.every(rate)||!close(w.probability,.5*market+.125*values[0]+.25*values[1]+.125*values[2]))add("probability_reconciliation_failed");
 if(!Number.isInteger(w.n)||w.n<8||w.n>12)add("invalid_sample");
 if(w.contextMethod!==(p?.lg==="nba"?"shared_pace_efficiency_scenarios":"historical_final_margin_similarity"))add("invalid_environment_method");
 if(w.share?.usedInProbability===true)add("unapproved_share_adjustment");
 if(w.availability!==(f?.unifyAvailability?.lineupStatus??"unverified"))add("availability_mismatch");
 return {status:faults.length?"error":"ok",faults};
}
export function unifiedWatchdog(records){
 const counts={checked:0,eligible:0,excluded:0,invalid:0},issues=[];
 for(const p of records||[]){if(!p?.unifiedShadow)continue;counts.checked++;const a=auditUnified(p);if(a.status==="error"){counts.invalid++;issues.push({league:p.lg,event:id(p.eid),player:id(p.pid),market:p.k,faults:a.faults});}else if(a.status==="ok")counts.eligible++;else counts.excluded++;}
 return {version:1,mode:"shadow_only",...counts,issues:issues.slice(0,50)};
}
