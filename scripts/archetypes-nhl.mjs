// NHL player archetypes. Same idea as the NBA ones: the name has to sound like him to a fan, and unclear means no name.
// Two sources, both ours: his last 20 box scores (player-cache.json) and every shot he took this season (shot-profiles/nhl.json). Never touches a pick's rating.
import fs from "node:fs";
import {pathToFileURL} from "node:url";
import {look, build, labels, LOOKS} from "./archetype-engine.mjs";
const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const posOf = p => p === "G" ? "g" : p === "D" ? "d" : /^(C|LW|RW|L|R|F|W)$/.test(p || "") ? "f" : null;
const mean = (g, k) => { const v = g.map(x => x[k]).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };

// Season shot diet by "name|position": distance from the net, shot type, goals. Blocked shots have no type or true origin, so they only count as attempts.
export function nhlDiet(profiles) {
  const t = {}, seen = {};
  for (const g of Object.values(profiles?.games || {})) {
    const who = {};
    for (const [id, [n, , p]] of Object.entries(g.roster || {})) { const k = posOf(p); if (!k || k === "g") continue; who[id] = norm(n) + "|" + k; const o = t[who[id]] ||= {ids: new Set(), g: 0, on: 0, un: 0, at: 0, goals: 0, close: 0, point: 0, slap: 0, snap: 0, wrist: 0, tip: 0, back: 0, pp: 0, ppAt: 0, dist: 0}; o.ids.add(id); o.g++; }
    for (const [id, team, x, y, type, r, per, sit] of g.shots || []) {
      const o = t[who[id]]; if (!o || per === 5) continue; // no shootout
      const a = +String(sit)[1], h = +String(sit)[2], mine = team === g.homeId ? h : a, other = team === g.homeId ? a : h, pp = mine > other && String(sit)[0] === "1" && String(sit)[3] === "1";
      o.at++; if (pp) o.ppAt++; if (r === "b") continue;
      const d = Math.hypot(89 - Math.abs(x), y); if (r === "g" && String(sit)[team === g.homeId ? 0 : 3] === "0") { o.on++; continue; } // empty net
      o.un++; o.dist += d; if (d <= 15) o.close++; if (d >= 45) o.point++; if (r !== "m") o.on++; if (r === "g") { o.goals++; if (pp) o.pp++; }
      if (type === "slap") o.slap++; else if (type === "snap") o.snap++; else if (type === "wrist") o.wrist++; else if (type === "tip-in" || type === "deflected") o.tip++; else if (type === "backhand") o.back++;
    }
  }
  const out = {};
  for (const [k, o] of Object.entries(t)) if (o.ids.size === 1 && o.un) out[k] = {sg: o.g, sGoals: o.goals / o.g, sTot: o.goals, sOn: o.on / o.g, att: o.at / o.g, conv: o.goals / o.un, shPct: o.goals / (o.on || 1), close: o.close / o.un, point: o.point / o.un, slap: o.slap / o.un, tip: o.tip / o.un, ppShare: o.ppAt / o.at, ppG: o.pp, dist: o.dist / o.un, slapG: o.slap / o.g, closeG: o.close / o.g, tipG: o.tip / o.g};
  return out;
}
export function nhlPool(logs, rosters, diet, skip = 0) {
  const pool = [], ppl = {};
  for (const [t, r] of Object.entries(rosters || {})) if (/^nhl\d/.test(t)) for (const p of r.ppl || []) ppl[p.id] = p;
  for (const [k, v] of Object.entries(logs || {})) {
    if (!k.startsWith("icehockey_nhl|")) continue;
    const id = k.split("|")[1], p = ppl[id], pos = posOf(p?.pos); if (!pos) continue;
    const g = (v.g || []).slice(skip, 20).map(x => x.n).filter(n => n && n.minutes > 0), n = g.length; if (n < 10 - skip) continue;
    if (pos === "g") { const st = g.filter(x => x.gameStarted), sa = st.reduce((a, x) => a + (x.shotsAgainst || 0), 0), sv = st.reduce((a, x) => a + (x.saves || 0), 0); pool.push({id, name: p.n, pos, n: st.length, svp: sv / (sa || 1), svG: sv / (st.length || 1), saG: sa / (st.length || 1), gaa: 60 * st.reduce((a, x) => a + (x.goalsAgainst || 0), 0) / (st.reduce((a, x) => a + x.minutes, 0) || 1), win: st.filter(x => x.wins).length / (st.length || 1), so: st.filter(x => x.shutouts).length}); continue; }
    const d = diet[norm(p.n) + "|" + pos]; if (!d || d.sg < 10) continue;
    pool.push({id, name: p.n, pos, c: p.pos === "C", n, ...d, goals: mean(g, "goals"), ast: mean(g, "assists"), pts: mean(g, "points"), shots: mean(g, "shotsTotal"), toi: mean(g, "minutes"), pim: mean(g, "penaltyMinutes"), pm: mean(g, "plusMinus"), ppp: mean(g, "powerPlayGoals") + mean(g, "powerPlayAssists"), ppa: mean(g, "powerPlayAssists")}); const x = pool.at(-1); x.gls = (x.goals + 2 * x.sGoals) / 3; x.net = x.close + x.tip;
  }
  return pool;
}

