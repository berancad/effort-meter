# Tokens per tool use in effort-meter

Project `tool-token-attribution` · State v3 · Revision 8
State digest `2c7dcc2658fab9648f8e69e474f1b690c42903dcf8c00b2b8a7e8dee97336822`

## Discovery brief

Classification **confirmed** · `general` · Confirmation `answer-classification-tool`
Applicable overlays `evaluation`
- `claim-tool-token-analysis` · Scope · The report can show tokens spent per tool from the same session data it already reads, with an explicit attribution rule and no new instrumentation. · supported · Findings `finding-tokens-per-message`, `finding-tool-parts-joinable`, `finding-attribution-needed`, `finding-single-call-clean`
- `claim-tool-efficiency` · Intent · The team needs to compare models by tokens spent per tool call. · supported · Findings `finding-purpose-efficiency`
- `claim-cost-analysis` · Scope · The report can add money per tool call from OpenCode's existing per-message cost field, with the same step attribution as tokens and no new price table. · supported · Findings `finding-cost-per-message`, `finding-cost-no-price-table`, `finding-cost-per-tool-clean`, `finding-cost-pricing-caveat`

## Decision register

- `decision-classification-tool` · confirmed · Classify this increment as general with the evaluation overlay (repeatable-quality), the same basis as the parent effort-meter discovery. · supported · Dimensions `purpose` · Findings `finding-classification-continuity` · Ledger references `answer-classification-tool`
- `decision-tool-purpose` · confirmed · Per-tool token analysis exists to show cross-model efficiency: how many tokens a model spends per tool call, comparable across models. · supported · Dimensions `purpose` · Findings `finding-purpose-efficiency` · Ledger references `answer-purpose-efficiency`
- `decision-tool-attribution` · confirmed · The unit is the assistant step: a response's tokens are attributed to the tool(s) it used; parallel calls in one response are not split. · supported · Dimensions `scope` · Findings `finding-attribution-needed`, `finding-single-call-clean` · Ledger references `answer-attribution-step`
- `decision-tool-metric` · confirmed · Report token kinds per tool separately (input / output / reasoning / cache), with no single blended number. · supported · Dimensions `scope` · Findings `finding-metric-per-kind` · Ledger references `answer-tool-metric`
- `decision-tool-multicall` · confirmed · A response's tokens are attributed to every tool used in that response; per-tool totals are allowed to exceed the model total when responses batch calls, and the report flags this. · supported · Dimensions `scope` · Findings `finding-multicall-attribution`, `finding-attribution-needed` · Ledger references `answer-tool-multicall`
- `decision-tool-success` · confirmed · The analysis succeeds when the report shows a ranked table of tools by tokens per call. · supported · Dimensions `success` · Findings `finding-success-ranking` · Ledger references `answer-tool-success`
- `decision-tool-surface` · confirmed · Per-tool token analysis is a section of the existing md/html/json report, not a separate report or command. · supported · Dimensions `scope` · Findings `finding-surface-section` · Ledger references `answer-tool-surface`
- `decision-tool-inherit` · confirmed · Owners and constraints are inherited unchanged from the parent effort-meter: the owner consumes and accepts the report, and the source is the local opencode.db read-only. · supported · Dimensions `stakeholders`, `acceptance-owner`, `constraints` · Findings `finding-inherit-owners` · Ledger references `answer-tool-inherit`
- `decision-tool-eval-cases` · confirmed · The representative case is existing sessions of one project; the empty case (a project with no tool calls) must render with an explicit empty result and no error. · supported · Dimensions `evaluation-cases` · Findings `finding-eval-case-sessions` · Ledger references `answer-tool-eval-cases`
- `decision-cost-source` · confirmed · Money comes from OpenCode's per-message cost field (session\_message.data.cost), with no separate price table. · supported · Dimensions `scope` · Findings `finding-cost-no-price-table`, `finding-cost-per-message` · Ledger references `answer-cost-source`
- `decision-cost-metric` · confirmed · Show cost per tool call (step unit) plus totals by tool and for the report. · supported · Dimensions `scope` · Findings `finding-cost-metric`, `finding-cost-per-tool-clean` · Ledger references `answer-cost-metric`
- `decision-cost-surface` · confirmed · Money is a separate block in the report, broken down by model and by tool. · supported · Dimensions `scope` · Findings `finding-cost-surface`, `finding-cost-scope-change` · Ledger references `answer-cost-surface`
- `decision-cost-currency` · confirmed · Money is shown in USD rounded to 2 decimals. · supported · Dimensions `scope` · Findings `finding-cost-currency` · Ledger references `answer-cost-currency`

