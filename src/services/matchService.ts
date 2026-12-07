import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  asc,
  desc,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Column } from 'drizzle-orm';
import type { Api } from 'grammy';
import type { UUID } from 'crypto';

import { db } from '@/db/db.js';
import type { Executor } from '@/db/db.js';
import {
  matches,
  matchFrames,
  matchCorrections,
  tournaments,
  users,
  tables,
  tournamentParticipants,
  tournamentTables,
  type ITournamentFormat,
} from '@/db/schema.js';
import type { Match, MatchWithPlayers } from '@/bot/@types/match.js';

/** One frame of a match: raw points per player, plus optional snooker breaks. */
export interface FrameInput {
  player1Points: number;
  player2Points: number;
  player1Break?: number | null;
  player2Break?: number | null;
}

/** A persisted frame row (as read back for display). */
export type MatchFrame = typeof matchFrames.$inferSelect;

/** Visitor invoked for each downstream match that holds a player advanced from a corrected match. */
type DownstreamVisitor = (
  match: Match,
  slot: 'player1' | 'player2',
  viaPlayerId: UUID,
) => void | Promise<void>;

import { completeTournament, getTournament } from './tournamentService.js';
import {
  notifyCallCancelled,
  notifyMatchCalled,
  notifyRefereeResult,
  notifyTechnicalResult,
} from './notificationService.js';
import { MATCH_CALL_TIMEOUT_MS } from './matchCall.const.js';
import type { BracketMatch } from './bracketGenerator.js';
import {
  getNextPowerOfTwo,
  lastPlayoffWinnersRound,
  stageWinScoreForMatch,
} from './bracketGenerator.js';
import type { IStageWinScores } from '@/shared/tournament/tournamentOptions.js';
import { pluralRu } from '@/shared/tournament/tournamentOptions.js';
import { supportsRandomAdvancement } from '@/shared/tournament/formats.js';
import {
  getRandomTargetPool,
  placeIntoRandomFreeSlot,
} from './randomBracketAdvancement.js';
import { errorMessage } from '@/utils/errors.js';
import { formatFullName } from '@/utils/messageHelpers.js';
import { getTournamentTables } from './tableService.js';
import { ACTIVE_MATCH_STATUSES } from './refereeService.js';

/**
 * Effective "race to N" for a match.
 *
 * `matches.winScore` is materialized at bracket generation and is null whenever
 * the match simply uses the tournament's own length — which covers every
 * pre-M2-11 row, every group/round-robin match and the whole DE losers bracket.
 * Every read of a match length must go through here rather than touching
 * `tournament.winScore` directly.
 */
export function winScoreForMatch(
  match: { winScore: number | null },
  tournament: { winScore: number },
): number {
  return match.winScore ?? tournament.winScore;
}

/** Bracket dimensions the DE random-advancement pool map needs at runtime. */
function deBracketDims(tournament: {
  mergeRound: number;
  confirmedParticipants: number | null;
  maxParticipants: number;
}): { mergeRound: number; bracketSize: number } {
  return {
    mergeRound: tournament.mergeRound,
    // confirmedParticipants is the frozen registration-close snapshot, the
    // immutable bracket-size basis (see tournaments schema) — intentionally NOT
    // the live confirmedCount.
    bracketSize: getNextPowerOfTwo(
      tournament.confirmedParticipants ?? tournament.maxParticipants,
    ),
  };
}

/**
 * The tournament-level match-length config `createMatches` needs to materialize
 * `matches.winScore`. Passed in (rather than re-read) because both call sites in
 * tournamentStartService already hold the tournament row.
 */
export interface MatchLengthConfig {
  winScore: number;
  stageWinScores: IStageWinScores | null;
}

/**
 * Create matches in database from generated bracket
 */
export async function createMatches(
  tournamentId: UUID,
  bracket: BracketMatch[],
  matchLength: MatchLengthConfig,
  executor: Executor = db,
): Promise<void> {
  if (bracket.length === 0) return;

  // Resolved once per batch: the per-stage overrides are keyed by distance from
  // the final, so they need the last winners round of THIS bracket. For
  // groups_playoff the two phases are separate batches, and the group batch has
  // no playoff rounds at all — lastPlayoffWinnersRound returns null there and
  // every group match keeps the tournament's winScore.
  const lastWinnersRound = lastPlayoffWinnersRound(bracket);

  const now = new Date();
  const values = bracket.map((match) => {
    const isWalkover = match.isCompletedWalkover === true;
    return {
      tournamentId,
      round: match.round,
      position: match.position,
      player1Id: match.player1Id,
      player2Id: match.player2Id,
      player1IsWalkover: match.player1IsWalkover ?? false,
      player2IsWalkover: match.player2IsWalkover ?? false,
      bracketType: match.bracketType,
      winScore: stageWinScoreForMatch(
        match,
        lastWinnersRound,
        matchLength.winScore,
        matchLength.stageWinScores,
      ),
      phase: match.phase ?? 'playoff',
      groupIndex: match.groupIndex ?? null,
      nextMatchPosition: match.nextMatchPosition ?? null,
      losersNextMatchPosition: match.losersNextMatchPosition ?? null,
      losersNextMatchSlot: match.losersNextMatchSlot ?? null,
      status: isWalkover ? ('completed' as const) : ('scheduled' as const),
      winnerId: isWalkover ? (match.walkoverWinnerId ?? null) : null,
      isTechnicalResult: isWalkover,
      technicalReason: isWalkover ? 'walkover' : null,
      completedAt: isWalkover ? now : null,
    };
  });

  const inserted = await executor
    .insert(matches)
    .values(values)
    .returning({ id: matches.id, position: matches.position });

  // `position` is globally unique within a bracket (bracketGenerator allocates
  // it from a single monotonic counter, and `nextMatchId` references it), so a
  // position → id map resolves the routing wiring below unambiguously.
  const idByPosition = new Map(inserted.map((m) => [m.position, m.id]));

  for (const match of bracket) {
    if (match.nextMatchId === undefined) continue;
    const currentId = idByPosition.get(match.position);
    const nextId = idByPosition.get(match.nextMatchId);
    if (currentId && nextId) {
      await executor
        .update(matches)
        .set({ nextMatchId: nextId })
        .where(eq(matches.id, currentId));
    }
  }
}

// ── Shared MatchWithPlayers read model ───────────────────────────────────────
// Reusable aliases + column map + row mapper so every "match with joined player
// and table info" query (getMatch, getTournamentMatches, the player-scoped
// lookups) shares one definition. Aliases are immutable table references, safe
// to reuse across queries.
const p1Alias = alias(users, 'p1');
const p2Alias = alias(users, 'p2');
const winnerAlias = alias(users, 'winner');
const matchTableAlias = alias(tables, 'match_table');

const matchWithPlayersColumns = {
  match: matches,
  player1Username: p1Alias.username,
  player1Name: p1Alias.name,
  player1Surname: p1Alias.surname,
  player1TelegramId: p1Alias.telegram_id,
  player2Username: p2Alias.username,
  player2Name: p2Alias.name,
  player2Surname: p2Alias.surname,
  player2TelegramId: p2Alias.telegram_id,
  winnerUsername: winnerAlias.username,
  winnerName: winnerAlias.name,
  winnerSurname: winnerAlias.surname,
  winnerTelegramId: winnerAlias.telegram_id,
  tableName: matchTableAlias.name,
} as const;

/**
 * Base select for a match joined with player and table info. Callers add
 * `.where` / `.orderBy` / `.limit` (and may chain further joins — the explicit
 * column list keeps the row shape stable regardless of extra joins).
 */
function selectMatchesWithPlayers() {
  return db
    .select(matchWithPlayersColumns)
    .from(matches)
    .leftJoin(p1Alias, eq(matches.player1Id, p1Alias.id))
    .leftJoin(p2Alias, eq(matches.player2Id, p2Alias.id))
    .leftJoin(winnerAlias, eq(matches.winnerId, winnerAlias.id))
    .leftJoin(matchTableAlias, eq(matches.tableId, matchTableAlias.id));
}

type MatchWithPlayersRow = Awaited<
  ReturnType<typeof selectMatchesWithPlayers>
>[number];

function mapMatchRow(r: MatchWithPlayersRow): MatchWithPlayers {
  return {
    ...r.match,
    player1Username: r.player1Username,
    player1Name: r.player1Name,
    player1Surname: r.player1Surname,
    player1TelegramId: r.player1TelegramId,
    player2Username: r.player2Username,
    player2Name: r.player2Name,
    player2Surname: r.player2Surname,
    player2TelegramId: r.player2TelegramId,
    winnerUsername: r.winnerUsername,
    winnerName: r.winnerName,
    winnerSurname: r.winnerSurname,
    winnerTelegramId: r.winnerTelegramId,
    tableName: r.tableName,
  };
}

/**
 * Get match by ID with player information and table name
 */
export async function getMatch(
  matchId: UUID,
): Promise<MatchWithPlayers | null> {
  const rows = await selectMatchesWithPlayers()
    .where(eq(matches.id, matchId))
    .limit(1);

  return rows[0] ? mapMatchRow(rows[0]) : null;
}

/**
 * Get current active match for a player in a tournament
 */
export async function getPlayerCurrentMatch(
  tournamentId: UUID,
  userId: UUID,
): Promise<MatchWithPlayers | null> {
  const rows = await selectMatchesWithPlayers()
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        or(eq(matches.player1Id, userId), eq(matches.player2Id, userId)),
        inArray(matches.status, [
          'scheduled',
          'in_progress',
          'pending_confirmation',
        ]),
      ),
    )
    .orderBy(asc(matches.round))
    .limit(1);

  return rows[0] ? mapMatchRow(rows[0]) : null;
}

/**
 * Get all active matches for a player across all tournaments
 */
export async function getPlayerActiveMatches(
  userId: UUID,
): Promise<MatchWithPlayers[]> {
  const rows = await selectMatchesWithPlayers()
    .innerJoin(tournaments, eq(matches.tournamentId, tournaments.id))
    .where(
      and(
        eq(tournaments.status, 'in_progress'),
        or(eq(matches.player1Id, userId), eq(matches.player2Id, userId)),
        inArray(matches.status, [
          'scheduled',
          'in_progress',
          'pending_confirmation',
        ]),
      ),
    )
    .orderBy(asc(matches.round));

  return rows.map(mapMatchRow);
}

/**
 * A match occupies its players while it is being played (`in_progress`) or
 * while they are called to its table (`scheduled` + `calledAt`, see
 * assignTableAndCall). Takes columns so the `busy_match` alias can reuse it.
 */
function occupiesPlayers(status: Column, calledAt: Column) {
  return or(
    eq(status, 'in_progress'),
    and(eq(status, 'scheduled'), isNotNull(calledAt)),
  );
}

/**
 * Which of `userIds` are currently mid-game: playing a match or called to its
 * table (occupiesPlayers).
 *
 * A person plays at exactly one table at a time, so a match must not start
 * (or be called) while either of its players is still busy with another one —
 * in this or any other running tournament, hence no tournament scope here. Only tournaments that are
 * themselves `in_progress` count: a match left open in a completed/cancelled
 * tournament is invisible to the player (see getPlayerActiveMatches) and must
 * not lock them out forever. `pending_confirmation` does NOT count: that game is
 * physically over and only awaits the opponent's confirmation.
 *
 * Pass `excludeMatchId` to ignore the match being started itself.
 */
