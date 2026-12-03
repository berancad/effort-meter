# Quickstart: проверка CLI-отчёта об усилиях моделей

**Feature**: `001-effort-meter-cli` · **Date**: 2026-12-03

Руководство по сквозной проверке. Детали контракта — в [contracts/cli.md](./contracts/cli.md) и [contracts/report.schema.json](./contracts/report.schema.json); правила расчёта — в [data-model.md](./data-model.md).

## Предусловия

- Node.js ≥ 22.5 (`node --version`).
- Локальная база OpenCode: `~/.local/share/opencode/opencode.db` (или `--db`).
- Клон репозитория, запуск из его корня.

## 1. Автотесты

```bash
node --test tests/
```

Ожидаемо: все тесты зелёные; фикстуры создаются во временном каталоге и не трогают реальную базу.

## 2. Справка и коды возврата

```bash
./effort-meter.mjs --help                 # код 0, опции с дефолтами и алиасами
./effort-meter.mjs --format pdf           # код 2, "Неподдерживаемый формат"
./effort-meter.mjs --top abc              # код 2, "ожидается целое ≥ 1"
./effort-meter.mjs --db /nope/opencode.db # код 2, "База не найдена"
./effort-meter.mjs --unknown              # код 2, "Неизвестная опция"
```

Проверить код: `echo $?` сразу после команды.

## 3. Отчёт по реальному проекту

```bash
./effort-meter.mjs --project . --format md   --stdout >/dev/null
./effort-meter.mjs --project . --format html --stdout >/dev/null
./effort-meter.mjs --project . --format json --stdout >/dev/null
```

Ожидаемо:
- в `reports/` появились три файла с одним именем проекта и датой, разными расширениями;
- в stderr — сводка с числом моделей/сессий/шагов и `отпечаток БД: X → X (без изменений)`;
- в отчёте есть основа сравнения, период, источник, digest и блок ограничений;
- по каждой модели — Effort Index рядом с `failed %`, медиана/P90, шаги, время, токены, разбивка инструментов.

## 4. Digest и живой источник

```bash
shasum -a 256 ~/.local/share/opencode/opencode.db
./effort-meter.mjs --project . >/dev/null
shasum -a 256 ~/.local/share/opencode/opencode.db
```

Ожидаемо: хэши совпадают; отчёт строится при работающем OpenCode.

## 5. Детерминизм

```bash
./effort-meter.mjs --project . --format json --out /tmp/a.json
./effort-meter.mjs --project . --format json --out /tmp/b.json
diff /tmp/a.json /tmp/b.json
```

Ожидаемо: `diff` пуст. Если база изменилась между запусками (пишет другой процесс) — сравнить при неизменном источнике; `window` и агрегаты должны совпасть.

## 6. Субагенты и Code Mode

Взять проект, где есть задачи с субагентами и вызовы `execute`:

```bash
./effort-meter.mjs --project ~/Documents/ask --format json --out /tmp/ask.json
```

Проверить в JSON:
- `totals.subagents > 0`, а `totals.parents + totals.subagents === totals.sessions`;
- вызовы `execute` с вложенными `toolCalls[]` не видны как отдельный инструмент (кроме `execute` без вложенных);
- действия задачи (`taskActions`) включают работу дочерних сессий.

## 7. Самодостаточность HTML

```bash
grep -E 'https?://|<script[^>]+src=|<link[^>]+href=' reports/<проект>-<дата>.html
```

Ожидаемо: совпадений нет (кроме, возможно, текстовых упоминаний в данных, которых быть не должно). Открыть файл в браузере без сети — стили и данные на месте.

## 8. Пустой проект и период

```bash
./effort-meter.mjs --project /tmp --format md --stdout
./effort-meter.mjs --project . --since 2000-01-01 --until 2000-01-02 --format md --stdout
```

Ожидаемо: код 0, отчёт с пометкой о нехватке данных (0 моделей/задач), без падения.

## 9. Соответствие baseline

Сверить вывод с требованиями `.discovery/model-effort-comparison/baseline.md` (revision 7):

| Требование | Где видно |
|---|---|
| `req-per-model-effort` | строки моделей: инструменты, `failed %`, время, шаги, токены |
| `req-comparison-basis` | шапка отчёта и поле `basis` |
| `req-count-subagents-and-execute` | `totals.subagents`, отсутствие обёртки `execute` при вложенных |
| `req-read-only-source` | `source.unchanged === true`, digest до/после |
| `req-support-model-choice` | `modelsByEffort` + `failed %` рядом с индексом |
| `req-report-surface` | файлы в `reports/` во всех трёх форматах |