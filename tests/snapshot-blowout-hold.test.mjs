// Blowout hold (Dec 21, 2026): every snapshot keeps the hold so its picks can be tracked and earn their way back.
import test from "node:test";
import assert from "node:assert/strict";
import {mergeSnapshot} from "../scripts/snapshot-picks.mjs";

const pick = extra => ({lg:"nba",eid:"401910161",pid:"5142620",k:"ra",dir:"over",time:"2026-12-22T00:00Z",line:9.5,price:-140,ai:64,rating:"Lean",
  features:{overOdds:-140,underOdds:105,...extra}});

test("a held pick logs the hold on first and last",()=>{
  const days={},hold={policy:"blowout-hold-v1",spread:11.5,dropped:true};
  mergeSnapshot(days,[pick({blowoutHold:hold})],"2026-12-21T20:30:00Z");
  const rec=days["2026-12-21"].picks["nba|401910161|5142620|ra|over"];
  assert.deepEqual(rec.first.blowoutHold,hold);assert.deepEqual(rec.last.blowoutHold,hold);
});
test("picks without a hold carry no extra field",()=>{
  const days={};
  mergeSnapshot(days,[pick({blowoutHold:null})],"2026-12-21T20:30:00Z");
  assert.equal("blowoutHold" in days["2026-12-21"].picks["nba|401910161|5142620|ra|over"].last,false);
});