export async function findBusyPlayerIds(
  userIds: (UUID | null)[],
  excludeMatchId?: UUID,
  executor: Executor = db,
): Promise<Set<UUID>> {
  const ids = [...new Set(userIds.filter((id): id is UUID => id !== null))];
  if (ids.length === 0) return new Set();

  const conditions = [
    occupiesPlayers(matches.status, matches.calledAt),
    eq(tournaments.status, 'in_progress'),
    or(inArray(matches.player1Id, ids), inArray(matches.player2Id, ids)),
  ];
  if (excludeMatchId) conditions.push(ne(matches.id, excludeMatchId));

  const rows = await executor
    .select({ player1Id: matches.player1Id, player2Id: matches.player2Id })
    .from(matches)
    .innerJoin(tournaments, eq(matches.tournamentId, tournaments.id))
    .where(and(...conditions));

  const wanted = new Set(ids);
  const busy = new Set<UUID>();
  for (const row of rows) {
    if (row.player1Id && wanted.has(row.player1Id)) busy.add(row.player1Id);
    if (row.player2Id && wanted.has(row.player2Id)) busy.add(row.player2Id);
  }
  return busy;
}

const busyMatchAlias = alias(matches, 'busy_match');

/**
 * SQL form of the same rule, for the conditional UPDATE: no OTHER match of a
 * running tournament occupies (occupiesPlayers) either player of the row being
 * updated. Correlated on
 * `matches`, so it is only valid inside a statement whose target table is
 * `matches`. A NULL player slot never matches (`NULL = x` is NULL, not true).
 *
 * This is a backstop, not the primary guard — see `startMatch`, which holds a
 * per-player advisory lock. It closes the window between a caller's read and
 * its write when another start committed in between.
 */
function noOtherMatchOccupyingPlayers(matchId: UUID) {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(busyMatchAlias)
      .innerJoin(tournaments, eq(busyMatchAlias.tournamentId, tournaments.id))
      .where(
        and(
          occupiesPlayers(busyMatchAlias.status, busyMatchAlias.calledAt),
          eq(tournaments.status, 'in_progress'),
          ne(busyMatchAlias.id, matchId),
          or(
            eq(busyMatchAlias.player1Id, matches.player1Id),
            eq(busyMatchAlias.player2Id, matches.player1Id),
            eq(busyMatchAlias.player1Id, matches.player2Id),
            eq(busyMatchAlias.player2Id, matches.player2Id),
          ),
        ),
      ),
  );
}

/** Telegram caps `answerCallbackQuery` text at 200 chars; names are up to 150. */
const MAX_NAME_LEN = 40;

/**
 * Plain-text display name for one match slot. Deliberately NOT
 * `formatPlayerName` from `bot/ui`: that returns Markdown, and these strings
 * also travel to the admin JSON API.
 */
export function playerSlotName(slot: {
  name?: string | null | undefined;
  surname?: string | null | undefined;
  username?: string | null | undefined;
}): string {
  const full = formatFullName(slot.name, slot.surname) ?? slot.username ?? '';
  const display = full.trim() === '' ? 'Участник' : full;
  return display.length > MAX_NAME_LEN
    ? `${display.slice(0, MAX_NAME_LEN - 1)}…`
    : display;
}

/** User-facing refusal when a match can't start because a player is mid-game. */
export function busyPlayersMessage(names: string[]): string {
  if (names.length > 1) {
    return `Игроки ${names.join(' и ')} уже играют другие матчи — сначала завершите их`;
  }
  return `Игрок ${names[0] ?? 'Участник'} уже играет другой матч — сначала завершите его`;
}

/**
 * First candidate both of whose players are free. Pure so the auto-start
 * ordering is unit-testable without a database.
 */
export function pickNextReadyMatch<
  T extends { player1Id: UUID | null; player2Id: UUID | null },
>(candidates: T[], busyIds: Set<UUID>): T | null {
  return (
    candidates.find(
      (m) =>
        m.player1Id !== null &&
        m.player2Id !== null &&
        !busyIds.has(m.player1Id) &&
        !busyIds.has(m.player2Id),
    ) ?? null
  );
}

/**
 * Get a player's completed matches across all tournaments, newest first.
 * История матчей игрока для профиля (`/api/app/me/matches`).
 */
export async function getPlayerMatchHistory(
  userId: UUID,
  options: { limit?: number } = {},
): Promise<MatchWithPlayers[]> {
  const { limit = 20 } = options;

  const rows = await selectMatchesWithPlayers()
    .where(
      and(
        eq(matches.status, 'completed'),
        or(eq(matches.player1Id, userId), eq(matches.player2Id, userId)),
      ),
    )
    .orderBy(desc(matches.completedAt))
    .limit(limit);

  return rows.map(mapMatchRow);
}

/**
 * Get all matches for a tournament with table names
 */
export async function getTournamentMatches(
  tournamentId: UUID,
): Promise<MatchWithPlayers[]> {
  const rows = await selectMatchesWithPlayers()
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.round), asc(matches.position));

  return rows.map(mapMatchRow);
}

/**
 * Get matches for a specific round
 */
export async function getRoundMatches(
  tournamentId: UUID,
  round: number,
  bracketType?: string,
): Promise<Match[]> {
  const conditions = [
    eq(matches.tournamentId, tournamentId),
    eq(matches.round, round),
  ];

  if (bracketType) {
    conditions.push(eq(matches.bracketType, bracketType));
  }

  return db.query.matches.findMany({
    where: and(...conditions),
    orderBy: [asc(matches.position)],
  });
}

/**
 * Get the next scheduled match with both players assigned, no table yet, and
 * neither player already mid-game. Skipping a blocked match rather than handing
 * it the table is what keeps the auto-call path (`onTableFreed`,
 * `kickoffReadyMatches`) from double-booking a player in round-robin and in the
 * DE losers bracket, where one player has several `scheduled` matches at once.
 * Players marked absent in this tournament (`absentSince`, set when a referee
 * postpones their no-show) are skipped the same way until they report back.
 */
export async function getNextReadyMatch(
  tournamentId: UUID,
): Promise<Match | null> {
  const result = await db.query.matches.findMany({
    where: and(
      eq(matches.tournamentId, tournamentId),
      eq(matches.status, 'scheduled'),
      isNull(matches.tableId),
    ),
    // Admin-set queue first (NULLs sort last in ASC), then bracket order.
    orderBy: [
      asc(matches.queueOrder),
      asc(matches.round),
      asc(matches.position),
    ],
  });

  const busy = await findBusyPlayerIds(
    result.flatMap((m) => [m.player1Id, m.player2Id]),
  );
  for (const userId of await getAbsentPlayerIds(tournamentId)) {
    busy.add(userId);
  }

  return pickNextReadyMatch(result, busy);
}

/** Participants of a tournament currently marked absent (see getNextReadyMatch). */
export async function getAbsentPlayerIds(tournamentId: UUID): Promise<UUID[]> {
  const rows = await db
    .select({ userId: tournamentParticipants.userId })
    .from(tournamentParticipants)
    .where(
      and(
        eq(tournamentParticipants.tournamentId, tournamentId),
        isNotNull(tournamentParticipants.absentSince),
      ),
    );
  return rows.map((r) => r.userId);
}

/** Columns that make a `scheduled` match "called"; null them to un-call it. */
export const CLEARED_CALL = {
  calledAt: null,
  callDeadlineAt: null,
  player1ReadyAt: null,
  player2ReadyAt: null,
  noShowAlertedAt: null,
} as const;

/** Columns of the dispute marker (see matches schema); null them on completion. */
export const CLEARED_DISPUTE = {
  disputedAt: null,
  disputedBy: null,
  disputedScore: null,
} as const;

/** Error returned when a status-guarded UPDATE lost a race. */
const STALE_STATUS_ERROR =
  'Статус матча изменился. Попробуйте обновить страницу.';

/**
 * Atomically give a match a table and call its players to it. The match stays
 * `scheduled` (holding the table and occupying both players) until both
 * confirm presence (markPlayerReady) or a referee starts it (startMatch); a
 * missed `callDeadlineAt` alerts the referee (processOverdueCalls).
 * Returns true if assignment succeeded (false = race condition).
 */
export async function assignTableAndCall(
  matchId: UUID,
  tableId: UUID,
  botApi?: Api,
): Promise<boolean> {
  const now = new Date();
  const updated = await db
    .update(matches)
    .set({
      ...CLEARED_CALL,
      tableId,
      calledAt: now,
      callDeadlineAt: new Date(now.getTime() + MATCH_CALL_TIMEOUT_MS),
      updatedAt: now,
    })
    .where(
      and(
        eq(matches.id, matchId),
        eq(matches.status, 'scheduled'),
        isNull(matches.tableId),
        // Same one-match-per-player rule as startMatch; here a violation just
        // means "lost the race", which is already this function's false contract.
        noOtherMatchOccupyingPlayers(matchId),
      ),
    )
    .returning({ id: matches.id });

  if (!updated.length) return false;

  if (botApi) {
    try {
      const matchWithPlayers = await getMatch(matchId);
      const tournament = matchWithPlayers
        ? await getTournament(matchWithPlayers.tournamentId)
        : null;
      if (matchWithPlayers && tournament) {
        await notifyMatchCalled(botApi, matchWithPlayers, tournament.name);
      }
    } catch (err) {
      console.error(`Failed to notify match call for ${matchId}:`, err);
    }
  }

  return true;
}

/**
 * Referee: call a waiting match to a specific table. Unlike assignTableAndCall
 * (the auto-seating path, which picks a free table itself) the table comes
 * from the client, so it is checked here: it must belong to the tournament
 * and be free — in SQL, in the same UPDATE, so two calls can't share it. A
 * table reserved for this very match by hand (setMatchTable) is allowed.
 */
export async function callMatchToTable(
  matchId: UUID,
  tableId: UUID,
  botApi?: Api,
): Promise<{ success: true } | { success: false; error: string }> {
  const match = await getMatch(matchId);
  if (!match) return { success: false, error: 'Матч не найден' };
  if (match.status !== 'scheduled' || match.calledAt !== null) {
    return { success: false, error: 'Матч уже вызван или начат' };
  }
  if (!match.player1Id || !match.player2Id) {
    return { success: false, error: 'У матча нет обоих игроков' };
  }

  const [link] = await db
    .select({ tableId: tournamentTables.tableId })
    .from(tournamentTables)
    .where(
      and(
        eq(tournamentTables.tournamentId, match.tournamentId),
        eq(tournamentTables.tableId, tableId),
      ),
    );
  if (!link) return { success: false, error: 'Стол не принадлежит турниру' };

  const now = new Date();
  const players = [match.player1Id, match.player2Id];
  const called = await db.transaction(async (tx) => {
    const updated = await tx
      .update(matches)
      .set({
        ...CLEARED_CALL,
        tableId,
        calledAt: now,
        callDeadlineAt: new Date(now.getTime() + MATCH_CALL_TIMEOUT_MS),
        updatedAt: now,
      })
      .where(
        and(
          eq(matches.id, matchId),
          eq(matches.status, 'scheduled'),
          isNull(matches.calledAt),
          or(isNull(matches.tableId), eq(matches.tableId, tableId)),
          noOtherMatchOccupyingPlayers(matchId),
          notExists(
            db
              .select({ one: sql`1` })
              .from(busyMatchAlias)
              .where(
                and(
                  eq(busyMatchAlias.tableId, tableId),
                  ne(busyMatchAlias.id, matchId),
                  inArray(busyMatchAlias.status, ACTIVE_MATCH_STATUSES),
                ),
              ),
          ),
        ),
      )
      .returning({ id: matches.id });
    if (!updated.length) return false;

    // The referee called them by hand, so they are no longer "absent"; if
    // they don't show up, the usual no-show flow marks them again.
    await tx
      .update(tournamentParticipants)
      .set({ absentSince: null })
      .where(
        and(
          eq(tournamentParticipants.tournamentId, match.tournamentId),
          inArray(tournamentParticipants.userId, players),
          isNotNull(tournamentParticipants.absentSince),
        ),
      );
    return true;
  });

  if (!called) {
    return {
      success: false,
      error: 'Стол занят, матч уже вызван или игрок играет другой матч',
    };
  }

  if (botApi) {
    try {
      const fresh = await getMatch(matchId);
      const tournament = fresh ? await getTournament(fresh.tournamentId) : null;
      if (fresh && tournament) {
        await notifyMatchCalled(botApi, fresh, tournament.name);
      }
    } catch (err) {
      console.error(`Failed to notify match call for ${matchId}:`, err);
    }
  }

  return { success: true };
}

