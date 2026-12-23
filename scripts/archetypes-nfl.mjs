// NFL player archetypes. Same idea as the NBA ones: the name has to sound like him to a fan, and unclear means no name.
// Free public season data from nflverse (CC BY 4.0): weekly stats, Next Gen Stats, Pro Football Reference charting. Never touches a pick's rating.
import {parseCSV} from "./nfl-snaps.mjs";
import {gunzipSync} from "node:zlib";
import fs from "node:fs";
import {pathToFileURL} from "node:url";
import {look, build, labels, LOOKS} from "./archetype-engine.mjs";
const BASE = "https://github.com/nflverse/nflverse-data/releases/download/";
const N = v => { const n = Number(v); return v === "" || v == null || !Number.isFinite(n) ? 0 : n; };
export const GROUP = p => p === "QB" ? "qb" : p === "RB" || p === "FB" ? "rb" : p === "WR" ? "wr" : p === "TE" ? "te" : p === "K" ? "k" : null;

export async function loadNfl(season, get) {
  const text = get || (async f => { const r = await fetch(BASE + f, {signal: AbortSignal.timeout(120000)}); if (!r.ok) throw Error(f + " " + r.status); const b = Buffer.from(await r.arrayBuffer()); return (f.endsWith(".gz") ? gunzipSync(b) : b).toString("utf8"); });
  const [weeks, ids, ngsRec, ngsRush, ngsPass, brk] = await Promise.all(["stats_player/stats_player_week_" + season + ".csv", "players/players.csv", "nextgen_stats/ngs_receiving.csv.gz", "nextgen_stats/ngs_rushing.csv.gz", "nextgen_stats/ngs_passing.csv.gz", "pfr_advstats/advstats_week_rush_" + season + ".csv"].map(async f => parseCSV(await text(f))));
  const full = rows => Object.fromEntries(rows.filter(r => +r.season === season && r.season_type === "REG" && +r.week === 0).map(r => [r.player_gsis_id, r]));
  return {weeks: weeks.filter(r => r.season_type === "REG" && GROUP(r.position)), ids, rec: full(ngsRec), rush: full(ngsRush), pass: full(ngsPass), brk};
}

