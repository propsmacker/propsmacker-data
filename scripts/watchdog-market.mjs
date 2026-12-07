// Watchdog market supervision: diagnostic warnings, never automatic model promotion.
const finite=x=>typeof x==="number"&&Number.isFinite(x);
export function marketWatchdog(report,now=Date.now(),latest=[]){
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
 const conflicts=new Map();
 for(const p of latest){
  const k=p?.lg+":"+p?.k,f=p?.last;
  if(!held.has(k)||!f||!(Date.parse(f.at)<=now&&now<Date.parse(p.time))||now-Date.parse(f.at)>6*36e5)continue;
  // A tier-specific historical warning is not evidence against another tier.
  const tier=finite(f.ai)?f.ai>=80?"strong":f.ai>=65?"good":null:null;
  const flags=held.get(k);
  if((tier&&flags.has(tier))||(flags.has("recommended")&&(tier||f.top===true)))conflicts.set(k,(conflicts.get(k)||0)+1);
 }
 for(const [key,n] of conflicts)add("watchdog_confidence_conflict_"+key,"warning",n+" recent pregame snapshots matched flagged tier or recommended cohort; historical observations only, verify current eligibility and deployment before declaring live defect");
 add("watchdog_market_coverage",entries.length?"ok":"collecting",entries.length+" evaluated markets; "+held.size+" flagged; "+conflicts.size+" with observed conflicts; not complete live-board coverage");
 return checks;
}
