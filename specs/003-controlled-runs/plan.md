# Implementation Plan: Контролируемые прогоны одной задачи

**Branch**: `003-controlled-runs` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-controlled-runs/spec.md`

**Note**: Фича расширяет существующее ядро `effort-meter.mjs` (конституция III — один файл, ноль зависимостей). Прогоны создаёт внешний OpenCode; ядро по-прежнему только читает `opencode.db`. Ключевые решения по неоднозначностям подтверждены владельцем (харнесс + отчёт; файл задачи + свежий worktree; различение по манифесту).

## Summary

Добавить в `effort-meter.mjs` второй базис сравнения — **контролируемый**. Новый режим `run` фиксирует задачу из файла и прогоняет её по выбранным моделям, каждый раз из чистого git-worktree от одного ref; результат фиксируется в манифесте задачи. Новый контролируемый отчёт читает манифест, берёт сессии прогонов из `opencode.db` только на чтение и сравнивает модели на одной и той же задаче (Effort Index рядом с `failed %`, статусы прогонов, время, токены). Наблюдательный отчёт остаётся как есть. Планируется поправка конституции (MINOR: уточнение принципов I и VII).

## Technical Context

**Language/Version**: Node.js ≥ 22.5 (`node:sqlite`, `node:child_process`), ESM `.mjs`; проверено на v26

**Primary Dependencies**: только встроенные модули Node; внешне вызывается установленный OpenCode CLI (`opencode run`). npm-зависимостей нет

**Storage**: источник — `~/.local/share/opencode/opencode.db` (строго read-only при отчёте). Свои файлы: манифест и рабочие пространства под `reports/controlled/`, отчёты в `reports/`

**Testing**: `node --test tests/`; фикстура `tests/helpers/fixture.mjs`; заглушка OpenCode (`tests/helpers/fake-opencode.mjs`) пишет синтетическую сессию в фикстуру; временный git-репозиторий для worktree

**Target Platform**: macOS и Linux (OpenCode CLI); Windows не заявлен

**Project Type**: single-project CLI — расширение существующего ядра и тестов

**Performance Goals**: контролируемый отчёт по ≤ 50 моделям и ≤ 200 прогонам строится < 60 с; прогон ограничен таймаутом (по умолчанию 15 мин на модель)

**Constraints**: без сети и npm-зависимостей (кроме вызова OpenCode); `opencode.db` при отчёте не меняется (digest до/после); прогон создаёт сессии только через OpenCode; детерминированный отчёт; коды возврата 0/2

**Scale/Scope**: одна задача за прогон, десятки моделей, повторы; новые режимы `run` и контролируемый отчёт над общим ядром агрегации

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Принцип | Проверка | Статус |
|---|---|---|
| I. Только чтение источника | Инструмент сам никогда не открывает `opencode.db` на запись: отчёт — `readOnly`+`query_only`; контролируемые сессии создаёт внешний OpenCode CLI. Требуется уточнение формулировки принципа (поправка MINOR). | PASS с поправкой |
| II. Усилие ≠ успех | Effort Index и в контролируемом отчёте публикуется рядом с `failed %`; единица — прогон задачи (родитель + субагенты); базис явно назван. | PASS |
| III. Один файл, ноль зависимостей | Вся логика остаётся в `effort-meter.mjs`; новых npm-зависимостей нет; OpenCode — внешняя программа, а не библиотека. | PASS |
| IV. CLI-контракт и ошибки | Новые опции валидируются, коды 0/2, диагностика в stderr, `--help` и README обновляются. | PASS |
| V. Отчёт самодостаточен | Контролируемый отчёт несёт базис, задачу, статусы прогонов, источник и digest; форматы `md`/`html`/`json`; HTML самодостаточен. | PASS |
| VI. Устойчивость к схеме | Чтение сессий прогонов использует те же проверки таблиц/колонок; отсутствующие поля → `0`/`н/д`. | PASS |
| VII. Границы прототипа | Это ровно заявленный «следующий этап»; наблюдательная метрика не подменяется задним числом. Требуется обновление формулировки принципа. | PASS с поправкой |

Нарушений нет; нужны две правки конституции (уточнение I и VII, semver MINOR 1.0.0 → 1.1.0), они входят в задачи. `Complexity Tracking` не заполняется.

## Project Structure

### Documentation (this feature)

```text
specs/003-controlled-runs/
├── plan.md              # Этот файл
├── research.md          # Phase 0: запуск OpenCode, изоляция, манифест, фикстуры
├── data-model.md        # Phase 1: Задача, Прогон, Манифест, Рабочее пространство, Отчёт
├── quickstart.md        # Phase 1: как прогнать и проверить контролируемое сравнение
├── contracts/
│   ├── cli.md           # CLI-контракт режимов run и controlled-отчёта
│   └── manifest.schema.json  # схема манифеста прогонов
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
effort-meter.mjs                 # ядро: +режим run, +контролируемая агрегация, +рендер контролируемого отчёта
README.md                        # разделы про контролируемые прогоны и новые опции
.specify/memory/constitution.md  # поправка MINOR: принципы I и VII
tests/
├── helpers/
│   ├── fixture.mjs              # существующая фикстура (дополняется хелпером сессий)
│   └── fake-opencode.mjs        # заглушка OpenCode: пишет сессию в фикстуру и печатает JSON
├── controlled.test.mjs          # run-харнесс, манифест, изоляция, сбои
├── controlled-report.test.mjs   # контролируемый отчёт: базис, детерминизм, read-only
├── cli.test.mjs                 # существующие тесты + валидация новых опций
├── aggregate.test.mjs           # без регрессий
└── render.test.mjs              # без регрессий
reports/controlled/              # манифесты и рабочие пространства прогонов (в .gitignore через reports/)
```

**Structure Decision**: single-project CLI. Логика остаётся в `effort-meter.mjs`; чтобы не дублировать агрегацию, существующий конвейер `выборка → агрегация → рендер` разбивается на переиспользуемые чистые помощники (`loadSessions/loadMessages/loadParts`, `buildAggregate`), а наблюдательный и контролируемый режимы строятся поверх них. Заглушка OpenCode позволяет тестировать харнесс офлайн, без реальных моделей.

## Phase 0: Outline & Research

Неизвестные из Technical Context и решения — в [research.md](./research.md). Кратко:

- **R1 Запуск прогона**: вызывать `opencode run --model <provider/model> --title … --auto --format json <текст задания>` в каталоге worktree; путь к бинарю ищется по `--opencode` → `EFFORT_METER_OPENCODE` → `opencode` в PATH → путь macOS-приложения; недоступен → код 2.
- **R2 Фиксация сессий**: идентификаторы сессий берём из `--format json`, а при неполном выводе — из `opencode.db` (read-only) по `directory = worktree` и времени старта; субагенты — по `parent_id`.
- **R3 Изоляция**: для каждого прогона `git worktree add --detach <ws> <commit>` от одного ref; после — `git worktree remove --force`, если не задан `--keep-workspaces`.
- **R4 Манифест**: один файл на задачу (`reports/controlled/<task>.json`), список прогонов; атомарная запись (temp + rename); хэш текста задачи, чтобы версии не смешивались.
- **R5 CLI**: первый позиционный аргумент `run` — харнесс; иначе отчёт. Контролируемый отчёт — `--basis controlled --task <file|name>`; по умолчанию `--basis observational`, поведение фич 001/002 не меняется.
- **R6 Переиспользование агрегации**: вынести расчёт метрик по набору сессий в общий помощник; наблюдательный отчёт — по project ids, контролируемый — по session ids из манифеста.
- **R7 Тестируемость**: заглушка OpenCode в `tests/helpers/fake-opencode.mjs`; временный git-репозиторий для worktree; фикстура SQLite для сессий прогонов.

## Phase 1: Design & Contracts

- [data-model.md](./data-model.md) — сущности «Задача», «Прогон», «Манифест», «Рабочее пространство», «Отчёт (контролируемый)» и правила агрегации.
- [contracts/cli.md](./contracts/cli.md) — режимы `run` и контролируемый отчёт: опции, коды, диагностика, имена файлов.
- [contracts/manifest.schema.json](./contracts/manifest.schema.json) — структура манифеста прогонов.
- [quickstart.md](./quickstart.md) — прогон задачи по моделям и проверка отчёта.

## Complexity Tracking

> Нарушений конституции нет — таблица не заполняется. Правки принципов I и VII оформляются как MINOR-поправка с обоснованием.