/**
 * The unfinished match (other than `excludeMatchId`) holding a table — being
 * played, awaiting confirmation, called or reserved by hand — or null. Lets a
 * caller warn before setMatchTable silently takes the table away from it.
 */
export async function findMatchHoldingTable(
  tableId: UUID,
  excludeMatchId: UUID,
): Promise<MatchWithPlayers | null> {
  const [row] = await selectMatchesWithPlayers()
    .where(
      and(
        eq(matches.tableId, tableId),
        ne(matches.id, excludeMatchId),
        inArray(matches.status, ACTIVE_MATCH_STATUSES),
      ),
    )
    .limit(1);
  return row ? mapMatchRow(row) : null;
}

/**
 * Admin override: set / change / clear a match's table. Bypasses the
 * scheduled+empty gate used by assignTableAndCall and does not touch
 * status or startedAt. If another in-progress or called match currently holds
 * the requested table, it is freed in the same transaction so two matches
 * can't end up sharing a tableId; a called match freed that way (or cleared
 * here) is un-called and goes back to the queue. With `botApi` the players of
 * such un-called matches are told their call is cancelled.
 */
export async function setMatchTable(
  matchId: UUID,
  tableId: UUID | null,
  botApi?: Api,
): Promise<{ success: true } | { success: false; error: string }> {
  const [match] = await db
    .select({
      tournamentId: matches.tournamentId,
      status: matches.status,
      calledAt: matches.calledAt,
    })
    .from(matches)
    .where(eq(matches.id, matchId));

  if (!match) return { success: false, error: 'Матч не найден' };

  if (tableId !== null) {
    const [link] = await db
      .select({ tableId: tournamentTables.tableId })
      .from(tournamentTables)
      .where(
        and(
          eq(tournamentTables.tournamentId, match.tournamentId),
          eq(tournamentTables.tableId, tableId),
        ),
      );

    if (!link) {
      return { success: false, error: 'Стол не принадлежит турниру' };
    }
  }

  const uncalled = await db.transaction(async (tx) => {
    const ids: UUID[] = [];
    if (tableId !== null) {
      await tx
        .update(matches)
        .set({ tableId: null, updatedAt: new Date() })
        .where(
          and(
            eq(matches.tableId, tableId),
            eq(matches.status, 'in_progress'),
            ne(matches.id, matchId),
          ),
        );
      const displaced = await tx
        .update(matches)
        .set({ ...CLEARED_CALL, tableId: null, updatedAt: new Date() })
        .where(
          and(
            eq(matches.tableId, tableId),
            eq(matches.status, 'scheduled'),
            isNotNull(matches.calledAt),
            ne(matches.id, matchId),
          ),
        )
        .returning({ id: matches.id });
      ids.push(...displaced.map((m) => m.id));
    }

    await tx
      .update(matches)
      .set({
        ...(tableId === null ? CLEARED_CALL : {}),
        tableId,
        updatedAt: new Date(),
      })
      .where(eq(matches.id, matchId));
    if (
      tableId === null &&
      match.status === 'scheduled' &&
      match.calledAt !== null
    ) {
      ids.push(matchId);
    }
    return ids;
  });

  if (botApi && uncalled.length > 0) {
    try {
      const tournament = await getTournament(match.tournamentId);
      for (const id of uncalled) {
        const m = await getMatch(id);
        if (m && tournament) {
          await notifyCallCancelled(botApi, m, tournament.name);
        }
      }
    } catch (err) {
      console.error(`Failed to notify cancelled call for ${matchId}:`, err);
    }
  }

  return { success: true };
}

/**
 * Players of this tournament's waiting matches who are at a table in ANOTHER
 * running tournament — the cross-tournament reason getNextReadyMatch skips a
 * match, which the admin queue can't see from this tournament's matches alone.
 */
export async function getQueuePlayersBusyElsewhere(
  tournamentId: UUID,
): Promise<{ userId: UUID; tournamentId: UUID; tournamentName: string }[]> {
  const waiting = await db
    .select({ player1Id: matches.player1Id, player2Id: matches.player2Id })
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        eq(matches.status, 'scheduled'),
        isNull(matches.tableId),
      ),
    );
  const ids = [
    ...new Set(
      waiting
        .flatMap((m) => [m.player1Id, m.player2Id])
        .filter((id): id is UUID => id !== null),
    ),
  ];
  if (ids.length === 0) return [];

  const rows = await db
    .select({
      player1Id: matches.player1Id,
      player2Id: matches.player2Id,
      tournamentId: matches.tournamentId,
      tournamentName: tournaments.name,
    })
    .from(matches)
    .innerJoin(tournaments, eq(matches.tournamentId, tournaments.id))
    .where(
      and(
        ne(matches.tournamentId, tournamentId),
        occupiesPlayers(matches.status, matches.calledAt),
        eq(tournaments.status, 'in_progress'),
        or(inArray(matches.player1Id, ids), inArray(matches.player2Id, ids)),
      ),
    );

  const wanted = new Set(ids);
  return rows.flatMap((row) =>
    [row.player1Id, row.player2Id]
      .filter((id): id is UUID => id !== null && wanted.has(id))
      .map((userId) => ({
        userId,
        tournamentId: row.tournamentId,
        tournamentName: row.tournamentName,
      })),
  );
}

/**
 * Admin: reorder the table queue — the waiting matches (`scheduled`, no table)
 * that getNextReadyMatch hands free tables to. `matchIds` must list exactly the
 * current waiting set, so a stale list (a match started meanwhile) is rejected
 * instead of half-applied. `expectedMatchIds` is the order the client saw: if
 * someone else reordered the queue meanwhile it no longer matches the stored
 * order and the write is rejected rather than silently overwriting theirs.
 * Reordering never makes a match ready, so no table assignment is re-run here.
 */
export async function setMatchQueue(
  tournamentId: UUID,
  matchIds: UUID[],
  expectedMatchIds: UUID[],
): Promise<{ success: true } | { success: false; error: string }> {
  const tournament = await getTournament(tournamentId);
  if (!tournament) return { success: false, error: 'Турнир не найден' };
  if (tournament.status !== 'in_progress') {
    return {
      success: false,
      error: 'Очередь можно менять только в идущем турнире',
    };
  }
  if (tournament.scheduleMode === 'per_match') {
    return {
      success: false,
      error: 'В режиме расписания по матчам столы назначаются вручную',
    };
  }

  const stale = {
    success: false,
    error: 'Очередь изменилась — обновите страницу',
  } as const;

  return await db.transaction(async (tx) => {
    // Lock the waiting set so two concurrent reorders can't both pass the check.
    const waiting = await tx
      .select({
        id: matches.id,
        queueOrder: matches.queueOrder,
        round: matches.round,
        position: matches.position,
      })
      .from(matches)
      .where(
        and(
          eq(matches.tournamentId, tournamentId),
          eq(matches.status, 'scheduled'),
          isNull(matches.tableId),
        ),
      )
      .for('update');
    const byId = new Map(waiting.map((m) => [m.id, m]));
    if (!sameIdSet(matchIds, byId) || !sameIdSet(expectedMatchIds, byId)) {
      return stale;
    }
    // The client's order must agree with the stored one. Matches with an
    // equal key (unset queue, same round/position in different brackets)
    // may come in either order, so compare keys rather than exact ids.
    const seen = expectedMatchIds.map((id) => byId.get(id));
    for (const [i, cur] of seen.entries()) {
      const prev = seen[i - 1];
      if (prev && cur && compareQueueKey(prev, cur) > 0) return stale;
    }

    const now = new Date();
    for (const [index, id] of matchIds.entries()) {
      await tx
        .update(matches)
        .set({ queueOrder: index, updatedAt: now })
        .where(eq(matches.id, id));
    }
    return { success: true } as const;
  });
}

/** `ids` lists every key of `byId` exactly once. */
function sameIdSet(ids: UUID[], byId: Map<UUID, unknown>): boolean {
  return (
    ids.length === byId.size &&
    new Set(ids).size === ids.length &&
    ids.every((id) => byId.has(id))
  );
}

/** Queue order as getNextReadyMatch sees it: set queue first, then bracket. */
function compareQueueKey(
  a: { queueOrder: number | null; round: number; position: number },
  b: { queueOrder: number | null; round: number; position: number },
): number {
  return (
    (a.queueOrder ?? Infinity) - (b.queueOrder ?? Infinity) ||
    a.round - b.round ||
    a.position - b.position
  );
}

/**
 * Called when a table is freed — hands out every table that is currently free,
 * not just the one that was released.
 *
 * It drains rather than filling a single table because `getNextReadyMatch` skips
 * matches whose player is mid-game: a table left idle because the head of the
 * queue was blocked has to get another chance as soon as the blocker finishes,
 * and a match completion is the only event that ever calls in here.
 *
 * No-op for per-match scheduling: there the organiser assigns each match's
 * table/time manually, so freed tables are not auto-handed to the next match.
 * Also a no-op once the tournament is no longer running — the final's
 * advancement calls in here right after completeTournament, and must not start
 * a leftover match in a finished tournament.
 */
export async function onTableFreed(
  tournamentId: UUID,
  tableId: UUID,
  botApi: Api,
): Promise<void> {
  await fillFreeTables(tournamentId, botApi, tableId);
}

/**
 * Seat the next ready matches at every free table of the tournament, serving
 * `preferTableId` (the table just released) first. See onTableFreed.
 */
export async function fillFreeTables(
  tournamentId: UUID,
  botApi: Api,
  preferTableId?: UUID,
): Promise<void> {
  const tournament = await getTournament(tournamentId);
  if (tournament?.status !== 'in_progress') return;
  if (tournament.scheduleMode === 'per_match') return;

  const allTables = await getTournamentTables(tournamentId);

  // A finished match keeps its `tableId` (advanceWinner never clears it), so a
  // table counts as taken only while its match is unfinished: being played,
  // awaiting score confirmation, or `scheduled` with a table — called to it
  // (assignTableAndCall) or reserved by the admin via setMatchTable.
  const occupied = await db
    .select({ tableId: matches.tableId })
    .from(matches)
    .where(
      and(
        eq(matches.tournamentId, tournamentId),
        inArray(matches.status, [
          'scheduled',
          'in_progress',
          'pending_confirmation',
        ]),
      ),
    );
  const taken = new Set(occupied.map((row) => row.tableId));

  // The just-freed table is served first; the rest keep their configured order.
  const free = allTables.filter((t) => !taken.has(t.id));
  free.sort(
    (a, b) => Number(b.id === preferTableId) - Number(a.id === preferTableId),
  );

  for (const table of free) {
    const next = await getNextReadyMatch(tournamentId);
    if (!next) break;
    await assignTableAndCall(next.id, table.id, botApi);
  }
}

