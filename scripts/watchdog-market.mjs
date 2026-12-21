// Watchdog market supervision: diagnostic warnings, never automatic model promotion.
import {latestObservations,atObservation} from "./watchdog-observations.mjs";
const finite=x=>typeof x==="number"&&Number.isFinite(x);
export function marketWatchdog(report,now=Date.now(),latest=[],capturedAt){
 const checks=[],add=(name,status,detail)=>checks.push({name,status,detail});
 const age=(now-Date.parse(report?.asOf))/36e5;
 if(report?.version!==1||report.mode!=="shadow_only"||!report.byMarket||typeof report.byMarket!=="object"||Array.isArray(report.byMarket)||!finite(age)||age<0||age>18){
  add("watchdog_market_feed","warning","Market reliability missing, invalid or older than 18h; confidence coverage not verified");
  return checks;
 }
 const held=new Map(),entries=Object.entries(report.byMarket);
 for(const [key,m] of entries){
  if(!/^(nba|nfl|nhl|mlb):[A-Za-z0-9_]+$/.test(key)){add("watchdog_market_integrity","warning","Invalid market identity");continue;}
  for(const tier of ["strong","good","recommended"]){
   const c=m?.[tier];
   if(!c||!Number.isSafeInteger(c.n)||c.n<0||!Number.isSafeInteger(c.wins)||c.wins<0||!Number.isSafeInteger(c.losses)||c.losses<0||c.wins+c.losses!==c.n||(c.n>0&&(!finite(c.hitRate)||Math.abs(c.hitRate-c.wins/c.n)>0.000002))||!["restriction_review","collecting_data","strong_eligibility_review","good_eligibility_review"].includes(c.status)){
    add("watchdog_market_integrity","warning",key+" "+tier+" missing or inconsistent evidence");continue;
   }
   if(c.status==="restriction_review"){
    if(!held.has(key))held.set(key,new Set());
    held.get(key).add(tier);
    add("watchdog_market_"+key+"_"+tier,"warning",key+" "+tier+" "+c.wins+"–"+c.losses+" ("+(100*c.hitRate).toFixed(1)+"%); review confidence restriction, not an automatic fade");
   }
  }
 }
 const conflicts=new Map(),unconfirmed=new Map();
 const {candidates,ambiguous}=latestObservations(latest,now,capturedAt,6);
 if(ambiguous)add("watchdog_duplicate_candidates","warning",ambiguous+" conflicting candidate copies excluded");
 for(const raw of candidates){
  const p=atObservation(raw),k=p.lg+":"+p.k,f=p.first;
  if(!held.has(k)||p.features.researchOnly||p.features.teammateGuard?.pull)continue;
  // Same standard price band and tier as the historical comparison. Keep
  // raw candidates separate from observations with an explicit Top flag.
  const tier=typeof f.rating==="string"?f.rating.toLowerCase():null;
  if(!["strong","good"].includes(tier)||!Number.isInteger(f.price)||Math.abs(f.price)<100||Math.abs(f.price)>130)continue;
  const flags=held.get(k);
  if(!flags.has(tier)&&!flags.has("recommended"))continue;
  const group=f.top===true?conflicts:unconfirmed;
  group.set(k,(group.get(k)||0)+1);
 }
 for(const [key,n] of conflicts)add("watchdog_confidence_conflict_"+key,"warning",n+" recent Top Pick observations matched a flagged tier or Good/Strong cohort (historical observations only). Verify current eligibility and deployment before declaring a live defect.");
 for(const [key,n] of unconfirmed)add("watchdog_candidate_review_"+key,"review",n+" additional unfeatured observations matched a flagged cohort. Recommendation status unknown.");
 add("watchdog_market_coverage",entries.length?"ok":"collecting",entries.length+" evaluated markets; "+held.size+" flagged; "+conflicts.size+" with observed conflicts; "+candidates.length+" recent candidates checked; not complete live-board coverage");
 return checks;
}
