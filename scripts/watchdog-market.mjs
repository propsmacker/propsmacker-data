// Watchdog market supervision: diagnostic warnings, never automatic model promotion.
const finite=x=>typeof x==="number"&&Number.isFinite(x);
export function marketWatchdog(report,now=Date.now(),latest=[]){
 const checks=[],add=(name,status,detail)=>checks.push({name,status,detail});
 const age=(now-Date.parse(report?.asOf))/36e5;
 if(report?.version!==1||report.mode!=="shadow_only"||!report.byMarket||typeof report.byMarket!=="object"||Array.isArray(report.byMarket)||!finite(age)||age<0||age>18){
  add("watchdog_market_feed","warning","Market reliability missing, invalid or older than 18h; confidence coverage not verified");
  return checks;
 }
 const held=new Set(),entries=Object.entries(report.byMarket);
 for(const [key,m] of entries){
  if(!/^(nba|nfl|nhl|mlb):[A-Za-z0-9_]+$/.test(key)){add("watchdog_market_integrity","warning","Invalid market identity");continue;}
  for(const tier of ["strong","good","recommended"]){
   const c=m?.[tier];
   if(!c||!Number.isSafeInteger(c.n)||c.n<0||!Number.isSafeInteger(c.wins)||c.wins<0||!Number.isSafeInteger(c.losses)||c.losses<0||c.wins+c.losses!==c.n||(c.n>0&&(!finite(c.hitRate)||Math.abs(c.hitRate-c.wins/c.n)>0.000002))||!["restriction_review","collecting_data","strong_eligibility_review","good_eligibility_review"].includes(c.status)){
    add("watchdog_market_integrity","warning",key+" "+tier+" missing or inconsistent evidence");continue;
   }
   const independent=c.n>=8&&c.hitRate<.40&&Number.isSafeInteger(c.events)&&c.events>=3;
   if(c.status==="restriction_review"||independent){
    held.add(key);
    add("watchdog_market_"+key+"_"+tier,"warning",key+" "+tier+" "+c.wins+"–"+c.losses+" ("+(100*c.hitRate).toFixed(1)+"%); review confidence restriction, not an automatic fade");
   }
  }
 }
 const conflicts=new Map();
 for(const p of latest){
  const k=p?.lg+":"+p?.k,f=p?.last;
  if(!held.has(k)||!f||!(Date.parse(f.at)<=now&&now<Date.parse(p.time))||now-Date.parse(f.at)>6*36e5)continue;
  if(f.top===true||finite(f.ai)&&f.ai>=65)conflicts.set(k,(conflicts.get(k)||0)+1);
 }
 for(const [key,n] of conflicts)add("watchdog_confidence_conflict_"+key,"warning",n+" recent pregame snapshots still Good/Strong or featured in a flagged market; verify live recommendation gate");
 add("watchdog_market_coverage",entries.length?"ok":"collecting",entries.length+" evaluated markets; "+held.size+" flagged; "+conflicts.size+" with observed conflicts; not complete live-board coverage");
 return checks;
}
