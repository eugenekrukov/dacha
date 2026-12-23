---
tags: [dacha, android]
---

> обновлено: 2026-12-23
> проверено: 2026-12-23


# Android

Package: `ru.dachakalend.app` · minSdk 26 · target/compileSdk 36 · флейворы `rustore`/`gplay`.
✅ **Проверено 2026-11-08: samsung-флейвор физически удалён** — в `android/app/src/` остались только
`gplay`/`main`/`rustore`/`test`, в `build.gradle.kts` от него только комментарий.

## Структура
```
android/app/src/main/java/ru/dachakalend/app/
├── App.kt / MainActivity.kt
├── data/{api,local,model,repository}/
├── navigation/Navigation.kt
├── notification/DachaPushService.kt
└── ui/{auth,garden,today,calendar,crops,plantings,actions,harvest,analytics,
     feed,guide,journal,onboarding,paywall,profile,reference,seeds,settings,splash,common,theme}/
```

## Паттерны кода
- ViewModel → `StateFlow<UiState>` (sealed: Loading/Success/Error)
- Repository → `Result<T>` (sealed: Success/Error/Loading)
- `runCatching` только для парсинга дат, иначе явный sealed
- DI через Hilt + `@Singleton` репозитории

Полные конвенции — `android/CONVENTIONS.md` в репо.

## Сборка
- `:app:compileGplayDebugKotlin` и аналоги по флейворам (без флейвора команды не существует)
- CLI-сборка с не-ASCII путём — нужен JBR JAVA_HOME + truststore для VK artifactory.
- Unit-тесты: исправлены 2026-06-25 (buildDir → `%LOCALAPPDATA%\dacha-android-build` из-за кириллического пути).

## Пуши
RuStore Push (флейвор rustore) / FCM (gplay). Дедупликация мёртвых токенов — `push_tokens`.

## Грядки и лунный календарь (в сторах)
- Грядки + севооборот: поле «Место», пикер грядки + инлайн CRUD, подсказка севооборота (`ui/beds`, юнит-тест `RotationWarningTest`).
- Экран «Календарь» (`ui/calendar/`) показывает фазу Луны в сетке дней + карточку совета/«Не сажать» для выбранного дня — данные из `GET /moon-calendar` (`data/repository/MoonCalendarRepository.kt`). `MoonIcon.kt` рисует диск параметрически по фазе, не из готовых картинок.

## Связано
[[01 Архитектура]] · [[02 Backend]] · [[08 Статус и бэклог]]

## Версии и релизы
- **✅ Актуальная версия в сторах — vc19 / 1.0.16** (релизный коммит `609d1da` от 2026-11-30; RuStore
  обновлён 01.12 МСК, в обоих сторах проверено по публичным карточкам 2026-12-23). Состав: онбординг
  (раздельные «Добавить»/«Пропустить», лимит 3 культуры с переходом в Про и возвратом к выбору),
  «Посадки» — срок урожая открывает окно урожая, препарат в заметке обработки, In-App Review (gplay),
  `article_opens`. Изменений Android-кода после vc19 нет.
- Предыдущая — vc18 / 1.0.15 (собрана 2026-09-24, загружена владельцем в
  RuStore и Google Play тем же днём): гостевой режим (`GuestStartScreen`, `GuestAuthenticator` —
  продление токена гостя на 401, шторка «Сохраните записи»), блок «На этой неделе»
  (`ui/today/SeasonWorksCard.kt`), подписка в `AccountSection`, `ui/common/DateField` (дата
  календарём), шторки-формы во весь экран — правила в `android/CONVENTIONS.md` («Шторка-ФОРМА»).
- История vc12–vc17 — в `summary.md`; ниже только ранние релизы.
- **vc11 / 1.0.8** (Google Play и RuStore одновременно) — тёмная тема, «Мои семена»,
  советы дня по культуре, фиксы шторок и дат на «Урожае», просмотр фото пакетика (модерация
  пройдена 2026-08-03; для Google Play это первый production-релиз после closed testing).
- **vc10 / 1.0.7** — free+premium вместо триала, напоминание об осмотре посадки.
- Площадки на одной волне — отдельные тексты «Что нового» на два магазина больше не нужны.

## Добавлено позже (2026-07-08 … 07-29)
- **Нижняя навигация**: Сегодня · Календарь · Посадки · **Справочник** · Профиль. Таб «Ещё» (07.2026)
  убран в vc16: культуры/болезни/статьи — в `ui/reference`, «Мои семена», настройки и веб-версия — в
  «Профиль». «Профиль» — вкладки Лента / Статистика / Аккаунт.
- **Тёмная тема**: тумблер Система/Светлая/Тёмная в настройках (`TokenStorage.themeMode`),
  статус-бар синхронизируется с выбором. Грабли темы: карточки, хардкодившие светлый фон
  (`Color.White`, пастель), становились нечитаемы — проверять `MaterialTheme.colorScheme`,
  а не хардкод; для цвета акцента брать `colorScheme.primary` (тема задаёт его раздельно
  для светлой и тёмной).
- **Напоминание об осмотре посадки**: периодический локальный пуш через WorkManager
  (раз в день / 2 / 3 дня), backend не участвует.
- **Запрос оценки**: `AppReview.kt` во флейворе rustore зовёт нативный флоу RuStore
  (`requestReviewFlow`/`launchReviewFlow`) на 6-й день использования, один раз. В gplay заглушка
  заменена на реальный Google Play In-App Review (коммит `fedbd6f`, после публикации в Google Play).
