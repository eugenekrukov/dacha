# Деплой и доступ к VPS

Прод: `dacha.studio1008.com` (Hetzner, `78.47.58.211`). На сервере:
- `dacha-api` (Fastify, порт 3002, pm2) — backend, каталог `/var/www/dacha-api` (клон репо, read-only зеркало `origin/main`).
- Лендинг — статика в `/var/www/dacha-landing` (**отдельный каталог**, деплоем `dacha-api` НЕ обновляется).
- Веб-версия (SPA) — статика в `/var/www/dacha-web`, nginx `location /app/`.
- nginx-конфиг сайта: `/etc/nginx/sites-available/dacha` (HTTPS через Certbot).

---



> 🔔 **RuStore Push переключён на новый проект 2026-09-15.** Старый проект (`HG8uxj8n…`) был привязан к
> SHA-256 debug-ключа — релизные APK из RuStore не получали токен (`Timed out waiting for 180000 ms`).
> Новый проект «Календарь дачника prod» — ID `dKeO8b93V45KF3S4jWsqrcXWB1lyBKDI`, SHA-256 релизного ключа
> `25:D8:D3:…:DD:4A`, отмечен production. На проде в `backend/.env` заменены `RUSTORE_PUSH_PROJECT_ID` и
> `RUSTORE_PUSH_SERVICE_TOKEN` (бэкап `.env.bak.rustore-push-20260915`); в Android — `build.gradle.kts`
> (с vc17). Debug-сборка rustore push больше не получает (другой ключ подписи) — проверять релизной.

> ⏸ **Автопостинг ВК + Telegram (+ еженедельный промо-пост) на паузе с 2026-09-15** — решение
> стратегии `docs/strategy-2026-09.md` (п. 1.3). На проде в `backend/.env` строки `VK_GROUP_ID`,
> `VK_ACCESS_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNEL_ID` закомментированы префиксом
> `#PAUSED-2026-09-15 ` (значения сохранены, бэкап `.env.bak.autopost-20260915`). Включить обратно —
> только решением владельца: `sed -i 's/^#PAUSED-2026-09-15 //' .env && pm2 restart dacha-api`.
> Скрипт `vk-id-auth.js` без `VK_GROUP_ID` тоже не проверит загрузку фото — это ожидаемо.

## ⚠️ Как подключаться: только через PowerShell

`ssh hetzner` (alias в `~/.ssh/config` → `root@78.47.58.211`, `IdentityFile ~/.ssh/hetzner`) работает
**только из PowerShell-инструмента**, а НЕ из Bash-инструмента.

- Ключ `~/.ssh/hetzner` **зашифрован паролем** и лежит в **службе Windows ssh-agent** (Windows OpenSSH,
  именованный канал). PowerShell использует Windows OpenSSH → ключ берётся из агента автоматически.
- Bash-инструмент (POSIX/MSYS) ищет ключ через `SSH_AUTH_SOCK`; POSIX-агент не запущен, а сам ключ
  расшифровать нечем → `Permission denied (publickey,password)`. Через Bash деплой невозможен.

Проверка доступа:
```powershell
ssh-add -l                 # должен показать ключ "hetzner (ED25519)"
ssh hetzner 'whoami'       # -> root
```

## ⚠️ Кавычки в удалённых командах (PowerShell → ssh)

PowerShell коверкает **двойные** кавычки при передаче нативному `ssh`. Правила:

1. **Удалённую команду обрамляй одинарными кавычками, без внутренних `"`.**
   ```powershell
   ssh hetzner 'cd /var/www/dacha-api && git fetch origin && git merge --ff-only origin/main && pm2 restart dacha-api'
   ```
2. **Не используй `"`, `<`, `>` внутри** — `echo ""`, `grep -o "<title>"` и т.п. ломаются
   («unexpected EOF», «syntax error near `newline`»). Для статусов — без кавычек:
   ```powershell
   ssh hetzner 'curl -s -o /dev/null -w %{http_code} https://dacha.studio1008.com/app/'
   ```
   Для подсчётов — `grep -c /app/` (ASCII-паттерн без кавычек/скобок).
3. **Многострочные скрипты** — передавай через stdin одинарным here-string в `bash -s`:
   ```powershell
   $script = @'
   cp /etc/nginx/sites-available/dacha /etc/nginx/sites-available/dacha.bak.web
   awk '...' file > file
   nginx -t
   '@
   $script | ssh hetzner 'bash -s'
   ```
   ⚠️ PowerShell может добавить **BOM** в начало here-string → первая строка даст
   `set: command not found`. Не полагайся на `set -e` в первой строке (или поставь её не первой).

---

## Backend (dacha-api)

> ✅ **С 2026-09-24 VPS снова на `main`** (выровнено с `origin/main`; прежняя ветка сохранена на сервере
> как `backup/vps-before-main-20260924`). Деплой — **`git fetch origin && git merge --ff-only origin/main`**:
> никогда не создаёт merge-коммит и падает с ошибкой, если серверная копия почему-то разошлась с `main`.
> `landing/sitemap.xml` **больше не в git** (`.gitignore`): его целиком генерируют `generate-spravochnik.js`
> (4 статичные страницы + `/spravochnik/*`) и `generate-blog.js` (`/blog/*`) через `mergeSitemapUrls`.
> На чистой копии — прогнать оба генератора (сначала справочник), иначе в карте не будет всех разделов.

