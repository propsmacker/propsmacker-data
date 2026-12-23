// Player archetypes: how each NBA player actually plays, so the name on his card sounds like him to a fan.
// Two sources, both ours: his last 20 box scores (player-cache.json) and where his shots come from this season (shot-profiles/nba.json).
// Rule one: a badge has to be part of his game, not a lucky stat. Anything unclear gets no badge at all.
// Writes brain/archetypes.json: {players: {espnId: {a: archetype, r: [5 ratings], b: [[badge, tier, value, rank]]}}}. Never touches a pick's rating.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";

export const GAMES = 20, MIN_GAMES = 10, MIN_MINUTES = 20, MIN_SHOT_GAMES = 8;
const T3 = "threePointFieldGoalsMade-threePointFieldGoalsAttempted";
const mean = (g, k) => { const v = g.map(x => x[k]).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };

// Season shot diet per player: makes a game by zone, accuracy, share of shots, and makes he created himself.
export function shotDiet(profiles) {
  const t = {};
  for (const e of Object.values(profiles?.events || {})) for (const [id, s] of Object.entries(e.players || {})) {
    const o = t[id] ||= {g: 0, rim: [0, 0], short: [0, 0], mid: [0, 0], three: [0, 0], deep: [0, 0], known: 0, ast: 0};
    o.g++; for (const z of ["rim", "short", "mid", "three"]) { o[z][0] += s[z]?.[0] || 0; o[z][1] += s[z]?.[1] || 0; } o.ast += s.ast || 0; o.known += s.far?.[1] || 0; for (const i of [0, 1]) o.deep[i] += s.deep?.[i] || 0;
  }
  const out = {};
  for (const [id, o] of Object.entries(t)) {
    const made = o.rim[0] + o.short[0] + o.mid[0] + o.three[0], att = o.rim[1] + o.short[1] + o.mid[1] + o.three[1];
    if (o.g < MIN_SHOT_GAMES || !att) continue;
    out[id] = {rim: o.rim[0] / o.g, rimPct: o.rim[0] / (o.rim[1] || 1), mid: o.mid[0] / o.g, midPct: o.mid[0] / (o.mid[1] || 1), short: o.short[0] / o.g,
      threePct: o.three[0] / (o.three[1] || 1), known: o.known, deep: o.deep[0] / o.g, deepTry: o.deep[1], deepPct: o.deep[0] / (o.deep[1] || 1), shareRim: o.rim[1] / att, shareMid: o.mid[1] / att, shareShort: o.short[1] / att, shareThree: o.three[1] / att, self: (made - o.ast) / o.g, selfShare: made ? (made - o.ast) / made : 0};
  }
  return out;
}

