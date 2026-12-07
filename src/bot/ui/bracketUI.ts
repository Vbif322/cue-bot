import { InlineKeyboard } from 'grammy';

import {
  getRoundName,
  calculateRounds,
  getNextPowerOfTwo,
} from '@/services/bracketGenerator.js';
import type { MarkedGroupStanding } from '@/services/standingsService.js';
import {
  describeTie,
  POINTS_SKIPPED_TEXT,
  tiebreakOrderText,
} from '@/shared/tournament/tiebreaks.js';
import type {
  BracketReadModel,
  BracketPlayer,
} from '@/services/bracketReadService.js';
import type { MatchWithPlayers } from '@/bot/@types/match.js';
import { groupLetter } from '@/utils/constants.js';

import { formatPlayerName, getMatchStatusEmoji } from './matchUI.js';

/** Signed difference, always with an explicit sign for a non-negative value. */
function signed(n: number): string {
  return n >= 0 ? `+${String(n)}` : String(n);
}

/**
 * Format a standings table under `heading` — one group of the group phase, or the
 * single table of a round-robin tournament. With a qualification
 * (`qualifiersPerGroup` > 0) players who have clinched a spot get ✅, those who can
 * no longer make it get ❌, and a dashed line marks the cut. Shows wins and frame
 * difference per player, plus the points difference when the frame data is
 * complete (snooker). Below the table: why players level on wins are in this
 * order (once their matches are all played) and whether the points rule was
 * skipped.
 */
function formatStandingsTable(
  group: MarkedGroupStanding,
  heading: string,
  qualifiersPerGroup: number,
  playerMap: Map<string, BracketPlayer>,
): string {
  let text = `${heading}\n`;
  for (const row of group.rows) {
    const parts = playerMap.get(row.userId);
    const name = parts ? formatPlayerName(parts) : 'TBD';
    const mark = row.clinched ? '✅' : row.eliminated ? '❌' : '▫️';
    const diff = group.pointsComplete
      ? `${signed(row.frameDiff)} фр., ${signed(row.pointsDiff)} оч.`
      : signed(row.frameDiff);
    text += `${mark} ${String(row.rank)}. ${name} — ${String(row.wins)} поб., ${diff}\n`;
    if (row.rank === qualifiersPerGroup && row.rank < group.rows.length) {
      text += `┄┄┄┄┄┄┄┄┄┄\n`;
    }
  }
  for (const tie of group.ties) {
    if (tie.settled) text += `ℹ️ ${describeTie(tie, group.pointsComplete)}\n`;
  }
  if (group.pointsPartial) text += `⚠️ ${POINTS_SKIPPED_TEXT}\n`;
  return text + '\n';
}

/** One line on how ties are broken, under the last table. */
function formatTiebreakRules(standings: MarkedGroupStanding[]): string {
  const withPoints = standings.some((g) => g.pointsComplete || g.pointsPartial);
  return `${tiebreakOrderText(withPoints)}\n\n`;
}

/**
 * Format a section of matches (upper or lower bracket) for display, appending a
 * per-match button to `keyboard`.
 */
function formatMatchSection(
  sectionMatches: MatchWithPlayers[],
  playerMap: Map<string, BracketPlayer>,
  tournament: { format: string; mergeRound: number },
  totalRounds: number,
  keyboard: InlineKeyboard,
): string {
  const byRound = new Map<number, typeof sectionMatches>();
  for (const m of sectionMatches) {
    const existing = byRound.get(m.round);
    if (existing) {
      existing.push(m);
    } else {
      byRound.set(m.round, [m]);
    }
  }

  const rounds = Array.from(byRound.keys()).sort((a, b) => a - b);
  let text = '';

  for (const round of rounds) {
    const roundMatches = byRound.get(round);
    if (!roundMatches) continue;
    const roundName = getRoundName(
      round,
      totalRounds,
      tournament.format,
      roundMatches[0]?.bracketType ?? 'winners',
      tournament.mergeRound,
      roundMatches[0]?.phase,
      roundMatches[0]?.groupIndex ?? undefined,
    );

    text += `*${roundName}:*\n`;

    for (const match of roundMatches) {
      const p1 = match.player1Id ? playerMap.get(match.player1Id) : null;
      const p2 = match.player2Id ? playerMap.get(match.player2Id) : null;

      const player1Name = p1 ? formatPlayerName(p1) : 'TBD';
      const player2Name = p2 ? formatPlayerName(p2) : 'TBD';

      const emoji = getMatchStatusEmoji(match.status);
      let score = '';

      if (
        match.status === 'completed' ||
        match.status === 'pending_confirmation'
      ) {
        score = ` (${String(match.player1Score ?? '?')}:${String(match.player2Score ?? '?')})`;
      }

      text += `#${String(match.position)} ${emoji} ${player1Name} vs ${player2Name}${score}\n`;
      keyboard.text(`#${String(match.position)}`, `match:view:${match.id}`);
    }
    keyboard.row();
    text += '\n';
  }

  return text;
}