Сначала локально: влить в `main` и запушить (деплой тянет `origin/main`).
```powershell
git checkout main; git merge --ff-only <branch>; git push origin main
```
Затем на VPS:
```powershell
ssh hetzner 'cd /var/www/dacha-api && git fetch origin && git merge --ff-only origin/main && pm2 restart dacha-api'
ssh hetzner 'curl -s localhost:3002/health'        # {"status":"ok",...}
```
- `npm install` — только если менялся `backend/package.json`.
- Миграции (если есть): `ssh hetzner 'sudo -u postgres psql -d dacha_db -f /var/www/dacha-api/backend/src/db/migrations/0XX_*.sql'`
  (+ `ALTER TABLE <t> OWNER TO dacha_user;` если таблица создана под postgres).
  ⚠️ **`npm run migrate` (backend/src/db/migrate.js) не годится** для точечного наката — он
  прогоняет ВСЕ .sql из каталога по порядку и падает на первой же, где `dacha_user` не владелец
  таблицы (например `073_crop_varieties.sql`: «must be owner of table crop_varieties» — старая,
  не связанная с текущей миграцией проблема), не доходя до новой. Если новая миграция — чистый
  DML (INSERT/UPDATE на уже существующих колонках, без ALTER TABLE/CREATE), её можно применить
  точечно из-под `dacha_user`, без sudo: небольшой inline-скрипт с `pg.Pool` на креды `.env` (те
  же, что использует сам бэкенд) и `pool.query(fs.readFileSync('<файл>.sql', 'utf8'))`. Если
  миграция меняет схему (новая таблица/колонка) — sudo-psql остаётся обязательным.
- **Новый батч ВК/Дзен (`docs/vk-content/*.md`)?** — загрузить в очередь, иначе `vkQueueJob`
  тихо простаивает (очередь пуста → публикаций нет, без ошибок в логах):
  `ssh hetzner 'cd /var/www/dacha-api/backend && node scripts/vk-queue.js load ../docs/vk-content/<файл>.md'`
  (детали — раздел «Автопостер ВК» ниже). Проверить: `vk-queue.js list`.
- **Не `git pull`** (создаёт merge-коммит, разводит серверный main с origin).

## Веб-версия (SPA, `/app/`)

Собрать на VPS (Node 20 там есть) и выложить:
```powershell
ssh hetzner 'cd /var/www/dacha-api/web && npm ci && npm run build && mkdir -p /var/www/dacha-web && rm -rf /var/www/dacha-web/* && cp -r dist/* /var/www/dacha-web/'
```
nginx-блок (один раз) — в `/etc/nginx/sites-available/dacha`, **до** catch-all `location / { proxy_pass ... }`:
```nginx
# index.html — no-cache: без этого браузер может неделями не подтягивать новый деплой
# (грабли 2026-09-03 — пользователь не видел свежий CSP-фикс до ручного Ctrl+Shift+R).
# Хэшированные assets/*.js/*.css кэшируются как обычно — их имя меняется на каждой сборке,
# так что этот блок ставится ОДИН РАЗ и больше не трогается.
location = /app/index.html {
    alias /var/www/dacha-web/index.html;
    add_header Cache-Control "no-cache";
}

location /app/ {
    alias /var/www/dacha-web/;
    try_files $uri $uri/ /app/index.html;
}
```
Применить:
```powershell
ssh hetzner 'nginx -t && systemctl reload nginx'
ssh hetzner 'curl -s -o /dev/null -w %{http_code} https://dacha.studio1008.com/app/'   # 200
```
Сборка использует `base: '/app/'` (vite.config.ts при `command==='build'`), ассеты резолвятся в `/app/assets/*`.

## Лендинг (отдельно!)

`/var/www/dacha-landing` не обновляется деплоем `dacha-api`. После правок `landing/*`:
```powershell
ssh hetzner 'cp /var/www/dacha-api/landing/index.html /var/www/dacha-landing/index.html && cp /var/www/dacha-api/landing/return.html /var/www/dacha-landing/return.html'
```
Если правили `offer.html` или `privacy.html` — скопировать и их (команда выше их не трогает), а также
**синхронизировать дублирующий текст в аккордеоне `#legal` внутри `index.html`** — см. `landing/README.md`.

### Шапка/подвал сайта (`landing/_includes/`) — сквозные через nginx SSI

Шапка (меню + кнопка входа) и подвал одинаковые на главной, `/spravochnik/` и `/blog/` — не
запечены в каждую страницу, а подключаются в момент запроса через `<!--#include virtual="/_includes/header.html" -->`
/ `.../footer.html` (nginx `ssi on;`, добавлено 2026-08-17). Страницы (включая уже
сгенерированные `generate-spravochnik.js`/`generate-blog.js`) достаточно один раз выложить —
правка меню/кнопки входа/подвала правит **два файла**, а не тысячи HTML.

После правки `landing/_includes/header.html` или `footer.html`:
```powershell
ssh hetzner 'cp -r /var/www/dacha-api/landing/_includes /var/www/dacha-landing/_includes'
```
Перегенерировать существующие страницы **не нужно** — SSI резолвится при каждом запросе.

nginx-конфиг (`/etc/nginx/sites-available/dacha`) уже содержит `ssi on;` (в `server{}`) и
`location /_includes/ { root /var/www/dacha-landing; internal; }` (внутренний — доступен только
из SSI-подзапроса, не по прямому URL). Ставится один раз, при первом деплое фичи уже сделано.

