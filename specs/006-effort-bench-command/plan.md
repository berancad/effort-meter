# Implementation Plan: TUI-команда `/effort-bench` — контролируемый прогон из TUI

**Branch**: `006-effort-bench-command` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-effort-bench-command/spec.md`

**Note**: Это тонкий слой. Продуктовая логика прогонов не меняется: `effort-meter.mjs`
остаётся единственным местом запуска и агрегации (конституция III). Работа сводится к
slash-команде OpenCode, тесту на её структуру и фактический прогон, и обновлению README.

## Summary

Добавить в репозиторий project-local slash-команду OpenCode `/effort-bench`
(`.opencode/commands/effort-bench.md`), которая запускает режим `run` ядра
`effort-meter.mjs run --stdout` с проброшенными аргументами и предъявляет сводку прогонов
прямо в TUI. Числа и манифест берутся только из ядра; команда их не пересчитывает и не
запускает повторный прогон. Ошибки ядра (код `2`) показываются как есть с подсказкой по
флагам. Дополнительно — автотест на структуру команды и фактический прогон на заглушке
OpenCode и раздел в README.

## Technical Context

**Language/Version**: Markdown + YAML frontmatter (команда); Node.js ≥ 22.5 и встроенный `node:test` (тесты); ядро — ESM `.mjs`

**Primary Dependencies**: OpenCode V2 (slash-команды); ядро — только встроенные модули Node; новых npm-зависимостей нет

**Storage**: команда напрямую ничего не хранит; ядро пишет манифест в `reports/controlled/<task>.json` и читает `~/.local/share/opencode/opencode.db` только на чтение

**Testing**: `node --test tests/`; новый `tests/command-bench.test.mjs` проверяет frontmatter, наличие shell-блока с `run`, проброс `$ARGUMENTS`, фактический прогон на заглушке OpenCode (манифест) и код `2` при битом вводе

**Target Platform**: macOS и Linux (как ядро); Windows не заявлен

**Project Type**: single-project — одна команда + тесты + спека поверх существующего режима `run`

**Performance Goals**: время ответа команды равно времени прогонов ядра (минуты); команда не добавляет задержек и не имеет собственного таймаута

**Constraints**: без сети, без npm-зависимостей; команда не дублирует агрегацию и не запускает повторный прогон; `opencode.db` команда не пишет

**Scale/Scope**: одна команда, один тест-файл, раздел README; ядро не трогается

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Принцип | Проверка | Статус |
|---|---|---|
| I. Только чтение источника | Команда лишь запускает ядро; сессии контролируемых прогонов создаёт внешний OpenCode, а `opencode.db` открывает и читает только ядро (readOnly/query_only); команда в БД не пишет | PASS |
| II. Усилие ≠ успех | Команда предъявляет сводку ядра; Effort Index появляется только в контролируемом отчёте ядра, всегда рядом с `failed %`; своего числа команда не считает | PASS |
| III. Один файл, ноль зависимостей | Вся логика прогонов остаётся в `effort-meter.mjs`; команда — только шаблон запуска, тесты — на `node:test` | PASS |
| IV. CLI-контракт и ошибки | Команда пробрасывает аргументы в CLI как есть; код `2` и диагностика ядра видны пользователю | PASS |
| V. Отчёт самодостаточен | Сводка прогонов несёт статусы, сессии и путь к манифесту; отчёт строится ядром и остаётся самодостаточным | PASS |
| VI. Устойчивость к схеме | Не затрагивается: команда не читает схему, только вызывает ядро | PASS |
| VII. Границы прототипа | Команда — ровно тот TUI-слой над контролируемым базисом, что заявлен фичей 003; наблюдательная метрика не подменяется | PASS |

Нарушений нет, `Complexity Tracking` не заполняется.

## Project Structure

### Documentation (this feature)

```text
specs/006-effort-bench-command/
├── plan.md              # Этот файл
├── research.md          # Phase 0: решения по форме команды, вызову режима run, ошибкам, тестам
├── data-model.md        # Phase 1: сущности команды и связь с ядром/манифестом
├── quickstart.md        # Phase 1: сценарии проверки в TUI и в тестах
├── contracts/
│   └── command.md       # Phase 1: контракт slash-команды /effort-bench
├── checklists/
│   └── requirements.md  # Качество требований
└── tasks.md             # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
.opencode/commands/effort-bench.md   # slash-команда /effort-bench: frontmatter + shell-блок с run
tests/command-bench.test.mjs         # структура команды, проброс аргументов, прогон на заглушке
README.md                            # раздел про /effort-bench и глобальную установку
effort-meter.mjs                     # ядро — не меняется
```

**Structure Decision**: команда живёт рядом с другими project-командами в
`.opencode/commands/`. Логика прогонов не дублируется: тело команды — это shell-блок
`!`...`` с вызовом `./effort-meter.mjs run --stdout $ARGUMENTS` плюс короткая инструкция
агенту, как подать результат. Тест не импортирует код команды — он читает markdown-файл и
проверяет его структуру, а фактический прогон выполняет через `spawnSync` на заглушке
OpenCode (переиспользует `tests/helpers/controlled-env.mjs` и `fake-opencode.mjs`).

## Phase 0: Outline & Research

Неизвестные и принятые решения — в [research.md](./research.md). Кратко:

- **R1 Форма слоя**: project-local slash-команда OpenCode (`.opencode/commands/effort-bench.md`) — минимальный путь к `/effort-bench` в TUI без плагинов.
- **R2 Как вызвать ядро**: shell-блок OpenCode (`!`...``) с режимом `run --stdout`; вывод ядра подставляется в промпт.
- **R3 Проброс аргументов**: `$ARGUMENTS` в конце shell-блока; `--task` обязателен, модели — флагом или из frontmatter; дефолты совпадают с ядром.
- **R4 Ошибки**: код `2` и текст ядра видны в выводе блока; инструкция агенту показывает их и подсказывает флаги.
- **R5 Тестируемость**: тест читает markdown, проверяет frontmatter и shell-блок, затем прогоняет извлечённую команду на заглушке OpenCode.
- **R6 Глобальная установка**: копия команды в `~/.config/opencode/commands/` с абсолютным путём к ядру — удобство, документируется в README.

## Phase 1: Design & Contracts

- [data-model.md](./data-model.md) — сущности «Slash-команда», «Ядро в режиме run», «Манифест», «Контролируемый отчёт» и связь между ними.
- [contracts/command.md](./contracts/command.md) — имя, расположение, frontmatter, тело, проброс аргументов, поведение при ошибках.
- [quickstart.md](./quickstart.md) — как проверить команду в TUI и автотестом.

## Complexity Tracking

> Нарушений конституции нет — таблица не заполняется.
