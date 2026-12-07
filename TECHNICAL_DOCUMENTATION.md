# Техническая документация Cue Bot

## Содержание

1. [Обзор системы](#обзор-системы)
2. [Архитектура проекта](#архитектура-проекта)
3. [Модель данных](#модель-данных)
4. [Схемы пользовательских путей](#схемы-пользовательских-путей)
5. [API и команды бота](#api-и-команды-бота)
6. [Бизнес-логика](#бизнес-логика)
7. [Админ-панель](#админ-панель)
8. [Особенности реализации](#особенности-реализации)

---

## Обзор системы

**Cue Bot** — система для проведения турниров по бильярду, состоящая из Telegram-бота, HTTP API и административной SPA-панели. Проект покрывает полный жизненный цикл турнира: создание черновика, выбор площадки и столов, регистрацию участников (в том числе по ссылке-приглашению), генерацию сетки, проведение матчей, фиксацию результатов и уведомления через Telegram.

### Технологический стек

- **Runtime**: Node.js + TypeScript (ESM, NodeNext)
- **Telegram Bot Framework**: grammY (webhook в production, long polling в dev)
- **HTTP API**: Hono (через `@hono/node-server`)
- **Валидация API**: Zod + `@hono/zod-validator`
- **База данных**: PostgreSQL (все таблицы живут в схеме `prod`)
- **ORM**: Drizzle ORM
- **Admin SPA**: React + Vite + TanStack Query
- **Дизайн-система**: `@cue-bot/ui` (`packages/ui`) — токены Tailwind v4, общие классы и React-компоненты для лендинга, сайта игрока и админки
- **Аутентификация админки**: JWT в HttpOnly-cookie + одноразовые URL-токены входа
- **Работа с датой и временем**: Luxon
- **Dev tooling**: TypeScript 7, Nodemon, TSX, Prettier, oxlint (type-aware, `oxlint-tsgolint`), Vitest

### Основные возможности

- Создание турниров через Telegram-бота (модульный wizard) и через admin-панель
- Обязательная привязка турнира к площадке (`venue`)
- Выбор столов только в рамках выбранной площадки
- Четыре формата сетки: `single_elimination`, `double_elimination`, `round_robin`, `groups_playoff`
- Режим случайных пар (`randomAdvancement`) поверх любого формата
- Публичные и приватные турниры (`visibility`), вступление по deep-link приглашению
- Регистрация и отмена регистрации участников, добавление внешних (гостевых) участников из админки
- Проведение матчей с двухфазным подтверждением результата
- Технические результаты для администраторов и судей
- Корректировка результата завершённого матча с откатом зависимых матчей
- Назначение судей на конкретные турниры
- Профиль игрока (имя/фамилия) и его редактирование, статистика, мягкое удаление (анонимизация)
- Telegram-уведомления по ключевым событиям турнира
- Административный веб-интерфейс с JWT-защитой маршрутов
- Защита от флуда (token-bucket rate limiter) на стороне бота и на чувствительных HTTP-маршрутах

---

## Архитектура проекта

Единственный Node-процесс (`src/index.ts`) запускает **одновременно** grammY-бота и Hono
HTTP-сервер на `ADMIN_PORT` (по умолчанию 3000). Бот получает обновления через **вебхук в
production** (Telegram шлёт `POST` на `/api/telegram/webhook/<TELEGRAM_WEBHOOK_SECRET>` того же
Hono-сервера; секрет проверяется и по заголовку `X-Telegram-Bot-Api-Secret-Token` через
`webhookCallback(bot, 'hono', { secretToken })`, grammY отвечает `401` при несовпадении) и через
**long polling в dev**. Режим выбирается по `NODE_ENV === 'production'` в `startBot()`; в dev перед
polling вызывается `deleteWebhook()`. В production Hono дополнительно отдаёт собранные фронтенды,
выбирая их по заголовку `Host` (`pickSiteByHost`, `src/utils/siteByHost.ts`): admin SPA (`admin/dist`)
на хосте `ADMIN_BASE_URL`, статический лендинг (`landing/dist`, Astro) на хосте `LANDING_BASE_URL`
(если задан; неизвестный путь — `404.html` со статусом 404, адрес без `/` — 301 на канонический),
SPA игрока (`app/dist`) — на остальных. HTTP-сервер поднимается **первым**, чтобы admin API был доступен независимо от
состояния бота.

### Структура директорий

```text
cue-bot/
├── src/
│   ├── admin/
│   │   └── server/
│   │       ├── routes/                  # Hono-маршруты admin API (tournaments, matches, users, tables, venues)
│   │       ├── middleware/
│   │       │   └── rateLimit.ts         # IP-based rate limiter для чувствительных маршрутов
│   │       ├── apiTypes.ts              # реэкспорт общих API-типов сервера
│   │       ├── auth.ts                  # роутер входа: /token, /logout, /me
│   │       ├── formats.ts               # форматы турнира (single source of truth)
│   │       ├── tournamentOptions.ts     # допустимые значения maxParticipants/winScore/групп и их валидация
│   │       ├── index.ts                 # сборка Hono-приложения admin API (createAdminServer)
│   │       └── middleware.ts            # requireAdmin (JWT-проверка + re-check роли), signToken, JWT_SECRET
│   ├── bot/
│   │   ├── @types/                      # типы read-моделей для bot/UI/API
│   │   ├── handlers/                    # команды и callback-обработчики grammY (+ helpers/)
│   │   ├── middleware/                  # auth, chatScope, rateLimit middleware бота
│   │   ├── ui/                          # форматирование сообщений и клавиатуры
│   │   ├── sessions/                    # текстовые сессии: реестр, TextSessionStore, guard, единый /cancel и текстовый диспетчер
│   │   ├── wizards/
│   │   │   ├── tournamentCreation/      # wizard создания турнира (flow/renderer/keyboards/stateStore/module/const/d.ts)
│   │   │   └── profileEdit/             # wizard редактирования профиля
│   │   ├── commands.ts                  # наборы команд бота для разных ролей
│   │   ├── guards.ts                    # adminOnly / privateOnly guard-обёртки
│   │   ├── instance.ts                  # создание экземпляра бота
│   │   ├── permissions.ts               # проверка ролей и судейства
│   │   └── types.ts                     # BotContext / SessionData
│   ├── db/
│   │   ├── schema/                      # схемы таблиц Drizzle по файлам
│   │   ├── db.ts                        # ленивый пул PostgreSQL (throw при отсутствии DATABASE_URL)
│   │   ├── schema.ts                    # реэкспорт схем и типов
│   │   └── schemaHelpers.ts             # общие колонки, prodSchema, enumCheck
│   ├── lib/
│   │   └── rateLimiter.ts               # generic token-bucket RateLimiter
│   ├── services/                        # вся бизнес-логика и мутации БД
│   ├── utils/
│   │   ├── constants.ts
│   │   ├── dateTimeHelper.ts
│   │   ├── errors.ts                    # errorMessage() для безопасного извлечения текста ошибки
│   │   └── messageHelpers.ts
│   └── index.ts                         # запуск бота + HTTP-сервера, deep-link, graceful shutdown
├── admin/                               # отдельный Vite/React проект (свой package.json)
│   ├── src/
│   │   ├── components/
│   │   ├── lib/
│   │   └── pages/
│   ├── package.json
│   └── vite.config.ts
├── app/                                 # сайт игрока: отдельный Vite/React проект
├── landing/                             # лендинг: статический Astro-сайт
├── packages/
│   └── ui/                              # дизайн-система @cue-bot/ui (Cue DS)
│       ├── src/styles/                  # tokens.css (цвета/радиусы/тени, обе темы), base.css, components.css
│       ├── src/classes.ts               # рецепты классов без React (buttonClass, badgeClass, …)
│       ├── src/theme.ts                 # resolveTheme / useThemeSync (data-theme на <html>)
│       ├── src/*.tsx                    # React-компоненты (Button, Modal, Tabs, Avatar, Logo, …)
│       └── showcase/                    # витрина (npm run dev:ui)
├── audit/                               # исторический отчёт аудита (snapshot)
├── scripts/                             # сиды и вспомогательные скрипты (check-design-tokens.mjs — проверка токенов)
├── TECHNICAL_DOCUMENTATION.md
├── CHANGELOG.md
├── README.md
├── drizzle.config.ts
├── .oxlintrc.json
├── nodemon.json
├── package.json
└── tsconfig.json
```

### Слои приложения

1. **Telegram Bot / Admin SPA**
   Бот работает через grammY, admin-панель — через React SPA.

2. **Transport Layer**
   Входящие Telegram-сообщения и callback query обрабатываются в `src/bot/handlers/*`. HTTP-запросы админки обслуживаются через Hono-маршруты в `src/admin/server/routes/*`.

3. **Middleware / Guards**
   - Бот: `rateLimitMiddleware` (флуд-защита, выполняется **первым**, до upsert пользователя) → `authMiddleware` (загружает/создаёт `ctx.dbUser`) → `sessionGuardMiddleware` (блокирует посторонние действия во время wizard'а, завершает мягкую текстовую сессию при уходе в команду/меню) → единый `/cancel` → хендлеры → единый текстовый диспетчер (последним). Guard-обёртки `adminOnly` / `privateOnly` (`src/bot/guards.ts`) и проверки ролей/судейства в `permissions.ts`.
   - Admin API: `secureHeaders()` на всех ответах, CORS для Vite dev-сервера (только в dev), `requireAdmin` на защищённых роутерах (валидирует JWT-cookie и **перепроверяет роль в БД на каждом запросе**), IP-rate-limit на минтинге токена входа.

4. **Service Layer**
   Вся бизнес-логика и мутации БД сосредоточены в `src/services/*` и используются совместно ботом и admin API.

5. **Persistence Layer**
   PostgreSQL + Drizzle ORM. Все таблицы — в схеме `prod` (`prodSchema` в `schemaHelpers.ts`). Схема разбита по сущностям, идентификаторы типизированы как `UUID`.

### Запуск, периодические задачи и graceful shutdown

- HTTP-сервер поднимается раньше бота; `startBot()` ретраит инициализацию (`bot.init` + `setupCommands`) до 5 раз с паузой 5 с — при неудаче admin API продолжает работать без бота.
- Периодические задачи (оба `setInterval` с `.unref()`):
  - очистка просроченных диалоговых сессий (`sweepExpiredDialogSessions`) — раз в час;
  - прунинг неактивных бакетов rate limiter'ов (`botFloodLimiter`, `dashboardLimiter`) — раз в 5 минут.
- Graceful shutdown по `SIGTERM` / `SIGINT`: останавливаются периодические задачи → `bot.stop()` → закрытие HTTP-сервера (с дренированием) → закрытие пула БД. Watchdog на 10 с принудительно завершает процесс, если что-то зависло.

### Команды разработки и сборки

| Команда                     | Назначение                                                |
| --------------------------- | --------------------------------------------------------- |
| `npm run dev`               | бот + Hono API через `nodemon` (:3000)                    |
| `npm run dev:admin`         | Vite dev server для admin SPA (:5173, проксирует /api)    |
| `npm run dev:all`           | Postgres + бот/API + admin Vite + Drizzle Studio          |
| `npm run build`             | сборка серверной части (`tsc` + `tsc-alias` → `build/`)   |
| `npm run build:admin`       | сборка admin SPA → `admin/dist/`                          |
| `npm run dev:landing`       | Astro dev server лендинга (:5175)                         |
| `npm run build:landing`     | сборка лендинга → `landing/dist/` (нужны `LANDING_BASE_URL`, `BOT_USERNAME`) |
| `npm run dev:ui`            | витрина дизайн-системы (:5176)                            |
| `npm start`                 | запуск собранного бота (`node build/index.js`)            |
| `npm run db:up` / `db:down` | запуск / остановка Docker-контейнера PostgreSQL           |
| `npm run db:generate`       | генерация миграции из изменений схемы                     |
| `npm run db:migrate`        | применение миграций                                       |
| `npm run db:studio`         | запуск Drizzle Studio                                     |
| `npm run lint` / `lint:fix` | oxlint с type-aware правилами (+ автопочинка); `lint` также запускает `lint:design` |
| `npm run lint:design`       | проверка дизайн-токенов в `admin/`, `app/`, `landing/`, `packages/ui` |
| `npm run format`            | форматирование через Prettier                             |
| `npm test`                  | unit + integration (Vitest)                               |
| `npm run test:unit`         | только unit-тесты (без БД)                                |
| `npm run test:integration`  | integration-тесты (Postgres через testcontainers, docker) |

### Переменные окружения

| Переменная     | Назначение                                |
| -------------- | ----------------------------------------- |
| `BOT_TOKEN`    | токен Telegram-бота                       |
| `DATABASE_URL` | строка подключения к PostgreSQL           |
| `JWT_SECRET`   | секрет для подписи JWT админки            |
| `ADMIN_PORT`   | порт HTTP API / встроенного admin-сервера |
| `NODE_ENV`     | `development` / `production`              |

### TypeScript-конфигурация

- Два tsconfig: `tsconfig.json` — только для редактора/typecheck (`noEmit`, включает `test/`); `tsconfig.build.json` — эмитящая сборка (`rootDir: src`).
- Alias `@/* -> src/*` (резолвится `tsc-alias` при сборке и `vitest.config.ts` в тестах). NodeNext-импорты указывают `.js`-спецификаторы на `.ts`-исходники.
- TypeScript 7 (нативный `tsc`). В TS 7 `types` по умолчанию `[]`, поэтому ambient-типы (`node`, `vite/client`) перечислены в каждом tsconfig явно.
- Строгий TS, включая `noUncheckedIndexedAccess` и `exactOptionalPropertyTypes`.
- Admin SPA собирается отдельно и использует собственный `admin/tsconfig.json`; API read-model типы шарятся через alias `@server/*`.
- Схемы Drizzle экспортируют не только таблицы, но и прикладные типы (`ITournamentFormat`, `ITournamentWinScore`, `NotificationType` и т.д.).

---

## Модель данных

### Диаграмма базы данных

```mermaid
erDiagram
    users ||--o{ tournaments : creates
    users ||--o{ tournamentParticipants : participates
    users ||--o{ tournamentReferees : referees
    users ||--o{ disqualifications : gets
    users ||--o{ notifications : receives
    users ||--o{ matchCorrections : corrects
    users ||--o{ loginTokens : authenticates
    users ||--o{ federationMembers : organizes

    federations ||--o{ federationMembers : has
    federations ||--o{ tournaments : organizes
    federations ||--o{ venues : owns
    federations ||--o{ groupChats : bound

    venues ||--o{ tables : contains
    venues ||--o{ tournaments : hosts

    tournaments ||--o{ tournamentParticipants : has
    tournaments ||--o{ tournamentReferees : has
    tournaments ||--o{ tournamentTables : uses
    tournaments ||--o{ matches : generates
    tournaments ||--o{ notifications : relates
    tournaments ||--o{ disqualifications : has
    tournaments ||--o{ matchCorrections : has

    tables ||--o{ tournamentTables : assigned
    tables ||--o{ matches : hosts

    matches ||--o{ notifications : relates
    matches ||--o{ matchCorrections : tracked
```

> `dialogSessions` — служебная таблица (namespace+key), не связана внешними ключами с доменными сущностями.

### Описание таблиц

#### users

Пользователи Telegram-бота и admin-панели, а также внешние (гостевые) участники, добавленные из админки.

- `id`: UUID primary key
- `telegram_id`: Telegram ID (`unique`, nullable — у гостевых записей `null`)
- `username`: отображаемый идентификатор (`not null`)
- `phone`, `email`, `name`, `surname`: опциональные поля профиля
- `role`: `user` | `admin` — глобальная роль; `admin` = супер-админ платформы. Роли «организатор» в этой колонке нет: она производная (членство в `federation_members`)
- `city`: город игрока — дефолт фильтра ленты турниров (нормализуется `normalizeCity`)
- `createdByFederationId`: для гостевых записей, созданных организатором из панели — какая федерация их завела (гость попадает в её ростер)
- `organizerUntil`: срок платного права организатора (выдаёт платформенный админ). Пока он в будущем, пользователь может создавать свои организации, а организации, где он `owner`, — новые турниры. `null` — права нет. При слиянии аккаунтов берётся больший срок, при удалении обнуляется
- `maxFederations` (по умолчанию 1), `maxTournamentsPerMonth` (по умолчанию 5): лимиты тарифа организатора — сколько организаций он заводит сам и сколько турниров в календарный месяц суммарно создают организации, где он `owner`. Задаёт платформенный админ; при слиянии аккаунтов берётся больший
- `deletedAt`: маркер мягкого удаления; `null` = активен. При установке строка превращается в tombstone — персональные данные затираются, `telegram_id` обнуляется, запись скрыта из списка админки, но FK-ссылки и история сохраняются (отображается как «Удалённый аккаунт»)
- частичный `unique`-индекс на `username` действует только для записей с непустым `telegram_id` (гостевые записи от него освобождены)

#### federations

Федерация = организатор (ROADMAP M8): любая организация, проводящая турниры — федерация, клуб,
частный организатор. Игроки в федерации **не вступают**: они находят турниры через ленту с
фильтрами по городу и организатору. Турниры/площадки/чаты с `federationId IS NULL` —
«платформенные»: ими распоряжаются только глобальные админы.

- `id`: UUID primary key
- `name`, `city` (`not null`), `description`
- `createdBy`: кто создал запись (`users.id`)

#### federation_members

Команда федерации; «организатор» в системе = пользователь хотя бы с одной строкой здесь.

- PK (`federationId`, `userId`), обе FK с каскадом
- `role`: `owner` (настройки и состав) | `organizer` (турниры). Инвариант «≥1 owner» держит
  `federationService` (`removeMember` / `setMemberRole`)
- судья — не роль федерации, а строка `tournament_referees` на конкретном турнире

#### venues

Площадки проведения турниров.

- `id`: UUID primary key
- `name`: отображаемое название площадки
- `address`: адрес площадки
- `city`: город площадки — единственный источник «города турнира» (`null` только у площадок до M8)
- `federationId`: владелец; `null` = общая (платформенная) площадка — видна всем организаторам, редактируется только админом
- `image`: опциональная ссылка на изображение
- `tablesCount`: вычисляемое поле read-модели API, не хранится в таблице напрямую

#### tables

Физические бильярдные столы.

- `id`: UUID primary key
- `name`: имя стола
- `venueId`: обязательная ссылка на `venues.id`
- стол не может существовать вне площадки

#### tournaments

Турниры.

- `id`: UUID primary key
- `venueId`: обязательная ссылка на площадку проведения (площадка должна быть общей или принадлежать федерации турнира)
- `federationId`: организатор; `null` = платформенный турнир (только глобальные админы). Скоуп организатора — `inArray(federationId, ids)`, `NULL` в него не попадает
- `name`: название турнира (`not null`); `description`, `rules`: опциональные тексты
- `discipline`: сейчас поддерживается `snooker`
- `format`: `single_elimination` | `double_elimination` | `round_robin` | `groups_playoff`
- `randomAdvancement`: режим случайных пар (boolean, default `false`)
- `status`: `draft` → `registration_open` → `registration_closed` → `in_progress` → `completed` / `cancelled`
- `visibility`: `public` (в лентах и анонсах) | `unlisted` (только по прямой ссылке / инвайт-коду, регистрация без приглашения) | `private` (только по приглашению; видят участники, судьи, создатель и организаторы федерации). Default `public`
- `scheduleMode`: `single_day` | `per_match` (default `single_day`)
- `startDate`: опциональная дата старта
- `confirmedParticipants`: число подтверждённых участников, фиксируется при закрытии регистрации
- `maxParticipants`: для SE/DE/RR — одно из `[8, 16, 32, 64, 128]`; для `groups_playoff` хранит производный итог (`groupsCount × participantsPerGroup`)
- `winScore`: одно из `[1, 2, 3, 4, 5]` (default 3) — базовая длина матча турнира
- `stageWinScores`: `jsonb`, переопределение длины матча по стадиям плей-оффа (`final` /
  `semifinal` / `quarterfinal` → значение из `winScores`); `null` или отсутствующий ключ =
  играется до `winScore`. Стадии считаются **от конца сетки**, а не по номеру раунда:
  фактический размер сетки фиксируется лишь при закрытии регистрации
  (`confirmedParticipants`), поэтому номер раунда указывал бы на разную стадию при разной
  явке. Действует только на плей-офф (SE, плей-офф фаза `groups_playoff`, верхняя сетка DE);
  групповые туры, круговик и нижняя сетка DE всегда играются до `winScore`
- `mergeRound`: для double elimination — после какого раунда верхней сетки нижняя сливается в single-elim плей-офф (default 2; `k` = полный double elimination без bracket reset); игнорируется для прочих форматов
- `groupsCount` / `participantsPerGroup` / `qualifiersPerGroup` / `groupDraw`: конфигурация `groups_playoff` (`null` для остальных форматов); `groupDraw` = `snake` | `random`
- `inviteCode`: 16-символьный `unique`-код для вступления по deep-link
- `createdBy`: ссылка на пользователя, создавшего турнир
- read-модель турнира дополняется полем `venueName`

#### tournamentParticipants

Связь пользователя с турниром.

- составной ключ: `tournamentId + userId`
- `status`: `pending` | `confirmed` | `cancelled`
- `seed`: позиция в сетке, назначается перед стартом турнира
- хранит историю регистрации до генерации матчей

#### tournamentReferees

Назначенные судьи турнира.

- составной ключ: `tournamentId + userId`
- используется для выдачи расширенных прав на матчи конкретного турнира

#### tournamentTables

Связь турнира со столами.

- составной ключ: `tournamentId + tableId`
- `position`: порядок столов внутри турнира
- перед записью проверяется, что все столы принадлежат выбранной площадке турнира

#### matches

Матчи турнира.

- `round` / `position`: координаты матча в сетке
- `player1Id` / `player2Id`: участники матча (nullable до заполнения сетки)
- `player1IsWalkover` / `player2IsWalkover`: признак прохода без игры (bye)
- `winnerId`: победитель матча
- `player1Score` / `player2Score`: счёт матча
- `winScore`: длина **этого** матча, материализуется один раз при генерации сетки из
  `tournaments.winScore` + `tournaments.stageWinScores` (см. `createMatches`). `null` =
  играется до турнирного `winScore` — так выглядят все строки, созданные до M2-11, все
  групповые матчи и вся нижняя сетка DE. Читать только через `winScoreForMatch`
  (`src/services/matchService.ts`), не обращаясь к `tournament.winScore` напрямую
- `status`: `scheduled` | `in_progress` | `pending_confirmation` | `completed` | `cancelled`
- `scheduledAt` / `startedAt` / `completedAt`: временные метки этапов матча
- `phase`: `group` | `playoff` (default `playoff`); значение `group` пишется только для группового этапа `groups_playoff`
- `groupIndex`: индекс группы для матчей группового этапа
- `bracketType`: тип сетки (строка, default `winners`; для double elimination также `losers` / `grand_final`)
- `nextMatchId` / `nextMatchPosition`: ссылка на следующий матч и слот (`player1` / `player2`)
- `losersNextMatchPosition` / `losersNextMatchSlot`: маршрут проигравшего в нижнюю сетку (double elimination)
- `tableId`: стол, на котором идёт матч (`on delete set null`)
- `queueOrder` (`queue_order`): порядок в очереди на столы, задаётся админом; `null` = не задан (такие матчи идут после упорядоченных, по `round, position`)
- `reportedBy` / `confirmedBy`: участники двухфазного подтверждения результата
- `isTechnicalResult` / `technicalReason`: признак и причина технического исхода
- `isCorrected` / `correctionReason`: признак и причина ручной корректировки результата

#### matchCorrections

История ручных корректировок результатов матчей.

- `matchId`: исправленный матч
- `tournamentId`: турнир матча
- `correctedBy`: кто внёс исправление
- `reason`: причина корректировки
- `previousPlayer1Score` / `previousPlayer2Score` / `previousWinnerId`: значения до исправления
- `newPlayer1Score` / `newPlayer2Score` / `newWinnerId`: значения после исправления
- `affectedMatchIds`: массив матчей ниже по сетке, сброшенных как следствие смены победителя

#### notifications

Уведомления, сохраняемые перед отправкой через Telegram.

- `type`: `registration_confirmed`, `registration_rejected`, `bracket_formed`, `match_reminder`, `result_confirmation_request`, `result_confirmed`, `tournament_results`, `new_registration`, `participant_limit_reached`, `result_dispute`, `match_result_pending`, `disqualification`, `tournament_invitation`, `tournament_cancelled`
- `title` / `message`: заголовок и текст уведомления
- `isSent` / `sentAt`: было ли сообщение реально отправлено в Telegram и когда
- `isRead`: было ли уведомление отмечено как прочитанное
- уведомление может ссылаться на турнир и/или матч (`on delete set null`)

#### loginTokens

Одноразовые URL-токены для входа в admin-панель без ручного ввода кода.

- `token`: 32-символьный hex-токен (primary key)
- `userId`: владелец токена (`on delete cascade`)
- `expiresAt`: TTL (5 минут); токен удаляется при первом использовании

#### dialogSessions

Персистентное диалоговое / wizard-состояние бота (заменяет module-level in-memory `Map`'ы — состояние переживает рестарт процесса).

- составной ключ: `namespace + key`
- `namespace`: разделяет независимые хранилища (`tc` | `profile-edit` | `invite` | `match-schedule` | `match-report-frames`); источник истины — регистрации `registerTextSession` (`src/bot/sessions/`)
- у пользователя не больше одной текстовой сессии: старт новой атомарно удаляет остальные
- `key`: как правило, Telegram userId строкой
- `data`: jsonb-полезная нагрузка
- `expiresAt`: TTL, обновляется при каждой записи; чтения фильтруют просроченное, периодический sweep удаляет его из таблицы

#### disqualifications

Факты дисквалификации участников.

- `tournamentId`: турнир, в рамках которого произошла дисквалификация
- `userId`: дисквалифицированный пользователь
- `disqualifiedBy`: кто установил дисквалификацию
- `reason`: причина дисквалификации

---

## Схемы пользовательских путей

### 1. Первый запуск бота

```text
/start
  -> rateLimitMiddleware (флуд-защита)
  -> authMiddleware
    -> поиск пользователя по telegram_id
    -> создание пользователя с ролью user, если записи нет
    -> обновление username
    -> добавление ctx.dbUser в контекст
  -> установка набора команд по роли (admin / referee / user)
  -> приветствие + главное меню
  -> если payload = join_<code> — вступление в турнир по приглашению
```

### 2. Создание турнира в Telegram-боте

Команда `/create_tournament` запускает модульный wizard из `src/bot/wizards/tournamentCreation/`.

Шаги мастера (последовательность зависит от выбранного формата):

1. Ввод названия турнира
2. Ввод даты старта
3. Выбор площадки
4. Выбор дисциплины
5. Выбор формата
6. Параметры формата (число участников / `winScore`; для double elimination — `mergeRound`; для `groups_playoff` — число групп, участников в группе, выходящих и тип жеребьёвки)
7. Необязательная длина матча по стадиям плей-оффа (пропускается для `round_robin`)
8. Опциональный выбор столов площадки

Особенности:

- состояние wizard хранится в таблице `dialog_sessions` через `TextSessionStore` (namespace `tc`) — переживает рестарт процесса; TTL обновляется при каждой записи
- выбор площадки обязателен
- если у площадки нет столов, шаг выбора столов завершается через `tc:tables_skip`
- создание завершается вызовом `createTournamentDraft()` и сохранением турнира в статусе `draft`
- `/cancel` (единый для всех текстовых сессий) очищает активную сессию создания
- текст на шагах с кнопками получает подсказку выбрать вариант кнопкой

### 3. Создание турнира в admin SPA

Создание происходит через модалку создания турнира.

Порядок работы формы:

1. Загрузка площадок (`venuesApi.list()`)
2. Обязательный выбор `venueId`
3. Фильтрация списка столов по выбранной площадке
4. Отправка `POST /api/tournaments` (для `groups_playoff` поля групп валидируются вместе через `validateGroupConfig`)
5. Сервер вызывает `createTournamentDraft()` и возвращает read-модель турнира

Если площадок нет, UI блокирует создание турнира и предлагает перейти к маршруту `/venues`.

### 4. Жизненный цикл турнира

```text
draft
  -> registration_open
    -> registration_closed
      -> in_progress
        -> completed

Любой турнир, который ещё не ушёл в проведение, может быть переведён в cancelled.
Удаление разрешено только для draft/cancelled.
```

`in_progress` и `completed` устанавливаются только через выделенные потоки старта и
автозавершения, а не ручным PATCH-ом статуса.

При старте турнира (`startTournamentFull`):

1. Проверяется минимальное число участников (`canStartTournament`)
2. Участникам назначаются `seed`
3. `bracketGenerator` строит сетку (с учётом формата и `randomAdvancement`)
4. `matchService.createMatches()` создаёт матчи и связи `nextMatchId`
5. Статус турнира меняется на `in_progress`
6. Участники получают уведомления

### 5. Регистрация участника

```text
/tournaments -> карточка турнира
  -> reg:join:{tournamentId}
    -> проверка статуса турнира
    -> атомарная регистрация с проверкой лимита (advisory lock на турнир)
    -> запись в tournamentParticipants
```

Отмена идёт через `reg:cancel:{tournamentId}`. Вступление по ссылке-приглашению — через
deep-link `/start join_<code>` (см. путь 1).

### 6. Проведение матча

```text
/my_matches -> карточка матча
  -> match:start:{id}
    -> status = in_progress
  -> match:report:{id}
    -> выбор счёта (match:score:{id}:{p1}:{p2})
    -> status = pending_confirmation
  -> match:confirm:{id}
    -> status = completed
    -> advanceWinner()
  -> match:dispute:{id}
    -> статус возвращается в in_progress
```

`match:start` игрок может нажать только в режиме `per_match`; в `single_day` матчи стартуют
через вызов к столу (ниже), а вручную их начинает лишь админ или судья.

### 6a. Вызов к столу и неявка (`single_day`)

Свободный стол не стартует матч, а **вызывает** игроков (`assignTableAndCall`): матч остаётся
`scheduled`, получает `tableId`, `calledAt` и `callDeadlineAt` (`MATCH_CALL_TIMEOUT_MS`,
10 мин, `src/services/matchCall.const.ts`). Вызванный матч держит стол и занимает обоих игроков,
как идущий (`findBusyPlayerIds`): их не вызовут за другой стол ни в этом, ни в другом турнире.
Ручная бронь стола админом (`setMatchTable`) идёт без вызова (`calledAt` = null) и ждёт
ручного старта.

```text
стол освободился -> assignTableAndCall -> «Вас вызывают к столу» обоим
  -> match:ready:{id} («Я у стола», markPlayerReady) от обоих -> status = in_progress
  -> или судья: match:start:{id}
дедлайн прошёл -> processOverdueCalls (таймер раз в минуту, src/index.ts)
  -> алерт судьям турнира (нет судей -> создателю турнира), повторный пинг неявившимся
  -> судья выбирает:
     match:noshow:{id}:{1|2}  -> тех. поражение «Неявка соперника» (noShowTechnicalLoss)
     match:postpone:{id}      -> стол уходит следующему матчу, матч возвращается в очередь
                                 со своим queueOrder, неявившиеся помечаются отсутствующими
     match:extend:{id}        -> +5 мин к дедлайну, алерт перевзводится
```

Состояние вызова хранится в БД (`player1ReadyAt` / `player2ReadyAt`, `noShowAlertedAt`):
алерт уходит ровно один раз, в том числе через рестарт. Автоматически ничего не засчитывается.

**Отсутствующие.** `tournamentParticipants.absentSince` ставят «Отложить» и тех. поражение за
неявку (если у игрока ещё есть матчи). Пока отметка стоит, `getNextReadyMatch` пропускает матчи
игрока. Снимает её `participant:present:{tournamentId}` («Я на месте»), подтверждение явки
или админ (`POST /api/tournaments/:id/participants/:userId/present`). После снятия свободные
столы сразу заполняются.

### 7. Технический результат

Администратор или назначенный судья может установить технический результат:

- `match:tech:{id}` — открыть меню выбора победителя
- `match:tech_win:{id}:{playerIndex}:{reason}` — установить победителя (`playerIndex` = `1` | `2`)
- победителю засчитывается счёт `winScore:0`, где `winScore` — длина **этого** матча
  (`matches.winScore ?? tournaments.winScore`, см. `winScoreForMatch`)
- матч завершается без двухфазного подтверждения, далее вызывается `advanceWinner()`
- если передан `botApi`, оба игрока получают уведомление «Технический результат»
- для неявки к столу — `match:noshow:{id}:{absentSlot}` / `noShowTechnicalLoss()` (см. 6a)

### 8. Завершение турнира

Если у завершённого матча нет `nextMatchId`, `matchService.advanceWinner()` вызывает `completeTournament()`.

Результат:

- турнир получает статус `completed`
- освобождается стол матча, если он был назначен
- участникам рассылаются итоговые уведомления

### 9. Управление ролями

Модель прав — `src/services/authz.ts` (чистые предикаты + `*AsUser` с загрузкой фактов):

- **платформенный админ** (`users.role = 'admin'`) — видит и правит всё, включая платформенные
  ресурсы (`federationId IS NULL`), глобальные роли и удаление пользователей;
- **владелец / организатор** федерации (`federation_members.role`) — **administer** на турниры
  своей федерации (жизненный цикл, участники, удаление, судьи) и на её площадки; владелец
  дополнительно управляет настройками и составом;
- **судья** (`tournament_referees`) — только **manage** (матчи, инвайты, пульт), без
  administer: судья по-прежнему не открывает регистрацию и не стартует турнир.

**Право организатора — платная опция.** Самостоятельно стать организатором нельзя: платформенный
админ выдаёт пользователю срок (`users.organizerUntil`, панель → пользователь → «Право
организатора»). Пока срок действует, пользователь создаёт свои организации (`/new_federation`,
`POST /api/federations`; не больше `users.maxFederations`, по умолчанию одну). Организация «активна», пока хотя бы у одного её
владельца срок не истёк (`activeUntil` = максимум `organizerUntil` владельцев): только в активной
можно создать новый турнир (`createTournamentDraft` → `assertFederationActive`). По истечении
текущие турниры доигрываются, команда сохраняет доступ к панели. Владелец по-прежнему бесплатно
добавляет в свою организацию организаторов; права платформенного админа от срока не зависят.

**Лимит турниров в месяц.** `users.maxTournamentsPerMonth` (по умолчанию 5) — тариф владельца,
считается суммарно по всем его организациям за календарный месяц (время сервера) по
`tournaments.createdAt`; удалённые турниры место освобождают, платформенные турниры не
считаются. Турнир в организации разрешён, если запас остался хотя бы у одного владельца с
действующим правом. Проверка — `assertTournamentQuota` внутри транзакции `createTournamentDraft`
под advisory-lock по владельцам (параллельные создания лимит не превышают); мастер в боте
проверяет заранее (`getTournamentQuotaError`) при выборе организатора. Лимиты и текущее
использование видны админу в карточке «Право организатора», владельцу — в `/my_federations`.

Вход в панель управления (`requireStaff`) открыт админам, членам хотя бы одной федерации и
обладателям действующего права организатора; `requireAdmin` остаётся на ролях, праве
организатора, удалении пользователей и удалении федераций.

- `/new_federation` — создать свою организацию (нужно действующее право организатора; владелец = автор)
- `/my_federations` — состав, добавление организатора по `@username`
- `/set_admin @username` — назначить администратора (только админ)
- `/remove_admin @username` — снять роль администратора (только админ)
- `/assign_referee {tournament_id} @username` — назначить судью турнира (админ или организатор его федерации)
- `/remove_referee {tournament_id} @username` — снять судью турнира

---

## API и команды бота

### Команды для пользователей

| Команда            | Назначение                  |
| ------------------ | --------------------------- |
| `/start`           | регистрация и приветствие   |
| `/help`            | как пользоваться ботом      |
| `/tournaments`     | список турниров             |
| `/my_tournaments`  | турниры пользователя        |
| `/my_matches`      | активные матчи пользователя |
| `/me`              | профиль и статистика        |
| `/tournament [id]` | карточка турнира            |

### Команды для судей

| Команда            | Назначение                             |
| ------------------ | -------------------------------------- |
| `/referee_matches` | матчи турниров, где пользователь судья |

> Управление участниками (подтверждение / отклонение заявок) доступно админам не отдельной командой, а инлайн-кнопкой из карточки турнира (`adm:pending_list`).

### Команды для организаторов

Доступны членам хотя бы одной федерации (`organizerCommands`); первый шаг мастера
создания — выбор организации (пропускается, если она одна).

| Команда                   | Назначение                                       |
| ------------------------- | ------------------------------------------------ |
| `/create_tournament`      | запуск мастера создания турнира                  |
| `/delete_tournament [id]` | удаление своего турнира в статусе `draft` / `cancelled` |
| `/my_federations`         | мои организации: состав, добавить организатора   |
| `/assign_referee`         | назначить судью своего турнира                   |
| `/remove_referee`         | снять судью своего турнира                       |
| `/dashboard`              | одноразовая ссылка на панель управления          |
| `/cancel`                 | отменить текущее действие (любую текстовую сессию) |

### Команды для администраторов

Все команды организатора плюс:

| Команда         | Назначение                 |
| --------------- | -------------------------- |
| `/set_admin`    | выдать роль администратора |
| `/remove_admin` | снять роль администратора  |

> `/dashboard` ограничен per-admin лимитом (1 запрос в 30 с) через `dashboardLimiter`, чтобы таблица `login_tokens` не наполнялась спамом.

### Регистрация / обработчики бота

Каждый файл в `src/bot/handlers/` экспортирует grammY-`Composer<BotContext>`; все регистрируются по порядку через `bot.use(...)` в `src/index.ts`:
`menuHandlers`, `roleCommands`, `inviteCommands`, `tournamentCommands`, `registrationCommands`, `matchCommands`, `adminParticipantCommands`, `helpCommands`, `profileCommands`. Команды `start` и `dashboard` зарегистрированы непосредственно в `src/index.ts`.

### Callback Query паттерны

#### Регистрация

- `reg:join:{tournamentId}`
- `reg:cancel:{tournamentId}`
- `reg:full:{tournamentId}`

#### Управление турниром

- `tournament_info:{id}`
- `tournament_open_reg:{id}`
- `tournament_close_reg:{id}`
- `tournament_start:{id}`
- `tournament_start_confirm:{id}`
- `tournament_delete_confirm:{id}`
- `tournament_delete:{id}`
- `tournament_delete_cancel`

#### Управление участниками (админ)

- `adm:pending_list:{tournamentId}` — открыть список заявок
- `adm:c:{key}` — подтвердить заявку
- `adm:r:{key}` — отклонить заявку
- `adm:rm:{key}` — снять подтверждённого участника

#### Wizard создания турнира (префикс `tc:`)

- `tc:venue:{venueId}`
- `tc:discipline:{value}`
- `tc:format:{value}`
- `tc:participants:{n}`
- `tc:winscore:{n}`
- `tc:tables_toggle:{tableId}`
- `tc:tables_all`
- `tc:tables_done`
- `tc:tables_skip`

> Параметры формата `groups_playoff` и `mergeRound` для double elimination выбираются дополнительными `tc:`-шагами. Wizard редактирования профиля использует собственный префикс и namespace `profile-edit`.

#### Матчи

- `match:view:{id}`
- `match:start:{id}`
- `match:report:{id}`
- `match:score:{id}:{p1}:{p2}`
- `match:confirm:{id}`
- `match:dispute:{id}`
- `match:waiting:{id}` — индикатор ожидания подтверждения соперника
- `match:tech:{id}` — меню технического результата
- `match:tech_win:{id}:{playerIndex}:{reason}` (`playerIndex` = `1` | `2`)

#### Сетка

- `bracket:view:{tournamentId}`

#### Главное меню

- `menu:tournaments` — открыть список турниров (кнопка онбординга)
- прочие пункты меню (`🎱 Мои матчи`, `📋 Турниры`, `👤 Профиль`) — reply-keyboard кнопки, обрабатываемые через `hears`, а не callback

### Admin API (Hono)

`secureHeaders()` применяется ко всем ответам (включая статику SPA). В dev для `/api/*`
включается CORS на `http://localhost:5173`. Защищённые роутеры применяют `requireStaff`
(админ или организатор) ко всем своим маршрутам; ресурсы скоупятся по федерациям актора
(`adminUser.federationIds`): чужой турнир/матч отдаёт 404, общие площадки для организатора
read-only, список пользователей — ростер его федераций. `requireAdmin` — точечно (роли,
удаление пользователей, удаление федераций). Открыты `/api/auth/*` и `/api/health`. Маршрут минтинга токена входа дополнительно ограничен IP-rate-limit (10/мин).

#### Служебные маршруты и аутентификация

- `GET /api/health`
- `GET /api/auth/token?t={token}` — обмен одноразового токена на JWT-cookie (rate limit по IP)
- `POST /api/auth/logout` — удаление cookie
- `GET /api/auth/me` — проверка сессии: `{ user, isPlatformAdmin, federations: [{id,name,city,role}], playerUrl }`; `playerUrl` — ссылка «Сайт игрока» (`PUBLIC_BASE_URL` в production, `http://localhost:5174` в dev)

#### Федерации

- `GET /api/federations` — админ: все со счётчиками; организатор: свои с ролью
- `POST /api/federations` (`{name, city, description?, ownerUsername?}`; владельца может задать только админ, остальные создают только себе и только при действующем праве организатора)
- `GET /api/federations/:id`, `PATCH /api/federations/:id` (owner / админ), `DELETE /api/federations/:id` (админ; 409 при турнирах/площадках)
- `GET /api/federations/:id/members`, `POST /api/federations/:id/members` (`{username|userId, role}`), `PATCH|DELETE /api/federations/:id/members/:userId` (last-owner → 409)
- `GET /api/federations/:id/chats`, `POST|DELETE /api/federations/:id/chats/:chatId/bind` — привязка групповых чатов к анонсам федерации

#### Турниры

- `GET /api/tournaments` (`?federationId=<uuid>|platform` — фильтр внутри скоупа)
- `GET /api/tournaments/:id`
- `POST /api/tournaments` (body `+ federationId`: организатор — обязательно своя; админ — `null` = платформенный)
- `PATCH /api/tournaments/:id` (редактирование черновика)
- `PATCH /api/tournaments/:id/status`
- `POST /api/tournaments/:id/start`
- `DELETE /api/tournaments/:id`
- `GET /api/tournaments/:id/tables`
- `GET /api/tournaments/:id/standings` — групповая таблица для `groups_playoff` (для остальных форматов пусто)
- `GET /api/tournaments/:id/participants`
- `POST /api/tournaments/:id/participants` (`user` или внешний `external`-участник)
- `PATCH /api/tournaments/:id/participants/:userId` (confirm / reject)
- `DELETE /api/tournaments/:id/participants/:userId`
- `PATCH /api/tournaments/:id/participants/:userId/seed`
- `POST /api/tournaments/:id/participants/seeds/randomize`
- `POST /api/tournaments/:id/participants/:userId/present` (снять отметку «отсутствует»)
- `GET /api/tournaments/:id/stats`

#### Матчи

- `GET /api/matches/tournament/:tournamentId`
- `PUT /api/matches/tournament/:tournamentId/queue` (порядок очереди на столы, body `{ matchIds }`)
- `GET /api/matches/tournament/:tournamentId/busy-elsewhere` (игроки очереди, занятые в другом турнире)
- `GET /api/matches/tournament/:tournamentId/stats`
- `GET /api/matches/:id`
- `POST /api/matches/:id/start`
- `POST /api/matches/:id/report`
- `POST /api/matches/:id/confirm`
- `POST /api/matches/:id/dispute`
- `POST /api/matches/:id/technical`
- `POST /api/matches/:id/postpone` (вызванный матч: отдать стол следующему, неявившихся отметить отсутствующими)
- `POST /api/matches/:id/extend-call` (+5 мин к дедлайну явки)
- `POST /api/matches/:id/no-show` (тех. поражение за неявку, body `{ absentSlot: 1 | 2 }`)
- `POST /api/matches/:id/correct/preview` (dry-run корректировки)
- `POST /api/matches/:id/correct` (корректировка результата с откатом сетки)
- `POST /api/matches/:id/advance` (повторное продвижение победителя)
- `PUT /api/matches/:id/table` (назначить / сменить / снять стол)

#### Пользователи

- `GET /api/users` (`?federationId=`, `?q=@username`): админ — все; организатор — ростер своих федераций (участники их турниров, команда, заведённые гости) без контактов
- `GET /api/users/:id`
- `GET /api/users/:id/stats`
- `PATCH /api/users/:id` (профиль: имя / фамилия / город; организатор — только гостей своей федерации)
- `PATCH /api/users/:id/role` (только админ)
- `PATCH /api/users/:id/organizer` (`{until: ISO | null}`; только админ) — выдать, продлить или снять право организатора; при выдаче бот присылает уведомление и меню организатора
- `GET /api/users/:id/organizer/usage` (только админ) — `{federations, maxFederations, tournamentsThisMonth, maxTournamentsPerMonth}`
- `PATCH /api/users/:id/organizer/limits` (`{maxFederations?, maxTournamentsPerMonth?}`, целые ≥ 0, хотя бы одно; только админ) — лимиты тарифа организатора
- `DELETE /api/users/:id` (мягкое удаление — анонимизация; только админ)
- `POST /api/users/:id/referee`
- `DELETE /api/users/:id/referee/:tournamentId`

#### Площадки и столы

- `GET /api/venues` (организатор — общие + свои)
- `POST /api/venues` (`city` обязателен; `federationId`: организатор — своя, админ — `null` = общая)
- `PATCH /api/venues/:id`
- `DELETE /api/venues/:id`
- `GET /api/tables`
- `POST /api/tables`
- `DELETE /api/tables/:id`

---

## Бизнес-логика

Вся бизнес-логика и мутации БД живут в `src/services/*` и используются совместно ботом и admin API.

### tournamentService

Ключевой сервис работы с турнирами **и участниками** (отдельного `participantService` нет).

- `createTournamentDraft(input)` / `updateTournamentDraft(id, input)`
  - проверяют существование площадки, дедуплицируют `tableIds`, валидируют их через `validateTableIdsForVenue()`
  - в транзакции создают/обновляют турнир и записи в `tournamentTables`
  - возвращают read-модель турнира с `venueName`
- `getTournament(id)` / `getTournaments(opts)` читают турниры через `LEFT JOIN venues`
- `canStartTournament(id)` / `canDeleteTournament` / `canEditTournament` / `canTransitionTournamentStatus` — проверки переходов и предусловий
- `updateTournamentStatus` / `cancelTournament` / `closeRegistrationWithCount(id)` — управление статусом (последний фиксирует число подтверждённых участников)
- `completeTournament(id)` переводит турнир в `completed`
- `deleteTournament(id)`
- участники: `registerParticipant()` (атомарная, с проверкой лимита под advisory lock), `confirmParticipant()`, `rejectParticipant()`, `deleteParticipant()`, `setParticipantSeed()`, `randomizeSeeds()`, `assignRandomSeeds()`
- приглашения: `ensureInviteCode()` / `getTournamentByInviteCode(code)`

### tableService

Сервис работы со столами и их привязками.

- `getTables()` — все столы; `getTablesByVenue(venueId)` — столы площадки
- `getTournamentTables(tournamentId)` / `setTournamentTables(tournamentId, tableIds)`
- `validateTableIdsForVenue(tableIds, venueId)` — защита от выбора столов чужой площадки

### venueService

Сервис работы с площадками.

- `getVenues()` / `getVenue(id)` возвращают площадки вместе с `tablesCount`
- `createVenue`, `updateVenue`, `deleteVenue` используются admin API

### userService

Сервис работы с пользователями, ролями и профилем.

- поиск пользователя по `telegram_id` / `username`, выдача и снятие роли `admin`, назначение и снятие судейства (`tournamentReferees`)
- `toApiUser(user)` — явный allow-list полей для отдачи в API
- `updateUserProfile(userId, fields)` — обновление имени/фамилии с валидацией; ошибки — через `ProfileValidationError`; нормализация значений — `normalizeProfileValue()`
- `anonymizeUser(userId)` — мягкое удаление: затирает персональные данные, обнуляет `telegram_id`, ставит `deletedAt`, удаляет токены входа и диалоговые сессии (запись отображается как «Удалённый аккаунт»)

### userStatsService

Статистика игрока для команды `/me`, профиля и страницы пользователя в админке.

- `getUserMatchStats(userId)` — сыгранные матчи, победы, поражения; фреймы (выиграно/проиграно по счёту матчей, без техрезультатов); очки снукера и макс. брейк по `match_frames` (только завершённые матчи, `null`, если данных нет). Win-rate и разницы считают клиенты
- `getUserCompletedTournaments(userId, limit)` — история последних турниров с признаком победителя

### matchService

Сервис матча и прохода по сетке.

- `createMatches(tournamentId, bracket)` создаёт матчи и вторым проходом связывает `nextMatchId`
- `startMatch(id)` / `reportResult(id, reporterId, p1, p2)` / `confirmResult(id, confirmerId)` / `disputeResult(id, userId)` — двухфазный поток результата
- `setTechnicalResult(...)` — техническая победа
- `advanceWinner()` — продвижение победителя по сетке; на финале вызывает `completeTournament()`
- управление столами: `onTableFreed()` / `fillFreeTables()`, `assignTableAndCall()` (вызов к столу, см. «Вызов к столу и неявка»), `setMatchTable()`
- очередь на столы: `getNextReadyMatch()` выбирает первый готовый ожидающий матч (оба игрока известны, на месте и не заняты — не играют и не вызваны к другому столу) в порядке `queueOrder, round, position`; `setMatchQueue(tournamentId, matchIds)` — админ задаёт порядок всех ожидающих матчей (`scheduled` без стола), только в идущем турнире не в режиме `per_match`
- завершение матча освобождает игроков и для других идущих турниров: `advanceWinner()` после своего `onTableFreed()` заполняет свободные столы турниров, где эти игроки ждут в очереди; `getQueuePlayersBusyElsewhere(tournamentId)` — кто из ожидающих сейчас играет в другом турнире (для вкладки «Очередь»)
- `previewCorrection(id, p1, p2)` — dry-run корректировки; `correctMatchResult(...)` — исправление завершённого матча с откатом зависимых матчей в `scheduled` и пере-продвижением нового победителя (запись в `matchCorrections`); `resyncAdvancement(id)` — идемпотентное восстановление продвижения
- `getMatchStats(tournamentId)` — агрегаты для UI

### matchCallService

Вызов к столу и неявка (`single_day`), см. «Вызов к столу и неявка».

- `markPlayerReady(matchId, userId)` — «Я у стола»; второй подтвердивший стартует матч (условный UPDATE, ровно один переход)
- `processOverdueCalls(api)` — таймер: алерт судье по просроченным вызовам, идемпотентно через `noShowAlertedAt`
- `postponeCalledMatch(matchId)`, `extendCall(matchId)`, `noShowTechnicalLoss(matchId, absentSlot, byId)` — решения судьи
- `markParticipantPresent(tournamentId, userId)` — снять отметку «отсутствует» и заполнить свободные столы

### randomBracketAdvancement

Race-safe случайное продвижение для турниров с включённым `randomAdvancement`: победитель матча определяется случайно вместо реального счёта.

### tournamentStartService

Оркестратор старта турнира. Порядок работы `startTournamentFull()`:

1. Получение турнира и участников
2. Назначение `seed`
3. Построение сетки (с учётом формата и `randomAdvancement`)
4. Создание матчей
5. Перевод турнира в `in_progress`
6. Отправка стартовых уведомлений

### bracketGenerator

Генератор сетки.

- поддерживает `single_elimination`, `double_elimination`, `round_robin`, `groups_playoff`
- для double elimination учитывает `mergeRound`; опция `randomAdvancement` доступна для применимых форматов
- для `groups_playoff` строит групповой этап (round-robin внутри групп, матчи помечаются `phase: 'group'` + `groupIndex`) и плей-офф из вышедших; жеребьёвка групп — `snake` или `random` (`groupsCount` / `participantsPerGroup` / `qualifiersPerGroup`)
- bye-слоты помечаются флагами `player1IsWalkover` / `player2IsWalkover`; матчи с автопроходом сразу создаются в статусе `completed`
- предоставляет хелперы (`getBracketStats()`, `getRoundName()`, `calculateRounds()`, `getNextPowerOfTwo()`) для bot/admin UI

### groupPhaseService / standingsService / bracketReadService

Слой `groups_playoff` и сборки read-модели сетки.

- `groupPhaseService.getGroupStandings(tournamentId)` — загружает матчи группового этапа и считает таблицу
- `groupPhaseService.getGroupFramePoints(tournamentId)` — суммы очков по фреймам (`match_frames`) на каждый матч группового этапа; матч отсутствует в карте, если пофреймовой разбивки нет
- `standingsService` — чистая логика без обращений к БД: `computeAllStandings()` (таблицы групп) и `clinchedUserIds()` (кто уже обеспечил выход)
- порядок тай-брейков в группе: победы → личные встречи среди равных → разница фреймов → **разница очков** → выигранные фреймы → сид
- разница очков участвует в сортировке только при `GroupStanding.pointsComplete` — когда у всех сыгранных матчей группы есть фреймы. Структурные walkover'ы (пустой слот) исключение: они дают 0 очков всем поровну. Матч без фреймов между реальными игроками (техпоражение, агрегатный ввод счёта, админская правка — она удаляет фреймы) закрывает ворота для всей группы, и таблица ведёт себя ровно как до M2-8. Тот же флаг управляет показом колонки «Очки» в боте, админке и игровом вебе
- `bracketReadService.getBracketReadModel(tournamentId)` — собирает read-модель сетки: турнир, матчи, статистику, карту игроков, число раундов, групповые таблицы

### notificationService

Сервис записи и отправки уведомлений.

- `createNotification()` создаёт запись и возвращает `UUID`
- `sendNotification()` отправляет сообщение через Telegram API и помечает уведомление отправленным
- `createAndSendNotification()` объединяет запись и отправку
- отдельные методы покрывают события регистрации, матча, турнира, приглашения, отмены и дисквалификации (Markdown экранируется через общий хелпер)

### dialogSessionStore

Персистентное хранилище диалоговых / wizard-сессий поверх таблицы `dialog_sessions`.

- `PgSessionStore<T>` — generic namespaced key-value store с TTL; `claim` — эксклюзивный старт (в транзакции под advisory-lock удаляет сессии ключа в других namespace и пишет свою), `replace` — обновление только существующей сессии (без вставки)
- `findActiveDialogSession()` — активная сессия ключа среди namespace одним запросом
- `sweepExpiredDialogSessions()` — удаление просроченных строк (вызывается периодически из `src/index.ts`)

### timeoutService

Сервис таймаутов матчей/подтверждений (точечная логика автозавершений).

### Утилиты времени и ошибок

- `src/utils/dateTimeHelper.ts` — разбор и форматирование дат через Luxon: Unix-секунды/миллисекунды, ISO/RFC 2822/HTTP/SQL и пользовательские строки (`dd.MM.yyyy`, `dd.MM.yyyy HH:mm`, `yyyy-MM-dd`, `dd/MM/yyyy` и смежные). Все даты нормализуются к UTC; формат по умолчанию — `dd.LL.yyyy HH:mm`.
- `src/utils/errors.ts` — `errorMessage(e)`: безопасное извлечение текста из пойманного исключения. Хендлеры и admin-роуты, ловящие исключение, **обязаны** использовать его, а не `JSON.stringify(error)` (последний сериализует `Error` в `"{}"`).

### Middleware и Guards

#### rateLimitMiddleware (бот)

- token-bucket флуд-защита (`botFloodLimiter`), выполняется **первой**, до `authMiddleware`, чтобы спам отбрасывался до per-update upsert пользователя

#### authMiddleware (бот)

- ищет пользователя по `telegram_id`, создаёт нового с ролью `user`, обновляет `username`, кладёт `ctx.dbUser` в контекст grammY

#### Текстовые сессии (бот, `src/bot/sessions/`)

- каждый флоу, ждущий произвольный текст (создание турнира, приглашение, профиль, время матча, ввод фреймов), регистрируется через `registerTextSession`; у пользователя активна максимум одна такая сессия
- `sessionGuardMiddleware`: во время blocking-сессии (wizard: `tc`, `invite`, `profile-edit`) блокирует чужие callback'и, команды и кнопки меню, пропуская свой callback-префикс, текст и `/cancel`; мягкую сессию (время матча, фреймы) завершает, когда пользователь уходит в команду или меню
- единый `/cancel` завершает активную сессию (её `onEnd`) и отвечает её `cancelReply`
- единый `message:text`-диспетчер (регистрируется последним) отдаёт текст активной сессии

#### adminOnly / privateOnly / permissions (бот)

- `src/bot/guards.ts` оборачивает обработчики проверками роли админа и приватного чата
- `permissions.ts` проверяет роль администратора и судейство для турнир-специфичных действий

#### requireAdmin (admin API)

- читает `admin_token` из cookie, валидирует JWT, **на каждом запросе заново проверяет роль пользователя в БД**, кладёт `adminUser` в контекст Hono

#### createIpRateLimit (admin API)

- IP-based token-bucket лимитер (`src/admin/server/middleware/rateLimit.ts`), применяется на минтинге токена входа (`GET /api/auth/token`, 10/мин) и на входе по коду (`/api/auth/request-code`, `/api/auth/verify-code`); основан на общем `RateLimiter` из `src/lib/rateLimiter.ts`

---

## Админ-панель

### Аутентификация

Основной способ — беспарольный вход по коду на почту, как на сайте игрока:

1. `POST /api/auth/request-code` `{email}` выпускает 6-значный код (`email_login_codes`, TTL 10 мин,
   5 попыток) для **любого** адреса и всегда отвечает `200 {data:{ok:true}}`: ни существование адреса,
   ни роль не раскрываются, в том числе по времени ответа. Коды и пер-email лимит
   (`emailCodeLimiter`, 3 шт. + 1/5 мин) общие с `/api/app/auth`.
2. `POST /api/auth/verify-code` `{email, code}` проверяет код и находит пользователя по
   **подтверждённой** email-identity (`findActiveEmailUser`; новый пользователь не создаётся).
   Неверный код, отсутствующая identity и удалённый аккаунт дают одинаковый
   `400 'Неверный или просроченный код'`. Если код верный, но роль не `admin`, ответ `403`.
   При успехе выдаётся `admin_token` (24 ч).
3. Лимиты по IP: request 10/15 мин, verify 20/15 мин. В production оба маршрута отвечают 404,
   если `Host` не совпадает с хостом `ADMIN_BASE_URL`, чтобы `admin_token` не оказался на
   публичном хосте игрока.

Чтобы входить по коду, Telegram-пользователю нужна подтверждённая email-identity. Привязать
почту можно двумя способами: на сайте игрока (`POST /api/app/auth/email/request-code` →
`/email/verify`) или в боте (`/me` → «📧 Привязать почту», текстовая сессия `email-link`: адрес →
код из письма). Оба пути вызывают `emailLinkService` (`requestEmailLinkCode` /
`confirmEmailLink` → `linkEmailToUser`). Адрес, уже занятый другим аккаунтом, отклоняется;
объединить аккаунты можно только на сайте, через привязку Telegram с последующим слиянием.
Кроме пер-email лимита действует пер-юзер лимит запросов кода (`emailLinkUserLimiter`,
5 в час). Он нужен потому, что у бота нет пер-IP анти-флуда.

Дополнительно работают одноразовые URL-токены. Они нужны админам без привязанной почты:

1. Админ в боте вызывает `/dashboard`
2. Бот создаёт запись в `login_tokens` (32-символьный hex, TTL 5 минут) и присылает WebApp-кнопку со ссылкой `…/api/auth/token?t={token}`
3. `GET /api/auth/token` валидирует токен, удаляет его (одноразовый), перепроверяет роль `admin` и выдаёт JWT в HttpOnly-cookie `admin_token` (24 ч)
4. Минтинг ограничен per-admin (`dashboardLimiter`, 1/30 с) и по IP на стороне HTTP (10/мин)

Альтернативный вход — кнопка «Админка» на сайте игрока (видна при `isAdmin` в
`/api/app/auth/me`). Сессии сайта (`app_token`) и админки (`admin_token`) раздельные —
host-only cookie на разных хостах, — поэтому кнопка вызывает
`POST /api/app/auth/admin-link` (`requireUser`, роль `admin`, лимит `adminLinkLimiter`
3 шт. + 1/20 с), который выпускает тот же `login_tokens`-токен (TTL 60 с) и возвращает URL
редима `${ADMIN_BASE_URL}/api/auth/token?t=…` (в dev — `http://localhost:5173`); фронт
переходит по нему. Обратно — обычная
ссылка «Сайт игрока» на `PUBLIC_BASE_URL` (в dev — `http://localhost:5174`).

### Дизайн-система (Cue DS)

Интерфейс админки, сайта игрока и лендинга собран из одного пакета `@cue-bot/ui`
(`packages/ui`, подключается как исходники TypeScript — отдельной сборки нет). Руководство —
`packages/ui/README.md`, витрина — `npm run dev:ui`.

- **Токены** (`src/styles/tokens.css`): Tailwind v4 `@theme`. Стандартная палитра отключена
  (`--color-*: initial`), поэтому цвет можно взять только из токена; имя одно для класса и
  переменной (`bg-surface-2` ↔ `var(--color-surface-2)`). Светлые значения лежат в `@theme`,
  тёмные переопределяются в `:root[data-theme='dark']`.
- **Классы компонентов** (`src/styles/components.css`): `btn`, `field`, `card`, `badge`, `alert`,
  `chip`, `tabs`, `segmented`, `nav-item`, `data-table`, `modal-*`. Это общий контракт:
  React-компонент `Button` и Astro-компонент лендинга выставляют одни и те же классы
  (рецепты — `src/classes.ts`).
- **Тема** (`src/theme.ts`): `useThemeSync()` в корне SPA ставит `data-theme` на `<html>` —
  схема Telegram внутри Mini App (только при непустом `initData`), иначе `prefers-color-scheme`.
  В `index.html` каждого SPA есть pre-paint скрипт с той же логикой. Лендинг фиксирует
  `data-theme="dark"` в разметке.
- **Проверка** (`scripts/check-design-tokens.mjs`, `npm run lint:design`): падает на классах
  палитры Tailwind, литеральных цветах и устаревших переменных в коде сайтов. Исключение —
  комментарий `ds-allow` в той же строке.

### Основные страницы SPA

Актуальные маршруты приложения:

- `/tournaments` — список турниров и создание черновиков
- `/tournaments/:id` — карточка турнира, участники, матчи, столы, статистика, групповые таблицы
- `/matches/:id` — карточка матча и ручное управление результатом
- `/venues` — управление площадками
- `/users` — управление ролями, профилем (имя/фамилия), судейством, мягкое удаление
- `/` и неизвестные маршруты редиректят на `/tournaments`

### Особенности UI создания турнира

- форма требует обязательный `venueId`
- список столов появляется только после выбора площадки
- при смене площадки выбранные столы очищаются
- для `groups_playoff` поля групп валидируются совместно (`validateGroupConfig`)
- если у площадки нет столов, турнир всё равно можно создать
- если площадок нет вообще, форма не даёт отправить запрос

---

## Особенности реализации

- **Единый процесс**: один Node-процесс запускает grammY-бота и Hono API; в production Hono отдаёт собранную SPA. HTTP-сервер поднимается раньше бота, старт бота ретраится.
- **Персистентные текстовые сессии**: состояние мастеров и текстовых флоу хранится в таблице `dialog_sessions` (`TextSessionStore` поверх `PgSessionStore`), переживает рестарт процесса; просроченное чистится периодическим sweep'ом. Активная сессия определяется единственным запросом в `textSessionRegistry`.
- **Модульные wizard'ы**: `tournamentCreation/` (flow/renderer/keyboards/stateStore/module/const) и `profileEdit/`; диспетчеризация текста, `/cancel` и guard — через `src/bot/sessions/` по namespace и callback-префиксу.
- **Четыре формата + случайные пары**: SE/DE/RR/`groups_playoff`; `randomAdvancement` — отдельный boolean-флаг поверх формата (а не отдельный формат).
- **Корректировка результатов**: завершённый матч можно пересчитать (`correctMatchResult`); при смене победителя зависимые матчи откатываются, история пишется в `matchCorrections`, есть dry-run (`previewCorrection`) и идемпотентное восстановление (`resyncAdvancement`).
- **Rate limiting**: общий token-bucket (`src/lib/rateLimiter.ts`) используется и в боте (флуд-защита, лимит `/dashboard`), и в HTTP (лимит минтинга токена входа); неактивные бакеты периодически прунятся.
- **Мягкое удаление пользователей**: `anonymizeUser` ставит `deletedAt`, затирает персональные данные и обнуляет `telegram_id`, сохраняя историю и FK-ссылки.
- **Венью-first модель турнира**: турнир не может существовать без площадки, выбор столов ограничен её контекстом.
- **Read model**: bot/admin UI работают не с raw-записью, а с обогащёнными моделями (`venueName`, групповые таблицы, статистика).
- **Разделённые соглашения об ошибках**: сервисы с user-facing исходами (`matchService`) возвращают `{ success, error }`; `canStartTournament` → `{ canStart, error }`; `tournamentService` бросает `Error`. Ловящие исключение используют `errorMessage(e)`.
- **UTC-нормализация дат** через Luxon и `DateTimeHelper`.
- **Type-safe UUID**: UUID типизированы на уровне схем Drizzle, сервисов и Hono-маршрутов; все таблицы — в схеме `prod`.
- **Path alias**: серверный код использует `@/*`, SPA шарит API-типы через `@server/*`.
- **JWT re-check**: admin middleware не доверяет только payload токена и перепроверяет роль в БД на каждом запросе.
- **Безопасность HTTP**: `secureHeaders()` на всех ответах; CORS — только в dev для Vite.
