import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {signature, archetypeName, proof, zipCode} from "../scripts/archetypes.mjs";
import {look, build, steady, labels} from "../scripts/archetype-engine.mjs";
import {NFL, nflPool, buildNfl} from "../scripts/archetypes-nfl.mjs";
import {NHL, nhlDiet, nhlPool} from "../scripts/archetypes-nhl.mjs";

const week = (id, name, pos, w, o) => ({player_id: id, player_display_name: name, position: pos, week: String(w), team: "XX", ...o});
function season(stars) {
  const weeks = [], ids = [];
  const add = (id, name, pos, lbs, f) => { ids.push({gsis_id: id, espn_id: "e" + id, pfr_id: "p" + id, weight: lbs}); for (let w = 1; w <= 12; w++) weeks.push(week(id, name, pos, w, f(w))); };
  for (let i = 0; i < 30; i++) { add("r" + i, "Back " + i, "RB", 205, () => ({carries: 9, rushing_yards: 36, targets: 1, receptions: 1, receiving_yards: 6})); add("w" + i, "Wideout " + i, "WR", 195, () => ({targets: 5, receptions: 3, receiving_yards: 38, receiving_air_yards: 50, receiving_yards_after_catch: 10, target_share: .15})); }
  for (const s of stars) add(...s);
  return {weeks, ids, rec: {}, rush: {}, pass: {}, brk: stars.filter(s => s[5]).flatMap(s => Array.from({length: 12}, (_, i) => ({pfr_player_id: "p" + s[0], week: String(i + 1), ...s[5]})))};
}
test("NFL names match how he plays: a heavy back who breaks tackles, a deep threat, and nothing for an ordinary player", () => {
  const p = buildNfl(season([
    ["A", "Big Back", "RB", 245, () => ({carries: 17, rushing_yards: 70}), {carries: 17, rushing_yards_after_contact: 41}],
    ["B", "Burner", "WR", 185, () => ({targets: 8, receptions: 4, receiving_yards: 80, receiving_air_yards: 120, receiving_20: 2, receiving_yards_after_catch: 12, target_share: .22})]
  ]));
  assert.equal(p.eA.a, "Wrecking Ball"); assert.equal(p.eB.a, "Deep Threat"); assert.equal(p.eB.b[0][0], "burner"); assert.equal(p.er1, undefined); assert.equal(p.ew1, undefined);
});
test("NFL: one monster game doesn't earn a name", () => {
  const p = buildNfl(season([["C", "One Week", "WR", 190, w => w === 12 ? {targets: 14, receptions: 9, receiving_yards: 240, receiving_air_yards: 330, receiving_20: 9, target_share: .5} : {targets: 5, receptions: 3, receiving_yards: 38, receiving_air_yards: 60, target_share: .15}]]));
  assert.equal(p.eC, undefined);
});
test("NFL: dropping a game leaves out exactly that player's game", () => {
  const d = season([]); assert.equal(nflPool(d)[0].n, 12); assert.equal(nflPool(d, 0)[0].n, 11);
});
test("NHL shots: blocked shots, shootouts and empty-net goals don't count as finishing", () => {
  const g = {homeId: 1, awayId: 2, roster: {5: ["Joe Shot", 1, "C"]}, shots: [[5, 1, 80, 0, "tip-in", "g", 1, "1551"], [5, 1, 80, 0, null, "b", 1, "1551"], [5, 1, 0, 0, "wrist", "g", 3, "0651"], [5, 1, 80, 0, "wrist", "g", 5, "1010"]]};
  const d = nhlDiet({games: {1: g}})["joeshot|f"]; assert.equal(d.sTot, 1); assert.equal(d.close, 1); assert.equal(d.tip, 1);
});
test("NHL: two players with the same name and position get no shot data rather than each other's", () => {
  assert.deepEqual(nhlDiet({games: {1: {homeId: 1, roster: {5: ["Al Twin", 1, "C"], 6: ["Al Twin", 2, "C"]}, shots: [[5, 1, 80, 0, "wrist", "g", 1, "1551"]]}}}), {});
  assert.deepEqual(nhlPool({}, {}, {}), []);
});
test("a name has to hold in five of six looks; close cousins count together", () => {
  assert.equal(steady(["A", "A", "A", "A", "B", "B"]), null); assert.equal(steady(["A", "A", "A", "A", "B", "B"], [["A", "B"]]), "A"); assert.equal(steady([null, "A", "A", "A", "A", "A"]), "A");
});
test("every name's badges exist and every position has five ratings", () => {
  for (const S of [NFL, NHL]) for (const s of Object.values(S)) { assert.equal(s.rate.length, 5); const keys = s.badges.map(b => b[0]); for (const b of Object.values(s.backs).flat()) assert.ok(keys.includes(b), b); }
  assert.equal(labels(NHL).g[0], "Save rate");
});
test("Legend needs a star, not just the top number in one stat", () => {
  const S = {z: {ok: () => 1, star: x => x.s, stars: 1, rate: [], name: () => "N", badges: [["k", "v", () => 1]], backs: {}}}, pool = Array.from({length: 40}, (_, i) => ({id: i, pos: "z", v: i, s: -i}));
  assert.equal(look(pool, S)[39].b[0][1], "hof"); assert.equal(build(Array(6).fill(look(pool, S)), S, [])[39].b[0][1], "hof");
});
test("every name in every sport has a badge that can back it up, and a player short of Silver gets it in Bronze", () => {
  const src = f => fs.readFileSync(new URL("../scripts/" + f, import.meta.url), "utf8"), nba = src("archetypes.mjs");
  for (const n of nba.slice(nba.indexOf("export function archetypeName"), nba.indexOf("const BACKS")).match(/"[A-Z0-9][^"=?:]{4,}"/g).map(x => x.slice(1, -1))) assert.ok(nba.slice(nba.indexOf("const BACKS")).includes('"' + n + '": ['), n);
  for (const S of [NFL, NHL]) for (const s of Object.values(S)) for (const n of String(s.name).match(/"[A-Z0-9][^"=?:]{4,}"/g).map(x => x.slice(1, -1)).filter(x => /^[A-Z]/.test(x))) assert.ok(s.backs[n]?.length, n);
  assert.deepEqual(signature(["zip", "money"], [["gps", "gold", 7, 9]], {zip: [2.6, 60, 200], money: [36, 90, 200]}), ["zip", "bronze", 2.6, 60]);
  assert.equal(signature(["zip"], [], {zip: [1, 150, 200]}), false);
  assert.equal(signature(["zip"], [["zip", "gold", 3, 9]], {zip: [3, 9, 200]}), null);
});
test("a shooting name needs the percentage, not just makes: 28% from three is a Volume Shooter, 38% is a Sharpshooter", () => {
  const p = new Proxy({}, {get: (_, k) => k === "three" ? .8 : .5}), x = t => ({pos: "F", big: 0, pts: 17, ast: 3, shareThree: .55, shareRim: .2, shareMid: .1, selfShare: .4, three: 2.5, threePct: t, rimPct: .6, midPct: .3, blk: .3});
  assert.equal(archetypeName(x(.278), p), "Volume Shooter"); assert.equal(archetypeName(x(.38), p), "Sharpshooter"); assert.equal(archetypeName(x(.342), p), "Spot-Up Threat");
});
test("proof: his main number always shows, extras only from the better half, and every name has some", () => {
  const pool = Array.from({length: 10}, (_, i) => ({a: i / 10, b: i, c: 9 - i})), say = {a: "Of shots", b: "Blocks", c: "Steals"};
  assert.deepEqual(proof(["%a", "b", "c"], pool[1], pool, say), [["10%", "of shots"], ["Top 20%", "in steals"]]);
  assert.deepEqual(proof(["b", "%a"], pool[9], pool, say), [["Top 10%", "in blocks"], ["90%", "of shots"]]);
  const nba = fs.readFileSync(new URL("../scripts/archetypes.mjs", import.meta.url), "utf8"), P = nba.slice(nba.indexOf("const PROOF")), names = nba.slice(nba.indexOf("const BACKS"), nba.indexOf("// Every name comes")).match(/"[A-Z0-9][^"]{4,}"(?=: \[)/g);
  for (const n of names) assert.ok(P.includes(n + ": ["), n);
  for (const S of [NFL, NHL]) for (const s of Object.values(S)) for (const n of Object.keys(s.backs)) { assert.ok(s.proof[n]?.length, n); for (const q of s.proof[n]) assert.ok(s.say[q.replace("%", "")], n + " " + q); }
});
test("Zip Code is only for players who really shoot from deep", () => {
  const x = o => ({id: "1", known: 120, deep: .8, deepTry: 60, deepPct: .37, three: 3, threePct: .38, ...o});
  assert.equal(zipCode(x({})), true); assert.equal(zipCode(x({deep: .2})), false); assert.equal(zipCode(x({deepTry: 6})), false); assert.equal(zipCode(x({deepPct: .2})), false);
  assert.equal(zipCode(x({three: 4.6, threePct: .45, deep: .1})), false); // elite shooter, normal range
  assert.equal(zipCode({id: "3975", known: 0}), true); assert.equal(zipCode({id: "1", known: 0, three: 5, threePct: .5}), false); // before distances are saved
});
