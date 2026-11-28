// Pulls Hard Rock lines from OddsPapi once and saves them to lines.json.
// Every Prop Smacker device reads lines.json instead of calling OddsPapi itself.
// Uses ONE OddsPapi request per run (after a one-time league lookup).
import fs from "node:fs";

const KEY = process.env.ODDSPAPI_KEY?.trim();
const BOOK = process.env.BOOKMAKER || "hardrockbet";
const MONTHLY_CAP = Number(process.env.MONTHLY_CAP || 240); // free plan = 250
const API = "https://api.oddspapi.io/v4";
const LEAGUES = ["NBA", "NFL", "NHL", "MLB"];

if (!KEY) { console.error("Missing ODDSPAPI_KEY secret"); process.exit(1); }

// --- request budget (resets each month) ---
const month = new Date().toISOString().slice(0, 7);
let usage = readJson("usage.json", { month, calls: 0 });
if (usage.month !== month) usage = { month, calls: 0 };

async function api(path, params = {}) {
  if (usage.calls >= MONTHLY_CAP) throw new Error(`Monthly cap of ${MONTHLY_CAP} calls reached`);
  const qs = new URLSearchParams({ ...params, apiKey: KEY });
  usage.calls++;
  const res = await fetch(`${API}/${path}?${qs}`);
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  await new Promise(r => setTimeout(r, 1100)); // OddsPapi cooldown
  return res.json();
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

// --- one-time: find the league IDs (cached in tournaments.json) ---
async function leagueIds() {
  const cached = readJson("tournaments.json", null);
  if (cached?.length) return cached;
  const sports = await api("sports");
  const wanted = ["basketball", "american football", "ice hockey", "baseball"];
  const found = [];
  for (const s of sports.filter(s => wanted.includes(String(s.sportName || s.slug || "").toLowerCase()))) {
    const ts = await api("tournaments", { sportId: s.sportId });
    for (const t of ts) {
      const name = String(t.tournamentName || "").toUpperCase();
      const usa = /usa|united states/i.test(`${t.categoryName} ${t.categorySlug}`);
      if (usa && LEAGUES.includes(name)) found.push({ id: t.tournamentId, league: name });
    }
  }
  if (!found.length) throw new Error("Could not find NBA/NFL/NHL/MLB league IDs");
  fs.writeFileSync("tournaments.json", JSON.stringify(found, null, 2));
  return found;
}

try {
  const leagues = await leagueIds();
  const leagueOf = Object.fromEntries(leagues.map(l => [String(l.id), l.league]));
  const fixtures = await api("odds-by-tournaments", {
    bookmaker: BOOK,
    tournamentIds: leagues.map(l => l.id).join(","),
    oddsFormat: "american",
  });

  const games = fixtures
    .filter(f => f.bookmakerOdds?.[BOOK])
    .map(f => ({
      id: f.fixtureId,
      league: leagueOf[String(f.tournamentId)] || null,
      start: f.startTime || f.trueStartTime || null,
      home: f.participant1Name,
      away: f.participant2Name,
      markets: f.bookmakerOdds[BOOK].markets || {},
    }));

  const out = { updated: new Date().toISOString(), bookmaker: BOOK, games };
  fs.writeFileSync("lines.json", JSON.stringify(out));
  console.log(`Saved ${games.length} games with ${BOOK} lines. Calls this month: ${usage.calls}/${MONTHLY_CAP}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1; // keep the last good lines.json
} finally {
  fs.writeFileSync("usage.json", JSON.stringify(usage, null, 2));
}
