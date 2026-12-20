// Health check used by the watchdog workflow. Reads the files in this repo
// (no OddsPapi or ESPN calls) and prints one line per finding:
//   LINES_STALE=1        lines.json is old or has no props -> request a refresh
//   LINES_DEAD=1         still stale long after recovery should have fixed it -> alert
//   CAP_REACHED=1        OddsPapi monthly budget used up -> alert (a refresh would just fail)
//   PLAYERS_STALE=nba,.. player data is old -> request a rebuild
//   PLAYERS_DEAD=1       player data stale long after recovery -> alert
import fs from "node:fs";
import {assessFreshness,DEFAULT_CAP} from "./unify-freshness.mjs";

const STALE_HOURS = 9;   // longest normal gap between line pulls is ~7.5h (overnight)
const DEAD_HOURS = 13;   // a recovery request should have fixed it by now
const CAP = Number(process.env.MONTHLY_CAP || DEFAULT_CAP);
const read = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const hoursSince = iso => (Date.now() - Date.parse(iso || "")) / 36e5;
const fmt = h => (Number.isFinite(h) ? h.toFixed(1) : "?") + "h ago";
const out = [];

const feed = read("lines.json");
const games = Array.isArray(feed?.games) ? feed.games : null;
const props = (games || []).reduce((n, g) => n + (Array.isArray(g?.props) ? g.props.length : 0), 0);
const linesAge = hoursSince(feed?.updated);
console.log("Lines: updated " + (feed?.updated || "missing") + " (" + fmt(linesAge) + "), " + (games?.length ?? 0) + " games, " + props + " props");
const policy=assessFreshness(feed,read("usage.json"),Date.now(),CAP);
if(policy.stale)console.log("::warning::Published Hard Rock feed age "+fmt(policy.age)+" exceeds target "+policy.limit+"h or feed invalid.");
// The four-hour target is advisory until the pregame window or an outage.
if(policy.reason)out.push("LINES_STALE=1");
else if(policy.stale)out.push("LINES_ADVISORY=1");
if(policy.calls===null||!Number.isSafeInteger(CAP)||CAP<1||CAP>DEFAULT_CAP)out.push("LEDGER_INVALID=1");
if(policy.pregame)out.push("PREGAME_STALE=1");
if(policy.dead)out.push("LINES_DEAD=1");
if(policy.calls!==null&&policy.calls>=CAP)out.push("CAP_REACHED=1");
if(!policy.budgetSafe)out.push("RECOVERY_RESERVED=1");
console.log("OddsPapi calls: "+(policy.calls??"unknown")+"/"+CAP+"; reserve="+policy.reserve+"; recovery="+(policy.recover?"eligible ("+policy.reason+")":policy.reason?"blocked by budget or invalid ledger":policy.stale?"deferred until pregame or outage":"not needed"));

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
