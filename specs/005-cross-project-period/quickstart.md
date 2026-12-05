# Quickstart: Область всех проектов и готовые периоды (`--scope`)

**Feature**: `005-cross-project-period`

## Синтетическая база (детерминированно)

Тесты создают временную базу с несколькими строками `project` и сессиями в разных окнах:

```bash
node --test tests/aggregate.test.mjs tests/cli.test.mjs tests/render.test.mjs
```

Проверяется:
- `scopeWindow('day'|'yesterday'|'week', now)` на фиксированном `now`, включая понедельник;
- агрегация `project.all` собирает модели разных проектов и не применяет фильтр по проекту;
- имена файлов `day-<дата>.md`, `yesterday-<дата>.md`, `week-<дата>.md`;
- коды 2 для конфликтующих комбинаций и неизвестного `--scope`;
- `--help` называет пять значений и дефолт `project`;
- без `--scope` отчёт не меняется (обратная совместимость);
- digest источника до/после совпадает.

## Реальная база

```bash
# усилия всех моделей за текущие сутки
./effort-meter.mjs --scope day --stdout

# вчера, полный день → reports/yesterday-<дата>.md
./effort-meter.mjs --scope yesterday

# с начала недели (понедельник), самодостаточный HTML
./effort-meter.mjs --scope week --format html

# все проекты за произвольное окно
./effort-meter.mjs --scope all --since 2026-11-01 --until 2026-12-01 --stdout

# TUI-команда (аргументы пробрасываются в ядро)
# /effort --scope day
```

Ожидаемо: в шапке указана область («все проекты») и запрошенное окно; при `--scope day`
сегодняшние сессии всех проектов сведены по моделям, а `window.first/last` отражают данные.

## Негативные проверки (код 2)

```bash
./effort-meter.mjs --scope month                       # неизвестная область
./effort-meter.mjs --scope day --project ~/Documents/ask
./effort-meter.mjs --scope day --since 2026-12-01
./effort-meter.mjs --scope day --basis controlled
```

Каждый запуск печатает `ошибка: …` и справку в stderr, ничего не читая из базы.
