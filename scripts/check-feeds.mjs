// Health check used by the watchdog workflow. Reads the files in this repo
// (no OddsPapi or ESPN calls) and prints one line per finding:
//   LINES_STALE=1        lines.json is old or has no props -> request a refresh
//   LINES_DEAD=1         still stale long after recovery should have fixed it -> alert
//   CAP_REACHED=1        OddsPapi monthly budget used up -> alert (a refresh would just fail)
//   PLAYERS_STALE=nba,.. player data is old -> request a rebuild
//   PLAYERS_DEAD=1       player data stale long after recovery -> alert
import fs from "node:fs";

const STALE_HOURS = 9;   // longest normal gap between line pulls is ~7.5h (overnight)
const DEAD_HOURS = 13;   // a recovery request should have fixed it by now
const CAP = Number(process.env.MONTHLY_CAP || 240);
const read = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const hoursSince = iso => (Date.now() - Date.parse(iso || "")) / 36e5;
const fmt = h => (Number.isFinite(h) ? h.toFixed(1) : "?") + "h ago";
const out = [];

const feed = read("lines.json");
const games = Array.isArray(feed?.games) ? feed.games : null;
const props = (games || []).reduce((n, g) => n + (Array.isArray(g.props) ? g.props.length : 0), 0);
const linesAge = hoursSince(feed?.updated);
console.log("Lines: updated " + (feed?.updated || "missing") + " (" + fmt(linesAge) + "), " + (games?.length ?? 0) + " games, " + props + " props");
const linesBad = !games || (games.length > 0 && props === 0);
// Game-aware freshness diagnostics at the existing two-hour watchdog cadence.
const next=(games||[]).filter(g=>g.live!==true&&Date.parse(g.start)>Date.now()).map(g=>(Date.parse(g.start)-Date.now())/36e5);
const nearest=next.length?Math.min(...next):Infinity;
const freshnessLimit=nearest<=2?1.5:nearest<=8?4:STALE_HOURS;
if(Number.isFinite(linesAge)&&linesAge>freshnessLimit)console.log("::warning::Published Hard Rock feed age "+fmt(linesAge)+" exceeds "+freshnessLimit+"h game-aware freshness target. Diagnostic only; recovery uses existing outage threshold.");
if (!Number.isFinite(linesAge) || linesAge > STALE_HOURS || linesAge < -1 || linesBad) out.push("LINES_STALE=1");
if (!Number.isFinite(linesAge) || linesAge > DEAD_HOURS) out.push("LINES_DEAD=1");

const usage = read("usage.json");
const month = new Date().toISOString().slice(0, 7);
const calls = usage?.month === month ? usage.calls : 0;
console.log("OddsPapi calls this month: " + calls + "/" + CAP);
if (calls >= CAP) out.push("CAP_REACHED=1");
// Recovery is discretionary: keep the remaining normal schedule and a five-call buffer.
// Conservative full-day estimate includes today's remaining slots as a whole day.
const today=new Date(),remainingDays=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth()+1,0)).getUTCDate()-today.getUTCDate()+1;
const reserve=remainingDays*7+5;
if(calls<CAP&&calls+reserve+1>CAP)out.push("RECOVERY_RESERVED=1");
console.log("Reserved normal schedule and buffer: "+reserve+" calls");

const staleLeagues = [];
let worst = 0;
for (const lg of ["nba", "nfl", "nhl", "mlb"]) {
  const d = read("player-data/" + lg + ".json");
  const age = hoursSince(d?.generatedAt);
  console.log("Player data " + lg + ": " + (d?.generatedAt || "missing") + " (" + fmt(age) + ") - " + (d?.status || ""));
  if (!Number.isFinite(age) || age > STALE_HOURS) staleLeagues.push(lg);
  worst = Math.max(worst, Number.isFinite(age) ? age : Infinity);
}
if (staleLeagues.length) out.push("PLAYERS_STALE=" + staleLeagues.join(","));
if (worst > DEAD_HOURS) out.push("PLAYERS_DEAD=1");

fs.writeFileSync(process.argv[2] || "/tmp/health.env", out.join("\n") + "\n");
console.log(out.length ? "Findings: " + out.join(" ") : "Everything is healthy.");
