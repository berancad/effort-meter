# Quickstart: TUI-команда `/effort-bench`

**Feature**: `006-effort-bench-command` · **Date**: 2026-12-05

Сквозная проверка запуска контролируемого прогона из TUI. Контракт — [contracts/command.md](./contracts/command.md); режим `run` ядра — `specs/003-controlled-runs/contracts/cli.md`.

## Предусловия

- Node.js ≥ 22.5; git; OpenCode CLI (`opencode run`) доступен ядру.
- Локальная база OpenCode или `--db <фикстура>`.
- Репозиторий-задача — git-репозиторий с зафиксированным ref.
- Файл задачи `tasks/<имя>.md` (markdown + frontmatter `name`/`ref`/`models`).

## 1. Автотесты

```bash
node --test tests/
```

Ожидаемо: все тесты зелёные, включая `tests/command-bench.test.mjs` (офлайн, заглушка OpenCode).

## 2. Прогон из TUI

```text
/effort-bench --task tasks/fix-bug.md --models a/b,c/d
```

Ожидаемо:
- для каждой модели создаётся чистый worktree от `ref` и запускается `opencode run`;
- в ответе — сводка прогонов по моделям (статус, id сессий, время) и путь к манифесту;
- создан `reports/controlled/fix-bug.json` с прогонами.

## 3. Контролируемый отчёт (следующий шаг)

```text
/effort --basis controlled --task fix-bug --stdout
```

Ожидаемо: отчёт с основой **контролируемая**, Effort Index рядом с `failed %` по каждой модели.

## 4. Аргументы прогона

```text
/effort-bench --task tasks/fix-bug.md --keep-workspaces --timeout 1800
```

Ожидаемо: рабочие пространства сохранены в `reports/controlled/worktrees/fix-bug/`; таймаут применён.

## 5. Сверка с ядром

```bash
./effort-meter.mjs run --task tasks/fix-bug.md --models a/b,c/d --stdout
```

Состав прогонов в манифесте из команды и из прямого запуска совпадает (SC-002).

## 6. Ошибки и коды

```text
/effort-bench                       # нет --task → rc=2, подсказка
/effort-bench --task /nope.md --models a/b   # нет файла → rc=2
```

Ожидаемо: диагностика ядра и код `2`, сессия продолжает работу.

## 7. Источник не изменён (SC-003)

```bash
shasum -a 256 ~/.local/share/opencode/opencode.db
# выполнить /effort-bench
shasum -a 256 ~/.local/share/opencode/opencode.db   # тот же отпечаток
```

## 8. Глобальная установка

```bash
mkdir -p ~/.config/opencode/commands
sed 's#\./effort-meter\.mjs#"$HOME/Documents/effort-meter/effort-meter.mjs"#g' \
  .opencode/commands/effort-bench.md > ~/.config/opencode/commands/effort-bench.md
```

После этого `/effort-bench` доступна из любого проекта.

## 9. Соответствие baseline

| Требование | Где видно |
|---|---|
| `decision-display-surface` | TUI-команда как тонкий слой над режимом `run` того же ядра |
| `req-comparison-basis` | контролируемый базис в отчёте `/effort --basis controlled` |
| `req-read-only-source` | digest БД до/после совпадает; команда в БД не пишет |
| `req-support-model-choice` | прогон по выбранным моделям; статусы и путь к манифесту |
| `req-report-surface` | отчёт по прогонам в `md`/`html`/`json` (через `/effort`) |
