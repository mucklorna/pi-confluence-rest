# Экспертный анализ `pi-confluence`

- **Дата:** 2026-12-16
- **Предмет:** рабочее дерево `pi-confluence` (4 файла расширения, 18 тестов, зелёные
  `bun test` и `node tests/typecheck.mjs`; коммитов в истории пока нет).
- **Метод:** Spec → Plan → TDD.
- **Экспертные роли:** Security, Confluence REST/Data Center, Pi Extension Platform,
  Architecture & Reliability, Testing/QA, Docs/Packaging/DX.
- **Ограничение:** инструмент субагентов (`pi-subagents`) в окружении не установлен,
  поэтому экспертные роли отработаны в текущей сессии. Внешняя сверка API — по
  документации Atlassian Server Confluence REST через Context7 и по локальной
  документации Pi 1.10.0 (`docs/extensions.md`, `docs/packages.md`, типы `dist/**/*.d.ts`).

## Резюме

Код компактный и в целом аккуратный: чистые хелперы отделены от HTTP-клиента,
`fetch` внедряется в тестах, запись проходит через единый `guard`, токен не логируется.
Но перед расширением функциональности нужен глубокий рефакторинг: есть **4 критических**
проблемы безопасности/целостности, **6 высоких** архитектурных и контрактных дефектов и
**10 средних** улучшений.

Приоритет 1 — закрыть утечку токена при скачивании, обход `/rest/api`, обход
`CONFLUENCE_READONLY` из `.env` и запись на диск без подтверждения.

## Критические находки

### C1. Токен уходит на произвольный внешний URL при скачивании вложения

- **Где:** `extensions/confluence/client.ts:201-203`, `extensions/confluence/tools.ts:372`.
- **Что:** `client.download(url)` принимает любой абсолютный `http(s)` URL и отправляет
  туда `Authorization: Bearer <token>`. `_links.download` приходит из ответа Confluence
  и передаётся в `download` без проверки origin.
- **Риск:** подменённый/скомпрометированный ответ или SSRF-подобный сценарий отдаёт PAT
  стороннему хосту.
- **Рекомендация:** резолвить ссылку через `resolveDownloadUrl(base, link)`: только
  `http(s)`, только тот же origin, только путь под базовым путём `CONFLUENCE_URL`;
  отклонять protocol-relative (`//host`), userinfo, `..` за пределы базы. Дублировать
  проверку внутри `client.download` (defense in depth) и в `send`.

### C2. `confluence_download_attachment` пишет на диск без подтверждения и врёт аннотацией

- **Где:** `extensions/confluence/tools.ts:353-375`, `docs/design.md:54`.
- **Что:** дизайн требует подтверждение для записи на диск, но `download` вызывает
  `writeFile` напрямую. Аннотация `readOnlyHint: true` означает «не меняет окружение»,
  хотя инструмент перезаписывает произвольный `outPath`.
- **Риск:** модель может перезаписать локальный файл без согласия пользователя;
  permission-расширения, доверяющие `readOnlyHint`, пропустят вызов.
- **Рекомендация:** подтверждать `Download <name> to <outPath>` перед скачиванием/записью;
  убрать `readOnlyHint`, поставить `destructiveHint: true`; подтверждение обязательно
  и в read-only режиме (read-only запрещает изменения в Confluence, а не локальную
  загрузку).

### C3. `confluence_api` выходит за пределы `/rest/api`

