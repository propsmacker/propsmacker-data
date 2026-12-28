// Rule reviews (Dec 28, 2026). Read-only: never shown on the site and never changes a rule.
// Each live rule in config/rule-reviews.json has a review date. This scores the picks each rule has touched SINCE it went
// live (so never the days it was built on) and says when a review is due, so a rule can't outlive its evidence.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {original,shownRating,unitResult,verifiedResult} from "./grade-picks.mjs";
import {loadPairs} from "./good-under-shadow.mjs";

export const MIN_PICKS=50,RECENT_DAYS=14;
const NFL_HELD=["rushingAttempts","rushingYards","rry","completions","passingTouchdowns"],NBA_HELD=["threes","steals","blocks","stocks"]; // HOLD in the site's sim-engine.js
const board=p=>p.features?.researchOnly!==true,rated=(p,...t)=>board(p)&&t.includes(shownRating(p,original(p)));
// Which picks each rule touched, from what was logged when the pick was first posted.
export const TOUCHES={
  "nfl-unders-hold":p=>p.lg==="nfl"&&p.dir==="under"&&!NFL_HELD.includes(p.k),
  "nfl-trend-v1":p=>p.lg==="nfl"&&p.dir==="over"&&rated(p,"Strong","Good"),
  "nfl-market-hold":p=>p.lg==="nfl"&&p.dir==="over"&&NFL_HELD.includes(p.k),
  "nba-market-hold":p=>p.lg==="nba"&&NBA_HELD.includes(p.k),
  "nba-pts-ast-over-hold":p=>p.lg==="nba"&&p.k==="pa"&&p.dir==="over",
  "market-recheck-v1":p=>p.first?.marketMove?.dropped===true,
  "dvp-tough-v1":p=>p.first?.positionDefense?.dropped===true,
  "teammate-out-v1":p=>p.first?.teammateGuard?.pull===true,
  "blowout-hold-v1":p=>p.first?.blowoutHold?.dropped===true,
  "nba-agree-v2":p=>p.lg==="nba"&&rated(p,"Strong"),
  "teammate-regrade-v1":p=>p.first?.teammateRegrade?.dropped===true
};
export function record(pairs){
  const b={won:0,lost:0,units:0};
  for(const [,p,r] of pairs){b[r.r==="W"?"won":"lost"]++;b.units+=unitResult(original(p).price,r.r)??0}
  const n=b.won+b.lost;return{won:b.won,lost:b.lost,hitRate:n?Math.round(1e3*b.won/n)/10:null,units:Math.round(b.units*10)/10};
}
// A held group should be losing money; a promoted group should be making it.
export function evidence(kind,r){
  if(r.won+r.lost<MIN_PICKS)return"too_few_picks";
  return(kind==="hold"?r.units<0:r.units>0)?"supports_rule":"against_rule";
}
const back=(day,n)=>new Date(Date.parse(day+"T00:00:00Z")-n*864e5).toISOString().slice(0,10);
export function build(config,pairs,now=new Date().toISOString()){
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York"}).format(new Date(now)),from=back(today,RECENT_DAYS);
  const settled=pairs.filter(([,p,r])=>["over","under"].includes(p?.dir)&&verifiedResult(r)&&["W","L"].includes(r.r));
  const rules=config.rules.map(q=>{
    const touch=TOUCHES[q.id];if(!touch)throw Error("No check for rule "+q.id);
    const mine=settled.filter(([d,p])=>d>=q.since&&touch(p)),sinceLive=record(mine);
    return{...q,due:today>=q.reviewBy,evidence:evidence(q.kind,sinceLive),sinceLive,recent:record(mine.filter(([d])=>d>=from))};
  });
  return{version:1,mode:"report_only",updated:now,note:`Picks each rule touched since it went live, at the first posted price. evidence needs ${MIN_PICKS}+ picks and is a pointer, not proof. recent = last ${RECENT_DAYS} days. A due rule needs a person to look at it; nothing changes by itself.`,
    due:rules.filter(r=>r.due).map(r=>r.id),against:rules.filter(r=>r.evidence==="against_rule").map(r=>r.id),rules};
}
export function run({dir=process.cwd(),now}={}){
  const report=build(JSON.parse(fs.readFileSync(path.join(dir,"config/rule-reviews.json"),"utf8")),loadPairs(dir),now);
  fs.writeFileSync(path.join(dir,"brain/rule-reviews.json"),JSON.stringify(report,null,1)+"\n");
  for(const r of report.rules)console.log(`${r.due?"DUE ":"    "}${r.id.padEnd(24)} ${r.reviewBy} ${r.evidence.padEnd(14)} ${r.sinceLive.won}-${r.sinceLive.lost} ${r.sinceLive.units}u`);
  if(report.due.length)console.log("::warning::Rule reviews due: "+report.due.join(", "));
  return report;
}
if(import.meta.url===pathToFileURL(process.argv[1]||"").href)run();
