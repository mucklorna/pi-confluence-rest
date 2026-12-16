# Deep Refactoring of pi-confluence Implementation Plan

> **Статус:** реализовано 2026-12-16 в 0.2.0; дополнительно добавлены GitHub CI, SECURITY.md, покрытие тестами и метаданные публикации.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Привести `pi-confluence` к безопасной модульной архитектуре: закрыть утечку токена и обходы guard/path, ввести per-call контекст и единые контракты, разбить инструменты по доменам и покрыть поведение тестами.

**Architecture:** `config.ts` выносится из `client.ts`; чистые URL/путь/результат-хелперы — в `format.ts`; HTTP — в `client.ts`; инструменты — в `tools/{types,shared,policy,read,write,attachments,raw,index}.ts`; `index.ts` остаётся адаптером Pi и создаёт `ToolCall` на каждый вызов. Зависимости идут только в одну сторону: `index → tools → client/config → format`.

**Tech Stack:** TypeScript (strict), Bun 1.4.5, `bun test`, `tsc` через `tests/typecheck.mjs`, `typebox` (host-provided в Pi 1.10.0 — 1.3.27), Pi Extension API 1.10.0.

**Spec:** `docs/superpowers/specs/2026-12-16-deep-refactoring-design.md`

## Global Constraints

- Все 21 имя инструментов сохраняются: `confluence_search`, `confluence_get_page`, `confluence_list_spaces`, `confluence_list_children`, `confluence_list_comments`, `confluence_list_attachments`, `confluence_list_labels`, `confluence_list_versions`, `confluence_create_page`, `confluence_update_page`, `confluence_revert_page`, `confluence_delete_page`, `confluence_add_comment`, `confluence_update_comment`, `confluence_delete_comment`, `confluence_add_label`, `confluence_remove_label`, `confluence_watch`, `confluence_upload_attachment`, `confluence_download_attachment`, `confluence_api`.
- Публичные параметры существующих инструментов не переименовываются; ужесточение схем (целые `limit`/`start`/`version`, непустые id/labels) — допустимо и входит в задачу.
- `CONFLUENCE_URL`/`CONFLUENCE_TOKEN`/`CONFLUENCE_READONLY` читаются из env, затем из `~/.pi/agent/.env`; пустые значения env — fallback.
- Любая запись в Confluence и запись на диск требуют подтверждения; без UI — отказ. `CONFLUENCE_READONLY=1` блокирует изменения Confluence (включая `confluence_api`), но не локальное скачивание (оно всё равно подтверждается).
- Токен не логируется и не отправляется на чужой origin; сообщения об ошибках не содержат значений env.
- Пути типизированных инструментов строятся только через `apiPath`/`restPath`/`contentPath`; raw API — только через `normalizeApiPath`.
- После каждой задачи: `bun test` и `node tests/typecheck.mjs` зелёные (с Task 9 — `bun run check`).
- Коммиты — Conventional Commits с телом «зачем» и трейлером `Co-Authored-By: Pi <noreply@pi.dev>`; коммитить только с разрешения пользователя на реализацию. Если история пуста, перед Task 1 сделать один baseline-коммит `chore: import initial extension` со всеми файлами (с разрешения пользователя), чтобы diff задач был читаемым.
- В репозитории не должно остаться упоминаний прежних внутренних идентификаторов автора/организации/домена (кроме `node_modules`/`.git`); финальная проверка — grep по списку из задачи.

## Review Focus

1. Ссылка `_links.download` с внешним origin, protocol-relative URL или выходом из-под базового пути — должна отклоняться до `fetch`; относительная ссылка под контекстным путём Confluence должна работать.
2. `CONFLUENCE_READONLY=1` из `.env` при пустом env — должен блокировать запись; read-only должен срабатывать до любых GET/чтения файла в update/revert/upload; отмена подтверждения upload — до чтения файла; отмена download — без записи на диск.
3. Raw API: обход через `..`, `%2e%2e`, `%2f`, `\`, `?`, `#`, `/rest/experimental` и абсолютный URL должен отклоняться; метод нормализуется; `body` на GET/HEAD запрещён.
4. `confluence_get_page` по `spaceKey+title` возвращает объект страницы, а при пустом `results` бросает `Page not found.`; id с `/`, `?`, `%` кодируется в пути.
5. Пустой ответ (204/DELETE) преобразуется в валидный текст `""`, а не `undefined`; `details` имеет единую форму `{ result }` / `{ error }`.
6. Вложение с тем же именем за пределами первых 200 находится через фильтр `filename` и загружается в `/child/attachment/{id}/data`; путь с хвостовым слэшем отклоняется.
7. Схемы reject отрицательные/дробные `limit`/`start`, `version < 1`, пустые id и labels; query собирается явно, лишние поля не утекают в URL.

---

### Task 1: Config extraction and read-only fallback

**Files:**
- Create: `extensions/confluence/config.ts`
- Create: `tests/config.test.ts`
- Modify: `extensions/confluence/client.ts` (remove config code, import `ConfluenceConfig`/`resolveConfig` from `./config.ts`)
- Modify: `extensions/confluence/index.ts` (import `resolveConfig` from `./config.ts`)
- Modify: `tests/client.test.ts` (move `resolveConfig` tests out)