// Season totals per player, leaving out his `drop`-th most recent game (null = keep them all).
export function nflPool(d, drop = null) {
  const espn = {}, pfr = {}, by = {}, brk = {}, lbs = {};
  for (const p of d.ids) if (p.gsis_id) { espn[p.gsis_id] = p.espn_id; lbs[p.gsis_id] = N(p.weight); pfr[p.pfr_id] = p.gsis_id; }
  for (const r of d.brk) { const id = pfr[r.pfr_player_id]; if (id) (brk[id] ||= {})[r.week] = r; }
  for (const r of d.weeks) (by[r.player_id] ||= []).push(r);
  const pool = [];
  for (const [id, all] of Object.entries(by)) {
    const played = all.filter(r => N(r.attempts) + N(r.carries) + N(r.targets) + N(r.fg_att) + N(r.pat_att) > 0).sort((a, b) => b.week - a.week), g = drop == null ? played : played.filter((_, i) => i !== drop), n = g.length;
    if (!espn[id] || !n) continue;
    const s = k => g.reduce((a, r) => a + N(r[k]), 0), b = k => g.reduce((a, r) => a + N(brk[id]?.[r.week]?.[k]), 0), pos = GROUP(all[0].position);
    const att = s("attempts"), car = s("carries"), tgt = s("targets"), rec = s("receptions"), q = d.pass[id], c = d.rec[id], u = d.rush[id];
    const share = g.reduce((a, r) => a + N(r.target_share), 0) / n;
    pool.push({id: String(espn[id]), name: all[0].player_display_name, team: g[0].team, pos, n, att, car, tgt, rec, lbs: lbs[id],
      passYds: s("passing_yards") / n, passTd: s("passing_tds") / n, allTd: (s("passing_tds") + s("rushing_tds")) / n, intRate: s("passing_interceptions") / (att || 1), safe: 1 - s("passing_interceptions") / (att || 1), cmp: s("completions") / (att || 1), passEpa: s("passing_epa") / (att + s("sacks_suffered") || 1), adot: s("passing_air_yards") / (att || 1), deep: s("passing_20") / n, deepRate: s("passing_20") / (att || 1), cpoe: N(q?.completion_percentage_above_expectation), ttt: N(q?.avg_time_to_throw), sacks: s("sacks_suffered") / (att || 1),
      rush: s("rushing_yards") / n, carG: car / n, ypc: s("rushing_yards") / (car || 1), contact: b("rushing_yards_after_contact") / (b("rushing_yards_after_contact") + b("rushing_yards_before_contact") || 1), rushTd: s("rushing_tds") / n, boom: s("rushing_10") / (car || 1), homer: s("rushing_20") / n, homerRate: s("rushing_20") / (car || 1), yac: b("rushing_yards_after_contact") / (b("carries") || 1), brk: b("rushing_broken_tackles") / (b("carries") || 1), ryoe: N(u?.rush_yards_over_expected_per_att), box: N(u?.percent_attempts_gte_eight_defenders), rushEpa: s("rushing_epa") / (car || 1), rush1d: s("rushing_first_downs") / (car || 1),
      recYds: s("receiving_yards") / n, recG: rec / n, tgtG: tgt / n, share, ayShare: g.reduce((a, r) => a + N(r.air_yards_share), 0) / n, catchPct: rec / (tgt || 1), dot: s("receiving_air_yards") / (tgt || 1), ypr: s("receiving_yards") / (rec || 1), firstRate: s("receiving_first_downs") / (rec || 1), bigRate: s("receiving_20") / (rec || 1), yacShare: s("receiving_yards_after_catch") / (s("receiving_yards") || 1), yacR: s("receiving_yards_after_catch") / (rec || 1), yacG: s("receiving_yards_after_catch") / n, bigC: s("receiving_20") / n, recTd: s("receiving_tds") / n, fd: s("receiving_first_downs") / n, sep: N(c?.avg_separation), tight: N(c?.avg_separation) > 0 && N(c?.avg_separation) <= 2.45 ? s("receiving_yards") / n : 0, // yards a game with a defender on him
       cushion: N(c?.avg_cushion), yacOE: N(c?.avg_yac_above_expectation),
      td: (s("rushing_tds") + s("receiving_tds")) / n, scrim: (s("rushing_yards") + s("receiving_yards")) / n, fgm: s("fg_made"), fga: s("fg_att"), fgaG: s("fg_att") / n, ptsG: (3 * s("fg_made") + s("pat_made")) / n, fgPct: s("fg_made") / (s("fg_att") || 1), fg50: s("fg_made_50_59") + s("fg_made_60_"), fg50pct: (s("fg_made_50_59") + s("fg_made_60_")) / (s("fg_made_50_59") + s("fg_made_60_") + s("fg_missed_50_59") + s("fg_missed_60_") || 1), fg50a: s("fg_made_50_59") + s("fg_made_60_") + s("fg_missed_50_59") + s("fg_missed_60_"), fgLong: Math.max(0, ...g.map(r => N(r.fg_long)))});
  }
  return pool;
}