// Zip Code is only for players who really shoot from deep: a 28-foot three about every other game, on enough tries, at a decent clip.
// Until this season's shot distances are saved, it's limited to the two everybody agrees on.
const DEEP_KNOWN = new Set(["3975", "4432816"]); // Stephen Curry, LaMelo Ball
export const zipCode = x => x.known >= 40 ? x.deep >= .5 && x.deepTry >= 20 && x.deepPct >= .3 : DEEP_KNOWN.has(x.id);
// key, value, who can hold it. "core" badges can be his signature; the rest only ever show as extras.
const BADGES = [
  ["bucket", x => x.pts, x => x.pts >= 23, 1],
  ["zip", x => zipCode(x) ? 1 + x.deep : 0, zipCode, 1],
  ["mid", x => x.mid, x => x.mid >= 1.3 && x.midPct >= .4 && x.shareMid >= .15 && x.big < 2, 1],
  ["rim", x => x.rim, x => x.rim >= 4 && x.rimPct >= .6 && x.shareRim >= .4, 1],
  ["self", x => x.self, x => x.self >= 4.5 && x.selfShare >= .6, 1],
  ["swiss", x => 100 * Math.min(x.p.pts, x.p.reb, x.p.ast), x => x.pts >= 20 && x.reb >= 6 && x.ast >= 5.5, 1],
  ["gps", x => x.ast, x => x.ast >= 6, 1],
  ["vacuum", x => x.reb, x => x.reb >= 8.5, 1],
  ["nofly", x => x.blk, x => x.blk >= 1.2 && x.big > 0, 1],
  ["sticky", x => x.stl, x => x.stl >= 1.6, 0],
  ["green", x => x.threeAtt, x => x.threeAtt >= 5 && x.threePct < .34, 0],
  ["money", x => 100 * x.threePct, x => x.threeAtt >= 4.5 && x.threePct >= .4, 0]
];
// Legend is for the best players in the league, not the best at one thing: he has to be top LEGENDS overall (average game score) AND top of the skill.
// Anyone else who leads a stat is Hall of Fame.
export const LEGENDS = 10;
const gameScore = n => { const v = k => Number.isFinite(n[k]) ? n[k] : 0;
  return v("points") + .4 * v("fieldGoalsMade-fieldGoalsAttempted") - .7 * v("fieldGoalsAttempted") - .4 * (v("freeThrowsAttempted") - v("freeThrowsMade-freeThrowsAttempted")) + .4 * v("totalRebounds") + v("steals") + .7 * v("assists") + .7 * v("blocks") - .4 * v("fouls") - v("turnovers"); };
// Known for defense that steals and blocks don't show. No name until we can measure it. (Evan Mobley, Draymond Green)
const HOLD = new Set(["4432158", "6589"]);
const CORE = new Set(BADGES.filter(b => b[3]).map(b => b[0]));
export const TIERS = [["legend", .01], ["hof", .035], ["gold", .08], ["silver", .13]];
export const tierFor = (rank, n) => rank === 1 ? "legend" : TIERS.find(([, p]) => rank <= Math.max(1, Math.round(n * p)))?.[0] || null;