**Interfaces:**
- Produces: `ConfluenceConfig { baseUrl: string; token: string; readOnly: boolean }`, `Env`, `parseDotenv(content: string): Record<string, string>`, `resolveConfig(env?: Env, readDotenv?: (path: string) => string | undefined): ConfluenceConfig`.
- Consumes: `node:fs`, `node:os`, `node:path` (как сейчас в `client.ts`).

- [x] **Step 1: Write failing tests in `tests/config.test.ts`**

```ts
test("reads base, token and read-only from the environment", () => {
  const cfg = resolveConfig(
    { CONFLUENCE_URL: "https://x.test///", CONFLUENCE_TOKEN: "tok", CONFLUENCE_READONLY: "1" },
    () => undefined,
  );
  expect(cfg).toEqual({ baseUrl: "https://x.test", token: "tok", readOnly: true });
});

test("falls back to dotenv for url, token and readOnly", () => {
  const cfg = resolveConfig(
    {},
    () => "CONFLUENCE_URL=https://from-file\nCONFLUENCE_TOKEN=tok2\nCONFLUENCE_READONLY=1\n",
  );
  expect(cfg).toEqual({ baseUrl: "https://from-file", token: "tok2", readOnly: true });
});

test("env overrides dotenv, empty env values fall back", () => {
  const cfg = resolveConfig(
    { CONFLUENCE_URL: "", CONFLUENCE_TOKEN: "env-tok", CONFLUENCE_READONLY: "0" },
    () => "CONFLUENCE_URL=https://file.test\nCONFLUENCE_TOKEN=file-tok\nCONFLUENCE_READONLY=1\n",
  );
  expect(cfg).toEqual({ baseUrl: "https://file.test", token: "env-tok", readOnly: false });
});

test("throws without leaking values and rejects invalid base URLs", () => {
  expect(() => resolveConfig({ CONFLUENCE_URL: "https://x.test" }, () => undefined)).toThrow(/CONFLUENCE_TOKEN/);
  for (const url of ["ftp://x.test", "https://x.test/?a=1", "https://x.test/#h", "https://u:p@x.test"]) {
    expect(() => resolveConfig({ CONFLUENCE_URL: url, CONFLUENCE_TOKEN: "tok" }, () => undefined)).toThrow(/CONFLUENCE_URL/);
  }
});
```

- [x] **Step 2: Run it to verify RED**

Run: `bun test tests/config.test.ts`
Expected: FAIL — `Cannot find module '../extensions/confluence/config.ts'`.

- [x] **Step 3: Implement `config.ts` and update imports**

`resolveConfig`: `baseUrl = env.CONFLUENCE_URL?.trim() || parsed?.CONFLUENCE_URL`; то же для token; `readOnlyRaw = env.CONFLUENCE_READONLY?.trim() || parsed?.CONFLUENCE_READONLY`; `readOnly: readOnlyRaw?.trim() === "1"`. Валидация URL через `new URL`: только `http:`/`https:`, без `search`, `hash`, `username`, `password`; хвостовые `/` убрать; ошибки — `CONFLUENCE_URL ...` / `CONFLUENCE_TOKEN ...` без значений. Удалить дублирующий код из `client.ts`; `index.ts` и `tests/client.test.ts` обновить.

- [x] **Step 4: Run checks**

Run: `bun test && node tests/typecheck.mjs`
Expected: PASS (все тесты + typecheck).

- [x] **Step 5: Commit**

```bash
git add extensions/confluence/config.ts extensions/confluence/client.ts extensions/confluence/index.ts tests/config.test.ts tests/client.test.ts
git commit -m "fix(config): honor CONFLUENCE_READONLY from dotenv" -m "The extension can run without env-loader, so a read-only flag in ~/.pi/agent/.env was silently ignored. Extract config resolution and validate the base URL while keeping secrets out of messages." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```

---

### Task 2: Pure format helpers

**Files:**
- Modify: `extensions/confluence/format.ts`
- Modify: `tests/format.test.ts`

**Interfaces:**
- Produces: `restPath(prefix, ...segments)`, `apiPath(...segments)`, `normalizeApiPath(path)`, `normalizeMethod(method)`, `resolveDownloadUrl(base, link)`, `fileNameFromPath(filePath)`, `formatResult(value)`.
- Keeps temporarily: `absoluteUrl` (удаляется в Task 7 после перевода attachments).

- [x] **Step 1: Write failing tests in `tests/format.test.ts`**

