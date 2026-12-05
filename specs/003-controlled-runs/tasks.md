# Tasks: Контролируемые прогоны одной задачи

**Input**: Design documents from `/specs/003-controlled-runs/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Включены (конституция, раздел «Рабочий процесс»). Тесты пишутся до правок: `tests/helpers/fake-opencode.mjs`, `tests/controlled.test.mjs`, `tests/controlled-report.test.mjs`.

**Organization**: Задачи сгруппированы по user story; каждая история независимо проверяема.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 / US3 из spec.md
- Пути указаны от корня репозитория

## Path Conventions

Single project: ядро `effort-meter.mjs`, тесты `tests/`, спека `specs/003-controlled-runs/`.

---

## Phase 1: Setup

- [x] T001 [P] Поправить `.specify/memory/constitution.md`: принцип I (сессии контролируемых прогонов создаёт внешний OpenCode, инструмент сам в БД не пишет) и принцип VII (заявленный следующий этап наступил); версия 1.0.0 → 1.1.0, обновить дату поправки.
- [x] T002 [P] Создать `tests/helpers/fake-opencode.mjs`: разбирает `--model`, `--title`, cwd; вставляет синтетическую сессию (сообщения/части) в SQLite по env `EFFORT_METER_FAKE_DB`; печатает JSON с id сессии; код возврата из env `EFFORT_METER_FAKE_EXIT`.

---

## Phase 2: Foundational

**Purpose**: Общее ядро агрегации и разбор новых аргументов; без этого не строятся обе истории.

- [x] T003 Вынести из `aggregate` переиспользуемые помощники `loadSessions/loadMessages/loadParts`/`buildAggregate` в `effort-meter.mjs`, не меняя наблюдательный результат (регрессия: `node --test tests/aggregate.test.mjs tests/render.test.mjs`).
- [x] T004 Добавить в `parseArgs` режимы и опции: первый аргумент `run`/`report`, `--basis`, `--task`, `--controls-dir`, `--repo`, `--ref`, `--opencode`, `--timeout`, `--keep-workspaces`, `--model` (повторяемый); валидация значений, коды 2.
- [x] T005 Реализовать `readTaskFile` (frontmatter `name/ref/repo/models/timeout` + тело + `sha256`) и `resolveOpencode` (`--opencode` → env → PATH → путь приложения).
- [x] T006 [P] Тесты в `tests/cli.test.mjs`: новые опции и режимы валидируются; `--basis broken` и `--task` без файла → код 2.

**Checkpoint**: ядро не сломано, новые аргументы разбираются.

---

## Phase 3: User Story 1 - Сравнить модели на одной задаче (Priority: P1) 🎯 MVP

**Goal**: `run` прогоняет задачу по моделям в одинаковых условиях, пишет манифест; контролируемый отчёт сравнивает модели.

**Independent Test**: прогнать задачу по двум моделям (заглушка) и построить отчёт с базисом `контролируемая` и Effort Index + `failed %` по каждой.

### Tests for User Story 1 ⚠️

- [x] T007 [P] [US1] `tests/controlled.test.mjs`: `run` на временном git-репозитории с заглушкой создаёт манифест с прогонами, моделями, `sessionIds`, статусами; worktree по умолчанию удалён.
- [x] T008 [P] [US1] `tests/controlled-report.test.mjs`: контролируемый отчёт на фикстуре содержит базис `контролируемая`, задачу и строки моделей с Effort Index и `failed %`.

### Implementation for User Story 1

- [x] T009 [US1] Реализовать работу с манифестом: `manifestPath`, `loadManifest`, `saveManifest` (атомарная запись temp + rename), снимок задачи.
- [x] T010 [US1] Реализовать worktree: `createWorkspace` (`git worktree add --detach`) и `removeWorkspace` (`git worktree remove --force`); отказ при не-git/недоступном ref.
- [x] T011 [US1] Реализовать `runModel`: spawn `opencode run --model --title --auto --format json <task>`, таймаут; сбор `sessionIds` из JSON/БД (каталог worktree + время старта, потомки по `parent_id`); статусы `ok/failed/incomplete`.
- [x] T012 [US1] Реализовать `runControlled`: оркестрация по моделям, сводка в stderr, `--stdout`, запись манифеста; коды 0/2.
- [x] T013 [US1] Реализовать `aggregateControlled`: выбрать сессии по манифесту (read-only), агрегировать по прогонам и моделям, Effort Index на прогон; переиспользовать `buildAggregate`.
- [x] T014 [US1] Реализовать рендер контролируемого отчёта в `md`/`html`/`json` (базис, задача, статусы прогонов, модели, ограничения).
- [x] T015 [US1] Подключить `--basis controlled` в `main`, вывести сводку, добиться зелёных T007–T008.

**Checkpoint**: MVP — прогон и контролируемое сравнение работают на фикстуре.

---

## Phase 4: User Story 2 - Одинаковые условия (Priority: P2)

**Goal**: гарантия одного ref и чистого старта; отказ при битом файле задачи и недоступном ref; версии задачи не смешиваются.

**Independent Test**: два прогона стартуют с одного коммита; битый файл/ref → код 2; изменённый текст задачи получает новый `sha256`.

- [x] T016 [US2] Разрешать `ref` в коммит (`git rev-parse --verify <ref>^{commit}`); все прогоны задачи используют один коммит; отказ при недоступном ref/не-git.
- [x] T017 [US2] Отказ при отсутствующем/пустом/нечитаемом файле задачи (код 2, понятное сообщение) — до запуска моделей.
- [x] T018 [US2] Хранить `sha256` текста задачи в манифесте; при несовпадении — предупреждение и отдельная пометка (прогоны разных версий не смешиваются в агрегате).
- [x] T019 [P] [US2] Тесты: один коммит на все прогоны; битый файл/ref → код 2; смена текста задачи фиксируется.

---

## Phase 5: User Story 3 - Надёжный прогон (Priority: P3)

**Goal**: прерывание, частичные сбои, повторы и очистка не ломают сравнение.

**Independent Test**: прервать `run` — манифест сохранён с `cancelled`; один прогон провален — отчёт строится и помечает «нет данных»; повтор добавляет запись.

- [x] T020 [US3] Обработка SIGINT: пометить текущий прогон `cancelled`, записать манифест, удалить worktree (если не `--keep-workspaces`), код 130.
- [x] T021 [US3] Провал/неполнота: статусы `failed`/`incomplete`, в отчёте модель без валидных прогонов помечена «нет данных», провалы перечислены.
- [x] T022 [US3] Повторы: несколько прогонов одной модели агрегируются (медиана действий, суммы), в отчёте виден `runCount`.
- [x] T023 [US3] `--keep-workspaces` сохраняет пространства; по умолчанию — очистка.
- [x] T024 [P] [US3] Тесты: прерывание, провал/«нет данных», повторы, очистка.

---

## Phase 6: Polish & Cross-Cutting

- [x] T025 [P] Обновить `README.md`: контролируемые прогоны, режим `run`, `--basis controlled`, манифест, изоляция, ограничения.
- [x] T026 [P] Синхронизировать `--help` ядра с новыми опциями и кодами.
- [x] T027 Прогнать `quickstart.md` (сценарии 1–9), зафиксировать результаты.
- [x] T028 Прогнать `node --test tests/` целиком: новые тесты и тесты фич 001/002 зелёные; `./effort-meter.mjs` без флагов не сломан; `/effort` не затронут.
- [x] T029 Обновить `specs/003-controlled-runs/spec.md` (статус, «Завершение») и закрыть задачи; закоммитить.

---

## Dependencies & Execution Order

- **Setup (Phase 1)**: T001 и T002 независимы.
- **Foundational (Phase 2)**: T003 → T004 → T005; T006 после T004.
- **US1 (Phase 3)**: после Foundational; T007–T008 (тесты) до T009–T015.
- **US2 (Phase 4)**: после US1 (тот же код).
- **US3 (Phase 5)**: после US1.
- **Polish (Phase 6)**: после всех историй.

## Parallel Opportunities

- T001 и T002 — параллельно.
- T006 и T007/T008 — параллельно (разные тест-файлы).
- T025 и T026 — параллельно.

## Implementation Strategy

### MVP First

1. Phase 1–2 → ядро и разбор аргументов.
2. Phase 3 (US1) → `run` + контролируемый отчёт на фикстуре.
3. **STOP and VALIDATE**: сравнение моделей на одной задаче получено.

### Incremental Delivery

1. US1 — прогон и отчёт.
2. US2 — одинаковые условия и версии задачи.
3. US3 — надёжность и повторы.
4. Polish — README, quickstart, полный прогон тестов.

## Notes

- Ядро остаётся одним файлом; логика агрегации не дублируется между базисами.
- Прогоны создаёт внешний OpenCode; ядро при отчёте только читает БД.
- Реальные модели в тестах не вызываются — только заглушка.
- Коммит после каждой логической группы; сообщения — по-русски.

## Completion

**Статус**: Complete · **Дата завершения**: 2026-12-05

Все T001–T029 закрыты. `node --test tests/` — 51/51 зелёные (32 фич 001/002 + 19 новых:
`tests/controlled.test.mjs` 10, `tests/controlled-report.test.mjs` 7, плюс 2 валидации
опций в `cli.test.mjs`). Конституция поправлена (`1.0.0 → 1.1.0`), README дополнен
разделом про контролируемые прогоны. Результаты проверок — в разделе «Завершение»
`spec.md`.