## Requirements baseline

- `req-tool-tokens-metrics` · active · The report shows, per tool and per model, the tokens spent on tool calls split by kind (input, output, reasoning, cache). · justification supported · Decisions `decision-tool-attribution`, `decision-tool-metric`, `decision-tool-multicall` · The scope decisions fix the unit, the attribution rule, and the token kinds.
  - `ac-tool-per-tool` · A tools table lists, per tool name, its tokens per kind summed over the report scope. · Read the generated report.
  - `ac-tool-per-model` · Tokens per tool are cut by model so a model x tool comparison is possible. · Read the generated report.
  - `ac-tool-overcount-flag` · The report states that per-tool sums can exceed the model total because one response may batch calls. · Read the generated report.
- `req-tool-rank-table` · active · The report ranks tools by tokens per call so expensive and cheap tools are visible at a glance. · justification supported · Decisions `decision-tool-success` · The success decision defines the ranked table as the outcome.
  - `ac-tool-rank` · A tool table is ordered by tokens per call and its top entry is the most expensive tool in scope. · Read the generated report.
- `req-tool-surface` · active · Per-tool tokens are reported as a section of the existing md/html/json report. · justification supported · Decisions `decision-tool-surface` · The surface decision keeps the analysis inside the current report.
  - `ac-tool-section` · Running the CLI with the existing flags adds a per-tool tokens section without removing existing sections. · Run the CLI and inspect the report.
- `req-tool-empty-project` · active · A project with no tool calls renders the per-tool tokens section as empty without an error. · justification supported · Decisions `decision-tool-eval-cases` · The evaluation-case decision requires graceful empty behavior.
  - `ac-tool-empty` · Running the CLI on a project with zero tool calls exits 0 and shows no tools. · A project whose sessions have no tool parts. · Run the CLI and check the report and exit code.
- `req-cost-by-model` · active · The report shows, per model, the money spent on tool-call work, in USD to 2 decimals. · justification supported · Decisions `decision-cost-source`, `decision-cost-surface`, `decision-cost-currency` · The money decisions fix the source, the surface, and the precision.
  - `ac-cost-model-row` · A money block lists each model with its total cost in USD to 2 decimals. · Read the generated report.
- `req-cost-per-tool` · active · The report shows, per tool, the cost per call and the tool total, using the same step attribution as tokens. · justification supported · Decisions `decision-cost-metric`, `decision-cost-surface` · The metric decision fixes cost per call plus totals per tool.
  - `ac-cost-tool-call` · The tools table lists cost per call and total cost per tool name. · Read the generated report.
  - `ac-cost-tool-attribution` · Per-tool cost uses the same step attribution as tokens and the report flags possible over-count. · Read the generated report.

## Evidence register