```ts
test("restPath encodes each segment and rejects dot segments", () => {
  expect(restPath("/rest/api", "content", "a/b?c")).toBe("/rest/api/content/a%2Fb%3Fc");
  expect(apiPath("content", "1")).toBe("/rest/api/content/1");
  expect(() => restPath("/rest/api", "content", "..")).toThrow();
});

test("normalizeApiPath keeps paths under /rest/api", () => {
  expect(normalizeApiPath("/content/123")).toBe("/rest/api/content/123");
  expect(normalizeApiPath("content/123")).toBe("/rest/api/content/123");
  expect(normalizeApiPath("/rest/api/content/123")).toBe("/rest/api/content/123");
  for (const bad of ["", "https://evil.test/x", "//evil.test/x", "/rest/api/../admin", "/rest/api/%2e%2e/admin", "/rest/experimental/content/1", "/content?x=1", "/content#x", "/content\\.."]) {
    expect(() => normalizeApiPath(bad)).toThrow();
  }
});

test("resolveDownloadUrl enforces same origin and base path", () => {
  expect(resolveDownloadUrl("https://x.test/confluence", "/download/a.pdf")).toBe("https://x.test/confluence/download/a.pdf");
  expect(resolveDownloadUrl("https://x.test/confluence", "https://x.test/confluence/download/a.pdf")).toBe("https://x.test/confluence/download/a.pdf");
  for (const bad of ["https://evil.test/a", "//evil.test/a", "https://x.test/other-app/a", "https://u:p@x.test/confluence/a", "file:///tmp/a", "https://x.test/confluence/../admin"]) {
    expect(() => resolveDownloadUrl("https://x.test/confluence", bad)).toThrow();
  }
});

test("normalizeMethod, fileNameFromPath and formatResult", () => {
  expect(normalizeMethod(" get ")).toBe("GET");
  expect(() => normalizeMethod("BAD METHOD")).toThrow();
  expect(fileNameFromPath("/tmp/a.txt")).toBe("a.txt");
  expect(fileNameFromPath("C:\\tmp\\a.txt")).toBe("a.txt");
  expect(() => fileNameFromPath("/tmp/")).toThrow();
  expect(formatResult(undefined)).toBe("");
  expect(formatResult("text")).toBe("text");
  expect(formatResult({ ok: true })).toBe(JSON.stringify({ ok: true }, null, 2));
});
```

- [x] **Step 2: Run it to verify RED**

Run: `bun test tests/format.test.ts`
Expected: FAIL — новые экспорты отсутствуют.

- [x] **Step 3: Implement helpers in `format.ts`**

`restPath` хелпер сегмента: отклонять `""`, `.`, `..`; кодировать `encodeURIComponent`. `normalizeApiPath` отклоняет схему/`//`/`\`/`?`/`#`/control chars; префиксует `/rest/api` для относительных и `/content...`; отклоняет прочие `/rest/...`; нормализует через `new URL(candidate, "https://confluence.invalid")`; проверяет итоговый pathname под `/rest/api`; посегментно декодирует и отклоняет `.`/`..`/`/`/`\`; возвращает `url.pathname`. `resolveDownloadUrl` — по дизайну; `fileNameFromPath` отклоняет пустой путь и завершение разделителем; `formatResult` обрабатывает `undefined` и строку.

- [x] **Step 4: Run checks**

Run: `bun test && node tests/typecheck.mjs`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add extensions/confluence/format.ts tests/format.test.ts
git commit -m "feat(format): add safe path, method and download URL helpers" -m "Raw tool paths and attachment ids were concatenated unchecked, and relative download links could point at another origin. Add pure helpers so every caller builds and validates URLs the same way." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```

---

### Task 3: Harden HTTP client

**Files:**
- Modify: `extensions/confluence/client.ts`
- Modify: `tests/client.test.ts`

**Interfaces:**
- Produces: `RequestOptions { query?, body?, signal? }`; `ConfluenceClient.json(method, path, options?)`, `upload(path, files, fields?, options?)`, `download(url, options?)`.

- [x] **Step 1: Add failing tests in `tests/client.test.ts`**

```ts
test("returns undefined for an empty 204 body", async () => {
  const client = createClient(config, { fetch: async () => new Response(null, { status: 204 }) });
  await expect(client.json("DELETE", "/rest/api/content/1")).resolves.toBeUndefined();
});

test("rejects a body on GET/HEAD before fetch", async () => {
  let called = false;
  const client = createClient(config, { fetch: async () => { called = true; return new Response("{}"); } });
  await expect(client.json("GET", "/rest/api/content", { body: {} })).rejects.toThrow(/body/i);
  expect(called).toBe(false);
});

test("normalizes method and maps invalid JSON", async () => {
  const calls: RequestInit[] = [];
  const client = createClient(config, { fetch: async (_u, init) => { calls.push(init ?? {}); return new Response("not-json", { status: 200 }); } });
  await expect(client.json("post", "/rest/api/content")).rejects.toThrow(/invalid JSON/i);
  expect(calls[0].method).toBe("POST");
  expect((calls[0].headers as Record<string, string>)["X-Atlassian-Token"]).toBe("nocheck");
});

test("passes AbortSignal to fetch", async () => {
  const seen: Array<AbortSignal | undefined> = [];
  const client = createClient(config, { fetch: async (_u, init) => { seen.push(init?.signal ?? undefined); return new Response("{}"); } });
  const controller = new AbortController();
  await client.json("GET", "/rest/api/content", { signal: controller.signal });
  expect(seen[0]).toBe(controller.signal);
});

test("download rejects cross-origin and out-of-base URLs without fetching", async () => {
  let called = false;
  const fetch = async () => { called = true; return new Response("x"); };
  const client = createClient(config, { fetch });
  await expect(client.download("https://evil.test/x")).rejects.toThrow(/origin|base/i);
  const scoped = createClient({ ...config, baseUrl: "https://x.test/confluence" }, { fetch });
  await expect(scoped.download("https://x.test/other/x")).rejects.toThrow(/base/i);
  expect(called).toBe(false);
});

