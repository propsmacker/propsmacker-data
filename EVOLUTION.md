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
