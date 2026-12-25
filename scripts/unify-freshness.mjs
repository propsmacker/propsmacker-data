// UNIFY: shared pregame freshness policy. No network requests or mutations.
import {etDay,etTime,daysLeft} from "./pull-planner.mjs";
export const DEFAULT_CAP=240;
const HOUR=36e5;
// Hard Rock pulls to hold back for the rest of the month. Pulls follow game times now (pull-planner.mjs), so this is an
// estimate: 5 a day for later days, plus today's share by how much of the 5 a.m. - 9:30 p.m. Eastern window is left.
export const PULLS_A_DAY=5;
export function scheduledReserve(now){
 const day=etDay(now),start=etTime(day,5),end=etTime(day,21,30),share=Math.min(1,Math.max(0,(end-now)/(end-start)));
 const month=new Date(now).toISOString().slice(0,7),later=day.slice(0,7)===month?daysLeft(now)-1:30;
 return later*PULLS_A_DAY+Math.ceil(share*PULLS_A_DAY);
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
 // Reserve the pulls still to come this month.
 const reserve=scheduledReserve(now)+5;
 // Three-request buffer for a discretionary refresh; real provider call count can vary.
 const budgetSafe=Number.isSafeInteger(cap)&&cap>0&&calls!==null&&calls+reserve+3<=cap;
 const reason=outage?"outage":pregame?"pregame":null;
 return {age,nearest,limit,invalid,outage,pregame,stale:invalid||age>limit,dead:!Number.isFinite(age)||age>13,calls,reserve,cap,budgetSafe,reason,recover:!!reason&&budgetSafe};
}