test("json rejects paths escaping the configured base path", async () => {
  const client = createClient({ ...config, baseUrl: "https://x.test/confluence" }, { fetch: async () => new Response("{}") });
  await expect(client.json("GET", "/rest/api/../../admin")).rejects.toThrow(/base|path/i);
});
```

- [x] **Step 2: Run it to verify RED**

Run: `bun test tests/client.test.ts`
Expected: FAIL на новых проверках (методы, body, JSON, signal, origin).

- [x] **Step 3: Implement client changes**

В `json`: `normalizeMethod`; запрет `body` для GET/HEAD; `buildUrl`; проверка `assertWithinBase` (origin + pathname под базовым путём `config.baseUrl`); headers как раньше; `signal`; пустой текст → `undefined`; `JSON.parse` в try/catch → `Error("Confluence <METHOD> <path> returned invalid JSON")`. В `upload`: `Accept: application/json`, проверка URL, `signal`, тот же разбор тела. В `download`: `resolveDownloadUrl(config.baseUrl, url)`, `signal`, auth header. Удалить временную логику `absoluteUrl`-подобной проверки из client.

- [x] **Step 4: Run checks**

Run: `bun test && node tests/typecheck.mjs`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add extensions/confluence/client.ts tests/client.test.ts
git commit -m "fix(client): keep requests and downloads inside the Confluence origin" -m "The client sent the PAT to arbitrary absolute download URLs and did not normalise methods or map invalid JSON. Enforce the configured base origin/path for every request and thread AbortSignal through fetch." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```

---

### Task 4: Tool framework, domain split, per-call context, index adapter

**Files:**
- Create: `extensions/confluence/tools/types.ts`
- Create: `extensions/confluence/tools/shared.ts`
- Create: `extensions/confluence/tools/policy.ts`
- Create: `extensions/confluence/tools/read.ts`
- Create: `extensions/confluence/tools/write.ts`
- Create: `extensions/confluence/tools/attachments.ts`
- Create: `extensions/confluence/tools/raw.ts`
- Create: `extensions/confluence/tools/index.ts`
- Delete: `extensions/confluence/tools.ts` (logic moved)
- Modify: `extensions/confluence/index.ts`
- Create: `tests/helpers.ts`
- Modify: `tests/tools.test.ts`
- Modify: `tests/typecheck.mjs` (include `extensions/confluence/**/*.ts`)

**Interfaces:**
- Produces: `ToolDeps { client; readFile(path): Promise<Uint8Array>; writeFile(path, data): Promise<void> }`, `ToolCall { confirm(action): Promise<boolean>; signal?: AbortSignal }`, `ConfluenceTool { ..., run(args, call): Promise<unknown> }`; `assertWritable`, `confirmAction`, `guardedWrite`; `createTools(deps): ConfluenceTool[]`.
- Consumes: всё из Tasks 1–3.

- [x] **Step 1: Write failing helper/tests**

`tests/helpers.ts` создаёт fake client с `json/upload/download`, записывает `calls`/`confirmed`/`reads`/`writes`/`order`, поддерживает опции `readOnly`, `confirm`, `onConfirm`, `onRead`, `files`; `runTool(deps, name, args, call?)` берёт `confirm` из состояния `makeDeps` (переопределяется `call.confirm`) и передаёт `call.signal`. Состояние можно привязать к `deps` через `WeakMap`. Обновить `tests/tools.test.ts`: `makeDeps` больше не содержит `confirm` в `ToolDeps`; вызовы через `runTool`; существующие сценарии (cancel, read-only, absolute URL, version+1, upload, download) остаются зелёными в новом каркасе (download пока без нового подтверждения — это Task 7). Добавить тест `createTools` возвращает 21 уникальное имя.

Run: `bun test tests/tools.test.ts`
Expected: FAIL — старый `tools.ts` не принимает `call`/новые типы.

- [x] **Step 2: Create framework modules**

```ts
// tools/types.ts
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
```

`tools/policy.ts`: `assertWritable` (read-only ошибка), `confirmAction` (отказ → `Cancelled: "<action>".`), `guardedWrite` (assert → confirm → `client.json` с `call.signal`). `tools/shared.ts`: `contentPath(id, ...segments) = apiPath("content", id, ...segments)`, `storageBody`, общие `pagination`/id-схемы, `readOnly`/`destructive` аннотации.

- [x] **Step 3: Move tool definitions into domain modules**

Механически перенести определения из старого `tools.ts` в `read.ts` (8 read), `write.ts` (create/update/revert/delete + comments + labels + watch), `attachments.ts` (upload/download), `raw.ts` (`confluence_api`), сохранив текущую логику и порядок; заменить `run: (args) =>` на `run: (args, call)`; записи перевести на `guardedWrite`/`confirmAction`; `contentPath` использовать только там, где не меняется поведение (кодирование id можно включить в Task 5–8); `tools/index.ts` собирает `[...createReadTools(deps), ...createWriteTools(deps), ...createAttachmentTools(deps), ...createRawTools(deps)]`. Удалить `tools.ts`.

- [x] **Step 4: Refactor `index.ts`**