const SAY = {pts: "Points", gls: "Goals", ast: "Assists", ppp: "Power play points", sOn: "Shots on goal", closeG: "Shots at the net", close: "Of his shots are at the net", shPct: "Of shots on goal score", slap: "Of his shots are slap shots", slapG: "Slap shots", toi: "Ice time", tip: "Of his shots are tips", svp: "Of shots saved", win: "Of starts won", so: "Shutouts", saG: "Shots faced", gaa: "Goals allowed"};
const n1 = v => v.toFixed(1), n2 = v => v.toFixed(2);
const SK = [["SHOT", "sOn", 0, "Shooting", x => n1(x.sOn) + " shots"], ["GOAL", "gls", 0, "Scoring", x => n2(x.gls) + " goals"], ["PASS", "ast", 0, "Passing", x => n2(x.ast) + " assists"], ["PP", "ppp", 0, "Power play", x => n2(x.ppp) + " points"], ["ICE", "toi", 0, "Ice time", x => Math.round(x.toi) + " minutes"]];
// gls = goals a game, season counted twice as much as the last 20, because goals come in streaks. net = share of his shots from the crease plus tips.
export const NHL = {
  f: {ok: x => x.toi >= 12, star: x => x.pts + .5 * x.gls, stars: 8, rate: SK, say: SAY,
    proof: {"Generational Talent": ["pts", "gls", "ast"], "Power Forward": ["%close", "sOn", "gls"], "Total Package": ["gls", "ast", "pts"], "Puck Wizard": ["ast", "ppp"], "One-Timer Threat": ["%slap", "%shPct", "gls"], "Playmaker": ["ast", "ppp", "pts"], "Net-Front Menace": ["%close", "%tip", "closeG", "%shPct"], "Sniper": ["%shPct", "gls", "sOn"], "Clinical Finisher": ["%shPct", "gls"], "Volume Shooter": ["sOn", "gls", "toi"], "Pure Scorer": ["%shPct", "gls"]},
    name: (x, p) => x.pts >= 1.5 && x.gls >= .5 ? "Generational Talent" : x.close >= .33 && x.sOn >= 2.6 && x.pim >= 1.1 ? "Power Forward" : x.net >= .7 && x.close >= .4 && x.gls >= .28 ? "Net-Front Menace" : (x.gls >= .44 && x.ast >= .72) || (x.gls >= .36 && x.ast >= 1) ? "Total Package"
      : x.ast >= .95 ? "Puck Wizard" : x.slap >= .2 && x.gls >= .33 && x.ppShare >= .2 ? "One-Timer Threat" : x.ast >= .62 && x.ast >= 1.6 * x.gls ? "Playmaker"
      : x.net >= .62 && x.close >= .33 && x.gls >= .22 ? "Net-Front Menace" : x.gls >= .44 && x.dist >= 25 ? "Sniper" : x.conv >= .14 && x.gls >= .33 ? "Clinical Finisher" : x.sOn >= 2.9 ? "Volume Shooter" : x.gls >= .4 && x.ast <= 1.15 * x.gls ? "Pure Scorer" : null,
    badges: [["lamp", "gls", x => x.gls >= .4], ["tape", "ast", x => x.ast >= .6], ["green", "sOn", x => x.sOn >= 2.8], ["crease", "closeG", x => x.net >= .5], ["manup", "ppp", x => x.ppp >= .35], ["rocket", "slapG", x => x.slap >= .18]],
    backs: {"Generational Talent": ["lamp", "tape", "manup"], "Power Forward": ["crease", "green"], "Total Package": ["tape", "lamp", "manup"], "Puck Wizard": ["tape"], "One-Timer Threat": ["rocket", "lamp"], "Playmaker": ["tape"], "Net-Front Menace": ["crease"], "Sniper": ["lamp"], "Clinical Finisher": ["lamp"], "Volume Shooter": ["green"], "Pure Scorer": ["lamp"]}},
  d: {ok: x => x.toi >= 16, star: x => x.pts, stars: 3, rate: SK, say: SAY,
    proof: {"Blue Line Bomber": ["%slap", "slapG", "sOn"], "Franchise Defenseman": ["pts", "toi"], "Power Play QB": ["ppp", "ast"], "Shoot-First D-Man": ["sOn", "gls", "%slap"], "Puck Mover": ["ast", "ppp"], "Minute Muncher": ["toi", "sOn"]},
    name: x => x.slapG >= 1.1 && x.slap >= .3 && x.sOn >= 2 && x.sGoals >= .2 ? "Blue Line Bomber" : x.pts >= 1.1 && x.toi >= 23 ? "Franchise Defenseman" : x.toi >= 24.3 && x.pts < .66 ? "Minute Muncher" : x.ppp >= .3 && x.ast >= .6 ? "Power Play QB" : x.sOn >= 2.35 ? "Shoot-First D-Man" : x.ast >= .5 && (x.ppp >= .1 || x.sOn >= 1.5) ? "Puck Mover" : x.toi >= 23.5 ? "Minute Muncher" : null,
    badges: [["tape", "ast", x => x.ast >= .55], ["rocket", "slapG", x => x.slapG >= 1], ["green", "sOn", x => x.sOn >= 2.2], ["manup", "ppp", x => x.ppp >= .3], ["iron", "toi", x => x.toi >= 24]],
    backs: {"Blue Line Bomber": ["rocket", "green"], "Franchise Defenseman": ["tape", "manup", "iron"], "Power Play QB": ["manup", "tape"], "Shoot-First D-Man": ["green"], "Puck Mover": ["tape"], "Minute Muncher": ["iron"]}},
  g: {ok: x => x.n >= 10, star: x => x.svp, stars: 2, say: SAY, digits: {svp: 1}, proof: {"Brick Wall": ["%svp", "%win"], "Shutout Artist": ["so", "%svp", "%win"], "Winning Machine": ["%win", "%svp"], "Game Stealer": ["%svp", "saG", "%win"]}, rate: [["SV%", "svp", 0, "Save rate", x => (100 * x.svp).toFixed(1) + "% saved"], ["GAA", "gaa", 1, "Goals against", x => n2(x.gaa) + " a game"], ["WORK", "saG", 0, "Workload", x => Math.round(x.saG) + " shots faced"], ["WINS", "win", 0, "Winning", x => Math.round(100 * x.win) + "% of starts"], ["SHO", "so", 0, "Shutouts", x => x.so + " in his last " + x.n]],
    name: x => x.svp >= .912 && x.n >= 12 ? "Brick Wall" : x.so >= 3 ? "Shutout Artist" : x.win >= .68 && x.svp >= .9 ? "Winning Machine" : x.svp >= .905 && x.saG >= 26 ? "Game Stealer" : null,
    badges: [["wall", "svp", x => x.svp >= .91 && x.n >= 12], ["donut", "so", x => x.so >= 3], ["dub", "win", x => x.win >= .7]], backs: {"Brick Wall": ["wall"], "Shutout Artist": ["donut"], "Winning Machine": ["dub", "wall"], "Game Stealer": ["wall"]}}
};
const COUSINS = [["Generational Talent", "Total Package", "Sniper", "Pure Scorer", "Clinical Finisher", "One-Timer Threat"], ["Puck Wizard", "Playmaker", "Total Package"], ["Franchise Defenseman", "Power Play QB", "Puck Mover"], ["Brick Wall", "Game Stealer"]];
// Six looks at his last 20 games, each one ending a game earlier. Shot habits come from the whole season.
export function buildNhl(cache, profiles) { const diet = nhlDiet(profiles); return build(Array.from({length: LOOKS}, (_, i) => look(nhlPool(cache.playerLogs, cache.rosters, diet, i), NHL)), NHL, COUSINS); }

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const now = new Date(), players = buildNhl(JSON.parse(fs.readFileSync("player-cache.json", "utf8")), JSON.parse(fs.readFileSync("shot-profiles/nhl.json", "utf8")));
  if (Object.keys(players).length < 40) throw Error("Too few NHL players named (" + Object.keys(players).length + "). Keeping the last file.");
  fs.writeFileSync("brain/archetypes-nhl.json", JSON.stringify({version: 1, generatedAt: now.toISOString(), labels: labels(NHL), players}) + "\n");
  console.log("NHL archetypes: " + Object.keys(players).length);
}
