import test from "node:test";
import assert from "node:assert/strict";
import {comparablePrice,verifyEntry,score,evaluate} from "../scripts/project-65.mjs";
function entry(i=1,{y=1,price=-110,top=true}={}){
 const at="2026-12-04T12:00:00Z",time="2026-12-04T20:00:00Z",end="2026-12-05T01:00:00Z",o=price,u=-110,imp=a=>a<0?-a/(-a+100):100/(a+100),fair=imp(o)/(imp(o)+imp(u));
 return{day:"2026-12-04",pick:{model:"sim10k-v2",lg:"nba",eid:"e"+i,pid:"p"+i,k:"points",dir:"over",line:20,time,prob:.6,fair,features:{hasBook:true,bookLineMatches:true},first:{at,line:20,price,overOdds:o,underOdds:u,prob:.6,top}},result:{v:y===null?20:y?21:19,r:y===null?"P":y?"W":"L",at:end,verification:{version:1,source:"ESPN event summary + player gamelog",final:true,participation:"boxscore_active",verifiedAt:end}}};
}
test("fixed standard-price band",()=>{for(const p of [-130,-110,100,130])assert.equal(comparablePrice(p),true);for(const p of [-131,131,0,99,NaN,"-110"])assert.equal(comparablePrice(p),false)});
test("only first snapshot top, matched, final verified records",()=>{const e=entry();assert.equal(verifyEntry(e.pick,e.result,e.day).row.y,1);assert.equal(verifyEntry({...e.pick,first:{...e.pick.first,top:false},everTop:true},e.result,e.day).reason,"not_first_snapshot_top");assert.equal(verifyEntry(e.pick,{...e.result,verification:null},e.day).reason,"unverified_final");assert.equal(verifyEntry(e.pick,null,e.day).reason,"pending");assert.equal(verifyEntry(e.pick,{...e.result,r:"L"},e.day).reason,"invalid_market_or_grade")});
test("pushes excluded from win rate but count as zero unit return",()=>{const r=evaluate([entry(1),entry(2,{y:0}),entry(3,{y:null})]);assert.equal(r.all.decisions,2);assert.equal(r.all.pushes,1);assert.equal(r.all.hitRate,.5);assert.equal(r.all.status,"collecting_data");assert.ok(r.all.hypotheticalUnitROI<0)});
test("duplicate market group quarantined, never choose winners",()=>{const r=evaluate([entry(1),entry(1,{y:0}),entry(2)]);assert.equal(r.excluded.duplicate_or_conflicting_market,2);assert.equal(r.all.decisions,1)});
test("a perfect but tiny sample cannot qualify",()=>{const r=evaluate(Array.from({length:20},(_,i)=>entry(i)));assert.equal(r.all.hitRate,1);assert.equal(r.all.status,"collecting_data");assert.equal(r.byLeague.nba.status,"collecting_data")});
test("holdout scale and confidence required; observed target is not automatic approval",()=>{const rows=Array.from({length:1200},(_,i)=>({league:"nba",event:"e"+i,day:new Date(Date.UTC(2026,0,1+Math.floor(i/40))).toISOString().slice(0,10),y:i%40<26?1:0,price:.5238095,baseline:.65,marketProb:.5}));const r=score(rows);assert.equal(r.hitRate,.65);assert.equal(r.status,"manual_review_candidate");const low=score(rows.map((r,i)=>({...r,y:i%40<24?1:0})));assert.equal(low.status,"below_target");const bad=score(rows.map(r=>({...r,baseline:.99})));assert.equal(bad.status,"target_observed_not_validated")});

import {pairedAudit,trendProxy,FREEZE} from "../scripts/paired-trend-simulator.mjs";
test("paired comparison uses matched first features",()=>{
 const e=entry(1);Object.assign(e.pick.features,{line:20,hit:7,sampleSize:10});assert.equal(trendProxy(e.pick),8/12);
 const r=pairedAudit([e]);assert.equal(r.retrospective.all.decisions,1);assert.equal(r.prospective.all.decisions,0);assert.equal(r.review,"collecting_data");assert.equal(r.retrospective.all.models.trend.brier,.111111);assert.equal(r.retrospective.all.models.simulator.brier,.16);
 e.pick.features.line=21;assert.equal(pairedAudit([e]).excluded.missing_matched_trend_features,1);
});
test("paired comparison excludes duplicates and voids, separates pushes",()=>{
 const a=entry(1),b=entry(2,{y:null}),c=entry(3);for(const e of [a,b,c])Object.assign(e.pick.features,{line:20,hit:7,sampleSize:10});c.result.verification=null;
 const r=pairedAudit([a,a,b,c]);assert.equal(r.excluded.duplicate_or_conflicting_market,2);assert.equal(r.excluded.unverified_final,1);assert.equal(r.retrospective.all.decisions,0);assert.equal(r.retrospective.all.pushes,1);
});
test("prospective cutoff uses first observation",()=>{
 const e=entry(1);Object.assign(e.pick.features,{line:20,hit:7,sampleSize:10});e.day="2026-12-08";e.pick.first.at=FREEZE;e.pick.time="2026-12-08T20:00:00Z";e.result.at=e.result.verification.verifiedAt="2026-12-09T01:00:00Z";
 const r=pairedAudit([e]);assert.equal(r.prospective.all.decisions,1);assert.equal(r.retrospective.all.decisions,0);assert.equal(r.review,"collecting_data");
});
