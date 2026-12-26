// Quiet tracking (Dec 26, 2026): would NBA Good unders do better if they needed 7 of 10? Shadow only: never shown on
// the site and never changes a rating.
//
// The rule being tried: an NBA under rated Good drops to Lean unless the player went under in 70%+ of his last 10.
// Why it isn't live: the two halves of December disagree. Good unders under 7 of 10 went 156-121 (+12.5u) on Dec 3-14,
// then 119-136 (-34.3u) on Dec 15-25. Forward tracking starts Dec 26; earlier days are kept apart as background.
// Same grading as the scorecard: rating, line, price and last-10 as first posted.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {MODEL_START,original,shownRating,unitResult,verifiedResult} from "./grade-picks.mjs";

export const POLICY="good-under-7of10-shadow-v1",START="2026-12-26",FLOOR=.7;

// "kept" = still Good under the rule, "dropped" = would become Lean, null = the rule doesn't touch this pick.
export function verdict(p){
  if(p?.lg!=="nba"||p.dir!=="under"||p.features?.researchOnly===true||shownRating(p,original(p))!=="Good")return null;
  const hit=p.features?.hit,n=p.features?.sampleSize;
  if(!Number.isFinite(hit)||!(n>0))return null;
  return hit/n>=FLOOR-1e-9?"kept":"dropped";
}
const blank=()=>({won:0,lost:0,units:0});
const tidy=b=>({won:b.won,lost:b.lost,hitRate:b.won+b.lost?Math.round(1e3*b.won/(b.won+b.lost))/10:null,units:Math.round(b.units*10)/10});
// pairs: [[day, pick, result]]
export function tally(pairs){
  const t={goodUndersKept:blank(),goodUndersDropped:blank(),goodTierNow:blank(),goodTierWithRule:blank()};
  for(const [,p,res] of pairs){
    if(p?.lg!=="nba"||!["over","under"].includes(p.dir)||p.features?.researchOnly===true||!verifiedResult(res)||!["W","L"].includes(res.r))continue;
    const f=original(p);if(shownRating(p,f)!=="Good")continue;
    const u=unitResult(f.price,res.r)??0,v=verdict(p);
    const add=k=>{t[k][res.r==="W"?"won":"lost"]++;t[k].units+=u};
    add("goodTierNow");if(v!=="dropped")add("goodTierWithRule");
    if(v)add(v==="kept"?"goodUndersKept":"goodUndersDropped");
  }
  return Object.fromEntries(Object.entries(t).map(([k,b])=>[k,tidy(b)]));
}
export function loadPairs(dir=process.cwd()){
  const out=[],logs=path.join(dir,"picks-log");
  for(const f of fs.readdirSync(logs).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)&&f.slice(0,10)>=MODEL_START).sort()){
    const rf=path.join(dir,"picks-results",f);if(!fs.existsSync(rf))continue;
    const log=JSON.parse(fs.readFileSync(path.join(logs,f),"utf8")).picks||{};
    for(const [k,res] of Object.entries(JSON.parse(fs.readFileSync(rf,"utf8")).results||{}))if(log[k])out.push([f.slice(0,10),log[k],res]);
  }
  return out;
}
export function build(pairs,now=new Date().toISOString()){
  const live=pairs.filter(([d])=>d>=START),byDay={};
  for(const d of [...new Set(live.map(([d])=>d))].sort())byDay[d]=tally(live.filter(([x])=>x===d));
  return {version:1,policy:POLICY,mode:"shadow_only",updated:now,startedOn:START,
    note:"Trial rule: NBA Good unders need 7 of the last 10, or they drop to Lean. Not live. goodUndersDropped losing units means the rule would have helped; background is the December record the idea came from, so judge the rule on tracked only.",
    tracked:tally(live),byDay,
    background:{"Dec 3-14":tally(pairs.filter(([d])=>d<="2026-12-14")),"Dec 15-25":tally(pairs.filter(([d])=>d>"2026-12-14"&&d<START))}};
}
export function run({dir=process.cwd(),now}={}){
  const report=build(loadPairs(dir),now);
  fs.writeFileSync(path.join(dir,"brain/good-under-shadow.json"),JSON.stringify(report,null,1)+"\n");
  console.log("Good unders 7-of-10 trial since "+START+":",JSON.stringify(report.tracked));
  return report;
}
if(import.meta.url===pathToFileURL(process.argv[1]||"").href)run();