/**
 * A finished match also frees its players for OTHER running tournaments: a
 * waiting match there may have been skipped only because one of these players
 * was at this table (findBusyPlayerIds is not tournament-scoped). Nothing in
 * those tournaments completes, so their onTableFreed never fires — re-fill
 * their free tables here instead.
 */
async function fillTablesForFreedPlayers(
  match: Pick<Match, 'tournamentId' | 'player1Id' | 'player2Id'>,
  botApi: Api,
): Promise<void> {
  const playerIds = [match.player1Id, match.player2Id].filter(
    (id): id is UUID => id !== null,
  );
  if (playerIds.length === 0) return;

  const waiting = await db
    .selectDistinct({ tournamentId: matches.tournamentId })
    .from(matches)
    .innerJoin(tournaments, eq(matches.tournamentId, tournaments.id))
    .where(
      and(
        ne(matches.tournamentId, match.tournamentId),
        eq(tournaments.status, 'in_progress'),
        ne(tournaments.scheduleMode, 'per_match'),
        eq(matches.status, 'scheduled'),
        isNull(matches.tableId),
        or(
          inArray(matches.player1Id, playerIds),
          inArray(matches.player2Id, playerIds),
        ),
      ),
    );

  for (const { tournamentId } of waiting) {
    try {
      await fillFreeTables(tournamentId, botApi);
    } catch (e) {
      // Another tournament's seating must not fail this match's advancement.
      console.error(
        `fillTablesForFreedPlayers(${tournamentId}): ${errorMessage(e)}`,
      );
    }
  }
}

/**
 * Report match result
 */
export async function reportResult(
  matchId: UUID,
  reporterId: UUID,
  player1Score: number,
  player2Score: number,
): Promise<{ success: boolean; error?: string }> {
  const match = await getMatch(matchId);

  if (!match) return { success: false, error: 'Матч не найден' };
  if (match.status === 'completed')
    return { success: false, error: 'Матч уже завершён' };
  if (match.status === 'cancelled')
    return { success: false, error: 'Матч отменён' };

  if (match.player1Id !== reporterId && match.player2Id !== reporterId) {
    return { success: false, error: 'Вы не являетесь участником этого матча' };
  }

  const tournament = await getTournament(match.tournamentId);
  if (!tournament) return { success: false, error: 'Турнир не найден' };

  const winScore = winScoreForMatch(match, tournament);
  if (player1Score !== winScore && player2Score !== winScore) {
    return {
      success: false,
      error: `Один из игроков должен набрать ${String(winScore)} ${pluralRu(winScore, 'победу', 'победы', 'побед')}`,
    };
  }
  if (player1Score === winScore && player2Score === winScore) {
    return { success: false, error: 'Оба игрока не могут выиграть' };
  }

  const winnerId =
    player1Score > player2Score ? match.player1Id : match.player2Id;

  // Guarded like reportResultFromFrames: a report must not overwrite one that
  // is already pending, nor a result a referee recorded in the meantime.
  const updated = await db
    .update(matches)
    .set({
      player1Score,
      player2Score,
      winnerId,
      reportedBy: reporterId,
      status: 'pending_confirmation',
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(matches.id, matchId),
        inArray(matches.status, ['scheduled', 'in_progress']),
      ),
    )
    .returning({ id: matches.id });

  if (!updated.length) return { success: false, error: STALE_STATUS_ERROR };

  return { success: true };
}

/**
 * Parse a typed frame-score line into raw points. Accepts a dash, colon, or
 * space (one or more) as separator, so `74-15`, `74:15`, `74 15` and `74 - 15`
 * all work; `7415` (no separator) does not. Returns `null` for anything
 * unparseable (the caller rejects a tie separately, with its own message).
 * Pure — unit-tested.
 */
export function parseFrameScoreLine(
  text: string,
): { player1Points: number; player2Points: number } | null {
  const parsed = /^(\d+)[\s:-]+(\d+)$/.exec(text.trim());
  if (!parsed?.[1] || !parsed[2]) return null;
  return {
    player1Points: parseInt(parsed[1], 10),
    player2Points: parseInt(parsed[2], 10),
  };
}

/**
 * Pure, DB-free derivation of a match result from its frame list. Validates the
 * frames and computes the aggregate frames-won counts + winner. Used by the
 * snooker frame-entry path; kept side-effect-free so it can be unit-tested.
 *
 * Rules: at least one frame; no tie within a frame (snooker frames are decisive);
 * the leader must win exactly `winScore` frames and the loser strictly fewer.
 */
export function deriveFrameResult(
  frames: FrameInput[],
  winScore: number,
  player1Id: UUID,
  player2Id: UUID,
):
  | { winnerId: UUID; player1Score: number; player2Score: number }
  | { error: string } {
  if (frames.length === 0) {
    return { error: 'Нужно ввести хотя бы один фрейм' };
  }

  let player1Score = 0;
  let player2Score = 0;
  for (const [i, frame] of frames.entries()) {
    if (frame.player1Points < 0 || frame.player2Points < 0) {
      return {
        error: `Фрейм ${String(i + 1)}: очки не могут быть отрицательными`,
      };
    }
    if (frame.player1Points === frame.player2Points) {
      return { error: `Фрейм ${String(i + 1)}: ничья недопустима` };
    }
    if (frame.player1Points > frame.player2Points) player1Score++;
    else player2Score++;
  }

  const leader = Math.max(player1Score, player2Score);
  const loser = Math.min(player1Score, player2Score);
  if (leader !== winScore || loser >= winScore) {
    return {
      error: `Один из игроков должен выиграть ${String(winScore)} ${pluralRu(winScore, 'фрейм', 'фрейма', 'фреймов')}`,
    };
  }

  const winnerId = player1Score > player2Score ? player1Id : player2Id;
  return { winnerId, player1Score, player2Score };
}

/**
 * Report a match result from a per-frame breakdown (snooker). Recomputes the
 * aggregate frames-won cache on `matches` from the frames and stores the frame
 * rows, keeping the same two-phase confirmation flow as `reportResult`.
 */
export async function reportResultFromFrames(
  matchId: UUID,
  reporterId: UUID,
  frames: FrameInput[],
): Promise<{ success: boolean; error?: string }> {
  const match = await getMatch(matchId);

  if (!match) return { success: false, error: 'Матч не найден' };
  if (match.status === 'completed')
    return { success: false, error: 'Матч уже завершён' };
  if (match.status === 'cancelled')
    return { success: false, error: 'Матч отменён' };

  if (match.player1Id !== reporterId && match.player2Id !== reporterId) {
    return { success: false, error: 'Вы не являетесь участником этого матча' };
  }
  if (!match.player1Id || !match.player2Id) {
    return { success: false, error: 'У матча нет обоих игроков' };
  }

  const tournament = await getTournament(match.tournamentId);
  if (!tournament) return { success: false, error: 'Турнир не найден' };

  const derived = deriveFrameResult(
    frames,
    winScoreForMatch(match, tournament),
    match.player1Id,
    match.player2Id,
  );
  if ('error' in derived) return { success: false, error: derived.error };

  // Sentinel used to convert the in-txn status-guard failure into a result object.
  const STALE = 'Статус матча изменился. Попробуйте обновить страницу.';
  try {
    await db.transaction(async (tx) => {
      // Guard on scheduled/in_progress so a report can't overwrite an already
      // pending/completed row (optimistic-concurrency). The bot only reaches
      // this from in_progress; the player client also reports from scheduled
      // (parity with the aggregate `reportResult`, which has no status guard).
      const updated = await tx
        .update(matches)
        .set({
          player1Score: derived.player1Score,
          player2Score: derived.player2Score,
          winnerId: derived.winnerId,
          reportedBy: reporterId,
          status: 'pending_confirmation',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(matches.id, matchId),
            inArray(matches.status, ['scheduled', 'in_progress']),
          ),
        )
        .returning({ id: matches.id });

      if (!updated.length) throw new Error(STALE);

      // Defensive: clear any stale frames from a prior attempt before insert.
      await tx.delete(matchFrames).where(eq(matchFrames.matchId, matchId));
      await tx.insert(matchFrames).values(
        frames.map((frame, i) => ({
          matchId,
          frameNumber: i + 1,
          player1Points: frame.player1Points,
          player2Points: frame.player2Points,
          player1Break: frame.player1Break ?? null,
          player2Break: frame.player2Break ?? null,
        })),
      );
    });
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }

  return { success: true };
}

/** Frames of a match, ordered by frame number. Empty for non-frame matches. */
export async function getMatchFrames(matchId: UUID): Promise<MatchFrame[]> {
  return db.query.matchFrames.findMany({
    where: eq(matchFrames.matchId, matchId),
    orderBy: asc(matchFrames.frameNumber),
  });
}

/** Delete all frame rows of a match. Shared by dispute / reset / correct / technical. */
async function deleteMatchFrames(exec: Executor, matchId: UUID): Promise<void> {
  await exec.delete(matchFrames).where(eq(matchFrames.matchId, matchId));
}

/**
 * Pure validation of a (possibly incomplete) frame list saved while the match
 * is still being played. Unlike `deriveFrameResult` it does not require a
 * decided match — only that the frames so far are consistent: no tie, breaks
 * within the player's points, nobody past `winScore`, and no frame after the
 * deciding one. Returns a Russian error message or null.
 */
export function validateFrameDraft(
  frames: FrameInput[],
  winScore: number,
): string | null {
  let player1Score = 0;
  let player2Score = 0;
  for (const [i, frame] of frames.entries()) {
    const n = String(i + 1);
    if (player1Score >= winScore || player2Score >= winScore) {
      return `Фрейм ${n}: матч уже решён`;
    }
    if (frame.player1Points < 0 || frame.player2Points < 0) {
      return `Фрейм ${n}: очки не могут быть отрицательными`;
    }
    if (frame.player1Points === frame.player2Points) {
      return `Фрейм ${n}: ничья недопустима`;
    }
    if (
      frame.player1Break != null &&
      frame.player1Break > frame.player1Points
    ) {
      return `Фрейм ${n}: брейк 1 больше очков игрока`;
    }
    if (
      frame.player2Break != null &&
      frame.player2Break > frame.player2Points
    ) {
      return `Фрейм ${n}: брейк 2 больше очков игрока`;
    }
    if (frame.player1Points > frame.player2Points) player1Score++;
    else player2Score++;
  }
  return null;
}

type FrameDraftResult =
  { success: true; frames: MatchFrame[] } | { success: false; error: string };

/**
 * Shared shell of the in-play frame edits: loads the match, locks its row in a
 * transaction guarded on scheduled/in_progress (so a draft edit can't race the
 * final report, confirmation or a technical result), runs `mutate`, and returns
 * the resulting frame list. The `matches` row itself is never touched — score,
 * winner and status stay empty until the final `reportResultFromFrames`.
 */
