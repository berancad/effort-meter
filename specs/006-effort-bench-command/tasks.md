# Tasks: TUI-команда `/effort-bench` — контролируемый прогон из TUI

**Input**: Design documents from `/specs/006-effort-bench-command/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Включены по конституции (раздел «Рабочий процесс»: тесты приветствуются) и по плану. `tests/command-bench.test.mjs` фиксирует структуру команды, проброс аргументов и фактический прогон на заглушке OpenCode.

**Organization**: Задачи сгруппированы по user story; каждая история независимо проверяема.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 / US3 из spec.md
- Пути файлов указаны от корня репозитория

## Path Conventions

Single project: команда в `.opencode/commands/`, тесты в `tests/`, ядро в корне.

---

## Phase 1: Setup

- [x] T001 [P] Создать каркас `tests/command-bench.test.mjs`: чтение `.opencode/commands/effort-bench.md`, парсинг frontmatter, извлечение shell-блока; переиспользовать `tests/helpers/controlled-env.mjs` и `fake-opencode.mjs`.

---

## Phase 2: Foundational

**Purpose**: Согласовать форму команды с контрактом, чтобы истории опирались на один артефакт.

- [x] T002 Создать `.opencode/commands/effort-bench.md` по `contracts/command.md`: frontmatter `description`, инструкция агенту, shell-блок `!`./effort-meter.mjs run --stdout $ARGUMENTS``.
- [x] T003 Проверить вручную, что OpenCode подхватывает команду (`/effort-bench` видна в списке), а `$ARGUMENTS` не ломает вызов без аргументов.

**Checkpoint**: `/effort-bench` доступна в TUI; тест-каркас читает файл.

---

## Phase 3: User Story 1 - Запустить прогон задачи по моделям из TUI (Priority: P1) 🎯 MVP

**Goal**: `/effort-bench --task <файл> --models <список>` запускает харнесс и даёт сводку прогонов с путём к манифесту.

**Independent Test**: Выполнить `/effort-bench --task <файл> --models <список>` и сверить состав прогонов с `./effort-meter.mjs run … --stdout`.

### Tests for User Story 1 ⚠️

- [x] T004 [P] [US1] `tests/command-bench.test.mjs`: файл существует, frontmatter содержит `description`, тело содержит shell-блок с `./effort-meter.mjs`, `run`, `--stdout` и `$ARGUMENTS`.
- [x] T005 [P] [US1] `tests/command-bench.test.mjs`: извлечённая команда на временном git-репозитории с заглушкой OpenCode даёт rc=0 и манифест с двумя моделями.
- [x] T006 [P] [US1] `tests/command-bench.test.mjs`: инструкция агенту ведёт к контролируемому отчёту (`--basis controlled`) и указывает путь к манифесту `reports/controlled`.

### Implementation for User Story 1

- [x] T007 [US1] Довести `.opencode/commands/effort-bench.md` до прохождения T004–T006: инструкция агенту предъявляет статусы прогонов и путь к манифесту.
- [x] T008 [US1] Проверить на живой базе: `/effort-bench` создаёт манифест, совпадающий с прямым запуском ядра.

**Checkpoint**: US1 проверена на фикстуре и реальных данных.

---

## Phase 4: User Story 2 - Передать параметры прогона через аргументы (Priority: P2)

**Goal**: Аргументы после `/effort-bench` доходят до ядра без переписывания; работают ref, таймаут, сохранение рабочих пространств, каталог манифестов.

**Independent Test**: `/effort-bench --task <файл> --keep-workspaces`; сверка с прямым вызовом ядра.

### Tests for User Story 2 ⚠️

- [x] T009 [P] [US2] `tests/command-bench.test.mjs`: `$ARGUMENTS` стоит в конце shell-блока и подставляется как есть (`--models`, `--controls-dir`).
- [x] T010 [P] [US2] `tests/command-bench.test.mjs`: модели из frontmatter используются без `--models`.

### Implementation for User Story 2

- [x] T011 [US2] Убедиться, что команда не добавляет валидацию флагов (валидирует ядро) и пробрасывает опции режима `run` как есть.
- [x] T012 [US2] Проверить `/effort-bench --task <файл> --keep-workspaces` в TUI: рабочие пространства сохранены.

**Checkpoint**: US2 проверена; дефолты совпадают с дефолтами ядра.

---

## Phase 5: User Story 3 - Понятный результат и ошибка вместо падения (Priority: P3)

**Goal**: Битый ввод и провалы прогонов дают понятный ответ, сессия не падает.

**Independent Test**: `/effort-bench` без `--task`; прогон с недоступной моделью.

### Tests for User Story 3 ⚠️

- [x] T013 [P] [US3] `tests/command-bench.test.mjs`: прогон команды с отсутствующим `--task` даёт rc=2 и непустой stderr с диагностикой.
- [x] T014 [P] [US3] `tests/command-bench.test.mjs`: тело команды содержит инструкцию показать диагностику ядра и подсказать флаги при ненулевом коде возврата.

### Implementation for User Story 3

- [x] T015 [US3] Дополнить инструкцию в `.opencode/commands/effort-bench.md` обработкой rc=2/rc=130, явным перечислением провалов и запретом автоповтора.
- [x] T016 [US3] Проверить в TUI `/effort-bench` без `--task` — ошибка видна, сессия продолжает работу.

**Checkpoint**: Все три истории работают независимо.

---

## Phase 6: Polish & Cross-Cutting

- [x] T017 [P] Обновить `README.md`: раздел про `/effort-bench`, аргументы, связь с ядром, глобальная установка.
- [x] T018 [P] Обновить `specs/002-effort-tui-command/contracts/command.md` — вернуть к состоянию только про `/effort` (контракт bench переехал в фичу 006).
- [x] T019 [P] Обновить `.specify/feature.json` на `specs/006-effort-bench-command`.
- [x] T020 Прогнать `quickstart.md` (сценарии 2–7) и зафиксировать результаты (rc, манифест).
- [x] T021 Прогнать `node --test tests/` целиком: новый тест и тесты фич 001–005 зелёные; `./effort-meter.mjs` без флагов не сломан.
- [x] T022 Проверить согласованность команды, контракта, README и конституции.

---

## Dependencies & Execution Order

- **Setup (Phase 1)**: без зависимостей.
- **Foundational (Phase 2)**: после Setup; создаёт артефакт команды.
- **US1 (Phase 3)**: после Foundational; даёт MVP.
- **US2 (Phase 4)**: после US1 (тот же файл команды).
- **US3 (Phase 5)**: после US1 (тот же файл команды).
- **Polish (Phase 6)**: после всех историй.

## Parallel Opportunities

- T001 — независимо.
- T004–T006 — параллельно (один файл теста, независимые кейсы).
- T009–T010 — параллельно.
- T017–T019 — параллельно.

## Implementation Strategy

### MVP First

1. Phase 1–2 → команда и тест-каркас.
2. Phase 3 (US1) → `node --test tests/command-bench.test.mjs` → проверка в TUI.
3. **STOP and VALIDATE**: `/effort-bench` запускает прогон и даёт манифест за один шаг.

### Incremental Delivery

1. US1 — базовый запуск режима `run` из TUI.
2. US2 — аргументы прогона.
3. US3 — ошибки и провалы.
4. Polish — README, quickstart, полный прогон тестов.

## Notes

- Ядро `effort-meter.mjs` не меняется; изменение логики прогонов — только через фичу ядра.
- Команда не валидирует флаги и не считает числа: это делает ядро.
- Прогоны платные и долгие: команда не запускает повторный прогон по своей инициативе.
- shell-блок исполняется вне потока разрешений инструментов; аргументы — доверенные (вводит пользователь).

## Completion

**Статус**: Complete · **Дата завершения**: 2026-12-05

Все T001–T022 закрыты. `node --test tests/` — 80/80 зелёные (включая 4 новых из
`tests/command-bench.test.mjs`). Команда `/effort-bench` создана в
`.opencode/commands/effort-bench.md` и скопирована в глобальный каталог; README обновлён;
контракт 002 возвращён к состоянию только про `/effort`; ядро не менялось.
