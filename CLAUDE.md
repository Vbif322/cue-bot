# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Telegram bot for running billiards tournaments: player registration, bracket generation
(single/double elimination, round-robin), match scheduling, two-phase result confirmation,
and Telegram notifications. Ships with a web admin SPA. **All user-facing strings are in
Russian; there is no i18n framework — hardcode Russian to match.**

## Commands

```bash
# Dev
npm run dev:all        # Postgres (docker) + bot/API + admin Vite + Drizzle Studio, concurrently
npm run dev            # bot + Hono API only (nodemon, :3000)
npm run dev:admin      # admin Vite SPA only (:5173, proxies /api -> :3000)
npm run dev:landing    # landing (Astro) only (:5175); build:landing -> landing/dist
npm run dev:ui         # design-system showcase (:5176) — tokens + components, light and dark

# DB (Drizzle + Postgres via `docker-compose.yml`, container `cue-bot-postgres`)
npm run db:up          # docker compose up --wait; db:down = docker compose stop  (use *:wsl variants under WSL)
npm run db:generate    # generate migration from schema changes
npm run db:migrate     # apply migrations
npm run db:studio      # Drizzle Studio

# Quality
npm run lint           # oxlint, type-aware (lint:fix to autofix) + lint:design; npm run format = prettier --write .
npm run lint:design    # design-token guard for admin/, app/, landing/, packages/ui (see Design system)

# Tests (Vitest)
npm test               # unit + integration
npm run test:unit
npm run test:integration               # spins up a throwaway Postgres via testcontainers (needs docker)
npm run test:unit -- test/unit/services/foo.test.ts   # single file
npm run test:coverage
npm run test:e2e                       # Playwright browser e2e (needs docker; `npx playwright install chromium` once)
npm run test:e2e -- singleElimination  # single spec; test:e2e:headed / test:e2e:ui to watch
```

**E2E** (`e2e/`, Playwright, not Vitest): `setup/globalSetup.ts` boots its own stack — a
testcontainers Postgres, the API (`NODE_ENV=test`, `BOT_DISABLED=1`, no SMTP so login codes land
in `e2e/.artifacts/server.log`) on :3100, admin/app Vite on :5183/:5184 (`VITE_API_PROXY`). Each
user is its own `BrowserContext` with a signed `admin_token`/`app_token` cookie (`e2e/fixtures.ts`;
only `auth.spec.ts` uses the real email-code login — the API rate-limits code requests per IP).
Tests act **only through the UI**; the DB is read as an oracle (`e2e/helpers/tournamentFlow.ts`).
`playOutTournament` plays only matches already called to a table (tables are handed out _after_
the status / result commits, so helpers poll for the call rather than trusting a snapshot), and
page objects wait for the post-success UI state, not for a button to vanish (buttons are
relabelled «Обработка...»/«Отправка…» while a request runs). Selectors are Russian text/roles;
the player's match rows carry `data-match-id`. Double elimination needs ≥8 players; the DE spec
runs 16 snooker players (frame-by-frame reporting) on 4 tables with random pairing.

Build / run:

```bash
npm run build          # tsc (tsconfig.build.json) + tsc-alias -> build/
npm run build:admin    # build admin SPA -> admin/dist/
npm start              # node build/index.js (serves admin/dist when NODE_ENV=production)
npm run deploy         # build locally from `git archive origin/master`, ship artifacts, activate
npm run deploy:rollback
```

**Deploy** (`scripts/deploy.sh` local, `deploy/remote.sh` on the server; settings in the
gitignored `deploy/deploy.env`): the server has no checkout — `releases/<id>/` artifacts,
`shared/.env`, `current` symlink run by systemd. It installs runtime deps only and migrates
with `build/db/migrate.js` (drizzle-orm migrator, same journal as drizzle-kit), so anything
the server runs must not need devDependencies. Landing build-time vars are read from the
server's `shared/.env`. Rollback switches code only, never migrations.

