import test from "node:test";
import assert from "node:assert/strict";
import {captureUnified,evaluateUnified} from "../scripts/unified-intelligence.mjs";
import {mergeSnapshot} from "../scripts/snapshot-picks.mjs";
const at="2026-12-07T20:00:00Z",src="2026-12-07T19:00:00Z",time="2026-12-08T00:00:00Z";
const fixture=()=>{
 const c={lg:"nba",model:"sim10k-v2",pid:"1",eid:"99",team:"T",time,k:"points",dir:"over",line:15.5,price:-110,prob:.55,fair:.5,features:{hasBook:true,bookLineMatches:true,overOdds:-110,underOdds:-110},evolutionRole:{version:1,capturedAt:at,sourceAt:src,line:15.5,side:"over",rawProbability:.6},evolutionEnvironment:{version:1,capturedAt:at,sourceAt:src,line:15.5,side:"over",event:"99",reason:"eligible",probability:.55}};
 const g=Array.from({length:10},(_,i)=>({eid:String(100+i),d:new Date(Date.UTC(2026,11,6-i)).toISOString(),n:{points:i%2===0?20:10}}));
 return {c,d:{league:"nba",generatedAt:src,TP:[{id:"1",t:{id:"2",eid:"99",ab:"T",time,live:false},g}]}};
};
test("Unified uses one market prior and captures three raw signals, without modifying live grade",()=>{
 const {c,d}=fixture(),w=captureUnified(c,d,null,at);assert.equal(w.reason,"eligible");assert.equal(w.mode,"shadow_only");
 assert.ok(Math.abs(w.probability-(.5*.5+.125*w.signals.trend+.25*.6+.125*.6))<.000002);
 assert.equal(c.prob,.55);assert.equal(w.share.usedInProbability,undefined);
 const days={};mergeSnapshot(days,[{...c,unifiedShadow:w}],at);const p=Object.values(Object.values(days)[0].picks)[0];
 mergeSnapshot(days,[{...c,unifiedShadow:{reason:"later"}}],"2026-12-07T21:00:00Z");assert.equal(p.unifiedShadow.probability,w.probability);assert.equal(p.first.prob,.55);
});
test("Missing and conflicting evidence is quarantined, not filled with neutral probabilities",()=>{
 const {c,d}=fixture();assert.equal(captureUnified({...c,evolutionEnvironment:null},d,null,at).reason,"missing_game_environment");
 assert.equal(captureUnified({...c,evolutionRole:{...c.evolutionRole,rawProbability:.2},evolutionEnvironment:{...c.evolutionEnvironment,probability:.65}},d,null,at).reason,"conflicting_signals");
 assert.equal(captureUnified(c,{...d,generatedAt:"2026-12-07T10:00Z"},null,at).reason,"stale_or_missing_source");
 assert.equal(captureUnified(c,{...d,TP:[...d.TP,...d.TP]},null,at).reason,"unverified_fixture");
});
test("NFL final-margin proxy requires matched historical team events and current reciprocal spread",()=>{
 const {c,d}=fixture();c.lg="nfl";c.k="rushingYards";c.gridironShadow={...c.evolutionRole,raw:.6};d.league="nfl";d.TP[0].g.forEach(g=>g.n.rushingYards=g.n.points);
 d.teams=[{id:"2",eid:"99",ab:"T",opp:"U",time,live:false,sp:-3},{id:"3",eid:"99",ab:"U",opp:"T",time,live:false,sp:3}];
 d.gameHistory={"2":{generatedAt:src,games:d.TP[0].g.map(g=>({eid:g.eid,d:g.d,verifiedFinal:true,for:24,against:21}))}};
 assert.equal(captureUnified(c,d,null,at).reason,"eligible");
 delete d.gameHistory;assert.equal(captureUnified(c,d,null,at).reason,"missing_game_environment");
});
test("Unverified grading cannot enter prospective accuracy evaluation",()=>{
 const {c,d}=fixture(),w=captureUnified(c,d,null,at);
 const report=evaluateUnified([{pick:{...c,unifiedShadow:w,first:{at,line:c.line,price:c.price,overOdds:-110,underOdds:-110,prob:c.prob}},result:{r:"W",v:20,at:"2026-12-08T05:00Z"},day:"2026-12-07"}]);assert.equal(report.byLeague.nba.n,0);
});

test("NFL missing event IDs require exact unique schedule matches including opponent and venue",()=>{
 const {c,d}=fixture();c.lg="nfl";c.k="rushingYards";c.gridironShadow={...c.evolutionRole,raw:.6};d.league="nfl";
 d.teams=[{id:"2",eid:"99",ab:"T",opp:"U",time,live:false,sp:-3},{id:"3",eid:"99",ab:"U",opp:"T",time,live:false,sp:3}];
 d.gameHistory={"2":{generatedAt:src,games:d.TP[0].g.map(g=>({eid:g.eid,d:g.d,o:"U",ha:"home",verifiedFinal:true,for:24,against:21}))}};
 d.TP[0].g.forEach(g=>{g.n.rushingYards=g.n.points;g.o="U";g.h="h";delete g.eid;});
 assert.equal(captureUnified(c,d,null,at).reason,"eligible");
 d.TP[0].g[0].o="WRONG";assert.equal(captureUnified(c,d,null,at).reason,"invalid_history");
 d.TP[0].g[0].o="U";d.gameHistory["2"].games.push({...d.gameHistory["2"].games[0],eid:"999"});
 assert.equal(captureUnified(c,d,null,at).reason,"invalid_history");
});
