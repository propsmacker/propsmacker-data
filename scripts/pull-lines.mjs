// Pulls Hard Rock lines from OddsPapi and saves a small lines.json
// that every Prop Smacker device reads (instead of calling OddsPapi itself).
// Normal runs use ONE OddsPapi request. Team/market name lookups are cached
// in lookups.json and only refreshed when something new shows up.
import fs from "node:fs";
import { benchmarkBudget, compareBooks, matchProps, pinnacleProps, pinnacleGameLines } from "./pinnacle-benchmark.mjs";
import { saveRows } from "./pinnacle-ledger.mjs";
import { upcomingFixtures, justStarted } from "./upcoming-fixtures.mjs";
import { etDay, startsFor, readEspn, planDay, dayBudget } from "./pull-planner.mjs";

const KEY = process.env.ODDSPAPI_KEY?.trim();
const BOOK = process.env.BOOKMAKER || "hardrockbet";
const MONTHLY_CAP = Number(process.env.MONTHLY_CAP || 240); // free plan = 250
const DAYS_AHEAD = Number(process.env.DAYS_AHEAD || 3);
const API = "https://api.oddspapi.io/v4";
const LEAGUES = ["NBA", "NFL", "NHL", "MLB"];

if (!KEY) { console.error("Missing ODDSPAPI_KEY secret"); process.exit(1); }

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
};

// opens["fixtureId|statType|player"] = [line, overDecimal, underDecimal, firstSeenISO]
export function buildOpens(games, prevOpens, nowIso) {
  const opens = {};
  for (const g of games) {
    const best = {};
    for (const [type, line, name, over, under] of g.props || []) {
      const key = g.id + "|" + type + "|" + name, gap = Math.abs(over - under);
      if (!best[key] || gap < best[key].gap) best[key] = { line, over, under, gap };
    }
    for (const [key, b] of Object.entries(best)) opens[key] = prevOpens[key] || [b.line, b.over, b.under, nowIso];
  }
  return opens;
}

// --- request budget (resets each month) ---
const month = new Date().toISOString().slice(0, 7);
let usage = readJson("usage.json", { month, calls: 0 });
if (usage.month !== month) usage = { month, calls: 0 };
// Where the count stood when today began, so the planner can share out the month (pull-planner.mjs).
if (usage.day !== etDay(Date.now())) { usage.day = etDay(Date.now()); usage.dayStart = usage.calls; }

async function api(path, params = {}) {
  if (usage.calls >= MONTHLY_CAP) throw new Error(`Monthly cap of ${MONTHLY_CAP} calls reached`);
  const qs = new URLSearchParams({ ...params, apiKey: KEY });
  usage.calls++;
  const res = await fetch(`${API}/${path}?${qs}`);
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  await new Promise(r => setTimeout(r, 1100)); // OddsPapi cooldown
  return res.json();
}

// --- one-time: league IDs (cached in tournaments.json) ---
// NBA Cup knockout games (and the Cup final) can sit under their own OddsPapi
// tournament instead of plain "NBA". They're treated as NBA games everywhere else.
const isNbaCup = (name) => /^NBA\b.*\b(CUP|IN-SEASON)\b/.test(name);

async function addNbaCup(cached) {
  const sports = await api("sports");
  const bball = sports.find(s => String(s.sportName || s.slug || "").toLowerCase() === "basketball");
  if (!bball) return cached;
  const ts = await api("tournaments", { sportId: bball.sportId });
  const extra = [];
  for (const t of ts) {
    const name = String(t.tournamentName || "").toUpperCase();
    const usa = /usa|united states/i.test(`${t.categoryName} ${t.categorySlug}`);
    if (usa && /^NBA\b/.test(name)) console.log(`Basketball tournament: ${t.tournamentId} ${name}`);
    if (usa && isNbaCup(name) && !cached.some(c => c.id === t.tournamentId))
      extra.push({ id: t.tournamentId, league: "NBA", cup: true });
  }
  console.log(extra.length ? `Added NBA Cup tournament(s): ${extra.map(e => e.id).join(", ")}` : "No separate NBA Cup tournament found.");
  return [...cached, ...extra];
}

