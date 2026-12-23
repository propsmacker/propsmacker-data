// Leaderboards: hottest players, longest streaks and P$'s best calls, for the site's Leaderboards tab.
// Writes brain/leaderboards.json. Runs after each pick snapshot and each grading run.
//  - streaks: today's props, counted against today's line over the player's recent games (newest first);
//             one row per player, their best streak.
//  - calls:   P$'s own graded record on one player + prop + side, over the last WINDOW days.
//  - players: P$'s graded record on a player across all their props, over the same window.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {verifiedResult, gradeValue} from "./grade-picks.mjs";

export const WINDOW_DAYS = 30, MIN_CALLS = 6, MIN_PLAYER = 12, MIN_STREAK = 5, MIN_GAMES = 5, KEEP = 25;
// "Hottest" has to mean winning: nobody under 60% makes the calls or players boards.
export const MIN_RATE = .6;
// NFL plays once a week, so its boards need fewer games to fill.
export const MIN = lg => lg === "nfl" ? {calls: 3, player: 8, games: 3} : {calls: MIN_CALLS, player: MIN_PLAYER, games: MIN_GAMES};
// Keep the best KEEP rows in each league, so every sport has a board.
export const perLeague = rows => { const c = {}; return rows.filter(r => (c[r.lg] = (c[r.lg] || 0) + 1) <= KEEP); };
const DAY = /^(\d{4}-\d\d-\d\d)\.json$/;

