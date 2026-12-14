import test from "node:test";
import assert from "node:assert/strict";
import {buildStabilization} from "../scripts/stabilization.mjs";
const mk=(time,ai,top,r,extra={})=>[{lg:"nba",k:"points",dir:"over",line:20.5,time,rating:ai>=80?"Strong":ai>=65?"Good":"Lean",ratingPolicy:"agree-v1",features:{trap:[]},first:{at:"2026-12-14T12:00:00Z",line:20.5,price:-110,ai,top},...extra},{r}];
test("daily 65% scorecard counts what users saw, from the start date",()=>{
 const now=Date.parse("2026-12-17T15:00:00Z");
 const s=buildStabilization([
  mk("2026-12-15T00:00Z",85,true,"W"),          // Dec 14 ET: before start, excluded from sinceStart
  mk("2026-12-16T00:30Z",85,true,"W"),          // Dec 15 ET
  mk("2026-12-16T01:00Z",70,false,"L"),
  mk("2026-12-16T01:00Z",40,false,"V"),          // void: not a decision
  mk("2026-12-17T00:00Z",50,false,"W",{features:{researchOnly:true}}), // research: excluded
  mk("2026-12-17T00:00Z",58,false,"W",{rating:"Good",features:{trap:[{x:1}]}}), // TRAP cut: shown as Lean
 ],now,"2026-12-15");
 assert.equal(s.start,"2026-12-15");assert.equal(s.end,"2027-01-13");assert.equal(s.day,3);
 assert.deepEqual([s.sinceStart.top.W,s.sinceStart.top.L],[1,0]);
 assert.equal(s.sinceStart.good.L,1);assert.equal(s.sinceStart.lean.W,1);assert.equal(s.sinceStart.all.n,3);
 assert.equal(s.days.length,2);assert.equal(s.status,"collecting");
 assert.equal(s.byPolicy["agree-v1"].all.n,4);
});
