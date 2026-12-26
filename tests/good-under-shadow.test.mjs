// Quiet tracking: the 7-of-10 trial rule for NBA Good unders (Dec 26, 2026).
import test from "node:test";
import assert from "node:assert/strict";
import {verdict,tally,build} from "../scripts/good-under-shadow.mjs";
import {verifiedResult} from "../scripts/grade-picks.mjs";

const pick=(o={})=>({lg:"nba",dir:"under",features:{hit:6,sampleSize:10,...o.features},first:{line:20.5,price:-110,ai:70,rating:"Good",...o.first},...o.top});
const res=r=>({r,v:15,verification:{version:1,source:"ESPN event summary + player gamelog",final:true,status:"STATUS_FINAL",participation:"boxscore_active",verifiedAt:"2026-12-27T10:00:00Z"}});

test("only NBA Good unders are touched, and 7 of 10 is the cut",()=>{
  assert.equal(verdict(pick()),"dropped");
  assert.equal(verdict(pick({features:{hit:7}})),"kept");
  assert.equal(verdict(pick({features:{hit:6,sampleSize:8}})),"kept"); // 75%
  assert.equal(verdict(pick({top:{dir:"over"}})),null);
  assert.equal(verdict(pick({top:{lg:"nhl"}})),null);
  assert.equal(verdict(pick({first:{ai:85,rating:"Strong"}})),null);
  assert.equal(verdict(pick({features:{researchOnly:true}})),null);
});
test("records split kept from dropped, and untracked days stay in background",()=>{
  assert.ok(verifiedResult(res("W")));
  const pairs=[["2026-12-26",pick(),res("L")],["2026-12-26",pick({features:{hit:8}}),res("W")],["2026-12-26",pick({top:{dir:"over"}}),res("W")],["2026-12-20",pick(),res("W")]];
  const t=tally(pairs.slice(0,3));
  assert.deepEqual([t.goodUndersDropped.lost,t.goodUndersKept.won,t.goodTierNow.won,t.goodTierNow.lost,t.goodTierWithRule.won,t.goodTierWithRule.lost],[1,1,2,1,2,0]);
  const b=build(pairs,"2026-12-27T12:00:00Z");
  assert.equal(b.tracked.goodUndersDropped.won,0);assert.equal(b.background["Dec 15-25"].goodUndersDropped.won,1);
  assert.deepEqual(Object.keys(b.byDay),["2026-12-26"]);
});
