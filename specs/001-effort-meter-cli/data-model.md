# Phase 1 Data Model: CLI-отчёт об усилиях моделей OpenCode

**Feature**: `001-effort-meter-cli` · **Date**: 2026-12-03

Модель описывает, что именно агрегирует отчёт и по каким правилам. Имена полей — как в JSON-отчёте (см. `contracts/report.schema.json`); имена в источнике — только в разделе «Источник».

## Сущности

### Задача (Task)

Единица сравнения. Родительская сессия вместе со всеми потомками (субагентами) на любую глубину.

| Поле | Тип | Правило |
|---|---|---|
| `id` | string | id корневой сессии |
| `model` | string | ключ модели, сделавшей больше всего шагов в задаче; при равенстве — первая встреченная |
| `steps` | integer | сумма шагов всех сессий задачи |
| `toolCalls` | integer | сумма вызовов инструментов всех сессий задачи |
| `actions` | integer | `toolCalls + steps` — «действия на задачу» |
| `failed` | integer | вызовы со статусом `error` |
| `generationMs` | integer | сумма активных интервалов ответов (см. «Время») |
| `tokens` | object | input / output / reasoning по сообщениям задачи |

**Инварианты**:
- Задача существует ровно для одного корня; сессия без родителя — сама корень.
- Субагент, чей родитель вне выбранного периода, образует собственную задачу (родителя нет в выборке).
- `actions ≥ steps ≥ 0`, `failed ≤ toolCalls`.

### Сессия (Session)

Наблюдаемый прогон в проекте. Используется как промежуточный агрегат перед склейкой в задачи.

| Поле | Источник | Правило |
|---|---|---|
| `id` | `session_v2.id` | — |
| `parent_id` | `session_v2.parent_id` | `NULL` → корень |
| `directory` | `session_v2.directory` | фолбэк-группировка проекта |
| `time_created` / `time_updated` | `session_v2` | фильтр периода и границы окна |
| `title` | `session_v2.title` | не публикуется в отчёте |
| шаги/вызовы/токены/время | сообщения и части | суммируются |

**Фильтр периода**: `time_created` сессии в `[since, until]` включительно; `since`/`until` — epoch ms.

### Сообщение (Message) → атрибуция модели

| Поле | Источник | Правило |
|---|---|---|
| `model.id`, `model.providerID` | `session_message.data.model` | ключ `provider/id`; при отсутствии — `unknown/unknown` |
| `tokens.{input,output,reasoning,cache.read,cache.write}` | `data.tokens` | нечисловые → 0 |
| `time.created` / `time.completed` | `data.time` | иначе `time_created` сообщения |

Каждое assistant-сообщение = 1 шаг модели и 1 шаг сессии. Модель может меняться внутри сессии — атрибуция поштучная.

### Вызов инструмента (Tool Call)

| Поле | Источник | Правило |
|---|---|---|
| `name` | `session_part.data.name` (≥2.4) или `session_message.data.content[].name` (≤2.3) | приоритет `session_part`; `unknown` при отсутствии |
| `status` | `data.state.status` / `content[].state.status` | `error` → failed; не `completed` → unfinished |
| `metadata` | `data.state.metadata` | для `execute` содержит `toolCalls[]` |

**Code Mode**: если `name === 'execute'` и `metadata.toolCalls` — непустой массив, каждый элемент учитывается как отдельный вызов (`call.tool`, `call.status`), сама обёртка не считается. Если вложенных нет — `execute` считается обычным вызовом.

**Корзины** (`bucketOf`):

| Корзина | Инструменты |
|---|---|
| `read` | `read` |
| `edit` | `edit`, `write` |
| `grep` | `grep` |
| `glob` | `glob` |
| `shell` | `shell` |
| `other` | всё остальное (в т.ч. `execute` без вложенных) |

### Модель (Model)

