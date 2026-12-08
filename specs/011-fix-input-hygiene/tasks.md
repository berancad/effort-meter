# Tasks: Гигиена входов харнесса и выбор проекта

**Input**: Design documents from `/specs/011-fix-input-hygiene/`

**Prerequisites**: plan.md, spec.md, contracts/

**Tests**: Включены. `tests/controlled.test.mjs` (имя задачи, путь OpenCode),
`tests/aggregate.test.mjs` (выбор проекта, отсутствие `title`).

**Organization**: Задачи сгруппированы по user story; пути — от корня репозитория.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1–US4 из spec.md

---

## Phase 1: Setup

- [x] T001 Спека и документы: `specs/011-fix-input-hygiene/` (spec/plan/tasks/contracts/checklist).

---

## Phase 2: User Story 1 - Имя задачи не выводит запись из каталога прогонов (Priority: P1)

**Goal**: frontmatter `name` очищается; путь манифеста и worktree остаётся внутри `--controls-dir`.

### Tests for User Story 1 ⚠️

- [x] T002 [US1] `tests/controlled.test.mjs`: задача с `name: ../../evil` → код 0, единственный `.json`-манифест внутри `--controls-dir`.

### Implementation for User Story 1

- [x] T003 [US1] `effort-meter.mjs` `readTaskFile`: `name` из frontmatter через `slugify`; результат `.`/`..` заменять на `task`.

**Checkpoint**: опасное имя не выходит за каталог прогонов; обычные имена не меняются.

---

## Phase 3: User Story 2 - Несуществующий путь OpenCode не подменяется (Priority: P1)

**Goal**: явный путь без файла → код `2`; автопоиск — только когда путь не задан.

### Tests for User Story 2 ⚠️

- [x] T004 [US2] `tests/controlled.test.mjs`: `--opencode /nope/oc` → код 2, `stderr` про OpenCode, манифест не создан.

### Implementation for User Story 2

- [x] T005 [US2] `effort-meter.mjs` `resolveOpencode`: явный путь (`--opencode`/`EFFORT_METER_OPENCODE`) без файла — ошибка; автопоиск только при отсутствии явного.

**Checkpoint**: неверный путь не запускает другой бинарь.

---

## Phase 4: User Story 3 - Запуск из общего предка не подмешивает чужой проект (Priority: P1)

**Goal**: кандидат проекта — worktree-предок каталога запуска; из общего предка — `viaFallback`.

### Tests for User Story 3 ⚠️

- [x] T006 [US3] `tests/aggregate.test.mjs`: `/tmp/proj-a/sub` → проект `proj-a`; `/tmp` при проектах `/tmp/proj-a`, `/tmp/proj-b` → `viaFallback`, `ids` пуст.

### Implementation for User Story 3

- [x] T007 [US3] `effort-meter.mjs` `resolveProject`: оставить только кандидатов `abs.startsWith(r.worktree + path.sep)`.

**Checkpoint**: запуск из подкаталога работает; из общего предка чужой проект не берётся.

---

## Phase 5: User Story 4 - Мёртвое поле `title` убрано (Priority: P2)

**Goal**: `sessionsDetail` не содержит `title`.

### Tests for User Story 4 ⚠️

- [x] T008 [US4] `tests/aggregate.test.mjs`: у элемента `sessionsDetail` нет ключа `title`.

### Implementation for User Story 4

- [x] T009 [US4] `effort-meter.mjs` `sessionEntry`: удалить `title`.

**Checkpoint**: деталь отчёта не несёт поля, которое всегда `null`.

---

## Phase 6: Finish

- [x] T010 [P] README: правило выбора проекта («запуск из подкаталога; для сводки — `--scope all`») и ошибка при несуществующем `--opencode`.
- [x] T011 [P] `specs/011-fix-input-hygiene/contracts/cli.md`: дельта к контракту `010`.
- [x] T012 [P] `.specify/feature.json` → `specs/011-fix-input-hygiene`.
- [x] T013 Полный набор `node --test tests/` — зелёный; секция «Завершение» в spec.md заполнена.
- [x] T014 Коммиты (fix: ядро + тесты; docs: спека + README); PR и слияние в `main`.