async function leagueIds() {
  let cached = readJson("tournaments.json", null);
  if (cached?.length && !cached.some(c => c.cupChecked)) {
    // One-time check (2 calls) for a separate NBA Cup tournament.
    cached = await addNbaCup(cached);
    cached.push({ cupChecked: new Date().toISOString().slice(0, 10) });
    fs.writeFileSync("tournaments.json", JSON.stringify(cached, null, 2));
  }
  if (cached?.length) return cached.filter(c => c.id != null);
  const sports = await api("sports");
  const wanted = ["basketball", "american football", "ice hockey", "baseball"];
  const found = [];
  for (const s of sports.filter(s => wanted.includes(String(s.sportName || s.slug || "").toLowerCase()))) {
    const ts = await api("tournaments", { sportId: s.sportId });
    for (const t of ts) {
      const name = String(t.tournamentName || "").toUpperCase();
      const usa = /usa|united states/i.test(`${t.categoryName} ${t.categorySlug}`);
      if (usa && LEAGUES.includes(name)) found.push({ id: t.tournamentId, league: name });
      else if (usa && isNbaCup(name)) found.push({ id: t.tournamentId, league: "NBA", cup: true });
    }
  }
  if (!found.length) throw new Error("Could not find NBA/NFL/NHL/MLB league IDs");
  fs.writeFileSync("tournaments.json", JSON.stringify(found, null, 2));
  return found;
}

// --- team + market names (cached in lookups.json) ---
const lookups = readJson("lookups.json", { teams: {}, markets: {}, teamSports: [] });

async function refreshTeams(sportIds) {
  for (const id of sportIds) {
    const teams = await api("participants", { sportId: id });
    Object.assign(lookups.teams, teams);
    if (!lookups.teamSports.includes(id)) lookups.teamSports.push(id);
  }
}

async function refreshMarkets(sportIds) {
  const all = await api("markets");
  lookups.markets = {};
  for (const m of all) {
    if (!sportIds.includes(m.sportId)) continue;
    lookups.markets[m.marketId] = {
      name: m.marketName,
      prop: !!m.playerProp,
      period: m.period,
      line: m.handicap ?? null,
      type: m.marketType ?? null,
      outcomes: Object.fromEntries((m.outcomes || []).map(o => [o.outcomeId, o.outcomeName])),
    };
  }
}