⚠️ **`cp -r <src>/assets <dst>/assets` при уже существующей `<dst>/assets`** кладёт `<src>/assets`
**внутрь** неё (`<dst>/assets/assets/`), а не поверх файлов — старая версия снаружи остаётся
нетронутой (грабли 2026-08-17, при точечном обновлении `spravochnik/assets/style.css`). Для
обновления одного файла — `cp file file` напрямую; для целой папки — либо `rm -rf <dst> && cp -r`
(как в командах выше для `spravochnik/`/`blog/`), либо `cp -r <src>/. <dst>/` (точка после `src`).

⚠️ **Правка nginx-конфига по SSH через PowerShell — не через `sed` с многострочной вставкой.**
Многострочный `sed -i '...i\...\n...\n...'`, переданный из PowerShell, ловит BOM/мусор в начале
героdoc-строки (см. правило про кавычки выше) и может тихо сломать файл на диске (грабли
2026-08-17). Безопасный путь: собрать готовый файл целиком локально, сверить `diff` с текущим
конфигом на сервере **до** применения, скопировать (`scp`) как замену, `nginx -t` — и только
затем `systemctl reload nginx`. Backup (`cp dacha dacha.bak.<суффикс>`) — перед любой правкой,
без исключений.

⚠️ **В `return 301` никогда не используй `$request_uri` — только `$uri$is_args$args`** (грабли
2026-09-07, `calendacha` конфиг). `$request_uri` содержит сырой URI как пришёл от клиента или
от проксирующего nginx-а: в цепочке двойного проксирования (внешний nginx 443 → внутренний
nginx 10443) переменная может прийти искажённой — в частности, с обрезанным последним символом.
`$uri` нормализуется самим nginx-ом и всегда корректен. Симптом бага: Яндекс.Вебмастер
фиксирует недоступность `robots.txt` («файл robots.txt недоступен, сайт ведёт на другой адрес»)
из-за `Location: https://calendacha.ru/robots.tx` (без `t` на конце) → 404 → полная блокировка
индексации.
```nginx
# ПЛОХО — $request_uri искажается в цепочке прокси:
return 301 https://calendacha.ru$request_uri;

# ХОРОШО — $uri нормализован nginx-ом, $is_args$args сохраняет query-параметры:
return 301 https://calendacha.ru$uri$is_args$args;
```

⚠️ **Новый файл в корне лендинга (`robots.txt`-подобный, не HTML-страница) не начинает отдаваться
сам по себе**, даже если он есть и в `landing/`, и в `/var/www/dacha-landing/` — нужен отдельный
`location = /имя.txt { root /var/www/dacha-landing; }` в `/etc/nginx/sites-available/dacha` (как для
`robots.txt`/`sitemap.xml`/`og.png` выше по файлу), иначе запрос падает в catch-all `proxy_pass` на
backend и получает 404 оттуда. Грабли `llms.txt` (2026-08-14): файл был закоммичен и лежал в обеих
директориях на сервере не менее пары недель, но location-блок так и не добавили — раздавался 404.
Добавить: `cp /etc/nginx/sites-available/dacha{,.bak}` → `sed -i '\#location = /sitemap.xml#a\    location = /имя.txt { root /var/www/dacha-landing; }' /etc/nginx/sites-available/dacha` → `nginx -t && systemctl reload nginx`.

⚠️ **Если в `.txt`-файле есть кириллица — добавить `charset utf-8;` в тот же location-блок**
(`location = /имя.txt { root /var/www/dacha-landing; charset utf-8; }`), иначе nginx отдаёт
`Content-Type: text/plain` без charset, и клиент сам угадывает кодировку (часто промахивается
на CP1251 → крякозябры), хотя сам файл на диске в порядке (UTF-8). HTML/XML эта проблема не
касается — там кодировка объявлена внутри файла (`<meta charset>`, XML-декларация). Грабли
`llms.txt` (2026-08-14, тем же заходом).

### Справочник `/spravochnik/` (SEO-страницы культур и проблем растений)

Генерируется скриптом из БД, не редактируется руками. После изменения данных
культур/справочника (или при первом деплое фичи):

```powershell
ssh hetzner 'cd /var/www/dacha-api/backend && node scripts/backfill-crop-slugs.js && node scripts/generate-spravochnik.js'
ssh hetzner 'rm -rf /var/www/dacha-landing/spravochnik && cp -r /var/www/dacha-api/landing/spravochnik /var/www/dacha-landing/spravochnik && cp /var/www/dacha-api/landing/sitemap.xml /var/www/dacha-landing/sitemap.xml'
```

Требуется миграция `056_crops_slug.sql` (накатывается обычным деплоем `dacha-api`,
см. выше в этом файле) и один новый location-блок в nginx-конфиге сайта
(`/etc/nginx/sites-available/dacha`), добавить ПЕРЕД проксирующим `location /`:

```nginx
location /spravochnik/ {
    root /var/www/dacha-landing;
    try_files $uri $uri/ =404;
}
```

Затем `sudo nginx -t && sudo systemctl reload nginx`. Location-блок нужен один раз,
дальше только перегенерация содержимого.

### Блог `/blog/` (статьи из контент-плана ВК/Telegram/Дзен)

Генерируется из файлов `docs/vk-content/*.md` (тот же формат, что грузится в очередь
автопостера, см. «Автопостер ВК» ниже) — НЕ из БД, парсер общий с `vk-queue.js`
(`src/services/vkContent.js`). **В блог идёт весь файл целиком**, включая уже
опубликованные в ВК посты — сайт хранит архив, а не только анонсы будущего (решение
2026-08-13, отменяет прежний фильтр «только с завтра» от 2026-07-18). Гонять один и тот
же батч-файл повторно безопасно — по заголовку находится существующая страница
и просто перезаписывается, дублей не плодит.

