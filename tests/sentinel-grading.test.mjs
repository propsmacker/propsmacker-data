import test from "node:test";
import assert from "node:assert/strict";
import {gradeDay,parseEventEvidence,verifiedResult} from "../scripts/grade-picks.mjs";
const now=Date.parse("2026-12-04T12:00:00Z"),p={lg:"nba",pid:"1",eid:"2",time:"2026-12-04T00:00:00Z",k:"points",line:10.5,dir:"over"},log={picks:{a:p}};
const payload=(status={completed:true,state:"post",name:"STATUS_FINAL"},row={athlete:{id:"1"},didNotPlay:false,stats:["12"]})=>({header:{id:"2",competitions:[{id:"2",status:{type:status}}]},boxscore:{players:[{statistics:[{athletes:[row]}]}]}});
const evidence=parseEventEvidence(payload(),"2"),final=async()=>evidence,stats=async()=>({"2":{points:12}});
test("explicit final status and matching event id required",()=>{assert.equal(evidence.final,true);assert.equal(parseEventEvidence(payload({completed:false,state:"in",name:"STATUS_IN_PROGRESS"}),"2").final,false);assert.equal(parseEventEvidence(payload({completed:true,state:"post",name:"STATUS_CANCELED"}),"2").final,false);assert.equal(parseEventEvidence(payload(),"3"),null)});
test("never grade in-progress or unverifiable games",async()=>{const data={results:{}};await gradeDay(log,data,stats,now,async()=>({...evidence,final:false}));assert.equal(data.results.a,undefined);await gradeDay(log,data,stats,now,async()=>null);assert.equal(data.results.a,undefined)});
test("verified grade requires active participation and valid stats",async()=>{const data={results:{}};await gradeDay(log,data,stats,now,final);assert.equal(data.results.a.r,"W");assert.equal(verifiedResult(data.results.a),true);const noStats={results:{}};await gradeDay(log,noStats,async()=>({}),now,final);assert.equal(noStats.results.a,undefined)});
test("only explicit DNP is void; missing player is pending",async()=>{const data={results:{}};await gradeDay(log,data,stats,now,async()=>({...evidence,active:[],dnp:[]}));assert.equal(data.results.a,undefined);await gradeDay(log,data,stats,now,async()=>({...evidence,active:[],dnp:["1"]}));assert.equal(data.results.a.r,"V")});
test("unverified history quarantined and corrected grades retain audit trail",async()=>{const data={results:{a:{r:"L",v:8,at:"2026-12-04T06:00:00Z"}}};await gradeDay(log,data,stats,now,final);assert.equal(data.results.a.r,"W");assert.equal(data.quarantined.a[0].reason,"legacy_unverified");const t=data.results.a.at;await gradeDay(log,data,stats,now+3600000,final);assert.equal(data.results.a.at,t);await gradeDay(log,data,async()=>({"2":{points:8}}),now+7200000,final);assert.equal(data.results.a.r,"L");assert.equal(data.quarantined.a[1].reason,"stat_correction");assert.notEqual(data.results.a.at,t)});
test("incomplete composite stays pending",async()=>{const data={results:{}};await gradeDay({picks:{a:{...p,k:"pra"}}},data,stats,now,final);assert.equal(data.results.a,undefined)});


test("pending audit distinguishes missing evidence without manufacturing a grade",async()=>{
 const cases=[
  [async()=>null,stats,"event_evidence_unavailable"],
  [async()=>({...evidence,final:false}),stats,"event_not_final"],
  [async()=>({...evidence,active:[],dnp:[]}),stats,"participation_unverified"],
  [final,async()=>{throw Error("fetch failed")},"gamelog_fetch_failed"],
  [final,async()=>({}),"event_missing_from_gamelog"],
  [final,async()=>({"2":{}}),"missing_or_incomplete_market_stats"]
 ];
 for(const [fetchEvent,fetchLog,reason] of cases){
  const data={results:{}},a=await gradeDay({picks:{a:{...p,first:{line:p.line,top:true}}}},data,fetchLog,now,fetchEvent);
  assert.equal(data.results.a,undefined);assert.equal(a.unresolved.length,1);assert.equal(a.unresolved[0].reason,reason);assert.equal(a.unresolved[0].featured,true);
 }
 const data={results:{}},a=await gradeDay(log,data,stats,now,async()=>({...evidence,active:[],dnp:["1"]}));
 assert.equal(data.results.a.r,"V");assert.equal(a.unresolved.length,0);
});