- **Где:** `extensions/confluence/tools.ts:391-392`.
- **Что:** отклоняются только строки, начинающиеся с `http(s)://`. Пути вида
  `/content/../../admin`, `/rest/api/../...`, `/rest/experimental/...`,
  `/content/%2e%2e/...`, `?query` или `\` проходят в `buildUrl`.
- **Риск:** обход контракта «path относительно `/rest/api`», доступ к неожиданным
  эндпоинтам, неоднозначная сборка URL, потенциальный path traversal на прокси/сервере.
- **Рекомендация:** `normalizeApiPath(path)`: запрет схемы/protocol-relative/`\`/`?`/`#`/
  control chars; нормализация через `URL`; проверка, что итоговый путь под `/rest/api`;
  запрет декодированных сегментов `.`/`..`, `/`, `\`; возврат нормализованного пути.
  Для `/rest/experimental` оставить отдельный типизированный инструмент
  `confluence_list_versions`, а raw API ограничить `/rest/api`.

### C4. `CONFLUENCE_READONLY=1` из `~/.pi/agent/.env` игнорируется

- **Где:** `extensions/confluence/client.ts:66-80`.
- **Что:** из dotenv-файла читаются только `CONFLUENCE_URL` и `CONFLUENCE_TOKEN`;
  `readOnly` берётся только из `process.env`. При работе без env-loader пользователь
  ставит `CONFLUENCE_READONLY=1` в `.env`, а расширение считает режим выключенным.
- **Риск:** предохранитель «только чтение» молча не работает.
- **Рекомендация:** читать `CONFLUENCE_READONLY` и из env, и из dotenv с тем же
  приоритетом (env важнее, пустое значение — fallback); `trim() === "1"`; тест.

## Высокие находки

### H1. Гонка и устаревший контекст через общий `activeContext`

- **Где:** `extensions/confluence/index.ts:30-51`.
- **Что:** Pi по умолчанию выполняет вызовы инструментов из одного сообщения
  параллельно. Все вызовы пишут `ctx` в один модульный `activeContext`, а `confirm`
  читает его в момент подтверждения. Возможна перекрёстная привязка UI-контекста;
  ссылка на последний контекст остаётся в памяти.
- **Рекомендация:** убрать `activeContext`; передавать в `tool.run(params, call)`
  контекст конкретного вызова `{ confirm, signal }`, где `confirm` замкнут на `ctx`
  этого вызова.

### H2. Пустой ответ (204 / DELETE) ломает формат результата инструмента

- **Где:** `extensions/confluence/index.ts:55-61`, `client.ts:172-173`.
- **Что:** на пустом теле `client.json` возвращает `undefined`; `JSON.stringify(undefined)`
  возвращает `undefined`, и в `content[].text` попадает `undefined` вместо строки.
  Успех кладёт `details: { result }`, ошибка — `details: {}` (разная форма).
- **Рекомендация:** чистый `formatResult(value)`: `undefined → ""`, строка как есть,
  остальное — `JSON.stringify(value, null, 2)`; единая форма `details`:
  `{ result }` / `{ error }`. Тест на `formatResult(undefined)` и вызовы DELETE/watch.

### H3. Порядок проверок записи нарушен в update/revert/upload

- **Где:** `extensions/confluence/tools.ts:187-198`, `206-220`, `318-339`.
- **Что:** update/revert делают GET до `readOnly`-проверки; upload делает GET списка
  вложений, читает файл с диска и только потом вызывает `guard`. В read-only или при
  отказе пользователя выполняются лишние запросы/чтение файла; `guard` дублируется
  с `write`.
- **Рекомендация:** разделить политику: `assertWritable(client, action)` (fail-fast
  до любых запросов/чтения файла), `confirmAction(call, action)`, `guardedWrite(...)`
  для простых записей. В update/revert: `assertWritable` → GET → подтверждение с
  id/title/версией → PUT. В upload: `assertWritable` до цикла, подтверждение и чтение
  файла — до сетевых вызовов по каждому файлу.

### H4. ID вставляются в путь без кодирования

- **Где:** `extensions/confluence/tools.ts:65-67`, `98`, `124-155`, `189`, `209`,
  `213`, `300-302`, `321`, `335-336`, `359`, `366`.
- **Что:** `args.id`, `pageId`, `attachmentId` интерполируются в path как есть.
  Значение с `/`, `?`, `..` меняет целевой endpoint/query.
- **Рекомендация:** pure-хелпер `restPath(prefix, ...segments)` / `apiPath(...segments)`
  и `contentPath(id, ...segments)`: каждый сегмент кодируется `encodeURIComponent`,
  сегменты `.`/`..` отклоняются/экранируются; все типизированные инструменты строят
  путь только через него. Плюс проверка «итоговый URL внутри базы» в клиенте.

### H5. Поиск существующего вложения ограничен первыми 200

- **Где:** `extensions/confluence/tools.ts:319-324`.
- **Что:** список вложений страницы запрашивается с `limit: 200`; при большем числе
  вложений существующее с тем же именем не находится, и upload идёт не в `/data`.
- **Рекомендация:** для каждого файла запрашивать
  `GET /rest/api/content/{pageId}/child/attachment?filename=<name>` (поддерживается
  Confluence REST, задокументировано) и искать точное совпадение `title`; либо
  пагинировать. Первый вариант проще и не зависит от лимита.

### H6. `confluence_get_page` по `spaceKey + title` возвращает коллекцию, а не страницу

- **Где:** `extensions/confluence/tools.ts:86-101`, `README.md:42`.
- **Что:** по `id` инструмент возвращает объект страницы, по `spaceKey + title` —
  ответ `/rest/api/content` вида `{ results: [...] }`, хотя описание/README обещают
  страницу с телом и версией.
- **Рекомендация:** разворачивать `results[0]`; при пустом результате бросать
  `Page not found.`; покрыть тестами оба режима. Это осознанное изменение поведения
  (зафиксировано в дизайне и CHANGELOG).

## Средние находки

### M1. Raw API не валидирует метод, тело и query в path

- **Где:** `extensions/confluence/tools.ts:380-397`, `client.ts:154-167`.
- **Что:** метод не нормализуется/не валидируется; `body` на GET/HEAD приводит к
  `TypeError` от `fetch`; `path` с `?` конфликтует с `query`.
- **Рекомендация:** `normalizeMethod` (trim + uppercase + допустимые токены), запрет
  `body` для GET/HEAD, запрет `?`/`#` в `path`, тесты.