```powershell
ssh hetzner 'cd /var/www/dacha-api/backend && node scripts/generate-blog.js ../docs/vk-content/<файл>.md'
ssh hetzner 'rm -rf /var/www/dacha-landing/blog && cp -r /var/www/dacha-api/landing/blog /var/www/dacha-landing/blog && cp /var/www/dacha-api/landing/sitemap.xml /var/www/dacha-landing/sitemap.xml'
```

**Нужно обновить обёртку (шапку/подвал/что-то в `renderShell`) на уже опубликованных постах, но
не публиковать остальные статьи файла?** — флаг `--refresh-existing` (2026-08-17): фильтрует по
совпадению `title` с уже существующей записью в `.blog-manifest.json`, не по имени файла (исходный
`.md`, из которого пост когда-то публиковался, мог с тех пор переименоваться/исчезнуть — так и
было с `filtered-part1-aug.md`/`filtered-part2-jul.md`, найти текущий файл-эквивалент можно только
сверкой заголовков). Без флага «весь файл целиком» опубликовал бы и статьи, которых в блоге ещё нет —
не всегда то, что нужно при простом обновлении шапки:

```powershell
ssh hetzner 'cd /var/www/dacha-api/backend && node scripts/generate-blog.js ../docs/vk-content/<файл>.md --refresh-existing'
```

**Фид приложения (`GET /blog/feed`, добавлен 2026-09-03)** читает те же файлы — манифест
(`.blog-manifest.json`) + исходники `docs/vk-content/*.md` — что и генератор блога выше.
Публикация статьи (шаги над этим блоком) автоматически появляется и в приложении: **отдельного
шага деплоя нет**, фид просто перечитывает манифест при изменении его `mtime`.

⚠️ **Требовал точечной правки nginx (сделано на проде 2026-09-03).** Публичные страницы блога
редиректят на `calendacha.ru` префиксным `location /blog/ { return 301 ...; }` (см. ниже) — этот
же префикс молча ловил и API-роут `/blog/feed`, 301-я его на статический лендинг вместо ответа
от бэкенда (баг замечен и исправлен сразу при первом деплое фичи). Фикс — точный `location =`
**перед** префиксным блоком (nginx матчит `=` вне зависимости от порядка, но так нагляднее):
```nginx
location = /blog/feed {
    proxy_pass http://localhost:3002;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```
Ставится один раз, уже в конфиге на проде. При переносе на другой домен/окружение — не забыть.

⚠️⚠️ **Два хоста, ДВА nginx-конфига — `/etc/nginx/sites-available/dacha` И `.../calendacha`.**
`calendacha.ru` — не просто редирект на `dacha.studio1008.com`: у него свой `location /app/ {
alias /var/www/dacha-web/; }`, физически та же папка, что и на `dacha.studio1008.com`. Пользователи
реально заходят в приложение и через `calendacha.ru/app/`, не только через `dacha.studio1008.com/app/`.
**Любую точечную nginx-правку под `/app/` (exact-match location, no-cache на index.html и т.п.)
нужно вносить в ОБА конфига**, иначе баг воспроизводится только на одном домене — грабли
2026-09-03: `/blog/feed`-фикс сначала попал только в `dacha`, `calendacha` получил 404 на том же
роуте отдельным заходом позже, пока диагностировали жалобу пользователя (он сидел на `calendacha.ru`,
а все проверки шли на `dacha.studio1008.com` — молчаливое несовпадение стоило половины сессии).

⚠️ **Браузеры кэшируют 301 «намертво»** — тот же грабли ударили в проде: пока редирект не был
исправлен (первые минуты после деплоя), у части посетивших `/reference`/«Сегодня» браузер
запомнил `301 → calendacha.ru/blog/feed` для конкретного URL и после исправления сервера
продолжал молча ходить на несуществующую страницу (JS ловит ошибку и тихо показывает «Статей
пока нет» — рассчитанное поведение для реального отсутствия статей, тут — маскирует баг
кэша). Обычный Ctrl+Shift+R (hard refresh) **не всегда** сбрасывает уже закэшированный редирект
для fetch-запросов, отправленных JS уже после загрузки страницы — нужна полная очистка кэша сайта
(«Очистить данные о просмотренных страницах» → «Файлы cookie и другие данные сайтов» +
«Кэшированные изображения и файлы», диапазон «Всё время» либо конкретно для домена) или
приватное окно для проверки. Добавлен `add_header Cache-Control "no-store" always;` в
`location = /blog/feed` — не лечит уже закэшированное у пользователей, но не даёт повториться
при следующих временных сбоях этого роута.

**Правила написания статей (блог — основной канал с 2026-09; длина, структура под запросы,
FAQ, слаг, Schema.org) — в [`docs/blog-content-guide.md`](blog-content-guide.md).** Ниже — только
техника `FAQ:`.

**При подготовке каждого нового поста секция `FAQ:` обязательна** (правило владельца,
2026-08-13; с 2026-09 — 3–5 пар). Пары `В:`/`О:` отделены пустой строкой, ставятся в тексте
после основного тела (перед `Telegram:`, если он есть):

```
FAQ:
В: Вопрос по существу статьи?
О: Ответ в 1–2 предложения.

В: Второй вопрос?
О: Второй ответ.
```