// x = his numbers, p = his league percentile (0 to 1) in each, top(k, share) = inside the top share of the league.
// Reads top to bottom: the first line that describes him wins. NBA names follow the build names basketball gamers know; the loud ones have the hardest tests on purpose.
// Shooting names need the accuracy, not just the volume (Dec 23, 2026: a 27.8% three-point shooter was "Sharpshooter" on makes alone).
export function archetypeName(x, p) {
  const hits = v => x.threePct >= v, finishes = x.rimPct >= .57;
  const elite = k => p[k] >= .965;
  if (x.pts >= 27 && p.reb >= .93 && p.blk >= .93) return "Force of Nature";
  if (x.big) {
    if (p.ast >= .9) return p.pts >= .7 ? "Playmaking Paint Beast" : "Pass-First Big";
    if (x.shareThree >= .22 && x.three >= 1 && x.blk >= 1.4) return "2-Way Stretch Five";
    if (elite("reb") && p.pts >= .8) return x.blk >= 1.5 ? "2-Way Interior Threat" : x.shareThree >= .2 ? "Stretch Glass Cleaner" : "Paint Beast";
    if (x.shareThree >= .28 && x.three >= 1.2 && hits(.325)) return x.pos === "C" ? "Stretch Five" : "Stretch Four";
    if (p.pts >= .8) return x.blk >= 1 || p.stl >= .7 ? "2-Way Interior Threat" : "Paint Bully";
    if (x.blk >= 1.2) return "Paint Protector";
    if (p.reb >= .88) return "Glass Cleaner";
    if (x.shareRim >= .55 && finishes) return "Lob Threat";
    return null;
  }
  if (p.pts >= .88 && p.ast >= .82 && p.reb >= .76) return "All-Around Star";
  if (x.pts >= 14 && x.shareMid >= .17 && p.mid >= .9 && x.midPct >= .4) return p.three >= .86 ? "3-Level Scorer" : "Mid-Range Assassin";
  if (x.pts >= 14 && x.shareRim >= .38 && p.rim >= .82 && finishes) return p.ast >= .85 && x.ast >= 6 ? "Slashing Playmaker" : (p.rim >= .92 && x.rimPct >= .66) || elite("rim") ? "Devastating Slasher" : "Slasher";
  if (elite("three") && p.pts >= .8 && x.threePct >= .37) return p.pts >= .93 ? "Deep Range Shot Creator" : "Three-Point Titan";
  if (p.three >= .82 && p.pts >= .8 && x.selfShare >= .45 && hits(.34)) return p.ast >= .82 ? "3PT Playmaker" : "Sharpshooting Shot Creator";
  if (p.three >= .82 && p.pts >= .78 && hits(.335)) return p.ast >= .88 ? "3PT Playmaker" : "3PT Shot Hunter";
  if (x.pos !== "G" && p.ast >= .78 && p.reb >= .88) return "Glass Cleaning Dimer";
  if (x.pos === "F" && p.ast >= .88) return "Offense Initiator";
  if (elite("ast") && x.pts < 20) return "Visionary";
  if (p.ast >= .9 && p.pts < .9) return p.stl >= .85 ? "2-Way Floor General" : p.pts >= .75 ? "Diming 3-Level Scorer" : "Floor General";
  if (p.pts >= .8 && x.selfShare >= .58) return "Shot Creator";
  if (p.pts >= .8 && hits(.335)) return "3-Level Threat";
  if (p.pts >= .8 && x.selfShare >= .42) return "Shot Creator";
  if (x.shareThree >= .45 && p.three >= .55 && hits(.335) && (.65 * p.stl + .35 * p.blk >= .78)) return x.pos === "G" ? "3 & D Guard" : "3 & D Wing";
  if (x.shareThree >= .5 && p.three >= .65 && hits(.34)) return hits(.35) && !(x.selfShare < .35 && x.three < 2.6) ? "Sharpshooter" : "Spot-Up Threat";
  if (x.shareThree >= .45 && p.three >= .65 && !hits(.34)) return "Volume Shooter"; // takes them all, makes them below the bar
  if (p.stl >= .9) return "Ball Hawk";
  if (p.ast >= .82) return "Floor General";
  if (x.shareRim >= .45 && p.rim >= .6 && finishes) return "Athletic Finisher";
  if (p.reb >= .85) return "Rebounding Wing";
  return null;
}
// The badge on the card has to back up the name next to it.
const BACKS = {
  "Force of Nature": ["nofly", "rim"], "Playmaking Paint Beast": ["swiss", "gps"], "Pass-First Big": ["gps"], "2-Way Stretch Five": ["nofly"], "Stretch Glass Cleaner": ["vacuum"], "Paint Beast": ["vacuum"], "2-Way Interior Threat": ["nofly", "vacuum"],
  "Paint Protector": ["nofly"], "Glass Cleaner": ["vacuum"], "Mid-Range Assassin": ["mid"], "Slashing Playmaker": ["rim", "gps"], "Devastating Slasher": ["rim"], "Slasher": ["rim"],
  "Deep Range Shot Creator": ["zip", "money", "green"], "Three-Point Titan": ["zip", "money", "green"], "Sharpshooting Shot Creator": ["zip", "money", "green", "self"], "3PT Shot Hunter": ["zip", "money", "green"], "3PT Playmaker": ["zip", "money", "green", "gps"], "Visionary": ["gps"], "2-Way Floor General": ["sticky", "gps"],
  "Diming 3-Level Scorer": ["gps"], "Floor General": ["gps"], "Offense Initiator": ["gps"], "Glass Cleaning Dimer": ["vacuum", "gps"], "Spot-Up Threat": ["zip", "money", "green"], "Sharpshooter": ["zip", "money", "green"], "Ball Hawk": ["sticky"], "3 & D Wing": ["zip", "money", "green", "sticky"], "3 & D Guard": ["zip", "money", "green", "sticky"], "Shot Creator": ["self", "bucket"],
  "All-Around Star": ["swiss", "bucket", "gps", "vacuum"], "3-Level Scorer": ["bucket", "mid", "zip", "money", "green"], "3-Level Threat": ["bucket", "zip", "money", "green", "self", "mid"], "Stretch Five": ["zip", "money", "green"], "Stretch Four": ["zip", "money", "green"], "Paint Bully": ["rim", "vacuum"], "Lob Threat": ["rim"], "Athletic Finisher": ["rim"], "Rebounding Wing": ["vacuum"], "Volume Shooter": ["green"]
};
// Every name comes with the badge that backs it up. If he hasn't earned Silver or better in it, he gets the one he ranks highest in as Bronze
// Not even in the top half at it means the name was never his: false. (Silver when his rank is good enough but he misses the badge's own bar). ranks = {badge: [value, rank, how many players]}.
export function signature(own, have, ranks) {
  if (!own?.length || have.some(b => own.includes(b[0]))) return null;
  const k = own.filter(k => ranks[k]).sort((a, b) => ranks[a][1] - ranks[b][1])[0];
  if (k && ranks[k][1] > ranks[k][2] / 2) return false;
  return k ? [k, tierFor(ranks[k][1], ranks[k][2]) ? "silver" : "bronze", ranks[k][0], ranks[k][1]] : null;
}