async function editFrameDraft(
  matchId: UUID,
  mutate: (
    tx: Executor,
    current: MatchFrame[],
    winScore: number,
  ) => Promise<string | null>,
): Promise<FrameDraftResult> {
  const match = await getMatch(matchId);
  if (!match) return { success: false, error: 'Матч не найден' };
  if (!match.player1Id || !match.player2Id) {
    return { success: false, error: 'У матча нет обоих игроков' };
  }

  const tournament = await getTournament(match.tournamentId);
  if (!tournament) return { success: false, error: 'Турнир не найден' };
  const winScore = winScoreForMatch(match, tournament);

  const STALE = 'Статус матча изменился. Попробуйте обновить страницу.';
  try {
    const frames = await db.transaction(async (tx) => {
      const locked = await tx
        .select({ id: matches.id })
        .from(matches)
        .where(
          and(
            eq(matches.id, matchId),
            inArray(matches.status, ['scheduled', 'in_progress']),
          ),
        )
        .for('update');
      if (!locked.length) throw new Error(STALE);

      const current = await tx
        .select()
        .from(matchFrames)
        .where(eq(matchFrames.matchId, matchId))
        .orderBy(asc(matchFrames.frameNumber));

      const error = await mutate(tx, current, winScore);
      if (error) throw new Error(error);

      return tx
        .select()
        .from(matchFrames)
        .where(eq(matchFrames.matchId, matchId))
        .orderBy(asc(matchFrames.frameNumber));
    });
    return { success: true, frames };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

/**
 * Save one frame of a match in play (snooker) — appends frame `frameNumber`
 * (= count + 1) or overwrites an already saved one. Validates the resulting
 * list with `validateFrameDraft`. Per-frame (not replace-all) so two open forms
 * — both players, or a player and an admin — don't wipe each other's frames.
 */
export async function saveMatchFrame(
  matchId: UUID,
  frameNumber: number,
  frame: FrameInput,
): Promise<FrameDraftResult> {
  return editFrameDraft(matchId, async (tx, current, winScore) => {
    if (frameNumber < 1 || frameNumber > current.length + 1) {
      return 'Некорректный номер фрейма. Обновите страницу.';
    }

    const next: FrameInput[] = current.map((f) => ({ ...f }));
    next[frameNumber - 1] = frame;
    const error = validateFrameDraft(next, winScore);
    if (error) return error;

    const values = {
      player1Points: frame.player1Points,
      player2Points: frame.player2Points,
      player1Break: frame.player1Break ?? null,
      player2Break: frame.player2Break ?? null,
    };
    await tx
      .insert(matchFrames)
      .values({ matchId, frameNumber, ...values })
      .onConflictDoUpdate({
        target: [matchFrames.matchId, matchFrames.frameNumber],
        set: values,
      });
    return null;
  });
}

/** Remove the last saved frame of a match in play (snooker), like the bot's undo. */
export async function deleteLastMatchFrame(
  matchId: UUID,
): Promise<FrameDraftResult> {
  return editFrameDraft(matchId, async (tx, current) => {
    const last = current.at(-1);
    if (!last) return 'Нет сохранённых фреймов';
    await tx.delete(matchFrames).where(eq(matchFrames.id, last.id));
    return null;
  });
}

/**
 * Confirm match result
 */
export async function confirmResult(
  matchId: UUID,
  confirmerId: UUID,
  botApi?: Api,
  isAdmin = false,
): Promise<{ success: boolean; error?: string }> {
  const match = await getMatch(matchId);

  if (!match) {
    return { success: false, error: 'Матч не найден' };
  }
  if (match.status !== 'pending_confirmation') {
    return { success: false, error: 'Матч не ожидает подтверждения' };
  }
  if (match.player1Id !== confirmerId && match.player2Id !== confirmerId) {
    return { success: false, error: 'Вы не являетесь участником этого матча' };
  }
  // S2-10: подтвердить может только соперник, а не автор отчёта (админ — исключение).
  if (!isAdmin && match.reportedBy === confirmerId) {
    return {
      success: false,
      error: 'Нельзя подтверждать собственный отчёт',
    };
  }

  const updated = await db
    .update(matches)
    .set({
      status: 'completed',
      confirmedBy: confirmerId,
      completedAt: new Date(),
      ...CLEARED_DISPUTE,
      updatedAt: new Date(),
    })
    .where(
      and(eq(matches.id, matchId), eq(matches.status, 'pending_confirmation')),
    )
    .returning();

  if (!updated.length) {
    return {
      success: false,
      error: 'Статус матча изменился. Попробуйте обновить страницу.',
    };
  }

  await advanceWinner(matchId, botApi);

  return { success: true };
}

/**
 * Display line for a reported result: `3:1`, plus the frame breakdown when
 * there is one — `3:1 (74:15, 60:72, …)`. Capped to fit `disputedScore`.
 * Pure — unit-tested.
 */
export function formatScoreSummary(
  player1Score: number | null,
  player2Score: number | null,
  frames: Pick<FrameInput, 'player1Points' | 'player2Points'>[] = [],
): string {
  const score = `${String(player1Score ?? '?')}:${String(player2Score ?? '?')}`;
  const summary =
    frames.length > 0
      ? `${score} (${frames
          .map((f) => `${String(f.player1Points)}:${String(f.player2Points)}`)
          .join(', ')})`
      : score;
  return summary.length > 255 ? `${summary.slice(0, 254)}…` : summary;
}

/** The report a dispute rejected — the dispute itself wipes it from the row. */
export interface DisputedReport {
  player1Score: number | null;
  player2Score: number | null;
  reportedBy: UUID | null;
  summary: string;
}

/**
 * Dispute match result. Puts the match back into play — its frames stay as the
 * draft, so the reporter can fix one frame and re-submit — and sets the dispute
 * marker (disputedAt/By/Score) so referees see it until the match completes.
 * `byAdmin`: an admin disputes from the admin panel — `userId` is the admin,
 * who need not play in the match.
 */
export async function disputeResult(
  matchId: UUID,
  userId: UUID,
  options: { byAdmin?: boolean } = {},
): Promise<{ success: boolean; error?: string; previous?: DisputedReport }> {
  const match = await getMatch(matchId);

  if (!match) return { success: false, error: 'Матч не найден' };
  if (match.status !== 'pending_confirmation') {
    return { success: false, error: 'Матч не ожидает подтверждения' };
  }
  if (
    options.byAdmin !== true &&
    match.player1Id !== userId &&
    match.player2Id !== userId
  ) {
    return { success: false, error: 'Вы не являетесь участником этого матча' };
  }

  // A dispute puts the match back into play, so it has to respect the same
  // one-match-per-player rule as startMatch. Reachable without any concurrency:
  // pending_confirmation doesn't count as busy, so a player may legitimately
  // have started their next match before the opponent disputes this one.
  const busy = await findBusyPlayerIds(
    [match.player1Id, match.player2Id],
    matchId,
  );
  if (busy.size > 0) {
    const blocked =
      match.player1Id && busy.has(match.player1Id)
        ? playerSlotName({
            name: match.player1Name,
            surname: match.player1Surname,
            username: match.player1Username,
          })
        : playerSlotName({
            name: match.player2Name,
            surname: match.player2Surname,
            username: match.player2Username,
          });
    return {
      success: false,
      error: `Нельзя вернуть матч в игру: ${blocked} уже играет другой матч`,
    };
  }

  // Read before the update. Frames can't change meanwhile: draft edits are
  // guarded on scheduled/in_progress (editFrameDraft).
  const frames = await getMatchFrames(matchId);
  const previous: DisputedReport = {
    player1Score: match.player1Score,
    player2Score: match.player2Score,
    reportedBy: match.reportedBy,
    summary: formatScoreSummary(match.player1Score, match.player2Score, frames),
  };

  const now = new Date();
  // The frame rows are kept: back in in_progress they become the draft again
  // (see matchFrames), so the disputed frame can be fixed and the result
  // re-submitted without re-entering the whole match.
  const updated = await db
    .update(matches)
    .set({
      status: 'in_progress',
      player1Score: null,
      player2Score: null,
      winnerId: null,
      reportedBy: null,
      disputedAt: now,
      disputedBy: userId,
      disputedScore: previous.summary,
      updatedAt: now,
    })
    .where(
      and(
        eq(matches.id, matchId),
        eq(matches.status, 'pending_confirmation'),
        noOtherMatchOccupyingPlayers(matchId),
      ),
    )
    .returning();

  if (!updated.length) {
    return { success: false, error: STALE_STATUS_ERROR };
  }

  return { success: true, previous };
}

/**
 * Set technical result for a match
 */
export async function setTechnicalResult(
  matchId: UUID,
  winnerId: UUID,
  reason: string,
  setById: UUID,
  botApi?: Api,
): Promise<{ success: boolean; error?: string }> {
  const match = await getMatch(matchId);

  if (!match) return { success: false, error: 'Матч не найден' };
  if (match.status === 'completed' || match.status === 'cancelled') {
    return { success: false, error: 'Матч уже завершён или отменён' };
  }
  if (match.player1Id !== winnerId && match.player2Id !== winnerId) {
    return { success: false, error: 'Победитель должен быть участником матча' };
  }

  const tournament = await getTournament(match.tournamentId);
  if (!tournament) return { success: false, error: 'Турнир не найден' };

  const winScore = winScoreForMatch(match, tournament);
  const player1Score = match.player1Id === winnerId ? winScore : 0;
  const player2Score = match.player2Id === winnerId ? winScore : 0;

  const applied = await db.transaction(async (tx) => {
    // Status-guarded so a technical result racing a confirmation or a
    // referee result completes the match once — advanceWinner must not run
    // twice and place the winner in two slots.
    const rows = await tx
      .update(matches)
      .set({
        player1Score,
        player2Score,
        winnerId,
        status: 'completed',
        isTechnicalResult: true,
        technicalReason: reason,
        confirmedBy: setById,
        completedAt: new Date(),
        ...CLEARED_CALL,
        ...CLEARED_DISPUTE,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(matches.id, matchId),
          inArray(matches.status, ACTIVE_MATCH_STATUSES),
        ),
      )
      .returning({ id: matches.id });
    if (!rows.length) return false;
    // Frames saved while the match was in play don't describe a technical
    // result — drop them so they never reach frame points / max breaks.
    await deleteMatchFrames(tx, matchId);
    return true;
  });

  if (!applied) return { success: false, error: STALE_STATUS_ERROR };

  if (botApi) {
    try {
      const updated = await getMatch(matchId);
      if (updated) await notifyTechnicalResult(botApi, updated);
    } catch (err) {
      console.error(`Failed to notify technical result for ${matchId}:`, err);
    }
  }

  await advanceWinner(matchId, botApi);

  return { success: true };
}

export type RefereeResultInput =
  | { kind: 'score'; player1Score: number; player2Score: number }
  | { kind: 'frames'; frames: FrameInput[] };

/**
 * Referee records the FINAL result of a match: it goes straight to
 * `completed` — no player confirmation — and the winner advances. Works from
 * any active status, so it also overrides a pending player report and closes
 * a disputed match. Snooker matches may pass the frame breakdown; an aggregate
 * score drops any draft frames (they would no longer match it).
 *
 * The caller checks that `refereeId` may manage the tournament.
 */
export async function recordRefereeResult(
  matchId: UUID,
  refereeId: UUID,
  input: RefereeResultInput,
  botApi?: Api,
): Promise<
  { success: true; wasDisputed: boolean } | { success: false; error: string }
> {
  const match = await getMatch(matchId);
  if (!match) return { success: false, error: 'Матч не найден' };
  if (match.status === 'completed' || match.status === 'cancelled') {
    return { success: false, error: 'Матч уже завершён или отменён' };
  }
  if (!match.player1Id || !match.player2Id) {
    return { success: false, error: 'У матча нет обоих игроков' };
  }

  const tournament = await getTournament(match.tournamentId);
  if (!tournament) return { success: false, error: 'Турнир не найден' };
  if (tournament.status !== 'in_progress') {
    return { success: false, error: 'Турнир не идёт' };
  }

  const winScore = winScoreForMatch(match, tournament);
  let result: { player1Score: number; player2Score: number; winnerId: UUID };
  let frames: FrameInput[] = [];
  if (input.kind === 'score') {
    const { player1Score, player2Score } = input;
    // validateCorrectionScores alone would accept 3:5 in a race to 3.
    for (const score of [player1Score, player2Score]) {
      if (!Number.isInteger(score) || score < 0 || score > winScore) {
        return {
          success: false,
          error: `Счёт должен быть от 0 до ${String(winScore)}`,
        };
      }
    }
    const error = validateCorrectionScores(
      player1Score,
      player2Score,
      winScore,
    );
    if (error) return { success: false, error };
    result = {
      player1Score,
      player2Score,
      winnerId: player1Score === winScore ? match.player1Id : match.player2Id,
    };
  } else {
    frames = input.frames;
    const draftError = validateFrameDraft(frames, winScore);
    if (draftError) return { success: false, error: draftError };
    const derived = deriveFrameResult(
      frames,
      winScore,
      match.player1Id,
      match.player2Id,
    );
    if ('error' in derived) return { success: false, error: derived.error };
    result = derived;
  }

  const now = new Date();
  let wasDisputed = false;
  try {
    await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ disputedAt: matches.disputedAt })
        .from(matches)
        .where(
          and(
            eq(matches.id, matchId),
            inArray(matches.status, ACTIVE_MATCH_STATUSES),
          ),
        )
        .for('update');
      if (!locked) throw new Error(STALE_STATUS_ERROR);
      wasDisputed = locked.disputedAt !== null;

      await tx
        .update(matches)
        .set({
          status: 'completed',
          player1Score: result.player1Score,
          player2Score: result.player2Score,
          winnerId: result.winnerId,
          reportedBy: refereeId,
          confirmedBy: refereeId,
          isTechnicalResult: false,
          technicalReason: null,
          startedAt: sql`coalesce(${matches.startedAt}, now())`,
          completedAt: now,
          ...CLEARED_CALL,
          ...CLEARED_DISPUTE,
          updatedAt: now,
        })
        .where(eq(matches.id, matchId));

      await deleteMatchFrames(tx, matchId);
      if (frames.length > 0) {
        await tx.insert(matchFrames).values(
          frames.map((frame, i) => ({
            matchId,
            frameNumber: i + 1,
            player1Points: frame.player1Points,
            player2Points: frame.player2Points,
            player1Break: frame.player1Break ?? null,
            player2Break: frame.player2Break ?? null,
          })),
        );
      }
    });
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }

  // Same order as setTechnicalResult: the result message reaches the players
  // before advancement calls anyone to their next table.
  if (botApi) {
    try {
      const updated = await getMatch(matchId);
      if (updated) await notifyRefereeResult(botApi, updated, frames);
    } catch (err) {
      console.error(`Failed to notify referee result for ${matchId}:`, err);
    }
  }

  await advanceWinner(matchId, botApi);

  return { success: true, wasDisputed };
}

