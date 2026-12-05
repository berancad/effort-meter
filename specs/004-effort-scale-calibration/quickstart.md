# Phase 1 Quickstart: Калибровка шкалы усилий

**Feature**: `004-effort-scale-calibration` · **Date**: 2026-12-05

Руководство проверки end-to-end: доказывает, что дефолт `K = 42`, квартильные уровни и число перцентиля работают в обеих ветках и во всех форматах. Детали правил — в [data-model.md](./data-model.md) и [contracts/effort-scale.md](./contracts/effort-scale.md).

## Предпосылки

- Node.js ≥ 22.5 (`node:sqlite`), репозиторий `effort-meter`, запуск из его корня.
- Для сценариев на реальной базе — существующий `~/.local/share/opencode/opencode.db`; для синтетики — фикстуры `tests/helpers`.
- Read-only гарантия: digest источника до/после не меняется.

## Автотесты

```bash
node --test tests/
```

Ожидаемо: все тесты проходят, включая новые проверки `INV-*` из контракта. Точечно:

```bash
node --test tests/aggregate.test.mjs tests/render.test.mjs tests/cli.test.mjs tests/controlled-report.test.mjs
```

## Проверка 1 — дефолт `K = 42`

```bash
node effort-meter.mjs --help
# в справке: --effort-k ... (по умолчанию: 42)
```

```bash
node effort-meter.mjs --format json --stdout | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);console.log(r.effort.referenceK)})'
# ожидается: 42
```

С явным флагом значение меняется, порядок моделей — нет:

```bash
node effort-meter.mjs --effort-k 100 --format json --stdout   # referenceK=100
```

## Проверка 2 — уровни покрывают квартили (≥ 4 моделей)

На проекте с ≥ 4 моделями с различными медианами:

```bash
node effort-meter.mjs --format md --stdout | sed -n '/Effort Index — итог/,/^$/p'
```

Ожидаемо: в таблице встречаются все четыре метки (`Слабый`, `Умеренный`, `Тяжёлый`, `Очень тяжёлый`), и рядом с каждой — число перцентиля вида `· топ 50 %`.

## Проверка 3 — подавление меток при < 4 моделях

На узком окне (например, `--since`), где в отчёт попадает 1–3 модели:

```bash
node effort-meter.mjs --since "2026-12-01" --format md --stdout | sed -n '/Effort Index — итог/,/^$/p'
```

Ожидаемо: на месте метки — `—`, но перцентиль (например, `топ 100 %`) присутствует.

## Проверка 4 — формат «Как читать цифры» синхронен

```bash
node effort-meter.mjs --format md --stdout   | grep -n "K=42\|квартил\|перцентил"
node effort-meter.mjs --format html -o /tmp/em.html && grep -n "K=42\|квартил\|перцентил" /tmp/em.html
```

Ожидаемо: и в md, и в html текст называет `K = 42` и квартильные уровни с числом перцентиля.

## Проверка 5 — контролируемая основа

```bash
node effort-meter.mjs --basis controlled --task <манифест> --format json --stdout
# у каждой модели: effortBand (возможно null) и effortPercentile
```

Ожидаемо: та же логика уровней/перцентиля над моделями контролируемого отчёта.

## Проверка 6 — JSON-схема

```bash
node effort-meter.mjs --format json --stdout > /tmp/em.json
# сверить с specs/004-effort-scale-calibration/contracts/effort-scale.md (INV-*)
node -e 'const r=require("/tmp/em.json");for(const m of r.modelsByEffort||r.models){if(typeof m.effortPercentile!=="number")throw new Error("нет перцентиля");if(!(m.effortBand===null||["light","moderate","heavy","veryheavy"].includes(m.effortBand)))throw new Error("битый уровень")};console.log("ok")'
```

## Проверка 7 — источник только для чтения

```bash
# digest до и после совпадает (как в фиче 001, SC-008)
```

Ожидаемо: хэш `opencode.db` не меняется после любого запуска отчёта.

## Критерии готовности

- [ ] `node --test tests/` зелёный, включая новые `INV-*`.
- [ ] `--help` и `effort.referenceK` без флага дают 42.
- [ ] ≥ 4 моделей → все четыре уровня + перцентиль; < 4 → метка подавлена, перцентиль есть.
- [ ] README и «Как читать цифры» (md и html) называют `K = 42` и квартильные уровни.
- [ ] JSON несёт `effortBand` (nullable) и `effortPercentile` в обеих ветках.
- [ ] Effort Index публикуется рядом с `failed %` (md/html/json); при `effortBand = null` используется класс `band-neutral`.
- [ ] digest источника до/после совпадает.