Requires `.env` (see `.env.example`): `BOT_TOKEN`, `DATABASE_URL`, `JWT_SECRET`, `ADMIN_PORT`,
`NODE_ENV`. In production also `PUBLIC_BASE_URL` and `TELEGRAM_WEBHOOK_SECRET` (webhook).

## Architecture

Single Node process (`src/index.ts`) runs **both** the grammY bot and the Hono HTTP server on
`ADMIN_PORT` (default 3000). The bot receives updates via **webhook in production** (Telegram
pushes to `POST /api/telegram/webhook/<TELEGRAM_WEBHOOK_SECRET>` on the Hono server, secret also
verified via the `X-Telegram-Bot-Api-Secret-Token` header) and via **long-polling in dev** —
switched on `NODE_ENV === 'production'` in `startBot()`. In production Hono also serves the built
admin SPA from `admin/dist`.

Request flow (bot): `bot/middleware` → handler `Composer`s → `services/*` → `db`.

- **bot/middleware** (`src/bot/middleware/`): `authMiddleware` looks up/creates the user by
  Telegram id and sets `ctx.dbUser` (relied on everywhere; see custom `BotContext` in
  `src/bot/types.ts`). `sessionGuardMiddleware` (`src/bot/sessions/`) blocks unrelated actions while
  a wizard is active (see _Text sessions_ below).
- **handlers** (`src/bot/handlers/*.ts`): each file exports a grammY `Composer<BotContext>`; all are
  registered in order via `bot.use(...)` in `src/index.ts`. Callback queries are matched by regex.
  Keep handlers thin — delegate to services.
- **services** (`src/services/*.ts`): all business logic and DB mutations live here, shared by both
  the bot and the admin API. Key ones: `bracketGenerator.ts` (single/double-elim/round-robin
  generation, byes/walkovers), `tournamentStartService.ts` (orchestrates seed → bracket → match
  rows → in_progress → notify), `matchService.ts` (report/confirm/dispute/technical + correction
  cascade through downstream matches), `randomBracketAdvancement.ts` (race-safe random advancement
  for `double_elimination_random`).
- **ui** (`src/bot/ui/*.ts`): pure functions building message text + grammY keyboards from data.

### Federations and authorization (M8)

A federation (`federations` + `federation_members`, roles `owner` | `organizer`) is an
organizer entity; players never join one. `users.role` stays `user` | `admin` where `admin`
is the platform super-admin. "Organizer" is derived (≥1 membership). Creating a federation
is a **paid option**: it needs an active `users.organizerUntil` (granted by an admin via
`PATCH /api/users/:id/organizer`), and a federation creates new tournaments only while one
of its owners' grant is active (`assertFederationActive` in `createTournamentDraft`). Plan limits
per user: `users.maxFederations` (default 1, self-service only) and `users.maxTournamentsPerMonth`
(default 5, summed across the owner's federations per calendar month; `assertTournamentQuota`
runs inside the insert transaction under a per-owner advisory lock). `tournaments.federationId`
/ `venues.federationId` / `group_chats.federationId` are nullable: **NULL = platform resource,
admins only** — organizer scopes use `inArray(federationId, ids)` and never match NULL.
All permission logic lives in `src/services/authz.ts`: pure `*With` predicates (unit-tested)
and `*AsUser` loaders. Two levels: **administer** (admin ∨ federation member: lifecycle,
participants, delete) and **manage** (administer ∨ tournament referee: matches, invites).
Bot gates go through `src/bot/permissions.ts` (`canAdministerTournament`, `canManageTournament`,
`canOrganize`) and `guards.ts` (`adminOnly`, `organizerOnly`) — never inline `role === 'admin'`.
Admin API routers use `requireStaff` (admin or any member) and scope per request via
`routes/_shared.ts` (`tournamentGuard`, `loadManagedTournament`, `scopeOf`, `canEditVenue`);
`requireAdmin` only on global roles, user deletion, federation deletion. Tournament
`visibility` is `public | unlisted | private` (`unlisted` = reachable by link, excluded from
feeds via `getTournaments({ visibilityIn })`).

### Wizards and text sessions

