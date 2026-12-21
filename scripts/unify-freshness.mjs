// UNIFY: shared pregame freshness policy. No network requests or mutations.
export const DEFAULT_CAP=240;
const HOUR=36e5;
// UTC times of the scheduled Hard Rock pulls in .github/workflows/pull-lines.yml.
// A third number limits a slot to one UTC weekday (0 = Sunday): the 3:40 PM ET pull only runs on
// Sundays (late NFL games); on other days that call goes to the 6:30 PM ET Pinnacle pull.
// Cron start times (UTC) from pull-lines.yml; each starts ~40 min early to absorb GitHub's delay (Dec 21, 2026).
// Third value = the UTC weekdays a slot runs on (0 = Sunday); none = every day.
export const PULL_SLOTS=[[9,23],[16,7,[0,6]],[18,23,[1,2,3,4,5]],[20,3,[0]],[21,21],[22,51],[0,7],[1,53]];
const onDay=(slot,day)=>slot.length<3||(Array.isArray(slot[2])?slot[2].includes(day):slot[2]===day);
export function remainingSlots(now){const d=new Date(now),m=d.getUTCHours()*60+d.getUTCMinutes();return PULL_SLOTS.filter(s=>onDay(s,d.getUTCDay())&&s[0]*60+s[1]>m).length}
// Hard Rock pulls still scheduled this month: the rest of today plus every later day's slots.
export function scheduledReserve(now){
 const d=new Date(now),last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();let n=remainingSlots(now);
 for(let day=d.getUTCDate()+1;day<=last;day++){const w=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),day)).getUTCDay();n+=PULL_SLOTS.filter(s=>onDay(s,w)).length}
 return n;
}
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
 // Reserve only the scheduled pulls still to come: the rest of today's slots plus each later day's.
 // (Counting all of today double-counted runs that already happened and blocked pregame refreshes.)
 const reserve=scheduledReserve(now)+5;
 // Three-request buffer for a discretionary refresh; real provider call count can vary.
 const budgetSafe=Number.isSafeInteger(cap)&&cap>0&&calls!==null&&calls+reserve+3<=cap;
 const reason=outage?"outage":pregame?"pregame":null;
 return {age,nearest,limit,invalid,outage,pregame,stale:invalid||age>limit,dead:!Number.isFinite(age)||age>13,calls,reserve,cap,budgetSafe,reason,recover:!!reason&&budgetSafe};
}
