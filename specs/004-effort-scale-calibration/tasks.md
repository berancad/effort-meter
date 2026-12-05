---

description: "Task list — Калибровка шкалы усилий (K=42 + перцентильные уровни)"
---

# Tasks: Калибровка шкалы усилий — абсолютный индекс и перцентильные уровни

**Input**: Design documents from `/specs/004-effort-scale-calibration/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/effort-scale.md](./contracts/effort-scale.md), [quickstart.md](./quickstart.md)

**Tests**: Включены — репозиторий ведёт набор `node:test` (`tests/`), и критерии приёмки спеки измеримы; новые правила перцентилей требуют юнит-проверок.

**Organization**: Задачи сгруппированы по пользовательским историям (US1–US3) для независимой реализации и проверки. Почти вся логика — в одном файле `effort-meter.mjs`, поэтому внутри одного файла задачи последовательны; `[P]` отмечены задачи в разных файлах.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно выполнять параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 / US3
- Везде указаны точные пути к файлам

## Path Conventions

- Single project: `effort-meter.mjs`, `tests/`, `specs/` в корне репозитория.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Подготовить ветку и зафиксировать зелёный baseline.

- [X] T001 Создать ветку `004-effort-scale-calibration` от текущего HEAD и убедиться, что рабочее дерево чистое (кроме untracked `.discovery/effort-scale-calibration/` и `specs/004-effort-scale-calibration/`)
- [X] T002 [P] Прогнать `node --test tests/` и подтвердить, что набор зелёный до изменений

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Общий тестовый дефолт, от которого зависят тесты всех историй.

**⚠️ CRITICAL**: без этого тесты будут мерить старое `K`.

- [X] T003 Обновить тестовый дефолт `effortK` 40 → 42 в `tests/helpers/run-cli.mjs` (`defaultOpts`) и привести зависимое утверждение к новому дефолту в `tests/aggregate.test.mjs` (строка ~52: `effortIndex(6, 40)` → `effortIndex(6, 42)`)

**Checkpoint**: тестовый дефолт совпадает с новым продуктовым.

---

## Phase 3: User Story 1 - Число усилия читается одинаково в любом проекте и прогоне (Priority: P1) 🎯 MVP

**Goal**: Опорная точка по умолчанию `K = 42`; индекс остаётся абсолютным, порядок моделей от `K` не зависит.

**Independent Test**: без `--effort-k` `effort.referenceK === 42` и это видно в `--help`; одинаковая медиана даёт одинаковый индекс; порядок `modelsByEffort` не меняется при `--effort-k 20|40|100`.

### Tests for User Story 1

- [X] T004 [P] [US1] Добавить тесты дефолта и справки в `tests/cli.test.mjs`: `parseArgs([]).effortK === 42`, `parseArgs(['--effort-k','100']).effortK === 100`, вывод `runCli(['--help']).stdout` содержит `по умолчанию: 42`
- [X] T005 [P] [US1] Добавить тесты инвариантности в `tests/aggregate.test.mjs`: одинаковая медиана → одинаковый `effortIndex` на разных фикстурах; порядок `modelsByEffort` (ключи) одинаков для `effortK` 20, 40, 100

### Implementation for User Story 1

- [X] T006 [US1] Сменить дефолт `K` на 42 в `effort-meter.mjs`: `parseArgs` (`opts.effortK`, строка ~96), текст `--help` (строка ~46), фолбэк `effortIndex(medianActions, k = 42)` (строка ~219)
- [X] T007 [US1] Сменить фолбэк `: 40` → `: 42` в обеих ветках агрегации `effort-meter.mjs`: наблюдательной (строка ~572) и контролируемой (строка ~955); проверить, что `effort.referenceK` принимает переданный `--effort-k`

**Checkpoint**: US1 работает и проверяется независимо; индекс абсолютный, дефолт 42.

---

## Phase 4: User Story 2 - Уровень показывает место модели в отчёте (Priority: P2)

**Goal**: Уровни — квартили перцентиля позиции модели в отчёте, рядом число перцентиля; при `< 4` моделях метки подавлены.

**Independent Test**: отчёт с ≥ 4 моделями с различными медианами показывает все четыре уровня и перцентили; при `< 4` — `effortBand = null` и `effortPercentile`; равные медианы → равные уровень и перцентиль.

### Tests for User Story 2

- [X] T008 [US2] Добавить юнит-тесты `assignBands` в `tests/aggregate.test.mjs`: (a) ≥ 4 моделей с различными медианами → присутствуют все четыре `effortBand`, перцентиль — целое 0–100; (b) < 4 моделей → `effortBand === null` у всех, `effortPercentile` число; (c) две модели с равной `medActions` → равные `effortPercentile` и `effortBand`; (d) модель с `medActions = 0` участвует без падения
- [X] T009 [P] [US2] Добавить тесты рендера и JSON в `tests/render.test.mjs`: md/html содержат `· топ` и число перцентиля; при `< 4` моделях в md/html на месте метки `—`; JSON (`--format json`) несёт `effortPercentile` и `effortBand` (nullable) в обеих ветках; рядом с Effort Index во всех форматах присутствует `failed %` (FR-007, INV-FAILED)

### Implementation for User Story 2

- [X] T010 [US2] Добавить в `effort-meter.mjs` слой уровней (по [data-model.md](./data-model.md)): константа `MIN_MODELS_FOR_LABELS = 4`, `bandFromPercentile(p)` (`p≤25 veryheavy`, `p≤50 heavy`, `p≤75 moderate`, иначе `light`) и `assignBands(models)` (средний ранг «сверху»: `round(100·((start+1)+end)/(2·N))`); экспортировать `assignBands`, `bandFromPercentile`
- [X] T011 [US2] В наблюдательной ветке `effort-meter.mjs` (после сортировки `byEffort`, строка ~586) вызвать `assignBands(byEffort)` и убрать поштучный `bandKey` (строка ~583)
- [X] T012 [US2] В контролируемой ветке `effort-meter.mjs` (после `modelsByEffort`, строка ~969) вызвать `assignBands(modelsByEffort)` и убрать поштучный `bandKey` (строка ~963)
- [X] T013 [US2] Обновить рендеры наблюдательной ветки `effort-meter.mjs`: md (строка ~1044) и html (строка ~1250) — выводить `BAND_LABEL[effortBand] · топ {effortPercentile} %`, при `effortBand === null` — `—` и класс `band-neutral` для бара/pill (добавить правило CSS `.bar.band-neutral`/`.pill.band-neutral`)
- [X] T014 [US2] Обновить рендеры контролируемой ветки `effort-meter.mjs`: md (~1435) и html (~1574) — та же разметка уровня и перцентиля, при `effortBand === null` — `—` и класс `band-neutral` (правило CSS в контролируемом HTML-рендере)
- [X] T015 [US2] Убедиться, что JSON-вывод обеих веток `effort-meter.mjs` содержит `effortPercentile` (integer 0–100) и nullable `effortBand` в каждом объекте модели

**Checkpoint**: US1 и US2 работают; уровни покрывают квартили, перцентиль виден, малые выборки деградируют корректно.

---

## Phase 5: User Story 3 - Документация и дефолты не расходятся (Priority: P3)

**Goal**: `K = 42` и перцентильные уровни синхронно в README, «Как читать цифры» и `--help`; контракты 001 амендены.

**Independent Test**: чтение README, раздела «Как читать цифры» в md и html и `--help` показывает `K = 42` и квартильные уровни с перцентилем.

### Implementation for User Story 3

- [X] T016 [P] [US3] Обновить `README.md` (раздел «Effort Index — результирующая метрика»): `K=40` → `K=42`; строку уровней `<25/<50/<75` заменить на квартили позиции в отчёте + число перцентиля
- [X] T017 [US3] Обновить текст «Как читать цифры» наблюдательной ветки в `effort-meter.mjs` (md ~1037 и html ~1349): формулировку про `K` и уровни (квартили + перцентиль)
- [X] T018 [US3] Обновить текст «Как читать цифры» контролируемой ветки `effort-meter.mjs` — синхронно с T017
- [X] T019 [P] [US3] Амендить `specs/001-effort-meter-cli/contracts/cli.md` (строка ~28): дефолт `--effort-k` `40` → `42`
- [X] T020 [P] [US3] Амендить `specs/001-effort-meter-cli/contracts/report.schema.json`: `effortBand` → `["light","moderate","heavy","veryheavy", null]`, добавить `effortPercentile` (integer 0–100) и внести его в `required` объекта модели
- [X] T021 [P] [US3] Амендить `specs/001-effort-meter-cli/data-model.md` (строка ~89–90): правило `effortBand` → квартиль перцентиля, добавить поле `effortPercentile`; отметить дефолт `K = 42`
- [X] T022 [US3] Добавить тест синхронности документации в `tests/render.test.mjs`: md и html содержат `K=42` (или `a+42`) и слово «квартил»/«перцентил»; `README.md` содержит `K=42`

**Checkpoint**: Все три истории независимо функциональны; документация и дефолты совпадают.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Финальная валидация и коммит.

- [X] T023 [P] Прогнать `node --test tests/` и полный чек-лист [quickstart.md](./quickstart.md) (дефолт 42, ≥4 моделей → 4 уровня, <4 → подавление, md/html/json, контролируемая основа, индекс рядом с `failed %`)
- [X] T024 Проверить read-only источника: digest `opencode.db` до и после запуска отчёта совпадает (SC-008, конституция I)
- [X] T025 Отметить в `specs/001-effort-meter-cli/research.md` (R-строки про `K=40` и уровни) пометку, что дефолт и уровни обновлены фичей 004 — либо оставить как исторический артефакт с явной ссылкой на 004
- [X] T026 Прокоммитить изменения одной–двумя логическими фиксациями (`effort-meter.mjs` + `tests/`; доки/спеки отдельно)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: без зависимостей.
- **Foundational (Phase 2)**: после Setup; блокирует тесты всех историй.
- **User Stories (Phase 3+)**: US1, US2, US3 опираются на Foundational; US2 и US3 правят `effort-meter.mjs` (тот же файл, что и US1), поэтому код-задачи идут последовательно; US3-T016/T019/T020/T021 — в отдельных файлах и параллельны.
- **Polish (Phase 6)**: после всех историй.

### User Story Dependencies

- **US1 (P1)**: независима; MVP.
- **US2 (P2)**: не зависит от US1 функционально, но правит те же функции `effort-meter.mjs` — выполнять после US1 во избежание конфликтов.
- **US3 (P3)**: зависит от US1 (тексты про `K`) и US2 (тексты про уровни); содержит изменение README/001-контрактов.

### Within Each User Story

- Тесты пишутся и падают до реализации (T004/T005, T008/T009).
- Модель правил (`assignBands`, T010) до подключения в ветках (T011/T012) и рендерах (T013/T014/T015).

### Parallel Opportunities

- T002 и T003 — параллельны (разные файлы).
- T004 и T005 — параллельны (разные файлы); T009 — параллельна T008 (разные файлы).
- T016, T019, T020, T021 — параллельны (README vs 001-контракты/модель).
- T017, T018, T023 — последовательны/зависимы от кода.

---

## Parallel Example: User Story 2

```bash
# Тесты разных файлов — вместе:
Task T008: "add assignBands unit tests in tests/aggregate.test.mjs"
Task T009: "add render/json tests in tests/render.test.mjs"

