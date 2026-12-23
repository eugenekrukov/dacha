---
tags: [dacha, backend]
---

> обновлено: 2026-12-23
> проверено: 2026-12-23


# Backend

Путь в репо: `backend/`. Точка входа: `backend/src/app.js`.

## Структура
```
backend/src/
├── app.js
├── plugins/db.js          — pg Pool
├── routes/                — auth, billing, promo, guide, gardens, beds, crops,
│                             plantings, actions, photos, feed, recommendations,
│                             today, season-works, blog, seeds, moon-calendar, weather,
│                             harvests, reminders, push-tokens, analytics, geocode, unsubscribe
├── services/
│   ├── weatherService.js  — Open-Meteo
│   ├── seasonService.js   — фактические границы сезона участка (архив Open-Meteo)
│   ├── pushService.js     — RuStore Push API
│   ├── fcmService.js      — FCM (gplay)
│   ├── aiDiagnosisService.js — ИИ-диагноз по фото (Qwen-VL)
│   ├── nalogService.js    — чеки НПД
│   ├── blogFeed.js / vkContent.js — статьи блога из md-батчей
│   ├── vkService.js / vkIdAuth.js — ВК
│   ├── imageService.js
│   ├── emailService.js    — Brevo HTTP API (SMTP режется Hetzner)
│   ├── yookassaService.js — ЮKassa
│   └── telegramService.js — Bot API (@calendacha_bot → канал @calendacha)
├── jobs/
│   ├── weatherJob.js          — cron каждые 3 ч
│   ├── careRemindersJob.js    — cron ежедневно 09:00
│   ├── renewalJob.js          — cron 10:00
│   ├── trialEmailsJob.js      — письма жизненного цикла, 09:00 (расписание — [[06 Монетизация]])
│   ├── subscriptionEmailsJob.js — письма по подписке, 09:30
│   ├── photoSweepJob.js       — чистка фото, вс 04:00
│   ├── telegramWeeklyPromoJob.js — промо-пост в канал, пн 10:00
│   ├── nalogJob.js            — авторегистрация чеков НПД, каждые 5 мин
│   ├── vkQueueJob.js          — автопостер ВК
│   └── telegramQueueJob.js    — автопостер Telegram (та же очередь, статус независим)
├── utils/
│   ├── todayLogic.js      — buildTasks / formatTasks (чистые функции)
│   ├── access.js          — hasAccess / freeTierState / isPlantingLocked (биллинг-гейт)
│   └── regionCoords.js
└── db/migrations/         — SQL миграции 001–095
```

## Тесты
**vitest**, не jest. Запуск: `npm test`. 707/707 на 2026-12-20, число растёт
с каждым контентным/фикс-батчем — текущее см. `TESTING.md`/`npm test` в репо, не фиксировать здесь.

## Полив — один расчёт на три точки (2026-08-03)
`utils/todayLogic.wateringStatus(planting, weather, lastWatered, lastRain, today)` — источник
правды для `GET /today`, `careRemindersJob` (пуш в 09:00) и `recommendations.js`. Учитывает
теплицу (×0.8), испарение (жара/сухость/ветер, пол множителя 0.5), частоту и норму по стадии из
`crops.watering_details`, зачёт прошедшего ливня (≥5 мм) вместо полива и отмену по прогнозу
(нужны вероятность ≥70% И объём ≥3 мм; в теплице дождь не считается вовсе).

Собственные формулы в вызывающих запрещены: до этой сессии `recommendations.js` считал теплицу
как ×1.3 — ровно наоборот к ×0.8 в задачах, и участок жил по двум взаимоисключающим правилам.
Там же почищено: заморозки предупреждают за 1–2 дня по `forecast_json`, снимок старше 24 ч в
задачах не участвует, сортировка учитывает просрочку (`urgency()`), `tasks_total` считается до
среза. Детали — `session-note.md` (2026-08-03).

## Недавно добавлено
- **2026-12-20 — границы сезона**: `seasonService` просил архив Open-Meteo по 31 декабря и на дату из
  будущего получал 400 — фактические границы не считались, работала норма по зоне. Теперь `end_date` —
  сегодня. Проверено на проде 23.12: ошибок после выкатки нет, границы заполнены у всех 230 участков.
