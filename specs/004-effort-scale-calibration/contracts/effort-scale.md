# Contract Delta: Калибровка шкалы усилий

**Feature**: `004-effort-scale-calibration` · **Date**: 2026-12-05

Это **дельта** к контракту `specs/001-effort-meter-cli/contracts/cli.md` и схеме `specs/001-effort-meter-cli/contracts/report.schema.json`. Всё, что не упомянуто ниже, сохраняется без изменений. Implementation MUST соответствовать дельте; тесты `tests/` проверяют её напрямую.

## CLI: опция `--effort-k`

| Опция | Алиас | Значение | По умолчанию | Валидация |
|---|---|---|---|---|
| `--effort-k <n>` | — | опорная точка кривой `a/(a+K)` | **42** (было 40) | конечное число `> 0`; иначе код 2 |

- `--help` MUST печатать «по умолчанию: 42».
- Значение по умолчанию MUST применяться одинаково в обеих ветках агрегации (`observational`, `controlled`).
- Флаг остаётся необязательным; его отсутствие MUST давать ровно `K = 42`.

## CLI: прочие опции

Не меняются. `--format md|html|json`, `--top`, `--span-cap`, `--stdout`, `--project`, `--db`, `--since`, `--until`, `--out` — как в 001.

## Отчёт: изменённые поля модели

### `effortBand` — становится nullable

| Было (001) | Стало (004) |
|---|---|
| `enum: ["light","moderate","heavy","veryheavy"]` (обязательное) | `["light","moderate","heavy","veryheavy"], null`; `null`, если моделей в отчёте `< 4` |

### `effortPercentile` — новое обязательное поле

| Свойство | Значение |
|---|---|
| Тип | integer, `minimum: 0`, `maximum: 100` |
| Обязательность | обязательно в каждом объекте модели |
| Смысл | перцентиль позиции модели по усилию в отчёте («сверху»: меньше = тяжелее) |

Фрагмент схемы (для `definitions.model.properties`):

```json
"effortBand": { "enum": ["light", "moderate", "heavy", "veryheavy", null] },
"effortPercentile": { "type": "integer", "minimum": 0, "maximum": 100 }
```

`definitions.model.required` MUST включать `effortPercentile` (в дополнение к существующим, включая `effortBand`).

### Отображение (человекочитаемые форматы)

| Формат | Было | Стало |
|---|---|---|
| md | ячейка `Уровень` = `BAND_LABEL[effortBand]` | `BAND_LABEL[effortBand] · топ {effortPercentile} %`; при `effortBand = null` — `—`, перцентиль всё равно печатается |
| html | pill с подписью уровня | подпись + число перцентиля; при `null` — класс `band-neutral` (нейтральный стиль, правило CSS в обоих HTML-рендерах) и `—` |
| json | `effortBand` | `effortBand` (nullable) + `effortPercentile` |

Формат числа перцентиля: целое, `ru-RU` (без десятичной части). Строка уровня при подавлении: прочерк `—` (U+2014).

## Инварианты, проверяемые тестами

1. **INV-K42**: без `--effort-k` `effort.referenceK === 42`; при `--effort-k 100` — `100`.
2. **INV-MONO**: порядок `modelsByEffort` не зависит от `K` (проверка на `20 | 40 | 100`).
3. **INV-QUARTILE**: при ≥ 4 моделях с различными медианами присутствуют все четыре `effortBand`.
4. **INV-PCT**: у каждой модели `effortPercentile` — целое 0–100, и метка уровня сопровождается числом перцентиля.
5. **INV-SUPPRESS**: при `< 4` моделях `effortBand === null` у всех, `effortPercentile` присутствует.
6. **INV-TIE**: модели с равным `medActions` имеют равные `effortPercentile` и `effortBand`.
7. **INV-FAILED**: `effortIndex` публикуется только рядом с `failed %` (конституция II) — без изменений.

## Документация (обязательства по конституции II)

- README `### Effort Index — результирующая метрика`: `K=40` → `K=42`; строка уровней → квартили + перцентиль.
- Текст «Как читать цифры» в `renderMarkdown`/`renderHtml` для **обеих** веток: формулировка `K` и уровней синхронна.
- `specs/001-effort-meter-cli/contracts/cli.md` (строки дефолта `--effort-k`) и `report.schema.json` амендятся этой дельтой на этапе реализации.