/**
 * Whether advancement goes through random slot placement. The flag is ignored
 * for formats without a pure elimination bracket: a stale `true` on a
 * round-robin / groups_playoff tournament would otherwise route group matches
 * into the DE pool map and complete the tournament mid-stage.
 */
function usesRandomAdvancement(tournament: {
  format: ITournamentFormat;
  randomAdvancement: boolean;
}): boolean {
  return (
    tournament.randomAdvancement && supportsRandomAdvancement(tournament.format)
  );
}

/**
 * Advance winner to next match and free the table
 */
export async function advanceWinner(
  matchId: UUID,
  botApi?: Api,
): Promise<void> {
  const match = await db.query.matches.findFirst({
    where: eq(matches.id, matchId),
  });

  if (!match?.winnerId) return;

  await advanceCompletedMatch({ ...match, winnerId: match.winnerId }, botApi);
  if (botApi) await fillTablesForFreedPlayers(match, botApi);
}

/** advanceWinner's routing: place the winner (and DE loser), free the table. */
async function advanceCompletedMatch(
  match: Match & { winnerId: UUID },
  botApi?: Api,
): Promise<void> {
  const tournament = await getTournament(match.tournamentId);
  if (!tournament) return;

  const loserId =
    match.player1Id === match.winnerId ? match.player2Id : match.player1Id;

  if (usesRandomAdvancement(tournament)) {
    await advanceWinnerRandom(match, loserId, tournament, botApi);
    return;
  }

  if (tournament.format === 'groups_playoff' && match.phase === 'group') {
    // Group matches don't advance a winner anywhere (qualification is by
    // standings). Free the table, and once the whole group phase is complete,
    // generate + start the playoff. Dynamic import avoids a static import cycle
    // with tournamentStartService.
    if (match.tableId && botApi) {
      await onTableFreed(match.tournamentId, match.tableId, botApi);
    }
    if (await allGroupMatchesComplete(match.tournamentId)) {
      const { maybeStartPlayoffPhase } =
        await import('./tournamentStartService.js');
      await maybeStartPlayoffPhase(match.tournamentId, botApi);
    }
    return;
  }
  // groups_playoff playoff-phase matches fall through to the single-elimination
  // nextMatchId wiring below.

  if (tournament.format === 'round_robin') {
    // RR-матчи не имеют nextMatchId: завершаем турнир только когда сыграны все матчи.
    if (await checkTournamentCompletion(match.tournamentId)) {
      await completeTournament(match.tournamentId);
    }
    // Стол освобождается после каждого матча независимо от завершения турнира.
    if (match.tableId && botApi) {
      await onTableFreed(match.tournamentId, match.tableId, botApi);
    }
    return;
  }

  if (!match.nextMatchId) {
    await completeTournament(match.tournamentId);
    // Free the table even at tournament end (no-op since no next match)
    if (match.tableId && botApi) {
      await onTableFreed(match.tournamentId, match.tableId, botApi);
    }
    return;
  }

  const nextMatch = await db.query.matches.findFirst({
    where: eq(matches.id, match.nextMatchId),
  });

  if (!nextMatch) return;

  const slot =
    match.nextMatchPosition ??
    (match.position % 2 === 1 ? 'player1' : 'player2');

  if (slot === 'player1') {
    await db
      .update(matches)
      .set({ player1Id: match.winnerId, updatedAt: new Date() })
      .where(eq(matches.id, nextMatch.id));
  } else {
    await db
      .update(matches)
      .set({ player2Id: match.winnerId, updatedAt: new Date() })
      .where(eq(matches.id, nextMatch.id));
  }

  await maybeAutoResolveWalkover(
    nextMatch.id,
    slot === 'player1' ? 'player1' : 'player2',
    match.winnerId,
    botApi,
  );

  if (
    tournament.format === 'double_elimination' &&
    match.bracketType === 'winners' &&
    loserId
  ) {
    await advanceLoserToLosersBracket(match, loserId, botApi);
  }

  // Free the table and assign to next ready match
  if (match.tableId && botApi) {
    await onTableFreed(match.tournamentId, match.tableId, botApi);
  }
}

/**
 * Random-mode advancement: place winner (and, for double-elim winners-bracket
 * matches, the loser too) into a random free slot of the corresponding
 * next-round pool. Used for tournaments with `randomAdvancement = true`.
 */
async function advanceWinnerRandom(
  match: Match,
  loserId: UUID | null,
  tournament: {
    format: ITournamentFormat;
    mergeRound: number;
    confirmedParticipants: number | null;
    maxParticipants: number;
  },
  botApi?: Api,
): Promise<void> {
  if (!match.winnerId) return;

  if (tournament.format === 'single_elimination') {
    await advanceWinnerRandomSingleElim(match, botApi);
    return;
  }

  const { mergeRound, bracketSize } = deBracketDims(tournament);
  const winnerPool = getRandomTargetPool(match, true, mergeRound, bracketSize);

  if (winnerPool === null) {
    await completeTournament(match.tournamentId);
    if (match.tableId && botApi) {
      await onTableFreed(match.tournamentId, match.tableId, botApi);
    }
    return;
  }

  const placedWinner = await placeIntoRandomFreeSlot(
    match.tournamentId,
    winnerPool,
    match.winnerId,
  );
  await maybeAutoResolveWalkover(
    placedWinner.matchId,
    placedWinner.slot,
    match.winnerId,
    botApi,
  );

  if (match.bracketType === 'winners' && loserId) {
    const loserPool = getRandomTargetPool(
      match,
      false,
      mergeRound,
      bracketSize,
    );
    if (loserPool) {
      const placedLoser = await placeIntoRandomFreeSlot(
        match.tournamentId,
        loserPool,
        loserId,
      );
      await maybeAutoResolveWalkover(
        placedLoser.matchId,
        placedLoser.slot,
        loserId,
        botApi,
      );
    }
  }

  if (match.tableId && botApi) {
    await onTableFreed(match.tournamentId, match.tableId, botApi);
  }
}

/**
 * Random-mode advancement for single elimination: place the winner into a
 * random free slot of the next round (all matches are `winners`). The loser is
 * simply eliminated. When the next round has no matches, the tournament is over.
 */
async function advanceWinnerRandomSingleElim(
  match: Match,
  botApi?: Api,
): Promise<void> {
  if (!match.winnerId) return;

  const nextRound = match.round + 1;
  const nextRoundMatches = await db.query.matches.findMany({
    where: and(
      eq(matches.tournamentId, match.tournamentId),
      eq(matches.bracketType, 'winners'),
      eq(matches.round, nextRound),
    ),
  });

  if (nextRoundMatches.length === 0) {
    await completeTournament(match.tournamentId);
    if (match.tableId && botApi) {
      await onTableFreed(match.tournamentId, match.tableId, botApi);
    }
    return;
  }

  const placed = await placeIntoRandomFreeSlot(
    match.tournamentId,
    { bracketType: 'winners', round: nextRound },
    match.winnerId,
  );
  await maybeAutoResolveWalkover(
    placed.matchId,
    placed.slot,
    match.winnerId,
    botApi,
  );

  if (match.tableId && botApi) {
    await onTableFreed(match.tournamentId, match.tableId, botApi);
  }
}

/**
 * Where the loser of a winners-bracket match drops into the losers bracket.
 * Reads the routing the generator stored on the row (`losersNextMatchPosition` +
 * `losersNextMatchSlot`), so it works for any bracket size / merge round. Returns
 * null when the loser is eliminated (no drop stored). Single source of truth
 * shared by advanceLoserToLosersBracket (forward) and the correction rollback
 * (reverse), so the two can never drift.
 */