const f1 = v => v.toFixed(1), pc = v => Math.round(100 * v) + "%";
const CATCH = {
  proof: {"Uncoverable": ["%share", "recYds", "%firstRate"], "Matchup Nightmare": ["%share", "recYds", "%bigRate"], "Deep Threat": ["%bigRate", "bigC", "dot"], "Seam Stretcher": ["%bigRate", "dot", "bigC"], "YAC Monster": ["%yacShare", "yacR", "%catchPct"], "Route Technician": ["%share", "sep", "%firstRate", "recG", "%catchPct"], "Target Magnet": ["%share", "recG", "%firstRate"],
    "Red Zone Menace": ["recTd", "%catchPct", "%firstRate"], "Sure Hands": ["%catchPct", "sep", "recG"], "Security Blanket": ["%catchPct", "%share", "recG"], "Chain Mover": ["%firstRate", "%catchPct", "fd", "recG"], "Contested Catch King": ["%catchPct", "%firstRate", "tight", "dot"]},
  say: {share: "Of his team's targets", recYds: "Receiving yards", firstRate: "Of catches move the chains", bigRate: "Of catches go 20+ yards", bigC: "20+ yard catches", dot: "Target depth", yacShare: "Of his yards are after the catch", yacR: "Yards after catch", catchPct: "Of targets caught", sep: "Getting open", recG: "Catches", recTd: "Touchdown catches", fd: "First downs", tight: "Yards in tight coverage"},
  rate: [["DEEP", "bigC", 0, "Deep ball", x => f1(x.bigC) + " big catches"], ["HND", "catchPct", 0, "Hands", x => pc(x.catchPct) + " caught"], ["OPEN", "sep", 0, "Separation", x => x.sep ? f1(x.sep) + " yards open" : "Not tracked"], ["YAC", "yacR", 0, "After catch", x => f1(x.yacR) + " yards a catch"], ["TD", "recTd", 0, "Touchdowns", x => f1(x.recTd) + " a game"]],
  badges: [["burner", "bigC", x => x.bigC >= .9], ["yac", "yacR", x => x.yacR >= 6 && x.yacOE >= .4], ["magnet", "share", x => x.share >= .24], ["open", "sep", x => x.sep >= 3 && x.recG >= 3.5], ["paydirt", "recTd", x => x.recTd >= .5], ["glue", "catchPct", x => x.catchPct >= .72 && x.recG >= 3.5], ["mossed", "tight", x => x.tight >= 60], ["sticks", "fd", x => x.fd >= 3.2]],
  backs: {"Uncoverable": ["magnet", "burner", "open", "paydirt"], "Matchup Nightmare": ["burner", "magnet", "paydirt"], "Deep Threat": ["burner"], "Seam Stretcher": ["burner"], "YAC Monster": ["yac"], "Route Technician": ["open", "magnet"], "Target Magnet": ["magnet"], "Red Zone Menace": ["paydirt"], "Sure Hands": ["glue"], "Security Blanket": ["glue", "magnet"], "Chain Mover": ["sticks"], "Contested Catch King": ["mossed"]}
};
export const NFL = {
  qb: {ok: x => x.n >= 5 && x.att / x.n >= 18, star: x => x.passYds / 25 + 4 * x.passTd + x.rush / 10 + 6 * x.rushTd - 60 * x.intRate, stars: 3,
    proof: {"Human Cheat Code": ["rush", "allTd", "deep"], "Dual Threat": ["rush", "%rush1d", "%cmp"], "Surgeon": ["%cmp", "cpoe", "passEpa"], "Backyard Baller": ["rush", "deep", "%cmp"], "Deep Ball Artist": ["%deepRate", "deep"], "Gunslinger": ["%deepRate", "adot"], "Field General": ["%cmp", "passYds", "allTd", "safe"], "Game Manager": ["safe", "%cmp"]},
    say: {rush: "Rushing yards", allTd: "Touchdowns", deep: "20+ yard passes", rush1d: "Of runs get a first down", cmp: "Of passes completed", cpoe: "Accuracy", passEpa: "Efficiency", deepRate: "Of passes go 20+ yards", adot: "Throw depth", passYds: "Passing yards", safe: "Avoiding picks"},
    rate: [["ARM", "deep", 0, "Deep ball", x => f1(x.deep) + " big throws"], ["ACC", "cpoe", 0, "Accuracy", x => pc(x.cmp) + " completed"], ["RUN", "rush", 0, "Rushing", x => Math.round(x.rush) + (Math.round(x.rush) === 1 ? " yard" : " yards") + " a game"], ["TD", "allTd", 0, "Touchdowns", x => f1(x.allTd) + " a game"], ["BALL", "intRate", 1, "Ball security", x => (100 * x.intRate).toFixed(1) + "% picked off"]],
    // First line that fits wins.
    name: (x, p) => x.rush >= 30 && x.rushTd >= .5 && x.passEpa >= .08 ? "Human Cheat Code" : x.rush >= 26 ? "Dual Threat" : p("cpoe") >= .85 && p("passEpa") >= .8 ? "Surgeon"
      : x.ttt >= 3.1 && x.rush >= 18 ? "Backyard Baller" : p("deep") >= .75 && x.adot >= 8.3 ? "Deep Ball Artist" : x.intRate >= .029 && x.adot >= 8.5 ? "Gunslinger" : x.passYds >= 245 ? "Field General" : x.passYds < 230 && x.intRate <= .022 && x.adot < 7.6 ? "Game Manager" : null,
    badges: [["cannon", "deep", x => x.deep >= 3.3], ["laser", "cpoe", x => x.cpoe >= 2], ["wheels", "rush", x => x.rush >= 22], ["paydirt", "allTd", x => x.allTd >= 2], ["airit", "passYds", x => x.passYds >= 260], ["vault", "safe", x => x.intRate <= .014]],
    backs: {"Human Cheat Code": ["wheels", "paydirt"], "Dual Threat": ["wheels"], "Surgeon": ["laser"], "Backyard Baller": ["wheels", "cannon"], "Deep Ball Artist": ["cannon"], "Field General": ["airit", "laser"], "Gunslinger": ["cannon"], "Game Manager": ["vault"]}},
  rb: {ok: x => x.n >= 5 && x.car / x.n >= 6, star: x => x.scrim + 20 * x.td, stars: 3,
    proof: {"Human Cheat Code": ["scrim", "%boom", "td"], "Do-It-All Back": ["recYds", "scrim", "%catchPct"], "Wrecking Ball": ["%contact", "yac", "carG"], "Tackle Breaker": ["%contact", "yac", "%brk"], "Home Run Hitter": ["%boom", "homer"], "End Zone Magnet": ["td", "%rush1d", "carG"], "Pass-Catching Back": ["recYds", "%catchPct", "recG"], "Workhorse": ["carG", "%rush1d", "scrim"]},
    say: {scrim: "Total yards", boom: "Of runs go 10+ yards", td: "Touchdowns", recYds: "Receiving yards", catchPct: "Of targets caught", contact: "Of his yards are after contact", yac: "Yards after contact", brk: "Of runs break a tackle", homer: "20+ yard runs", carG: "Carries", rush1d: "Of runs get a first down", recG: "Catches"},
    rate: [["PWR", "yac", 0, "Power", x => f1(x.yac) + " after contact"], ["SPD", "homerRate", 0, "Breakaway", x => Math.round(x.homer * x.n) + (Math.round(x.homer * x.n) === 1 ? " run" : " runs") + " of 20+"], ["WORK", "carG", 0, "Workload", x => Math.round(x.carG) + " carries"], ["HND", "recYds", 0, "Receiving", x => Math.round(x.recYds) + " yards a game"], ["TD", "td", 0, "Touchdowns", x => f1(x.td) + " a game"]],
    name: (x, p) => x.rush >= 90 && x.recYds >= 30 ? "Human Cheat Code" : x.recYds >= 28 && x.carG >= 10 ? "Do-It-All Back" : x.carG >= 11 && (x.yac >= 2.1 || (x.lbs >= 225 && x.yac >= 1.95)) ? (x.lbs >= 220 ? "Wrecking Ball" : "Tackle Breaker")
      : x.homerRate >= .026 && x.homer >= .35 ? "Home Run Hitter" : x.rushTd >= .8 ? "End Zone Magnet" : x.recG >= 2.6 && x.carG < 13 ? "Pass-Catching Back" : x.carG >= 16 ? "Workhorse" : null,
    badges: [["bellcow", "carG", x => x.carG >= 16], ["truck", "yac", x => (x.yac >= 2.1 || (x.lbs >= 225 && x.yac >= 1.95)) && x.car >= 90], ["gone", "homer", x => x.homer >= .45], ["hands", "recYds", x => x.recYds >= 24], ["paydirt", "td", x => x.td >= .9]],
    backs: {"Human Cheat Code": ["gone", "paydirt", "bellcow", "hands"], "Do-It-All Back": ["hands", "gone"], "Wrecking Ball": ["truck"], "Tackle Breaker": ["truck"], "Home Run Hitter": ["gone"], "End Zone Magnet": ["paydirt"], "Pass-Catching Back": ["hands"], "Workhorse": ["bellcow"]}},
  wr: {ok: x => x.n >= 5 && x.tgtG >= 4, star: x => x.recYds + 25 * x.recTd, stars: 4, ...CATCH,
    name: x => x.recYds >= 90 && x.share >= .28 ? "Uncoverable" : x.yacR >= 6.5 && x.recG >= 3.2 ? "YAC Monster" : x.share >= .32 && !(x.sep >= 2.85 && x.recG >= 6) ? "Target Magnet" : x.sep > 0 && x.sep <= 2.4 && x.dot >= 11.5 && x.catchPct >= .6 && x.bigC < 1.4 && x.recG >= 4 ? "Contested Catch King"
      : x.dot >= 12.5 && x.bigC >= .85 ? "Deep Threat" : x.sep >= 2.85 && x.recG >= 5 ? "Route Technician" : x.share >= .26 ? "Target Magnet" : x.recTd >= .55 ? "Red Zone Menace" : x.catchPct >= .7 && x.dot < 10.5 && x.recG >= 3.4 ? "Sure Hands" : x.fd >= 2.3 && x.dot < 11 && x.recG >= 4 ? "Chain Mover" : null},
  te: {ok: x => x.n >= 5 && x.tgtG >= 3.5, star: x => x.recYds + 25 * x.recTd, stars: 1, ...CATCH,
    name: x => x.recYds >= 70 ? "Matchup Nightmare" : (x.yacR >= 6.5 && x.yacOE >= 1.4) || (x.yacR >= 7.5 && x.recG >= 3.4) ? "YAC Monster" : x.share >= .25 && x.recG >= 6 ? "Target Magnet" : x.recTd >= .55 ? "Red Zone Menace" : x.dot >= 8.7 && x.ypr >= 12 ? "Seam Stretcher" : x.recG >= 3.4 && x.catchPct >= .69 ? "Security Blanket" : null},
  k: {ok: x => x.n >= 7 && x.fga >= 14, star: x => x.fgPct, stars: 1,
    proof: {"Automatic": ["%fgPct", "ptsG", "%fg50pct"], "Big Leg": ["fg50", "%fg50pct", "ptsG"]}, say: {fgPct: "Of field goals made", ptsG: "Points", fg50pct: "From 50+ yards", fg50: "50+ yard makes"},
    rate: [["ACC", "fgPct", 0, "Accuracy", x => pc(x.fgPct) + " made"], ["LEG", "fg50", 0, "Leg", x => x.fg50 + " from 50+"], ["LONG", "fgLong", 0, "Longest", x => x.fgLong + " yards"], ["WORK", "fgaG", 0, "Attempts", x => f1(x.fgaG) + " a game"], ["PTS", "ptsG", 0, "Points", x => f1(x.ptsG) + " a game"]],
    name: x => x.fgPct >= .925 && x.fga >= 20 ? "Automatic" : x.fg50 >= 8 ? "Big Leg" : null,
    badges: [["ice", "fgPct", x => x.fgPct >= .925 && x.fga >= 20], ["bigleg", "fg50", x => x.fg50 >= 7]], backs: {"Automatic": ["ice"], "Big Leg": ["bigleg"]}}
};
const COUSINS = [["Wrecking Ball", "Tackle Breaker"], ["Deep Threat", "Contested Catch King"], ["Route Technician", "Target Magnet", "Uncoverable"], ["Sure Hands", "Chain Mover"], ["Deep Ball Artist", "Gunslinger", "Field General"], ["Human Cheat Code", "Do-It-All Back"], ["Home Run Hitter", "End Zone Magnet"], ["Target Magnet", "Security Blanket"]];
// Six looks: the whole season, then the season without each of his last five games.
export function buildNfl(d) { return build(Array.from({length: LOOKS}, (_, i) => look(nflPool(d, i ? i - 1 : null), NFL)), NFL, COUSINS); }

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const now = new Date(), season = now.getUTCMonth() < 7 ? now.getUTCFullYear() - 1 : now.getUTCFullYear(), players = buildNfl(await loadNfl(season));
  if (Object.keys(players).length < 40) throw Error("Too few NFL players named (" + Object.keys(players).length + "). Keeping the last file."); // early season or a broken source
  fs.writeFileSync("brain/archetypes-nfl.json", JSON.stringify({version: 1, generatedAt: now.toISOString(), season, source: "nflverse (CC BY 4.0)", labels: labels(NFL), players}) + "\n");
  console.log("NFL archetypes: " + Object.keys(players).length);
}
