import test from "node:test";
import assert from "node:assert/strict";
import {gradeDay,parseEventEvidence,verifiedResult,absentFromFinal,buildRecord,ABSENT_AFTER_H} from "../scripts/grade-picks.mjs";
import {buildParticipationIndex,noSnapsProof} from "../scripts/nfl-snaps.mjs";

const start="2026-12-13T00:00:00Z",after=h=>Date.parse(start)+h*36e5;
const ids=n=>Array.from({length:n},(_,i)=>String(100+i));
// Box score with a full home rotation; player "1" is not listed anywhere (inactive players are often left out).
const box=(teamRows=ids(9),extra=[])=>({header:{id:"9",competitions:[{id:"9",status:{type:{completed:true,state:"post",name:"STATUS_FINAL"}}}]},
 boxscore:{players:[{team:{abbreviation:"BOS"},statistics:[{athletes:[...teamRows.map(id=>({athlete:{id},didNotPlay:false,stats:["10"]})),...extra]}]},
  {team:{abbreviation:"NY"},statistics:[{athletes:ids(9).map((_,i)=>({athlete:{id:String(500+i)},didNotPlay:false,stats:["8"]}))}]}]}});
const ev=(...a)=>parseEventEvidence(box(...a),"9");
const pick={lg:"nba",pid:"1",eid:"9",team:"BOS",opp:"NY",time:start,k:"points",line:20.5,dir:"over",first:{line:20.5,top:false}};
const otherGames=async()=>({"7":{points:22},"8":{points:18}});

test("box score evidence counts active players per team",()=>{
 const e=ev();assert.equal(e.teams.BOS,9);assert.equal(e.teams.NY,9);
 const thin=ev(ids(3));assert.equal(thin.teams.BOS,3);
});

test("NBA player missing from a final box score settles as a void once every check passes",async()=>{
 const data={results:{}},out=await gradeDay({picks:{a:pick}},data,otherGames,after(ABSENT_AFTER_H+1),async()=>ev());
 assert.equal(data.results.a.r,"V");
 assert.equal(data.results.a.verification.participation,"absent_final");
 assert.equal(verifiedResult(data.results.a),true);
 assert.equal(out.health.absentFinal,1);assert.equal(out.unresolved.length,0);
});

test("absence stays pending when any check fails",async()=>{
 const cases=[
  ["too soon after the game",after(ABSENT_AFTER_H-1),async()=>ev(),otherGames,"participation_unverified"],
  ["team box score not fully posted",after(20),async()=>ev(ids(3)),otherGames,"participation_unverified"],
  ["his game log has this game",after(20),async()=>ev(),async()=>({"9":{points:25},"8":{points:18}}),"participation_unverified"],
  ["his game log did not load",after(20),async()=>ev(),async()=>{throw Error("down")},"participation_unverified"],
  ["his game log is empty",after(20),async()=>ev(),async()=>({}),"participation_unverified"],
 ];
 for(const [why,now,fetchEvent,fetchLog,reason] of cases){
  const data={results:{}},out=await gradeDay({picks:{a:pick}},data,fetchLog,now,fetchEvent);
  assert.equal(data.results.a,undefined,why);assert.equal(out.unresolved[0]?.reason,reason,why);
 }
 // Pick's team is not one of the teams in this box score.
 const data={results:{}};await gradeDay({picks:{a:{...pick,team:"MIA"}}},data,otherGames,after(20),async()=>ev());
 assert.equal(data.results.a,undefined);
});

test("explicit DNP and active players are unchanged",async()=>{
 const dnp={results:{}};await gradeDay({picks:{a:pick}},dnp,otherGames,after(20),async()=>ev(ids(9),[{athlete:{id:"1"},didNotPlay:true}]));
 assert.equal(dnp.results.a.verification.participation,"explicit_dnp");
 const played={results:{}};await gradeDay({picks:{a:pick}},played,async()=>({"9":{points:25}}),after(20),async()=>ev([...ids(9),"1"]));
 assert.equal(played.results.a.r,"W");assert.equal(played.results.a.verification.participation,"boxscore_active");
});