В ВК/Дзен/Telegram не публикуется — только в блог на сайте: рендерится секцией
«Частые вопросы» (`<details>/<summary>`) и схемой `FAQPage`/`Question`/`Answer`
(JSON-LD, `faqJsonLd` в `lib/seoPage.js`) в `<head>` страницы поста. Парсер —
`parseFaq()` в `src/services/vkContent.js`.

Идемпотентно — повторный прогон того же файла не плодит дублей (состояние в
`backend/scripts/.blog-manifest.json`, не в git, живёт на VPS постоянно — `git reset --hard`
его не трогает, т.к. файл untracked). Публичные страницы блога (не путать с фидом приложения
выше) обслуживаются `calendacha.ru`, а не `dacha.studio1008.com` — nginx-конфиг сайта редиректит
префикс целиком (SEO-миграция 2026-08-25, уже в проде):

```nginx
location /blog/ {
    return 301 https://calendacha.ru$request_uri;
}
```

Затем `sudo nginx -t && sudo systemctl reload nginx`. `sitemap.xml` общий со `/spravochnik/` —
оба генератора мержат файл по своей зоне URL (`lib/seoPage.js` `mergeSitemapUrls`), не
затирая записи друг друга — порядок прогона `generate-spravochnik.js`/`generate-blog.js`
не важен.

### IndexNow (быстрая индексация Яндекс/Bing при добавлении страниц)

Одноразовая настройка: сгенерировать ключ, положить файл-подтверждение `{ключ}.txt` в корень сайта
(содержимое файла = сам ключ), добавить `INDEXNOW_KEY` в `.env` backend, добавить nginx-блок:

```nginx
location = /{ключ}.txt { root /var/www/dacha-landing; }
```

После каждой перегенерации `/spravochnik/` или `/blog/`, если появились новые/удалённые страницы
(скрипт берёт URL из общего `sitemap.xml`, платформу не различает):

```powershell
ssh hetzner 'cd /var/www/dacha-api/backend && node scripts/submit-indexnow.js'
```

Скрипт (`backend/scripts/submit-indexnow.js`) берёт все URL из `landing/sitemap.xml` и отправляет
их одним POST-запросом на `https://yandex.com/indexnow` — по протоколу IndexNow это уведомляет и
других участников (Bing и т.д.), не только Яндекс. Не гарантирует индексацию, только ускоряет обход.

---

## Автопостер ВК (маркетинг, `vk-queue`)

Агент-автопостер: cron-джоб `jobs/vkQueueJob.js` (`*/10`) публикует «созревшие» посты из таблицы
`vk_post_queue` (миграция **048**) в сообщество ВК. Очередь наполняется заранее из md-файла контента.
Без env (`VK_GROUP_ID`+`VK_ACCESS_TOKEN`) джоб idle — деплоить безопасно.

**Деплой:** обычный backend (`merge --ff-only` + `pm2 restart`); миграция один раз:
`sudo -u postgres psql -d dacha_db -f backend/src/db/migrations/048_vk_post_queue.sql` (внутри уже
`ALTER TABLE … OWNER TO dacha_user`).

**`.env` (Hetzner):**
```
VK_GROUP_ID=239559357           # числовой id сообщества (calendacha), без минуса
VK_ACCESS_TOKEN=vk1.a.XXXX       # ПОЛЬЗОВАТЕЛЬСКИЙ токен админа группы (НЕ community)
VK_POST_LINK=https://calendacha.ru   # опц., деф. = лендинг (уходит первым комментарием)
```
⚠️ **Только пользовательский токен.** Community-токен не умеет загружать фото на стену
(`photos.getWallUploadServer` → ошибка 27). Получить user-токен: implicit flow через **Kate Mobile**
(свои новые VK-приложения VK гонит в VK ID, где scope `offline` невалиден):
```
https://oauth.vk.com/authorize?client_id=2685278&redirect_uri=https://oauth.vk.com/blank.html&scope=wall,photos,groups,offline&response_type=token&v=5.199&display=page
```
→ из `#access_token=vk1.a.…&expires_in=0` (0 = бессрочный). Комментарий со ссылкой шлётся **от лица
админа** (без `from_group` — community-комментарий требует community-токена, ошибка 15). После смены
токена в `.env` — `pm2 restart dacha-api`.

**Токен для фото — VK ID с автообновлением (2026-09-14, миграция 090).** Ключ сообщества не умеет
`photos.getWallUploadServer` (ошибка 27), а offline-токенов ВК больше не выдаёт: access token VK ID живёт
1 час, refresh token — 180 дней и ротируется при каждом обмене. Пара хранится в таблице `vk_auth`,
`services/vkIdAuth.js` сам рефрешит access перед загрузкой фото. Если токена нет или фото не загрузилось —
пост уходит без фото (не `failed`). `.env`: `VK_ID_CLIENT_ID=54770619` (приложение VK ID «Calendacha» в бизнес-кабинете id.vk.ru, не мини-приложение 54651185 из dev.vk.ru) (+ опц. `VK_ID_REDIRECT_URI`,
по умолчанию `https://calendacha.ru` без слеша — VK ID хранит redirect без него и сверяет символ в символ, иначе «redirect_uri is missing or invalid»).
Старый `VK_USER_ACCESS_TOKEN` — только фолбэк, пока VK ID не подключён.
Разовое подключение (и повторное, если refresh протух — ВК не постил 180 дней или токен отозван):
```
node scripts/vk-id-auth.js url                         # ссылка → открыть под админом сообщества
node scripts/vk-id-auth.js exchange '<адрес после редиректа>'   # в течение ~10 минут
```