export function loserTarget(
  match: Match,
): { position: number; slot: 'player1Id' | 'player2Id' } | null {
  if (match.bracketType !== 'winners') return null;
  if (match.losersNextMatchPosition == null) return null;

  const slot = match.losersNextMatchSlot;
  if (slot === 'player1' || slot === 'player2') {
    return {
      position: match.losersNextMatchPosition,
      slot: slot === 'player1' ? 'player1Id' : 'player2Id',
    };
  }

  // Backward-compat fallback for rows created before `losersNextMatchSlot`
  // existed (the historical fixed 16-slot, merge-round-2 layout): round 1 →
  // odd position to player1 / even to player2; round 2 → player2.
  return {
    position: match.losersNextMatchPosition,
    slot:
      match.round === 1
        ? match.position % 2 === 1
          ? 'player1Id'
          : 'player2Id'
        : 'player2Id',
  };
}

async function advanceLoserToLosersBracket(
  match: Match,
  loserId: UUID,
  botApi?: Api,
): Promise<void> {
  const target = loserTarget(match);
  if (!target) return;

  const losersMatch = await db.query.matches.findFirst({
    where: and(
      eq(matches.tournamentId, match.tournamentId),
      eq(matches.position, target.position),
    ),
  });

  if (!losersMatch) {
    console.error(
      `Losers match not found at position ${String(target.position)} for tournament ${match.tournamentId}`,
    );
    return;
  }

  await db
    .update(matches)
    .set({ [target.slot]: loserId, updatedAt: new Date() })
    .where(eq(matches.id, losersMatch.id));

  const filledSlot: 'player1' | 'player2' =
    target.slot === 'player1Id' ? 'player1' : 'player2';
  await maybeAutoResolveWalkover(losersMatch.id, filledSlot, loserId, botApi);
}

/**
 * After a real player is placed into a slot, check if the OTHER slot is
 * walkover-bound (null with playerNIsWalkover=true). If so, auto-complete
 * the match with the just-placed player as winner and recursively propagate.
 */
