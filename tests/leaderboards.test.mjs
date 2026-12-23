import test from "node:test";
import assert from "node:assert/strict";
import {lineStreak, buildStreaks, buildCalls} from "../scripts/leaderboards.mjs";

test("line streak counts newest games in a row that beat today's line", () => {
  assert.deepEqual(lineStreak({line: 20.5, dir: "over", features: {trendValues: [25, 22, 30, 18, 21]}}).streak, 3);
  assert.equal(lineStreak({line: 6.5, dir: "under", features: {trendValues: [4, 6, 6.5, 3]}}).streak, 2); // 6.5 is a push, ends it
  const s = lineStreak({line: 0.5, dir: "over", features: {trendValues: [1, 2, 1, 0, 1, 1, 1, 1, 1, 1, 1]}});
  assert.deepEqual([s.streak, s.hits10, s.n10], [3, 9, 10]);
});

test("streak board keeps today's 5+ streaks, best first, and skips research-only and started games", () => {
  const now = Date.parse("2026-12-22T23:00:00Z");
  const mk = (n, vals, extra = {}) => ({lg: "nba", pid: n, n, k: "points", label: "Points", dir: "over", line: 10.5, time: "2026-12-23T00:00Z", features: {trendValues: vals}, ...extra});
  const rows = buildStreaks({picks: {
    a: mk("A", [11, 12, 13, 14, 15, 9]),
    b: mk("B", [11, 12, 13, 14, 15, 16, 17]),
    c: mk("C", [11, 12, 13, 14]),
    d: mk("D", [11, 12, 13, 14, 15, 16, 17, 18], {features: {researchOnly: true, trendValues: [11, 12, 13, 14, 15, 16, 17, 18]}}),
    e: mk("E", [11, 12, 13, 14, 15, 16], {time: "2026-12-22T12:00Z"}),
    f: mk("B", [11, 12, 13, 14, 15], {k: "rebounds", label: "Rebounds"}),
  }}, now);
  assert.deepEqual(rows.map(r => [r.n, r.streak, r.label]), [["B", 7, "Points"], ["A", 5, "Points"]]);
});

test("P$ call board ranks by hit rate, tracks the current streak and needs enough picks", () => {
  const p = (n, extra = {}) => ({lg: "nba", pid: n, n, label: "Assists", dir: "under", eid: Math.random(), ...extra});
  const pairs = [];
  for (let i = 0; i < 6; i++) pairs.push({date: "2026-12-1" + i, p: p("Sabonis"), r: {r: "W"}});
  for (const r of ["W", "L", "W", "W", "W", "W", "W"]) pairs.push({date: "2026-12-10", p: p("Siakam"), r: {r}});
  for (const r of ["W", "W", "W"]) pairs.push({date: "2026-12-10", p: p("Few"), r: {r}});
  pairs.push({date: "2026-12-11", p: p("Siakam"), r: {r: "P"}}); // push: not counted
  const {calls} = buildCalls(pairs);
  assert.deepEqual(calls.map(c => [c.n, c.w, c.l, c.streak]), [["Sabonis", 6, 0, 6], ["Siakam", 6, 1, 5]]);
  const nfl = buildCalls(["W", "W", "W"].map(r => ({date: "2026-12-14", p: p("Gray", {lg: "nfl", label: "Receptions", dir: "over"}), r: {r}}))).calls;
  assert.equal(nfl.length, 1); // NFL needs only 3 picks
});

test("football picks for later this week count as hot now, and still obey the streak rule", () => {
  const p = (n, v) => ({lg: "nfl", n, team: "HOU", label: "Receptions", dir: "over", line: 2.5, rating: "Lean", time: "2026-12-25T01:15Z", features: {trendValues: v}});
  const rows = buildStreaks(null, Date.parse("2026-12-23T13:00:00Z"), [p("Hot", [3, 4, 5, 3, 6, 3]), p("Cold", [3, 1, 5])]);
  assert.deepEqual(rows.map(r => r.n), ["Hot"]);
});
