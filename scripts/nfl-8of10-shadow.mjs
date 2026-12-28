// Quiet tracking (Dec 28, 2026): would NFL picks do better if they needed about 8 of 10? Shadow only: never shown on
// the site and never changes a rating.
//
// The rule being tried: an NFL over rated Strong or Good drops to Lean unless his last-10 trend still holds up after it
// is pulled toward 50%: (hits + 7.5) / (games + 15) >= .60. That is 8 of 10, 7 of 9, 7 of 8, 6 of 7, 6 of 6 or 5 of 5.
// Why it isn't live: it was the best of 14 versions replayed on Dec 28, on few picks. Of the NFL overs P$ really rated
// Strong/Good Dec 15-27 it keeps 10-3 and drops 13-23. Forward tracking starts Dec 28; earlier days are background.
// Same grading as the scorecard: rating, line, price and last-10 as first posted.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {original,shownRating,unitResult,verifiedResult} from "./grade-picks.mjs";
import {loadPairs} from "./good-under-shadow.mjs";

export const POLICY="nfl-8of10-shadow-v1",START="2026-12-28",RULE_START="2026-12-15",PULL=15,FLOOR=.6,REVIEW_AT=30;

export function holdsUp(hits,games){return games>=5&&(hits+PULL/2)/(games+PULL)>=FLOOR-1e-9}
// "kept" = keeps its rating under the rule, "dropped" = would become Lean, null = the rule doesn't touch this pick.
export function verdict(p){
  if(p?.lg!=="nfl"||p.dir!=="over"||p.features?.researchOnly===true)return null;
  const f=original(p);
  if(!["Strong","Good"].includes(shownRating(p,f))||!Number.isFinite(f.line))return null;
  const v=(p.features?.trendValues||[]).slice(0,10).map(Number).filter(x=>Number.isFinite(x)&&x!==f.line);
  if(!v.length)return null;
  return holdsUp(v.filter(x=>x>f.line).length,v.length)?"kept":"dropped";
}
const blank=()=>({won:0,lost:0,units:0});
const tidy=b=>({won:b.won,lost:b.lost,hitRate:b.won+b.lost?Math.round(1e3*b.won/(b.won+b.lost))/10:null,units:Math.round(b.units*10)/10});
// pairs: [[day, pick, result]]
export function tally(pairs){
  const t={currentRule:blank(),kept:blank(),dropped:blank(),strongNow:blank(),strongKept:blank()};
  for(const [,p,res] of pairs){
    const v=verdict(p);if(!v||!verifiedResult(res)||!["W","L"].includes(res.r))continue;
    const f=original(p),u=unitResult(f.price,res.r)??0,add=k=>{t[k][res.r==="W"?"won":"lost"]++;t[k].units+=u};
    add("currentRule");add(v);
    if(shownRating(p,f)==="Strong"){add("strongNow");if(v==="kept")add("strongKept")}
  }
  return Object.fromEntries(Object.entries(t).map(([k,b])=>[k,tidy(b)]));
}
// His best pick per game day only, so one bad night can't count twice.
export function onePerPlayer(pairs){
  const best=new Map();
  for(const x of pairs){
    const [day,p,res]=x;if(!verdict(p)||!verifiedResult(res)||!["W","L"].includes(res.r))continue;
    const k=day+"|"+p.pid+"|"+verdict(p),f=original(p),s=(f.ai||0)+(f.edge||0);
    if(!best.has(k)||s>best.get(k).s)best.set(k,{s,x});
  }
  return [...best.values()].map(b=>b.x);
}
export function build(pairs,now=new Date().toISOString()){
  const live=pairs.filter(([d])=>d>=START),tracked=tally(live),n=tracked.currentRule.won+tracked.currentRule.lost,byDay={};
  for(const d of [...new Set(live.filter(([,p])=>verdict(p)).map(([d])=>d))].sort())byDay[d]=tally(live.filter(([x])=>x===d));
  return {version:1,policy:POLICY,mode:"shadow_only",updated:now,startedOn:START,
    note:"Trial rule: NFL Strong/Good overs need about 8 of the last 10, or they drop to Lean. Not live. dropped losing units while kept wins means the rule would have helped. background is where the idea came from, so judge the rule on tracked only.",
    review:{afterPicks:REVIEW_AT,picksSoFar:n,ready:n>=REVIEW_AT},
    tracked,trackedOnePerPlayer:tally(onePerPlayer(live)),byDay,
    background:{"Dec 15-27":tally(pairs.filter(([d])=>d>=RULE_START&&d<START))}};
}
export function run({dir=process.cwd(),now}={}){
  const report=build(loadPairs(dir),now);
  fs.writeFileSync(path.join(dir,"brain/nfl-8of10-shadow.json"),JSON.stringify(report,null,1)+"\n");
  console.log("NFL 8-of-10 trial since "+START+":",JSON.stringify(report.tracked),"| background:",JSON.stringify(report.background));
  return report;
}
if(import.meta.url===pathToFileURL(process.argv[1]||"").href)run();