async function maybeAutoResolveWalkover(
  matchId: UUID,
  filledSlot: 'player1' | 'player2',
  filledPlayerId: UUID,
  botApi?: Api,
): Promise<void> {
  const target = await db.query.matches.findFirst({
    where: eq(matches.id, matchId),
  });
  if (!target) return;
  if (target.status === 'completed') return;

  const otherIsWalkover =
    filledSlot === 'player1'
      ? target.player2IsWalkover
      : target.player1IsWalkover;
  const otherPlayerId =
    filledSlot === 'player1' ? target.player2Id : target.player1Id;

  if (!otherIsWalkover || otherPlayerId !== null) return;

  await db
    .update(matches)
    .set({
      winnerId: filledPlayerId,
      status: 'completed',
      isTechnicalResult: true,
      technicalReason: 'walkover',
      completedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(matches.id, target.id));

  await advanceWinner(target.id, botApi);
}

/**
 * True once every group-phase match of a groups_playoff tournament is completed.
 * Used to trigger the group→playoff transition.
 */
export async function allGroupMatchesComplete(
  tournamentId: UUID,
): Promise<boolean> {
  const groupMatches = await db.query.matches.findMany({
    where: and(
      eq(matches.tournamentId, tournamentId),
      eq(matches.phase, 'group'),
    ),
  });
  if (groupMatches.length === 0) return false;
  return groupMatches.every((m) => m.status === 'completed');
}

/**
 * Check if tournament is complete
 */
export async function checkTournamentCompletion(
  tournamentId: UUID,
): Promise<boolean> {
  const tournament = await getTournament(tournamentId);
  if (!tournament) return false;

  const allMatches = await getTournamentMatches(tournamentId);
  const completedMatches = allMatches.filter((m) => m.status === 'completed');

  if (tournament.format === 'groups_playoff') {
    // Not complete until the playoff exists and its final (highest-round playoff
    // match) is done. Before the playoff is generated there are only group rows,
    // so this returns false and the tournament does not complete at end of groups.
    const playoff = allMatches.filter((m) => m.phase === 'playoff');
    if (playoff.length === 0) return false;
    const maxRound = playoff.reduce((max, m) => Math.max(max, m.round), 0);
    return playoff.find((m) => m.round === maxRound)?.status === 'completed';
  }

  if (tournament.format === 'single_elimination') {
    // The final is the single highest-round winners match. Detecting it by the
    // absence of `nextMatchId` breaks under random advancement (pointers are
    // stripped from every match), so key off the max round instead.
    const winnersMatches = allMatches.filter(
      (m) => m.bracketType === 'winners',
    );
    const maxRound = winnersMatches.reduce(
      (max, m) => Math.max(max, m.round),
      0,
    );
    const finalMatch = winnersMatches.find((m) => m.round === maxRound);
    return finalMatch?.status === 'completed';
  }

  if (tournament.format === 'double_elimination') {
    // The terminal match is the single highest-round winners match (the merge
    // playoff final / grand final). Keying off max round is robust to any bracket
    // size, merge round, and random advancement (where pointers are stripped).
    const winnersMatches = allMatches.filter(
      (m) => m.bracketType === 'winners',
    );
    const maxRound = winnersMatches.reduce(
      (max, m) => Math.max(max, m.round),
      0,
    );
    const finalMatch = winnersMatches.find((m) => m.round === maxRound);
    return finalMatch?.status === 'completed';
  }

  return completedMatches.length === allMatches.length;
}

/**
 * Get match statistics for a tournament
 */
export async function getMatchStats(tournamentId: UUID): Promise<{
  total: number;
  completed: number;
  inProgress: number;
  scheduled: number;
}> {
  const allMatches = await getTournamentMatches(tournamentId);

  return {
    total: allMatches.length,
    completed: allMatches.filter((m) => m.status === 'completed').length,
    inProgress: allMatches.filter(
      (m) => m.status === 'in_progress' || m.status === 'pending_confirmation',
    ).length,
    scheduled: allMatches.filter((m) => m.status === 'scheduled').length,
  };
}

/**
 * Start a match manually (change status from scheduled to in_progress)
 */
export async function startMatch(
  matchId: UUID,
): Promise<{ success: boolean; error?: string; match?: Match }> {
  try {
    const match = await getMatch(matchId);
    if (!match) return { success: false, error: 'Матч не найден' };
    if (match.status !== 'scheduled') {
      return {
        success: false,
        error: 'Матч можно начать только из статуса «Запланирован»',
      };
    }

    // A person plays at one table at a time, so check + start must be atomic:
    // under READ COMMITTED two concurrent starts of DIFFERENT matches sharing a
    // player would both pass a plain read-side check and both commit. Lock each
    // player id instead, sorted so two overlapping matches can't deadlock.
    return await db.transaction(async (tx) => {
      const playerIds = [match.player1Id, match.player2Id]
        .filter((id): id is UUID => id !== null)
        .sort();
      for (const playerId of playerIds) {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${playerId}))`,
        );
      }

      const busy = await findBusyPlayerIds(playerIds, matchId, tx);
      if (busy.size > 0) {
        const names: string[] = [];
        if (match.player1Id && busy.has(match.player1Id)) {
          names.push(
            playerSlotName({
              name: match.player1Name,
              surname: match.player1Surname,
              username: match.player1Username,
            }),
          );
        }
        if (match.player2Id && busy.has(match.player2Id)) {
          names.push(
            playerSlotName({
              name: match.player2Name,
              surname: match.player2Surname,
              username: match.player2Username,
            }),
          );
        }
        return { success: false, error: busyPlayersMessage(names) };
      }

      const updatedMatch = await tx
        .update(matches)
        .set({
          status: 'in_progress',
          startedAt: new Date(),
          // Disarm the no-show alert of a called match started by a referee.
          // calledAt / ready marks stay as history; nothing reads them once
          // the match is in_progress.
          callDeadlineAt: null,
          noShowAlertedAt: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(matches.id, matchId),
            eq(matches.status, 'scheduled'),
            noOtherMatchOccupyingPlayers(matchId),
          ),
        )
        .returning();

      if (!updatedMatch[0]) {
        return {
          success: false,
          error: 'Статус матча изменился, обновите страницу',
        };
      }

      return { success: true, match: updatedMatch[0] };
    });
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

/**
 * Set or clear a match's scheduled date/time (per-match scheduling). Does not
 * touch the match status — scheduling is independent of starting the match.
 * Pass `null` to clear the schedule. `previous` is the time it replaced, so
 * callers can tell the players a set time was cancelled.
 */
export async function setMatchSchedule(
  matchId: UUID,
  scheduledAt: Date | null,
): Promise<{
  success: boolean;
  error?: string;
  match?: Match;
  previous?: Date | null;
}> {
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx
        .select({ scheduledAt: matches.scheduledAt })
        .from(matches)
        .where(eq(matches.id, matchId))
        .for('update');
      if (!before) return { success: false, error: 'Матч не найден' };

      const [updated] = await tx
        .update(matches)
        .set({ scheduledAt, updatedAt: new Date() })
        .where(eq(matches.id, matchId))
        .returning();
      if (!updated) return { success: false, error: 'Матч не найден' };

      return { success: true, match: updated, previous: before.scheduledAt };
    });
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

// ── Result correction (admin) ────────────────────────────────────────────────

/**
 * Validate a corrected score using the same rule as reportResult: exactly one
 * player must reach winScore, and not both. Returns an error string or null.
 */
export function validateCorrectionScores(
  player1Score: number,
  player2Score: number,
  winScore: number,
): string | null {
  if (player1Score !== winScore && player2Score !== winScore) {
    return `Один из игроков должен набрать ${String(winScore)} ${pluralRu(winScore, 'победу', 'победы', 'побед')}`;
  }
  if (player1Score === winScore && player2Score === winScore) {
    return 'Оба игрока не могут выиграть';
  }
  return null;
}

/** Find which slot of a random-format pool currently holds the given player. */
async function findPlayerSlotInPool(
  exec: Executor,
  tournamentId: UUID,
  pool: { bracketType: 'winners' | 'losers'; round: number },
  playerId: UUID,
): Promise<{ match: Match; slot: 'player1' | 'player2' } | null> {
  const candidates = await exec.query.matches.findMany({
    where: and(
      eq(matches.tournamentId, tournamentId),
      eq(matches.bracketType, pool.bracketType),
      eq(matches.round, pool.round),
    ),
  });
  for (const m of candidates) {
    if (m.player1Id === playerId) return { match: m, slot: 'player1' };
    if (m.player2Id === playerId) return { match: m, slot: 'player2' };
  }
  return null;
}

/**
 * Walk the downstream closure of a completed match: for every match that holds
 * a player advanced from `match` (its winner via nextMatchId / random pool, and
 * — in double-elimination — its loser via the losers bracket), recurse first
 * (so the row is still intact when read), then invoke `visit`. Read-only on its
 * own; the visitor decides what to do. Shared by previewCorrection (count) and
 * correctMatchResult (reset), so the two can never diverge.
 */
async function walkDownstream(
  exec: Executor,
  match: Match,
  tournament: {
    format: ITournamentFormat;
    randomAdvancement: boolean;
    mergeRound: number;
    confirmedParticipants: number | null;
    maxParticipants: number;
  },
  visit: DownstreamVisitor,
): Promise<void> {
  if (!match.winnerId) return;

  const loserId =
    match.player1Id === match.winnerId ? match.player2Id : match.player1Id;

  const { mergeRound, bracketSize } = deBracketDims(tournament);

  const placements: {
    match: Match;
    slot: 'player1' | 'player2';
    player: UUID;
  }[] = [];

  if (usesRandomAdvancement(tournament)) {
    // Single elimination uses a plain next-round pool; double elimination uses
    // the merge-round-aware getRandomTargetPool.
    const winnerPool =
      tournament.format === 'single_elimination'
        ? { bracketType: 'winners' as const, round: match.round + 1 }
        : getRandomTargetPool(match, true, mergeRound, bracketSize);
    if (winnerPool) {
      const found = await findPlayerSlotInPool(
        exec,
        match.tournamentId,
        winnerPool,
        match.winnerId,
      );
      if (found) {
        placements.push({
          match: found.match,
          slot: found.slot,
          player: match.winnerId,
        });
      }
    }
    if (
      tournament.format === 'double_elimination' &&
      match.bracketType === 'winners' &&
      loserId
    ) {
      const loserPool = getRandomTargetPool(
        match,
        false,
        mergeRound,
        bracketSize,
      );
      if (loserPool) {
        const found = await findPlayerSlotInPool(
          exec,
          match.tournamentId,
          loserPool,
          loserId,
        );
        if (found) {
          placements.push({
            match: found.match,
            slot: found.slot,
            player: loserId,
          });
        }
      }
    }
  } else {
    if (match.nextMatchId) {
      const slot: 'player1' | 'player2' =
        match.nextMatchPosition === 'player1' ||
        match.nextMatchPosition === 'player2'
          ? match.nextMatchPosition
          : match.position % 2 === 1
            ? 'player1'
            : 'player2';
      const next = await exec.query.matches.findFirst({
        where: eq(matches.id, match.nextMatchId),
      });
      const nextSlotId = slot === 'player1' ? next?.player1Id : next?.player2Id;
      if (next && nextSlotId === match.winnerId) {
        placements.push({ match: next, slot, player: match.winnerId });
      }
    }

    if (
      tournament.format === 'double_elimination' &&
      match.bracketType === 'winners' &&
      loserId
    ) {
      const target = loserTarget(match);
      if (target) {
        const losersMatch = await exec.query.matches.findFirst({
          where: and(
            eq(matches.tournamentId, match.tournamentId),
            eq(matches.position, target.position),
          ),
        });
        const slot: 'player1' | 'player2' =
          target.slot === 'player1Id' ? 'player1' : 'player2';
        const slotId =
          slot === 'player1' ? losersMatch?.player1Id : losersMatch?.player2Id;
        if (losersMatch && slotId === loserId) {
          placements.push({ match: losersMatch, slot, player: loserId });
        }
      }
    }
  }

  for (const p of placements) {
    if (p.match.status === 'completed' && p.match.winnerId) {
      await walkDownstream(exec, p.match, tournament, visit);
    }
    await visit(p.match, p.slot, p.player);
  }
}

/**
 * Reset a downstream match whose participant changed: clear only the slot fed
 * from upstream (the sibling-fed player is preserved), wipe the result, and put
 * it back to `scheduled` for a replay. Structural walkover flags are left intact
 * so re-advance can re-resolve byes.
 */
async function resetDownstream(
  exec: Executor,
  match: Match,
  slot: 'player1' | 'player2',
  affected: UUID[],
): Promise<void> {
  const slotCol = slot === 'player1' ? 'player1Id' : 'player2Id';
  await exec
    .update(matches)
    .set({
      [slotCol]: null,
      status: 'scheduled',
      winnerId: null,
      player1Score: null,
      player2Score: null,
      reportedBy: null,
      confirmedBy: null,
      isTechnicalResult: false,
      technicalReason: null,
      startedAt: null,
      completedAt: null,
      tableId: null,
      ...CLEARED_CALL,
      ...CLEARED_DISPUTE,
      updatedAt: new Date(),
    })
    .where(eq(matches.id, match.id));
  // Wipe the stale per-frame breakdown along with the nulled aggregate.
  await deleteMatchFrames(exec, match.id);
  affected.push(match.id);
}

export interface CorrectionPreview {
  valid: boolean;
  error?: string;
  winnerChanged: boolean;
  affectedCount: number;
  willReshuffle: boolean;
  tournamentWillReopen: boolean;
}

/**
 * Read-only dry run: validate a proposed correction and count how many
 * downstream matches would be reset, without writing anything.
 */
/**
 * Whether a corrected match feeds a bracket cascade (winner advances via
 * nextMatchId / loser drop). Round-robin and groups_playoff group-phase matches
 * do not — their corrections are plain score edits, no downstream rollback.
 */
function matchHasBracketCascade(
  format: ITournamentFormat,
  match: { phase: string },
): boolean {
  if (format === 'round_robin') return false;
  if (format === 'groups_playoff' && match.phase === 'group') return false;
  return true;
}

/**
 * Group-phase results lock once the playoff has been generated: recomputing
 * qualifiers mid-playoff would invalidate already-played bracket matches. Returns
 * an error string if the correction must be blocked, else null.
 */
async function groupResultLockError(
  format: ITournamentFormat,
  match: { tournamentId: UUID; phase: string },
): Promise<string | null> {
  if (format !== 'groups_playoff' || match.phase !== 'group') return null;
  const playoffExists = await db.query.matches.findFirst({
    where: and(
      eq(matches.tournamentId, match.tournamentId),
      eq(matches.phase, 'playoff'),
    ),
  });
  return playoffExists
    ? 'Групповой этап завершён, результаты группы изменить нельзя'
    : null;
}

export async function previewCorrection(
  matchId: UUID,
  newPlayer1Score: number,
  newPlayer2Score: number,
): Promise<CorrectionPreview> {
  const empty = {
    winnerChanged: false,
    affectedCount: 0,
    willReshuffle: false,
    tournamentWillReopen: false,
  };

  const match = await getMatch(matchId);
  if (!match) return { valid: false, error: 'Матч не найден', ...empty };
  if (match.status !== 'completed') {
    return {
      valid: false,
      error: 'Корректировать можно только завершённый матч',
      ...empty,
    };
  }
  if (!match.player1Id || !match.player2Id) {
    return { valid: false, error: 'У матча нет обоих игроков', ...empty };
  }

  const tournament = await getTournament(match.tournamentId);
  if (!tournament) return { valid: false, error: 'Турнир не найден', ...empty };

  const lockError = await groupResultLockError(tournament.format, match);
  if (lockError) return { valid: false, error: lockError, ...empty };

  const scoreError = validateCorrectionScores(
    newPlayer1Score,
    newPlayer2Score,
    winScoreForMatch(match, tournament),
  );
  if (scoreError) return { valid: false, error: scoreError, ...empty };

  const newWinnerId =
    newPlayer1Score > newPlayer2Score ? match.player1Id : match.player2Id;
  const winnerChanged = newWinnerId !== match.winnerId;
  const hasCascade = matchHasBracketCascade(tournament.format, match);

  let affectedCount = 0;
  if (winnerChanged && hasCascade) {
    const ids = new Set<UUID>();
    await walkDownstream(db, match, tournament, (m) => {
      ids.add(m.id);
    });
    affectedCount = ids.size;
  }

  return {
    valid: true,
    winnerChanged,
    affectedCount,
    willReshuffle: usesRandomAdvancement(tournament) && winnerChanged,
    tournamentWillReopen:
      winnerChanged && tournament.status === 'completed' && hasCascade,
  };
}

/**
 * Correct the score of a completed match. If the winner is unchanged this is a
 * plain score edit. If the winner flips, every downstream match the old winner
 * (and, in double-elimination, the old loser) advanced into is rolled back to
 * `scheduled` for replay, and the new winner is re-advanced.
 *
 * The destructive rollback runs in a transaction; re-advancement reuses the
 * existing advanceWinner after commit (its helpers close over the module-level
 * db). A failed re-advance is recoverable via the admin /advance endpoint.
 */
export async function correctMatchResult(
  matchId: UUID,
  newPlayer1Score: number,
  newPlayer2Score: number,
  reason: string,
  correctedBy: UUID,
  botApi?: Api,
): Promise<{
  success: boolean;
  error?: string;
  affectedCount?: number;
  winnerChanged?: boolean;
  warning?: string;
}> {
  const match = await getMatch(matchId);
  if (!match) return { success: false, error: 'Матч не найден' };
  if (match.status !== 'completed') {
    return {
      success: false,
      error: 'Корректировать можно только завершённый матч',
    };
  }
  if (!match.player1Id || !match.player2Id) {
    return { success: false, error: 'У матча нет обоих игроков' };
  }

  const tournament = await getTournament(match.tournamentId);
  if (!tournament) return { success: false, error: 'Турнир не найден' };

  const lockError = await groupResultLockError(tournament.format, match);
  if (lockError) return { success: false, error: lockError };

  const scoreError = validateCorrectionScores(
    newPlayer1Score,
    newPlayer2Score,
    winScoreForMatch(match, tournament),
  );
  if (scoreError) return { success: false, error: scoreError };

  const newWinnerId =
    newPlayer1Score > newPlayer2Score ? match.player1Id : match.player2Id;
  const winnerChanged = newWinnerId !== match.winnerId;
  const needsRollback =
    winnerChanged && matchHasBracketCascade(tournament.format, match);
  const affected: UUID[] = [];

  await db.transaction(async (tx) => {
    // Serialize concurrent corrections of the same match.
    await tx
      .select({ id: matches.id })
      .from(matches)
      .where(eq(matches.id, matchId))
      .for('update');

    if (needsRollback) {
      await walkDownstream(tx, match, tournament, (m, slot) =>
        resetDownstream(tx, m, slot, affected),
      );
      if (tournament.status === 'completed') {
        await tx
          .update(tournaments)
          .set({ status: 'in_progress', updatedAt: new Date() })
          .where(eq(tournaments.id, tournament.id));
      }
    }

    await tx
      .update(matches)
      .set({
        player1Score: newPlayer1Score,
        player2Score: newPlayer2Score,
        winnerId: newWinnerId,
        isCorrected: true,
        correctionReason: reason,
        isTechnicalResult: false,
        technicalReason: null,
        updatedAt: new Date(),
      })
      .where(eq(matches.id, matchId));

    // Corrections supply aggregate counts, not per-frame points; drop the stale
    // frame breakdown so it never contradicts the corrected aggregate.
    await deleteMatchFrames(tx, matchId);

    await tx.insert(matchCorrections).values({
      matchId,
      tournamentId: match.tournamentId,
      correctedBy,
      reason,
      previousPlayer1Score: match.player1Score,
      previousPlayer2Score: match.player2Score,
      previousWinnerId: match.winnerId,
      newPlayer1Score,
      newPlayer2Score,
      newWinnerId,
      affectedMatchIds: affected.length ? affected : null,
    });
  });

  if (needsRollback) {
    try {
      await advanceWinner(matchId, botApi);
    } catch (error) {
      console.error(
        `Failed to re-advance after correcting match ${matchId}:`,
        error,
      );
      return {
        success: true,
        affectedCount: affected.length,
        winnerChanged,
        warning:
          'Результат исправлен, но не удалось продвинуть победителя. Используйте «Пересинхронизировать».',
      };
    }
  }

  return { success: true, affectedCount: affected.length, winnerChanged };
}

/**
 * Admin recovery: re-run advancement for a completed match. Idempotent — used
 * to re-sync the bracket if a correction's post-commit re-advance failed.
 */
export async function resyncAdvancement(
  matchId: UUID,
  botApi?: Api,
): Promise<{ success: boolean; error?: string }> {
  const match = await getMatch(matchId);
  if (!match) return { success: false, error: 'Матч не найден' };
  if (match.status !== 'completed' || !match.winnerId) {
    return { success: false, error: 'Матч не завершён' };
  }
  await advanceWinner(matchId, botApi);
  return { success: true };
}
