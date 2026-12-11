# Skill usage analysis in effort-meter

Project `skill-usage-analysis` · State v3 · Revision 5
State digest `8096aa92d970517ac94e9cfc3daf18f737373e1d7b6af7929774ebdbb9c243be`

## Discovery brief

Classification **confirmed** · `general` · Confirmation `answer-classification-skill`
Applicable overlays `evaluation`
- `claim-skill-usage` · Scope · The effort-meter report could show how agents use OpenCode skills across the same session data it already reads. · supported · Findings `finding-skill-as-tool-part`, `finding-skill-id-available`
- `claim-skill-adoption` · Intent · The team needs to see which skills its agents actually load, so it can judge whether its skill library is used. · supported · Findings `finding-purpose-adoption`

## Decision register

- `decision-classification-skill` · confirmed · Classify this increment as general with the evaluation overlay (repeatable-quality), the same basis as the parent effort-meter discovery. · supported · Dimensions `purpose` · Findings `finding-classification-continuity` · Ledger references `answer-classification-skill`
- `decision-skill-purpose` · confirmed · Skill-usage analysis exists to show adoption: which skills agents actually load and how often. · supported · Dimensions `purpose` · Findings `finding-purpose-adoption` · Ledger references `answer-skill-purpose`
- `decision-skill-scope` · confirmed · Count explicit skill tool calls only, read from data.state.input.id, and cut by model, project, and skill id. Later work is not attributed to the loaded skill, and no time trend is required for the first version. · supported · Dimensions `scope` · Findings `finding-scope-skill-counts`, `finding-skill-id-available`, `finding-skill-hidden` · Ledger references `answer-skill-scope`, `evidence-skill-tool-part`
- `decision-skill-surface` · confirmed · Skill usage is shown as a section inside the existing report, in the same md/html/json output, not as a separate report or command. · supported · Dimensions `scope` · Findings `finding-surface-report-section`, `finding-skill-hidden` · Ledger references `answer-skill-surface`
- `decision-skill-success` · confirmed · The skill analysis succeeds when the report makes used and unused skills visible, so the team can judge its skill library. · supported · Dimensions `success` · Findings `finding-success-dead-skills` · Ledger references `answer-skill-success`
- `decision-skill-inherit` · confirmed · Owners and constraints are inherited unchanged from the parent effort-meter: the owner consumes and accepts the report, and the source is the local opencode.db read-only. · supported · Dimensions `stakeholders`, `acceptance-owner`, `constraints` · Findings `finding-inherit-owners` · Ledger references `answer-skill-inherit`
- `decision-skill-eval-cases` · confirmed · The representative case is existing sessions of one project; the empty case (a project with zero skill calls) must render with an explicit 'no skills' result and no error. · supported · Dimensions `evaluation-cases` · Findings `finding-eval-case-sessions`, `finding-skill-data-present` · Ledger references `answer-skill-eval-cases`

## Requirements baseline

- `req-skill-usage-metrics` · active · The report shows skill-load counts per skill id, cut by model and by project. · justification supported · Decisions `decision-skill-scope` · The scope decision fixes the metric, its unit, and its cuts.
  - `ac-skill-per-model` · Each model row or a skills section lists the skills it loaded and how often. · Observational scope over one project. · Read the generated report.
  - `ac-skill-per-skill` · A per-skill table shows total loads per skill id across the report scope. · Read the generated report.
- `req-skill-surface` · active · Skill usage is reported as a section of the existing md/html/json report. · justification supported · Decisions `decision-skill-surface` · The surface decision keeps skill usage inside the current report.
  - `ac-skill-section` · Running the CLI with the same flags as before adds a skills section without removing existing sections. · Run the CLI and inspect the report.
- `req-skill-dead-visibility` · active · The report makes used and unused skills visible for the chosen scope. · justification supported · Decisions `decision-skill-success` · The success decision defines dead-skill visibility as the outcome.
  - `ac-dead-skills` · From the report the owner can name at least one used and one unused skill. · Over the sessions of one project. · Owner walkthrough of the report.
