import test from "node:test";
import assert from "node:assert/strict";
import {audit} from "../scripts/unify-context.mjs";
const at="2026-12-06T18:00:00Z",time="2026-12-06T21:00:00Z";
test("fresh exact NFL context only",()=>{
 const c={lg:"nfl",eid:"1",pid:"2",team:"ATL",time};
 const ctx={updated:at,players:{"1|2":{team:"ATL",kickoff:time,role:1}}};
 assert.equal(audit([c],ctx,at).availability.nfl_context_matched,1);
 assert.equal(c.unifyNFLContext.role,1);
 const bad={...c,team:"NYG"};delete bad.unifyNFLContext;
 assert.equal(audit([bad],ctx,at).availability.nfl_context_missing,1);
 assert.equal(bad.unifyNFLContext,undefined);
 assert.equal(audit([c],{...ctx,updated:"2026-12-05T18:00:00Z"},at).availability.nfl_context_missing,1);
});
test("same-game diagnostics exclude started games and same players",()=>{
 const a={lg:"nba",eid:"1",pid:"2",time,top:true,evolutionEnvironment:{reason:"eligible",sourceAt:at,capturedAt:at}};
 const r=audit([a,{...a,pid:"3"},{...a,time:at}],null,at);
 assert.equal(r.correlation.sameGamePairs,1);assert.equal(r.correlation.sharedScenarioPairs,1);
 assert.equal(r.leagues.nba.candidates,2);
});

test("historical workload can cover a missing secondary match but never fabricate snap evidence",()=>{
 const c={lg:"nfl",eid:"1",pid:"2",team:"ATL",time,dir:"over",k:"passingYards"};
 const d={league:"nfl",generatedAt:at,TP:[{id:"2",t:{eid:"1",ab:"ATL",time,live:false},g:Array.from({length:8},(_,i)=>({d:new Date(Date.parse(at)-(i+1)*864e5).toISOString(),n:{passingAttempts:20+i}}))}]};
 let r=audit([c],null,at,{nfl:d});
 assert.equal(r.availability.nfl_context_missing,1);assert.equal(r.availability.nfl_workload_captured,1);assert.equal(r.availability.nfl_workload_only,1);
 assert.equal(c.unifyNFLContext.secondaryStatus,"unverified");assert.equal(c.unifyNFLContext.role,null);assert.equal(c.unifyNFLContext.workload.source,"ESPN");
 const ctx={updated:at,players:{"1|2":{team:"ATL",kickoff:time,role:1}}};
 r=audit([c],ctx,at,{nfl:d});assert.equal(r.availability.nfl_context_matched,1);assert.equal(c.unifyNFLContext.role,1);assert.equal(c.unifyNFLContext.workload.metric,"passingAttempts");
 d.TP[0].t.time="2026-12-13T18:00:00Z";r=audit([c],null,at,{nfl:d});assert.equal(r.availability.nfl_no_usage_evidence,1);assert.equal(c.unifyNFLContext,undefined);
 d.TP[0].t.time=time;d.generatedAt="2026-12-06T11:00:00Z";r=audit([c],null,at,{nfl:d});assert.equal(r.availability.nfl_workload_missing,1);
});
