import { bot, useWebhook } from './bot/instance.js';
import {
  authMiddleware,
  chatScopeMiddleware,
  sessionGuardMiddleware,
  rateLimitMiddleware,
  botFloodLimiter,
} from './bot/middleware/index.js';
import {
  sessionCancelCommand,
  textSessionDispatcher,
} from './bot/sessions/textSessionMiddleware.js';
import { RateLimiter } from './lib/rateLimiter.js';
import {
  roleCommands,
  tournamentCommands,
  registrationCommands,
  inviteCommands,
  adminParticipantCommands,
  matchCommands,
  helpCommands,
  profileCommands,
  federationCommands,
  menuHandlers,
  groupCommands,
} from './bot/handlers/index.js';
import {
  joinViaInvite,
  parseStartPayload,
} from './bot/handlers/inviteCommands.js';
import { showTournamentDetails } from './bot/handlers/tournamentCommands.js';
import { getTournamentByInviteCode } from './services/tournamentService.js';
import { sendOnboarding } from './bot/handlers/helpCommand.js';
import {
  setupCommands,
  setAdminCommands,
  setOrganizerCommands,
  setRefereeCommands,
  setUserCommands,
} from './bot/commands.js';
import { canOrganize, getUserRefereeTournaments } from './bot/permissions.js';
import { buildMainMenuKeyboard } from './bot/ui/mainMenu.js';
import { createAdminServer } from './admin/server/index.js';
import { serve, type ServerType } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import type { MiddlewareHandler } from 'hono';
import { InlineKeyboard } from 'grammy';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import {
  landingSlashRedirect,
  pickSiteByHost,
  type SiteKind,
} from './utils/siteByHost.js';
import { db } from './db/db.js';
import { sweepExpiredDialogSessions } from './services/dialogSessionStore.js';
import {
  emailCodeLimiter,
  sweepExpiredEmailLoginCodes,
} from './services/emailLoginCodeService.js';
import { emailLinkUserLimiter } from './services/emailLinkService.js';
import { processOverdueCalls } from './services/matchCallService.js';
import { setAnnouncementRefresher } from './services/announcementRefresh.js';
import { refreshRegistrationAnnouncement } from './services/groupBroadcastService.js';
import { MATCH_CALL_SWEEP_INTERVAL_MS } from './services/matchCall.const.js';
import { errorMessage } from './utils/errors.js';
import { assertMailConfigured } from './services/mailService.js';
import { adminLinkLimiter } from './app/server/routes/auth.js';
import { createLoginToken } from './services/userService.js';

// Flood protection runs first so spam is dropped before authMiddleware's per-update
// user upsert (a DB transaction) ever runs.
bot.use(rateLimitMiddleware);
// Отсекает групповые апдейты ДО upsert'а пользователя в authMiddleware.
bot.use(chatScopeMiddleware);
bot.use(authMiddleware);
// Текстовые сессии (src/bot/sessions/): guard блокирует посторонние действия во
// время wizard'а и завершает мягкую сессию при уходе в команду/меню.
bot.use(sessionGuardMiddleware);
// Группы обслуживаются здесь; всё, что ниже, рассчитано на личку.
bot.use(groupCommands);
// Единственный /cancel — раньше всех хендлеров, чтобы его никто не перехватил.
bot.use(sessionCancelCommand);
bot.use(menuHandlers);
bot.use(roleCommands);
bot.use(inviteCommands);
bot.use(tournamentCommands);
bot.use(registrationCommands);
bot.use(matchCommands);
bot.use(adminParticipantCommands);
bot.use(helpCommands);
bot.use(profileCommands);
bot.use(federationCommands);

