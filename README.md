# Cue Bot

Telegram бот для автоматизации проведения турниров по бильярду.

## Описание

Cue Bot — это решение для организации и проведения турниров по бильярду через Telegram. Бот автоматизирует процесс регистрации участников, формирования турнирной сетки, ведения протоколов матчей и уведомления игроков.

## Возможности

### Для участников

- **Просмотр текущих турниров** — актуальный список доступных турниров с информацией о формате, датах и количестве участников
- **Регистрация на турнире** — простая процедура записи на участие в турнире
- **Просмотр сетки турнира** — визуализация турнирной сетки с результатами и расписанием
- **Уведомления о предстоящих матчах** — автоматические напоминания о начале игр
- **Внесение счета в протокол** — возможность добавить результат матча с обязательным подтверждением от соперника
- **Web App** — мини-приложение Telegram с интерактивной турнирной сеткой

### Для администраторов

- **Управление турнирами** — создание, редактирование и удаление турниров
- **Управление участниками** — добавление/удаление игроков, работа со списками участников
- **Ручная корректировка** — возможность внести любые изменения:
  - Редактирование счета
  - Дисквалификация участников
  - Технические поражения
  - Перенос матчей
  - Другие административные действия
- **Административная панель** — веб-интерфейс для управления ботом

## Технологии

- **Node.js** — серверная платформа
- **TypeScript** — язык разработки
- **Grammy** — фреймворк для Telegram ботов
- **Hono** — HTTP-сервер для API и раздачи статики
- **Drizzle ORM** — работа с базой данных
- **PostgreSQL** — база данных
- **React + Vite** — фронтенд: административная панель и Telegram Web App
- **Nodemon** — автоматическая перезагрузка при разработке

## Установка

1. Клонируйте репозиторий:

```bash
git clone https://github.com/Vbif322/cue-bot.git
cd cue-bot
```

2. Установите зависимости сервера:

```bash
npm install
```

3. Установите зависимости фронтенда:

```bash
cd admin && npm install && cd ..
```

4. Создайте файл `.env` в корне проекта на основе [`.env.example`](.env.example):

```env
BOT_TOKEN=your_telegram_bot_token_here
DATABASE_URL=postgresql://user:password@localhost:55432/cuebot
JWT_SECRET=your_jwt_secret_here
ADMIN_PORT=3000
NODE_ENV=development

# Вход через Telegram (OIDC) на сайте игрока — см. «Вход через Telegram»:
TELEGRAM_CLIENT_ID=your_oidc_client_id
TELEGRAM_CLIENT_SECRET=your_oidc_client_secret
# redirect_uri, зарегистрированный в BotFather. В dev — origin Vite:
TELEGRAM_REDIRECT_URI=http://localhost:5173/api/app/auth/telegram/callback
```

