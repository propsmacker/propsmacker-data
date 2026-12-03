// One-off check: does our free OddsPapi plan return Pinnacle lines and player props?
// Uses ONE OddsPapi call (NBA, all of today's games) and prints counts only.
const KEY = process.env.ODDSPAPI_KEY;
if (!KEY) { console.log("No ODDSPAPI_KEY"); process.exit(1); }
const qs = new URLSearchParams({ bookmaker: "pinnacle", tournamentIds: "132", apiKey: KEY });
const res = await fetch("https://api.oddspapi.io/v4/odds-by-tournaments?" + qs);
console.log("HTTP", res.status);
const body = await res.text();
if (!res.ok) { console.log(body.slice(0, 300)); process.exit(0); }
const fx = JSON.parse(body);
let games = 0, markets = 0, playerMarkets = 0, players = new Set(), sample = [];
for (const f of fx || []) {
  const ms = f.bookmakerOdds?.pinnacle?.markets || {};
  if (Object.keys(ms).length) games++;
  for (const [mid, m] of Object.entries(ms)) {
    markets++;
    let hasPlayer = false;
    for (const oc of Object.values(m.outcomes || {})) for (const p of Object.values(oc.players || {})) {
      if (p.playerName) { hasPlayer = true; players.add(p.playerName); if (sample.length < 5) sample.push(`${p.playerName} market ${mid} price ${p.price}`); }
    }
    if (hasPlayer) playerMarkets++;
  }
}
console.log(JSON.stringify({ fixtures: fx.length, gamesWithPinnacle: games, markets, playerPropMarkets: playerMarkets, playersWithProps: players.size, sample }, null, 1));