Multi-step bot flows live in `src/bot/wizards/`. The tournament-creation wizard is the template:
`tournamentCreation/` splits into `.module` (bootstrap + session registration), `.stateStore`,
`.flow` (step state machine), `.renderer`, `.keyboards`, `.const`, `.d.ts`.

Every flow that waits for free text (tournament creation, invite, profile edit, match time,
snooker frame entry) is a **text session** (`src/bot/sessions/`): state in `dialog_sessions` via
`TextSessionStore` (survives restarts, per-flow TTL), registered with `registerTextSession`
(`onText`, optional `onEnd`, `cancelReply`). Invariants: **at most one active text session per
user** — `start` atomically ends the others (their `onEnd(…, 'superseded')`), and `update` never
re-inserts a session that was ended; **one `/cancel`** (registered before all handlers) and **one
`message:text` dispatcher** (registered last). Handlers must not add their own `/cancel` or
`on('message:text')`. `blocking: true` sessions (wizards) get `sessionGuardMiddleware`: foreign
callbacks, commands and menu buttons are blocked; their callbacks use a prefix (`tc:`) that the
guard lets through. Soft sessions (`blocking: false`) block nothing and end on any command or menu
button.

### Admin web API + auth bridge

`src/admin/server/` is the Hono app (`index.ts` = `createAdminServer()`), routes under
`routes/`, all protected by `requireAdmin` (`middleware.ts`) which validates the JWT cookie **and
re-checks the user's role in the DB on every request**. Login mirrors the player site:
`POST /api/auth/request-code` emails a 6-digit code (`email_login_codes`, shared with
`/api/app/auth`), and `POST /api/auth/verify-code` checks it, requires an existing admin with a
verified email identity, and issues a JWT in an HttpOnly `admin_token` cookie (admin host only
in production). Fallbacks: the bot's `/dashboard` command and the player site's «Админка» button
issue a one-click `loginTokens` link redeemed at `GET /api/auth/token`.

The admin SPA (`admin/`) is a **separate Vite/React project with its own package.json**. It calls
`/api/*` with `credentials: include` (client in `admin/src/lib/api.ts`). API read-model types live
in `src/bot/@types/*.d.ts`, re-exported by `src/admin/server/apiTypes.ts` and shared with the SPA
via the `@server/*` alias.

### Landing

`landing/` is a static **Astro** site (Tailwind v4, MDX guides in `src/content/guides/<guide>/<channel>.mdx` —
channel tabs «Сайт»/«Telegram» from `src/data/channels.ts`, `web` at `/<guide>/`, others at
`/<guide>/<channel>/`; SEO
tags + JSON-LD in `components/Seo.astro`) served by Node on the `LANDING_BASE_URL` host
(`pickSiteByHost` in `src/utils/siteByHost.ts`; real 404s, slash redirects — no SPA fallback).
Build-time env from the root `.env`: `LANDING_BASE_URL` + `BOT_USERNAME` required.
It imports bot commands / formats / disciplines straight from `src/` (`landing/src/data/catalog.ts`),
so those modules must stay side-effect free. Not linted by oxlint; don't use `astro check`
(needs the TS JS API, absent in TS 7).

### Design system (Cue DS, `packages/ui` = `@cue-bot/ui`)

One visual language for all three sites (`landing/`, `app/`, `admin/`); guide in
`packages/ui/README.md`, living showcase via `npm run dev:ui`. Layers: `src/styles/tokens.css`
(Tailwind v4 `@theme`; light values + `:root[data-theme='dark']` overrides), `components.css`
(framework-agnostic class contract: `btn btn-primary`, `field`, `card`, `badge`, `alert`, `chip`,
`tabs`, `nav-item`, …), `classes.ts` (`buttonClass()` etc. — no React, used by Astro and `<a>`),
React components (`Button`, `Modal`, `Tabs`, `Avatar`, `Logo`, `AuthCard`, …), `theme.ts`
(`useThemeSync()` sets `data-theme` on `<html>`: Telegram scheme inside a Mini App, system scheme
in a browser; each `index.html` carries a matching pre-paint script). The landing is fixed to a
third theme, `data-theme="paper"` (warm light, landing-only), self-hosts Golos Text + JetBrains
Mono via `@fontsource-variable`, and uses the theme-independent `felt` / `on-felt*` tokens for
flat «сукно» surfaces.
Rules:

