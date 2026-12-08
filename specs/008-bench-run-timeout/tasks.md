# Tasks: Таймаут прогона `/effort-bench` — 1 час по умолчанию

**Input**: Design documents from `/specs/008-bench-run-timeout/`

**Prerequisites**: plan.md, spec.md, contracts/cli.md

**Tests**: Включены. Тесты пишутся вместе с реализацией в `tests/cli.test.mjs`
(значение дефолта и `--help`) и `tests/controlled.test.mjs` (механизм таймаута).

**Organization**: Задачи сгруппированы по user story; пути — от корня репозитория.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 из spec.md

---

## Phase 1: Setup

- [x] T001 Спека и документы: `specs/008-bench-run-timeout/` (spec/plan/tasks/contract/checklist).

---

## Phase 2: Foundational

- [x] T002 `effort-meter.mjs`: константа `DEFAULT_RUN_TIMEOUT_SEC = 3600` после импортов; использовать её в резолве таймаута (`opts.timeout ?? task.timeoutSec ?? DEFAULT_RUN_TIMEOUT_SEC`) и в `HELP`; экспортировать константу.

**Checkpoint**: дефолт задан в одном месте.

---

## Phase 3: User Story 1 - Дефолт 1 час (Priority: P1) 🎯 MVP

**Goal**: прогон без `--timeout`/frontmatter получает таймаут 3600 с; `--help` его показывает.

**Independent Test**: значение `DEFAULT_RUN_TIMEOUT_SEC === 3600`; `--help` содержит
`по умолчанию: 3600`.

### Tests for User Story 1 ⚠️

- [x] T003 [P] [US1] `tests/cli.test.mjs`: импорт `DEFAULT_RUN_TIMEOUT_SEC`; тест «дефолт таймаута — 1 час» (значение 3600 и строка `--help`).

### Implementation for User Story 1

- [x] T004 [US1] `effort-meter.mjs`: T002 (реализация совпадает с задачей константы).

**Checkpoint**: дефолт 3600 в ядре и справке; тест зелёный.

---

## Phase 4: User Story 2 - Явное значение важнее дефолта (Priority: P2)

**Goal**: механизм таймаута не сломан: `--timeout 1` обрывает прогон ошибкой `таймаут 1с`;
потолка нет.

**Independent Test**: медленная заглушка (`EFFORT_METER_FAKE_DELAY_MS=3000`) +
`--timeout 1` → прогон `failed`, `error === 'таймаут 1с'`.

### Tests for User Story 2 ⚠️

- [x] T005 [US2] `tests/controlled.test.mjs`: обрыв прогона по `--timeout 1` — статус `failed`, ошибка `таймаут 1с`.

### Implementation for User Story 2

- [x] T006 [US2] Приоритет и валидация не меняются (существующий код `runModel`/`parseArgs`); менять нечего — подтверждено тестом T005 и тестами 003.

**Checkpoint**: обратная совместимость подтверждена.

---

## Phase 5: Finish

- [x] T007 [P] README: в списке опций режима `run` указать дефолт `--timeout` — 1 час (3600 с).
- [x] T008 Полный набор `node --test tests/` — зелёный; секция «Завершение» в spec.md заполнена.
- [x] T009 Коммиты (feat: ядро + тесты; docs: спека + README); слияние в `main` — через PR владельцем.