// The two percentages in the drop-down that back up the name. "%key" is his own percentage; "key" is where he ranks ("Top 6%").
// Listed best evidence first. The first one always shows, good or not, so nothing is hidden; the rest only show from the better half of the league.
const PROOF = {
  "Force of Nature": ["blk", "pts", "%rimPct"], "Playmaking Paint Beast": ["ast", "%rimPct", "reb"], "Pass-First Big": ["ast", "%rimPct", "reb"], "2-Way Stretch Five": ["%threePct", "blk", "%shareThree"], "2-Way Interior Threat": ["blk", "%rimPct", "reb"], "Stretch Glass Cleaner": ["reb", "%threePct", "%shareThree"],
  "Paint Beast": ["reb", "%rimPct", "pts"], "Stretch Five": ["%threePct", "%shareThree", "three"], "Stretch Four": ["%threePct", "%shareThree", "three"], "Paint Bully": ["%rimPct", "%shareRim", "pts"], "Paint Protector": ["blk", "%rimPct", "reb"], "Glass Cleaner": ["reb", "%rimPct", "%shareRim"], "Lob Threat": ["%rimPct", "%shareRim", "rim"],
  "All-Around Star": ["pts", "ast", "reb"], "3-Level Scorer": ["%midPct", "%threePct", "pts"], "Mid-Range Assassin": ["%midPct", "%shareMid", "mid"], "Slashing Playmaker": ["%rimPct", "ast", "%shareRim"], "Devastating Slasher": ["%rimPct", "%shareRim", "rim"], "Slasher": ["%rimPct", "%shareRim", "rim"],
  "Deep Range Shot Creator": ["%threePct", "%shareThree", "three"], "Three-Point Titan": ["%threePct", "%shareThree", "three"], "Sharpshooting Shot Creator": ["%threePct", "%selfShare", "three"], "3PT Shot Hunter": ["%threePct", "%shareThree", "three"], "3PT Playmaker": ["%threePct", "ast", "three"], "Glass Cleaning Dimer": ["reb", "ast"],
  "Offense Initiator": ["ast", "%selfShare"], "Visionary": ["ast", "%selfShare"], "2-Way Floor General": ["ast", "stl"], "Diming 3-Level Scorer": ["ast", "pts", "%selfShare"], "Floor General": ["ast", "%selfShare", "stl"], "Shot Creator": ["%selfShare", "pts"], "3-Level Threat": ["pts", "%threePct", "%midPct", "%rimPct", "%selfShare"],
  "3 & D Guard": ["%threePct", "stl", "%shareThree"], "3 & D Wing": ["%threePct", "stl", "%shareThree"], "Spot-Up Threat": ["%threePct", "%shareThree", "three"], "Sharpshooter": ["%threePct", "%shareThree", "three"], "Ball Hawk": ["stl", "blk", "%threePct"], "Athletic Finisher": ["%rimPct", "%shareRim", "rim"], "Rebounding Wing": ["reb", "pts"], "Volume Shooter": ["%shareThree", "threeAtt"],
  green: ["threeAtt", "%shareThree"], zip: ["%threePct", "%shareThree", "three"], money: ["%threePct", "%shareThree", "three"], rim: ["%rimPct", "%shareRim", "rim"], mid: ["%midPct", "%shareMid", "mid"], nofly: ["blk", "%rimPct"], vacuum: ["reb", "%rimPct"], gps: ["ast"], sticky: ["stl"], bucket: ["pts"], self: ["%selfShare", "pts"], swiss: ["pts", "ast", "reb"]
};
const SAY = {threePct: "From three", shareThree: "Of his shots are threes", rimPct: "At the rim", shareRim: "Of his shots are at the rim", midPct: "From mid-range", shareMid: "Of his shots are mid-range", selfShare: "Of his makes are self-made", pts: "Scoring", ast: "Assists", reb: "Rebounds", blk: "Blocks", stl: "Steals", three: "Threes made", threeAtt: "Threes taken", rim: "Rim makes", mid: "Mid-range makes"};
// keys = evidence list, x = the player, pool = everyone he's ranked against, say = the plain words for each number.
export function proof(keys, x, pool, say, digits = {}) {
  const rows = [];
  for (const q of keys || []) {
    const own = q[0] === "%", k = own ? q.slice(1) : q, v = x[k]; if (!Number.isFinite(v)) continue;
    const top = Math.max(1, Math.ceil(100 * (1 + pool.filter(y => y[k] > v).length) / pool.length)); if (top > 50 && q !== keys[0]) continue;
    const w = say[k][0].toLowerCase() + say[k].slice(1); rows.push(own ? [(100 * v).toFixed(digits[k] || 0) + "%", w] : ["Top " + top + "%", "in " + w]);
    if (rows.length === 2) break;
  }
  return rows;
}

