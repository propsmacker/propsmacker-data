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
