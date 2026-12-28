// Quiet tracking: the regrade can't lower a pick it likes more (Dec 28, 2026).
import test from "node:test";
import assert from "node:assert/strict";
import {verdict,tally,build} from "../scripts/regrade-helps-shadow.mjs";

const ai={Lean:50,Good:70,Strong:85};
const pick=(now,old,prob,oldProb,o={})=>({lg:"nba",dir:"under",pid:"1",features:{...o.features},first:{line:20.5,price:-110,ai:ai[now],rating:now,prob,edge:.05,teammateRegrade:{oldRating:old,oldProb},...o.first},...o.top});
const res=r=>({r,v:15,verification:{version:1,source:"ESPN event summary + player gamelog",final:true,status:"STATUS_FINAL",participation:"boxscore_active",verifiedAt:"2026-12-29T10:00:00Z"}});

test("a lowered pick gets its rating back only when the regrade likes it at least as much",()=>{
  assert.deepEqual(verdict(pick("Lean","Strong",.6,.56)),{group:"restoredFromLean",now:"Lean",trial:"Strong"});
  assert.deepEqual(verdict(pick("Good","Strong",.6,.56)),{group:"restoredToStrong",now:"Good",trial:"Strong"});
  assert.deepEqual(verdict(pick("Lean","Good",.53,.56)),{group:"stillLowered",now:"Lean",trial:"Lean"});
});
test("picks that weren't lowered, pulled or held picks, and other leagues are left alone",()=>{
  assert.equal(verdict(pick("Good","Good",.6,.56)),null);assert.equal(verdict(pick("Good","Lean",.6,.5)),null);
  assert.equal(verdict(pick("Lean","Good",.6,.56,{first:{teammateGuard:{pull:true}}})),null);
  assert.equal(verdict(pick("Lean","Good",.6,.56,{features:{researchOnly:true}})),null);
  assert.equal(verdict(pick("Lean","Good",.6,.56,{top:{lg:"nfl"}})),null);
  assert.equal(verdict(pick("Lean","Good",.6,.56,{first:{teammateRegrade:null}})),null);
});
test("totals move restored picks up a tier and keep earlier days in background",()=>{
  const pairs=[["2026-12-28",pick("Lean","Strong",.6,.56),res("W")],["2026-12-28",pick("Good","Strong",.6,.55),res("W")],["2026-12-28",pick("Lean","Good",.5,.56),res("L")],["2026-12-26",pick("Lean","Good",.6,.56),res("L")]];
  const t=tally(pairs.slice(0,3));
  assert.deepEqual([t.strongNow.won,t.strongTrial.won,t.goodNow.won,t.goodTrial.won,t.stillLowered.lost],[0,2,1,0,1]);
  const b=build(pairs,"2026-12-29T12:00:00Z");
  assert.equal(b.background["Dec 22-27"].restoredFromLean.lost,1);assert.equal(b.review.soFar,2);
  assert.equal(b.trackedRestoredOnePerPlayer.won,1);
  assert.equal(tally([["2026-12-28",pick("Lean","Strong",.6,.56),{r:"W"}]]).restoredFromLean.won,0);
});
