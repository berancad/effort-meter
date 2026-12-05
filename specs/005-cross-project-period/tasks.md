---

description: "Task list — Область всех проектов и готовые периоды (--scope)"
---

# Tasks: Область всех проектов и готовые периоды (`--scope`)

**Input**: Design documents from `/specs/005-cross-project-period/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/scope.md](./contracts/scope.md), [quickstart.md](./quickstart.md)

**Tests**: Включены — репозиторий ведёт набор `node:test` (`tests/`), границы периодов и валидация опций измеримы.

**Organization**: Задачи сгруппированы по пользовательским историям (US1–US3). Почти вся логика — в одном файле `effort-meter.mjs`, поэтому внутри файла задачи последовательны; `[P]` отмечены задачи в разных файлах.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно выполнять параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 / US3
- Везде указаны точные пути к файлам

## Path Conventions

- Single project: `effort-meter.mjs`, `tests/`, `specs/` в корне репозитория.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Подготовить ветку и зелёный baseline.

- [X] T001 Создать ветку `005-cross-project-period` от текущего HEAD
- [X] T002 [P] Прогнать `node --test tests/` и подтвердить, что набор зелёный до изменений

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Фикстура с несколькими проектами и чистые функции окон, от которых зависят тесты всех историй.

**⚠️ CRITICAL**: без мультипроектной фикстуры нельзя проверить «все проекты».

- [X] T003 Расширить `tests/helpers/fixture.mjs`: параметр `projects: [...]` (несколько строк `project`) и `session.projectId` для привязки сессии к строке проекта; обратная совместимость с одиночным `project`
- [X] T004 Добавить в `effort-meter.mjs` чистые функции `startOfLocalDay(now)` и `scopeWindow(scope, now)` (по [research.md](./research.md) R2); экспортировать обе

**Checkpoint**: фикстура умеет несколько проектов; окна считаются и тестируются изолированно.

---

## Phase 3: User Story 1 - Усилия всех моделей за текущие сутки (Priority: P1) 🎯 MVP

**Goal**: `--scope day` — все проекты, окно с локальной полуночи текущих суток; имя файла `reports/day-<дата>.<ext>`.

**Independent Test**: сессии двух проектов сегодня → отчёт по обеим моделям; `aggregate({all:true})` не фильтрует по проекту; файл `day-<дата>.md`.

### Tests for User Story 1

- [X] T005 [P] [US1] Юнит-тесты `scopeWindow` в `tests/aggregate.test.mjs`: `day` → since = локальная полночь, until = null; `yesterday` → полные прошлые сутки (`until = since + сутки − 1 мс`); `week` → понедельник (проверить на фиксированном понедельнике и не-понедельнике)
- [X] T006 [P] [US1] Тест `aggregate` с `project.all` в `tests/aggregate.test.mjs`: сессии с двумя разными `project_id` попадают в отчёт, фильтр по проекту не применяется
- [X] T007 [P] [US1] CLI-тесты в `tests/cli.test.mjs`: `--scope day` (без `--project`) строит отчёт по мультипроектной базе; имя файла по умолчанию `day-<дата>.md`

### Implementation for User Story 1

- [X] T008 [US1] `parseArgs` в `effort-meter.mjs`: добавить `--scope` (дефолт `project`, флаг `projectGiven` при явном `--project`), валидация значения и конфликтов (FR-002, FR-007, FR-008, FR-009)
- [X] T009 [US1] `aggregate` в `effort-meter.mjs`: первая ветка `if (project.all) { where = []; params = []; }` (FR-003)
- [X] T010 [US1] `resolveScope(opts, now)` в `effort-meter.mjs`: вернуть либо `resolveProject(...)`, либо синтетический `{ all: true, … }` с окном из `scopeWindow`; подключить в `main()` вместо прямого `resolveProject`
- [X] T011 [US1] Имя файла по умолчанию в `main()`: `reports/<scope>-<дата>.<ext>` для all-режимов (FR-011)

**Checkpoint**: US1 работает на синтетической мультипроектной базе; `--scope day` даёт срез за сутки.

---

## Phase 4: User Story 2 - Вчера и текущая неделя (Priority: P2)

**Goal**: `--scope yesterday` — полные прошлые сутки; `--scope week` — с понедельника текущей недели.

**Independent Test**: на фиксированном `now` `yesterday` покрывает ровно прошлые сутки, `week` начинается с понедельника; отчёты строятся во всех трёх форматах.

### Tests for User Story 2

- [X] T012 [P] [US2] Тесты `scopeWindow('yesterday'|'week')` на фиксированном `now` в `tests/aggregate.test.mjs` (включая `week` в понедельник) — расширение T005 покрытием крайних случаев
- [X] T013 [P] [US2] CLI-тесты в `tests/cli.test.mjs`: имена файлов `yesterday-<дата>.md` и `week-<дата>.md`; `--scope yesterday --stdout` даёт код 0

### Implementation for User Story 2

- [X] T014 [US2] Убедиться, что `scopeWindow` покрывает `yesterday`/`week` (границы из T004) и окно доходит до `aggregate` через `resolveScope`; при необходимости поправить `main()`

**Checkpoint**: US1 и US2 работают; три пресета дают корректные окна.

---

## Phase 5: User Story 3 - Произвольная область и обратная совместимость (Priority: P3)

**Goal**: `--scope all` с явным окном; без `--scope` — прежний отчёт; область и период видны в шапке; контракты/README обновлены.

**Independent Test**: без `--scope` отчёт идентичен версии до фичи; `--scope all --since --until` не фильтрует по проекту; конфликтующие комбинации — код 2; `--help`/README называют значения.

### Tests for User Story 3

- [X] T015 [P] [US3] CLI-тесты валидации в `tests/cli.test.mjs`: `--scope month` → код 2; `--scope day --project …` → код 2; `--scope day --since …` → код 2; `--scope day --basis controlled` → код 2
- [X] T016 [P] [US3] Тест обратной совместимости в `tests/cli.test.mjs`: без `--scope` тело отчёта совпадает при двух запусках и не содержит поля `scope` в области `all`
- [X] T017 [P] [US3] Тесты рендера в `tests/render.test.mjs`: md/html/json содержат область (`все проекты`) и запрошенное окно; JSON `project.all === true`, `project.scope`, `window.scope`
- [X] T018 [P] [US3] Тест `--help` в `tests/cli.test.mjs`: содержит `--scope`, `day`, `yesterday`, `week` и дефолт `project`

### Implementation for User Story 3

- [X] T019 [US3] Рендеры `effort-meter.mjs`: md (~1054) и html (~1256) — строка «Область: все проекты» для `project.all`, иначе «Проект»; период с запрошенным окном (локально) плюс данные-окно; `fmtLocal(ms)`
- [X] T020 [US3] JSON `effort-meter.mjs`: `project.all`, `project.scope`, `window.scope` (FR-010)
- [X] T021 [P] [US3] Амендить `specs/001-effort-meter-cli/contracts/cli.md`: строка `--scope` и пример
- [X] T022 [P] [US3] Амендить `specs/001-effort-meter-cli/contracts/report.schema.json`: `project.worktree` nullable, обязательные `project.all`/`project.scope`, `window.scope`
- [X] T023 [P] [US3] Амендить `specs/001-effort-meter-cli/data-model.md`: поля `project.all`/`scope`
- [X] T024 [P] [US3] Обновить `README.md`: раздел «Область и периоды (`--scope`)» с примерами day/yesterday/week/all
- [X] T025 [US3] `--help` в `effort-meter.mjs`: описать `--scope`, пять значений, дефолт `project`, неделю с понедельника (FR-013)

**Checkpoint**: все три истории функциональны; обратная совместимость и документация подтверждены.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Финальная валидация и коммит.

- [X] T026 [P] Прогнать `node --test tests/` и чек-лист [quickstart.md](./quickstart.md)
- [X] T027 Проверить read-only источника: digest `opencode.db` до и после запуска отчёта совпадает (SC-007)
- [X] T028 Прогнать реальные запуски `--scope day|yesterday|week|all` на живой базе и убедиться, что область/период в шапке корректны
- [X] T029 Прокоммитить изменения логическими фиксациями (код + тесты; доки/спеки отдельно)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: без зависимостей.
- **Foundational (Phase 2)**: после Setup; блокирует тесты и логику всех историй.
- **User Stories (Phase 3+)**: US1, US2, US3 правят `effort-meter.mjs` (тот же файл) — код-задачи идут последовательно; амендменты 001 и README параллельны.
- **Polish (Phase 6)**: после всех историй.

### User Story Dependencies

- **US1 (P1)**: MVP; вводит опцию, окна `day` и ветку `all`.
- **US2 (P2)**: опирается на `scopeWindow` из US1 (границы `yesterday`/`week`); код общий с US1.
- **US3 (P3)**: опирается на US1/US2 (представление области, обратная совместимость, доки).

### Within Each User Story

- Тесты пишутся и падают до реализации (T005–T007, T012–T013, T015–T018).
- `scopeWindow` (T004) до `resolveScope` (T010) и рендера (T019).

### Parallel Opportunities

- T003 (фикстура) и T004 (функции окон) — параллельны.
- T005/T006/T007 — параллельны (разные файлы/тесты); T012–T013, T015–T018 — параллельны.
- T021–T024 — параллельны (разные файлы: 001-контракты и README).

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 Setup → Phase 2 Foundational.
2. Phase 3 (US1): `--scope day` + ветка `all` + имя файла.
3. **STOP and VALIDATE**: `node --test tests/`, запуск `--scope day` на реальной базе.
4. Демонстрируем MVP (срез за сутки по всем проектам).

### Incremental Delivery

1. Setup + Foundational → база.
2. US1 → `day` → валидация → MVP.
3. US2 → `yesterday`/`week` → валидация.
4. US3 → `all` + рендер + доки/контракты → валидация.
5. Polish → quickstart + read-only digest + коммит.

---

## Notes

- `[P]` = разные файлы, нет зависимостей.
- Вся продуктовая логика — в одном файле `effort-meter.mjs` (конституция III).
- «Все проекты» = пропуск фильтра по проекту, а не перечисление id.
- Отбор по `time_created` — известное ограничение (не активность); документируется.
- Пресеты считают границы локальным календарём (устойчиво к DST); `until = null` = «до запуска».
- Проверять тесты на красноту до реализации; коммит после каждой логической группы.
