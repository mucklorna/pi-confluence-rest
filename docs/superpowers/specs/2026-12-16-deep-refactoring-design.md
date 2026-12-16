# pi-confluence — дизайн глубокого рефакторинга

- **Дата:** 2026-12-16
- **Статус:** предложение, ожидает утверждения перед реализацией
- **Источники:** `docs/reviews/2026-12-16-expert-review.md`, `docs/design.md`,
  `docs/plan.md`, код `extensions/confluence/*`, тесты `tests/*`
- **Связанный план:** `docs/superpowers/plans/2026-12-16-deep-refactoring.md`

## Зачем

Текущее расширение работает и проходит тесты, но перед развитием ему нужны:

1. закрытие критических проблем безопасности (утечка PAT через download,
   обход `/rest/api`, игнорирование `CONFLUENCE_READONLY` из `.env`, запись на
   диск без подтверждения);
2. предсказуемая архитектура без общего изменяемого `activeContext` и
   400-строчного файла инструментов;
3. единые контракты для путей, подтверждений, ошибок, отмены и файлового I/O;
4. покрытие тестами всех веток поведения, а не только счастливого пути.

## Цели

- Устранить находки C1–C4, H1–H6, M1–M10 из экспертного анализа.
- Разделить ответственность: конфиг, чистые URL/format-хелперы, HTTP-клиент,
  политика записи, инструменты по доменам, адаптер Pi.
- Сохранить все 21 публичное имя инструментов и их основные параметры.
- Сделать поведение подтверждений, read-only и ошибок единообразным и
  проверяемым тестами.
- Обновить README/дизайн/CHANGELOG и упаковку (`peerDependencies`, `check`).

## Не-цели

- Не менять транспорт Confluence REST на другой API и не добавлять Confluence Cloud.
- Не добавлять новые инструменты и новые крупные фичи (кроме исправления
  поведения существующих).
- Не реализовывать потоковую/chunked загрузку вложений.
- Не переписывать README в маркетинговый текст и не менять английский язык README.
- Не менять внешние зависимости, кроме приведения `typebox` к контракту Pi-пакета.

## Анти-цели

- Нельзя «починить» безопасность только проверками в одном инструменте: проверка
  origin/пути должна быть и в клиенте тоже.
- Нельзя оставлять глобальное изменяемое состояние между вызовами инструментов.
- Нельзя терять read-only предохранитель при переходе на новый конфиг.
- Нельзя менять поведение молча: изменения контрактов фиксируются в README и
  CHANGELOG.

## Ограничения

- Pi 1.10.0: инструменты регистрируются через `pi.registerTool`; `execute` получает
  `(toolCallId, params, signal, onUpdate, ctx)`; `ctx.hasUI` определяет доступность
  диалогов; аннотации — MCP-совместимые (`readOnlyHint`, `destructiveHint`).
- Host-provided `typebox` должен быть в `peerDependencies` с `"*"`; для локального
  typecheck используется devDependency, синхронизированный с Pi (сейчас 1.3.27).
- Секреты: токен не попадает в логи/тексты ошибок; сообщения об ошибках не содержат
  значений переменных окружения.
- Записи в Confluence и запись на диск требуют `ctx.ui.confirm`; без UI — отказ.
- `CONFLUENCE_READONLY=1` запрещает изменения в Confluence (включая raw API), но не
  локальное скачивание (оно всё равно требует подтверждения).

## Рассмотренные подходы

### A. Точечные патчи в текущей структуре

Чиним только найденные баги в `client.ts`, `tools.ts`, `index.ts`, оставляем один
файл инструментов и `activeContext`.

- **Плюс:** минимальный diff, быстро.
- **Минус:** 400-строчный `tools.ts` и общий контекст остаются; тесты придётся
  дописывать в тот же файл; риск регрессий при следующем изменении высокий.
- **Вердикт:** не подходит для «глубокого» рефакторинга.

### B. Модульный рефакторинг с сохранением контрактов тулов (рекомендуется)

Выделяем `config.ts`, `client.ts`, `format.ts`, `tools/{types,shared,policy,read,
write,attachments,raw,index}.ts`; вводим per-call `ToolCall`; ужесточаем
безопасность; разбиваем тесты по доменам. Имена и параметры тулов сохраняются,
меняются только исправленные контракты (см. «Изменения поведения»).

- **Плюс:** закрывает все находки, каждый модуль тестируется отдельно, простая
  односторонняя зависимость, умеренное число файлов (без лишних слоёв).
