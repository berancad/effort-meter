# Implementation Plan: Область всех проектов и готовые периоды (`--scope`)

**Branch**: `005-cross-project-period` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/005-cross-project-period/spec.md`

**Note**: Изменяется только ядро `effort-meter.mjs` (фича `001-effort-meter-cli`): одна новая
опция CLI, ветка агрегации без фильтра по проекту и представление области/периода в отчёте.
Новых зависимостей, файлов ядра и форматов не появляется (конституция III, VII).

## Summary

Добавляется опция `--scope` с пятью значениями: `project` (дефолт, текущее поведение),
`all` (все проекты с окном `--since/--until`) и пресеты `day`/`yesterday`/`week`
(все проекты за готовое локальное окно: текущие сутки / полные прошлые сутки / с понедельника).
«Все проекты» реализуется пропуском фильтра по `project_id`/`directory` в `aggregate()`,
а не перечислением id. Пресеты считают границы локальным календарём (устойчиво к DST).
Конфликтующие комбинации (`--scope` пресета с `--since/--until/--project`, `--scope` с
`--basis controlled`, неизвестное значение) дают код 2. Отчёт называет область и запрошенное
окно; имя файла по умолчанию — `reports/<scope>-<дата>.<ext>`.

## Technical Context

**Language/Version**: Node.js ≥ 22.5 (`node:sqlite`), проверено на v26; ESM `.mjs`

**Primary Dependencies**: только встроенные модули Node (`node:sqlite`, `node:crypto`, `node:fs`, `node:path`, `node:os`, `node:test` для тестов)

**Storage**: локальная `~/.local/share/opencode/opencode.db` (SQLite), строго read-only; свои файлы — `reports/` и `--out`

**Testing**: `node --test tests/`; синтетические SQLite-фикстуры во временном каталоге через `node:sqlite`

**Target Platform**: macOS и Linux; Windows не заявлен

**Project Type**: single-project CLI (один исполняемый файл + тесты + спеки)

**Performance Goals**: без изменений — отчёт < 60 с; «все проекты» читает тот же объём строк, что и один проект, плюс условия окна

**Constraints**: без сети и npm-зависимостей; HTML самодостаточен; digest источника до/после совпадает; коды возврата 0/2; тело детерминировано при одинаковых данных и флагах

**Scale/Scope**: новая опция + одна ветка агрегации + представление области; затрагивает наблюдательный отчёт в трёх форматах, `--help`, README и амендменты контракта 001

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Принцип | Проверка | Статус |
|---|---|---|
| I. Только чтение источника | Новые условия — только `SELECT` + параметры; `readOnly`/`query_only` не трогаются; digest до/после совпадает | PASS |
| II. Усилие ≠ успех | Формула индекса, `K` и уровни не меняются; отчёт по-прежнему несёт `failed %`; расширяется только область выборки | PASS |
| III. Один файл, ноль зависимостей | Всё в `effort-meter.mjs`; новых зависимостей/файлов нет | PASS |
| IV. CLI-контракт и ошибки | Новая опция описана в `--help` с дефолтом; конфликтующие комбинации — код 2; окно не угадывается | PASS |
| V. Отчёт самодостаточен | Область и запрошенное окно попадают во все три формата; имя файла различает область | PASS |
| VI. Устойчивость к схеме | Используются те же таблицы/колонки; пропуск фильтра не зависит от схемы | PASS |
| VII. Границы прототипа | Ограничение «фильтр по `time_created`, а не активность» документируется; YAGNI — только запрошенные пресеты | PASS |

Нарушений нет, `Complexity Tracking` не заполняется.

## Project Structure

### Documentation (this feature)

```text
specs/005-cross-project-period/
├── plan.md              # Этот файл
├── research.md          # Phase 0: SQL «все проекты», границы периодов, ошибки, имя файла
├── data-model.md        # Phase 1: сущности scope/window и инварианты
├── quickstart.md        # Phase 1: сценарии проверки
├── contracts/
│   └── scope.md         # Phase 1: изменённая поверхность CLI и JSON-полей
└── tasks.md             # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
effort-meter.mjs          # --scope, scopeWindow(), ветка aggregate() без фильтра, рендер, имя файла
README.md                 # раздел об области и периодах
specs/001-effort-meter-cli/
├── contracts/cli.md      # амендится: опция --scope и примеры
├── contracts/report.schema.json  # амендится: project.all/project.scope, window.scope
└── data-model.md         # амендится: поля project.all/scope
tests/
├── helpers/fixture.mjs   # проекты: несколько строк, session.projectId
├── aggregate.test.mjs    # aggregate по всем проектам; scopeWindow()
├── cli.test.mjs          # валидация --scope, имя файла, обратная совместимость
└── render.test.mjs       # область/период в md/html/json
reports/                  # генерируемые отчёты (в .gitignore)
```

**Structure Decision**: single-project CLI. Логика остаётся в одном файле (конституция III).
Резолюция области вынесена в `resolveScope(opts, now)` рядом с `resolveProject`; чистые
функции `startOfLocalDay`/`scopeWindow` легко тестируются с инъекцией `now`. В `aggregate()`
добавляется только первая ветка `if (project.all)`; всё остальное не трогается, что даёт
обратную совместимость (FR-016).

## Phase 0: Outline & Research

Неизвестные закрыты в [research.md](./research.md). Кратко:

- **R1. «Все проекты» в SQL**: пропустить фильтр по проекту, а не перечислять id.
- **R2. Границы периодов**: локальная полночь через `Date`, инъекция `now`, `until = null` = «до запуска».
- **R3. Совместимость опций**: конфликтующие комбинации — код 2.
- **R4. Имя файла**: `reports/<scope>-<дата>.<ext>` для all-режимов.
- **R5. Представление**: область + запрошенное окно локально; `json` — `project.all`/`scope`.
- **R6. Тесты**: фикстура с несколькими проектами, `scopeWindow`, CLI-валидация, обратная совместимость.

## Phase 1: Design & Contracts

- [data-model.md](./data-model.md) — сущности scope/window, правила `scopeWindow`, инварианты и крайние случаи.
- [contracts/scope.md](./contracts/scope.md) — изменённые строки CLI и JSON относительно фичи 001.
- [quickstart.md](./quickstart.md) — сценарии проверки на реальной и синтетической базе.

## Phase 2: Tasks

[tasks.md](./tasks.md) — разбивка реализации.

## Complexity Tracking

> Нарушений конституции нет — таблица не заполняется.
