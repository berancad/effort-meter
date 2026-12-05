# Contract: Опция `--scope` (изменение к CLI фичи 001)

**Feature**: `005-cross-project-period` · **Version**: 1.0

Изменение пользовательской поверхности `effort-meter.mjs` относительно контракта
`specs/001-effort-meter-cli/contracts/cli.md`. Всё остальное из 001 действует без изменений.

## Новая опция

| Опция | Алиас | Значение | По умолчанию | Валидация |
|---|---|---|---|---|
| `--scope <s>` | — | `project` \| `all` \| `day` \| `yesterday` \| `week` | `project` | одно из пяти; иначе код 2 |

### Значения

| Значение | Область | Окно |
|---|---|---|
| `project` | один проект по `--project` | `--since`/`--until` |
| `all` | все проекты | `--since`/`--until` |
| `day` | все проекты | локальная полночь текущих суток → сейчас |
| `yesterday` | все проекты | локальная полночь вчера → конец вчерашних суток |
| `week` | все проекты | локальная полночь понедельника текущей недели → сейчас |

## Правила совместимости (код 2 при нарушении)

| Комбинация | Сообщение (пример) |
|---|---|
| `--scope day\|yesterday\|week` + `--since`/`--until` | `--since/--until несовместимы со --scope day` |
| `--scope all\|day\|yesterday\|week` + явный `--project` | `--project несовместим со --scope all` |
| `--scope all\|day\|yesterday\|week` + `--basis controlled` | `--scope применим только к наблюдательному отчёту` |
| `--scope <иное>` | `Неизвестная область: <иное> (ожидается project\|all\|day\|yesterday\|week)` |

`--scope project` (в т.ч. по умолчанию) не меняет существующие комбинации.

## Имя файла по умолчанию

| scope | имя |
|---|---|
| `project` | `reports/<проект>-<YYYY-MM-DD>.<ext>` (без изменений) |
| иначе | `reports/<scope>-<YYYY-MM-DD>.<ext>` |

## Изменения JSON (`--format json`)

```jsonc
{
  "project": {
    "worktree": null,          // null для all-режимов, иначе путь
    "name": "все проекты",     // для all-режимов
    "ids": [],                 // пусто для all-режимов
    "viaFallback": false,
    "resolvedVia": "область",
    "all": true,               // НОВОЕ: boolean
    "scope": "day"             // НОВОЕ: 'project' | 'all' | 'day' | 'yesterday' | 'week'
  },
  "window": {
    "since": 1796083200000,    // НОВОЕ для пресетов: вычисленная нижняя граница
    "until": null,             // null = «до запуска»
    "first": 1796140431265,    // данные (без изменений)
    "last": 1796447871770,     // данные (без изменений)
    "scope": "day"             // НОВОЕ
  }
}
```

`project.worktree` становится `string | null`; `project` получает обязательные `all: boolean`
и `scope: string`; `window` получает `scope: string`. Остальные поля не меняются.

## Примеры

```bash
# усилия всех моделей за текущие сутки
./effort-meter.mjs --scope day --stdout

# вчера (полный день) → reports/yesterday-<дата>.md
./effort-meter.mjs --scope yesterday

# с начала недели (понедельник)
./effort-meter.mjs --scope week --format html

# все проекты за произвольное окно
./effort-meter.mjs --scope all --since 2026-11-01 --until 2026-12-01

# ошибка ввода (код 2)
./effort-meter.mjs --scope day --project ~/Documents/ask
```

## `--help` (добавляемые строки)

```text
  --scope <s>        Область: project | all | day | yesterday | week (по умолчанию: project)
                     project — один проект (--project); all — все проекты;
                     day/yesterday/week — все проекты за текущие сутки / вчера /
                     с начала текущей недели (понедельник)
```
