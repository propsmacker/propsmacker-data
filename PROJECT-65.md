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
