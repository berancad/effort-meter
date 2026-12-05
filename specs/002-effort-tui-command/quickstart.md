# Quickstart: TUI-команда `/effort`

**Feature**: `002-effort-tui-command` · **Date**: 2026-12-05

## 1. В TUI (ручная проверка)

1. Открыть OpenCode в корне репозитория `effort-meter`.
2. Набрать `/effort` и выполнить.
3. Ожидается: сравнение моделей (Effort Index рядом с `failed %`, итоги, инструменты, оговорки) и путь к файлу отчёта `reports/<проект>-<дата>.md`.

Проверки:
- `/effort` без аргументов = `./effort-meter.mjs --stdout`;
- `/effort -p ~/Documents/ask` — отчёт по другому проекту;
- `/effort --top 3` — список инструментов укорочен;
- `/effort --format pdf` — текст ошибки ядра и код `2`, сессия жива.

## 2. Ядро напрямую (сверка чисел)

```bash
./effort-meter.mjs --stdout
./effort-meter.mjs -p ~/Documents/ask --stdout
./effort-meter.mjs --format pdf   # rc=2, диагностика в stderr
```

Числа из `/effort` и из `--stdout` на одинаковых аргументах совпадают (SC-002).

## 3. Источник не изменён (SC-003)

```bash
shasum -a 256 ~/.local/share/opencode/opencode.db
# выполнить /effort в TUI
shasum -a 256 ~/.local/share/opencode/opencode.db   # тот же отпечаток
```

В отчёте строка `отпечаток … → … (без изменений)`.

## 4. Автотесты

```bash
node --test tests/
```

`tests/command.test.mjs` проверяет:

- файл `.opencode/commands/effort.md` существует и имеет frontmatter `description`;
- тело содержит shell-блок с `./effort-meter.mjs`, `--stdout` и `$ARGUMENTS`;
- извлечённая команда, прогнанная на синтетической фикстуре, даёт rc=0 и markdown-отчёт с Effort Index;
- битый флаг (`--format pdf`) из команды даёт rc=2;
- digest фикстуры до/после прогона совпадает.

## 5. Регресс ядра

```bash
node --test tests/cli.test.mjs tests/aggregate.test.mjs tests/render.test.mjs
./effort-meter.mjs --project . --format md --stdout >/dev/null
```

Ядро не менялось — все тесты фичи 001 остаются зелёными.
