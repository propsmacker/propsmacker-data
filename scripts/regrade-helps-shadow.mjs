// Quiet tracking (Dec 28, 2026): should the teammate-out regrade stop lowering NBA picks it actually likes MORE?
// Shadow only: never shown on the site and never changes a rating.
//
// Today "teammate-regrade-v1" can lower a pick even when the missing teammate HELPS it: a higher simulated chance can pass
// the "too far from Hard Rock's price" cap (graded Lean), and a Strong pick is always capped at Good.
// The rule being tried: when the regraded chance is at least the old one, the pick keeps the rating it had before the
// regrade (all earlier checks still count). When the regrade likes the pick less, nothing changes.
// Forward tracking starts Dec 28; Dec 22-27 is where the idea came from, so it is kept apart as background.
// Same grading as the scorecard: rating, line and price as first posted.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {original,shownRating,unitResult,verifiedResult} from "./grade-picks.mjs";
import {loadPairs} from "./good-under-shadow.mjs";

export const POLICY="regrade-helps-shadow-v1",START="2026-12-28",REGRADE_START="2026-12-22",REVIEW_AT=30;
const RANK={Lean:0,Good:1,Strong:2};

// null = the regrade didn't lower this pick. Otherwise what it did, the rating now and the rating under the trial rule.
export function verdict(p){
  if(p?.lg!=="nba"||!["over","under"].includes(p.dir)||p.features?.researchOnly===true||p.first?.teammateGuard?.pull===true)return null;
  const f=original(p),t=f.teammateRegrade;
  if(!t||!Number.isFinite(f.prob)||!Number.isFinite(t.oldProb))return null;
  const now=shownRating(p,f),old=t.oldRating;
  if(!(RANK[now]<RANK[old]))return null;
  const helps=f.prob>=t.oldProb-1e-9;
  return{group:!helps?"stillLowered":now==="Lean"?"restoredFromLean":"restoredToStrong",now,trial:helps?old:now};
}
const blank=()=>({won:0,lost:0,units:0});
const tidy=b=>({won:b.won,lost:b.lost,hitRate:b.won+b.lost?Math.round(1e3*b.won/(b.won+b.lost))/10:null,units:Math.round(b.units*10)/10});
const settled=r=>!!r&&verifiedResult(r)&&["W","L"].includes(r.r);
// pairs: [[day, pick, result]]. Tier totals cover every NBA pick the regrade looked at.
export function tally(pairs){
  const t=Object.fromEntries(["restoredFromLean","restoredToStrong","stillLowered","strongNow","strongTrial","goodNow","goodTrial"].map(k=>[k,blank()]));
  for(const [,p,res] of pairs){
    if(p?.lg!=="nba"||!["over","under"].includes(p.dir)||p.features?.researchOnly===true||!p.first?.teammateRegrade||!settled(res))continue;
    const f=original(p),u=unitResult(f.price,res.r)??0,add=k=>{t[k][res.r==="W"?"won":"lost"]++;t[k].units+=u};
    const v=verdict(p),now=shownRating(p,f),trial=v?v.trial:now;
    if(v)add(v.group);
    if(RANK[now]>0)add(now.toLowerCase()+"Now");if(RANK[trial]>0)add(trial.toLowerCase()+"Trial");
  }
  return Object.fromEntries(Object.entries(t).map(([k,b])=>[k,tidy(b)]));
}
// Restored picks, one per player per day, so one player's night can't count several times.
export function restoredOnePerPlayer(pairs){
  const best=new Map();
  for(const [d,p,r] of pairs){
    const v=verdict(p);if(!v||v.group==="stillLowered"||!settled(r))continue;
    const k=d+"|"+p.pid,s=p.first.teammateRegrade.oldProb;
    if(!best.has(k)||s>best.get(k).s)best.set(k,{s,p,r});
  }
  const b=blank();for(const {p,r} of best.values()){b[r.r==="W"?"won":"lost"]++;b.units+=unitResult(original(p).price,r.r)??0}
  return tidy(b);
}
export function build(pairs,now=new Date().toISOString()){
  const live=pairs.filter(([d])=>d>=START),tracked=tally(live),byDay={};
  const n=["restoredFromLean","restoredToStrong"].reduce((s,k)=>s+tracked[k].won+tracked[k].lost,0);
  for(const d of [...new Set(live.filter(([,p])=>verdict(p)).map(([d])=>d))].sort())byDay[d]=tally(live.filter(([x])=>x===d));
  const back=pairs.filter(([d])=>d>=REGRADE_START&&d<START);
  return{version:1,policy:POLICY,mode:"shadow_only",updated:now,startedOn:START,
    note:"Trial rule: the teammate-out regrade can't lower an NBA pick it likes more. Not live. restored = picks that would get their old rating back; if they win and make units, the rule would have helped. stillLowered = picks the regrade likes less, unchanged. Judge on tracked only.",
    review:{afterRestoredPicks:REVIEW_AT,soFar:n,ready:n>=REVIEW_AT},
    tracked,trackedRestoredOnePerPlayer:restoredOnePerPlayer(live),byDay,
    background:{"Dec 22-27":tally(back)},backgroundRestoredOnePerPlayer:restoredOnePerPlayer(back)};
}
export function run({dir=process.cwd(),now}={}){
  const report=build(loadPairs(dir),now);
  fs.writeFileSync(path.join(dir,"brain/regrade-helps-shadow.json"),JSON.stringify(report,null,1)+"\n");
  console.log("Regrade trial since "+START+":",JSON.stringify(report.tracked),"\nbackground:",JSON.stringify(report.background),JSON.stringify(report.backgroundRestoredOnePerPlayer));
  return report;
}
if(import.meta.url===pathToFileURL(process.argv[1]||"").href)run();
