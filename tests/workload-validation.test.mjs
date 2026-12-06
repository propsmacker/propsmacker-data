import test from "node:test";
import assert from "node:assert/strict";
import {actualExposure,exposureReport} from "../scripts/workload-validation.mjs";
import {gradeDay,parseGameLog} from "../scripts/grade-picks.mjs";
const at="2026-12-04T12:00:00Z",time="2026-12-04T20:00:00Z",end="2026-12-05T04:00:00Z";
const p={lg:"nba",pid:"1",eid:"2",k:"points",dir:"over",line:20.5,time,first:{at,line:20.5},evolutionRole:{version:1,metric:"shot_opportunities",line:20.5,side:"over",sourceAt:at,capturedAt:at,n:10,projectedExposure:20,recentExposure:22,priorExposure:17}};
const n={points:24,fieldGoalsAttempted:18,freeThrowsAttempted:5};
const result={r:"W",v:24,at:end,verification:{version:1,source:"ESPN event summary + player gamelog",final:true,participation:"boxscore_active"},workloadActual:actualExposure(p,n,end)};
const entry={pick:p,result,day:"2026-12-04"};
test("actual attempt totals are captured, no made-shot substitution",()=>{
 assert.equal(result.workloadActual.value,20.2);assert.equal(actualExposure(p,{points:24},end),null);
 assert.equal(actualExposure(p,{...n,fieldGoalsAttempted:-1},end),null);
 assert.equal(actualExposure(p,n,at),null);
});
test("parse paired made-attempt fields without changing old stat math",()=>{
 const x=parseGameLog({names:["fieldGoalsMade-fieldGoalsAttempted","freeThrowsMade-freeThrowsAttempted","minutes"],seasonTypes:[{categories:[{events:[{eventId:"2",stats:["8-18","4-5","32:45"]}]}]}]});
 assert.equal(x["2"]["fieldGoalsMade-fieldGoalsAttempted"],8);assert.equal(x["2"].fieldGoalsAttempted,18);assert.equal(x["2"].freeThrowsAttempted,5);assert.equal(x["2"].workloadClockAmbiguous,true);
});
test("workload MAE uses matched final results, dedupes multiple props and stays in shadow",()=>{
 const s=exposureReport([entry,entry]);assert.equal(s.n,1);assert.equal(s.excluded.duplicates,1);assert.equal(s.byMetric["nba:shot_opportunities"].projectedMAE,.2);assert.equal(s.byMetric["nba:shot_opportunities"].baselineMAE,1.7);
 assert.equal(s.byMetric["nba:shot_opportunities"].status,"collecting_data");
 assert.equal(exposureReport([{...entry,result:{...result,verification:null}}]).n,0);
 assert.equal(exposureReport([entry,{...entry,result:{...result,workloadActual:{...result.workloadActual,value:21}}}]).n,0);
});
test("grading adds actual workload without changing the original W/L or timestamp",async()=>{
 const log={picks:{a:p}},data={results:{}},event=async()=>({final:true,status:"STATUS_FINAL",dnp:[],active:["1"]}),stats=async()=>({"2":n});
 await gradeDay(log,data,stats,Date.parse(end),event);assert.equal(data.results.a.r,"W");assert.equal(data.results.a.workloadActual.value,20.2);
 const old=data.results.a.at;delete data.results.a.workloadActual;
 await gradeDay(log,data,stats,Date.parse(end)+3600000,event);assert.equal(data.results.a.at,old);assert.equal(data.results.a.workloadActual.value,20.2);
});
test("void and unavailable workload are not evidence",async()=>{
 const data={results:{}};await gradeDay({picks:{a:p}},data,async()=>({"2":n}),Date.parse(end),async()=>({final:true,status:"STATUS_FINAL",dnp:["1"],active:[]}));
 assert.equal(data.results.a.r,"V");assert.equal(data.results.a.workloadActual,undefined);
});