- `brief-tool-token-attribution` · The stakeholder wants a discovery pass on how to analyse how many tokens each tool use costs in the effort-meter report. · Source stakeholder message in this OpenCode session, 2026-12-12
- `evidence-parent-classification` · The parent model-effort-comparison and skill-usage-analysis discoveries both confirmed the product as general with the repeatable-quality tag (evaluation overlay): a re-runnable benchmark of model effort. · Source .discovery/skill-usage-analysis/baseline.md, decision-classification-skill; .discovery/model-effort-comparison/baseline.md
- `evidence-tokens-per-message` · Token usage is recorded only per assistant message (session\_message.data.tokens = input/output/reasoning/cache), never per tool call. 15126 assistant messages carry tokens in the local opencode.db. · Source read of \~/.local/share/opencode/opencode.db, session\_message.data.tokens, 2026-12-12
- `evidence-tool-parts-per-message` · Tool calls live in session\_part (type='tool', data.name) and 12617 of them are spread over 9541 messages; 59% of calls are the only tool call in their message, the rest share a response with up to 11 others. shell dominates (6390), then read (2802), edit (1162), execute (798), grep (611). · Source read of \~/.local/share/opencode/opencode.db, grouped counts over session\_part type='tool', 2026-12-12
- `evidence-token-estimate-single` · For messages with exactly one tool call, the average output+reasoning tokens per call differ a lot by tool: write \~2364, question \~1067, edit \~650, execute \~587, shell \~432, readonly read/grep/glob \~100-440. This is the clean, no-splitting subset of the data. · Source read of \~/.local/share/opencode/opencode.db, avg(output+reasoning) per single-tool message grouped by tool name, 2026-12-12
- `evidence-code-tokens-read` · effort-meter.mjs already sums message tokens per model (functions around line 552-587) and reports input/output/reasoning/cache, but the tool breakdown (recordTool, buckets) is built only from session\_part while tokens come only from session\_message, so the two are merged only at the model level, never per tool. · Source source read of effort-meter.mjs, 2026-12-12
- `answer-classification-tool` · The stakeholder confirmed reusing the parent classification for this increment: general with the evaluation overlay (repeatable-quality). · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-12
- `answer-purpose-efficiency` · The stakeholder chose cross-model efficiency as the primary purpose: compare tokens spent per tool call across models. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-12 · Dimensions `purpose`
- `answer-attribution-step` · The stakeholder chose to attribute a whole assistant response's tokens to the tool(s) used in that response (the step), with no splitting between parallel calls. · Source stakeholder answer in the OpenCode question dialog, round 1, 2026-12-12 · Dimensions `scope`
- `answer-tool-metric` · The stakeholder chose to show token kinds separately per tool (input / output / reasoning / cache), not a single blended number. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-12 · Dimensions `scope`
- `answer-tool-multicall` · The stakeholder chose to attribute a response's tokens to every tool it used, accepting that per-tool sums can exceed the model total for multi-call responses, to be flagged in the report. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-12 · Dimensions `scope`
- `answer-tool-success` · The stakeholder said success is a ranked table of tools by tokens, so expensive and cheap tools are visible at a glance. · Source stakeholder answer in the OpenCode question dialog, round 2, 2026-12-12 · Dimensions `success`
- `answer-tool-surface` · The stakeholder chose a per-tool tokens section inside the existing report (same md/html/json), not a separate view. · Source stakeholder answer in the OpenCode question dialog, round 3, 2026-12-12 · Dimensions `scope`
- `answer-tool-inherit` · The stakeholder confirmed owners and constraints are inherited unchanged from the parent effort-meter: the owner is both consumer and acceptance authority, and the source stays the local opencode.db read-only. · Source stakeholder answer in the OpenCode question dialog, round 3, 2026-12-12 · Dimensions `stakeholders`, `acceptance-owner`, `constraints`
- `answer-tool-eval-cases` · The stakeholder chose existing sessions of one project as the representative case, plus the empty case: a project with no tool calls must render without error. · Source stakeholder answer in the OpenCode question dialog, round 3, 2026-12-12 · Dimensions `evaluation-cases`
- `answer-baseline-approval-tool` · The stakeholder reviewed the per-tool token discovery baseline and confirmed it is sufficient; as acceptance owner they approved the representative and empty cases. · Source stakeholder approval in the OpenCode question dialog, final round, 2026-12-12
- `evidence-cost-per-message` · OpenCode already stores money per assistant message: session\_message.data.cost (USD), computed from provider pricing. 15146 messages in the local DB have cost \> 0; the whole DB totals about \$261. It is per message, so it carries the same attribution problem as tokens (per step, not per tool call). · Source read of \~/.local/share/opencode/opencode.db, session\_message.data.cost, 2026-12-12 · Dimensions `scope`, `constraints`
- `evidence-cost-by-model` · Cost by model in the local DB: local-deepseek-v4-flash \~\$90, local-glm-5.3-flash \~\$78, local-qwen4-35b \~\$48, local-qwen3.8-flash-next \~\$38, devhands deepseek-v4.1-flash \~\$5. Local/self-hosted models show non-zero cost because OpenCode applies the provider price table. · Source read of \~/.local/share/opencode/opencode.db, sum(cost) grouped by model, 2026-12-12 · Dimensions `scope`
- `evidence-cost-per-tool` · Average cost per call on single-call responses: execute \~\$0.021, edit \~\$0.020, shell \~\$0.019, write \~\$0.016, read \~\$0.016, grep \~\$0.017, question \~\$0.011, skill \~\$0.010. Same clean no-splitting subset as the token estimate. · Source read of \~/.local/share/opencode/opencode.db, avg(cost) per single-tool message grouped by tool, 2026-12-12 · Dimensions `scope`
- `evidence-readme-cost-out-of-scope` · The current README and report state that monetary cost is deliberately out of scope; the effort-meter report only exposes token counts. Adding money is a scope change to the same report. · Source README.md line 139 and effort-meter.mjs report notes, 2026-12-12 · Dimensions `scope`, `constraints`
- `answer-cost-source` · The stakeholder chose to use OpenCode's per-message cost field as the price source, with no separate price table. · Source stakeholder answer in the OpenCode question dialog, cost round, 2026-12-12 · Dimensions `scope`
- `answer-cost-metric` · The stakeholder chose to show cost per tool call (same step unit as tokens) plus totals by tool and for the report. · Source stakeholder answer in the OpenCode question dialog, cost round, 2026-12-12 · Dimensions `scope`
- `answer-cost-surface` · The stakeholder chose a separate money block, broken down by model and by tool. · Source stakeholder answer in the OpenCode question dialog, cost round, 2026-12-12 · Dimensions `scope`
- `answer-cost-currency` · The stakeholder chose USD rounded to 2 decimals. · Source stakeholder answer in the OpenCode question dialog, cost round, 2026-12-12 · Dimensions `scope`