**Управление очередью** (на сервере, `cd /var/www/dacha-api/backend`):
```
node scripts/vk-queue.js load ../docs/vk-content/<файл>.md   # загрузить посты в очередь
node scripts/vk-queue.js list                                # статусы очереди
node scripts/vk-autopost.js --text-file post.txt --image url --link <url> [--dry]   # разовый пост
```
Формат файла контента — `## YYYY-MM-DD HH:MM — Заголовок` + тело + опц. секция `Telegram:` (короткая
версия для канала, см. ниже) + `Теги:` + `Картинка:` (время МСК).
Правка уже загруженного поста — в БД (`UPDATE vk_post_queue …`), файла недостаточно.
**Дзен — вручную:** API/RSS постинга у Дзена нет, тексты копировать из того же файла.

---

## Автопостер Telegram (маркетинг, тот же `vk-queue`)

Агент-автопостер: cron-джоб `jobs/telegramQueueJob.js` (`*/10`) публикует «созревшие» посты из
той же таблицы `vk_post_queue` (миграция **058**, колонки `telegram_*`) в Telegram-канал через
Bot API. Очередь наполняется тем же CLI, что и для ВК (`scripts/vk-queue.js load <файл>`) —
отдельного скрипта загрузки не нужно. Без env (`TELEGRAM_BOT_TOKEN`+`TELEGRAM_CHANNEL_ID`) джоб
idle — деплоить безопасно.

**Текст поста — отдельный от ВК/Дзен-лонгрида** (с 2026-07-27, миграция **059**, колонка
`telegram_body`): секция `Telegram:` в файле контента (хук-эмодзи первой строкой, короткие абзацы,
без markdown-заголовков, `**жирный**` конвертируется в `<b>` при публикации — см. `telegramService.js`
`mdBoldToHtml`). Если секции нет — джоб молча фолбэчится на общий `body` (старое поведение, механистичный
репост лонгрида); **при подготовке нового батча секцию `Telegram:` писать сразу**, не постфактум.

Пост — всегда одно сообщение (фото+текст вместе, не разбивается на два). Ссылка на лендинг в
каждом посте **не** ставится (решили, что это выглядит как спам) — вместо неё, если текст не
влезает в лимит (4096 симв. без фото / 1024 симв. подписи к фото), он аккуратно обрезается по
границе слова и в конец добавляется «Читать полностью: {ссылка на этот же пост в ВК}» (`vk_post_url`
из той же строки очереди). `TELEGRAM_POST_LINK` — только фолбэк на случай, если пост ещё не
опубликован в ВК (`vk_post_url` пуст).

**Деплой:** обычный backend (`merge --ff-only` + `pm2 restart`); миграции один раз:
```
sudo -u postgres psql -d dacha_db -f backend/src/db/migrations/058_telegram_queue_columns.sql
sudo -u postgres psql -d dacha_db -f backend/src/db/migrations/059_telegram_body.sql
```
(как и остальные миграции на VPS — `dacha_user` не имеет прав DDL). Правка `telegram_body` для уже
загруженных (но ещё не опубликованных) постов — тоже через `UPDATE vk_post_queue`, файл-источник
на очередь повторно грузить нельзя (`vk-queue.js load` только INSERT, задублирует посты).

**Еженедельный промо-пост** (`jobs/telegramWeeklyPromoJob.js`) — единственное место, где в канале
всё же появляется ссылка на лендинг: фиксированный текст, по понедельникам в 10:00 МСК (cron с
явной `timezone: 'Europe/Moscow'`, сервер сам в UTC). Включается тем же env, что и очередь.
Текст поста — константа `PROMO_TEXT` в файле джоба, править прямо там.

**`.env` (Hetzner):**
```
TELEGRAM_BOT_TOKEN=8333482648:AAFY...        # токен от BotFather, бот @calendacha_bot
TELEGRAM_CHANNEL_ID=@calendacha              # публичный канал → username вместо числового chat_id
TELEGRAM_POST_LINK=https://calendacha.ru   # опц., фолбэк «читать полностью» если vk_post_url ещё пуст
```
Канал должен быть публичным (с `@username`) — тогда `chat_id` для Bot API это сам username, не
нужно вычислять числовой id через `getUpdates`. Бот должен быть добавлен в канал администратором
с правом «Публикация сообщений» — без этого `sendMessage`/`sendPhoto` вернёт 403.

---

## История

- **2026-09-24 (3)** — `landing/sitemap.xml` выведен из git (`git rm --cached` + `.gitignore`). На VPS:
  живая карта (100 URL) → `/tmp`, `git checkout -- landing/sitemap.xml`, `merge --ff-only`, карта возвращена
  на место уже неотслеживаемым файлом. Отдаваемая копия `/var/www/dacha-landing/sitemap.xml` не затрагивалась.

- **2026-09-24 (2)** — VPS выровнен с `main`: единственный серверный коммит, которого не было в `main`, —
  документация (`session-note.md`), дерево кода совпадало. `git branch backup/vps-before-main-20260924`,
  копия `landing/sitemap.xml` → `/root/sitemap.xml.bak-20260924`, `git checkout -B main origin/main`
  (изменённый sitemap перенёсся как есть, 100 URL). Рестарт не нужен — код идентичен; health/app/feed/crops
  → 200, cron блога на месте. Способ деплоя сменён на `merge --ff-only` (см. предупреждение выше).

- **2026-09-24** — миграция **093** (`transplant_days = 30` у кабачка/тыквы/патиссона) + веб (выбор
  способа посадки только у культур с рассадой). Cherry-pick 5 коммитов (`bca426c..origin/main`),
  бэкенд не перезапускался (изменились только данные; `/crops` без кэша — проверено API).
