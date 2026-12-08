# Team tendencies and defense by position (research)

`scripts/team-tendencies.mjs` runs after each player-data build and writes `brain/team-tendencies.json`:
- **NFL** (free nflverse weekly stats): each offense's plays per game, pass rate (season and last 4), and what each defense allows per game to QBs, RBs, WRs and TEs, as a factor vs the league (shrunk toward 1.00 for small samples).
- **NBA** (cached ESPN game logs + roster positions): what each defense allows per 36 minutes to guards, forwards and centers.
- Player positions for the site (ESPN id → QB/RB/WR/TE or G/F/C).

The site shows the position matchup as information on the pick detail. **It does not change ratings.**

## Backtest, Dec 8 2026 (`node scripts/team-tendencies-backtest.mjs`)
Prediction = player's average of his previous games; factors built only from earlier games.

NFL, 3,883 player-games (weeks 5–13), share of games over his own average:
| Factor | Soft matchups | Tough matchups |
|---|---|---|
| Overall defense vs the stat (already used by the site) | 42.0% | 33.4% |
| Defense by position | 41.3% | 36.0% |
| Position **beyond** overall defense | 36.4% | 37.4% (no signal) |
| Own team's recent pass-rate shift | 39.0% | 45.9% (backwards) |
Plays per game and pass/run funnel: no improvement. Best error change: −0.25% (position, light weight).

NBA, 8,960 player-game stats: position beyond overall defense 46.3% vs 42.3% over; error change ≤0.06%.

## Rule for using it in ratings
Re-run the backtest every 2–3 weeks. Turn a factor on only if, beyond the overall defense the site already uses, it cuts projection error by at least 1% **and** shows a soft-vs-tough gap of at least 5 points over at least 1,000 player-games. Then apply it at the weight the backtest picks, through the existing context adjustment, and log it in the pick snapshot.
