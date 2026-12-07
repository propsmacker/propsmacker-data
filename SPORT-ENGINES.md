# Specialized sports engines — phase 1
One shared data and grading infrastructure, independent forecasting research and acceptance decisions. No live scoring changes in this phase.
| Lane | Status | Next input work |
| --- | --- | --- |
| COURTVISION (NBA) | Existing role challenger, separate validated report; keep live baseline | Minutes, usage, shot opportunities, teammate redistribution |
| GRIDIRON (NFL) | New prospective volume/efficiency model, exact empirical distributions for yards/volume and beta-binomial conversion counts | Snap share, routes, carry/target share, game script, opponent and injury context |
| ICEVISION (NHL) | Existing role challenger, independent report | Ice time, line changes, power-play role and shot volume |
| DIAMOND (MLB) | Explicitly disabled pending feed validation | Plate appearances, pitcher exposure, lineup, park and handedness |
Run existing snapshot and grade pipelines after approval. New NFL fields are captured only on new first observations, never backfilled. The existing evolution-role report gains a sportEngines object. No new data requests, no changes to odds or recommendation ranking.
Each lane has its own evidence gate; NFL uses at least 6 weeks, 30 events and 200 decisions, other enabled leagues 14 days, 30 events and 200 decisions. These are research minimums, not proof of future performance. Compare event-weighted Brier and per-market diagnostics; manual review only. Project 65 stays a goal per sport, not a guarantee. Exact legacy engine replay, simulation-count experiments and independent ranking tests remain separate tasks.