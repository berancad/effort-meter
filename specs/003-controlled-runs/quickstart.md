# Quickstart: контролируемые прогоны одной задачи

**Feature**: `003-controlled-runs` · **Date**: 2026-12-05

Сквозная проверка контролируемого сравнения. Контракт — [contracts/cli.md](./contracts/cli.md) и [contracts/manifest.schema.json](./contracts/manifest.schema.json); правила — [data-model.md](./data-model.md).

## Предусловия

- Node.js ≥ 22.5; git; OpenCode CLI (`opencode run`).
- Локальная база OpenCode или `--db <фикстура>`.
- Репозиторий-задача — git-репозиторий с зафиксированным ref.

## 1. Автотесты

```bash
node --test tests/
```

Ожидаемо: все тесты зелёные, включая `controlled.test.mjs` и `controlled-report.test.mjs` (офлайн, заглушка OpenCode).

## 2. Файл задачи

`tasks/<task>.md`:

```markdown
---
name: fix-null-deref
ref: HEAD
models: anthropic/claude-x,openai/gpt-y
---
Исправь падение в отчёте при пустом вводе и добавь тест.
```

Тело (после frontmatter) — текст задания; `sha256` тела различает версии задачи.

## 3. Прогон по моделям

```bash
./effort-meter.mjs run --task tasks/fix-null-deref.md \
  --models anthropic/claude-x,openai/gpt-y --stdout
```

Ожидаемо:
- для каждой модели создаётся чистый worktree от `ref` и запускается `opencode run`;
- в stderr — строка статуса на модель (`[model] ok …`);
- создан `reports/controlled/fix-null-deref.json` с прогонами и `sessionIds`.

Проверить манифест:

```bash
cat reports/controlled/fix-null-deref.json
```

## 4. Контролируемый отчёт

```bash
./effort-meter.mjs --basis controlled --task fix-null-deref --stdout
```

Ожидаемо:
- в шапке — основа сравнения **контролируемая** и имя задачи;
- по каждой модели — статусы прогонов, Effort Index рядом с `failed %`, действия, время, токены;
- модели без валидных прогонов помечены «нет данных»;
- провалы и неполнота перечислены явно.

## 5. Повторы и сбои

- Запустить `run` ещё раз — в манифесте появятся новые прогоны, старые не затрутся; в отчёте видно `runCount` и агрегат по повторам.
- Заглушить одну модель (неверный id) — её прогон `failed`, остальные строятся; отчёт объясняет отсутствие данных.

## 6. Изоляция и очистка

```bash
ls reports/controlled/worktrees/<task> 2>/dev/null   # пусто по умолчанию
./effort-meter.mjs run --task tasks/fix-null-deref.md --models openai/gpt-y --keep-workspaces
ls reports/controlled/worktrees/<task>              # рабочие пространства сохранены
```

## 7. Digest источника и детерминизм

```bash
shasum -a 256 ~/.local/share/opencode/opencode.db
./effort-meter.mjs --basis controlled --task fix-null-deref --format json --out /tmp/c1.json
./effort-meter.mjs --basis controlled --task fix-null-deref --format json --out /tmp/c2.json
shasum -a 256 ~/.local/share/opencode/opencode.db
diff /tmp/c1.json /tmp/c2.json
```

Ожидаемо: хэши БД совпадают (отчёт читает источник только на чтение), `diff` пуст.

## 8. Ошибки и коды

```bash
./effort-meter.mjs run --task /nope.md --models a/b   # код 2
./effort-meter.mjs run --task tasks/fix-null-deref.md # без моделей/в frontmatter
./effort-meter.mjs --basis controlled --task nope     # код 2, нет манифеста
./effort-meter.mjs --basis broken                     # код 2
```

## 9. Соответствие baseline

| Требование | Где видно |
|---|---|
| `req-comparison-basis` | базис `контролируемая` в отчёте и `basis: controlled` в JSON |
| `req-per-model-effort` / `req-count-subagents-and-execute` | действия прогона включают субагентов; `execute` разложен |
| `req-read-only-source` | digest БД до/после при построении отчёта совпадает |
| `req-support-model-choice` | Effort Index рядом с `failed %` на одной задаче |
| `req-report-surface` | `md`/`html`/`json` для контролируемого базиса |
