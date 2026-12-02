import test from "node:test";
import assert from "node:assert/strict";
import { buildAudit, auditRow, shadow } from "../scripts/intelligence-audit.mjs";

const p={lg:"nba",k:"points",eid:"1",dir:"over",line:20.5,time:"2026-12-02T01:00:00Z",first:{at:"2026-12-01T23:00:00Z",prob:.75,line:20.5,top:true},last:{prob:.1,line:22.5},features:{hit:8,sampleSize:10,line:20.5}};
const r={r:"W",v:21,at:"2026-12-02T06:00:00Z"};
const day="2026-12-01";
test("first snapshot only, correct Brier and trend comparison",()=>{
 const a=buildAudit([{pick:p,result:r,day}]);
 assert.equal(a.all.n,1);assert.equal(a.all.predicted,.75);assert.equal(a.all.brier,.0625);assert.equal(a.firstSnapshotTop.n,1);assert.equal(a.all.trendComparison.n,1);
});
test("reject post-start, missing, mismatched, push and void records",()=>{
 assert.equal(auditRow({...p,first:{...p.first,at:p.time}},r,day).skip,"notPregame");
 assert.equal(auditRow(p,null,day).skip,"pending");
 assert.equal(auditRow(p,{...r,r:"L"},day).skip,"lineOrGradeMismatch");
 assert.equal(auditRow(p,{...r,r:"P"},day).skip,"push");
 assert.equal(auditRow(p,{...r,r:"V"},day).skip,"void");
 assert.equal(auditRow(p,{...r,at:p.time},day).skip,"invalidGradeTime");
});
test("no false success on an empty log",()=>{
 const a=buildAudit([]);assert.equal(a.status,"awaiting_graded_results");assert.equal(a.all.actual,null);assert.equal(a.all.brier,null);
});
test("shadow stays off for small samples and learns only on earlier days",()=>{
 assert.equal(shadow([]).status,"collecting_data");
 const rows=Array.from({length:10},(_,d)=>Array.from({length:40},(_,i)=>({day:"2026-11-"+String(d+1).padStart(2,"0"),event:d+"-"+Math.floor(i/4),prob:.6,y:d<7?1:0}))).flat();
 const a=shadow(rows);assert.equal(a.status,"shadow_only");assert.equal(a.train,280);assert.equal(a.test,120);assert.equal(a.holdoutStart,"2026-11-08");assert.ok(a.offset>0);assert.ok(a.improvement<0);assert.equal(a.promotion,"manual_review_required");
});
