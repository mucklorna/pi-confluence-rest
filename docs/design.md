# pi-confluence — дизайн

## Замысел

pi-расширение для self-hosted Confluence Data Center поверх REST API. Набор
типизированных тулов покрывает частые задачи (поиск, чтение, страницы,
комментарии, метки, версии, вложения, watchers), а `confluence_api` даёт доступ
ко **всем** эндпоинтам REST — полное покрытие без тула на каждую ручку.

## Тулы

### Чтение
- `confluence_search` — CQL-поиск: `{ cql, limit?, start?, expand? }`
- `confluence_get_page` — `{ id?, spaceKey?, title?, expand? }` (id или spaceKey+title)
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
- `confluence_add_label` — `{ id, labels: string[] }`
- `confluence_remove_label` — `{ id, label }`
- `confluence_watch` — `{ id, watch? }` (без `watch` — вернуть статус)

### Вложения
- `confluence_upload_attachment` — `{ pageId, filePaths: string[], comment?, minorEdit? }`
  (один или несколько файлов; файл с тем же именем становится новой версией)
- `confluence_download_attachment` — `{ pageId?, attachmentId?, filename?, outPath }`

### Полное покрытие
- `confluence_api` — `{ method, path, query?, body? }` → сырой JSON. `path`
  относительно `/rest/api`. Покрывает 100% REST-эндпоинтов.

## Конфиг

- `CONFLUENCE_URL` и `CONFLUENCE_TOKEN` — из окружения (их ставит env-loader);
  если их нет — расширение читает `~/.pi/agent/.env` само.
- `CONFLUENCE_READONLY=1` — запрет любых записей.

## Безопасность

- Любая запись (`POST`/`PUT`/`DELETE`, включая write-тулы и `confluence_api`)
  проходит через `ctx.ui.confirm`.
- Если UI нет (print-режим) — записи **отклоняются** (безопасный дефолт).
- Скачивание пишет на диск — тоже подтверждение.
- Аннотации `readOnlyHint` / `destructiveHint` на тулах.
- Токен не логируется; сообщения об ошибках — без значений.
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
package.json  README.md  LICENSE  .gitignore  .gitattributes
docs/design.md  docs/plan.md
extensions/confluence/
  index.ts     # фабрика: конфиг, регистрация тулов, обвязка
  client.ts    # ConfluenceClient: JSON, multipart, бинарное скачивание; резолв конфига
  format.ts    # чистые хелперы: URL, маппинг, инкремент версии, классификация write
  tools.ts     # определения тулов (параметры + execute)
tests/
  client.test.ts  format.test.ts  tools.test.ts
  typecheck.mjs
```

## Проверка

- Юнит-тесты: `format` (URL/query, инкремент версии, классификация метод↔write),
  `client` (резолв конфига, фолбэк на `.env`, заголовки, multipart) с внедряемым `fetch`.
- `tsc` через `tests/typecheck.mjs`.
- End-to-end на `https://confluence.example.com`: чтение (search/get/list/versions/labels) —
  точно; запись и загрузка — на тестовой странице, с разрешения пользователя.