Убрать `activeContext`; lazy client с `let resolved` и сбросом на `pi.on("session_start", () => { resolved = undefined; })`; `readFile`/`writeFile` из `node:fs/promises`; `execute` создаёт `ToolCall` с `confirm`, замкнутым на `ctx` конкретного вызова (`ctx.hasUI ? ctx.ui.confirm("Confluence", `${action}?`) : false`), и `signal`; успех/ошибка через `formatResult` и единый `details: { result } | { error }`. Обновить `tests/typecheck.mjs`: include `extensions/confluence/**/*.ts`.

- [x] **Step 5: Run checks**

Run: `bun test && node tests/typecheck.mjs`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add extensions/confluence tests
git commit -m "refactor(tools): split tools by domain and bind context per call" -m "Parallel tool calls shared one mutable activeContext, and a 400-line tools file mixed read, write, attachment and raw logic. Pass a per-call ToolCall, extract policy/domain modules and make file I/O async." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```

---

### Task 5: Read tools correctness and tests

**Files:**
- Modify: `extensions/confluence/tools/read.ts`
- Modify: `extensions/confluence/tools/shared.ts`
- Create: `tests/tools.read.test.ts`

**Interfaces:**
- Consumes: `contentPath`, `apiPath`, `restPath`, `pagination`, `ToolCall.signal`.
- Produces: исправленные read-инструменты; `confluence_get_page` возвращает объект страницы в обоих режимах.

- [x] **Step 1: Write failing tests in `tests/tools.read.test.ts`**

```ts
test("get_page encodes id and passes expand/signal", async () => {
  const { deps, calls } = makeDeps({ json: () => ({ id: "1" }) });
  const signal = new AbortController().signal;
  await runTool(deps, "confluence_get_page", { id: "a/b?c", expand: "version" }, { signal });
  expect(calls[0].path).toBe("/rest/api/content/a%2Fb%3Fc");
  expect(calls[0].options.query).toEqual({ expand: "version" });
  expect(calls[0].options.signal).toBe(signal);
});

test("get_page by spaceKey+title unwraps results[0] and throws when empty", async () => {
  const page = { id: "1", title: "T", version: { number: 2 } };
  const ok = makeDeps({ json: () => ({ results: [page] }) });
  await expect(runTool(ok.deps, "confluence_get_page", { spaceKey: "DOC", title: "T" })).resolves.toEqual(page);
  const empty = makeDeps({ json: () => ({ results: [] }) });
  await expect(runTool(empty.deps, "confluence_get_page", { spaceKey: "DOC", title: "T" })).rejects.toThrow(/not found/i);
});

test("read endpoints use encoded content paths and explicit queries", async () => {
  const { deps, calls } = makeDeps({ json: () => ({}) });
  await runTool(deps, "confluence_list_children", { id: "a/b", limit: 10, start: 0 });
  expect(calls[0]).toMatchObject({ method: "GET", path: "/rest/api/content/a%2Fb/child/page", options: { query: { limit: 10, start: 0 } } });
  await runTool(deps, "confluence_list_labels", { id: "1" });
  expect(calls[1].path).toBe("/rest/api/content/1/label");
  await runTool(deps, "confluence_list_versions", { id: "1", limit: 5 });
  expect(calls[2].path).toBe("/rest/experimental/content/1/version");
});
```

- [x] **Step 2: Run it to verify RED**

Run: `bun test tests/tools.read.test.ts`
Expected: FAIL — `get_page` возвращает коллекцию, id не кодируется, сигнал не пробрасывается.

- [x] **Step 3: Implement read fixes**

Явные query-объекты (`{ cql, limit, start, expand }`, `{ limit, start, type }` и т.д.), `contentPath`/`restPath`, `signal: call.signal`; `get_page`: trim id/spaceKey/title, id → `contentPath`, иначе оба обязательны → GET `/rest/api/content` с `{ spaceKey, title, expand }`, вернуть `results[0]` или бросить `Page not found.`. Схемы: `pagination` (`Type.Integer({ minimum: 1 })` для limit, `minimum: 0` для start), id `minLength: 1`.

- [x] **Step 4: Run checks**

Run: `bun test && node tests/typecheck.mjs`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add extensions/confluence/tools/read.ts extensions/confluence/tools/shared.ts tests/tools.read.test.ts
git commit -m "fix(read): encode content ids and return a page by title" -m "get_page promised one page but returned a search collection for spaceKey+title, and raw ids could change the endpoint. Unwrap results, encode segments, build queries explicitly and propagate cancellation." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```

---

### Task 6: Write tools policy, confirmations and annotations

**Files:**
- Modify: `extensions/confluence/tools/write.ts`
- Modify: `extensions/confluence/tools/policy.ts` (при необходимости)
- Create: `tests/tools.write.test.ts`

**Interfaces:**
- Consumes: `assertWritable`, `confirmAction`, `guardedWrite`, `contentPath`.
- Produces: read-only fail-fast до GET; подтверждения с id/title/version; destructive-аннотации для update/revert/delete/update_comment/delete_comment/remove_label.

- [x] **Step 1: Write failing tests in `tests/tools.write.test.ts`**

