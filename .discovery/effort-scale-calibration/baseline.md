# Effort scale calibration

Project `effort-scale-calibration` · State v3 · Revision 5
State digest `01b906969053cfad213186c19fbcf9d30b5aff21a8bf842394596f7462a8d3df`

## Discovery brief

Classification **confirmed** · `general` · Confirmation `answer-classification-inherited`
Applicable overlays `evaluation`
- `claim-calibration-intent` · Intent · The Effort Index scale should be calibrated so its number and level, shown next to failed %, are meaningful enough to support the model-choice decision without misleading across projects or runs. · supported · Findings `finding-k-is-midpoint`, `finding-ranking-k-invariant`, `finding-bands-clump`
- `preference-undecided-analysis` · Preference · recorded · Stakeholder is undecided and explicitly wants an analysis of alternatives before committing to a calibration. · References `brief-effort-scale-calibration`

## Decision register

- `decision-classification-inherited` · confirmed · Classify the effort-scale-calibration discovery as general with the repeatable-quality tag (evaluation overlay), inherited from model-effort-comparison. · supported · Dimensions `purpose` · Findings `finding-classification-inherited` · Ledger references `answer-classification-inherited`, `evidence-parent-classification`
- `decision-scale-absolute` · confirmed · Keep the Effort Index absolute: a fixed K, the same number meaning the same actions-per-task workload across projects and runs, preserving real cross-project differences. · supported · Dimensions `success`, `purpose` · Findings `finding-absolute-preserves-difference`, `finding-ranking-k-invariant` · Ledger references `answer-goal-absolute`, `evidence-analysis-cross-project`
- `decision-bands-percentile` · confirmed · Define the four effect levels as within-report percentiles (relative position among the models in the report), not fixed 25/50/75 index boundaries. · supported · Dimensions `scope` · Findings `finding-bands-clump` · Ledger references `answer-bands-percentile`, `evidence-analysis-bands`
- `decision-headline-index` · confirmed · Keep the 0-100 Effort Index as the headline number of the report, always next to failed % (constitution II). · supported · Dimensions `scope` · Findings `finding-k-is-midpoint`, `finding-arbitrary-k` · Ledger references `answer-headline-index`, `evidence-constitution-scale`
- `decision-default-k` · confirmed · Set the default curve constant to K=42 for the absolute Effort Index; keep --effort-k overridable. · supported · Dimensions `constraints`, `scope` · Findings `finding-k-anchored`, `finding-ranking-k-invariant` · Ledger references `answer-default-k`, `evidence-analysis-pooled`
- `decision-band-def` · confirmed · Effect levels are within-report quartiles of model medians, always shown with the explicit percentile number; equal medians share a band, and with fewer than four models the labels are suppressed and only the percentile number is shown. · supported · Dimensions `scope`, `acceptance-owner` · Findings `finding-bands-clump`, `finding-median-noise` · Ledger references `answer-band-def`, `evidence-analysis-bands`
- `decision-stakeholders-inherited` · confirmed · The owner consumes and accepts the effort report, inherited from the parent discovery. · supported · Dimensions `stakeholders` · Findings `finding-stakeholders-owner` · Ledger references `evidence-parent-answers`
- `decision-success-inherited` · confirmed · The report succeeds when the owner can use it to choose which model to run for a task, inherited from the parent discovery. · supported · Dimensions `success` · Findings `finding-success-model-choice` · Ledger references `evidence-parent-answers`
- `decision-evaluation-cases-inherited` · confirmed · The representative case is existing sessions of one project, inherited from the parent discovery. · supported · Dimensions `evaluation-cases` · Findings `finding-evaluation-case-sessions` · Ledger references `evidence-parent-answers`
- `decision-acceptance-owner-inherited` · confirmed · The owner reviews the report and accepts it as good enough, inherited from the parent discovery. · supported · Dimensions `acceptance-owner` · Findings `finding-acceptance-owner` · Ledger references `evidence-parent-answers`

## Requirements baseline

- `req-absolute-headline` · active · The report headline Effort Index uses the absolute curve 100\*a/(a+K) with default K=42, so the same number means the same actions-per-task workload across projects and runs, and it is always published next to failed %. · justification supported · Decisions `decision-scale-absolute`, `decision-default-k`, `decision-headline-index` · The scale decisions fix an absolute, cross-run-comparable headline index.
  - `ac-default-k` · Running the report without --effort-k uses K=42; --help and README state this default. · Run the CLI and inspect --help and the README.
  - `ac-index-comparable` · The same median actions per task yields the same index in different projects. · Compare two project reports.
  - `ac-index-with-failed` · Every published Effort Index appears together with failed %. · Inspect the report heading and tables.
