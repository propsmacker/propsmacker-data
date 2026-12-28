// Quiet tracking: the 8-of-10 trial rule for NFL overs (Dec 28, 2026).
import test from "node:test";
import assert from "node:assert/strict";
import {holdsUp,verdict,tally,onePerPlayer,build} from "../scripts/nfl-8of10-shadow.mjs";

const vals=(h,n)=>Array.from({length:n},(_,i)=>i<h?50:5);
const pick=(h=7,n=10,o={})=>({lg:"nfl",dir:"over",pid:"1",features:{trendValues:vals(h,n),...o.features},first:{line:20.5,price:-110,ai:82,rating:"Strong",...o.first},...o.top});
const res=r=>({r,v:15,verification:{version:1,source:"ESPN event summary + player gamelog",final:true,status:"STATUS_FINAL",participation:"boxscore_active",verifiedAt:"2026-12-29T10:00:00Z"}});

test("the bar is 8 of 10, 7 of 9, 7 of 8, 6 of 7, 6 of 6, 5 of 5",()=>{
  const need=n=>{for(let h=0;h<=n;h++)if(holdsUp(h,n))return h;return null};
  assert.deepEqual([10,9,8,7,6,5,4].map(need),[8,7,7,6,6,5,null]);
});
test("only NFL Strong/Good overs are touched; games on the line and past the last 10 don't count",()=>{
  assert.equal(verdict(pick(7)),"dropped");assert.equal(verdict(pick(8)),"kept");
  assert.equal(verdict(pick(8,10,{top:{dir:"under"}})),null);assert.equal(verdict(pick(8,10,{top:{lg:"nba"}})),null);
  assert.equal(verdict(pick(8,10,{first:{ai:50,rating:"Lean"}})),null);
  assert.equal(verdict(pick(8,10,{features:{researchOnly:true}})),null);
  assert.equal(verdict(pick(0,0,{features:{trendValues:[...vals(7,10),50,50,50]}})),"dropped");
  assert.equal(verdict(pick(0,0,{first:{line:20},features:{trendValues:[20,50,50,50,50,50,50,50,5,5]}})),"kept"); // 7 of 9
});
test("records split, one pick per player, and untracked days stay in background",()=>{
  const pairs=[["2026-12-28",pick(9),res("W")],["2026-12-28",pick(7),res("L")],["2026-12-28",pick(8),res("W")],["2026-12-20",pick(7),res("L")]];
  const b=build(pairs,"2026-12-29T12:00:00Z");
  assert.deepEqual([b.tracked.kept.won,b.tracked.dropped.lost,b.tracked.currentRule.won,b.tracked.currentRule.lost],[2,1,2,1]);
  assert.equal(b.trackedOnePerPlayer.kept.won,1);assert.equal(onePerPlayer(pairs.slice(0,3)).length,2);
  assert.equal(b.background["Dec 15-27"].dropped.lost,1);assert.equal(b.review.picksSoFar,3);assert.equal(b.review.ready,false);
  assert.equal(tally([["2026-12-28",pick(9),{r:"W"}]]).kept.won,0); // unverified results never count
});
