import test from "node:test";
import assert from "node:assert/strict";
import {selectEvidenceJobs,LIMITS} from "../scripts/redistribution-coverage.mjs";
const now=Date.parse("2026-12-06T12:00:00Z");
const history=Array.from({length:25},(_,i)=>({eid:String(100+i),d:new Date(now-(i+1)*864e5).toISOString(),verifiedFinal:true}));
test("bounded evidence recovery does not change rotation pool or exceed per-team and run budgets",()=>{
 assert.equal(selectEvidenceJobs("10",history,{}, {},now,12).length,2);
 assert.equal(selectEvidenceJobs("10",history,{}, {},now,1).length,1);
 assert.equal(selectEvidenceJobs("10",history,{}, {},now,0).length,0);
 assert.equal(LIMITS.perBuild,12);
});
test("already verified boxes are skipped; old cached rotation boxes alone are not evidence",()=>{
 const e={"nba10|100":{version:1,teamId:"10",eventId:"100",gameTime:history[0].d}};
 assert.deepEqual(selectEvidenceJobs("10",history,e,{},now,12).map(x=>x.eventId),["101","102"]);
});
test("failed attempts cool down; retry after twelve hours",()=>{
 const a={"nba10|100":now-3600000};
 assert.equal(selectEvidenceJobs("10",history,{},a,now,12)[0].eventId,"101");
 assert.equal(selectEvidenceJobs("10",history,{},a,now+12*36e5,12)[0].eventId,"100");
});
test("only verified recent final games and unique numeric event ids are considered",()=>{
 const bad=[{eid:"1",d:new Date(now+3600000).toISOString(),verifiedFinal:true},{eid:"2",d:history[0].d,verifiedFinal:false},{eid:"3",d:new Date(now-61*864e5).toISOString(),verifiedFinal:true},{eid:"bad",d:history[0].d,verifiedFinal:true},history[0],history[0],history[1]];
 assert.deepEqual(selectEvidenceJobs("10",bad,{}, {},now,12).map(x=>x.eventId),["100","101"]);
});
