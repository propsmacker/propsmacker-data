import test from "node:test";
import assert from "node:assert/strict";
import {pace,environment,capture,joint,evaluate} from "../scripts/evolution-environment.mjs";
const at="2026-12-04T13:00:00Z",source="2026-12-04T12:00:00Z",time="2026-12-05T00:00:00Z";
const stats=(fga=88)=>({avgFieldGoalsAttempted:fga,avgFreeThrowsAttempted:22,avgOffensiveRebounds:10,avgTurnovers:14,gamesPlayed:20,avgPoints:115});
function fixture(){
 const teams=[{eid:"99",ab:"ATL",opp:"PHI",time,ou:240,sp:12,live:false},{eid:"99",ab:"PHI",opp:"ATL",time,ou:240,sp:-12,live:false}];
 const statTeams=Object.fromEntries([...Array.from({length:20},(_,i)=>["T"+i,{own:stats()}]),["ATL",{own:stats(92)}],["PHI",{own:stats(92)}]]);
 const g=Array.from({length:10},(_,i)=>({d:new Date(Date.parse("2026-11-30T00:00:00Z")-i*864e5).toISOString(),n:{minutes:35,points:20+i%4,totalRebounds:5,assists:6}}));
 const d={league:"nba",generatedAt:source,teams,DEF:{t:Date.parse(source),teams:statTeams},TP:[{id:"1",t:{eid:"99",ab:"ATL",time},g},{id:"2",t:{eid:"99",ab:"PHI",time},g}]};
 const c={lg:"nba",model:"sim10k-v2",k:"points",pid:"1",eid:"99",team:"ATL",time,dir:"over",line:21.5,price:-110,prob:.55,fair:.5,features:{hasBook:true,bookLineMatches:true,overOdds:-110,underOdds:-110}};
 return{d,c};
}
test("pace requires actual possession inputs and adequate sample",()=>{assert.ok(Math.abs(pace(stats())-101.68)<1e-9);assert.equal(pace({}),null);assert.equal(pace({...stats(),gamesPlayed:2}),null)});
test("reciprocal teams, freshness and coherent spread required",()=>{const {d}=fixture();const e=environment(d,"99",at);assert.equal(e.scenarios.length,5);assert.ok(Math.abs(e.scenarios.reduce((s,v)=>s+v.weight,0)-1)<1e-10);assert.ok(e.expectedPace>e.leaguePace);assert.equal(e.scenarios.find(s=>s.name==="blowout").weight,.25);assert.equal(environment(d,"99","2026-12-05T01:00:00Z"),null);d.teams[1].sp=12;assert.equal(environment(d,"99",at),null)});
test("capture preserves same-game scenario weights and bounded probabilities",()=>{const {d,c}=fixture(),a=capture(c,d,at),b=capture({...c,pid:"2",team:"PHI"},d,at);assert.equal(a.reason,"eligible");assert.ok(a.probability>=0&&a.probability<=1);assert.deepEqual(a.scenarios.map(x=>x.weight),b.scenarios.map(x=>x.weight));assert.ok(joint(a,b).shared>=joint(a,b).independent-1e-10);assert.equal(joint(a,{...b,event:"100"}),null);assert.equal(capture({...c,team:"BOS"},d,at).reason,"unmatched_player")});
test("only verified first-snapshot grades enter paired report",()=>{const {c,d}=fixture();function entry(candidate){const w=capture(candidate,d,at);return{day:"2026-12-04",pick:{...candidate,first:{at,line:candidate.line,prob:candidate.prob,price:-110,overOdds:-110,underOdds:-110},evolutionEnvironment:w},result:{r:"W",v:25,at:"2026-12-05T05:00:00Z",verification:{version:1,source:"ESPN event summary + player gamelog",final:true}}}}const a=entry(c),b=entry({...c,pid:"2",team:"PHI"});const r=evaluate([a,b]);assert.equal(r.all.n,2);assert.equal(r.sharedScenarioPairs.n,1);assert.equal(r.all.status,"collecting_data");assert.equal(evaluate([{...a,result:{...a.result,verification:null}}]).all.n,0);assert.equal(evaluate([{...a,pick:{...a.pick,first:{...a.pick.first,at:"2026-12-04T13:01:00Z"}}}]).all.n,0)});

test("rare defensive markets retain factual context without a scenario probability",()=>{
 const {c,d}=fixture();
 for(const k of ["steals","blocks","stocks"]){
  const w=capture({...c,k},d,at);assert.equal(w.reason,"context_only_unsupported_market");assert.equal(w.total,240);assert.equal(w.probability,undefined);assert.equal(w.scenarios,undefined);
 }
 assert.equal(capture({...c,k:"stocks",pid:"9"},d,at).reason,"unsupported_market_unmatched_player");
 assert.equal(capture({...c,k:"stocks"},d,"2026-12-05T01:00:00Z").reason,"unsupported_market_missing_context");
});