| Поле | Правило |
|---|---|
| `key` | `provider/id` |
| `provider`, `id` | как в источнике, без переименования |
| `sessions[]` | сессии, где модель отвечала |
| `steps` | число assistant-сообщений |
| `tokens` | сумма по сообщениям |
| `generationMs`, `idleSkipped` | см. «Время» |
| `tools` | total/failed/unfinished, buckets, names (топ по частоте, до `--top`) |
| `taskActions[]` | действия задач, приписанных модели, по возрастанию |
| `taskCount` | длина `taskActions` |
| `medActions`, `p90Actions` | квантили `taskActions` (линейная интерполяция) |
| `effortIndex` | `round(100·medActions/(medActions+K))`, `K = --effort-k` (по умолчанию 42, см. фичу 004) |
| `effortBand` | квартиль перцентиля позиции модели среди моделей отчёта (`veryheavy` ≤ 25, `heavy` ≤ 50, `moderate` ≤ 75, иначе `light`); `null`, если моделей < 4 |
| `effortPercentile` | перцентиль позиции модели в отчёте (0–100, «сверху»), публикуется рядом с `effortBand` |

**Мало данных**: `taskCount < 3` → в отчёте пометка `*`, индекс ориентировочный.

### Отчёт (Report)

| Поле | Содержание |
|---|---|
| `basis` | `observational` (в этой версии всегда) |
| `project` | worktree, имя, ids, способ разрешения; `all`/`scope` — область (фича 005) |
| `source` | путь, digest, readOnly, digestBefore/After, unchanged, `partial` (были неполные поля) |
| `window` | since/until + фактические first/last + `scope` (фича 005) |
| `effort` | единица, `K`, число задач, медиана и P90 по всем задачам |
| `totals` | сессии (родители/субагенты), шаги, вызовы, ошибки, токены, время |
| `models` | по убыванию шагов |
| `modelsByEffort` | те же строки по убыванию Effort Index |

## Правила расчёта

### Время (wall-clock)

Для каждого assistant-сообщения: `span = completed − created`, если обе метки есть и `completed ≥ created`.
- `span > spanCapMinutes` → интервал считается простоем: не входит в `generationMs`, увеличивает `idleSkipped`.
- Иначе `span` добавляется в `generationMs` модели, сессии и задачи.

### Квантили

Для отсортированного массива `x` длины `n`: `pos = (n−1)·q`, `lo = floor(pos)`, `hi = ceil(pos)`, значение = `x[lo] + (x[hi]−x[lo])·(pos−lo)`. Пустой массив → 0. Медиана — `q=0.5`, P90 — `q=0.9`; в отчёте округляются.

### Effort Index

`index = round(100 · median / (median + K))`, `K > 0`, по умолчанию 40. Кривая насыщающаяся и абсолютная: одинаковые медианы дают одинаковый индекс в разных прогонах. Уровни — по границам 25/50/75.

### Проект

1. Ищем строки `project` с `worktree === абсолютный путь проекта`.
2. Если их несколько — берём те, где есть сессии; сортировка по числу сессий, затем по длине worktree.
3. Если точного совпадения нет — ищем project, чей worktree является предком/потомком пути.
4. Если ничего нет — группируем по `session_v2.directory = путь` и помечаем `resolvedVia = каталог (нет строки проекта)`.

### Область (`--scope`, фича 005)

- `project` (дефолт) — правила выше; `project.all = false`, `project.scope = 'project'`.
- `all`/`day`/`yesterday`/`week` — все проекты: фильтр по `project_id`/`directory` не применяется,
  `project.all = true`, `worktree = null`. Окно периода считает `scopeWindow()` в локальном
  календаре; `until = null` означает «до момента запуска».

## Состояния и переходы

Сущности только читаются; состояний нет. Единственный «переход» — выборка → агрегация → рендер. Ошибка на любом шаге не оставляет частичных файлов: отчёт пишется после успешной агрегации.

## Валидация

- `--format` ∈ {md, html, json}; иначе код 2.
- `--top` — целое ≥ 1; `--span-cap` — конечное число ≥ 0; `--effort-k` — конечное число > 0.
- `--since`/`--until` — epoch ms или дата, разбираемая `Date.parse`; иначе код 2.
- `since > until` — предупреждение в stderr, пустой результат с пометкой.
- Источник недоступен/не найден — код 2 с путём в сообщении.