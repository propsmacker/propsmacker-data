import test from "node:test";
import assert from "node:assert/strict";
import {calibration,fit,walk,measure,evaluate} from "../scripts/evolution-learning.mjs";
function fixture(days=30){const rows=[];for(let d=0;d<days;d++)for(let i=0;i<24;i++){const t=Date.UTC(2026,0,d+1);rows.push({day:new Date(t).toISOString().slice(0,10),league:"nba",market:"points",event:d+":"+Math.floor(i/4),decisionAt:t,gradedAt:t+3600000,baseline:.75,marketProb:.5,y:i%2,top:i===0,flags:{injured:i===0}})}return rows}
test("calibrated probabilities remain bounded",()=>{for(const p of [0,.1,.5,.9,1])assert.ok(calibration(p,.4,1.25)>=.01&&calibration(p,.4,1.25)<=.99)});
test("chronological paired holdout improves synthetic overconfidence but must beat market",()=>{const a=evaluate(fixture());assert.equal(a.byLeague.nba.holdout.n,384);assert.ok(a.byLeague.nba.holdout.eventWeightedBrierImprovement>0);assert.equal(a.byLeague.nba.holdout.status,"not_qualified");assert.ok(a.byLeague.nba.holdout.dayBlockBootstrap95.lower>0);assert.equal(a.flagDiagnostics.injured.n,30)});
test("exclude late grades and insufficient history",()=>{assert.equal(walk(fixture(13)).length,0);assert.equal(walk(fixture().map(r=>({...r,gradedAt:Date.UTC(2027,0,1)}))).length,0);assert.equal(measure([]).status,"collecting_data")});
test("fit uses each game rather than each candidate as equal weight",()=>{const base=[{league:"nba",event:"a",baseline:.7,y:0},{league:"nba",event:"b",baseline:.7,y:1}];assert.deepEqual(fit(base),fit([...base,...Array(50).fill(base[0])]))});
test("review gates require enough holdout days and games",()=>{const a=fixture().map(r=>({...r,challenger:.5,marketProb:.75}));assert.equal(measure(a.slice(0,240)).status,"collecting_data");assert.equal(measure(a).status,"manual_review_candidate")});