### Findings

- `finding-tokens-per-message` · supported · Token usage is stored only per assistant message, so per-tool cost is an attribution, not a direct measurement. · session\_message.data.tokens is the only token source; tool parts carry no tokens. · Evidence `evidence-tokens-per-message`
- `finding-tool-parts-joinable` · supported · Tool calls (session\_part, type='tool') and their message's tokens can be joined by message\_id, so a per-tool total is computable. · Both tables share message\_id/session\_id and the report already reads both. · Evidence `evidence-tool-parts-per-message`, `evidence-code-tokens-read`
- `finding-attribution-needed` · supported · 41% of tool calls share their response with other calls (up to 11), so any per-tool number needs an explicit attribution rule. · Grouped counts show 12617 calls over 9541 messages. · Evidence `evidence-tool-parts-per-message`
- `finding-single-call-clean` · supported · 59% of calls are the only call in their response, giving a clean subset; generation tokens per call clearly differ by tool. · Average output+reasoning per single-call message: write \~2364, edit \~650, shell \~432, read \~336. · Evidence `evidence-token-estimate-single`
- `finding-purpose-efficiency` · supported · The analysis should compare models by tokens spent per tool call. · The stakeholder chose cross-model efficiency as the purpose. · Evidence `answer-purpose-efficiency`
- `finding-classification-continuity` · supported · This increment belongs to the same evaluation effort as the parent discovery. · The stakeholder confirmed the same classification. · Evidence `answer-classification-tool`, `evidence-parent-classification`
- `finding-metric-per-kind` · supported · The report shows token kinds per tool separately rather than one blended number. · The stakeholder chose separate columns. · Evidence `answer-tool-metric`
- `finding-multicall-attribution` · supported · A response's tokens attach to every tool used in it, accepting possible over-count for batched responses. · The stakeholder chose whole-response attribution per tool. · Evidence `answer-tool-multicall`
- `finding-success-ranking` · supported · Success is a ranked table of tools by tokens per call. · The stakeholder named this observable result. · Evidence `answer-tool-success`
- `finding-surface-section` · supported · Per-tool tokens appear as a section of the existing report. · The stakeholder chose the in-report section. · Evidence `answer-tool-surface`
- `finding-inherit-owners` · supported · Owners and constraints carry over unchanged from the parent effort-meter. · The stakeholder confirmed inheritance. · Evidence `answer-tool-inherit`
- `finding-eval-case-sessions` · supported · The representative case is existing sessions of one project, plus the no-tool project. · The stakeholder chose these cases. · Evidence `answer-tool-eval-cases`
- `finding-cost-per-message` · supported · Money is stored per assistant message in session\_message.data.cost, so per-tool cost is an attribution like tokens. · data.cost is the only money source; tool parts carry no cost. · Evidence `evidence-cost-per-message`
- `finding-cost-no-price-table` · supported · No separate price table is needed because OpenCode already computed data.cost from provider pricing. · 15146 messages carry a non-zero cost. · Evidence `evidence-cost-per-message`
- `finding-cost-per-tool-clean` · supported · On single-call responses the cost per call differs by tool and is directly comparable. · execute \~\$0.021, edit \~\$0.020, shell \~\$0.019, read \~\$0.016 per call. · Evidence `evidence-cost-per-tool`
- `finding-cost-scope-change` · supported · Reporting money is a scope change to the current report, which states cost is out of scope. · The README and report notes exclude cost today. · Evidence `evidence-readme-cost-out-of-scope`
- `finding-cost-metric` · supported · The money metric is cost per tool call plus totals by tool and for the report. · The stakeholder chose this metric. · Evidence `answer-cost-metric`
- `finding-cost-surface` · supported · Money appears as a separate block, broken down by model and by tool. · The stakeholder chose the separate block. · Evidence `answer-cost-surface`
- `finding-cost-currency` · supported · Money is shown in USD to 2 decimals. · The stakeholder chose USD with 2 decimals. · Evidence `answer-cost-currency`
- `finding-cost-pricing-caveat` · supported · Money is only as correct as OpenCode's price table; local models show non-zero cost. · Local models dominate the total with non-zero cost. · Evidence `evidence-cost-by-model`

