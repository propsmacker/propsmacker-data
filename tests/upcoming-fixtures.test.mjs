import test from "node:test";
import assert from "node:assert/strict";
import {upcomingFixtures,justStarted} from "../scripts/upcoming-fixtures.mjs";
const now = Date.parse("2026-12-24T00:30:00Z"), iso = m => new Date(now + m * 6e4).toISOString();
const f = (fixtureId, m, statusId = 0, bookmakerOdds = {hardrockbet: {}}) => ({fixtureId, startTime: iso(m), statusId, bookmakerOdds});
const ids = a => upcomingFixtures(a, "hardrockbet", now + 3 * 864e5, now).map(x => x.fixtureId);

test("started and live games are never saved", () => {
  assert.deepEqual(ids([f("soon", 1), f("tipping", 0), f("late status", -5), f("live", -20, 1), f("live early", 5, 1), f("final", -200, 2)]), ["soon"]);
});
test("upcoming games keep working as before", () => {
  assert.deepEqual(ids([f("tomorrow", 1440), f("no status", 60, undefined), f("next week", 10080), f("no odds", 60, 0, {}), {fixtureId: "no time", bookmakerOdds: {hardrockbet: {}}}]), ["tomorrow", "no status"]);
});

test("a just-started game keeps its last pregame lines for 10 minutes", () => {
  const iso = m => new Date(now + m * 6e4).toISOString();
  const prev = {games: [{id: "a", start: iso(-3), props: [1]}, {id: "b", start: iso(-10)}, {id: "c", start: iso(5)}, {id: "d", start: iso(-1)}, {id: "e", start: iso(-1), live: true}],
    recent: [{id: "f", start: iso(-6), opens: {"f|x": [2]}}, {id: "g", start: iso(-30)}], opens: {"a|p|n": [1], "c|p|n": [3]}};
  const out = justStarted(prev, [{id: "c"}, {id: "d"}], now);
  assert.deepEqual(out.map(g => g.id), ["a", "f"]);
  assert.deepEqual(out[0].opens, {"a|p|n": [1]});
  assert.deepEqual(out[1].opens, {"f|x": [2]});
  assert.deepEqual(justStarted({}, [], now), []);
});
