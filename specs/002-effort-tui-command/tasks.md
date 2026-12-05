# Tasks: TUI-команда `/effort` поверх ядра измерений

**Input**: Design documents from `/specs/002-effort-tui-command/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Включены по конституции (раздел «Рабочий процесс»: тесты приветствуются) и по плану. `tests/command.test.mjs` пишется до правок и фиксирует структуру команды и проброс аргументов.

**Organization**: Задачи сгруппированы по user story; каждая история независимо проверяема.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: можно делать параллельно (разные файлы, нет зависимостей)
- **[Story]**: US1 / US2 / US3 из spec.md
- Пути файлов указаны от корня репозитория

## Path Conventions

Single project: команда в `.opencode/commands/`, тесты в `tests/`, ядро в корне.

---

## Phase 1: Setup

- [x] T001 [P] Создать каркас `tests/command.test.mjs`: чтение `.opencode/commands/effort.md`, парсинг frontmatter, извлечение shell-блока; переиспользовать `tests/helpers/fixture.mjs` и `tests/helpers/run-cli.mjs`.

---

## Phase 2: Foundational

**Purpose**: Согласовать форму команды с контрактом, чтобы истории опирались на один артефакт.

- [x] T002 Создать `.opencode/commands/effort.md` по `contracts/command.md`: frontmatter `description`, инструкция агенту, shell-блок `!`./effort-meter.mjs --stdout $ARGUMENTS``.
- [x] T003 Проверить вручную, что OpenCode подхватывает команду (`/effort` видна в списке), а `$ARGUMENTS` не ломает вызов без аргументов.

**Checkpoint**: `/effort` доступна в TUI; тест-каркас читает файл.

---

## Phase 3: User Story 1 - Один шаг: сравнить модели в TUI (Priority: P1) 🎯 MVP

**Goal**: `/effort` без аргументов даёт сравнение моделей по текущему проекту с Effort Index, `failed %` и путём к отчёту.

**Independent Test**: Выполнить `/effort` и сверить числа с `./effort-meter.mjs --stdout`.

### Tests for User Story 1 ⚠️

- [x] T004 [P] [US1] `tests/command.test.mjs`: файл существует, frontmatter содержит `description`, тело содержит shell-блок с `./effort-meter.mjs`, `--stdout` и `$ARGUMENTS`.
- [x] T005 [P] [US1] `tests/command.test.mjs`: извлечённая команда без аргументов, прогнанная на фикстуре с двумя моделями, даёт rc=0 и markdown с Effort Index и `failed %`.
- [x] T006 [P] [US1] `tests/command.test.mjs`: digest фикстуры до и после прогона команды совпадает (конституция I).

### Implementation for User Story 1

- [x] T007 [US1] Довести `.opencode/commands/effort.md` до прохождения T004–T006: инструкция агенту предъявляет Effort Index рядом с `failed %`, итоги и путь к файлу отчёта.
- [x] T008 [US1] Проверить на живой базе: `/effort` в TUI даёт те же числа, что `./effort-meter.mjs --stdout`.

**Checkpoint**: US1 проверена на фикстуре и реальных данных.

---

## Phase 4: User Story 2 - Передать параметры через аргументы (Priority: P2)

**Goal**: Аргументы после `/effort` доходят до ядра без переписывания; работают проекты, период и формат.

**Independent Test**: `/effort -p <путь>` и `/effort --top 3`; сверка с прямым вызовом ядра.

### Tests for User Story 2 ⚠️

- [x] T009 [P] [US2] `tests/command.test.mjs`: `$ARGUMENTS` стоит в конце shell-блока и подставляется как есть (`-p <dir>`, `--top 3`, `--format json`).
- [x] T010 [P] [US2] `tests/command.test.mjs`: прогон с `--project <fixture-dir>` и `--format json` из команды даёт JSON, соответствующий проекту.
- [x] T011 [P] [US2] `tests/command.test.mjs`: аргумент с пробелом (`-p "… my project"`) доходит как один аргумент.

### Implementation for User Story 2

- [x] T012 [US2] Исправить расхождения по T009–T011 в `.opencode/commands/effort.md`, не добавляя валидацию флагов в команду (валидирует ядро).
- [x] T013 [US2] Проверить `/effort -p ~/Documents/ask` в TUI: отчёт относится к указанному проекту.

**Checkpoint**: US2 проверена; дефолты совпадают с дефолтами ядра.

---

## Phase 5: User Story 3 - Понятная ошибка вместо падения (Priority: P3)

**Goal**: Битые флаги и недоступное ядро дают понятное сообщение, сессия не падает.

**Independent Test**: `/effort --format pdf`; запуск там, где нет ядра.

### Tests for User Story 3 ⚠️

- [x] T014 [P] [US3] `tests/command.test.mjs`: прогон команды с `--format pdf` даёт rc=2 и непустой stderr с диагностикой.
- [x] T015 [P] [US3] `tests/command.test.mjs`: тело команды содержит инструкцию показать диагностику ядра и подсказать флаги при ненулевом коде возврата.

### Implementation for User Story 3

- [x] T016 [US3] Дополнить инструкцию в `.opencode/commands/effort.md` обработкой rc=2 и отсутствующего ядра.
- [x] T017 [US3] Проверить в TUI `/effort --format pdf` — ошибка видна, сессия продолжает работу.

**Checkpoint**: Все три истории работают независимо.

---

## Phase 6: Polish & Cross-Cutting

- [x] T018 [P] Обновить `README.md`: раздел про `/effort`, аргументы, связь с ядром, предупреждение о доверенных аргументах shell-блока.
- [x] T019 [P] Обновить `specs/002-effort-tui-command/spec.md` (статус) и `tasks.md` по факту выполнения.
- [x] T020 Прогнать `quickstart.md` (сценарии 1–5) и зафиксировать результаты (rc, digest, совпадение чисел).
- [x] T021 Прогнать `node --test tests/` целиком: новый тест и тесты фичи 001 зелёные; `./effort-meter.mjs` без флагов не сломан.
- [x] T022 Проверить согласованность команды, контракта, README и конституции; закоммитить изменения.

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
- T009–T011 — параллельно.
- T018 и T019 — параллельно.

## Implementation Strategy

### MVP First

1. Phase 1–2 → команда и тест-каркас.
2. Phase 3 (US1) → `node --test tests/command.test.mjs` → проверка в TUI.
3. **STOP and VALIDATE**: `/effort` даёт сравнение моделей за один шаг.

### Incremental Delivery

1. US1 — базовый запуск ядра из TUI.
2. US2 — аргументы.
3. US3 — ошибки.
4. Polish — README, quickstart, полный прогон тестов.

## Notes

- Ядро `effort-meter.mjs` не меняется; изменение метрик — только через фичу ядра.
- Команда не валидирует флаги и не считает числа: это делает ядро.
- shell-блок исполняется вне потока разрешений инструментов; аргументы — доверенные (вводит пользователь).
- Коммит после каждой логической группы; сообщения — по-русски.

## Completion

**Статус**: Complete · **Дата завершения**: 2026-12-05

Все T001–T022 закрыты. `node --test tests/` — 32/32 зелёные (25 фичи 001 + 7 новых).
Команда `/effort` создана в `.opencode/commands/effort.md`, README обновлён, ядро не
менялось. Результаты проверок — в разделе «Завершение» `spec.md`.
