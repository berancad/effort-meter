# Model effort comparison in OpenCode

Project `model-effort-comparison` · State v3 · Revision 7
State digest `c40db0a6381729a30cb5b6659a2c9964746070affa2bd22ef90f855a5c8ee570`

## Discovery brief

Classification **confirmed** · `general` · Confirmation `answer-classification-general-confirmed`
Applicable overlays `evaluation`
- `claim-intent` · Intent · The team needs a benchmark of how much effort each model expends on comparable work in OpenCode, so model choices can be made on evidence. · supported · Findings `finding-stats-command`, `finding-model-attribution`
- `preference-effort-metrics` · Preference · recorded · Stakeholder favors measuring agent effort through observable activity counts (tool applications, file reads) and favors a convenient display of the comparison. · References `brief-model-effort-comparison`

## Decision register

- `decision-classification-general` · confirmed · Classify the product as general (the default checklist) and add agent-skill as a secondary only if the deliverable becomes a real OpenCode skill. · supported · Dimensions `purpose` · Findings `finding-stats-command` · Ledger references `answer-classification-general-confirmed`, `evidence-opencode-stats`
- `decision-comparison-purpose` · confirmed · The comparison exists to give the team a benchmark of how much effort each model spends solving tasks in OpenCode. · supported · Dimensions `purpose` · Findings `finding-stats-command`, `finding-benchmark-need` · Ledger references `answer-audience-team-report`
- `decision-scope-metrics` · confirmed · Scope is an observational report over already accumulated OpenCode sessions. It compares models on tool activity (calls by name, including file reads and edits), reliability (failed/errored calls), wall-clock time, number of steps, and tokens. Cost is out of scope for now, and subagent sessions are included in a task's totals. Controlled same-task runs are a later phase and every number is labelled with its comparison basis. · supported · Dimensions `scope` · Findings `finding-tool-parts`, `finding-tokens-cost`, `finding-tool-naming`, `finding-subagent-linkage`, `finding-scope-observational` · Ledger references `answer-metrics-selected`, `answer-comparison-observational`, `evidence-opencode-schema`
- `decision-data-source` · confirmed · The report reads effort signals only from the local OpenCode SQLite database (opencode.db) and the built-in stats payload, treating the live database as read-only. · supported · Dimensions `constraints` · Findings `finding-session-store`, `finding-stats-command`, `finding-data-source` · Ledger references `evidence-opencode-storage`, `evidence-opencode-stats`
- `decision-stakeholder-audience` · confirmed · The owner consumes the benchmark and acts on it. · supported · Dimensions `stakeholders` · Findings `finding-audience-owner` · Ledger references `answer-acceptance-owner`
- `decision-acceptance-owner` · confirmed · The owner accepts the report as good enough. · supported · Dimensions `acceptance-owner` · Findings `finding-audience-owner` · Ledger references `answer-acceptance-owner`
- `decision-success-outcome` · confirmed · The report succeeds when the owner can use it to choose which model to run for a task. · supported · Dimensions `success` · Findings `finding-success-decision-support` · Ledger references `answer-success-outcome`
- `decision-evaluation-cases` · confirmed · The representative case is existing sessions of one project. · supported · Dimensions `evaluation-cases` · Findings `finding-evaluation-case-sessions` · Ledger references `answer-evaluation-cases`
- `decision-display-surface` · confirmed · The first version is a CLI that reads the local OpenCode SQLite database and stats payload and writes a shareable Markdown/HTML report. A TUI /effort command is a later, thin layer over the same measurement core. · supported · Dimensions `scope` · Findings `finding-display-hybrid` · Ledger references `answer-display-surface`

## Requirements baseline

- `req-per-model-effort` · active · For each model, the report shows the selected effort metrics over the chosen scope. · justification supported · Decisions `decision-scope-metrics` · The scope decision fixes the metrics to report per model.
  - `ac-metrics-per-model` · Each model row lists counts by tool name (read, edit, grep, glob, shell, other), the failed/errored call ratio, wall-clock time, number of steps, and tokens. · Over the sessions of one project. · Read the generated report.