- **2026-09-23** — гостевой режим и «На этой неделе»: бэкап `/root/users-before-092-20260923.sql`,
  миграция **092** (`users.email`/`password_hash` nullable, `is_guest`, `guest_device_id`),
  `pm2 restart`, веб пересобран, `landing/privacy.html` и `account-deletion.html` скопированы в
  `/var/www/dacha-landing` (бэкапы `/root/*.bak-20260923.html`). Вечером — фикс даты статей на вебе.
  Проверено вживую: гость → участок → «Сегодня» → «Аккаунт» → оплата ведёт на регистрацию → удаление.

- **2026-09-07** — фикс robots.txt / индексации Яндекса (`calendacha` конфиг). `$request_uri`
  в `return 301` обрезал последний символ пути в цепочке двойного nginx-проксирования (внешний
  443 → внутренний 10443) → `Location: https://calendacha.ru/robots.tx` → 404 → Яндекс.Вебмастер
  блокировал всю индексацию сайта. Исправлено заменой `$request_uri` → `$uri$is_args$args` в двух
  `return 301` блоках (HTTP→HTTPS и www→non-www). Деплой: `scp` нового конфига + `nginx -t &&
  systemctl reload nginx`. Проверено: `curl -I http://calendacha.ru/robots.txt` даёт корректный
  `Location`, `https://calendacha.ru/robots.txt` → 200.

- **2026-07-27 (2)** — Telegram-автопостер: короткий формат постов вместо репоста ВК-лонгрида.
  Миграция **059** (`telegram_body` в `vk_post_queue`), секция `Telegram:` в формате файла контента
  (`vkContent.js`), фолбэк на общий `body`, если секции нет. `**bold**` → `<b>` при публикации
  (`telegramService.js`). Деплой backend + миграция 059 на VPS выполнены; `batch-2026-07-part3.md`
  backfill'нут для ещё не опубликованных постов (id 48–52) — первый пост батча (id 47, «Лук») уже
  ушёл в канал со старым общим текстом до фикса, задним числом не правился.
- **2026-07-01 (2)** — UX-правки грядок: «Условия» (грунт/теплица) убраны из формы создания
  (дубль с типом грядки) — значение берётся из грядки/дефолт «грунт», редактируется в карточке посадки;
  на вебе добавлен выбор «Способ посадки» (рассада/семена, дефолт по `transplant_days`). Деплой web-only:
  `reset --hard origin/main` + `npm ci && npm run build` → `/var/www/dacha-web` (бэкенд не менялся).
  Проверено вживую: `/app/` 200, форма без «Условий» + выбор способа, правка «Условий» в карточке (PATCH).
  Android — те же правки в `main` (compile + unit-тесты зелёные), ждёт релиза (см. предыдущую запись).

- **2026-07-01** — фича «Грядки участка + севооборот» (web + Android). Бэкенд был задеплоен ранее
  (миграции 052/053); в этот заход — миграция **055** `GRANT` на `garden_beds`+sequence для `dacha_user`
  (без неё `GET /gardens/:id/beds` падал с `permission denied`, 42501). GRANT применён на проде inline
  (`sudo -u postgres psql -d dacha_db -c 'GRANT SELECT,INSERT,UPDATE,DELETE ON garden_beds TO dacha_user;
  GRANT USAGE,SELECT ON garden_beds_id_seq TO dacha_user;'`), файл миграции — для воспроизводимости.
  Деплой: backend `reset --hard origin/main` + `pm2 restart` (JS не менялся), web пересобран
  (`npm ci && npm run build` → `/var/www/dacha-web`). Проверено: `/app/` 200, `GET /gardens/12/beds` 200.
  **Android** (поле «Место», пикер грядок, подсказка севооборота) влит в `main`, собран локально
  (rustore debug APK + юнит-тесты зелёные) — **релиз в RuStore выкладывается вручную** (подпись +
  консоль RuStore; RuStore копит версии, публикуется отдельно).

- **2026-06-24 (2)** — фото в групповом действии при 1 культуре, фикс лейбла `transplanting`
  (`web/src/api/labels.ts` собран из `ACTION_CATALOG`), Яндекс.Метрика (id `110118201`) и
  cookie-уведомление на лендинге и в веб-версии. Деплой: backend без изменений, `web` пересобран
  (`npm ci && npm run build` → `/var/www/dacha-web`), `landing/index.html`+`privacy.html` скопированы
  в `/var/www/dacha-landing`. **Грабли:** `<noscript>` со вложенным `<div>` в `<head>` — невалиден по
  HTML5, Vite (`parse5`) валит сборку с `disallowed-content-in-noscript-in-head` — фолбэк перенесён в
  `<body>`.

- **2026-06-24** — единый блок «действие+заметка+фото» (`/feed` запись-центричный, без миграции) +
  автопостер ВК: миграция **048** (`vk_post_queue`), cron `vkQueueJob`, env `VK_*` (раздел выше).
  Деплой обычный (`reset --hard` + `pm2 restart`).

- **2026-06-21 (2)** — правки тестеров + Tier 2 (vc6). Миграции **046** (`plantings.variety`) и **047**
  (`crops.image_url/image_credit`) — аддитивные. Backend (группировка полива/подкормки в `todayLogic`,
  variety) + web (hero, фото-дневник, фото культур lazy-load) задеплоены: `reset --hard origin/main`,
  psql 046+047, `pm2 restart`, `npm run build` → `/var/www/dacha-web`. Android vc6/1.0.3 — пользователь.