- **Минус:** заметный diff, нужно обновить импорты/тесты и документацию.
- **Вердикт:** выбран.

### C. Полный передизайн на декларативном реестре тулов

Описать все тулы данными (name/path/method/schema) и генерировать обработчики из
реестра.

- **Плюс:** меньше повторов.
- **Минус:** оверинжиниринг для 21 разнородного тула (revert/upload/download/raw
  всё равно имеют особую логику), сложнее читать и отлаживать.
- **Вердикт:** отклонён.

## Целевая архитектура

```
extensions/confluence/
  index.ts              # фабрика Pi: lazy client, per-call context, результат/ошибки
  config.ts             # resolveConfig/parseDotenv; env + ~/.pi/agent/.env
  client.ts             # ConfluenceError, createClient: JSON/multipart/download
  format.ts             # чистые хелперы: URL, пути, методы, версии, result
  tools/
    types.ts            # ToolDeps, ToolCall, ConfluenceTool, аннотации
    shared.ts           # общие TypeBox-схемы, contentPath, storageBody
    policy.ts           # assertWritable / confirmAction / guardedWrite
    read.ts             # 8 read-инструментов
    write.ts            # create/update/revert/delete, comments, labels, watch
    attachments.ts      # upload/download
    raw.ts              # confluence_api
    index.ts            # createTools: композиция доменов
```

Направление зависимостей одностороннее:

```
index.ts → tools/index.ts → tools/{read,write,attachments,raw}.ts
                                  ↓                ↓
                          tools/{shared,policy}.ts
                                  ↓
                              client.ts → config.ts
                                  ↓
                               format.ts
```

`format.ts` не знает о сети и файлах; `config.ts` не знает о HTTP; `client.ts` не
знает об инструментах и UI; инструменты не знают о `ExtensionAPI`/`ctx`.

## Контракты модулей

### `config.ts`

```ts
export interface ConfluenceConfig {
  baseUrl: string; // http(s), без хвостового /, без query/hash/userinfo
  token: string;
  readOnly: boolean;
}
export type Env = Record<string, string | undefined>;
export function parseDotenv(content: string): Record<string, string>;
export function resolveConfig(
  env?: Env,
  readDotenv?: (path: string) => string | undefined,
): ConfluenceConfig;
```

- `CONFLUENCE_URL`/`CONFLUENCE_TOKEN`: env важнее dotenv; пустые значения — fallback.
- `CONFLUENCE_READONLY`: `env || dotenv`, затем `trim() === "1"`.
- Ошибки называют ключ, но не значение; URL валидируется как `http:`/`https:`,
  без `search`, `hash`, `username`, `password`.

### `format.ts`

```ts
export type QueryValue = string | number | boolean | undefined;
export function buildUrl(base: string, path: string, query?: Record<string, QueryValue>): string;
export function restPath(prefix: "/rest/api" | "/rest/experimental", ...segments: string[]): string;
export function apiPath(...segments: string[]): string; // restPath("/rest/api", ...)
export function normalizeApiPath(path: string): string; // строго под /rest/api
export function normalizeMethod(method: string): string; // trim + upper + token
export function isWriteMethod(method: string): boolean;
export function nextVersion(current: number): number;
export function resolveDownloadUrl(base: string, link: string): string;
export function fileNameFromPath(filePath: string): string;
export function formatResult(value: unknown): string;
```