- `req-skill-empty-project` · active · A project with no skill calls renders the skills section as 'no skills' without an error. · justification supported · Decisions `decision-skill-eval-cases` · The evaluation-case decision requires graceful empty behavior.
  - `ac-skill-empty` · Running the CLI on a project with zero skill calls exits 0 and shows no skills. · A project whose sessions have no skill tool calls. · Run the CLI and check the report and exit code.

## Evidence register

- `brief-skill-usage-analysis` · The stakeholder wants to work out how to add analysis of skill usage to the effort-meter project and asks for a discovery pass. · Source stakeholder message in this OpenCode session, 2026-12-11
- `evidence-skill-tool-part` · A skill load is an ordinary tool call: a session\_part row with data.name = 'skill', whose data.state.input.id is the skill id (for example browser, openspec-propose, interview). The row carries data.state.status and data.time, and belongs to a message and session, so it can be attributed to a model and project exactly like other tools. · Source background investigation of the local opencode.db, 2026-12-11; sqlite queries on session\_part where json\_extract(data,'\$.name')='skill' · Dimensions `scope`, `constraints`
- `evidence-skill-distribution` · In the local opencode.db there are 61 skill tool calls, all with status completed, across 9 projects and 19 distinct skills. The most called are des-troubleshooting and browser (9 each), opencode and interview (6 each), pr (4). · Source background investigation of the local opencode.db, 2026-12-11; grouped counts over session\_part skill rows · Dimensions `scope`
- `evidence-skill-hidden-in-other` · The current report hides skills: bucketOf() maps the name 'skill' to the 'other' bucket, and recordTool() keeps only the tool name and status, dropping data.state.input. So skill calls are counted today only inside the 'прочее' column and the top-tools list, with no skill id and no per-skill breakdown. · Source source read of effort-meter.mjs, 2026-12-11; functions bucketOf (line 299) and recordTool (line 617) · Dimensions `scope`, `constraints`
- `answer-classification-skill` · The stakeholder confirmed reusing the parent classification for this increment: general with the evaluation overlay (repeatable-quality); skill usage feeds the same re-runnable benchmark. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-11
- `answer-skill-purpose` · The stakeholder chose adoption as the primary purpose: which skills get loaded and how often. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-11 · Dimensions `purpose`
- `answer-skill-scope` · The stakeholder chose to count explicit skill tool calls only, broken down by model, project, and skill id; no time trend or attribution of later work to the loaded skill. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-11 · Dimensions `scope`
- `answer-skill-surface` · The stakeholder chose a skills section inside the existing report (a section, and a bucket/column in the current md/html/json output), not a separate report or command. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-11 · Dimensions `scope`
- `answer-skill-success` · The stakeholder said success is that the report makes used and unused (dead) skills visible. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-11 · Dimensions `success`
- `answer-skill-inherit` · The stakeholder confirmed owners and constraints are inherited unchanged from the parent effort-meter: the owner is both consumer and acceptance authority, and the source stays the local opencode.db read-only. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-11 · Dimensions `stakeholders`, `acceptance-owner`, `constraints`
- `answer-skill-eval-cases` · The stakeholder chose existing sessions of one project as the representative case, and the empty case: a project with no skill calls must render without error and say there are no skills. · Source stakeholder answer in the OpenCode question dialog, round 3, 2026-12-11 · Dimensions `evaluation-cases`
- `answer-baseline-approval-skill` · The stakeholder reviewed the skill-usage discovery baseline and confirmed it is sufficient. · Source stakeholder approval in the OpenCode question dialog, final round, 2026-12-11

### Findings