- **2026-06-12** — первый деплой веб-версии: backend (`store='web'`, `last_action_type`, фикс пушей),
  SPA в `/app/`, nginx `location /app/`, лендинг с входом в веб-версию. Подробности — `docs/web-migration-plan.md`.

## Переход на ИП (УСН «Доходы»): чеки 54-ФЗ и автопродление

С 04.12.2026 исполнитель — ИП Крюков Е. В. (ОГРНИП 326547600239491), с НПД снят. Код готов (2026-12-21):
чек с `tax_system_code` (env `YOOKASSA_TAX_SYSTEM_CODE`, по умолчанию 2 = УСН «Доходы»), флаг
`billing_recurring` в `/auth/me` для paywall, письмо за 3 дня до автосписания (`subscriptionEmailsJob`).
Включается только настройками `.env` на VPS, **в таком порядке**:

1. **Кабинет ЮKassa:** подключить «Чеки от ЮKassa» (или свою онлайн-кассу), система налогообложения — УСН
   «Доходы», НДС — «без НДС». Попросить менеджера включить **автоплатежи** (рекуррент) для магазина 1376599.
2. **Чеки:** `YOOKASSA_RECEIPT_MODE=on`, `YOOKASSA_TAX_SYSTEM_CODE=2`, **очистить `NALOG_INN`** (выключает
   `nalogJob` и постановку в очередь НПД — иначе уйдёт ещё и чек НПД). `pm2 restart dacha-api --update-env`.
   Проверить одним платежом: в ЮKassa у платежа есть чек, покупателю пришёл чек на e-mail.
3. **Автопродление:** только после того, как менеджер подтвердил автоплатежи — `YOOKASSA_RECURRING=on`,
   `pm2 restart dacha-api --update-env`. С этого момента `/auth/me` отдаёт `billing_recurring: true`,
   paywall (веб — сразу, Android — с версии, где есть поле) показывает согласие на автопродление,
   оплата сохраняет карту, `renewalJob` списывает за сутки до конца периода, за 3 дня уходит письмо.
4. **Лендинг** (оферта/политика/реквизиты ИП) — деплоить вместе с шагом 2: оферта уже описывает
   автопродление «если пользователь дал согласие», поэтому корректна и до шага 3.

Старые Android-версии без поля `billing_recurring` продолжают показывать «продление — повторной оплатой»,
хотя после шага 3 оплата в них тоже включит автопродление. Поэтому шаг 3 — после выхода новой версии.

## «Мой налог» (чеки НПД)

> ⚠️ Устарело с 04.12.2026 (исполнитель снят с НПД) — см. раздел выше. Оставлено для истории.

Авторегистрация дохода в ФНС после прекращения сервиса ЮKassa «Чеки для самозанятых» (29.12.2025).

Требования на сервере:
- RU-транспорт к ФНС (режет не-РФ IP) — один из двух (см. ниже): PHP-релей или forward-прокси.
- Точное время (NTP): `timedatectl set-ntp true` — ФНС отклоняет запросы при расхождении часов.
- Миграция 040: `ssh hetzner 'sudo -u postgres psql -d dacha_db -f /var/www/dacha-api/backend/src/db/migrations/040_nalog_receipts.sql'`
  затем `ssh hetzner 'sudo -u postgres psql -d dacha_db -c "ALTER TABLE nalog_auth OWNER TO dacha_user;"'`

### RU-транспорт, вариант 1 — PHP-релей (RU shared-хостинг, без VPS)
1. Сгенерируй секрет: `openssl rand -hex 32`.
2. Скопируй `backend/scripts/nalog-relay.php` в `public_html` российского хостинга. Задай в нём секрет —
   через переменную окружения `NALOG_RELAY_SECRET` либо впиши в `$RELAY_SECRET`. По желанию ограничь
   по IP: `NALOG_RELAY_ALLOW_IP=78.47.58.211`.
3. Проверь с Hetzner (ожидаем ответ ФНС, не `relayError`):
   ```
   curl -s -X POST https://ТВОЙ-ДОМЕН/nalog-relay.php \
     -H "X-Relay-Secret: СЕКРЕТ" -H "X-Relay-Path: /auth/token" \
     -H "Content-Type: application/json" -d '{}'
   ```
4. На Hetzner в `.env`: `NALOG_RELAY_URL=https://ТВОЙ-ДОМЕН/nalog-relay.php` и `NALOG_RELAY_SECRET=СЕКРЕТ`.

### RU-транспорт, вариант 2 — forward-прокси (RU VPS)
Поднять Squid/3proxy на RU-VPS (ограничить доступ IP Hetzner `78.47.58.211` и доменом `lknpd.nalog.ru`),
затем в `.env`: `NALOG_PROXY_URL=http://IP_VPS:3128`.

> Если заданы оба транспорта — приоритет у релея (`NALOG_RELAY_URL`).

Одноразовая авторизация (телефон + SMS) — ходит к ФНС через тот же транспорт:
```
cd /var/www/dacha-api/backend && node scripts/nalog-auth.js
```
Сохранит refresh_token в `nalog_auth` и выведет `NALOG_DEVICE_ID` — добавить в `.env`, затем `pm2 restart dacha-api`.

Если регистрация чеков начала падать (письма-алерты на ADMIN_EMAIL, `npd_status='failed'`):
проверить доступность транспорта (релея/прокси) и при необходимости переавторизоваться скриптом выше.