### M2. Ошибки JSON и сети не маппятся

- **Где:** `extensions/confluence/client.ts:172-173`, `197-198`.
- **Что:** невалидный JSON даёт сырой `SyntaxError`; сетевые ошибки `fetch` не содержат
  method/path; 204 обрабатывается только за счёт пустой строки.
- **Рекомендация:** обернуть `JSON.parse` в ошибку с method/path (без утечки тела),
  явно возвращать `undefined` для пустого тела, сохранить текущий `ConfluenceError`.

### M3. Конфиг не проверяет базовый URL

- **Где:** `extensions/confluence/client.ts:75-80`.
- **Что:** принимается любой непустой `CONFLUENCE_URL`, включая `ftp:`, URL с query/hash,
  с учётными данными; проверяется только хвостовой `/`.
- **Рекомендация:** валидировать `http(s)`, запрещать query/hash/userinfo, нормализовать
  хвостовые слэши; сообщения об ошибках не должны содержать токен.

### M4. Синхронный файловый ввод-вывод и чтение файла до подтверждения

- **Где:** `extensions/confluence/index.ts:39-40`, `tools.ts:328`.
- **Что:** `readFileSync`/`writeFileSync` блокируют event loop Pi на больших вложениях;
  файл читается в память до `guard`.
- **Рекомендация:** `node:fs/promises` в `index.ts`; `ToolDeps.readFile/writeFile`
  асинхронные. Ограничение «вложение целиком в памяти» остаётся документированным.

### M5. `AbortSignal` игнорируется

- **Где:** `extensions/confluence/index.ts:50-53`.
- **Что:** сигнал отмены инструмента не доходит до `fetch`; долгие upload/download
  нельзя отменить.
- **Рекомендация:** добавить `signal?: AbortSignal` в `RequestOptions`/`upload`/`download`
  и прокидывать из `ToolCall` конкретного вызова.

### M6. Подсказки подтверждения не называют объект

- **Где:** `extensions/confluence/tools.ts:47-52`, `index.ts:37`.
- **Что:** пользователь видит `delete page?` без id/title/path; для upload — только
  basename, для download подтверждения нет.
- **Рекомендация:** действия вида `Delete page 123 (move to trash)`,
  `Update page 123 ("Title") to version 4`, `Upload /tmp/a.txt as a.txt to page 1`,
  `Download f.pdf to /tmp/f.pdf`; для update/revert использовать уже полученные title/version.

### M7. `typebox` не объявлен как host-provided peer dependency

- **Где:** `package.json:33-35`.
- **Что:** по документации Pi (`docs/packages.md`) host-provided пакеты, включая
  `typebox`, объявляются в `peerDependencies: {"typebox": "*"}`; сейчас только
  `devDependencies: "^1.4.8"`. Pi 1.10.0 поставляет `typebox` 1.3.27 — версии
  typecheck/runtime расходятся.