bot.command('start', async (ctx) => {
  if (!ctx.from) return;
  const chatId = ctx.from.id;

  if (ctx.dbUser.role === 'admin') {
    await setAdminCommands(bot, chatId);
  } else if (await canOrganize(ctx)) {
    await setOrganizerCommands(bot, chatId);
  } else {
    const refereeTournamentIds = await getUserRefereeTournaments(ctx.dbUser.id);
    if (refereeTournamentIds.length > 0) {
      await setRefereeCommands(bot, chatId);
    } else {
      await setUserCommands(bot, chatId);
    }
  }

  const name = ctx.dbUser.name ?? ctx.dbUser.username;
  await ctx.reply(`Привет, ${name}!`, {
    reply_markup: buildMainMenuKeyboard(),
  });

  // Deep-link invite: /start join_<code>
  const payload = parseStartPayload(ctx.match);
  if (payload?.kind === 'join') {
    const tournament = await getTournamentByInviteCode(payload.code);
    if (tournament) {
      await joinViaInvite(ctx, tournament);
      return;
    }
    await ctx.reply('Приглашение недействительно или турнир не найден.');
    return;
  }

  // Deep-link из анонса в групповом чате: /start t_<tournamentId>.
  // showTournamentDetails сама грузит турнир и проверяет доступ, а карточка,
  // которую она рисует, уже несёт кнопку «Участвовать» (reg:join) — своего кода
  // регистрации здесь не нужно.
  if (payload?.kind === 'tournament') {
    await showTournamentDetails(ctx, payload.tournamentId);
    return;
  }

  await sendOnboarding(ctx);
});

// Stricter cooldown on token minting (1 per 30s per admin) so the loginTokens table
// can't be spammed full. Admin-only command, so this is bloat protection, not anti-abuse.
const dashboardLimiter = new RateLimiter({ capacity: 1, refillPerSec: 1 / 30 });

// Base URL of the public (player) deployment and the Telegram webhook. Required in
// production (validated in startBot before setWebhook); unused in dev, which uses
// long polling and an HTTPS tunnel for web_app testing (see README).
const publicBaseUrl = process.env.PUBLIC_BASE_URL;

// Base URL of the admin deployment (a separate subdomain). Drives the /dashboard
// login link, the Host-based static dispatch, and the /token redirect shim. Required
// in production (validated at startup below); unused in dev, where Node serves no
// static and the shim is prod-gated.
const adminBaseUrl = process.env.ADMIN_BASE_URL;

// Base URL of the static landing (landing/, Astro). Optional: when unset, nothing
// is served from landing/dist and every non-admin host gets the player SPA.
const landingBaseUrlRaw = process.env.LANDING_BASE_URL?.trim();
const landingBaseUrl = landingBaseUrlRaw === '' ? undefined : landingBaseUrlRaw;

/**
 * Middleware for the landing host: 301 to the canonical slash-terminated URL,
 * static files (hashed `/_astro/*` assets cached for a year), and a 404 page with
 * a real 404 status. Reads 404.html once; a missing build is logged, not fatal,
 * so the bot and the other sites still start.
 */