- `req-comparison-basis` · active · Every reported number states which comparison basis produced it. · justification supported · Decisions `decision-scope-metrics` · The scope decision requires observational and controlled numbers to be distinguishable.
  - `ac-basis-labelled` · The report labels each aggregate as observational or controlled. · Inspect the report headings and columns.
- `req-count-subagents-and-execute` · active · Task totals include subagent child sessions and decompose Code Mode execute calls into their nested tools. · justification supported · Decisions `decision-scope-metrics` · Findings show naive counting undercounts work through subagents and the execute wrapper.
  - `ac-subagent-totals` · A session that spawned a subagent shows the child's tool calls in the parent totals. · A session with a subagent call. · Compare the report total with the raw session parts.
  - `ac-execute-nesting` · execute calls are counted under their nested tool names, not as a single execute call. · Inspect the tool breakdown for an execute-heavy session.
- `req-read-only-source` · active · The report reads from the local OpenCode database and stats payload without modifying them. · justification supported · Decisions `decision-data-source` · The decision fixes the data source and a read-only stance.
  - `ac-read-only` · Running the report leaves opencode.db unchanged and works while the service holds the database. · Check the database file after a report run.
- `req-support-model-choice` · active · The report presents effort comparisons so the owner can choose a model for a task. · justification supported · Decisions `decision-success-outcome` · The success decision defines model choice as the observable outcome.
  - `ac-model-choice` · From the report the owner can name which model to run for the representative case and why. · Owner walkthrough of the report.
- `req-report-surface` · active · The first version produces a shareable report artifact for the team from the local data. · justification supported · Decisions `decision-display-surface` · The display decision fixes a CLI-generated report as the first surface.
  - `ac-report-artifact` · Running the CLI on the chosen project writes a report file that lists the per-model effort metrics. · Observational scope over one project. · Run the CLI and open the generated report.

## Evidence register

