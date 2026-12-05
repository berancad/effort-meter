# Tasks: Параллельные контролируемые прогоны и надёжная отмена

**Input**: Design documents from `/specs/007-controlled-runs-concurrency/`

**Prerequisites**: plan.md, spec.md, contracts/cli.md

**Tests**: Включены. Тесты пишутся вместе с реализацией в `tests/controlled.test.mjs`
и `tests/cli.test.mjs`; хелперы `tests/helpers/fake-opencode.mjs` и
`tests/helpers/controlled-env.mjs` дополняются.

**Organization**: Задачи сгруппированы по user story; каждая история независимо
проверяема. Пути — от корня репозитория.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 / US3 из spec.md

---

## Phase 1: Setup

- [x] T001 Ветка `007-controlled-runs-concurrency` от `main`; каталог спеки и документы (spec/plan/tasks/contract).

---

## Phase 2: Foundational

**Purpose**: Разбор новой опции и задержка заглушки — без этого не тестируется ни одна история.

- [x] T002 [P] `effort-meter.mjs`: в `parseArgs` добавить `--concurrency` (валидация `intOption ≥ 1`, код 2); в `HELP` — строка опции с дефолтом; в `readTaskFile` — frontmatter `concurrency` (как `timeout`).
- [x] T003 [P] `tests/helpers/fake-opencode.mjs`: `EFFORT_METER_FAKE_DELAY_MS` — задержка прогона через `Atomics.wait` (без busy-wait).
- [x] T004 [P] `tests/helpers/controlled-env.mjs`: `writeTask` принимает `concurrency` и пишет его во frontmatter.

**Checkpoint**: опция парсится и валидируется; заглушка умеет медленный прогон.

---

## Phase 3: User Story 1 - Параллельные прогоны (Priority: P1) 🎯 MVP

**Goal**: пул воркеров над очередью моделей; при K=1 поведение идентично 1.1.

**Independent Test**: три модели с задержкой при `--concurrency 2` — интервалы прогонов пересекаются, харнесс быстрее последовательного; при `--concurrency 1` — не пересекаются; при дефолте все три стартуют одновременно.

### Tests for User Story 1 ⚠️

- [x] T005 [P] [US1] `tests/controlled.test.mjs`: `--concurrency 2` на трёх моделях с задержкой — все три прогона `ok` в манифесте, интервалы пересекаются, стена-время меньше последовательного.
- [x] T006 [P] [US1] `tests/controlled.test.mjs`: дефолт (без флага) — все модели стартуют одновременно (интервалы пересекаются); `--concurrency 1` — интервалы не пересекаются (второй стартует после завершения первого).
- [x] T007 [P] [US1] `tests/controlled.test.mjs`: `concurrency` из frontmatter задачи; флаг важнее frontmatter.
- [x] T008 [P] [US1] `tests/controlled.test.mjs`: `--concurrency` больше числа моделей — исполняются все прогоны, без ошибки.

### Implementation for User Story 1

- [x] T009 [US1] `effort-meter.mjs`: `runModel` → promise-обёртка над `spawn`; накопление stdout/stderr (хвост ≤ 64 МБ); таймер прогона (SIGTERM → 5 с → SIGKILL); статусы как в 1.1; регистрация ребёнка в `active`.
- [x] T010 [US1] `effort-meter.mjs`: `runControlled` → async; пул воркеров (`K = clamp(concurrency, 1, models.length)`); запись манифеста и сводка по завершении каждого прогона; id прогона с индексом; проверка `interrupted` перед spawn.
- [x] T011 [US1] `effort-meter.mjs`: ветка `run` в `main()` — promise-цепочка с `process.exit(code)`; режим отчёта не тронут.
- [x] T012 [US1] Добиться зелёными T005–T008 и всех существующих тестов 003 без правок ожиданий.

**Checkpoint**: MVP — параллельные прогоны работают; `--concurrency 1` обратно совместим с 1.1.

---

## Phase 4: User Story 2 - Надёжная отмена SIGINT (Priority: P2)

**Goal**: SIGINT отменяет активные прогоны, не запускает новые, сохраняет манифест, код `130`.

**Independent Test**: харнесс с двумя моделями и долгой заглушкой; SIGINT во время первого прогона → код 130, один прогон `cancelled`, второй не запущен.

### Tests for User Story 2 ⚠️

- [x] T013 [US2] `tests/controlled.test.mjs`: асинхронный `spawn` CLI, SIGINT через ~2 с — код 130; манифест: ровно один прогон, статус `cancelled`; второй прогон не запущен.

### Implementation for User Story 2

- [x] T014 [US2] `effort-meter.mjs`: обработчик SIGINT убивает всех детей из `active`; воркеры проверяют флаг перед следующим прогоном; прогон, прерванный до spawn, помечается `cancelled` без запуска OpenCode; итоговый код `130`.

**Checkpoint**: контрактный код 130 из 003 становится реально работающим.

---

## Phase 5: User Story 3 - Валидация и границы (Priority: P3)

**Goal**: неверное значение — код 2 до запуска моделей; провалы параллельных прогонов фиксируются.

- [x] T015 [P] [US3] `tests/cli.test.mjs`: `--concurrency 0`/`abc` → код 2; `parseArgs` — дефолт `null`, значение флага разбирается; `--help` описывает `--concurrency`.
- [x] T016 [P] [US3] `tests/controlled.test.mjs`: провал всех параллельных прогонов (`EFFORT_METER_FAKE_EXIT=3`) — код 0, три записи `failed` в манифесте.

**Checkpoint**: вся валидация на месте.

---

## Phase 6: Finish

- [x] T017 [P] README: раздел «Контролируемые прогоны» — `--concurrency` и frontmatter `concurrency`, отмена SIGINT (код 130), ограничение wall-clock под контеншеном; список опций режима `run`.
- [x] T018 Полный набор `node --test tests/` — зелёный; секция «Завершение» в spec.md заполнена.
- [x] T019 Коммиты в ветке: feat (ядро + тесты), docs (спека + README). Слияние в `main` — через PR владельцем.
