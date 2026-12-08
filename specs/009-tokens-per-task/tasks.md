# Tasks: Токены на задачу в главной таблице отчёта

**Input**: Design documents from `/specs/009-tokens-per-task/`

**Prerequisites**: plan.md, spec.md, contracts/report.md

**Tests**: Включены. Тест пишется вместе с реализацией в `tests/render.test.mjs`
(медиана токенов/задача в `md`/`html`/`json` на фикстуре с субагентом).

**Organization**: Задачи сгруппированы по user story; пути — от корня репозитория.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 из spec.md

---

## Phase 1: Setup

- [x] T001 Спека и документы: `specs/009-tokens-per-task/` (spec/plan/tasks/contract/checklist).

---

## Phase 2: Foundational

- [x] T002 `effort-meter.mjs`: в цикле по моделям `aggregate` собрать `taskTokens` по задачам модели (`input+output+reasoning` без кэша) и `medTokens` (медиана, как `medActions`).

**Checkpoint**: `medTokens` доступен в результате агрегации.

---

## Phase 3: User Story 1 - Токены на задачу рядом с усилием (Priority: P1) 🎯 MVP

**Goal**: главная таблица `md`/`html` показывает медиану токенов на задачу и бар.

**Independent Test**: фикстура с известными токенами → в главной таблице есть
«медиана токенов/задача» и число `medTokens`; `json.models[].medTokens` совпадает.

### Tests for User Story 1 ⚠️

- [x] T003 [P] [US1] `tests/render.test.mjs`: тест «главная таблица несёт медиану токенов на задачу» — `md` и `html` содержат заголовок и число, `json.models[].medTokens` равен сумме `input+output+reasoning` задач доминирующей модели.

### Implementation for User Story 1

- [x] T004 [US1] `effort-meter.mjs` `renderMarkdown`: колонка «медиана токенов/задача» + бар после `p90`; масштаб бара — доля от максимума `medTokens` в отчёте.
- [x] T005 [US1] `effort-meter.mjs` `renderHtml`: те же колонки, бар — нейтральный `.bar`.

**Checkpoint**: токены на задачу видны в главной таблице `md`/`html`; тест T003 зелёный.

---

## Phase 4: User Story 2 - Метрика согласована с остальным отчётом (Priority: P2)

**Goal**: JSON несёт `medTokens`; контракт и подписи описывают метрику и масштаб бара.

**Independent Test**: `tests/schema.test.mjs` проходит с полем `medTokens`; README и
«Как читать цифры» называют метрику.

### Implementation for User Story 2

- [x] T006 [US2] `specs/001-effort-meter-cli/contracts/report.schema.json`: добавить `medTokens` в `definitions.model` (required + property, integer ≥ 0).
- [x] T007 [US2] `README.md` (раздел «Что измеряется») и «Как читать цифры» в `effort-meter.mjs`: описать токены на задачу (`input+output+reasoning`) и масштаб бара (доля от максимума).

**Checkpoint**: контракт и документация согласованы с реализацией.

---

## Phase 5: Finish

- [x] T008 Полный набор `node --test tests/` — зелёный; секция «Завершение» в spec.md заполнена.
- [x] T009 Коммиты (feat: ядро + тест + схема; docs: спека + README) — оставлены владельцу (в дереве есть несвязанные незакоммиченные правки).

---

## Dependencies & Execution Order

- T002 → T004/T005/T006 (нужен `medTokens`).
- T004 и T005 — один файл (`effort-meter.mjs`), последовательно.
- T007 зависит от T002 (термины), T003 — независим (пишется до/вместе с T004/T005).
- T008 — после всех.

## Notes

- [P] — только для T003 (отдельный файл теста).
- Метрика аддитивна и не меняет Effort Index, контролируемый отчёт и коды возврата.