- **Colours come only from tokens.** The default Tailwind palette is disabled (`bg-gray-100`,
  `text-blue-600` do not exist); no hex/`rgb()` in site code. A token has one name as a class and
  as a variable: `bg-surface-2` ↔ `var(--color-surface-2)`. New colour → new semantic token in
  `tokens.css` for **both** themes. `npm run lint:design` fails otherwise (`ds-allow` on the line
  = deliberate exception).
- **Component first**: `<Button>` / `buttonClass()`, `<Modal>`, `<Alert>`, `<Tabs>`… rather than
  ad-hoc utility stacks; Tailwind utilities are for layout. Text on a filled colour uses the paired
  `on-*` token (`bg-primary text-on-primary`). Something needed by a second site moves into the
  package and onto the showcase.
- `primary` = felt green (main action, links, active state), `brand` = the violet 8-ball (rare
  second accent). Check new screens in both themes.
- The package is display-only (no API calls, router or business logic) and is consumed as TS
  source — there is no build step for it.

### Database

Drizzle ORM over Postgres. Per-entity table definitions in `src/db/schema/*.ts`, re-exported by
`src/db/schema.ts`. Non-obvious bits: all tables live in a **`prod` Postgres schema**
(`prodSchema` in `src/db/schemaHelpers.ts`); `src/db/db.ts` throws at import if `DATABASE_URL`
is unset; the `matches` row carries the bracket routing (`nextMatchId`/`nextMatchPosition`,
walkover/technical flags) that drives advancement; the `tournament*` junctions use composite PKs.
Change schema → `npm run db:generate` → `npm run db:migrate`.

## Conventions

- ESM + `@/*` path alias → `src/*` (resolved by `tsc-alias` at build, by `vitest.config.ts` in
  tests). NodeNext imports use `.js` specifiers pointing at `.ts` sources.
- Two tsconfigs: `tsconfig.json` is editor/typecheck only (`noEmit`, includes `test/`);
  `tsconfig.build.json` is the emitting build (`rootDir: src`).
- TypeScript 7 (native `tsc`; there is **no JS compiler API** in the `typescript` package, so
  tools that `require('typescript')` won't work). Strict TS incl. `noUncheckedIndexedAccess` and
  `exactOptionalPropertyTypes`; TS 7 defaults `types` to `[]`, so each tsconfig lists its ambient
  types explicitly (`node`, `vite/client`, …).
- Linting is **oxlint** (`.oxlintrc.json`, migrated from typescript-eslint `strictTypeChecked` +
  `stylisticTypeChecked`). Type-aware rules run via `oxlint-tsgolint` (`options.typeAware`);
  `eslint-disable` comments are honoured. Same ignore set as before (`admin/`, `app/`, `packages/`,
  `scripts/`, … are not linted).
- **Error conventions** (intentionally split, not unified): services with user-facing outcomes
  (`matchService`) return `{ success, error }` result objects; `canStartTournament` returns
  `{ canStart, error }`; `tournamentService` throws `Error` for invalid states. Callers (bot
  handlers, admin routes) that catch an exception **must** surface `errorMessage(e)`
  (`src/utils/errors.ts`) — never `JSON.stringify(error)`, which serialises an `Error` to `"{}"`.
- **Unit tests must not hit the DB.** `test/setup/unit.setup.ts` sets a dummy `DATABASE_URL`
  (and `JWT_SECRET`) only so modules that import `db` at top level load cleanly; the pool is lazy,
  so a unit test that actually issues a query will hang/timeout **by design**, surfacing a
  mis-scoped test. Anything that queries belongs in the `integration` project (testcontainers
  Postgres, requires docker).

## Reference docs

`README.md` (setup/run, in Russian), `TECHNICAL_DOCUMENTATION.md` (architecture/schema/API),
`TODO.md`, `CHANGELOG.md`.
