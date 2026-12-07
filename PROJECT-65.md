# PROJECT 65 — shadow validation roadmap

Goal: evaluate whether the first-snapshot top-pick cohort achieves a sustained 65% observed hit rate at comparable Hard Rock prices, not guarantee future results. No live changes without approval.

## Phase 1: fixed measurement
- [x] Define fixed American odds band -130 to +130, first-snapshot top status, final verified boxscore, matched market and pregame timestamps.
- [x] Add descriptive scorecard with decisions, pushes, exclusions, calibration, hypothetical ROI, market Brier and day-block interval.
- [ ] Review CI output and baseline. Minimum overall review cohort: 1,000 decisions, 30 event days, 100 events; per-sport minimum 200 decisions, 14 days, 30 events. These are chosen research safeguards, not sufficient proof of future results.
- [ ] Independently verify exclusion/coverage integrity and forward testing; don't use retrospective scorecard for marketing claims.

## Next phases (not implemented by this PR)
- Investigate simulator fixture matching, freshness, availability, and grading coverage with SENTINEL.
- Validate workload and injury redistribution candidates against same-game verified participation; no inferred absence.
- Chronological sport/stat calibration and champion/challenger testing on unseen results.
- Validate correlated simulation and risk signals; separate fades from recommendations, with invalid inputs withheld.
- Manual approval, safe maintenance window, production rollback and monitoring plan.

Run read-only: `node scripts/project-65.mjs`. Optional local report: `node scripts/project-65.mjs --write`. CI uses read-only checkout and no provider calls. No scheduled production report or model update is enabled by this change.

## Paired trend/simulator research
Run `node scripts/paired-trend-simulator.mjs` (read-only stdout). A fixed smoothed first-snapshot hit-rate proxy, archived simulator and no-vig market are compared on the same verified first-top cohort. Report Brier, event-weighted Brier and fixed 60% threshold accuracy with coverage. Separate exploratory history from observations at/after 2026-12-08 05:00 UTC. This is NOT the original engine; recover and pin the actual legacy scorer and capture the entire preselection candidate universe before claiming a true champion/challenger ranking comparison. No promotion, production changes or API usage. Project 65 review thresholds still apply. Future experiment: paired simulation counts (500/1000/5000/10000) on identical frozen inputs and seeds; compare runtime, probability stability and rank changes before any live change.