try {
  const leagues = await leagueIds();
  const leagueOf = Object.fromEntries(leagues.map(l => [String(l.id), l.league]));
  const fixtures = await api("odds-by-tournaments", {
    bookmaker: BOOK,
    tournamentIds: leagues.map(l => l.id).join(","),
    oddsFormat: "american",
  });

  const cutoff = Date.now() + DAYS_AHEAD * 864e5;
  const live = upcomingFixtures(fixtures, BOOK, cutoff); // games that have started are left out

  // Look up names only when we see something new (keeps calls low).
  const sportIds = [...new Set(live.map(f => f.sportId))];
  const today = new Date().toISOString().slice(0, 10);
  const teamGaps = [...new Set(live
    .filter(f => !lookups.teams[f.participant1Id] || !lookups.teams[f.participant2Id])
    .map(f => f.sportId))];
  if (teamGaps.length && lookups.teamsChecked !== today) {
    await refreshTeams(teamGaps);
    lookups.teamsChecked = today;
  }
  const missingMarket = live.some(f => Object.keys(f.bookmakerOdds[BOOK].markets || {})
    .some(id => !lookups.markets[id] || !("type" in lookups.markets[id])));
  const oldFormat = Object.values(lookups.markets).some(m => !("type" in m));
  if (missingMarket && (lookups.marketsChecked !== today || oldFormat)) {
    await refreshMarkets(sportIds);
    lookups.marketsChecked = today;
  }

  // Slim format for game lines: markets[name] = [[outcome, player, line, odds], ...]
  // Player props go in props: [[statType, line, player, overDecimal, underDecimal], ...]
  // (only lines where Hard Rock offers both Over and Under — what Prop Smacker uses).
  const games = live.map(f => {
    const markets = {}, marketPeriods = {}, props = [];
    for (const [mid, m] of Object.entries(f.bookmakerOdds[BOOK].markets || {})) {
      if (m.marketActive === false) continue;
      const info = lookups.markets[mid];
      if (info?.prop) {
        if (info.period !== "result" || !info.type) continue;
        const byPlayer = {};
        for (const [oid, o] of Object.entries(m.outcomes || {})) {
          const side = info.outcomes?.[oid];
          if (side !== "Over" && side !== "Under") continue;
          for (const p of Object.values(o.players || {})) {
            if (p.active === false || !p.playerName || !(p.price > 1)) continue;
            (byPlayer[p.playerName] ||= {})[side] = p.price;
          }
        }
        for (const [nm, pr] of Object.entries(byPlayer))
          if (pr.Over && pr.Under) props.push([info.type, info.line, nm, pr.Over, pr.Under]);
        continue;
      }
      const rows = [];
      for (const [oid, o] of Object.entries(m.outcomes || {})) {
        for (const p of Object.values(o.players || {})) {
          if (p.active === false || !p.priceAmerican) continue;
          rows.push([info?.outcomes?.[oid] ?? oid, p.playerName || null, info?.line ?? null, p.priceAmerican]);
        }
      }
      const name = info?.name ?? `market ${mid}`;
      if (rows.length) {
        (markets[name] ||= []).push(...rows);
        const period=info?.period||"unknown";
        const values=marketPeriods[name]||=[];
        if(!values.includes(period))values.push(period);
      }
    }
    return {
      id: f.fixtureId,
      league: leagueOf[String(f.tournamentId)] || null,
      sportId: f.sportId,
      start: f.startTime,
      live: f.statusId === 1,
      home: lookups.teams[f.participant1Id] || null,
      away: lookups.teams[f.participant2Id] || null,
      markets,
      marketPeriods,
      props,
    };
  }).sort((a, b) => a.start.localeCompare(b.start));

  // Opening lines: the first main line (closest Over/Under prices) we saw for each
  // player prop, kept until the game drops off. Lets P$ show "line moving against".
  const updatedAt = new Date().toISOString();
  const prev = readJson("lines.json", {}), prevOpens = prev.opens || {};
  const opens = buildOpens(games, prevOpens, updatedAt);
  const out = { updated: updatedAt, bookmaker: BOOK, games, opens, recent: justStarted(prev, games) };
  fs.writeFileSync("lines.json", JSON.stringify(out));
  // Save today's start times and pull plan. Games leave the feed once they start, so the planner needs these.
  try {
    const day = etDay(Date.now()), starts = startsFor(day, out, readJson("pull-plan.json", null), readEspn());
    fs.writeFileSync("pull-plan.json", JSON.stringify({ day, starts, pulls: planDay(day, starts, dayBudget(usage, Date.now(), MONTHLY_CAP).total).map(p => ({ at: new Date(p.at).toISOString(), why: p.why })) }, null, 1) + "\n");
  } catch (e) { console.log("Pull plan not saved: " + e.message); }
  const mb = (fs.statSync("lines.json").size / 1e6).toFixed(2);
  console.log(`Saved ${games.length} games (${mb} MB). Calls this month: ${usage.calls}/${MONTHLY_CAP}`);
  // Opt-in only. Hard Rock always publishes first, and its future schedule keeps priority.
  if (process.env.PINNACLE_CHECK === "true") {
    if (BOOK !== "hardrockbet" || !benchmarkBudget(usage.calls, MONTHLY_CAP)) {
      console.log("Pinnacle benchmark skipped: reserved Hard Rock budget or unsupported primary book.");
    } else {
      const now = Date.now();
      const ids = [...new Set(live.filter(f => f.statusId === 0 && Date.parse(f.startTime)>now).map(f => f.tournamentId))].slice(0,3);
      if (!ids.length) console.log("Pinnacle benchmark skipped: no upcoming Hard Rock fixtures.");
      else try {
        const reference = await api("odds-by-tournaments", {bookmaker:"pinnacle",tournamentIds:ids.join(","),oddsFormat:"american"});
        const report = compareBooks(live, reference, lookups.markets, BOOK, now);
        console.log("Pinnacle benchmark (aggregate, research only):", JSON.stringify(report));
        // Pregame pull: keep each matched prop's Pinnacle and Hard Rock no-vig chance (encrypted, research only).
        if (process.env.PINNACLE_LEDGER === "true") {
          // Matched props first, then Pinnacle-only lines (Hard Rock posted a different number) and Pinnacle's main game lines.
          const matched = matchProps(live, reference, lookups.markets, BOOK, now);
          let extra = [], games = [];
          try { extra = pinnacleProps(reference, lookups.markets, now); games = pinnacleGameLines(reference, lookups.markets, now); }
          catch { console.log("Pinnacle extra research rows skipped; matched props still saved."); }
          const saved = saveRows([...matched, ...extra], new Date(now).toISOString(), {games});
          if (saved) console.log(`Pinnacle pregame ledger: ${matched.length} matched + ${extra.length} Pinnacle-only props, ${games.length} games saved; ${saved.total} props and ${saved.games} games kept.`);
        }
      } catch {
        console.log("Pinnacle benchmark unavailable; Hard Rock data remains intact. Check provider entitlement or response format.");
      }
    }
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1; // keep the last good lines.json
} finally {
  fs.writeFileSync("usage.json", JSON.stringify(usage, null, 2));
  fs.writeFileSync("lookups.json", JSON.stringify(lookups));
}