- `brief-model-effort-comparison` · Stakeholder wants to compare how different models perform in OpenCode. Proposed axis: the effort agents expend to solve a task, such as how many tools were applied and how many times files were read. Assumed data source: OpenCode session logs. The comparison should be displayed in the most convenient way possible, possibly inside OpenCode itself or a simpler form. · Source stakeholder message in this OpenCode session, 2026-12-03
- `answer-classification-question` · When asked to classify the product, the stakeholder hesitated between general and agent-skill and asked which option is simpler or more convenient. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-03
- `answer-audience-team-report` · The stakeholder said the effort comparison should support a report or benchmark for the team. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-03 · Dimensions `purpose`, `stakeholders`
- `answer-display-undecided` · The stakeholder left the display surface undecided and wants to settle it after it is clear which metrics are available. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-03
- `answer-classification-general-confirmed` · The stakeholder confirmed general as the primary product type for this discovery, keeping agent-skill as a possible later secondary type. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-03
- `answer-metrics-selected` · The stakeholder selected these effort metrics: tool activity (calls by name, including file reads and edits), reliability (failed or errored tool calls), wall-clock time, number of steps, and tokens. Cost was not selected. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-03 · Dimensions `scope`
- `answer-comparison-observational` · The stakeholder chose to start with an observational report over already accumulated sessions; controlled same-task runs come later. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-03 · Dimensions `scope`, `constraints`
- `evidence-opencode-storage` · On this machine OpenCode is version 2.4.3 (desktop). \`opencode debug paths\` reports data dir \`\~/.local/share/opencode\`, with the live database at \`\~/.local/share/opencode/opencode.db\` (plus \`-wal\`/\`-shm\`). The legacy \`storage/session/\*.json\` layout is gone. Tables include \`session\_v2\`, \`session\_message\`, \`session\_part\`. · Source background investigation of OpenCode internals, 2026-12-03; local commands \`opencode debug paths\` and \`sqlite3 \~/.local/share/opencode/opencode.db .tables\` · Dimensions `constraints`
- `evidence-opencode-stats` · OpenCode ships a built-in aggregator: the \`opencode stats\` CLI command and the HTTP endpoint \`GET /api/experimental/session/stats\` (params from, to, project, timezone). Its JSON payload includes sessions, subagents, prompts, steps, tokens (input/output/reasoning/cache), cost, per-model breakdown \`models\[\]\{model,steps,tokens,cost\}\`, and per-tool usage \`tools.usage\[\]\{name,calls,succeeded,failed,unfinished,durationP50\}\`. · Source background investigation of OpenCode internals, 2026-12-03; \`opencode stats --json\` and the OpenAPI spec at the local server · Dimensions `constraints`, `scope`
- `evidence-opencode-schema` · Per-message detail: assistant messages store \`data.model.\{id,providerID\}\`, \`data.tokens.\{input,output,reasoning,cache.read,cache.write\}\`, \`data.cost\`, and \`data.time.\{created,firstToken,completed\}\`. Tool calls are rows in \`session\_part\` with \`type='tool'\`, \`data.name\`, \`data.state.status\`, \`data.state.input\`, and \`data.time.\{created,ran,completed\}\`. Shell work uses name \`shell\`; Code Mode uses name \`execute\` with real sub-tools nested in \`data.state.metadata.toolCalls\[\]\`. · Source background investigation of OpenCode internals, 2026-12-03; sample rows from \`session\_message\` and \`session\_part\` in \`opencode.db\` · Dimensions `scope`, `constraints`
- `answer-tags-confirmation` · The stakeholder confirmed that repeatable-quality applies (the benchmark is re-run and compared over time), that sensitive-data does not apply, and that all other catalog tags are absent. · Source stakeholder answer in the OpenCode question dialog, round 3, 2026-12-03
- `answer-acceptance-owner` · The stakeholder confirmed that the owner consumes the benchmark and accepts it as good enough. · Source stakeholder answer in the OpenCode question dialog, round 4, 2026-12-03 · Dimensions `stakeholders`, `acceptance-owner`
- `answer-success-outcome` · The stakeholder said the observable success is that the report helps choose which model to use for a task. · Source stakeholder answer in the OpenCode question dialog, round 4, 2026-12-03 · Dimensions `success`
- `answer-evaluation-cases` · The stakeholder chose the representative case: existing sessions of one project. · Source stakeholder answer in the OpenCode question dialog, round 4, 2026-12-03 · Dimensions `evaluation-cases`
- `answer-display-surface` · The stakeholder chose a hybrid surface: first a CLI that generates a shareable report, then a TUI /effort command over the same measurement core. · Source stakeholder answer in the OpenCode question dialog, round 5, 2026-12-03 · Dimensions `scope`

### Findings

- `finding-session-store` · supported · All OpenCode session data on this machine lives in one SQLite database, so a comparison tool can read sessions, messages, and tool parts with SQL or the HTTP API instead of parsing scattered JSON files. · Directory listing and table schema confirm the single-DB layout; the legacy JSON storage path is empty. · Evidence `evidence-opencode-storage`
- `finding-model-attribution` · supported · Each assistant message records the model and provider, so effort can be attributed to a model even within one session that switched models. · Assistant \`session\_message.data\` contains \`model.id\` and \`model.providerID\`; \`model-switched\` rows mark changes. · Evidence `evidence-opencode-schema`
- `finding-tool-parts` · supported · Every tool invocation is recorded with its name, input, status, and timing, so counts by tool and reads-per-run are directly measurable. · \`session\_part\` rows with \`type='tool'\` expose \`data.name\`, \`data.state.\*\`, and \`data.time.\*\`; a measured distribution was observed. · Evidence `evidence-opencode-schema`
- `finding-tokens-cost` · supported · Token usage and cost are recorded per message and aggregated per session, giving an effort axis independent of tool counts. · Per-message \`data.tokens\`/\`data.cost\` and per-session \`session\_v2.tokens\_\*\`/\`cost\` are present. · Evidence `evidence-opencode-schema`, `evidence-opencode-stats`
- `finding-tool-naming` · supported · Naive tool counting undercounts real work: shell calls appear as \`shell\`, and Code Mode calls appear as \`execute\` with the real sub-tools nested in metadata. · Tool-name distribution shows \`shell\` and \`execute\`; \`execute\` metadata carries \`toolCalls\[\]\` with the underlying tool names. · Evidence `evidence-opencode-schema`
- `finding-stats-command` · supported · A built-in aggregator already reports sessions, subagents, prompts, steps, tokens, cost, per-model breakdowns, and per-tool usage with p50 durations. · \`opencode stats\` and the stats endpoint return this payload; per-model \`steps\` values were observed. · Evidence `evidence-opencode-stats`
- `finding-subagent-linkage` · supported · Subagent runs are separate sessions linked to their parent, so total effort for a task must include child sessions to avoid undercounting. · \`session\_v2.parent\_id\` links children; the \`subagent\` tool part records the child \`sessionID\`. · Evidence `evidence-opencode-schema`
- `finding-project-grouping` · supported · Sessions are grouped by project and working directory, which allows pairing runs of the same task across models. · \`session\_v2.project\_id\` and \`session\_v2.directory\` group sessions; the current project maps to this working directory. · Evidence `evidence-opencode-storage`, `evidence-opencode-schema`
- `finding-benchmark-need` · supported · The effort comparison is intended as a team benchmark report. · The stakeholder named a team benchmark as the purpose. · Evidence `answer-audience-team-report`
- `finding-scope-observational` · supported · The first version is an observational report over existing sessions that measures tool activity, reliability, time, steps, and tokens, excluding cost. · The stakeholder selected these metrics and the observational basis. · Evidence `answer-metrics-selected`, `answer-comparison-observational`
- `finding-data-source` · supported · The chosen effort signals are available from the local OpenCode database and its built-in stats payload. · Storage and stats payload were inspected directly. · Evidence `evidence-opencode-storage`, `evidence-opencode-stats`
- `finding-audience-owner` · supported · The owner is both the consumer and the acceptance authority for the benchmark. · The stakeholder confirmed the owner consumes and accepts the report. · Evidence `answer-audience-team-report`, `answer-acceptance-owner`
- `finding-success-decision-support` · supported · The report succeeds when it helps choose which model to use for a task. · The stakeholder named model choice as the observable success. · Evidence `answer-success-outcome`
- `finding-evaluation-case-sessions` · supported · The representative case is existing sessions of one project. · The stakeholder chose this case. · Evidence `answer-evaluation-cases`
- `finding-display-hybrid` · supported · The first surface is a CLI-generated shareable report; a TUI /effort command follows as a thin layer over the same measurement core. · The stakeholder chose the hybrid surface. · Evidence `answer-display-surface`

## Risk register

No risks recorded.

## Open questions

No open questions recorded.

## Discovery readiness report

**Ready**

- **Pass** · `purpose` · A supported decision covers the dimension. · `decision-comparison-purpose`
- **Pass** · `scope` · A supported decision covers the dimension. · `decision-scope-metrics`, `decision-display-surface`
- **Pass** · `stakeholders` · A supported decision covers the dimension. · `decision-stakeholder-audience`
- **Pass** · `success` · A supported decision covers the dimension. · `decision-success-outcome`
- **Pass** · `constraints` · A supported decision covers the dimension. · `decision-data-source`
- **Pass** · `evaluation-cases` · A supported decision covers the dimension. · `decision-evaluation-cases`
- **Pass** · `acceptance-owner` · A supported decision covers the dimension. · `decision-acceptance-owner`
- **Excluded** · `accessible-task-completion` · The dimension is inapplicable.
- **Excluded** · `authority` · The dimension is inapplicable.
- **Excluded** · `information-handling` · The dimension is inapplicable.
- **Pass** · `baseline-review` · Template `general` · The stakeholder reviewed the discovery baseline and confirmed it reflects the intended benchmark. · `review-baseline-stakeholder`
- **Pass** · `evaluation-plan-review` · Template `evaluation` · The acceptance owner approved the proposed representative case: existing sessions of one project. · `review-evaluation-plan-acceptance`
- **Excluded** · `information-handling-approval` · Template `security` · The criterion is inapplicable.

### Recorded assessments, reviews, and approvals

- `review-baseline-stakeholder` · `baseline-review` · passed · current subject · andrey.berezin (`stakeholder`) · stakeholder approval in the OpenCode question dialog, round 6, 2026-12-03 · The stakeholder reviewed the discovery baseline and confirmed it reflects the intended benchmark.
- `review-evaluation-plan-acceptance` · `evaluation-plan-review` · passed · current subject · andrey.berezin (`acceptance-owner`) · stakeholder approval in the OpenCode question dialog, round 6, 2026-12-03 · The acceptance owner approved the proposed representative case: existing sessions of one project.