```ts
test("read-only blocks update_page before any request", async () => {
  const { deps, calls } = makeDeps({ readOnly: true });
  await expect(runTool(deps, "confluence_update_page", { id: "5", body: "<p>x</p>" })).rejects.toThrow(/read-only/i);
  expect(calls).toHaveLength(0);
});

test("update_page confirms with title and sends next version", async () => {
  const { deps, calls, confirmed } = makeDeps({ json: () => ({ title: "T", version: { number: 3 } }) });
  await runTool(deps, "confluence_update_page", { id: "5", body: "<p>new</p>" });
  expect(confirmed[0]).toMatch(/page 5/i);
  expect(confirmed[0]).toContain("T");
  const put = calls.find((c) => c.method === "PUT");
  expect(put.path).toBe("/rest/api/content/5");
  expect(put.options.body.version.number).toBe(4);
});

test("revert_page restores old storage and fails without body", async () => {
  const ok = makeDeps({ json: (m, p, o) => o?.query?.version ? { body: { storage: { value: "<p>old</p>" } } } : { title: "T", version: { number: 3 } } });
  await runTool(ok.deps, "confluence_revert_page", { id: "5", version: 1 });
  expect(ok.calls.find((c) => c.method === "PUT").options.body.body.storage.value).toBe("<p>old</p>");
  const bad = makeDeps({ json: (m, p, o) => o?.query?.version ? {} : { title: "T", version: { number: 3 } } });
  await expect(runTool(bad.deps, "confluence_revert_page", { id: "5", version: 1 })).rejects.toThrow(/storage/i);
});

test("write paths encode ids and vary confirmations by action", async () => {
  const { deps, calls, confirmed } = makeDeps({ json: () => ({}) });
  await runTool(deps, "confluence_remove_label", { id: "1/2", label: "a b" });
  expect(calls[0].path).toBe("/rest/api/content/1%2F2/label/a%20b");
  expect(confirmed[0]).toMatch(/Remove label "a b" from page 1\/2/);
  await runTool(deps, "confluence_watch", { id: "7", watch: false });
  expect(calls[1]).toMatchObject({ method: "DELETE", path: "/rest/api/user/watch/content/7" });
});

test("destructive annotations cover overwriting and deleting tools", () => {
  const bad = ["confluence_update_page", "confluence_revert_page", "confluence_delete_page", "confluence_update_comment", "confluence_delete_comment", "confluence_remove_label"];
  const tools = createTools(makeDeps().deps);
  for (const name of bad) expect(tools.find((t) => t.name === name)?.annotations.destructiveHint).toBe(true);
});
```

- [x] **Step 2: Run it to verify RED**

Run: `bun test tests/tools.write.test.ts`
Expected: FAIL — guard после GET, пустые подтверждения, нет destructive-аннотаций.

- [x] **Step 3: Implement write fixes**

`update_page`: `assertWritable` → GET current (с signal) → `confirmAction(\`Update page ${id} ("${title}") to version ${next}\`)` → PUT `contentPath(id)`. `revert_page`: `assertWritable` → Promise.all текущей/старой версии с signal → проверка `typeof old.body?.storage?.value === "string"` → confirm с версией/новым номером → PUT. `update_comment`: `assertWritable` → GET `version,container` → confirm → PUT. Простые записи — `guardedWrite` с action, включающим id/title/label; пути через `contentPath`/`apiPath`; `watch` GET/POST/DELETE с signal; схемы `version: Type.Integer({ minimum: 1 })`, labels `minItems: 1`, id `minLength: 1`; аннотации `destructive` по списку.

- [x] **Step 4: Run checks**

Run: `bun test && node tests/typecheck.mjs`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add extensions/confluence/tools/write.ts extensions/confluence/tools/policy.ts tests/tools.write.test.ts
git commit -m "fix(write): enforce read-only before reads and name the target in confirmations" -m "update/revert performed GETs in read-only mode and prompts lacked page details, so users could not judge destructive actions. Split write policy and add encoded paths, version checks and accurate annotations." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```

---

### Task 7: Attachments upload/download fixes and tests

**Files:**
- Modify: `extensions/confluence/tools/attachments.ts`
- Modify: `extensions/confluence/format.ts` (удалить `absoluteUrl`)
- Modify: `tests/format.test.ts` (убрать тест `absoluteUrl`)
- Create: `tests/tools.attachments.test.ts`

**Interfaces:**
- Consumes: `fileNameFromPath`, `resolveDownloadUrl`, `contentPath`, `assertWritable`, `confirmAction`, `deps.readFile/writeFile`.
- Produces: upload с подтверждением до чтения файла и поиском по `filename`; download с обязательным подтверждением и safe URL; удалён `absoluteUrl`.

- [x] **Step 1: Write failing tests in `tests/tools.attachments.test.ts`**

```ts
test("upload confirms before reading each file, in order, once per file", async () => {
  const order: string[] = [];
  const { deps, confirmed, calls } = makeDeps({
    json: () => ({ results: [] }),
    files: { "/tmp/a.txt": new Uint8Array([1]), "/tmp/b.txt": new Uint8Array([2]) },
    onConfirm: (a) => order.push(`confirm:${a}`),
    onRead: (p) => order.push(`read:${p}`),
  });
  await runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/a.txt", "/tmp/b.txt"] });
  expect(confirmed).toHaveLength(2);
  expect(order[0]).toBe("confirm:Upload /tmp/a.txt as a.txt to page 1");
  expect(order[1]).toBe("read:/tmp/a.txt");
  expect(order[2]).toBe("confirm:Upload /tmp/b.txt as b.txt to page 1");
  expect(calls.filter((c) => c.upload)).toHaveLength(2);
});