- `restPath`/`apiPath` кодируют каждый сегмент; сегменты `.`/`..` отклоняются.
- `normalizeApiPath`: запрет схемы, `//`, `\`, `?`, `#`, control chars; нормализация
  через `URL`; итог обязан быть `/rest/api` или `/rest/api/...`; запрет
  декодированных `.`/`..`/ `/`/`\` в сегментах; `/rest/experimental` отклоняется.
- `resolveDownloadUrl`: абсолютный `http(s)` только того же origin и под базовым
  путём `CONFLUENCE_URL`; protocol-relative, userinfo, выход за базовый путь
  отклоняются; относительные ссылки собираются от `baseUrl` и тоже проверяются.
- `formatResult`: `undefined → ""`, `string → string`, иначе `JSON.stringify(v, null, 2)`
  с fallback `String(v)`.

### `client.ts`

```ts
export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  signal?: AbortSignal;
}
export interface ConfluenceClient {
  config: ConfluenceConfig;
  json<T = unknown>(method: string, path: string, options?: RequestOptions): Promise<T>;
  upload<T = unknown>(
    path: string,
    files: UploadFile[],
    fields?: Record<string, string>,
    options?: { signal?: AbortSignal },
  ): Promise<T>;
  download(url: string, options?: { signal?: AbortSignal }): Promise<Uint8Array>;
}
```

- `json`: нормализует метод; запрещает `body` для GET/HEAD; проверяет итоговый URL
  «тот же origin и путь под базой»; пустое тело → `undefined`; невалидный JSON →
  ошибка с method/path без тела ответа; передаёт `signal`.
- `upload`: multipart, `X-Atlassian-Token: nocheck`, `Accept: application/json`,
  проверка URL, `signal`, пустое тело → `undefined`.
- `download`: `resolveDownloadUrl`, `Authorization`, `signal`; внешние ссылки
  отклоняются до вызова `fetch`.
- `ConfluenceError` сохраняет статус/метод/путь/подсказки 401/403.

### `tools/types.ts`, `tools/shared.ts`, `tools/policy.ts`

```ts
export interface ToolDeps {
  client: ConfluenceClient;
  readFile: (path: string) => Promise<Uint8Array>;
  writeFile: (path: string, data: Uint8Array) => Promise<void>;
}
export interface ToolCall {
  confirm: (action: string) => Promise<boolean>;
  signal?: AbortSignal;
}
export interface ConfluenceTool {
  name: string;
  label: string;
  description: string;
  parameters: TSchema;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean };
  run: (args: any, call: ToolCall) => Promise<unknown>;
}

