import test from "node:test";
import assert from "node:assert/strict";
import {upcomingFixtures} from "../scripts/upcoming-fixtures.mjs";
const now = Date.parse("2026-12-24T00:30:00Z"), iso = m => new Date(now + m * 6e4).toISOString();
const f = (fixtureId, m, statusId = 0, bookmakerOdds = {hardrockbet: {}}) => ({fixtureId, startTime: iso(m), statusId, bookmakerOdds});
const ids = a => upcomingFixtures(a, "hardrockbet", now + 3 * 864e5, now).map(x => x.fixtureId);

test("started and live games are never saved", () => {
  assert.deepEqual(ids([f("soon", 1), f("tipping", 0), f("late status", -5), f("live", -20, 1), f("live early", 5, 1), f("final", -200, 2)]), ["soon"]);
});
test("upcoming games keep working as before", () => {
  assert.deepEqual(ids([f("tomorrow", 1440), f("no status", 60, undefined), f("next week", 10080), f("no odds", 60, 0, {}), {fixtureId: "no time", bookmakerOdds: {hardrockbet: {}}}]), ["tomorrow", "no status"]);
});
