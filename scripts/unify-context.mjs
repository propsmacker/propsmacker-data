// UNIFY prospective integration diagnostics. No live scoring or provider calls.
import {availabilityEvidence} from "./availability-evidence.mjs";
import {feature as workloadFeature} from "./nfl-workload-shadow.mjs";
const count=(o,k)=>o[k]=(o[k]||0)+1;
export function audit(candidates,context,at,datasets={},registry=null){
 const t=Date.parse(at),src=Date.parse(context?.updated),fresh=Number.isFinite(src)&&src<=t&&t-src<=6*3600000;
 const report={updated:at,mode:"shadow_only",availability:{},environment:{},correlation:{sameGamePairs:0,sharedScenarioPairs:0},leagues:{}};
 const groups=new Map();
 for(const c of candidates){
  if(!c||!(Date.parse(c.time)>t))continue;
  const l=report.leagues[c.lg]??={candidates:0,injuryCaptured:0,environmentEligible:0,environmentContextOnly:0};l.candidates++;
  const i=c.injuryContext;count(report.availability,i?.ownStatus||"not_captured");if(i)l.injuryCaptured++;
  // Injury status is not a confirmed starting lineup or a minutes limit.
  const a=availabilityEvidence(c,datasets[c.lg],registry,at);
  c.unifyAvailability={capturedAt:at,injuryStatus:i?.ownStatus||"unknown",...a};
  count(report.availability,"lineup_"+a.lineupStatus);
  // NBA minutes restrictions are a distinct evidence lane, not a universal sport requirement.
  if(c.lg==="nba")count(report.availability,"minutes_restriction_"+a.minutesRestriction);
  if(a.restrictionLead)count(report.availability,"minutes_restriction_review_lead");
  if(c.lg==="nfl"){
   const n=fresh?context.players?.[c.eid+"|"+c.pid]:null;
   const matched=n&&n.team===c.team&&Date.parse(n.kickoff)===Date.parse(c.time);
   count(report.availability,matched?"nfl_context_matched":"nfl_context_missing");
   // Primary workload evidence and independent secondary role evidence are separate.
   const d=datasets.nfl,dt=Date.parse(d?.generatedAt);
   const w=d?.league==="nfl"&&dt<=t&&t-dt<=6*36e5?workloadFeature(c,d,at):null;
   count(report.availability,w?"nfl_workload_captured":"nfl_workload_missing");
   if(w&&!matched)count(report.availability,"nfl_workload_only");
   if(!w&&!matched)count(report.availability,"nfl_no_usage_evidence");
   delete c.unifyNFLContext;
   if(matched||w)c.unifyNFLContext={capturedAt:at,...(matched?{sourceAt:context.updated,role:n.role??null,injury:n.injury??null}:{role:null,injury:null}),secondaryStatus:matched?"matched":"unverified",...(w?{workload:w}:{})};

  }
  if(c.lg==="nba"){const w=c.evolutionEnvironment;count(report.environment,w?.reason||"not_captured");if(w?.reason==="eligible")l.environmentEligible++;else if(w?.reason==="context_only_unsupported_market")l.environmentContextOnly++;}
  if(c.top){const key=c.lg+"|"+c.eid;const a=groups.get(key)||[];a.push(c);groups.set(key,a);}
 }
 for(const a of groups.values())for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){
  if(a[i].pid===a[j].pid)continue;
  report.correlation.sameGamePairs++;
  const x=a[i].evolutionEnvironment,y=a[j].evolutionEnvironment;
  if(x?.reason==="eligible"&&y?.reason==="eligible"&&x.sourceAt===y.sourceAt&&x.capturedAt===y.capturedAt)report.correlation.sharedScenarioPairs++;
 }
 return report;
}
