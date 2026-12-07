import test from "node:test";
import assert from "node:assert/strict";
import { buildRecord, unitResult } from "../scripts/grade-picks.mjs";

test("profit uses the Hard Rock price seen at pick time", () => {
  assert.equal(unitResult(-110, "W"), 100 / 110);
  assert.equal(unitResult(+150, "W"), 1.5);
  assert.equal(unitResult(-110, "L"), -1);
  assert.equal(unitResult(-110, "P"), 0);
  assert.equal(unitResult(null, "W"), null);
  assert.equal(unitResult(50, "W"), null);
});

test("scorecard adds units, ROI and a Strong-only record", () => {
  const pick = (ai, price, prob = 0.6) => ({ lg: "nba", k: "points", ai, price, prob });
  const rec = buildRecord([
    [pick(85, -110), { r: "W" }],
    [pick(82, +120), { r: "L" }],
    [pick(60, -150), { r: "W" }],
    [pick(60, null), { r: "L" }],
  ]);
  assert.equal(rec.all.W, 2); assert.equal(rec.all.L, 2);
  assert.equal(rec.all.priced, 3);
  assert.equal(rec.all.units, Math.round(100 * (100 / 110 - 1 + 100 / 150)) / 100);
  assert.equal(rec.strong.W, 1); assert.equal(rec.strong.L, 1);
  assert.equal(rec.strong.units, Math.round(100 * (100 / 110 - 1)) / 100);
  assert.ok(rec.confidence["0.60-0.65"].n === 4);
});

const originalPick=(overrides={})=>({lg:"nfl",k:"receivingYards",dir:"over",line:26.5,ai:94,price:-115,prob:.645,rating:"Strong",time:"2026-12-06T18:00:00Z",first:{at:"2026-12-03T20:49:10Z",line:26.5,price:-115,ai:94,prob:.645,top:true},last:{at:"2026-12-06T17:29:53Z",line:49.5,price:325,ai:61,prob:.254,top:false},...overrides});
test("Vele regression: a first-line win never receives the last-line payout or rating",()=>{
 const r=buildRecord([[originalPick(),{v:30,r:"W",clv:{beat:true}}]]);
 assert.equal(r.all.units,.87);assert.equal(r.all.expected,.645);assert.equal(r.strong.W,1);assert.equal(r.topPicks.W,1);assert.equal(r.all.beatClose,null);assert.equal(r.all.changedLine,1);
});
test("only pregame same-line prices enter directional price movement",()=>{
 const p=originalPick();p.last.line=p.first.line;p.last.price=-125;
 assert.equal(buildRecord([[p,{v:30,r:"W"}]]).all.beatClose,1);
 p.last.at=p.time;assert.equal(buildRecord([[p,{v:30,r:"W"}]]).all.beatClose,null);
});
test("missing original fields never fall back to later prices or probabilities",()=>{
 const p=originalPick();p.first.price=null;p.first.prob=null;p.first.top=false;p.everTop=true;
 const r=buildRecord([[p,{v:30,r:"W"}]]);
 assert.equal(r.all.priced,0);assert.equal(r.all.expected,null);assert.equal(r.topPicks.W,0);assert.equal(r.integrity.missingOriginalPrice,1);
});
test("mismatched line or grade is excluded and surfaced",()=>{
 const p=originalPick();assert.equal(buildRecord([[p,{v:30,r:"L"}]]).integrity.lineOrGradeMismatch,1);
 p.line=49.5;assert.equal(buildRecord([[p,{v:30,r:"W"}]]).all.n,0);
});
