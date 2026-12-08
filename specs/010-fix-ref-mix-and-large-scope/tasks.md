# Tasks: Смешение ref и падение на большой выборке

**Input**: Design documents from `/specs/010-fix-ref-mix-and-large-scope/`

**Prerequisites**: plan.md, spec.md, contracts/

**Tests**: Включены. `tests/controlled.test.mjs` (смена коммита), `tests/aggregate.test.mjs`
(большая выборка), `tests/helpers/fixture.mjs` (транзакция).

**Organization**: Задачи сгруппированы по user story; пути — от корня репозитория.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 из spec.md

---

## Phase 1: Setup

- [x] T001 Спека и документы: `specs/010-fix-ref-mix-and-large-scope/` (spec/plan/tasks/contracts/checklist).

---

## Phase 2: Foundational

- [x] T002 [P] `tests/helpers/fixture.mjs`: обернуть вставки фикстуры в одну транзакцию (`BEGIN`/`COMMIT`), чтобы большая фикстура собиралась быстро; поведение остальных фикстур не меняется.

---

## Phase 3: User Story 1 - Прогоны одной задачи не смешиваются по ref (Priority: P1) 🎯 MVP

**Goal**: смена коммита между повторными запусками даёт код `2`; манифест не перезаписывается; коммит фиксируется в манифесте.

**Independent Test**: запуск на `HEAD` → новый коммит → повторный запуск: код `2`, число
прогонов и sha256 в манифесте не изменились.

### Tests for User Story 1 ⚠️

- [x] T003 [US1] `tests/controlled.test.mjs`: тест «смена коммита не смешивает прогоны» — первый `run` ок, затем `git commit --allow-empty`, повторный `run` → код `2`, `stderr` про ref/коммит, `runs.length` и sha256 прежние.

### Implementation for User Story 1

- [x] T004 [US1] `effort-meter.mjs` `runControlled`: после защиты по sha256 добавить защиту по коммиту (сравнить `existing.task.commit`/`ref` с текущими) и записать `commit` в `manifest.task`.
- [x] T005 [P] [US1] `specs/003-controlled-runs/contracts/manifest.schema.json`: добавить необязательное `task.commit` (строка), чтобы контракт не расходился с кодом.

**Checkpoint**: смешение коммитов невозможно; манифест хранит коммит.

---

## Phase 4: User Story 2 - Большая выборка не роняет отчёт (Priority: P1)

**Goal**: отчёт строится на выборке в 130 000 сессий без `RangeError`; границы окна верные.

**Independent Test**: фикстура на 130 000 сессий → `aggregate` возвращает результат,
`window.first`/`window.last` равны min/max времени сессий.

### Tests for User Story 2 ⚠️

- [x] T006 [US2] `tests/aggregate.test.mjs`: тест «большая выборка не роняет расчёт границ окна» — 130 000 сессий, `window.first`/`window.last` равны крайним `timeCreated`/`timeUpdated`.

### Implementation for User Story 2

- [x] T007 [US2] `effort-meter.mjs` `aggregate`: заменить `Math.min(...sessions.map(...))`/`Math.max(...)` на `reduce`.

**Checkpoint**: большая выборка считается; значения границ прежние.

---

## Phase 5: Finish

- [x] T008 [P] README: в разделе контролируемых прогонов указать правило «прогоны одной задачи — на одном коммите; смена ref отклоняется».
- [x] T009 [P] `.specify/feature.json` → `specs/010-fix-ref-mix-and-large-scope`.
- [x] T010 Полный набор `node --test tests/` — зелёный; секция «Завершение» в spec.md заполнена.
- [x] T011 Коммиты (fix: ядро + тесты; docs: спека + README); слияние в `main` — через PR владельцем.