function landingHandlers(landingDist: string): {
  static: MiddlewareHandler;
  notFound: MiddlewareHandler;
} {
  if (landingBaseUrl && !existsSync(join(landingDist, 'index.html'))) {
    console.error(
      `LANDING_BASE_URL задан, но лендинг не собран (${landingDist}) — выполните npm run build:landing`,
    );
  }
  const files = serveStatic({
    root: landingDist,
    onFound: (path, c) => {
      if (path.includes('/_astro/')) {
        c.header('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  });
  let notFoundHtml: string | undefined;
  return {
    static: async (c, next) => {
      const target = landingSlashRedirect(c.req.path);
      if (target && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
        const query = new URL(c.req.url).search;
        return c.redirect(`${target}${query}`, 301);
      }
      return files(c, next);
    },
    notFound: (c) => {
      notFoundHtml ??= existsSync(join(landingDist, '404.html'))
        ? readFileSync(join(landingDist, '404.html'), 'utf8')
        : 'Not Found';
      return Promise.resolve(c.html(notFoundHtml, 404));
    },
  };
}

bot.command('dashboard', async (ctx) => {
  if (!(await canOrganize(ctx))) {
    return;
  }

  // ADMIN_BASE_URL is required in production (enforced at startup); if it's unset
  // we're in dev, where the HTTPS web_app link wouldn't work anyway (use dev:login).
  if (!adminBaseUrl) {
    await ctx.reply('Панель управления недоступна: ADMIN_BASE_URL не задан.');
    return;
  }

  if (!dashboardLimiter.hit(ctx.dbUser.id).allowed) {
    await ctx.reply('Не так часто. Попробуйте через минуту.');
    return;
  }

  const token = await createLoginToken(ctx.dbUser.id, 5 * 60 * 1000);

  const url = `${adminBaseUrl}/api/auth/token?t=${token}`;

  const keyboard = new InlineKeyboard().webApp(
    'Открыть панель управления',
    url,
  );
  await ctx.reply('Ссылка действительна 5 минут', { reply_markup: keyboard });
});

// Единственный текстовый хендлер — ПОСЛЕДНИМ: команды и кнопки меню уже
// обработаны выше, сюда доходит только произвольный текст для активной сессии.
bot.use(textSessionDispatcher);

bot.catch((err) => {
  console.error('Bot error:', err);
});

const MAX_BOT_START_RETRIES = 5;
const BOT_START_RETRY_DELAY_MS = 5000;

// Режим получения обновлений ботом (webhook/polling) — общий флаг из bot/instance.ts:
// его же читает admin/server при монтировании вебхук-роута, иначе grammY подменяет bot.start
// заглушкой и polling падает. Отдача статики SPA завязана на NODE_ENV и флагом не затрагивается.

// bot.start() резолвится только при bot.stop(), а его внутренний polling уже сам
// ретраит транзиентные ошибки. Незакрытый зазор — начальная инициализация
// (getMe / setMyCommands / setWebhook), поэтому ретраим именно её, а сам polling не ждём.
// Полный набор типов апдейтов, которые потребляет бот. Сверено по всем
// .on/.command/.callbackQuery/.hears в src/: больше ничего не слушается.
// Задаём явно не потому, что что-то сломано (my_chat_member входит в дефолт
// grammY), а потому что для вебхука Telegram помнит ПРОШЛУЮ настройку — любой
// давний curl или staging-деплой мог её сузить незаметно.
// Добавили слушателя нового типа — допишите его сюда.
const ALLOWED_UPDATES = [
  'message',
  'callback_query',
  'my_chat_member',
] as const;

async function startBot() {
  for (let attempt = 1; attempt <= MAX_BOT_START_RETRIES; attempt++) {
    try {
      await bot.init();
      await setupCommands(bot);

      if (useWebhook) {
        const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
        if (!webhookSecret) {
          console.error(
            'TELEGRAM_WEBHOOK_SECRET не задан — вебхук не настроен, бот не получает обновления.',
          );
          return;
        }
        if (!publicBaseUrl) {
          console.error(
            'PUBLIC_BASE_URL не задан — вебхук не настроен, бот не получает обновления.',
          );
          return;
        }
        const webhookUrl = `${publicBaseUrl}/api/telegram/webhook/${webhookSecret}`;
        await bot.api.setWebhook(webhookUrl, {
          secret_token: webhookSecret,
          drop_pending_updates: false,
          allowed_updates: [...ALLOWED_UPDATES],
        });
        console.log(
          `Бот @${bot.botInfo.username} запущен (webhook на ${publicBaseUrl})`,
        );
        return;
      }

      // Dev: перед polling снимаем возможный вебхук, иначе Telegram отвергнет getUpdates (409).
      await bot.api.deleteWebhook();
      void bot
        .start({
          allowed_updates: [...ALLOWED_UPDATES],
          onStart: (info) => {
            console.log(`Бот @${info.username} запущен`);
          },
        })
        .catch((err: unknown) => {
          console.error('Long polling остановлен с ошибкой:', err);
        });
      return;
    } catch (err) {
      console.error(
        `Не удалось запустить бота (попытка ${String(attempt)}/${String(MAX_BOT_START_RETRIES)}):`,
        err,
      );
      if (attempt < MAX_BOT_START_RETRIES) {
        await sleep(BOT_START_RETRY_DELAY_MS);
      }
    }
  }

  console.error(
    'Бот не запустился после всех попыток; admin API продолжает работать без бота.',
  );
}

let server: ServerType | undefined;
let dialogSessionSweep: ReturnType<typeof setInterval> | undefined;
let rateLimitSweep: ReturnType<typeof setInterval> | undefined;
let matchCallSweep: ReturnType<typeof setInterval> | undefined;

const DIALOG_SESSION_SWEEP_INTERVAL_MS = 60 * 60 * 1000; // раз в час
const RATE_LIMIT_SWEEP_INTERVAL_MS = 5 * 60 * 1000; // раз в 5 минут

async function start() {
  // Валидируем почтовое окружение до старта: в проде без SMTP вход по коду молча
  // не работал бы (см. assertMailConfigured), поэтому падаем громко на старте.
  assertMailConfigured();

  // Поднимаем HTTP-сервер первым, чтобы admin API был доступен независимо от бота.
  const app = createAdminServer();

  // Serve the built frontends in production, dispatching by Host header (see
  // pickSiteByHost): the admin SPA (admin/dist) on the admin subdomain, the static
  // landing (landing/dist) on the LANDING_BASE_URL host when it is set, the player
  // SPA (app/dist) on everything else (the public host). nginx just proxy_pass'es
  // every vhost here and MUST forward the original Host (proxy_set_header Host
  // $host), otherwise every request falls through to the player SPA.
  //
  // Resolve dist paths from this module's location instead of process.cwd() so
  // static serving works regardless of the launch directory (S1-7). '../admin/dist'
  // and '../app/dist' are correct from both build/index.js and the dev src/index.ts.
  //
  // Registered here — AFTER createAdminServer() mounted /api/* and the telegram
  // webhook — so those precede these '/*' catch-alls (Hono matches in order).
  if (process.env.NODE_ENV === 'production') {
    if (!adminBaseUrl) {
      throw new Error(
        'ADMIN_BASE_URL environment variable is required in production',
      );
    }
    const here = dirname(fileURLToPath(import.meta.url));
    const adminDist = resolve(here, '../admin/dist');
    const appDist = resolve(here, '../app/dist');
    const landingDist = resolve(here, '../landing/dist');
    const hosts = {
      adminHost: new URL(adminBaseUrl).host,
      landingHost: landingBaseUrl ? new URL(landingBaseUrl).host : undefined,
    };

    // Pick the per-site middleware by Host header. Typed as MiddlewareHandler so
    // `c`/`next` line up with what serveStatic returns.
    const byHost =
      (handlers: Record<SiteKind, MiddlewareHandler>): MiddlewareHandler =>
      (c, next) =>
        handlers[pickSiteByHost(c.req.header('host'), hosts)](c, next);

    const landing = landingHandlers(landingDist);
    app.use(
      '/*',
      byHost({
        admin: serveStatic({ root: adminDist }),
        app: serveStatic({ root: appDist }),
        landing: landing.static,
      }),
    );

    // SPA fallback: serve the matching dist's index.html for client-side routes.
    // The landing is a static multi-page site — unknown paths are a real 404.
    app.get(
      '/*',
      byHost({
        admin: serveStatic({ path: join(adminDist, 'index.html') }),
        app: serveStatic({ path: join(appDist, 'index.html') }),
        landing: landing.notFound,
      }),
    );
  }

  const port = Number(process.env.ADMIN_PORT ?? 3000);
  server = serve({ fetch: app.fetch, port });

  // Периодически удаляем просроченные диалоговые сессии и коды входа, чтобы
  // таблицы не росли (чтения и так фильтруют по времени).
  dialogSessionSweep = setInterval(() => {
    sweepExpiredDialogSessions().catch((err: unknown) => {
      console.error('Ошибка очистки диалоговых сессий:', err);
    });
    sweepExpiredEmailLoginCodes().catch((err: unknown) => {
      console.error('Ошибка очистки кодов входа:', err);
    });
  }, DIALOG_SESSION_SWEEP_INTERVAL_MS);
  dialogSessionSweep.unref();

  // Освобождаем память от неактивных бакетов rate limiter'ов.
  rateLimitSweep = setInterval(() => {
    botFloodLimiter.prune();
    dashboardLimiter.prune();
    emailCodeLimiter.prune();
    emailLinkUserLimiter.prune();
    adminLinkLimiter.prune();
  }, RATE_LIMIT_SWEEP_INTERVAL_MS);
  rateLimitSweep.unref();

  // Неявка к столу: по истечении времени на подтверждение явки уведомляем судью.
  // Состояние в БД (noShowAlertedAt), так что рестарт не теряет и не дублирует алерты.
  matchCallSweep = setInterval(() => {
    processOverdueCalls(bot.api).catch((err: unknown) => {
      console.error('Ошибка проверки неявок:', errorMessage(err));
    });
  }, MATCH_CALL_SWEEP_INTERVAL_MS);
  matchCallSweep.unref();

  // Анонсы в группах правятся на месте по сигналу из сервисов (счётчик
  // участников, статус турнира). Подставляем правку здесь, где есть Api бота.
  setAnnouncementRefresher((tournamentId) =>
    refreshRegistrationAnnouncement(bot.api, tournamentId),
  );

  // E2E-тесты поднимают сервер с фейковым токеном: без бота, чтобы не ждать
  // ретраев getMe и не засорять лог.
  if (process.env.BOT_DISABLED === '1') {
    console.log('BOT_DISABLED=1: бот не запускается, работает только HTTP API');
    return;
  }

  await startBot();
}

start().catch((err: unknown) => {
  console.error('Фатальная ошибка запуска:', err);
  process.exit(1);
});

const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Получен ${signal}, завершаем работу...`);

  // Страховка: если что-то зависнет при остановке, не блокируем выход навсегда.
  const watchdog = setTimeout(() => {
    console.error('Превышено время graceful shutdown, принудительный выход.');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  watchdog.unref();

  // 0. Останавливаем периодические задачи очистки.
  if (dialogSessionSweep) clearInterval(dialogSessionSweep);
  if (rateLimitSweep) clearInterval(rateLimitSweep);
  if (matchCallSweep) clearInterval(matchCallSweep);
  setAnnouncementRefresher(null);

  // 1. Останавливаем приём новых апдейтов от Telegram. При вебхуке останавливать нечего
  //    (polling-цикла нет), а сам вебхук намеренно не снимаем — так Telegram доставит
  //    накопленные обновления после рестарта. Приём новых доставок прекратит server.close().
  if (!useWebhook) {
    try {
      await bot.stop();
      console.log('Бот остановлен');
    } catch (err) {
      console.error('Ошибка при остановке бота:', err);
    }
  }

  // 2. Перестаём принимать новые HTTP-запросы, дожидаемся завершения текущих.
  await new Promise<void>((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    server.close(() => {
      console.log('HTTP-сервер закрыт');
      resolve();
    });
  });

  // 3. Дренируем пул соединений с БД.
  try {
    await db.$client.end();
    console.log('Пул БД закрыт');
  } catch (err) {
    console.error('Ошибка при закрытии пула БД:', err);
  }

  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('Необработанный rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Необработанное исключение:', err);
  process.exit(1);
});
