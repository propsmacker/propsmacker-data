# P$ Evolution — phase 1

The production model remains sim10k-v2. This branch adds prospective research only, with no new data provider or user-facing changes.

## Automated research
- NBA minutes and NHL time on ice: compare last three games to preceding five to seven; only capture when the source is current, player/event/team match uniquely, and the game has not begun.
- Record the feature with the first snapshot; do not reconstruct it after the result is known.
- Evaluate a predeclared, fixed experimental three-percentage-point workload adjustment on non-neutral observations. It is not a validated production model.
- Compare the existing model against matched two-sided Hard Rock market probabilities on the same settled outcomes using Brier score. Positive improvement means the comparator has lower Brier loss.
- Report coverage gaps, injuries, traps, small samples, invalid timing and excluded outcomes. This is an audit, not a filter on live selections.
- Continue existing NFL workload and calibration research. Report at brain/evolution.json after the existing grading workflow runs.

## Promotion gates
No automatic weight changes. Keep versioned first-snapshot evidence; evaluate across independent events and dates, by sport and market, with chronological holdout, uncertainty estimates, proper scoring and price-aware reporting. Do not choose a model using a single day or raw win rate. Verify independently that outcomes are final, and avoid retrospective feature leakage.

## Remaining work
- Confirm prospective feature coverage and CI runs, and test the snapshot path against actual data.
- Develop role/usage and lineup projections, sport- and market-specific distributions, MLB opportunity metrics (no current MLB sample), and validation of any additional data source.
- Extend the existing aggregate Pinnacle experiment only when coverage and API budget permit; no per-prop Pinnacle market inputs are integrated here.
- Establish closing-line and price/ROI evaluation beyond existing tracking; validate results separately.
- Validate fitted probability calibration and model retraining before production promotion.


## Phase 2 — sport-specific role challenger
The role challenger makes independent prospective forecasts from historical opportunity and production pairs. It estimates future exposure using recent and prior averages; count-conversion markets (NFL completions/receptions, NHL goals, NBA threes) use a smoothed binomial mixture, while other supported markets use empirical residual distributions. A fixed 50/50 blend with matched two-sided Hard Rock probabilities is an experimental baseline, not a fitted weight. NBA attempts are now preserved separately from made shots; older cached NBA logs refresh once to obtain the new fields. Missing fields fail closed. Teammate absence counts are captured as context, not treated as confirmed lineups or used to modify predictions. MLB is intentionally disabled pending real-season data validation. The role report is saved to brain/evolution-role.json after grading. Minimum evidence gates for manual review: 200 paired settled candidates, 30 distinct events and 14 days; these are screening thresholds, not proof of improvement. No automatic promotion, no public UI changes, and no new paid API calls.

## Phase 3 — no-cost market intelligence
Compare 0%, 25%, 50%, 75%, and 100% simulation weights against the matched no-vig Hard Rock market, only for verified sim10k-v2 records. Track event-weighted Brier scores and chronological walk-forward selection using outcomes available before the test decision. Keep the existing 50/50 production blend unchanged. Report first-price hypothetical unit returns and latest observed pregame movement (not verified closing prices). Report: brain/evolution-market.json. No extra provider requests, no paid services, no change to the usage ledger. Pinnacle's existing aggregate diagnostic remains opt-in; individual Pinnacle price coverage, entitlement and matching still need validation before integration. Require manual review and sufficient independent events before promotion.

## Phase 4 — prospective injury context
Record first and latest pregame injury status, teammate absence counts, historically significant rotation absences and long layoff flags using existing ESPN datasets. Match exact event/player/team and reject stale collection timestamps. Missing reports are unknown, not healthy. Test a fixed market-shrinkage challenger for risk-flagged candidates only; never change production scoring automatically. Report brain/evolution-injury.json tracks coverage, status transitions and paired Brier scores. This is not confirmed lineup data, causal teammate impact, verified minute restrictions or real-time injury alerts; existing refresh cadence applies. No additional paid requests. First snapshots are immutable and are not retrospectively populated.

## Phase 5 — continuous learning in shadow mode
Fit a small regularized logistic probability calibration family independently by sport, using earlier days and only grades already available at the next test decision. Require at least 14 training days, 200 eligible observations and 30 events before a daily holdout forecast. Evaluate with event-weighted Brier and log loss, market benchmark, top-pick diagnostics, and an approximate day-block bootstrap interval. A manual-review candidate needs at least 300 holdout observations across 14 days and 50 events, improvement on baseline and market, positive log-loss improvement, and positive lower bootstrap bound. These are conservative research screening thresholds, not proof of generalization. Report brain/evolution-learning.json includes by-market, confidence and risk-flag diagnostics; associations are not causal. No automatic promotion, no changes to production weights, no new API requests. Role and injury challengers require prospective coverage and separate evaluation; confirmed lineups, MLB data and individual Pinnacle prices remain unresolved.

## Sentinel — grading integrity and health monitoring
Require a matching ESPN event summary with explicit completed final status, participation evidence and complete player gamelog fields before grading. Explicit DNP is void; unavailable/missing or cancelled/postponed event evidence stays pending for review, not an inferred outcome. Recheck verified grades within 48 hours of scheduled start; preserve old and corrected results in each result file's quarantine history. Reverify current-model legacy grades within the existing five-day grading window; quarantine older unverified current-model grades, preserve previous-model archive. Corrections receive a new availability timestamp. The health report (brain/sentinel-health.json) checks report freshness, workflow outcomes, data coverage, learning readiness and preliminary market deterioration; warnings do not promote models. Additional ESPN event-summary requests are cached per event per run; no new paid provider calls. The summary and gamelog are both ESPN, not independently sourced official sportsbook settlements. No live prediction or UI changes. Confirm live response compatibility and grading coverage after workflow execution. Later stat corrections beyond the recheck window and rescheduled/cancelled event settlement need separate review.
