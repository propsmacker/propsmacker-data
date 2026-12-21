import test from "node:test";
import assert from "node:assert/strict";
import {mergeSnapshot,fromOwnGame} from "../scripts/snapshot-picks.mjs";
// Dec 15, 2026 01:26Z: Monday night's live lines (PIT-JAX) were logged for the same players' Dec 20 games.
const lines={games:[{league:"NFL",start:"2026-12-15T01:15:00.000Z",props:[["playertotals-receptions",5.5,"Meyers, Jakobi",1.9,1.9]]}]};
const c={lg:"nfl",eid:"401873132",pid:"1",k:"receptions",dir:"under",line:5.5,hrName:"Meyers, Jakobi",time:"2026-12-20T18:00Z",features:{hasBook:true}};
const at="2026-12-15T01:26:00Z";
test("a line from another game is not logged",()=>{const days={};const r=mergeSnapshot(days,[c],at,lines);assert.equal(r.rejected,1);assert.equal(r.added,0);assert.deepEqual(days,{});});
test("the player's own game line is logged",()=>{const own={...c,time:"2026-12-15T03:00Z"};assert.equal(fromOwnGame(own,lines),true);const days={};assert.equal(mergeSnapshot(days,[own],"2026-12-15T00:30:00Z",lines).added,1);});
test("a different line number for the same player is not his line",()=>{assert.equal(fromOwnGame({...c,time:"2026-12-15T01:15Z",line:6.5},lines),false);});
test("no lines file means no check (tests, outages)",()=>{assert.equal(mergeSnapshot({},[c],at).added,1);});
test("picks without a Hard Rock price are not checked",()=>{assert.equal(fromOwnGame({...c,features:{hasBook:false}},lines),true);assert.equal(fromOwnGame({...c,dir:"dd"},lines),true);});

test("a later observation records its own rating evidence without rewriting the first",()=>{
 const days={},player={...c,rating:"Strong",ai:84,features:{...c.features,hit:8,sampleSize:10,injured:false,researchOnly:true,teammateGuard:{pull:true}}};
 mergeSnapshot(days,[player],at);
 const rec=Object.values(days["2026-12-20"].picks)[0],original=structuredClone(rec.first);
 mergeSnapshot(days,[{...player,ai:68,rating:"Good",features:{...c.features,hit:6,sampleSize:10,injured:true}}],"2026-12-15T02:00:00Z");
 assert.deepEqual(rec.first,original);
 assert.equal(rec.last.researchOnly,false);assert.equal(rec.last.teammateGuard,undefined);
 assert.equal(rec.last.ratingEvidence.hit,6);assert.equal(rec.last.ratingEvidence.injured,true);
});
