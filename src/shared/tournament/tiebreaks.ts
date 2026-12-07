// How a group / round-robin table breaks a tie on match wins, and how to explain
// it to players. Shared layer: used by the pure standings logic, the bot, and both
// SPAs (via the `@server/apiTypes` re-exports). Keep it dependency-free.

import { pluralRu } from './tournamentOptions.js';

/**
 * Tiebreak levels below match wins, in the order they are applied. `pointsDiff`
 * takes part only when the group's frame points are complete; `seed` always
 * decides, so the order is total.
 */
export const tiebreakCriteria = [
  'headToHead',
  'frameDiff',
  'pointsDiff',
  'framesWon',
  'seed',
] as const;

export type TiebreakCriterion = (typeof tiebreakCriteria)[number];

/** A run of players level on wins, as the standings logic resolved it. */
export interface StandingTieInfo {
  /** 1-based ranks of the first and last tied player (inclusive). */
  fromRank: number;
  toRank: number;
  wins: number;
  /** `decidedBy[k]` put rank `fromRank + k` above rank `fromRank + k + 1`. */
  decidedBy: readonly TiebreakCriterion[];
}

const LABELS: Record<TiebreakCriterion, string> = {
  headToHead: 'личные встречи',
  frameDiff: 'разница фреймов',
  pointsDiff: 'разница очков',
  framesWon: 'выигранные фреймы',
  seed: 'жребий (номер посева)',
};

/** «по разнице фреймов поровну» — the dative form after «по». */
const DATIVE: Record<Exclude<TiebreakCriterion, 'seed'>, string> = {
  headToHead: 'личным встречам',
  frameDiff: 'разнице фреймов',
  pointsDiff: 'разнице очков',
  framesWon: 'выигранным фреймам',
};

const DECIDED: Record<TiebreakCriterion, string> = {
  headToHead: 'решили личные встречи',
  frameDiff: 'решила разница фреймов',
  pointsDiff: 'решила разница очков',
  framesWon: 'решили выигранные фреймы',
  seed: 'решил жребий (номер посева)',
};

/** Criteria in play: points only when the group's points are comparable. */
function activeCriteria(withPoints: boolean): TiebreakCriterion[] {
  return tiebreakCriteria.filter((c) => withPoints || c !== 'pointsDiff');
}

/** «a», «a и b», «a, b и c». */
function joinRu(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} и ${items[items.length - 1] ?? ''}`;
}

/**
 * The tiebreak order as one line, e.g. «При равенстве побед: личные встречи →
 * разница фреймов → … → жребий (номер посева).» Omit points where the sport has
 * no per-frame points (`withPoints: false`).
 */
export function tiebreakOrderText(withPoints: boolean): string {
  const chain = activeCriteria(withPoints)
    .map((c) => LABELS[c])
    .join(' → ');
  return `При равенстве побед: ${chain}.`;
}

/** Shown when some, but not all, of a group's matches carry frame points. */
export const POINTS_SKIPPED_TEXT =
  'Очки введены не во всех матчах группы — разница очков не учитывается.';

/**
 * Why players level on wins ended up in this order, e.g.
 * «Места 4–6, по 1 победе: по личным встречам и разнице фреймов поровну,
 * решила разница очков.» `pointsApplied` is the group's `pointsComplete`.
 */
export function describeTie(
  tie: StandingTieInfo,
  pointsApplied: boolean,
): string {
  const { fromRank, toRank, wins, decidedBy } = tie;
  const winsText =
    wins === 0
      ? 'без побед'
      : `по ${String(wins)} ${pluralRu(wins, 'победе', 'победы', 'побед')}`;
  const head = `Места ${String(fromRank)}–${String(toRank)}, ${winsText}`;

  const first = decidedBy[0];
  if (first === undefined) return `${head}.`;

  if (decidedBy.every((c) => c === first)) {
    const order = activeCriteria(pointsApplied);
    const level = order
      .slice(0, order.indexOf(first))
      .flatMap((c) => (c === 'seed' ? [] : [DATIVE[c]]));
    const levelText = level.length > 0 ? `по ${joinRu(level)} поровну, ` : '';
    return `${head}: ${levelText}${DECIDED[first]}.`;
  }

  const pairs = decidedBy.map(
    (c, k) =>
      `${String(fromRank + k)} и ${String(fromRank + k + 1)} — ${LABELS[c]}`,
  );
  return `${head}: ${pairs.join(', ')}.`;
}
