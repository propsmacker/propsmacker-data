import test from "node:test";
import assert from "node:assert/strict";
import {asOf,inputsFor,summarize,liveChecks,oneStrong} from "../scripts/sim-replay.mjs";

test("uses the last player-data snapshot at or before the pick was first logged",()=>{
 const list=[{h:"a",t:100},{h:"b",t:200},{h:"c",t:300}];
 assert.equal(asOf(list,250).h,"b");assert.equal(asOf(list,300).h,"c");assert.equal(asOf(list,50),null);
});

test("rebuilds the simulator inputs the way the site does, with no games from after tip-off",()=>{
 const p={lg:"nba",k:"points",dir:"under",time:"2026-12-13T00:00:00Z",line:20.5,
  first:{line:20.5,overOdds:-110,underOdds:-110},features:{contextAdjustment:3.24,injured:false,trendValues:[18,22,25],trap:[],hasBook:true,weatherRisk:"none"}};
 const player={id:"7",n:"Test",g:[{d:"2026-12-13T00:00:00Z",n:{points:40,minutes:36}},{d:"2026-12-11T00:00:00Z",n:{points:18,minutes:30}},{d:"2026-12-09T00:00:00Z",n:{points:22,minutes:33}}]};
 const i=inputsFor(p,player);
 assert.deepEqual(i.sim.games,[{v:18,m:30},{v:22,m:33}]); // tonight's own game excluded
 assert.equal(i.sim.contextAdjustment,-3.2);               // under flips the context sign, like simFor
 assert.equal(i.sim.seed,"nba|7|points");assert.equal(i.sim.maxMinutes,48);
 assert.equal(i.grade.side,"under");assert.equal(i.grade.sampleSize,3);assert.equal(i.grade.trap,false);
 const nfl=inputsFor({...p,lg:"nfl"},{...player,g:[{d:"2026-12-09T00:00:00Z",n:{points:5,snaps:41}}]});
 assert.deepEqual(nfl.sim.games,[{v:5,m:41}]);assert.equal(nfl.sim.maxMinutes,100);
});

test("scores probability accuracy, raw calibration and tier hit rates",()=>{
 const g=(rating,prob,simProb)=>({rating,prob,simProb});
 const s=summarize([{win:1,fair:.5,grade:g("Strong",.6,.7)},{win:0,fair:.5,grade:g("Lean",.52,.55)},{win:1,fair:.5,grade:g("Lean",.52,.55)},{win:1,fair:null,grade:g("Good",.6,.6)}]);
 assert.equal(s.n,3);assert.equal(s.tiers.Strong.hitRate,1);assert.equal(s.tiers.Lean.hitRate,.5);assert.equal(s.tiers.Good.hitRate,null);
 assert.ok(Math.abs(s.marketLogLoss-Math.log(2))<1e-9);
 assert.equal(s.calibration["0.55"].n,2);assert.equal(s.calibration["0.55"].hit,.5);
});

test("applies the live site's checks in order after the simulator",()=>{
 const g={ai:85,rating:"Strong",edge:.06,prob:.58},p=(first={},trap=[])=>({first,features:{trap}});
 const ai=(...a)=>liveChecks(...a).ai;
 assert.equal(ai(p(),g),85);assert.equal(ai(p({},["easy"]),g),77);assert.equal(ai(p({},["easy","move"]),g),70);
 assert.equal(ai(p({marketMove:{dir:"against"}}),g),79);assert.equal(ai(p({marketMove:{dir:"against"},positionDefense:{fav:-.1}}),g),64);
 assert.equal(liveChecks(p({blowoutHold:{spread:-14}}),g).rating,"Lean");
 assert.equal(liveChecks(p({teammateGuard:{pull:true}}),g).pulled,true);
 // Teammate out: both grades have to agree, and nothing reaches Strong.
 const settle=(a,n)=>({ai:a>=65&&n.ai>=65?Math.min(a,n.ai,79):Math.min(n.ai,64)});
 assert.equal(ai(p(),g,{...g,ai:90},settle),79);assert.equal(ai(p(),g,{...g,ai:50},settle),50);
 assert.equal(ai(p({blowoutHold:{spread:-14}}),{...g,ai:40},{...g,ai:90},settle),40); // a hold can't be lifted by the regrade
});

test("one Strong per player per game",()=>{
 const x=(group,ai)=>({group,final:{ai,rating:"Strong"}});
 const rows=oneStrong([x("a",82),x("a",90),x("b",81)]);
 assert.deepEqual(rows.map(r=>r.final.rating),["Good","Strong","Strong"]);
});
