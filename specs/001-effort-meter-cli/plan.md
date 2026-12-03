# Implementation Plan: CLI-отчёт об усилиях моделей OpenCode

**Branch**: `001-effort-meter-cli` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-effort-meter-cli/spec.md`

**Note**: Прототип `effort-meter.mjs` уже реализует большую часть спеки. План описывает доведение его до продуктового вида: тестируемость, предсказуемый CLI-контракт, детерминизм и проверка Definition of Done. Логика остаётся в одном файле — конституция III.

## Summary

Наблюдательный CLI-отчёт по накопленным сессиям OpenCode: читает локальную базу только на чтение, агрегирует усилия по задачам (родитель + субагенты), считает Effort Index 0–100 на задачу и публикует Markdown, самодостаточный HTML и JSON с меткой базиса, периодом, источником и digest. Технический подход: единственный ESM-скрипт без зависимостей, `node:sqlite` в режиме `readOnly` + `query_only`, встроенный `node:test` для автотестов на синтетических фикстурах.

## Technical Context

**Language/Version**: Node.js ≥ 22.5 (`node:sqlite`), проверено на v26.13.1; ESM `.mjs`

**Primary Dependencies**: только встроенные модули Node (`node:sqlite`, `node:crypto`, `node:fs`, `node:path`, `node:os`, `node:test` для тестов)

**Storage**: локальная `~/.local/share/opencode/opencode.db` (SQLite, WAL), строго read-only; свои файлы — только `reports/` и `--out`

**Testing**: `node --test tests/`; синтетические базы создаются во временном каталоге через `node:sqlite` (в режиме записи — это фикстура, не источник)

**Target Platform**: macOS и Linux; Windows не заявлен

**Project Type**: single-project CLI (один исполняемый файл + тесты + спека)

**Performance Goals**: отчёт по типичному проекту < 60 с (SC-002); один проход SQL + линейная агрегация в памяти

**Constraints**: без сети, без npm-зависимостей, HTML самодостаточен, digest источника до/после совпадает, коды возврата 0/2

**Scale/Scope**: один проект за запуск, тысячи сессий и сотни тысяч tool-частей; отчёт агрегирует ≤ 50 моделей и топ-12 инструментов на модель по умолчанию

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Принцип | Проверка | Статус |
|---|---|---|
| I. Только чтение источника | `DatabaseSync(..., { readOnly: true })`, `PRAGMA query_only`, digest до/после в каждом отчёте; тест фиксирует отсутствие изменений | PASS |
| II. Усилие ≠ успех | Effort Index публикуется только вместе с `failed %`; единица — задача с субагентами; базис и оговорки в каждом формате | PASS |
| III. Один файл, ноль зависимостей | Вся продуктовая логика остаётся в `effort-meter.mjs`; тесты — отдельные файлы на встроенном `node:test`, новых зависимостей нет | PASS |
| IV. CLI-контракт и ошибки | Валидация числовых опций, код 2 на битый ввод, диагностика в stderr, `--help` синхронизируется с фактическими алиасами | PASS (после задач T003–T005) |
| V. Отчёт самодостаточен | `md`/`html`/`json`, встроенные стили, `ru-RU`, имя `reports/<проект>-<дата>.<ext>`, digest и ограничения в каждом отчёте | PASS |
| VI. Устойчивость к схеме | Две схемы вызовов, проверка наличия таблиц/колонок, `0`/`н/д` вместо падения | PASS (покрывается тестами T006–T008) |
| VII. Границы прототипа | Только наблюдательные сессии; контролируемые прогоны и TUI не входят в эту фичу | PASS |

Нарушений нет, `Complexity Tracking` не заполняется.

## Project Structure

### Documentation (this feature)

```text
specs/001-effort-meter-cli/
├── plan.md              # Этот файл
├── research.md          # Phase 0: решения по тестам, детерминизму, валидации
├── data-model.md        # Phase 1: сущности и правила агрегации
├── quickstart.md        # Phase 1: сценарии проверки
├── contracts/           # Phase 1: CLI-контракт и схема JSON-отчёта
└── tasks.md             # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
effort-meter.mjs          # единственный исполняемый файл: CLI, чтение БД, агрегация, рендеры
README.md                 # запуск, метрики, ограничения, тесты
tests/
├── helpers/
│   └── fixture.mjs       # построение синтетической opencode.db (обе схемы)
├── cli.test.mjs          # parseArgs, коды возврата, --help, имя файла
├── aggregate.test.mjs    # задачи, субагенты, execute, ошибки, процентили
└── render.test.mjs       # md/html/json: базис, digest, отсутствие внешних ссылок
reports/                  # генерируемые отчёты (в .gitignore)
```

**Structure Decision**: single-project CLI. Конституция III запрещает дробление продуктовой логики, поэтому модульность достигается экспортом чистых функций из `effort-meter.mjs` и запуском `main()` только при прямом вызове файла. Тесты живут отдельно и импортируют эти функции.

## Phase 0: Outline & Research

Неизвестные из Technical Context и принятые решения — в [research.md](./research.md). Кратко:

- **R1 Тестируемость без дробления файла**: экспорт функций + guard `main()` по `process.argv[1]`; `node:test` без зависимостей.
- **R2 Детерминизм (SC-006)**: убрать `generatedAt` из тела отчёта; дата остаётся только в имени файла и в консольной диагностике.
- **R3 Валидация числовых опций**: `--top` — целое ≥ 1, `--span-cap` — число ≥ 0, `--effort-k` — число > 0; иначе код 2.
- **R4 Схемы источника**: новая `session_part` приоритетна, старая `session_message.data.content[]` — фолбэк; отсутствующие колонки проверяются через `PRAGMA table_info`.
- **R5 Фикстуры**: временная SQLite-база, собранная кодом теста, с минимальными таблицами `project`, `session_v2`, `session_message`, `session_part`.

## Phase 1: Design & Contracts

- [data-model.md](./data-model.md) — сущности «Задача», «Сессия», «Вызов инструмента», «Модель», «Отчёт» и правила агрегации.
- [contracts/cli.md](./contracts/cli.md) — аргументы, коды возврата, имена файлов, диагностика.
- [contracts/report.schema.json](./contracts/report.schema.json) — структура JSON-отчёта (минимально достаточная для проверки).
- [quickstart.md](./quickstart.md) — как проверить фичу на реальной и синтетической базе.

## Complexity Tracking

> Нарушений конституции нет — таблица не заполняется.