test("reviewed official inactive evidence is exact event/player scoped and never overrides active participation",async()=>{
 const q={...p,n:"Example Player",team:"POR",opp:"MEM"},entry={league:"nba",event:"2",player:"1",name:q.n,team:q.team,opp:q.opp,time:q.time,status:"inactive",url:"https://www.nba.com/game/example/box-score"},registry={version:1,reviewedDate:"2026-12-04",records:[entry]};
 const absent=async()=>({...evidence,active:[],dnp:[]}),data={results:{}};
 await gradeDay({picks:{a:q}},data,stats,now,absent,registry);
 assert.equal(data.results.a.r,"V");assert.equal(verifiedResult(data.results.a),true);assert.equal(data.results.a.verification.evidence.url,entry.url);
 for(const bad of [{...entry,event:"3"},{...entry,team:"NY"},{...entry,time:"2026-12-03T00:00:00Z"},{...entry,url:"https://example.com/"},{...entry,status:"questionable"}]){
  const missing={results:{}};await gradeDay({picks:{a:q}},missing,stats,now,absent,{...registry,records:[bad]});assert.equal(missing.results.a,undefined);
 }
 const dup={results:{}};await gradeDay({picks:{a:q}},dup,stats,now,absent,{...registry,records:[entry,entry]});assert.equal(dup.results.a,undefined);
 const notFinal={results:{}};await gradeDay({picks:{a:q}},notFinal,stats,now,async()=>({...evidence,final:false,active:[],dnp:[]}),registry);assert.equal(notFinal.results.a,undefined);
 await gradeDay({picks:{a:q}},data,stats,now+3600000,final,registry);assert.equal(data.results.a.r,"W");assert.equal(data.quarantined.a[0].reason,"participation_evidence_conflict");
});

test("official NBA injury PDF resolves six matching inactive props without changing W/L",async()=>{
 const q={lg:"nba",pid:"4871145",eid:"401937105",n:"Josh Giddey",team:"CHI",opp:"BKN",time:"2026-12-08T01:00Z",line:12.5,dir:"under"};
 const entry={league:q.lg,event:q.eid,player:q.pid,name:q.n,team:q.team,opp:q.opp,time:q.time,status:"inactive",url:"https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-07_08_30PM.pdf#page=2"};
 const registry={version:1,reviewedDate:"2026-12-08",records:[entry]}, at=Date.parse("2026-12-08T10:30:00Z");
 const picks=Object.fromEntries(["points","pr","pa","pra","assists","totalRebounds"].map(k=>[k,{...q,k}]));
 const data={results:{}}, absent=async()=>({final:true,status:"STATUS_FINAL",active:[],dnp:[]});
 const result=await gradeDay({picks},data,async()=>({}),at,absent,registry);
 assert.equal(result.unresolved.length,0);assert.equal(result.health.reviewedInactive,6);
 assert.equal(Object.keys(data.results).length,6);assert.ok(Object.values(data.results).every(x=>x.r==="V"&&verifiedResult(x)));
});

test("placeholder statistics alone never establish participation",()=>{
 for(const value of ["DNP","N/A","-"," ","--","Did Not Play"]){
  const e=parseEventEvidence(payload(undefined,{athlete:{id:"1"},stats:[value]}),"2");
  assert.deepEqual(e.active,[]);assert.deepEqual(e.dnp,[]);
 }
 assert.deepEqual(parseEventEvidence(payload(undefined,{athlete:{id:"1"},stats:["0"]}),"2").active,["1"]);
});
test("contradictory boxscore participation quarantines prior grades and blocks new grades",async()=>{
 const j=payload();j.boxscore.players[0].statistics.push({athletes:[{athlete:{id:"1"},didNotPlay:true}]});
 const conflict=parseEventEvidence(j,"2");
 assert.deepEqual(conflict.conflicts,["1"]);assert.deepEqual(conflict.active,[]);assert.deepEqual(conflict.dnp,[]);
 const data={results:{}};await gradeDay(log,data,stats,now,final);
 const report=await gradeDay(log,data,stats,now+3600000,async()=>conflict);
 assert.equal(data.results.a,undefined);assert.equal(data.quarantined.a[0].reason,"participation_evidence_conflict");
 assert.equal(report.unresolved[0].reason,"participation_evidence_conflict");
 const fresh={results:{}};await gradeDay(log,fresh,stats,now,async()=>conflict);assert.equal(fresh.results.a,undefined);
});
