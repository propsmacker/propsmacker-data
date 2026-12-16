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

import {marketReliability} from "../scripts/market-reliability.mjs";
function marketPair(i,{league="nfl",market="rushingYards",win=false,rating="Strong"}={}){
 const at="2026-12-06T14:00:00Z",time="2026-12-06T18:00:00Z",end="2026-12-06T22:00:00Z";
 return [{lg:league,k:market,eid:"e"+i,pid:"p"+i,dir:"over",line:50.5,time,model:"sim10k-v2",rating,prob:.6,fair:.5,features:{hasBook:true,bookLineMatches:true},first:{at,line:50.5,price:-110,overOdds:-110,underOdds:-110,prob:.6,ai:rating==="Strong"?85:70}},{v:win?60:40,r:win?"W":"L",at:end,verification:{version:1,source:"ESPN event summary + player gamelog",final:true,participation:"boxscore_active",verifiedAt:end}}];
}
test("market-specific early warning cannot promote or leak into a different sport",()=>{
 const rows=Array.from({length:9},(_,i)=>marketPair(i,{win:i===0}));
 rows.push(marketPair(20,{league:"nba",market:"points",win:true}));
 const a=marketReliability(rows,"2026-12-07T12:00:00Z");
 assert.equal(a.byMarket["nfl:rushingYards"].strong.status,"restriction_review");
 assert.equal(a.byMarket["nba:points"].strong.status,"collecting_data");
 assert.equal(a.promotion,"manual_only");
});
test("market reliability rejects unverified outcomes, future grades and duplicates",()=>{
 const a=marketPair(1),b=marketPair(2),c=marketPair(3);b[1].verification.final=false;c[1].at="2026-12-08T00:00:00Z";
 const r=marketReliability([a,a,b,c],"2026-12-07T12:00:00Z");assert.equal(r.excluded.duplicate_market,2);assert.equal(r.excluded.unverified_final,1);assert.equal(r.excluded.outside_window_or_unavailable,1);assert.equal(Object.keys(r.byMarket).length,0);
});

test("at-tip view grades the label users saw before the game, at the original line, and tracks market drops", () => {
  const base = (first, last) => originalPick({ first: { ...originalPick().first, ...first }, last: { ...originalPick().last, line: 26.5, price: -120, ...last } });
  const kept = base({ ai: 88, top: true }, { ai: 88, top: true, marketMove: null });
  const dropped = base({ ai: 88, top: true }, { ai: 79, top: false, marketMove: { policy: "market-recheck-v1", kind: "price", dir: "against", dropped: true } });
  const moved = base({ ai: 88, top: true }, { line: 27.5, ai: 90, top: true });
  const r = buildRecord([[kept, { v: 30, r: "W" }], [dropped, { v: 20, r: "L" }], [moved, { v: 30, r: "W" }]]);
  // The posted record is unchanged: all three were posted as Strong Top Picks.
  assert.equal(r.topPicks.W, 2); assert.equal(r.topPicks.L, 1); assert.equal(r.strong.n, 3);
  // At tip: the dropped pick shows as Good (not Strong, not Top); the changed-line pick is left out.
  assert.equal(r.atTip.topPicks.W, 1); assert.equal(r.atTip.topPicks.L, 0);
  assert.equal(r.atTip.strong.n, 1); assert.equal(r.atTip.good.L, 1);
  assert.equal(r.atTip.marketMovedDown.L, 1); assert.equal(r.atTip.excludedChangedLine, 1);
  // Graded at the original price, never the later one.
  assert.equal(r.atTip.topPicks.units, Math.round(100 * 100 / 115) / 100);
});