export function etDate(ms) {
  return new Intl.DateTimeFormat("en-CA", {timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date(ms));
}
const minus = (d, n) => new Date(Date.parse(d + "T12:00:00Z") - n * 864e5).toISOString().slice(0, 10);
const shown = p => p && !p.features?.researchOnly;

// How many of the newest games in a row beat the line in the pick's direction.
export function lineStreak(p) {
  const v = (p.features?.trendValues || []).filter(Number.isFinite);
  let s = 0;
  for (const x of v) { if (gradeValue(x, p.line, p.dir) === "W") s++; else break; }
  const l10 = v.slice(0, 10);
  return {streak: s, hits10: l10.filter(x => gradeValue(x, p.line, p.dir) === "W").length, n10: l10.length, recent: l10};
}

// later: NFL picks for games later this week. They're already up on the site, so a hot one counts now, not just on game day.
export function buildStreaks(todayLog, nowMs, later = []) {
  const best = new Map();
  for (const p of [...Object.values(todayLog?.picks || {}), ...later]) {
    if (!shown(p) || !Number.isFinite(p.line) || !p.n) continue;
    if (p.time && Date.parse(p.time) < nowMs - 4 * 36e5) continue; // game long started
    const s = lineStreak(p);
    if (s.streak < MIN_STREAK) continue;
    const key = [p.lg, p.pid || p.n].join("|"); // one row per player: their best streak today
    const row = {lg: p.lg, n: p.n, team: p.team || null, opp: p.opp || null, ha: p.ha || null, time: p.time || null,
      label: p.label || p.k, dir: p.dir, line: p.line, streak: s.streak, hits10: s.hits10, n10: s.n10, recent: s.recent,
      rating: p.rating || null, top: !!p.top};
    const old = best.get(key);
    if (!old || row.streak > old.streak || (row.streak === old.streak && row.hits10 > old.hits10)) best.set(key, row);
  }
  return perLeague([...best.values()].sort((a, b) => b.streak - a.streak || b.hits10 / (b.n10 || 1) - a.hits10 / (a.n10 || 1) || (b.top - a.top)));
}

// pairs: [{date, p, r}] graded and verified, oldest first.
export function buildCalls(pairs) {
  const calls = new Map(), players = new Map();
  for (const {date, p, r} of pairs) {
    if (r.r !== "W" && r.r !== "L") continue;
    const win = r.r === "W";
    const ck = [p.lg, p.pid || p.n, p.label || p.k, p.dir].join("|");
    const c = calls.get(ck) || {lg: p.lg, n: p.n, team: p.team || null, label: p.label || p.k, dir: p.dir, w: 0, l: 0, streak: 0, form: [], last: null};
    win ? c.w++ : c.l++;
    c.streak = win ? (c.streak > 0 ? c.streak + 1 : 1) : (c.streak < 0 ? c.streak - 1 : -1);
    c.form.push(win ? "W" : "L"); c.last = date; if (p.team) c.team = p.team;
    calls.set(ck, c);
    const pk = [p.lg, p.pid || p.n].join("|");
    const q = players.get(pk) || {lg: p.lg, n: p.n, team: p.team || null, w: 0, l: 0, games: new Set(), last: null};
    win ? q.w++ : q.l++; q.games.add(p.eid || date); q.last = date; if (p.team) q.team = p.team;
    players.set(pk, q);
  }
  const rate = o => o.w / (o.w + o.l);
  const callRows = [...calls.values()].filter(c => c.w + c.l >= MIN(c.lg).calls && rate(c) >= MIN_RATE)
    .map(c => ({...c, form: c.form.slice(-10)}))
    .sort((a, b) => rate(b) - rate(a) || (b.w + b.l) - (a.w + a.l) || b.streak - a.streak);
  const playerRows = [...players.values()].filter(q => q.w + q.l >= MIN(q.lg).player && q.games.size >= MIN(q.lg).games && rate(q) >= MIN_RATE)
    .map(q => ({lg: q.lg, n: q.n, team: q.team, w: q.w, l: q.l, games: q.games.size, last: q.last}))
    .sort((a, b) => rate(b) - rate(a) || (b.w + b.l) - (a.w + a.l));
  return {calls: perLeague(callRows), players: perLeague(playerRows)};
}

// Jersey numbers for every rostered player, including teams that are off today. Missing file = no numbers, never a failure.
export function jerseyNumbers(repo) {
  const out = new Map();
  try {
    const rosters = JSON.parse(fs.readFileSync(path.join(repo, "player-cache.json"), "utf8")).rosters || {};
    for (const [team, r] of Object.entries(rosters)) for (const p of r.ppl || []) if (p.n && p.j) out.set(team.replace(/\d+$/, "") + "|" + p.n, String(p.j));
  } catch {}
  return out;
}

export function buildLeaderboards(repo, nowMs = Date.now()) {
  const today = etDate(nowMs), from = minus(today, WINDOW_DAYS);
  const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
  const pairs = [];
  for (const f of fs.readdirSync(path.join(repo, "picks-results")).filter(f => DAY.test(f)).sort()) {
    const date = f.slice(0, 10);
    if (date < from || date >= today) continue;
    const lp = path.join(repo, "picks-log", f);
    if (!fs.existsSync(lp)) continue;
    const log = read(lp).picks || {}, res = read(path.join(repo, "picks-results", f)).results || {};
    for (const [k, r] of Object.entries(res)) if (shown(log[k]) && verifiedResult(r)) pairs.push({date, p: log[k], r});
  }
  const logs = fs.readdirSync(path.join(repo, "picks-log")).filter(f => DAY.test(f) && f.slice(0, 10) <= today).sort();
  const slate = logs.length ? logs[logs.length - 1].slice(0, 10) : null;
  const todayLog = slate === today ? read(path.join(repo, "picks-log", slate + ".json")) : null;
  const {calls, players} = buildCalls(pairs);
  const later = fs.readdirSync(path.join(repo, "picks-log")).filter(f => DAY.test(f) && f.slice(0, 10) > today && f.slice(0, 10) <= minus(today, -6))
    .flatMap(f => Object.values(read(path.join(repo, "picks-log", f)).picks || {})).filter(p => p.lg === "nfl");
  const streaks = buildStreaks(todayLog, nowMs, later), nums = jerseyNumbers(repo);
  for (const r of [...streaks, ...calls, ...players]) { const j = nums.get(r.lg + "|" + r.n); if (j) r.j = j; }
  return {version: 1, generatedAt: new Date(nowMs).toISOString(), slate: todayLog ? today : null, from, through: minus(today, 1),
    rules: {windowDays: WINDOW_DAYS, minStreak: MIN_STREAK, min: {nba: MIN("nba"), nhl: MIN("nhl"), nfl: MIN("nfl")}},
    slateLeagues: [...new Set(Object.values(todayLog?.picks || {}).filter(shown).map(p => p.lg))].sort(),
    streaks, calls, players};
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const repo = process.cwd();
  const out = buildLeaderboards(repo);
  fs.mkdirSync(path.join(repo, "brain"), {recursive: true});
  fs.writeFileSync(path.join(repo, "brain/leaderboards.json"), JSON.stringify(out) + "\n");
  console.log(`Leaderboards: ${out.streaks.length} streaks on ${out.slate || "no slate"}, ${out.calls.length} calls, ${out.players.length} players (${out.from} to ${out.through}).`);
}