// One look at the league, ignoring each player's newest `skip` games.
function look(playerLogs, pos, profiles, skip = 0) {
  const diet = shotDiet(profiles), pool = [];
  for (const [k, v] of Object.entries(playerLogs || {})) {
    if (!k.startsWith("basketball_nba|")) continue;
    const id = k.split("|")[1], g = (v.g || []).slice(skip, GAMES).map(x => x.n).filter(n => n && n.minutes > 0), d = diet[id];
    if (!d || g.length < MIN_GAMES || mean(g, "minutes") < MIN_MINUTES) continue;
    if (HOLD.has(id)) continue;
    pool.push({id, ...d, gs: g.reduce((a, n) => a + gameScore(n), 0) / g.length, pts: mean(g, "points"), reb: mean(g, "totalRebounds"), ast: mean(g, "assists"), stl: mean(g, "steals"), blk: mean(g, "blocks"), three: mean(g, T3), threeAtt: mean(g, "threePointFieldGoalsAttempted"), pos: pos[id] || ""});
  }
  // ESPN lists plenty of centers as forwards. A forward counts as a big when he plays like one: lives at the rim and rarely shoots threes,
  // or rebounds and blocks shots like a center. Forwards who run the offense never do.
  for (const x of pool) x.big = x.pos === "C" ? 2 : x.pos === "G" || x.ast >= 6 || (x.pts >= 20 && x.blk < 1.5) ? 0 : (x.shareThree <= .12 && x.shareRim >= .5 && x.reb >= 5) || (x.reb >= 7.5 && x.blk >= .9 && x.shareThree <= .55) ? 1 : 0;
  const keys = ["pts", "reb", "ast", "stl", "blk", "three", "rim", "mid", "self", "threePct"], sorted = Object.fromEntries(keys.map(k => [k, pool.map(x => x[k]).sort((a, b) => a - b)]));
  const pct = (k, v) => { const s = sorted[k]; let lo = 0; while (lo < s.length && s[lo] < v) lo++; return s.length > 1 ? lo / (s.length - 1) : 0; };
  const best = new Set([...pool].sort((a, b) => b.gs - a.gs).slice(0, LEGENDS).map(x => x.id));
  const out = {}, rate = v => Math.round(55 + 44 * v);
  for (const x of pool) {
    const p = Object.fromEntries(keys.map(k => [k, pct(k, x[k])])); x.p = p;
    // Three-point rating: half makes, half accuracy (accuracy only counts in full for players who actually take them).
    const three = .5 * p.three + .5 * pct("threePct", x.threePct) * Math.min(1, x.threeAtt / 3), f1 = v => v.toFixed(1);
    out[x.id] = {s: [x.threeAtt < .5 ? "Doesn’t take them" : `${Math.round(100 * x.threePct)}% · ${f1(x.three)} made`, f1(x.pts) + " points", f1(x.ast) + " assists", f1(x.reb) + " boards", `${f1(x.stl)} steals · ${f1(x.blk)} blocks`], a: archetypeName(x, p), r: [three, p.pts, p.ast, p.reb, x.big ? .7 * p.blk + .3 * p.stl : .35 * p.blk + .65 * p.stl].map(rate), b: [], rk: {}};
  }
  for (const [key, f, ok, core] of BADGES) {
    const rows = pool.map(x => ({x, v: f(x)})).sort((a, b) => b.v - a.v), n = rows.length;
    let rank = 0; const held = key === "money" ? rows.filter(r => r.x.threeAtt >= 4.5) : rows;
    held.forEach((r, i) => { rank = i && held[i - 1].v === r.v ? rank : i + 1; const val = key === "swiss" ? [r.x.pts, r.x.reb, r.x.ast].map(Math.round).join("/") : Math.round(r.v * 10) / 10; if (key === "zip" ? ok(r.x) : key !== "green" || r.x.threePct < .355 || r.x.threeAtt < 4.5) out[r.x.id].rk[key] = [val, rank, n]; let t = tierFor(rank, n); if (t === "legend" && !best.has(r.x.id)) t = "hof"; if (t && ok(r.x)) out[r.x.id].b.push([key, t, val, rank, core || (key === "sticky" && rank <= 2 ? 1 : 0)]); });
  }
  for (const x of pool) {
    const o = out[x.id];
    // Signature: the core skill he ranks highest in, nudged toward how he scores, so a slasher leads with the rim and a shooter with threes.
    const lean = {zip: x.shareThree >= .45 ? .7 : 1, rim: x.shareRim >= .45 ? .7 : 1.2, mid: x.shareMid >= .22 ? .6 : 1.2, self: 1.6, nofly: .8, swiss: 1.3, sticky: .5, gps: x.p.pts >= .9 && x.big < 2 ? 1.5 : 1};
    o.b.sort((a, b) => b[4] - a[4] || a[3] * (lean[a[0]] || 1) - b[3] * (lean[b[0]] || 1));
    const lead = (BACKS[o.a] || []).map(k => o.b.findIndex(b => b[0] === k)).find(i => i >= 0);
    if (lead > 0 && !(o.b[0][1] === "legend" && o.b[0][4] && o.b[lead][1] !== "legend")) o.b.unshift(...o.b.splice(lead, 1));
    o.b = o.b[0]?.[4] || lead >= 0 || o.b[0]?.[1] === "legend" || o.b[0]?.[1] === "hof" || o.b[0]?.[1] === "gold" ? o.b.map(b => b.slice(0, 4)) : [];
    if (!o.a && !o.b.length) delete out[x.id];
  }
  const by = Object.fromEntries(pool.map(x => [x.id, x]));
  return {players: out, pool: pool.length, proof: (id, name) => proof(PROOF[name], by[id], pool, SAY)};
}