- `req-percentile-levels` · active · The four effect levels are within-report quartiles of the model medians and are always shown with an explicit percentile number. · justification supported · Decisions `decision-bands-percentile`, `decision-band-def` · Fixed 25/50/75 boundaries clump; percentile levels express relative position.
  - `ac-quartile-levels` · In a report with four or more models the levels cover all four values by rank quartile. · At least four models with distinct medians. · Read the generated report.
  - `ac-percentile-shown` · Each level label is accompanied by its percentile, e.g. Heavy - top 25%. · Inspect the report tables.
  - `ac-small-population` · With fewer than four models the level labels are suppressed and only the percentile number is shown. · A report with one to three models. · Read such a report.

## Evidence register

- `brief-effort-scale-calibration` · Stakeholder asked to run a discovery on calibrating the effort scale of the effort-meter report and asked for analysis because they cannot yet decide. They questioned whether the curve midpoint K=40 is right and suggested K=50 as a way to make the scale span 0-100. · Source stakeholder message in this OpenCode session, 2026-12-05
- `evidence-parent-classification` · The model-effort-comparison discovery already confirmed the product as general with the evaluation overlay (repeatable-quality) and recorded decision-classification-general. · Source .discovery/model-effort-comparison/baseline.md, decision-classification-general · Dimensions `purpose`
- `answer-classification-inherited` · The stakeholder confirmed the product classification as general with the repeatable-quality tag and the evaluation overlay, inherited from model-effort-comparison. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-05 · Dimensions `purpose`
- `answer-scale-goal-undecided` · The stakeholder could not choose what the Effort Index should serve first, absolute cross-run/cross-project comparability or within-report discrimination, and asked for more analysis. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-05 · Dimensions `success`, `purpose`
- `answer-scale-shape-undecided` · The stakeholder could not choose whether to keep the 0-100 index as the headline and deferred it until the meaning of the scale is clear. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-05 · Dimensions `scope`
- `evidence-analysis-k-invariance` · The curve 100\*a/(a+K) is strictly increasing in a, so changing K (tested 20/40/100/400) never changes the order of models; K only moves the displayed number and the band boundaries. · Source analysis of reports/effort-meter-2026-12-03.json, /tmp/em-ask.json, /tmp/em-superpowers-vibe.json, 2026-12-05 · Dimensions `scope`
- `evidence-analysis-bootstrap` · Bootstrapping the median (4000 resamples) shows the index is stable only for models with many tasks: a 28-task model varies about +/-8 points, while 1-5 task models vary up to +/-18-34 points. Cross-run comparability is limited by sample size, not by K. · Source bootstrap analysis of the same three JSON reports, 2026-12-05 · Dimensions `evaluation-cases`, `success`
- `evidence-analysis-bands` · Level bands clump under the fixed 25/50/75 boundaries: in project ask at K=40 the 10 models occupy only 3 of 4 levels (5 Heavy, 2 Moderate, 3 Weak); a within-report percentile scheme uses all 4 (3 Very heavy, 2 Heavy, 3 Moderate, 2 Weak). · Source analysis of /tmp/em-ask.json, 2026-12-05 · Dimensions `scope`
- `evidence-analysis-cross-project` · With an absolute K=40 the project medians 24/42/171 map to 38/51/81 and keep a real cross-project difference; with a per-project K they all read 50 and that difference disappears. · Source analysis of the three JSON reports, 2026-12-05 · Dimensions `evaluation-cases`, `scope`
- `evidence-observational-confound` · In observational data each model ran a different set of tasks, so its median actions reflect task difficulty as well as the model; the index ranks workload received, not model efficiency per task. · Source .discovery/model-effort-comparison/baseline.md decision-scope-metrics and finding-absolute-vs-relative analysis, 2026-12-05 · Dimensions `constraints`, `evaluation-cases`
- `evidence-code-curve` · Effort Index = round(100\*a/(a+K)); a = median actions per task; actions = tool calls + assistant steps, with subagent sessions rolled into the parent task; K defaults to 40 and is overridable by --effort-k. The 100 is an asymptote (never reached); K is the value of a at which the index equals exactly 50. · Source effort-meter.mjs lines 169-174, 503, 511-523 (2026-12-05) · Dimensions `scope`
- `evidence-code-bands` · Level bands are hard-coded: index \<25 Weak, \<50 Moderate, \<75 Heavy, else Very heavy. · Source effort-meter.mjs lines 155-158 (2026-12-05) · Dimensions `scope`
- `evidence-spec-provenance` · The spec carries K=40 and the 25/50/75 bands forward from the prototype and records no empirical derivation; only the validation rule (K\>0) is specified. The research note says to keep the current implementation. · Source specs/001-effort-meter-cli/research.md, data-model.md, contracts/cli.md · Dimensions `constraints`
- `evidence-observed-distribution` · Median actions per task by project: ask 42 (p90 458, 49 tasks), superpowers-vibe 24 (p90 1366, 5 tasks), effort-meter 171 (p90 277, 4 tasks). Within a project the distribution is strongly right-skewed and medians differ \~7x across projects. · Source reports/ask-2026-12-03.md, reports/superpowers-vibe-2026-12-03.md, reports/effort-meter-2026-12-03.json and 2026-12-05 JSON runs · Dimensions `evaluation-cases`, `constraints`
- `evidence-constitution-scale` · The constitution requires the Effort Index (0-100, per task) to always be published together with failed %, fixes the unit of comparison as a task, and requires that any change to the formula, K, or defaults be accompanied by updates to the 'How to read the numbers' section and the README. · Source .specify/memory/constitution.md, principle II and workflow section (v1.1.0, 2026-12-05) · Dimensions `constraints`
- `evidence-analysis-pooled` · Pooling 58 tasks across the three local projects (ask, superpowers-vibe, effort-meter) gives a median of 44 actions per task, so K=40 places a typical task near index 50 even though the spec never derived it. · Source pooled analysis of reports/effort-meter-2026-12-03.json, /tmp/em-ask.json, /tmp/em-superpowers-vibe.json, 2026-12-05 · Dimensions `evaluation-cases`, `constraints`
- `answer-goal-absolute` · The stakeholder chose to keep the effort scale absolute: one number means the same workload in every project and run, preserving the real cross-project difference. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-05 · Dimensions `success`, `purpose`
- `answer-bands-percentile` · The stakeholder chose to define the four effect levels as within-report percentiles so all four levels are used and the label expresses relative position. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-05 · Dimensions `scope`
- `answer-headline-index` · The stakeholder chose to keep the 0-100 Effort Index as the headline number. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-05 · Dimensions `scope`
- `answer-default-k` · The stakeholder chose to move the default K to 42. · Source stakeholder answer in the OpenCode question dialog, round 3, 2026-12-05 · Dimensions `constraints`
- `answer-band-def` · The stakeholder chose within-report quartile levels shown together with the explicit percentile number (e.g. Heavy, top 25%). · Source stakeholder answer in the OpenCode question dialog, round 3, 2026-12-05 · Dimensions `scope`, `acceptance-owner`
- `evidence-parent-answers` · The parent model-effort-comparison discovery already confirmed: the owner consumes and accepts the benchmark (stakeholders, acceptance-owner); success is that the report helps choose a model to use for a task (success); the representative case is existing sessions of one project (evaluation-cases). All catalog tags except repeatable-quality were confirmed absent. · Source .discovery/model-effort-comparison/baseline.md, decisions decision-stakeholder-audience, decision-success-outcome, decision-evaluation-cases, decision-acceptance-owner · Dimensions `stakeholders`, `success`, `evaluation-cases`, `acceptance-owner`

