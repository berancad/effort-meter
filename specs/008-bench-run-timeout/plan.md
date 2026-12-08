# Implementation Plan: Таймаут прогона `/effort-bench` — 1 час по умолчанию

**Branch**: `008-bench-run-timeout` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/008-bench-run-timeout/spec.md`

**Note**: Изменение точечное: значение по умолчанию таймаута одного прогона режима
`run` (который вызывает `/effort-bench`). Манифест, контролируемый отчёт, метрики и
прочие флаги не меняются.

## Summary

Ввести в ядре `effort-meter.mjs` единую константу `DEFAULT_RUN_TIMEOUT_SEC = 3600` и
использовать её при разрешении таймаута прогона (`opts.timeout ?? task.timeoutSec ??
DEFAULT_RUN_TIMEOUT_SEC`) и в тексте `--help`. Прежнее значение `900` удаляется.
Приоритет источников и валидация (`≥ 1`, целое, иначе код `2`) не меняются; верхнего
потолка нет.

## Technical Context

**Language/Version**: Node.js ≥ 22.5, ESM `.mjs` (как ядро проекта)

**Primary Dependencies**: нет (конституция III); правок импортов не требуется

**Storage**: без изменений — манифест `reports/controlled/<task>.json` (003), схема не
затрагивается

**Testing**: `node --test tests/`; значение дефолта проверяется через экспорт константы
и `--help`; механизм таймаута — коротким `--timeout 1` с задержкой заглушки
(`EFFORT_METER_FAKE_DELAY_MS`)

**Target Platform**: macOS и Linux

**Project Type**: single-project CLI — правки ядра, тестов и README

**Performance Goals**: нет изменений

**Constraints**: без сети и npm-зависимостей; таймаут — единственное изменяемое число

**Scale/Scope**: одна опция, одна константа; риск регресса минимален (значение дефолта)

## Constitution Check

*GATE: Must pass before implementation. Re-check after implementation.*

| Принцип | Проверка | Статус |
|---|---|---|
| I. Только чтение источника | Правка не касается доступа к `opencode.db`. | PASS |
| II. Усилие ≠ успех | Метрики и отчёт не меняются. | PASS |
| III. Один файл, ноль зависимостей | Одна константа в `effort-meter.mjs`; зависимостей нет. | PASS |
| IV. CLI-контракт и ошибки | Дефолт документирован в `--help` и README; валидация (`≥ 1`) и коды 0/2/130 не меняются. | PASS |
| V. Отчёт самодостаточен | Отчёт не затрагивается. | PASS |
| VI. Устойчивость к схеме | Чтение сессий не меняется. | PASS |
| VII. Границы прототипа | Дефолт явный; «максимум 1 час» = дефолт без потолка, зафиксировано в спеке и README. | PASS |

Нарушений нет; поправка конституции не требуется.

## Project Structure

### Documentation (this feature)

```text
specs/008-bench-run-timeout/
├── plan.md              # Этот файл
├── spec.md              # Спека фичи
├── tasks.md             # Задачи
├── contracts/
│   └── cli.md           # Дельта контракта CLI: дефолт --timeout = 3600
└── checklists/
    └── requirements.md  # Чек-лист качества спеки
```

research.md и data-model.md не создаются: новых сущностей и неизвестных нет.

### Source Code (repository root)

```text
effort-meter.mjs            # константа DEFAULT_RUN_TIMEOUT_SEC = 3600, HELP, резолв таймаута, экспорт
README.md                   # описание дефолта таймаута режима run
tests/
├── cli.test.mjs            # значение дефолта + --help
└── controlled.test.mjs     # обрыв по --timeout 1 («таймаут 1с»)
```

## Key Decisions

- **R1 Единая константа**: дефолт живёт в одном месте (`DEFAULT_RUN_TIMEOUT_SEC`), его
  использует и резолв таймаута, и текст `--help` — расхождение документации и
  поведения невозможно.
- **R2 Без потолка**: значение `> 3600` не отвергается; меняется дефолт, а не диапазон.
- **R3 Тестируемость без часов**: значение дефолта проверяется через экспортированную
  константу и `--help`; поведение таймаута — коротким `--timeout 1` (существующий
  механизм `runModel`).

## Complexity Tracking

> Нарушений конституции нет — таблица не заполняется.