test("upload in read-only mode performs no requests and no reads", async () => {
  const { deps, calls, reads } = makeDeps({ readOnly: true });
  await expect(runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/a.txt"] })).rejects.toThrow(/read-only/i);
  expect(calls).toHaveLength(0);
  expect(reads).toHaveLength(0);
});

test("upload finds an existing attachment by filename beyond the first 200", async () => {
  const { deps, calls } = makeDeps({ json: () => ({ results: [{ id: "att9", title: "a.txt" }] }) });
  await runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/a.txt"] });
  expect(calls[0].options.query).toEqual({ filename: "a.txt", expand: "version" });
  expect(calls.find((c) => c.upload).upload).toBe("/rest/api/content/1/child/attachment/att9/data");
});

test("upload rejects a directory-like path before reading", async () => {
  const { deps, reads } = makeDeps();
  await expect(runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/"] })).rejects.toThrow(/file/i);
  expect(reads).toHaveLength(0);
});

test("download confirms before downloading and writing; cancel writes nothing", async () => {
  const { deps, calls, writes } = makeDeps({ json: () => ({ results: [{ title: "f.pdf", _links: { download: "/download/f.pdf" } }] }), confirm: () => false });
  await expect(runTool(deps, "confluence_download_attachment", { pageId: "1", filename: "f.pdf", outPath: "/tmp/f.pdf" })).rejects.toThrow(/cancel/i);
  expect(calls.filter((c) => c.download)).toHaveLength(0);
  expect(writes).toHaveLength(0);
});

test("download is allowed in read-only mode and rejects an external link", async () => {
  const ok = makeDeps({ readOnly: true, json: () => ({ results: [{ title: "f.pdf", _links: { download: "/download/f.pdf" } }] }) });
  await expect(runTool(ok.deps, "confluence_download_attachment", { pageId: "1", filename: "f.pdf", outPath: "/tmp/f.pdf" })).resolves.toEqual({ outPath: "/tmp/f.pdf", bytes: 3 });
  const evil = makeDeps({ json: () => ({ results: [{ title: "f.pdf", _links: { download: "https://evil.test/f.pdf" } }] }) });
  await expect(runTool(evil.deps, "confluence_download_attachment", { pageId: "1", filename: "f.pdf", outPath: "/tmp/f.pdf" })).rejects.toThrow(/origin|base/i);
  expect(evil.writes).toHaveLength(0);
});

test("download annotation is destructive, not readOnly", () => {
  const t = createTools(makeDeps().deps).find((x) => x.name === "confluence_download_attachment");
  expect(t?.annotations.readOnlyHint).toBeUndefined();
  expect(t?.annotations.destructiveHint).toBe(true);
});
```

- [x] **Step 2: Run it to verify RED**

Run: `bun test tests/tools.attachments.test.ts`
Expected: FAIL — нет подтверждения download, файл читается до confirm, лимит 200, нет same-origin.

- [x] **Step 3: Implement attachment fixes**

Upload: `assertWritable(client, "upload attachment")` до цикла; для каждого файла `fileNameFromPath`, `confirmAction` с полным путём и именем, затем `readFile`, затем GET с `{ filename, expand: "version" }` и поиск по `title`, путь `/data` при наличии; `fields` с `minorEdit` и `comment` только если задан; `client.upload(..., { signal })`. Download: поиск по `attachmentId` или `pageId+filename` с `contentPath` и signal; `resolveDownloadUrl`; `confirmAction` с именем и `outPath`; `client.download(url, { signal })`; `deps.writeFile`; аннотация `destructive`; read-only не проверяется. Удалить `absoluteUrl` из `format.ts` и его тест.

- [x] **Step 4: Run checks**

Run: `bun test && node tests/typecheck.mjs`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add extensions/confluence/tools/attachments.ts extensions/confluence/format.ts tests/format.test.ts tests/tools.attachments.test.ts
git commit -m "fix(attachments): confirm downloads and stop trusting attachment links" -m "Download wrote to any path without consent and accepted cross-origin links with the PAT; upload read files before confirmation and missed same-name attachments beyond 200. Confirm before file I/O, validate the URL origin/path and look attachments up by filename." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```

---

### Task 8: Raw API normalization and tests

**Files:**
- Modify: `extensions/confluence/tools/raw.ts`
- Create: `tests/tools.raw.test.ts`

**Interfaces:**
- Consumes: `normalizeApiPath`, `normalizeMethod`, `isWriteMethod`, `guardedWrite`.
- Produces: `confluence_api` только под `/rest/api`, с валидным методом и без body на GET/HEAD.

- [x] **Step 1: Write failing tests in `tests/tools.raw.test.ts`**

```ts
test("normalizes relative path and method and forwards query/body/signal", async () => {
  const { deps, calls } = makeDeps({ json: () => ({ ok: true }) });
  const signal = new AbortController().signal;
  await runTool(deps, "confluence_api", { method: " get ", path: "content/1", query: { expand: "version" } }, { signal });
  expect(calls[0]).toMatchObject({ method: "GET", path: "/rest/api/content/1", options: { query: { expand: "version" }, signal } });
});

test("rejects absolute, traversal and out-of-api paths", async () => {
  const { deps, calls } = makeDeps();
  for (const path of ["https://evil.test/x", "//evil.test/x", "/content/../admin", "/rest/api/%2e%2e/admin", "/rest/experimental/content/1", "/content?x=1", "/content#x", "/content\\.."]) {
    await expect(runTool(deps, "confluence_api", { method: "GET", path })).rejects.toThrow();
  }
  expect(calls).toHaveLength(0);
});

test("rejects body on GET/HEAD and invalid methods before fetch", async () => {
  const { deps, calls } = makeDeps();
  await expect(runTool(deps, "confluence_api", { method: "GET", path: "/content", body: {} })).rejects.toThrow(/body/i);
  await expect(runTool(deps, "confluence_api", { method: "BAD METHOD", path: "/content" })).rejects.toThrow(/method/i);
  expect(calls).toHaveLength(0);
});

test("write API passes the write gate with method and path in confirmation", async () => {
  const { deps, calls, confirmed } = makeDeps({ confirm: () => false });
  await expect(runTool(deps, "confluence_api", { method: "post", path: "/content", body: { title: "T" } })).rejects.toThrow(/cancel/i);
  expect(calls).toHaveLength(0);
  expect(confirmed[0]).toMatch(/POST \/rest\/api\/content/);
  const ro = makeDeps({ readOnly: true });
  await expect(runTool(ro.deps, "confluence_api", { method: "POST", path: "/content" })).rejects.toThrow(/read-only/i);
});
```

- [x] **Step 2: Run it to verify RED**

Run: `bun test tests/tools.raw.test.ts`
Expected: FAIL — raw API пропускает traversal/experimental, не проверяет body/метод.

- [x] **Step 3: Implement raw fixes**

`const path = normalizeApiPath(args.path); const method = normalizeMethod(args.method);` запрет `body` для `GET`/`HEAD`; если `isWriteMethod(method)` → `guardedWrite(client, call, \`API ${method} ${path}\`, method, path, { query: args.query, body: args.body })`; иначе `client.json(method, path, { query: args.query, body: args.body, signal: call.signal })`. Схема: `method`/`path` с `minLength: 1`.

- [x] **Step 4: Run checks**

Run: `bun test && node tests/typecheck.mjs`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add extensions/confluence/tools/raw.ts tests/tools.raw.test.ts
git commit -m "fix(raw-api): constrain paths to /rest/api and validate methods" -m "The escape hatch accepted path traversal, /rest/experimental and GET bodies, bypassing the documented contract. Normalise and validate paths/methods before any request or write confirmation." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```

---

### Task 9: Packaging, documentation and final verification

**Files:**
- Modify: `package.json`, `bun.lock`
- Modify: `README.md`, `docs/design.md`, `docs/plan.md`
- Create: `CHANGELOG.md`
- Modify: `tests/typecheck.mjs` (cleanup temp dir, if not already done)

**Interfaces:**
- Produces: `bun run check`; `peerDependencies: {"typebox": "*"}`; актуальную документацию; CHANGELOG 0.2.0.

- [x] **Step 1: Update `package.json` and lockfile**

Добавить `"check": "bun test && node tests/typecheck.mjs"`, `"peerDependencies": { "typebox": "*" }`, devDependency `"typebox": "1.3.27"` (как в Pi 1.10.0), версию `0.2.0`; выполнить `bun install` для обновления `bun.lock`. Проверить, что `node tests/typecheck.mjs` использует typebox 1.3.27.

- [x] **Step 2: Update README and design docs**

README: установка уже `git:github.com/mucklorna/pi-confluence-rest`; пример URL нейтральный; в Safety отразить подтверждение скачивания, семантику `CONFLUENCE_READONLY` (не блокирует download), ограничение raw API `/rest/api`, отсутствие UI → отказ; в Tools/Примечания — `get_page` возвращает одну страницу/ошибку; Develop — `bun run check`. `docs/design.md`: новая структура `config/format/client/tools/*`, безопасность, поведение, тестирование. В `docs/plan.md` добавить в начало пометку «Исторический план реализации v0.1».

- [x] **Step 3: Add `CHANGELOG.md`**

Keep a Changelog, `## [0.2.0] - 2026-12-16`: Security (same-origin download, raw API path, readOnly from dotenv, download confirmation), Changed (get_page single page, raw API `/rest/api` only, per-call context, async I/O, signal, typebox peer), Fixed (undefined result, path encoding, attachment lookup by filename, upload ordering), Metadata (author/repository mucklorna).

- [x] **Step 4: Final verification**

Run: `bun run check`
Expected: all tests + typecheck PASS.
Run: `grep -rniE '<прежние-идентификаторы>' --exclude-dir=.git --exclude-dir=node_modules .` (подставить список из исходной задачи, не сохраняя его в репозитории)
Expected: no matches.

- [x] **Step 5: Commit**

```bash
git add package.json bun.lock README.md docs CHANGELOG.md tests/typecheck.mjs
git commit -m "docs: document 0.2.0 safety and packaging changes" -m "Update the install/security contract after the refactor, add the changelog and align the typebox manifest with Pi's host-provided package rules." -m "Co-Authored-By: Pi <noreply@pi.dev>"
```
