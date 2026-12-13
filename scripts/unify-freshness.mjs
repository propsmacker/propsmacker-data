// UNIFY: shared pregame freshness policy. No network requests or mutations.
export const DEFAULT_CAP=240;
const HOUR=36e5;
// UTC times of the scheduled Hard Rock pulls in .github/workflows/pull-lines.yml.
export const PULL_SLOTS=[[10,0],[16,45],[20,40],[22,0],[23,30],[0,45],[2,30]];
export function remainingSlots(now){const d=new Date(now),m=d.getUTCHours()*60+d.getUTCMinutes();return PULL_SLOTS.filter(([h,mi])=>h*60+mi>m).length}
export function assessFreshness(feed,usage,now=Date.now(),cap=DEFAULT_CAP){
 const games=Array.isArray(feed?.games)?feed.games:null;
 const age=(now-Date.parse(feed?.updated))/HOUR;
 const upcoming=(games||[]).filter(g=>g.live!==true&&Date.parse(g.start)>now);
 const nearest=upcoming.length?Math.min(...upcoming.map(g=>(Date.parse(g.start)-now)/HOUR)):Infinity;
 const limit=nearest<=2?1.5:nearest<=8?4:9;
 const props=(games||[]).reduce((n,g)=>n+(Array.isArray(g.props)?g.props.length:0),0);
 const invalid=!games||feed?.bookmaker!=="hardrockbet"||!Number.isFinite(age)||age<0||(games.length>0&&props===0);
 const outage=invalid||age>9;
 const pregame=!invalid&&nearest<=2&&age>limit;
 const day=new Date(now),month=day.toISOString().slice(0,7);
 const validUsage=Number.isSafeInteger(usage?.calls)&&usage.calls>=0&&typeof usage.month==="string"&&/^\d{4}-\d{2}$/.test(usage.month)&&usage.month<=month;
 const calls=validUsage?(usage.month===month?usage.calls:0):null;
 const days=new Date(Date.UTC(day.getUTCFullYear(),day.getUTCMonth()+1,0)).getUTCDate()-day.getUTCDate()+1;
 // Reserve only the scheduled pulls still to come: the rest of today's slots plus 7 a day after today.
 // (Counting all 7 for today double-counted runs that already happened and blocked pregame refreshes.)
 const reserve=remainingSlots(now)+(days-1)*PULL_SLOTS.length+5;
 // Three-request buffer for a discretionary refresh; real provider call count can vary.
 const budgetSafe=Number.isSafeInteger(cap)&&cap>0&&calls!==null&&calls+reserve+3<=cap;
 const reason=outage?"outage":pregame?"pregame":null;
 return {age,nearest,limit,invalid,outage,pregame,stale:invalid||age>limit,dead:!Number.isFinite(age)||age>13,calls,reserve,cap,budgetSafe,reason,recover:!!reason&&budgetSafe};
}