export function assertWritable(client: ConfluenceClient, action: string): void;
export async function confirmAction(call: ToolCall, action: string): Promise<void>;
export async function guardedWrite<T>(
  client: ConfluenceClient,
  call: ToolCall,
  action: string,
  method: string,
  path: string,
  options?: Omit<RequestOptions, "signal">,
): Promise<T>;
```

- `assertWritable` бросает `Read-only mode (CONFLUENCE_READONLY=1): refused "<action>".`
- `confirmAction` бросает `Cancelled: "<action>".`
- `guardedWrite` = `assertWritable` → `confirmAction` → `client.json` с `call.signal`.
- `shared.ts`: `contentPath(id, ...segments)`, `storageBody(value)`, `pagination`
  (`Integer` c минимумами), `readOnly`/`destructive` константы аннотаций.

### `index.ts`

- Lazy-клиент создаётся при первом обращении; по `session_start` сбрасывается,
  чтобы перечитать env/.env в новой сессии.
- `execute` строит `ToolCall` на конкретный вызов:
  `confirm: async (action) => ctx.hasUI ? ctx.ui.confirm("Confluence", `${action}?`) : false`,
  `signal` — из аргумента `execute`.
- Успех: `{ content: [{ type: "text", text: formatResult(result) }], details: { result } }`.
- Ошибка: `{ content: [{ type: "text", text: message }], details: { error: message }, isError: true }`.
- Файловые операции — `node:fs/promises`.

## Изменения поведения (осознанные)

1. **`confluence_get_page` по `spaceKey + title`** возвращает первый элемент
   `results` (объект страницы), а не коллекцию; пустой `results` → ошибка
   `Page not found.`.
2. **`confluence_download_attachment`** требует подтверждения перед скачиванием/записью;
   аннотация `destructiveHint: true` вместо `readOnlyHint: true`; скачивание
   разрешено в `CONFLUENCE_READONLY=1` (read-only относится к изменениям Confluence).
3. **`confluence_api`** принимает только пути под `/rest/api` (без query/hash/
   path traversal); `/rest/experimental` доступен только через типизированный
   `confluence_list_versions`; метод нормализуется, `body` на GET/HEAD запрещён.
4. **Подтверждения** содержат объект действия (id, title, версию, путь файла).
5. **Порядок проверок:** read-only проверяется до любых запросов и чтения файлов;
   подтверждение upload — до чтения файла; подтверждение update/revert — после
   чтения текущей версии, но до PUT.
6. **Вложения:** существующее вложение ищется по `filename` (без лимита 200);
   `comment` отправляется только если задан; путь с хвостовым разделителем
   отклоняется.
7. **Схемы параметров:** `limit`/`start` — неотрицательные целые (limit ≥ 1),
   `version` ≥ 1, непустые id/массивы; query собирается явно по полям.
8. **Ошибки/результаты:** пустой ответ даёт пустой текст, а не `undefined`;
   `details` имеет единую форму; невалидный JSON маппится в понятную ошибку.
9. **Пакет:** `peerDependencies: {"typebox": "*"}`, devDependency синхронизирован
   с Pi 1.10.0 (`1.3.27`), добавлен `scripts.check = "bun test && node tests/typecheck.mjs"`.

## Безопасность (целевая модель)

- Bearer-токен отправляется только на origin и путь, производные от
  `CONFLUENCE_URL`; download дополнительно проверяет `_links.download`.
- Все пути типизированных инструментов кодируют сегменты; raw API проходит
  строгую нормализацию и не выходит из `/rest/api`.
- Любое изменение Confluence (включая raw API) проходит `assertWritable` и
  подтверждение; запись на диск — подтверждение; без UI — отказ.
- Read-only из env и `.env`; токен не логируется и не попадает в сообщения.

## Тестирование

- `tests/helpers.ts`: фабрика fake-client/deps и `runTool`; фиксирует вызовы,
  порядок подтверждений, `signal`.
- `tests/config.test.ts`: env, dotenv, readOnly из файла, приоритет env, ошибки
  URL/токена.
- `tests/format.test.ts`: `buildUrl`, `restPath`/`apiPath` (кодирование, `.`/`..`),
  `normalizeApiPath` (абсолютные URL, traversal, encoded traversal, query/hash,
  backslash, `/rest/experimental`), `resolveDownloadUrl` (same-origin, base path,
  protocol-relative, userinfo), `normalizeMethod`, `fileNameFromPath`, `formatResult`,
  `nextVersion`, `isWriteMethod`.
- `tests/client.test.ts`: заголовки, XSRF, JSON/204/невалидный JSON, GET body,
  signal, upload multipart, download same-origin/отказ внешнего URL.
- `tests/tools.read.test.ts`: пути/query/кодирование id, get_page по id и по
  title (unwrap/not found), список версий на experimental, read-only аннотации.
- `tests/tools.write.test.ts`: guard read-only до запросов, отказ подтверждения,
  версии update/revert, ошибка отсутствующего тела старой версии, комментарии,
  метки, watch, destructive-аннотации, порядок подтверждений.
- `tests/tools.attachments.test.ts`: upload (подтверждение до чтения файла и до
  сети, read-only до сети, существующее вложение → `/data`, filename по `filename`,
  хвостовой слэш), download (подтверждение до download/write, отмена, read-only
  разрешает, внешняя ссылка отклоняется, поиск по id/pageId+filename).
- `tests/tools.raw.test.ts`: нормализация пути/метода, запреты traversal/absolute/
  protocol-relative/query/hash/backslash/experimental/GET body, guard write/read,
  подтверждение/read-only.
- `tests/typecheck.mjs`: include `extensions/confluence/**/*.ts`; финальный
  `bun run check` (тесты + typecheck) и grep запрещённых упоминаний.

## Документация и упаковка

- `README.md`: установка с GitHub, нейтральный пример URL, безопасность
  (подтверждение download, семантика read-only, ограничение raw API), поведение
  `get_page`, `bun run check`.
- `docs/design.md`: новая структура, безопасность, контракты.
- `docs/plan.md`: пометить как исторический план v0.1 (не переписывать историю).
- `docs/reviews/...` и `docs/superpowers/...`: этот анализ, дизайн и план.
- `CHANGELOG.md`: Keep a Changelog, раздел с Security/Changed для 0.2.0.
- `package.json`: author/repository уже обновлены на `mucklorna`; добавить
  `peerDependencies`, `check`, поднять версию до `0.2.0`.

## Риски и митигация

| Риск | Митигация |
|---|---|
| Поломка относительных ссылок `_links.download` за контекстным путём | `resolveDownloadUrl` собирает относительные ссылки от `baseUrl` (как раньше) и проверяет итоговый путь; тесты на контекстный путь |
| Поведение `get_page` изменилось | Зафиксировано в CHANGELOG/README; тесты на оба режима |
| `typebox` 1.3.27 не содержит нужных опций | Проверить `Type.Integer`/`minLength`/`minItems` typecheck-ом; при несовместимости использовать эквивалентные JSON Schema опции |
| Потеря совместимости с сессиями Pi | Имена/параметры тулов сохранены; `prepareArguments` не требуется |
| Случайная утечка токена при рефакторинге | Тест `client.download` отклоняет внешний URL до вызова `fetch`; grep по `Authorization` |

## Что остаётся исполнителю

Точные шаги, файлы и проверки — в
`docs/superpowers/plans/2026-12-16-deep-refactoring.md`. Реализация начинается
только после утверждения этого дизайна и плана.