- **2026-12-20 — лунный календарь**: фаза считается по элонгации Луны (Meeus, гл. 48), «Не сажать» — один
  день, московские сутки с моментом фазы. Раньше пауза отставала на 1–2 дня. Клиенты не менялись.
- **2026-10-03 — код-ревью безопасности (ветка `fix/security-review`, см. `session-note.md`):**
  критично закрыты (1) обход гейта через подделанный вебхук ЮKassa — раньше решало тело запроса
  (`event==='payment.succeeded'`), теперь только статус перезапрошенного у ЮKassa объекта; (2)
  `POST /auth/subscription` **удалён** — давал Про на 7 дней любому аккаунту, включая гостя;
  (3) админ по БД (email+`email_verified`) вместо доверия email из JWT; (4) атомарный claim на
  вебхуке против гонки повторных вызовов; (5) `crypto.randomInt` вместо `Math.random` для кодов
  из письма + лимит 5 попыток (миграция **095** `email_codes.attempts`). Тесты 699/699.
- **2026-09-23 — гостевой режим**: миграция 092, `POST /auth/guest` (идемпотентен по `guest_device_id`),
  `POST /auth/guest/claim` (email/пароль в ту же строку `users`), декоратор `requireAccount`
  (403 `account_required`) на оплате/промокоде/смене пароля и email. Тесты — `guest.test.js`.
- **2026-09-23 — «На этой неделе»**: `GET /season-works`, контент `src/data/seasonalWorks.js` (80 работ,
  окна от фактического сезона участка, `zones`, crop-списки), тест покрытия недель по зонам.
- **2026-09-24** — миграция 093: рассада (`transplant_days = 30`) у кабачка, тыквы, патиссона.
- `GET /moon-calendar?year=&month=` (2026-07-01) — фазы Луны на месяц + сводка на сегодня; классификация ново-/полнолуния — `getMoonPhase` в `data/tips.js`, расчёт уточнён 2026-12-20 (без новой crop-специфичной таблицы «благоприятных дней» — единого источника для всех культур нет).
- `garden_beds` (грядки + севооборот, миграции 052/053) — таблица создавалась суперюзером, GRANT для `dacha_user` пришлось докатывать отдельной миграцией 055 (урок: явный GRANT нужен всегда, если DDL идёт не от `dacha_user`).

## Деплой
⚠️ **С 2026-09-24 НЕ `reset --hard`** — VPS read-only зеркало `origin/main`, но деплой через
`git fetch origin && git merge --ff-only origin/main` (падает с ошибкой, если сервер разошёлся
с main, а не тихо расходится дальше).
```bash
cd /var/www/dacha-api && git fetch origin && git merge --ff-only origin/main
cd backend && npm install   # если менялись зависимости
pm2 restart dacha-api
```
Полная цепочка миграций НЕ идемпотентна (падает на 009, рецидив на 073 — см. [[05 База данных]]).
Новые — точечно. Подробнее [[07 Деплой и инфраструктура]].

## Связано
[[01 Архитектура]] · [[05 База данных]] · [[06 Монетизация]]

## Добавлено позже (2026-07-18 … 07-29)
- **Автопостер Telegram**: миграция 058 добавила колонки `telegram_*` в `vk_post_queue` —
  статус публикации независим от ВК, чтобы сбой одного канала не блокировал другой.
  Включается только при `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHANNEL_ID`.
- **Блог `/blog/`**: `scripts/generate-blog.js` рендерит статьи контент-плана в статические
  страницы лендинга. Источник — те же md-файлы, что и очередь соцсетей, НЕ база. Общие SEO-хелперы
  вынесены в `scripts/lib/seoPage.js`; оба генератора (spravochnik/blog) мержат `sitemap.xml`
  каждый по своей зоне URL.
- **Советы дня**: в `data/tips.js` появился маркер `potOnly()` — совет про подоконник не выдаётся
  прямому посеву; на стадии `growing` таких советов нет вовсе (растение уже в грунте при любом
  способе посадки). Индекс совета учитывает `plantingId`, иначе все посадки в один день получали
  один текст.
- **История грядки** (`GET /gardens/:id/beds`) отдаёт `planting_id` — клиент исключает текущую
  посадку, иначе подсказка севооборота срабатывала на неё саму.
