# pi-confluence — дизайн

## Замысел

pi-расширение для self-hosted Confluence Data Center поверх REST API. Набор
типизированных тулов покрывает частые задачи (поиск, чтение, страницы,
комментарии, метки, версии, вложения, watchers), а `confluence_api` даёт доступ
ко всем эндпоинтам REST под `/rest/api` — полное покрытие без тула на каждую
ручку.

## Тулы

### Чтение
- `confluence_search` — CQL-поиск: `{ cql, limit?, start?, expand? }`
- `confluence_get_page` — `{ id?, spaceKey?, title?, expand? }` (id или spaceKey+title;
  возвращает одну страницу, при пустом результате бросает `Page not found.`)
- `confluence_list_spaces` — `{ limit?, start?, type? }`
- `confluence_list_children` — `{ id, limit?, start? }`
- `confluence_list_comments` — `{ id, limit?, start? }`
- `confluence_list_attachments` — `{ id, limit?, start? }`
- `confluence_list_labels` — `{ id }`
- `confluence_list_versions` — `{ id, limit?, start? }` (experimental API)

### Запись
- `confluence_create_page` — `{ spaceKey, title, body, parentId? }`
- `confluence_update_page` — `{ id, title?, body }` (инкремент `version.number` внутри)
- `confluence_revert_page` — `{ id, version }` (тело старой версии → новая версия)
- `confluence_delete_page` — `{ id }`
- `confluence_add_comment` — `{ pageId, body }`
- `confluence_update_comment` — `{ id, body }`
- `confluence_delete_comment` — `{ id }`
- `confluence_add_label` — `{ id, labels: string[] }` (непустой массив)
- `confluence_remove_label` — `{ id, label }`
- `confluence_watch` — `{ id, watch? }` (без `watch` — вернуть статус)

### Вложения
- `confluence_upload_attachment` — `{ pageId, filePaths: string[], comment?, minorEdit? }`
  (один или несколько файлов; существующее вложение ищется по `filename`,
  файл с тем же именем становится новой версией)
- `confluence_download_attachment` — `{ pageId?, attachmentId?, filename?, outPath }`
  (подтверждение перед скачиванием/записью, аннотация `destructiveHint`)

### Полное покрытие
- `confluence_api` — `{ method, path, query?, body? }` → сырой JSON. `path`
  относительно `/rest/api`; метод нормализуется, `body` на GET/HEAD запрещён.

## Конфиг

- `CONFLUENCE_URL`, `CONFLUENCE_TOKEN`, `CONFLUENCE_READONLY` — из окружения
  (их ставит env-loader); если чего-то нет — расширение читает
  `~/.pi/agent/.env` само (включая `CONFLUENCE_READONLY`). Env важнее файла,
  пустые значения — fallback.
- `CONFLUENCE_URL` валидируется как `http(s)` без query/hash/userinfo; хвостовые
  `/` убираются; контекстный путь поддерживается.
- `CONFLUENCE_READONLY=1` — запрет изменений в Confluence.

## Безопасность

- Любая запись в Confluence (`POST`/`PUT`/`DELETE`, включая write-тулы и
  `confluence_api`) проходит через проверку read-only и `ctx.ui.confirm`.
- Если UI нет (print-режим) — записи и скачивания **отклоняются**.
- `CONFLUENCE_READONLY=1` блокирует изменения Confluence, включая raw API, но
  не локальное скачивание (оно всё равно требует подтверждения).
- Скачивание пишет на диск только после подтверждения.
- Токен отправляется только на origin и базовый путь `CONFLUENCE_URL`; ссылки
  `_links.download` проверяются на тот же origin/базовый путь.
- Пути типизированных тулов кодируют сегменты; `confluence_api` нормализует путь
  и не выходит из `/rest/api`.
- Аннотации `readOnlyHint` / `destructiveHint` на тулах; download — destructive,
  не read-only.
- Токен не логируется; сообщения об ошибках — без значений env.
- Ошибки: HTTP-статус + текст; 401 → «токен», 403 → «нет доступа».

## Известные ограничения (нет REST / недоступно)

- **Real-time: presence, websockets** — публичного REST нет.
- **Уведомления** — API отправки нет.
- **Шаблоны** — `/rest/api/template` на целевом инстансе отдаёт 404.
- **Перемещение страниц** — эндпоинта нет (`/move`, `/experimental/.../move` → 404).
- **Список «кто следит»** — только «следишь ли ты» (`/user/watch/content/{id}`).
- **Вложения**: загрузка целиком в память (нет chunked/resumable).
- **Confluence Cloud** — не поддерживается (другой API/авторизация).
- **OAuth/refresh** — только статичный PAT.
- **Авторинг**: модель пишет storage-формат сама; сложные макросы могут не собраться.

## Структура

```
package.json  README.md  CHANGELOG.md  SECURITY.md  LICENSE
.github/workflows/ci.yml
docs/
  design.md  plan.md
  reviews/2026-12-16-expert-review.md
  superpowers/specs/2026-12-16-deep-refactoring-design.md
  superpowers/plans/2026-12-16-deep-refactoring.md
extensions/confluence/
  index.ts          # фабрика Pi: lazy client, per-call context, result/error adapter
  config.ts         # resolveConfig/parseDotenv: env + ~/.pi/agent/.env
  client.ts         # ConfluenceClient: JSON, multipart, download; origin/path checks
  format.ts         # чистые хелперы: URL, пути, методы, версии, result
  tools/
    types.ts        # ToolDeps, ToolCall, ConfluenceTool
    shared.ts       # общие схемы, contentPath, storageBody, аннотации
    policy.ts       # assertWritable / confirmAction / guardedWrite
    read.ts         # 8 read-инструментов
    write.ts        # страницы, комментарии, метки, watch
    attachments.ts  # upload/download
    raw.ts          # confluence_api
    index.ts        # createTools: композиция доменов
tests/
  helpers.ts  index.test.ts  config.test.ts  format.test.ts  client.test.ts
  tools.test.ts  tools.read.test.ts  tools.write.test.ts
  tools.attachments.test.ts  tools.raw.test.ts
  typecheck.mjs
```

Зависимости идут в одну сторону: `index.ts → tools/* → client.ts/config.ts → format.ts`.
Инструменты не знают о `ExtensionAPI`/`ctx`, `format.ts` — о сети и файлах.

## Проверка

- Юнит-тесты: `config` (env/dotenv, read-only, URL), `format` (URL/query, кодирование
  путей, нормализация raw API, same-origin download, методы, result), `client`
  (заголовки, XSRF, 204/JSON, signal, origin/path checks), инструменты по доменам
  (пути, query, подтверждения, read-only, версии, вложения, raw API), адаптер
  `index.ts` (регистрация, форматирование результата/ошибки, UI-confirm, fs-адаптеры,
  сброс конфига на `session_start`).
- `tsc` через `tests/typecheck.mjs` (локальный `@earendil-works/pi-coding-agent`
  devDependency или установленный Pi).
- Покрытие: `bun run coverage` (100% строк по исходникам расширения на 0.2.0).
- End-to-end на `https://confluence.example.com`: чтение (search/get/list/versions/labels) —
  точно; запись и загрузка — на тестовой странице, с разрешения пользователя.