- `finding-skill-as-tool-part` · supported · Skill usage is already recorded in the same session\_part tool rows the report reads, so no new data source or schema is needed. · Skill loads appear as session\_part rows with data.name='skill'; the report already reads these rows for its tool breakdown. · Evidence `evidence-skill-tool-part`
- `finding-skill-id-available` · supported · Which skill was loaded is available per call in data.state.input.id, so usage can be broken down by skill id without extra instrumentation. · Sample rows show state.input.id with values such as browser, openspec-propose, interview. · Evidence `evidence-skill-tool-part`
- `finding-skill-hidden` · supported · Today the report counts skill loads only as generic 'other' tool calls and drops the skill id, so skill usage is invisible in the current output. · bucketOf maps 'skill' to 'other' and recordTool does not read state.input. · Evidence `evidence-skill-hidden-in-other`
- `finding-skill-data-present` · supported · There is enough real skill usage in the local database (61 calls, 19 distinct skills, 9 projects) to build and evaluate the analysis on existing sessions. · Grouped counts over the live database show a non-trivial distribution. · Evidence `evidence-skill-distribution`
- `finding-classification-continuity` · supported · This increment belongs to the same evaluation effort as the parent discovery, so reusing its classification keeps one benchmark basis. · The stakeholder confirmed the same classification for the increment. · Evidence `answer-classification-skill`
- `finding-purpose-adoption` · supported · The analysis should report adoption: which skills are loaded and how often. · The stakeholder chose adoption as the primary purpose. · Evidence `answer-skill-purpose`
- `finding-scope-skill-counts` · supported · Skill-usage metrics are counts of explicit skill loads, cut by model, project, and skill id. · The stakeholder chose this unit and cut, and the data supports it. · Evidence `answer-skill-scope`, `evidence-skill-tool-part`, `evidence-skill-distribution`
- `finding-surface-report-section` · supported · Skill usage will appear as a section in the existing report rather than a separate surface. · The stakeholder chose the in-report section. · Evidence `answer-skill-surface`
- `finding-success-dead-skills` · supported · Success is making used and unused skills visible from the report. · The stakeholder named this observable result. · Evidence `answer-skill-success`
- `finding-inherit-owners` · supported · Owners and constraints carry over unchanged from the parent effort-meter. · The stakeholder confirmed inheritance. · Evidence `answer-skill-inherit`
- `finding-eval-case-sessions` · supported · The representative case is existing sessions of one project, including the project-with-no-skills case. · The stakeholder chose this case. · Evidence `answer-skill-eval-cases`

## Risk register

No risks recorded.

## Open questions

No open questions recorded.

## Discovery readiness report

**Ready**

- **Pass** · `purpose` · A supported decision covers the dimension. · `decision-skill-purpose`
- **Pass** · `scope` · A supported decision covers the dimension. · `decision-skill-scope`, `decision-skill-surface`
- **Pass** · `stakeholders` · A supported decision covers the dimension. · `decision-skill-inherit`
- **Pass** · `success` · A supported decision covers the dimension. · `decision-skill-success`
- **Pass** · `constraints` · A supported decision covers the dimension. · `decision-skill-inherit`
- **Pass** · `evaluation-cases` · A supported decision covers the dimension. · `decision-skill-eval-cases`
- **Pass** · `acceptance-owner` · A supported decision covers the dimension. · `decision-skill-inherit`
- **Excluded** · `accessible-task-completion` · The dimension is inapplicable.
- **Excluded** · `authority` · The dimension is inapplicable.
- **Excluded** · `information-handling` · The dimension is inapplicable.
- **Pass** · `baseline-review` · Template `general` · The stakeholder reviewed the skill-usage discovery baseline and confirmed it is sufficient. · `review-baseline-stakeholder-skill`
- **Pass** · `evaluation-plan-review` · Template `evaluation` · The acceptance owner approved the representative case and the empty-project case. · `review-evaluation-plan-acceptance-skill`
- **Excluded** · `information-handling-approval` · Template `security` · The criterion is inapplicable.

### Recorded assessments, reviews, and approvals

- `review-baseline-stakeholder-skill` · `baseline-review` · passed · current subject · andrey.berezin (`stakeholder`) · stakeholder approval in the OpenCode question dialog, final round, 2026-12-11 · The stakeholder reviewed the skill-usage discovery baseline and confirmed it is sufficient.
- `review-evaluation-plan-acceptance-skill` · `evaluation-plan-review` · passed · current subject · andrey.berezin (`acceptance-owner`) · stakeholder approval in the OpenCode question dialog, final round, 2026-12-11 · The acceptance owner approved the representative case and the empty-project case.