/**
 * Build the full bracket message text + inline keyboard from a read-model.
 * Branches by tournament format (double elimination, groups + playoff, or a
 * plain round list for single elimination / round robin).
 */
export function buildBracketView(model: BracketReadModel): {
  text: string;
  keyboard: InlineKeyboard;
} {
  const {
    tournament,
    matches: allMatches,
    stats,
    playerMap,
    totalRounds,
  } = model;

  // Group matches by round (used by the single-elim / round-robin branch).
  const matchesByRound = new Map<number, typeof allMatches>();
  for (const match of allMatches) {
    const existing = matchesByRound.get(match.round);
    if (existing) {
      existing.push(match);
    } else {
      matchesByRound.set(match.round, [match]);
    }
  }

  let text = `📊 *Сетка турнира "${tournament.name}"*\n`;
  text += `Завершено: ${String(stats.completed)}/${String(stats.total)} матчей\n\n`;

  const keyboard = new InlineKeyboard();

  if (tournament.format === 'double_elimination') {
    // Split matches by bracket type
    const winnersMatches = allMatches.filter(
      (m) => m.bracketType === 'winners',
    );
    const losersMatches = allMatches.filter((m) => m.bracketType === 'losers');

    text += `*═══ ВЕРХНЯЯ СЕТКА ═══*\n\n`;
    text += formatMatchSection(
      winnersMatches,
      playerMap,
      tournament,
      totalRounds,
      keyboard,
    );

    if (losersMatches.length > 0) {
      text += `*═══ НИЖНЯЯ СЕТКА ═══*\n\n`;
      text += formatMatchSection(
        losersMatches,
        playerMap,
        tournament,
        totalRounds,
        keyboard,
      );
    }
  } else if (tournament.format === 'groups_playoff') {
    // Group phase: per-group standings table + that group's matches. Playoff
    // phase (once generated): a single-elimination bracket sized by qualifiers.
    const groupMatches = allMatches.filter((m) => m.phase === 'group');
    const playoffMatches = allMatches.filter((m) => m.phase === 'playoff');
    const qpg = tournament.qualifiersPerGroup ?? 0;

    for (const group of model.standings) {
      text += formatStandingsTable(
        group,
        `*Группа ${groupLetter(group.groupIndex)}* (выходят ${String(qpg)})`,
        qpg,
        playerMap,
      );
      const groupSection = groupMatches.filter(
        (m) => m.groupIndex === group.groupIndex,
      );
      text += formatMatchSection(
        groupSection,
        playerMap,
        tournament,
        0,
        keyboard,
      );
    }

    if (model.standings.length > 0) {
      text += `✅ — вышел в плей-офф, ❌ — выбыл\n`;
      text += formatTiebreakRules(model.standings);
    }

    if (playoffMatches.length > 0) {
      const playoffRounds = calculateRounds(
        getNextPowerOfTwo((tournament.groupsCount ?? 0) * qpg),
      );
      text += `*═══ ПЛЕЙ-ОФФ ═══*\n\n`;
      text += formatMatchSection(
        playoffMatches,
        playerMap,
        tournament,
        playoffRounds,
        keyboard,
      );
    }
  } else {
    // Round robin: the standings table first (a single group, index 0), then the
    // rounds. Single elimination: just the rounds.
    const table = model.standings[0];
    if (tournament.format === 'round_robin' && table && table.rows.length > 0) {
      text += formatStandingsTable(
        table,
        '*═══ ТАБЛИЦА ═══*',
        0, // no qualification in a round robin — no marks, no cut line
        playerMap,
      );
      text += formatTiebreakRules([table]);
    }

    const rounds = Array.from(matchesByRound.keys()).sort((a, b) => a - b);

    for (const round of rounds) {
      const roundMatches = matchesByRound.get(round);
      if (!roundMatches) continue;
      const roundName = getRoundName(
        round,
        totalRounds,
        tournament.format,
        'winners',
        tournament.mergeRound,
        roundMatches[0]?.phase,
        roundMatches[0]?.groupIndex ?? undefined,
      );

      text += `*${roundName}:*\n`;

      for (const match of roundMatches) {
        const p1 = match.player1Id ? playerMap.get(match.player1Id) : null;
        const p2 = match.player2Id ? playerMap.get(match.player2Id) : null;

        const player1Name = p1 ? formatPlayerName(p1) : 'TBD';
        const player2Name = p2 ? formatPlayerName(p2) : 'TBD';

        const emoji = getMatchStatusEmoji(match.status);
        let score = '';

        if (
          match.status === 'completed' ||
          match.status === 'pending_confirmation'
        ) {
          score = ` (${String(match.player1Score ?? '?')}:${String(match.player2Score ?? '?')})`;
        }

        text += `${emoji} ${player1Name} vs ${player2Name}${score}\n`;

        // Add button for each match
        keyboard.text(`#${String(match.position)}`, `match:view:${match.id}`);
      }
      keyboard.row();
      text += '\n';
    }
  }

  keyboard.text('🔄 Обновить', `bracket:view:${tournament.id}`).row();

  return { text, keyboard };
}
