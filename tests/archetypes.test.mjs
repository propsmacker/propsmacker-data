import test from "node:test";
import assert from "node:assert/strict";
import {buildArchetypes, shotDiet, steadyName, tierFor} from "../scripts/archetypes.mjs";
const T3 = "threePointFieldGoalsMade-threePointFieldGoalsAttempted";
const box = over => ({g: Array.from({length: 20}, () => ({n: {minutes: 32, points: 11, totalRebounds: 4, assists: 3, steals: .8, blocks: .4, [T3]: 1.2, threePointFieldGoalsAttempted: 4, ...over}}))});
const shots = o => ({rim: [1, 2], short: [1, 2], mid: [.5, 1], three: [1, 4], ft: [2, 2], ast: 2, ...o});
// A league of ordinary players plus a few with one obvious strength.
function league(stars) {
  const logs = {}, players = {}, pos = {};
  for (let i = 100; i < 200; i++) { logs["basketball_nba|" + i] = box({points: 6 + i % 12, assists: 1 + i % 5, totalRebounds: 2 + i % 6}); players[i] = shots({}); pos[i] = "G"; }
  for (const [id, s] of Object.entries(stars)) { logs["basketball_nba|" + id] = box(s.box); players[id] = shots(s.shots); pos[id] = s.pos; }
  const events = {}; for (let e = 0; e < 12; e++) events[e] = {players};
  return buildArchetypes(logs, pos, {events}).players;
}
test("names match how he scores: shooter, slasher, mid-range scorer, shot blocker", () => {
  const p = league({
    1: {pos: "G", box: {points: 28, assists: 6, [T3]: 4.8, threePointFieldGoalsAttempted: 10}, shots: {three: [4.8, 10], far: [4, 9, 245], deep: [1, 3], ast: 4}},
    2: {pos: "F", box: {points: 24, totalRebounds: 7, [T3]: .2, threePointFieldGoalsAttempted: 1}, shots: {rim: [7, 10], three: [.2, 1]}},
    3: {pos: "F", box: {points: 24}, shots: {mid: [3, 6], short: [1, 2]}},
    4: {pos: "C", box: {points: 9, totalRebounds: 8, blocks: 2.4, [T3]: 0}, shots: {rim: [3, 4], three: [0, 0]}}
  });
  assert.equal(p[1].b[0][0], "zip"); assert.match(p[1].a, /Deep Range Shot Creator/);
  assert.equal(p[2].b[0][0], "rim"); assert.equal(p[2].a, "Devastating Slasher");
  assert.equal(p[3].b[0][0], "mid"); assert.equal(p[3].a, "Mid-Range Assassin");
  assert.equal(p[4].b[0][0], "nofly"); assert.equal(p[4].a, "Paint Protector");
});
test("an ordinary player gets nothing, and no shot data means no guess", () => {
  assert.equal(league({9: {pos: "G", box: {}, shots: {}}})[9], undefined);
  assert.deepEqual(buildArchetypes({"basketball_nba|1": box({points: 30})}, {}, null).players, {});
});
test("shot diet needs enough games, tiers follow rank", () => { assert.deepEqual(shotDiet({events: {1: {players: {5: shots({})}}}}), {}); assert.equal(tierFor(1, 200), "legend"); assert.equal(tierFor(60, 200), null); });
test("a one-week name never sticks: it has to hold up across recent looks", () => {
  assert.equal(steadyName(["Shot Creator", "Floor General", null, null, null, null]), null);
  assert.equal(steadyName(["Slasher", "Ball Hawk", "Ball Hawk", "Ball Hawk", "Ball Hawk", "Ball Hawk"]), "Ball Hawk");
  assert.equal(steadyName(["Paint Protector", "Paint Protector", "Paint Protector", "Paint Protector", "Glass Cleaner", "Glass Cleaner"]), "Paint Protector");
  assert.equal(steadyName(["Mid-Range Assassin", "Mid-Range Assassin", "3-Level Scorer", "Mid-Range Assassin", "3-Level Scorer", "3-Level Scorer"]), "Mid-Range Assassin");
});