### Findings

- `finding-k-is-midpoint` · supported · K is not the ceiling of the scale: for any K the index spans 0 up to, but never reaching, 100. K is the actions-per-task value that maps to index 50, so raising K from 40 to 50 moves the midpoint, not the range. · The curve 100\*a/(a+K) is asymptotic to 100; a=K yields 50 by construction. · Evidence `evidence-code-curve`
- `finding-ranking-k-invariant` · supported · Changing K never reorders the models, because the curve is strictly increasing; K affects only the displayed number and the band labels. · Verified on three projects with K in \{20,40,100,400\}: the model order is identical in every case. · Evidence `evidence-analysis-k-invariance`
- `finding-miscalibrated` · supported · With K=40 the observed project medians (24 to 171 actions per task) mostly land in Heavy or above, so the level bands cluster and a 10-action difference moves the index by only a few points. · median 44 -\> 52 and median 102 -\> 72 under K=40; both are Heavy or above. · Evidence `evidence-observed-distribution`, `evidence-code-bands`, `evidence-code-curve`
- `finding-bands-clump` · supported · Fixed 25/50/75 boundaries leave the four levels unevenly used: the 10 models of project ask occupy only 3 levels, while a within-report percentile scheme occupies all 4. · Band counts computed for project ask under K=40 versus percentile. · Evidence `evidence-analysis-bands`
- `finding-median-noise` · supported · The index is statistically stable only for models with many tasks; small-task models swing widely, which limits cross-run comparison regardless of K. · Bootstrap 90% intervals: +/-8 for 28 tasks, up to +/-34 for 1-5 tasks. · Evidence `evidence-analysis-bootstrap`
- `finding-absolute-preserves-difference` · supported · A fixed absolute K preserves a real cross-project difference (medians 24/42/171 read 38/51/81), whereas a per-project K flattens every project to the same value (50). · Index computed at K=40 versus K=project-median for the three projects. · Evidence `evidence-analysis-cross-project`, `evidence-code-curve`
- `finding-observational-confound` · supported · In observational data each model ran a different task mix, so the median reflects workload received as much as model behavior; only controlled same-task runs separate the two. · Parent scope decision notes tasks differ per model and controlled runs are a later phase. · Evidence `evidence-observational-confound`
- `finding-skew` · supported · Actions per task are strongly right-skewed (p90 up to \~60x the median), so the mean is unstable while the median describes a typical short task and lets the tail dominate the raw totals. · ask: median 44 vs p90 458; superpowers-vibe: median 24 vs p90 1366. · Evidence `evidence-observed-distribution`
- `finding-arbitrary-k` · supported · K=40 has no documented empirical basis. · The spec records no derivation for K or the bands. · Evidence `evidence-spec-provenance`
- `finding-k-anchored` · supported · K=40 is empirically reasonable: the pooled median of 58 local tasks is 44, so a typical task reads near index 50. · Pooled median across the three projects equals 44, close to the default K=40. · Evidence `evidence-analysis-pooled`
- `finding-classification-inherited` · supported · The calibration is part of the same general product with the evaluation overlay (repeatable-quality); the parent classification applies. · The stakeholder confirmed the inherited classification. · Evidence `evidence-parent-classification`, `answer-classification-inherited`
- `finding-stakeholders-owner` · supported · The owner is both the consumer and the acceptance authority. · Inherited from the parent discovery. · Evidence `evidence-parent-answers`
- `finding-success-model-choice` · supported · Success is that the report helps the owner choose a model for a task. · Inherited from the parent discovery. · Evidence `evidence-parent-answers`
- `finding-evaluation-case-sessions` · supported · The representative case is existing sessions of one project. · Inherited from the parent discovery. · Evidence `evidence-parent-answers`
- `finding-acceptance-owner` · supported · The owner accepts the report as good enough. · Inherited from the parent discovery. · Evidence `evidence-parent-answers`

