# Tasks: Анализ использования скиллов

**Input**: Design documents from `/specs/012-skill-usage-analysis/`

**Prerequisites**: plan.md, spec.md, contracts/

**Tests**: Включены. `tests/render.test.mjs` (секция скиллов в `md`/`html`/`json` и пустая
выборка), `tests/aggregate.test.mjs` (корзина `skill` и счётчики по модели).

**Organization**: Задачи сгруппированы по user story; пути — от корня репозитория.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1–US3 из spec.md

---

## Phase 1: Setup

- [x] T001 Спека и документы: `specs/012-skill-usage-analysis/` (spec/plan/tasks/contracts/checklist).

---

## Phase 2: User Story 1 - Видно, какие скиллы грузит каждая модель (Priority: P1)

**Goal**: разбор вызовов читает `input`; у модели накапливаются загрузки скиллов и попадают в отчёт.

### Tests for User Story 1 ⚠️

- [x] T002 [US1] `tests/render.test.mjs`: фикстура БД с вызовами `skill` у двух моделей —
  в `md`/`html` у каждой модели видны id скиллов и число загрузок; в `json` — поле `skills`.

### Implementation for User Story 1

- [x] T003 [US1] `effort-meter.mjs` разбор `session_part`: нести `input` в записи вызова
  (`partsByMessage` и встроенный `content[]` старой схемы).
- [x] T004 [US1] `effort-meter.mjs` `recordTool`/`recordToolEntry`: при имени `skill` и
  `input.id` увеличивать карту `skills` модели и сессии (id без `input` — «скилл без id»).
- [x] T005 [US1] `effort-meter.mjs` агрегат модели: собрать `skills` (id → загрузок) в
  `models`/`modelsByEffort`; в `renderMarkdown`/`renderHtml` — строки по модели со скиллами.

**Checkpoint**: по отчёту видно, какие скиллы грузила каждая модель.

---

## Phase 3: User Story 2 - Видно, какие скиллы используются, а какие мёртвые (Priority: P1)

**Goal**: сводная таблица «скилл — загрузок» и отдельная корзина `skill`.

### Tests for User Story 2 ⚠️

- [x] T006 [US2] `tests/render.test.mjs`: секция «Скиллы» содержит таблицу по id скиллов,
  отсортированную по убыванию; `tests/aggregate.test.mjs`: корзина `skill` не равна нулю при
  вызовах `skill`, корзина `other` их не включает.

### Implementation for User Story 2

- [x] T007 [US2] `effort-meter.mjs` `bucketOf`/`BUCKETS`/`BUCKET_LABEL`: добавить корзину
  `skill`; загрузки скиллов больше не падают в `other`.
- [x] T008 [US2] `effort-meter.mjs`: итоговая карта скиллов по области отчёта
  (сумма по моделям); секция «Скиллы» с таблицей и `skills` в JSON-отчёте.

**Checkpoint**: по отчёту видны используемые и неиспользуемые скиллы.

---

## Phase 4: User Story 3 - Пустой проект не ломает отчёт (Priority: P2)

**Goal**: без загрузок скиллов — код `0` и явное «нет загрузок скиллов».

### Tests for User Story 3 ⚠️

- [x] T009 [US3] `tests/render.test.mjs`: проект без вызовов `skill` — код `0`, в секции
  скиллов явное «нет загрузок скиллов», прочие секции на месте.

### Implementation for User Story 3

- [x] T010 [US3] `effort-meter.mjs` `renderMarkdown`/`renderHtml`/`renderJson`: пустая карта
  скиллов → секция печатает «нет загрузок скиллов», отчёт не падает.

**Checkpoint**: пустой случай рендерится без ошибок.

---

## Phase 5: Finish

- [x] T011 [P] README (раздел «Что измеряется»): секция скиллов и корзина `skill`.
- [x] T012 [P] `specs/012-skill-usage-analysis/contracts/report.md`: дельта к контракту `001`/`009`.
- [x] T013 [P] `.specify/feature.json` → `specs/012-skill-usage-analysis`.
- [x] T014 Полный набор `node --test tests/` — зелёный; инвариант FR-007 проверен (остальные
  метрики/секции без изменений, `total` сходится); секция «Завершение» в spec.md заполнена;
  digest БД до/после совпадает.
- [x] T015 Коммиты (feat: ядро + тесты; docs: спека + README/контракт); PR и слияние в `main`.