// A name has to be who he is, not who he was this week. We look six times, each time leaving out one more of his latest games,
// and only keep a name or badge that shows up in at least LOOKS_NEEDED of them. No agreement means no name.
// Names that describe nearly the same player count together (a scorer can sit between "Mid-Range Assassin" and "3-Level Scorer"): he gets the one he shows most.
export const LOOKS = 6, LOOKS_NEEDED = 5;
const COUSINS = [
  ["Mid-Range Assassin", "3-Level Scorer", "3-Level Threat", "Shot Creator", "Sharpshooting Shot Creator"],
  ["Deep Range Shot Creator", "Three-Point Titan", "3PT Shot Hunter", "Sharpshooter", "Spot-Up Threat", "3PT Playmaker"],
  ["Floor General", "Visionary", "2-Way Floor General", "Diming 3-Level Scorer", "3PT Playmaker", "Offense Initiator", "Ball Hawk"],
  ["Paint Protector", "Glass Cleaner", "Lob Threat", "2-Way Interior Threat", "Paint Bully"],
  ["Stretch Five", "2-Way Stretch Five", "Stretch Four"],
  ["Devastating Slasher", "Slasher", "Athletic Finisher", "Slashing Playmaker"]
];
export function steadyName(names) {
  const n = x => names.filter(y => y === x).length, all = [...new Set(names.filter(Boolean))];
  const sure = all.find(x => n(x) >= LOOKS_NEEDED); if (sure) return sure;
  for (const c of COUSINS) if (names.filter(x => c.includes(x)).length >= LOOKS_NEEDED) return c.filter(x => n(x)).sort((a, b) => n(b) - n(a) || (names[0] === b) - (names[0] === a))[0];
  return null;
}
export function buildArchetypes(playerLogs, pos = {}, profiles = null) {
  const now = look(playerLogs, pos, profiles), looks = [now, ...Array.from({length: LOOKS - 1}, (_, i) => look(playerLogs, pos, profiles, i + 1))], out = {};
  const ids = new Set(looks.flatMap(l => Object.keys(l.players)));
  for (const id of ids) {
    const cur = now.players[id]; if (!cur) continue;
    const seen = looks.map(l => l.players[id]), count = f => seen.filter(x => x && f(x)).length;
    let a = steadyName(seen.map(x => x?.a || null));
    const b = cur.b.filter(k => count(x => x.b.some(y => y[0] === k[0])) >= LOOKS_NEEDED);
    if (b.length && !b.some(k => CORE.has(k[0]) || k[1] !== "silver" || BACKS[a]?.includes(k[0]))) b.length = 0;
    const lead = (BACKS[a] || []).map(k => b.findIndex(x => x[0] === k)).find(i => i >= 0);
    if (lead > 0 && !(b[0][1] === "legend" && b[lead][1] !== "legend")) b.unshift(...b.splice(lead, 1));
    const sig = signature(BACKS[a], b, cur.rk); if (sig) b.unshift(sig); if (sig === false) a = null;
    if (a || b.length) out[id] = {a, r: cur.r, s: cur.s, b, p: now.proof(id, a || b[0][0])};
  }
  return {players: out, pool: now.pool};
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const cache = JSON.parse(fs.readFileSync("player-cache.json", "utf8")), pos = {};
  for (const [t, r] of Object.entries(cache.rosters || {})) if (/^nba\d/.test(t)) for (const p of r.ppl || []) pos[p.id] = p.pos;
  const {players, pool} = buildArchetypes(cache.playerLogs, pos, JSON.parse(fs.readFileSync("shot-profiles/nba.json", "utf8")));
  fs.mkdirSync("brain", {recursive: true});
  fs.writeFileSync(path.join("brain", "archetypes.json"), JSON.stringify({version: 2, generatedAt: new Date().toISOString(), games: GAMES, pool, players}) + "\n");
  console.log(`Archetypes: ${Object.values(players).filter(p => p.a).length} of ${pool} NBA regulars named, ${Object.values(players).filter(p => p.b.length).length} with a badge.`);
}
