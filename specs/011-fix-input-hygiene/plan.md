# Implementation Plan: Гигиена входов харнесса и выбор проекта

**Branch**: `011-fix-input-hygiene` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/011-fix-input-hygiene/spec.md`

**Note**: Четыре точечные правки ядра `effort-meter.mjs`: очистка имени задачи,
строгая проверка явного пути OpenCode, удаление мёртвого поля `title` и однозначное
правило выбора проекта. Метрики, манифест и отчёты не меняются.

## Summary

1. `readTaskFile`: `name` из frontmatter пропускать через `slugify` (как запасное имя
   из файла) и отсекать результат `.`/`..`.
2. `resolveOpencode`: явный путь (`--opencode`/`EFFORT_METER_OPENCODE`) без файла —
   ошибка; автопоиск (`PATH`, приложение macOS) только когда ничего не задано.
3. `sessionEntry`: убрать `title` — источник его не отдаёт, потребителей нет.
4. `resolveProject`: кандидат — строка, чей worktree содержит каталог запуска; обратное
   направление убрать, чтобы запуск из общего предка не подмешивал чужой проект.

## Technical Context

**Language/Version**: Node.js ≥ 22.5, ESM `.mjs` (как ядро проекта)

**Primary Dependencies**: нет (конституция III); импорты не меняются

**Storage**: запись не меняется (манифест `reports/controlled/<task>.json`), меняется
только вычисление безопасного имени задачи

**Testing**: `node --test tests/`; имя задачи и путь OpenCode — офлайн через временный
git-репозиторий и заглушку (`tests/controlled.test.mjs`); выбор проекта и поле `title`
— на фикстуре БД (`tests/aggregate.test.mjs`)

**Target Platform**: macOS и Linux

**Project Type**: single-project CLI — правки ядра, тестов, README

**Performance Goals**: без изменений; правки O(1) на вызов

**Constraints**: без сети и npm-зависимостей; правки локальны в четырёх местах ядра

**Scale/Scope**: четыре дефекта, ~10 строк в ядре, четыре теста, дельта контракта

## Constitution Check

*GATE: Must pass before implementation. Re-check after implementation.*

| Принцип | Проверка | Статус |
|---|---|---|
| I. Только чтение источника | Правки не касаются доступа к `opencode.db`; запись остаётся в `reports/controlled/`. | PASS |
| II. Усилие ≠ успех | Метрики не меняются. | PASS |
| III. Один файл, ноль зависимостей | Правки в `effort-meter.mjs`; зависимостей нет. | PASS |
| IV. CLI-контракт и ошибки | Новые ошибки ввода — код `2`, диагностика в `stderr`; прочие коды не меняются. | PASS |
| V. Отчёт самодостаточен | Отчёт не меняется, кроме отсутствия мёртвого поля `title`. | PASS |
| VI. Устойчивость к схеме | Чтение сессий/сообщений не меняется. | PASS |
| VII. Границы прототипа | Правило выбора проекта и ошибка пути OpenCode описаны в README и контракте. | PASS |

Нарушений нет; поправка конституции не требуется.

## Project Structure

### Documentation (this feature)

```text
specs/011-fix-input-hygiene/
├── plan.md              # Этот файл
├── spec.md              # Спека фичи
├── tasks.md             # Задачи
├── contracts/
│   └── cli.md           # Дельта: имя задачи, путь OpenCode, выбор проекта
└── checklists/
    └── requirements.md  # Чек-лист качества спеки
```

research.md и data-model.md не создаются: новых неизвестных и сущностей нет.

### Source Code (repository root)

```text
effort-meter.mjs            # readTaskFile, resolveOpencode, sessionEntry, resolveProject
README.md                   # правило выбора проекта и ошибка пути OpenCode
tests/
├── aggregate.test.mjs      # подкаталог/общий предок проекта; отсутствие title
└── controlled.test.mjs     # имя задачи с ../..; несуществующий --opencode
```

## Key Decisions

- **R1 Slug для имени задачи**: имя из frontmatter очищается тем же `slugify`, что и
  запасное; отдельно отсекаются `.`/`..`, которые `slugify` пропускает как допустимые
  символы. Путь записи гарантированно остаётся внутри `--controls-dir`.
- **R2 Явный путь OpenCode — обязательство**: если пользователь назвал бинарь,
  инструмент не подменяет его другим; ошибка вместо тихого перехода к автопоиску.
  Автопоиск сохраняется как раньше, когда выбор не сделан.
- **R3 Удаление `title`**: поле всегда `null`, потребителей нет — удаляем, а не
  добавляем колонку в SELECT (YAGNI).
- **R4 Однозначный выбор проекта**: кандидат — только worktree-предок каталога запуска
  («запуск из подкаталога»). Обратное направление неоднозначно и убрано; для сводки по
  проектам есть `--scope all` (005). Точное совпадение и выбор по числу сессий среди
  вложенных проектов не меняются.

## Complexity Tracking

> Нарушений конституции нет — таблица не заполняется.
