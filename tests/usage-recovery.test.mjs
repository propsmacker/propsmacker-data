import test from "node:test";
import assert from "node:assert/strict";
import {jobsFor,recoverRecord} from "../scripts/usage-recovery.mjs";
const now=Date.parse("2026-12-07T23:00Z"),stamp=new Date(now-60000).toISOString();
const games=Array.from({length:6},(_,i)=>({eid:String(100+i),d:new Date(now-(i+1)*864e5).toISOString(),verifiedFinal:true}));
const data=lg=>({league:lg,generatedAt:stamp,gameHistory:{"1":{generatedAt:stamp,games},"2":{generatedAt:stamp,games}}});
test("Usage recovery is bounded to three unique events per sport and deduplicates team requests",()=>{
 for(const lg of ["nba","nfl"]){const j=jobsFor(lg,data(lg),{},{},now);assert.equal(j.length,3);assert.equal(j[0].teams.length,2);assert.equal(j[0].eventId,"100");}
});
test("Existing complete usage is skipped but older minutes-only NBA boxes are eligible",()=>{
 const b={version:1,teamId:"1",eventId:"100",gameTime:games[0].d};
 assert.equal(jobsFor("nba",data("nba"),{"nba1|100":b},{},now)[0].teams.length,2);
 assert.equal(jobsFor("nba",data("nba"),{"nba1|100":{...b,usage:{}}},{},now)[0].teams.length,1);
 assert.equal(jobsFor("nfl",data("nfl"),{"nfl1|100":{...b,metrics:{carry:{}}}},{},now)[0].teams.length,2);
});
test("Retries, stale schedules, conflicting dates and unfinished games fail closed",()=>{
 const d=data("nfl");assert.equal(jobsFor("nfl",d,{},{"nfl1|100":now,"nfl2|100":now},now)[0].eventId,"101");
 d.gameHistory["2"].games=[{...games[0],d:games[1].d}];assert.ok(!jobsFor("nfl",d,{},{},now).some(j=>j.eventId==="100"));
 d.generatedAt="2026-12-01T00:00Z";assert.deepEqual(jobsFor("nfl",d,{},{},now),[]);
 assert.equal(recoverRecord("nba",{header:{competitions:[{date:games[1].d}]}},{gameTime:games[0].d},null,now),null);
});