5. Получить токен можно у [@BotFather](https://t.me/botfather) в Telegram

`TELEGRAM_CLIENT_ID` / `TELEGRAM_CLIENT_SECRET` — выдаёт BotFather (Bot Settings →
Web Login). Наличие `TELEGRAM_CLIENT_ID` включает кнопку входа: публичный
`GET /api/app/config` отдаёт `telegramLoginEnabled`.

## Запуск

### Режим разработки

**Быстрый старт — одна команда поднимает весь стек:**

```bash
npm run dev:all
```

Скрипт автоматически:

1. Поднимает Postgres через `docker compose up -d --wait` — контейнер `cue-bot-postgres`
   создаётся при первом запуске и команда ждёт его healthcheck (`pg_isready`).
2. Параллельно запускает в одном терминале с цветными префиксами:
   - `[api]` — бот + Hono API (порт **3000**)
   - `[web]` — Vite dev сервер для SPA (порт **5173**, проксирует `/api` на 3000)
   - `[db]` — Drizzle Studio (https://local.drizzle.studio)
   - `[login]` — синяя ссылка для входа в админку, печатается через пару секунд после старта
     `[web]` (см. [Вход в админку](#вход-в-админку-локально)); поток одноразовый и завершается сразу.

`Ctrl+C` корректно гасит процессы разом. Контейнер БД остаётся запущенным — повторный `npm run dev:all` стартует за секунды.

### Вход в админку (локально)

Веб-вход устроен через одноразовую ссылку: в проде её выдаёт команда бота `/dashboard` (нужен
HTTPS-домен). Локально это не работает — Telegram не делает localhost-ссылки кликабельными, а
WebApp-кнопки требуют HTTPS. Поэтому для разработки ссылка генерируется командой:

```bash
npm run dev:login                 # первый администратор в БД
npm run dev:login -- @username    # конкретный админ по username
npm run dev:login -- 123456789    # конкретный админ по telegram_id
```

Команда печатает готовую ссылку (`http://localhost:5173/api/auth/token?t=…`, действительна 30 минут) —
открой её в браузере, выставится cookie `admin_token` и откроется админка. `npm run dev:all`
вызывает её автоматически и показывает ссылку синим в потоке `[login]` сразу после старта `[web]`.

Базовый URL можно переопределить через `DEV_LOGIN_URL` (по умолчанию `http://localhost:5173`),
например `DEV_LOGIN_URL=http://localhost:3000 npm run dev:login`, если SPA раздаётся самим API.

> Если в БД ещё нет администратора, назначьте себя: напишите боту `/start`, узнайте свой
> `telegram_id`, затем `UPDATE prod.users SET role='admin' WHERE telegram_id='<ваш_id>';`
> (или `/set_admin <telegram_id>` с другого админского аккаунта). Это платформенный
> супер-админ. Право организатора — платная опция: админ выдаёт его на срок в панели
> (Пользователи → пользователь → «Право организатора»), там же — лимиты тарифа (по умолчанию
> 1 организация и 5 турниров в месяц). После этого пользователь создаёт свою
> организацию (`/new_federation` в боте или «Организации» в панели), и ему открыта панель
> со своими турнирами, площадками и участниками.

**Предпосылки для `dev:all`:**

- Установлены Docker и Docker Compose (плагин `docker compose`). Контейнер `cue-bot-postgres`
  создаётся автоматически из [`docker-compose.yml`](docker-compose.yml) — вручную ничего
  создавать не нужно. Креды берутся из `POSTGRES_*` в `.env` (по умолчанию `user`/`password`/
  `cuebot`) и должны совпадать с `DATABASE_URL`.
- Postgres слушает на хосте `127.0.0.1:55432` (`POSTGRES_PORT`), а не на стандартном 5432, —
  чтобы не конфликтовать с базами других проектов. Если и этот порт занят, поменяйте
  `POSTGRES_PORT` и порт в `DATABASE_URL` (оба значения должны совпадать).
- На Windows + WSL2 (Ubuntu) с Docker внутри WSL используйте `*:wsl`-варианты команд
  (`db:up:wsl`/`db:down:wsl`), а WSL-пользователя добавьте в группу `docker`
  (`sudo usermod -aG docker $USER` + перелогин), иначе команда упадёт на правах сокета.

> **Первый запуск / миграция со старого контейнера `drizzle-postgres`.** Compose использует
> отдельный named volume `cue-bot-pgdata`, поэтому при первом `npm run db:up` база пустая.
> Контейнер на первом старте автоматически создаёт схему `prod`
> ([`docker/initdb/01-create-schema.sql`](docker/initdb/01-create-schema.sql)) — миграции
> сами её не создают. Затем примените схему: `npm run db:migrate`.
>
> Старые данные из `drizzle-postgres` в новый volume не переносятся — dev-БД
> восстанавливается миграциями. Если ваш `.env` создан до перехода на порт 55432, обновите в нём
> `POSTGRES_PORT` и порт в `DATABASE_URL`.

**Отдельные команды (если нужно запустить что-то одно):**

```bash
npm run dev          # только бот + API
npm run dev:admin    # только Vite SPA
npm run db:studio    # только Drizzle Studio
npm run db:up        # поднять контейнер БД (docker compose up --wait)
npm run db:down      # остановить контейнер БД (docker compose stop; данные сохраняются)
npm run dev:login    # ссылка для входа в админку (см. ниже)
```

Integration-тесты (`npm run test:integration`, часть `npm test`) поднимают свой Postgres
через testcontainers и **требуют Docker**. Без Docker пройдут только unit-тесты
(`npm run test:unit`).

E2E-тесты (Playwright, `e2e/`) проводят турнир целиком через браузер: админ работает в
админке, каждый игрок — в своей отдельной браузерной сессии на сайте игрока (регистрация,
«Я у стола», ввод счёта, подтверждение соперником). Играются только матчи, уже вызванные
к столу, — так проверяется и очередь столов. Сценарии: олимпийка, круговая,
double elimination со случайными парами (16 игроков, снукер с вводом по фреймам, 4 стола),
вход по коду из письма. Стек (Postgres в testcontainers, API на :3100,
админка на :5183, сайт игрока на :5184) поднимается сам и не мешает запущенному `dev:all`.
Нужен Docker; перед первым запуском — `npx playwright install chromium`.

```bash
npm run test:e2e                                   # все сценарии, headless
npm run test:e2e:headed -- singleElimination       # смотреть окна игроков
npm run test:e2e:ui                                # интерактивный режим Playwright
```

При падении: отчёт в `playwright-report/` (trace, видео, скриншоты), лог API —
`e2e/.artifacts/server.log`.

### Туннель для Telegram Web App

Для разработки Telegram Web App необходим публичный HTTPS-адрес. Используйте SSH-туннель для проброса локального Vite сервера на сервер:

```bash
ssh -N \
  -o "ServerAliveInterval 30" \
  -o "ServerAliveCountMax 3" \
  -R 8080:localhost:5173 \
  user@your-server
```

После этого Web App будет доступен по вашему публичному адресу (через nginx, проксирующий порт 8080). `allowedHosts` в `vite.config.ts` выставлен в `true`, поэтому туннель с любым доменом принимается.

### Вход через Telegram (OIDC)

На сайте игрока (`app/`) наряду с входом по коду на почту доступен вход через
Telegram по OpenID Connect (Authorization Code Flow + PKCE). Кнопка — обычная
ссылка на `GET /api/app/auth/telegram/start`; бэкенд уводит браузер на
`oauth.telegram.org`, обменивает `code` на `id_token` server-to-server и ставит
сессию. Привязка из профиля — тот же поток с `?link=1`.

Настройка у [@BotFather](https://t.me/botfather) → **Bot Settings → Web Login**:

1. Переключить бота на OpenID Connect Login → получить **Client ID** и
   **Client Secret** → положить в `TELEGRAM_CLIENT_ID` / `TELEGRAM_CLIENT_SECRET`.
2. В **Allowed URLs** добавить:
   - **Trusted Origins** (origin, без пути): прод — `https://<домен>`;
     dev — `http://localhost:5173`.
   - **Redirect URIs** (полный URL): прод —
     `https://<домен>/api/app/auth/telegram/callback`; dev —
     `http://localhost:5173/api/app/auth/telegram/callback` (Vite проксирует
     `/api` на `:3000`). Значение должно совпадать с `TELEGRAM_REDIRECT_URI`.

Подпись `id_token` не проверяется: токен приходит по прямому TLS-каналу с token
endpoint (OIDC Core §3.1.3.7), сверяются `iss`/`aud`/`exp`.

### Сборка проекта

Собрать фронтенд:

```bash
npm run build:admin
```

Собрать серверный код:

```bash
npm run build
```

В продакшене Hono раздаёт все собранные фронтенды одним процессом, выбирая `dist` по
заголовку `Host`: админку (`admin/dist/`) — на админ-хосте (`ADMIN_BASE_URL`), лендинг
(`landing/dist/`) — на хосте `LANDING_BASE_URL` (если задан), сайт игрока (`app/dist/`) —
на любом другом хосте (`PUBLIC_BASE_URL`). nginx для всех хостов делает простой
`proxy_pass` на один и тот же `ADMIN_PORT` и **обязан**
пробрасывать исходный `Host` (`proxy_set_header Host $host`) — иначе Node всегда отдаст
SPA игрока. Готовый конфиг — в `deploy/nginx/` (см. раздел «nginx» ниже).

### Лендинг

Публичная страница продукта с инструкциями для игроков и организаторов — отдельный
workspace `landing/` на [Astro](https://astro.build) (статическая сборка, Tailwind v4,
инструкции в MDX). Живёт на своём хосте `LANDING_BASE_URL` (например, корневой домен,
а сайт игрока — на поддомене).

```bash
npm run dev:landing      # http://localhost:5175
npm run build:landing    # -> landing/dist (нужны LANDING_BASE_URL и BOT_USERNAME в .env)
```

Переменные берутся из корневого `.env` при сборке: `LANDING_BASE_URL` (canonical, sitemap),
`BOT_USERNAME` (ссылки «Открыть бота»), `PUBLIC_BASE_URL` (ссылки на сайт игрока),
`LANDING_CONTACT_URL` (кнопка «Оставить заявку»; пусто — ведёт в бота). После смены любой
из них лендинг нужно пересобрать.

- Новая инструкция — новый файл `landing/src/content/guides/<slug>.mdx` (страница `/<slug>/`,
  оглавление, sitemap и JSON-LD появятся сами; шаги `howTo` во frontmatter должны совпадать
  с заголовками `##` статьи — иначе сборка упадёт).
- Команды бота, форматы и дисциплины лендинг импортирует из `src/` (`src/bot/commands.ts`,
  `src/shared/tournament/*`, `src/utils/constants.ts`) — держите эти модули без побочных
  эффектов.
- Сервер отдаёт на хосте лендинга `404.html` со статусом 404 (а не SPA-фолбэк) и редиректит
  адреса без завершающего `/` на канонические.

### Дизайн-система

Лендинг, сайт игрока и админка выглядят как один продукт: цвета, радиусы, кнопки, карточки,
поля и модалки берутся из общего пакета `packages/ui` (`@cue-bot/ui`, «Cue DS»). Подробное
руководство — [packages/ui/README.md](packages/ui/README.md).

```bash
npm run dev:ui           # витрина токенов и компонентов: http://localhost:5176
npm run lint:design      # проверка: цвета только из токенов (входит в npm run lint)
```

- Цвета задаются только токенами (`bg-surface-2`, `text-ink-muted`, `var(--color-primary)`):
  стандартная палитра Tailwind отключена, hex в коде сайтов запрещён проверкой.
- Кнопка — это `<Button>` из `@cue-bot/ui` (в Astro — `landing/src/components/ui/Button.astro`),
  а не набор утилит. Нужный второму сайту элемент переносится в пакет.
- Сайт игрока и админка поддерживают светлую и тёмную тему (в Telegram — тема клиента,
  в браузере — системная); лендинг всегда тёмный.

### Продакшен: вебхук Telegram

В продакшене (`NODE_ENV=production`) бот получает обновления через **вебхук**, а не long
polling. Дополнительно к базовым переменным задайте в `.env`:

```env
NODE_ENV=production
PUBLIC_BASE_URL=https://example.com          # публичный HTTPS-адрес деплоя (сайт игрока + вебхук)
ADMIN_BASE_URL=https://admin.example.com     # HTTPS-адрес админки (поддомен)
TELEGRAM_WEBHOOK_SECRET=<длинная_случайная_строка>
```

В продакшене `PUBLIC_BASE_URL` и `ADMIN_BASE_URL` **обязательны** (без них бот не настроит
вебхук / статику и сообщит об этом в лог). Подставьте свои реальные адреса.

`ADMIN_BASE_URL` задаёт хост админки: из него строится ссылка команды `/dashboard`,
по `new URL(ADMIN_BASE_URL).host` Node выбирает, какой SPA отдать (диспетчеризация по
`Host`), а старые кнопки «Открыть панель» из истории чатов (вели на `PUBLIC_BASE_URL`)
редиректятся сюда до погашения одноразового токена входа.

При старте бот сам вызывает `setWebhook` на
`https://<PUBLIC_BASE_URL>/api/telegram/webhook/<TELEGRAM_WEBHOOK_SECRET>`. Секрет также
проверяется по заголовку `X-Telegram-Bot-Api-Secret-Token` (грамматика grammY возвращает
`401` при несовпадении). Убедитесь, что nginx проксирует `/api/` на порт `ADMIN_PORT` —
отдельного правила для вебхука не требуется, он живёт под `/api/`.

Проверить: `curl "https://api.telegram.org/bot<TOKEN>/getWebhookInfo"`.

### Продакшен: nginx

Готовый конфиг лежит в `deploy/nginx/cuebot.conf` — три HTTPS-vhost-а (сайт игрока,
админка и лендинг) проксируют на один и тот же `ADMIN_PORT`, а Node выбирает нужный SPA по
заголовку `Host`. Сам домен в репозитории не хранится: `server_name` и пути к
сертификатам вынесены в подключаемые сниппеты, которые вы создаёте на сервере из
образца `deploy/nginx/snippets/host.conf.example`.

```bash
# 1. Сертификаты (или один wildcard *.example.com + example.com)
sudo certbot certonly --nginx -d example.com        # certonly: конфиги правим сами (сниппеты)
sudo certbot certonly --nginx -d admin.example.com

# 2. Сниппеты с реальными хостами (в git НЕ добавляются)
sudo mkdir -p /etc/nginx/snippets
sudo cp deploy/nginx/snippets/host.conf.example /etc/nginx/snippets/cuebot-player-host.conf
sudo cp deploy/nginx/snippets/host.conf.example /etc/nginx/snippets/cuebot-admin-host.conf
sudo cp deploy/nginx/snippets/host.conf.example /etc/nginx/snippets/cuebot-landing-host.conf
# отредактировать все: server_name + пути к сертификатам под свои хосты
# (без лендинга — удалите его server-блок из cuebot.conf)

# 3. Скопировать конфиг (с локальной машины: scp deploy/nginx/cuebot.conf server:/tmp/)
#    и перезагрузить nginx. Копия, а не симлинк: репозитория на сервере нет (см. «Деплой»).
sudo cp /tmp/cuebot.conf /etc/nginx/conf.d/cuebot.conf     # RHEL-подобные (Rocky, Alma, Fedora)
sudo restorecon -v /etc/nginx/conf.d/cuebot.conf           # при SELinux
# Debian/Ubuntu: в /etc/nginx/sites-available/ + симлинк оттуда в sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Ключевой момент — `proxy_set_header Host $host` в обоих `location /` (уже в конфиге):
без него Node не сможет отличить админ-хост от публичного и всегда отдаст SPA игрока.

### Продакшен: деплой

Сборка идёт локально, на сервер уходят только артефакты. Исходников, git и
dev-зависимостей на сервере нет.

```bash
npm run deploy                 # выкатить origin/master (или DEPLOY_REF)
npm run deploy -- <ref>        # любой коммит/ветку/тег, например HEAD
npm run deploy:rollback        # вернуть предыдущий релиз
```

Что происходит (`scripts/deploy.sh` локально, `deploy/remote.sh` на сервере):

1. Коммит выгружается через `git archive` во временную папку. Незакоммиченные правки и
   локальные `dist/` в релиз не попадают. Там выполняется `npm ci`.
2. В этой же копии прогоняются те же проверки, что в CI: `npm run lint`, `tsc --noEmit` и
   `npm run test:coverage` (unit + integration с порогами покрытия). Integration-тестам нужен
   запущенный Docker: без него скрипт остановится сразу, до установки пакетов. Если проверки
   упали, на сервер ничего не уходит. В экстренном случае их можно пропустить:
   `DEPLOY_SKIP_CHECKS=1 npm run deploy`.
3. С сервера читаются только переменные, которые нужны сборке лендинга
   (`PUBLIC_BASE_URL`, `LANDING_BASE_URL`, `BOT_USERNAME`, `LANDING_CONTACT_URL`), так что
   в статику не попадут локальные dev-значения. Затем собираются сервер, админка, сайт
   игрока и лендинг (если на сервере задан `LANDING_BASE_URL`).
4. В архив (~2 МБ) идут `build/`, `admin/dist`, `app/dist`, `landing/dist`, `drizzle/`,
   `package*.json` и `REVISION`. Архив распаковывается в `releases/<дата>-<sha>/`.
5. На сервере: `npm ci --omit=dev` (только рантайм-зависимости), `pg_dump` в `~/backups`,
   миграции (`node build/db/migrate.js`, без drizzle-kit), атомарное переключение симлинка
   `current`, `systemctl restart` и ожидание ответа `/api/health`. Хранятся последние
   `DEPLOY_KEEP` релизов.

Если после рестарта health-check не ответил, скрипт завершится с ошибкой и покажет
`systemctl status`. Откат (`deploy:rollback`) переключает только код: **миграции БД не
откатываются**. Поэтому миграции должны оставаться совместимыми с предыдущей версией кода
или откатываться вручную из бэкапа.

Раскладка на сервере:

```
<DEPLOY_PATH>/
├── node -> node-v24.x-linux-x64   # Node проекта (не глобальный), его используют деплой и юнит
├── shared/.env            # прод-окружение, общее для всех релизов
├── releases/<id>/         # распакованные артефакты + node_modules; .env -> shared/.env
└── current -> releases/<id>
```

**Первичная настройка** (один раз; на сервере нужны `pg_dump` и `curl`, Node ставится в папку
проекта — глобальный не нужен и не мешает другим проектам на машине):

```bash
# локально
cp deploy/deploy.env.example deploy/deploy.env   # DEPLOY_HOST, DEPLOY_PATH, …

# на сервере (переезд со старой схемы «git pull + сборка на сервере»)
mkdir -p <DEPLOY_PATH>/shared
cp <старый checkout>/.env <DEPLOY_PATH>/shared/.env
# Node 24 из официального архива (linux-x64; для ARM — linux-arm64), с проверкой sha256
cd <DEPLOY_PATH>
curl -fsSLO https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt
tarball=$(grep -oE 'node-v24\.[0-9.]+-linux-x64\.tar\.xz' SHASUMS256.txt | head -1)
curl -fsSLO "https://nodejs.org/dist/latest-v24.x/$tarball"
grep " $tarball\$" SHASUMS256.txt | sha256sum -c -
tar -xJf "$tarball" && ln -sfn "${tarball%.tar.xz}" node && rm "$tarball" SHASUMS256.txt
# обновление Node — то же самое; затем systemctl restart
# юнит из deploy/systemd/cuebot.service: WorkingDirectory=<DEPLOY_PATH>/current,
# EnvironmentFile=<DEPLOY_PATH>/shared/.env, ExecStart=<DEPLOY_PATH>/node/bin/node build/index.js
sudo systemctl daemon-reload
```

Затем `npm run deploy` с локальной машины. Старый checkout можно удалить после первого
успешного деплоя, но сначала замените на копию nginx-конфиг, если он был подключён
симлинком из checkout (см. «nginx» выше).

## Структура проекта

```
cue-bot/
├── src/
│   ├── index.ts                  # Точка входа (бот + HTTP сервер)
│   ├── bot/                      # Логика бота (Grammy)
│   ├── db/                       # Drizzle ORM: схема и подключение
│   ├── services/                 # Бизнес-логика (турниры, матчи, уведомления)
│   └── admin/
│       └── server/               # Hono API: роуты, middleware, auth
├── landing/                      # Лендинг (Astro, статическая сборка; инструкции в src/content/guides)
├── admin/                        # React SPA (отдельный Vite проект)
│   ├── src/                      # Исходники фронтенда
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── app/                          # Сайт игрока (React SPA, отдельный Vite проект)
├── packages/
│   └── ui/                       # Дизайн-система @cue-bot/ui: токены, классы, React-компоненты, витрина
├── package.json                  # Зависимости и скрипты сервера
├── tsconfig.json                 # Конфигурация TypeScript (сервер)
└── .env                          # Переменные окружения (не в git)
```

## Разработка

Проект использует TypeScript для типобезопасности и Nodemon для автоматической перезагрузки при изменении файлов в режиме разработки.

Типы API (`src/admin/server/apiTypes.ts`) используются совместно сервером и React-приложением через alias `@server/*` в конфигурации Vite и TypeScript.

## Лицензия

MIT

## Поддержка

Если у вас возникли проблемы или есть предложения по улучшению, создайте [issue](https://github.com/Vbif322/cue-bot/issues) в репозитории проекта.
