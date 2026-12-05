# Implementation Plan: TUI-команда `/effort` поверх ядра измерений

**Branch**: `002-effort-tui-command` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-effort-tui-command/spec.md`

**Note**: Это тонкий слой. Продуктовая логика измерений не меняется: `effort-meter.mjs` остаётся единственным местом агрегации (конституция III). Работа сводится к slash-команде OpenCode, тесту на её структуру и проброс аргументов, и обновлению README.

## Summary

Добавить в репозиторий project-local slash-команду OpenCode `/effort` (`.opencode/commands/effort.md`), которая запускает ядро `effort-meter.mjs --stdout` с проброшенными аргументами и предъявляет сравнение моделей прямо в TUI. Числа берутся только из ядра; команда их не пересчитывает. Ошибки ядра (код `2`) показываются как есть с подсказкой по флагам. Дополнительно — автотест на структуру команды и проброс аргументов и раздел в README.

## Technical Context

**Language/Version**: Markdown + YAML frontmatter (команда); Node.js ≥ 22.5 и встроенный `node:test` (тесты); ядро — ESM `.mjs`

**Primary Dependencies**: OpenCode V2 (slash-команды); ядро — только встроенные модули Node; новых npm-зависимостей нет

**Storage**: не используется напрямую командой; ядро читает `~/.local/share/opencode/opencode.db` только на чтение

**Testing**: `node --test tests/`; новый `tests/command.test.mjs` проверяет frontmatter, наличие shell-блока с ядром, проброс `$ARGUMENTS` и фактический прогон ядра из теста

**Target Platform**: macOS и Linux (как ядро); Windows не заявлен

**Project Type**: single-project — одна команда + тесты + спека поверх существующего CLI

**Performance Goals**: ответ `/effort` ограничен временем ядра (< 60 с, SC-002 фичи 001); команда не добавляет задержек

**Constraints**: без сети, без npm-зависимостей; команда не дублирует агрегацию; источник не меняется

**Scale/Scope**: одна команда, один тест-файл, раздел README; ядро не трогается

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Принцип | Проверка | Статус |
|---|---|---|
| I. Только чтение источника | Команда лишь запускает ядро; ядро открывает `opencode.db` с `readOnly`/`query_only`, digest до/после в отчёте; команда сама в БД не пишет | PASS |
| II. Усилие ≠ успех | Команда предъявляет отчёт ядра целиком, где Effort Index всегда рядом с `failed %`; своего числа команда не считает | PASS |
| III. Один файл, ноль зависимостей | Вся логика измерений остаётся в `effort-meter.mjs`; команда — только шаблон запуска, тесты — на `node:test` | PASS |
| IV. CLI-контракт и ошибки | Команда пробрасывает аргументы в CLI как есть; код `2` и диагностика ядра видны пользователю | PASS |
| V. Отчёт самодостаточен | Ответ опирается на markdown-отчёт ядра (базис, период, источник, digest, ограничения) и указывает путь к файлу | PASS |
| VI. Устойчивость к схеме | Не затрагивается: команда не читает схему, только вызывает ядро | PASS |
| VII. Границы прототипа | Команда — ровно тот TUI-слой, что заявлен baseline; контролируемые прогоны по-прежнему вне рамок | PASS |

Нарушений нет, `Complexity Tracking` не заполняется.

## Project Structure

### Documentation (this feature)

```text
specs/002-effort-tui-command/
├── plan.md              # Этот файл
├── research.md          # Phase 0: решения по форме команды, пробросу аргументов, ошибкам
├── data-model.md        # Phase 1: сущности команды и связь с ядром
├── quickstart.md        # Phase 1: сценарии проверки в TUI и в тестах
├── contracts/
│   └── command.md       # Phase 1: контракт slash-команды
└── tasks.md             # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
.opencode/commands/effort.md   # slash-команда /effort: frontmatter + shell-блок с ядром
tests/command.test.mjs         # структура команды, проброс аргументов, прогон ядра
README.md                      # новый раздел про /effort
effort-meter.mjs               # ядро — не меняется
```

**Structure Decision**: команда живёт рядом с другими project-командами в `.opencode/commands/`. Логика измерений не дублируется: тело команды — это shell-блок `!`...`` с вызовом `./effort-meter.mjs --stdout $ARGUMENTS` плюс короткая инструкция агенту, как подать результат. Тест не импортирует код команды — он читает markdown-файл и проверяет его структуру, а фактический прогон выполняет через `spawnSync` на синтетической фикстуре (переиспользует `tests/helpers`).

## Phase 0: Outline & Research

Неизвестные и принятые решения — в [research.md](./research.md). Кратко:

- **R1 Форма слоя**: project-local slash-команда OpenCode (`.opencode/commands/effort.md`) — минимальный путь к `/effort` в TUI без плагинов.
- **R2 Как вызвать ядро**: shell-блок OpenCode (`!`...``) в теле команды — вывод ядра подставляется в промпт, отдельный парсинг не нужен.
- **R3 Проброс аргументов**: `$ARGUMENTS` в конце shell-блока; значения по умолчанию совпадают с дефолтами ядра.
- **R4 Ошибки**: код `2` и текст ядра видны в выводе блока; инструкция агенту показывает их и подсказывает флаги.
- **R5 Тестируемость**: тест читает markdown, проверяет frontmatter и shell-блок, затем прогоняет извлечённую команду на фикстуре.

## Phase 1: Design & Contracts

- [data-model.md](./data-model.md) — сущности «Slash-команда», «Ядро измерений», «Отчёт» и связь между ними.
- [contracts/command.md](./contracts/command.md) — имя, расположение, frontmatter, тело, проброс аргументов, поведение при ошибках.
- [quickstart.md](./quickstart.md) — как проверить команду в TUI и автотестом.

## Complexity Tracking

> Нарушений конституции нет — таблица не заполняется.