- **Рекомендация:** добавить `peerDependencies: { "typebox": "*" }`, закрепить
  devDependency на версии хоста (`1.3.27`) или синхронизировать с Pi; обновить `bun.lock`.

### M8. Внутренние адреса и устаревшие документы

- **Где:** `README.md`, `docs/design.md`, `docs/plan.md`, `package.json`, `LICENSE`.
- **Что:** замены прежних внутренних идентификаторов автора/организации/домена выполнены; но `docs/plan.md` — старый
  план с неотмеченными шагами, `docs/design.md` частично расходится с кодом
  (скачивание без подтверждения), нет CHANGELOG, README не описывает нюансы read-only
  для скачивания и возврат одной страницы `get_page`.
- **Рекомендация:** обновить README/design, пометить старый plan историческим или
  архивировать, добавить CHANGELOG (Keep a Changelog), `scripts.check`.

### M9. Схемы параметров слишком свободные

- **Где:** `extensions/confluence/tools.ts` (все `Type.Object`).
- **Что:** `limit`/`start`/`version` — любые `Number` (включая отрицательные и дробные);
  пустые строки id; пустой массив labels; дополнительные свойства объекта не запрещены
  и могут попасть в query (search/list передают `args` целиком).
- **Рекомендация:** `Type.Integer({ minimum: ... })`, `minLength: 1`, `minItems: 1`,
  явная сборка query-объектов (не передавать `args` целиком), при необходимости
  `additionalProperties: false`.

### M10. Покрытие тестами узкое

- **Где:** `tests/*.test.ts` (18 тестов).
- **Что:** не покрыты почти все list/comment/label/watch/delete-инструменты,
  `get_page` по title, raw API (кроме absolute URL), подтверждение download,
  readOnly из `.env`, кодирование id, ошибки JSON, сигнал отмены, аннотации.
- **Рекомендация:** разбить тесты по доменам (`tools.read/write/attachments/raw`),
  общий `tests/helpers.ts` с fake client/deps, проверять пути/query/body/порядок
  подтверждений и отказов.

## Низкие находки

- **L1.** `fileNameFromPath` через `split(/[\\/]/).pop()` принимает путь с хвостовым
  слэшем за пустое имя; нужен явный отказ `File path must point to a file`.
- **L2.** `confluence_upload_attachment` всегда шлёт `comment: ""` и `minorEdit: true`;
  лучше отправлять `comment` только если он задан, а `minorEdit` — как выбрано.
- **L3.** `confluence_api` query типизирован только строками, хотя `buildUrl` умеет
  числа/булевы; можно оставить строки (JSON-схема проще) и задокументировать.
- **L4.** `parseDotenv` не снимает BOM; можно добавить одну строку.
- **L5.** `tests/typecheck.mjs` включает только `extensions/confluence/*.ts`; после
  появления `tools/*.ts` нужно `**/*.ts`, иначе новые файлы не проверяются.
- **L6.** Временная директория typecheck не удаляется; не критично, но легко почистить.
- **L7.** `confluence_add_label` принимает пустой массив и шлёт пустой POST.

## Что уже хорошо

- Чистые функции в `format.ts`, внедряемый `fetch` в `client.ts`, разделение
  `tools.ts` и `index.ts`.
- Единый `guard` для записей в исходном коде, `X-Atlassian-Token: nocheck` для
  write и multipart, `Authorization: Bearer` без логирования токена.
- Понятные сообщения `ConfluenceError` с подсказками для 401/403.
- Аккуратные тесты на конфиг, URL, версии, write gate и вложения; оба чека зелёные.

## Консенсус экспертов и порядок работ

1. **Безопасность сначала:** C1 (same-origin download), C3 (raw path), C4 (readOnly
   из dotenv), C2 (подтверждение download), H4 (кодирование id).
2. **Каркас:** H1 (per-call context), H3 (порядок guard), H2 (formatResult), M4/M5
   (async I/O и signal), M7 (manifest).
3. **Контракты инструментов:** H5 (вложения), H6 (get_page), M1/M2/M3/M6/M9.
4. **Тесты и документация:** M10, M8, CHANGELOG, финальная проверка.

Детальный дизайн — в `docs/superpowers/specs/2026-12-16-deep-refactoring-design.md`,
пошаговый план — в `docs/superpowers/plans/2026-12-16-deep-refactoring.md`.
