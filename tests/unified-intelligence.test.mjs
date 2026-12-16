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

import {auditUnified,unifiedWatchdog} from "../scripts/watchdog-unified.mjs";
test("Watchdog fault injection detects corrupted unified forecasts and preserves the clean control",()=>{
 const {c,d}=fixture(),w=captureUnified(c,d,null,at);
 const days={};mergeSnapshot(days,[{...c,unifiedShadow:w}],at);const p=Object.values(Object.values(days)[0].picks)[0];
 assert.deepEqual(auditUnified(p),{status:"ok",faults:[]});
 const cases=[
 ["invalid_shadow_identity",x=>x.mode="production"],
 ["first_snapshot_mismatch",x=>x.capturedAt="2026-12-07T21:00:00Z"],
 ["candidate_identity_mismatch",x=>x.player="999"],
 ["candidate_identity_mismatch",x=>x.event="999"],
 ["candidate_identity_mismatch",x=>x.team="OTHER"],
 ["stale_or_future_evidence",x=>x.sourceAt="2026-12-07T21:00:00Z"],
 ["stale_or_future_evidence",x=>x.sourceAt="2026-12-07T12:00:00Z"],
 ["market_identity_mismatch",x=>x.line=20.5],
 ["market_prior_mismatch",x=>x.market=.8],
 ["invalid_weights",x=>x.weights.market=.9],
 ["invalid_signal",x=>delete x.signals.environment],
 ["conflicting_signals",x=>{x.signals.trend=.2;x.signals.environment=.8}],
 ["probability_reconciliation_failed",x=>x.probability=.99],
 ["invalid_sample",x=>x.n=2],
 ["invalid_environment_method",x=>x.contextMethod="invented"],
 ["unapproved_share_adjustment",x=>x.share.usedInProbability=true],
 ["availability_mismatch",x=>x.availability="confirmed"],
 ["probability_on_excluded_forecast",x=>x.reason="conflicting_signals"]
 ];
 const records=[p];for(const [expected,inject] of cases){const bad=structuredClone(p);inject(bad.unifiedShadow);const a=auditUnified(bad);assert.equal(a.status,"error",expected);assert.ok(a.faults.includes(expected),expected+": "+a.faults.join(","));records.push(bad);}
 const report=unifiedWatchdog(records);assert.equal(report.invalid,cases.length);assert.equal(report.eligible,1);assert.equal(report.checked,19);
 assert.equal(p.first.prob,.55);assert.equal(p.unifiedShadow.probability,w.probability);
});
test("Watchdog quarantines corrupt archived predictions before accuracy evaluation",()=>{
 const {c,d}=fixture(),w=captureUnified(c,d,null,at),days={};
 mergeSnapshot(days,[{...c,unifiedShadow:w}],at);const p=Object.values(Object.values(days)[0].picks)[0];
 const result={r:"W",v:20,at:"2026-12-08T05:00Z",verification:{version:1,final:true,participation:"boxscore_active",source:"ESPN event summary + player gamelog",verifiedAt:"2026-12-08T05:00Z"}};
 const evalOne=pick=>evaluateUnified([{pick,result,day:"2026-12-07"}]).byLeague.nba.n;
 assert.equal(evalOne(p),1);const bad=structuredClone(p);bad.unifiedShadow.probability=.99;assert.equal(evalOne(bad),0);
});

test("every snapshot keeps the label and the market re-check so posted and at-tip ratings can both be graded",()=>{
 const days={},c0={lg:"nba",eid:"1",pid:"2",k:"points",dir:"over",time:"2099-01-01T00:00:00Z",line:20.5,price:-110,ai:85,prob:.6,edge:.04,top:true,rating:"Strong",features:{overOdds:-110,underOdds:-110,marketMove:null}};
 mergeSnapshot(days,[c0],"2098-12-31T15:00:00Z");
 mergeSnapshot(days,[{...c0,ai:79,top:false,rating:"Good",features:{overOdds:105,underOdds:-125,marketMove:{policy:"market-recheck-v1",kind:"price",dir:"against",dropped:true}}}],"2098-12-31T23:00:00Z");
 const p=Object.values(Object.values(days)[0].picks)[0];
 assert.equal(p.first.rating,"Strong");assert.equal(p.first.marketMove,null);
 assert.equal(p.last.rating,"Good");assert.equal(p.last.marketMove.dropped,true);assert.equal(p.last.top,false);
});