## Risk register

No risks recorded.

## Open questions

No open questions recorded.

## Discovery readiness report

**Ready**

- **Pass** · `purpose` · A supported decision covers the dimension. · `decision-classification-inherited`
- **Pass** · `scope` · A supported decision covers the dimension. · `decision-bands-percentile`, `decision-headline-index`, `decision-band-def`
- **Pass** · `stakeholders` · A supported decision covers the dimension. · `decision-stakeholders-inherited`
- **Pass** · `success` · A supported decision covers the dimension. · `decision-success-inherited`
- **Pass** · `constraints` · A supported decision covers the dimension. · `decision-default-k`
- **Pass** · `evaluation-cases` · A supported decision covers the dimension. · `decision-evaluation-cases-inherited`
- **Pass** · `acceptance-owner` · A supported decision covers the dimension. · `decision-acceptance-owner-inherited`
- **Excluded** · `accessible-task-completion` · The dimension is inapplicable.
- **Excluded** · `authority` · The dimension is inapplicable.
- **Excluded** · `information-handling` · The dimension is inapplicable.
- **Pass** · `baseline-review` · Template `general` · The stakeholder reviewed the discovery baseline and confirmed it reflects the intended calibration decisions. · `review-baseline-stakeholder`
- **Pass** · `evaluation-plan-review` · Template `evaluation` · The acceptance owner reviewed the evidence and acceptance criteria and accepted them as sufficient. · `review-evaluation-plan`
- **Excluded** · `information-handling-approval` · Template `security` · The criterion is inapplicable.

### Recorded assessments, reviews, and approvals

- `review-baseline-stakeholder` · `baseline-review` · passed · current subject · andrey.berezin (`stakeholder`) · stakeholder review of the baseline in this OpenCode session, 2026-12-05 · The stakeholder reviewed the discovery baseline and confirmed it reflects the intended calibration decisions.
- `review-evaluation-plan` · `evaluation-plan-review` · passed · current subject · andrey.berezin (`acceptance-owner`) · acceptance-owner review of the baseline in this OpenCode session, 2026-12-05 · The acceptance owner reviewed the evidence and acceptance criteria and accepted them as sufficient.
