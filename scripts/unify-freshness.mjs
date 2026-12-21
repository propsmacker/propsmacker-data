// UNIFY: shared pregame freshness policy. No network requests or mutations.
export const DEFAULT_CAP=240;
export const RECOVERY_CALLS=3;
const HOUR=36e5;
// UTC times of the scheduled Hard Rock pulls in .github/workflows/pull-lines.yml.
// A third number limits a slot to one UTC weekday (0 = Sunday): the 3:40 PM ET pull only runs on
// Sundays (late NFL games); on other days that call goes to the 6:30 PM ET Pinnacle pull.
export const PULL_SLOTS=[[10,0],[16,45],[20,40,0],[22,0],[23,30],[0,45],[2,30]];
const onDay=(slot,day)=>slot.length<3||slot[2]===day;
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
 const upcoming=(games||[]).filter(g=>g?.live!==true&&Date.parse(g?.start)>now);
 const nearest=upcoming.length?Math.min(...upcoming.map(g=>(Date.parse(g.start)-now)/HOUR)):Infinity;
 const limit=nearest<=2?1.5:nearest<=8?4:9;
 const props=(games||[]).reduce((n,g)=>n+(Array.isArray(g?.props)?g.props.length:0),0);
 const invalid=!games||games.some(g=>!Number.isFinite(Date.parse(g?.start)))||feed?.bookmaker!=="hardrockbet"||!Number.isFinite(age)||age<0||(games.length>0&&props===0);
 const outage=invalid||age>9;
 const pregame=!invalid&&nearest<=2&&age>limit;
 const day=new Date(now),month=day.toISOString().slice(0,7);
 const validUsage=Number.isSafeInteger(usage?.calls)&&usage.calls>=0&&typeof usage.month==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(usage.month)&&usage.month<=month;
 const calls=validUsage?(usage.month===month?usage.calls:0):null;
 // Reserve only the scheduled pulls still to come: the rest of today's slots plus each later day's.
 // (Counting all of today double-counted runs that already happened and blocked pregame refreshes.)
 const reserve=scheduledReserve(now)+5;
 // Three-request buffer for a discretionary refresh; real provider call count can vary.
 const budgetSafe=Number.isSafeInteger(cap)&&cap>0&&cap<=DEFAULT_CAP&&calls!==null&&calls+reserve+RECOVERY_CALLS<=cap;
 const reason=outage?"outage":pregame?"pregame":null;
 return {age,nearest,limit,invalid,outage,pregame,stale:invalid||age>limit,dead:!Number.isFinite(age)||age>13,calls,reserve,cap,budgetSafe,reason,recover:!!reason&&budgetSafe};
}

// Runs inside the serialized pull job against a fresh checkout of main. A queued
// request may have gone stale, lost its budget, or already been satisfied.
export function planPull(feed,usage,{now=Date.now(),cap=DEFAULT_CAP,recovery=false,scheduled=false,benchmark=false}={}){
 const p=assessFreshness(feed,usage,now,cap);
 if(!Number.isSafeInteger(cap)||cap<1||cap>DEFAULT_CAP||p.calls===null)throw Error("Invalid monthly cap or usage ledger. No provider request made.");
 if(recovery){
  if(!p.recover)return {skip:p.reason?"reserved budget":"recovery no longer needed"};
  return {calls:p.calls,ceiling:p.calls+RECOVERY_CALLS,reason:p.reason};
 }
 // A recent recovery may already cover an overlapping scheduled pull. Keep
 // the regular pull if the feed would age past the target by the next start.
 if(scheduled&&!benchmark&&!p.stale&&usage.lastRecovery===feed?.updated&&p.age<0.5&&
    (p.nearest>2||p.age+p.nearest<=p.limit))return {skip:"recent recovery covers this slot"};
 return {calls:p.calls,ceiling:cap};
}