test("a void reopens if later evidence shows he played",async()=>{
 const data={results:{}};await gradeDay({picks:{a:pick}},data,otherGames,after(20),async()=>ev());
 assert.equal(data.results.a.r,"V");
 // ESPN later adds him to the box score with stats.
 await gradeDay({picks:{a:pick}},data,async()=>({"9":{points:12},"8":{points:18}}),after(30),async()=>ev([...ids(9),"1"]));
 assert.equal(data.results.a.r,"L");assert.equal(data.quarantined.a[0].reason,"participation_evidence_conflict");
 // Or his game log gains the game while the box score still misses him: reopened as pending.
 const d2={results:{}};await gradeDay({picks:{a:pick}},d2,otherGames,after(20),async()=>ev());
 await gradeDay({picks:{a:pick}},d2,async()=>({"9":{points:12}}),after(30),async()=>ev());
 assert.equal(d2.results.a,undefined);assert.equal(d2.quarantined.a[0].reason,"participation_evidence_changed");
});

test("NFL needs snap-count proof of zero snaps before a void",async()=>{
 const nfl={...pick,lg:"nfl",k:"receivingYards",team:"BOS",time:"2026-12-13T18:00:00Z"};
 const t=Date.parse(nfl.time)+20*36e5,nflBox=async()=>parseEventEvidence(box(ids(30)),"9");
 const players=[{pfr_id:"P1",espn_id:"1"},...ids(30).map(id=>({pfr_id:"X"+id,espn_id:id}))];
 const rows=snaps1=>[...ids(30).map(id=>({pfr_player_id:"X"+id,pfr_game_id:"20261213bos",offense_snaps:"40",defense_snaps:"0",st_snaps:"3"})),...(snaps1==null?[]:[{pfr_player_id:"P1",pfr_game_id:"20261213bos",offense_snaps:String(snaps1),defense_snaps:"0",st_snaps:"0"}])];
 // No snap data yet: stays pending, clearly labeled.
 const a={results:{}},outA=await gradeDay({picks:{a:nfl}},a,otherGames,t,nflBox,null,async()=>null);
 assert.equal(a.results.a,undefined);assert.equal(outA.unresolved[0].reason,"awaiting_nfl_snap_counts");
 // Snap data covers the game and he has no row: void.
 const b={results:{}};await gradeDay({picks:{a:nfl}},b,otherGames,t,nflBox,null,async()=>buildParticipationIndex(rows(null),players));
 assert.equal(b.results.a.r,"V");assert.equal(b.results.a.verification.evidence.snapCountsCovered,30);
 // He played snaps without a stat: never a void.
 const c={results:{}},outC=await gradeDay({picks:{a:nfl}},c,otherGames,t,nflBox,null,async()=>buildParticipationIndex(rows(12),players));
 assert.equal(c.results.a,undefined);assert.equal(outC.unresolved[0].reason,"participation_unverified");
});

test("snap proof refuses unmapped players and games the data does not cover yet",()=>{
 const part=buildParticipationIndex([{pfr_player_id:"A",pfr_game_id:"20261213x",offense_snaps:"5"}],[{pfr_id:"A",espn_id:"2"}]);
 assert.equal(noSnapsProof(part,"1","2026-12-13T18:00:00Z",["2"]),null); // player 1 unmapped
 assert.equal(noSnapsProof(part,"2","2026-12-13T18:00:00Z",["2"]),null); // only 1 of 20 needed rows
});

test("absentFromFinal never fires for leagues without a rule",()=>{
 assert.equal(absentFromFinal({...pick,lg:"cfb"},ev(),{"8":{}},after(20)),null);
});

test("research-held picks are kept out of the A.I. record",()=>{
 const mk=(id,research,r)=>[{lg:"nba",k:"steals",dir:"over",line:1.5,time:start,first:{at:"2026-12-12T20:00:00Z",line:1.5,price:-110,prob:.55,ai:50,rating:"Lean",top:false},features:{researchOnly:research}},{r,v:r==="W"?2:0}];
 const rec=buildRecord([mk(1,true,"L"),mk(2,true,"L"),mk(3,false,"W")]);
 assert.equal(rec.all.W,1);assert.equal(rec.all.L,0);
 assert.equal(rec.research.L,2);assert.equal(rec.rating.Lean.L,0);
});

test("record files TRAP-cut picks under the label users saw on the card",()=>{
 const mk=(ai,rating,trap,r)=>[{lg:"nba",k:"points",dir:"over",line:20.5,time:start,rating,features:{trap},first:{at:"2026-12-12T20:00:00Z",line:20.5,price:-110,prob:.55,ai,top:false}},{r,v:r==="W"?25:10}];
 const rec=buildRecord([mk(58,"Good",[{t:"x"}],"W"),mk(70,"Good",[],"L"),mk(58,"Good",[],"W")]);
 assert.equal(rec.rating.Lean.W,1);assert.equal(rec.rating.Good.L,1);assert.equal(rec.rating.Good.W,1);
 assert.equal(rec.relabeledToCardRating,1);
});