# Документация в разных файлах — вместе (US3):
Task T016: "update README K=42 + quartiles"
Task T019: "amend specs/001 contracts/cli.md default 42"
Task T020: "amend specs/001 contracts/report.schema.json nullable band + percentile"
Task T021: "amend specs/001 data-model.md band rule"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 Setup → Phase 2 Foundational.
2. Phase 3 (US1): дефолт `K = 42` + тесты.
3. **STOP and VALIDATE**: `node --test tests/`, `--help` показывает 42; порядок моделей не зависит от `K`.
4. Демонстрируем MVP (абсолютная шкала с корректным дефолтом).

### Incremental Delivery

1. Setup + Foundational → база.
2. US1 → валидация → MVP.
3. US2 → квартильные уровни + перцентиль → валидация.
4. US3 → синхронизация доков/контрактов → валидация.
5. Polish → quickstart + read-only digest + коммит.

---

## Notes

- `[P]` = разные файлы, нет зависимостей.
- Вся продуктовая логика — в одном файле `effort-meter.mjs` (конституция III); внутри него задачи последовательны.
- Формула `100·a/(a+K)` не меняется — только дефолт `K` и правило уровней.
- `effortBand` становится nullable (`null` при `< 4` моделях); `effortPercentile` обязателен.
- Конституция II: индекс публикуется рядом с `failed %`; README и «Как читать цифры» синхронны.
- Проверять тесты на красноту до реализации; коммит после каждой логической группы.