## Risk register

- `risk-tool-overcount` · resolved · noncritical · Per-tool token sums can exceed the model total because one response may batch several calls, which could mislead a reader comparing tool totals with the model total. · Affects `req-tool-tokens-metrics` · Ledger references `answer-tool-multicall`, `evidence-tool-parts-per-message` · The report states the over-count and attributes a response's tokens to each tool it used, per the confirmed attribution decision.
- `risk-cost-pricing` · resolved · noncritical · Cost is only as correct as OpenCode's price table: local/self-hosted models show non-zero cost, so a money number can look real while it is a modelled price. · Affects `req-cost-by-model`, `req-cost-per-tool` · Ledger references `evidence-cost-by-model` · The report labels money as coming from OpenCode's price table and keeps it beside tokens, not as a billing source.

## Open questions

No open questions recorded.

## Discovery readiness report

**Ready**

- **Pass** · `purpose` · A supported decision covers the dimension. · `decision-tool-purpose`
- **Pass** · `scope` · A supported decision covers the dimension. · `decision-tool-metric`, `decision-tool-multicall`, `decision-tool-surface`, `decision-cost-source`, `decision-cost-metric`, `decision-cost-surface`, `decision-cost-currency`
- **Pass** · `stakeholders` · A supported decision covers the dimension. · `decision-tool-inherit`
- **Pass** · `success` · A supported decision covers the dimension. · `decision-tool-success`
- **Pass** · `constraints` · A supported decision covers the dimension. · `decision-tool-inherit`
- **Pass** · `evaluation-cases` · A supported decision covers the dimension. · `decision-tool-eval-cases`
- **Pass** · `acceptance-owner` · A supported decision covers the dimension. · `decision-tool-inherit`
- **Excluded** · `accessible-task-completion` · The dimension is inapplicable.
- **Excluded** · `authority` · The dimension is inapplicable.
- **Excluded** · `information-handling` · The dimension is inapplicable.
- **Pass** · `baseline-review` · Template `general` · The stakeholder reviewed the money-block baseline (4 decisions, 2 requirements, 1 risk) and confirmed it is sufficient. · `review-baseline-stakeholder-cost`
- **Pass** · `evaluation-plan-review` · Template `evaluation` · The acceptance owner approved rendering and empty-project checks for the money block. · `review-evaluation-plan-acceptance-cost`
- **Excluded** · `information-handling-approval` · Template `security` · The criterion is inapplicable.

### Recorded assessments, reviews, and approvals

- `review-baseline-stakeholder-cost` · `baseline-review` · passed · current subject · andrey.berezin (`stakeholder`) · stakeholder approval in the OpenCode question dialog, cost round, 2026-12-12 · The stakeholder reviewed the money-block baseline (4 decisions, 2 requirements, 1 risk) and confirmed it is sufficient.
- `review-evaluation-plan-acceptance-cost` · `evaluation-plan-review` · passed · current subject · andrey.berezin (`acceptance-owner`) · stakeholder approval in the OpenCode question dialog, cost round, 2026-12-12 · The acceptance owner approved rendering and empty-project checks for the money block.
