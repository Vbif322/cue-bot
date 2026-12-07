import type { UUID } from 'crypto';

import type {
  StandingTieInfo,
  TiebreakCriterion,
} from '../shared/tournament/tiebreaks.js';

// Pure group-standings + qualification logic for the groups_playoff format.
// NO database imports — this module operates on plain match/member lists so it is
// fully unit-testable. The DB-facing wrapper lives in groupPhaseService.ts.

export interface StandingMember {
  userId: UUID;
  /** Original tournament seed; used as the final, always-decisive tiebreak. */
  seed: number | null;
}

export interface StandingMatch {
  player1Id: UUID | null;
  player2Id: UUID | null;
  winnerId: UUID | null;
  player1Score: number | null;
  player2Score: number | null;
  status: string; // only 'completed' matches count toward standings
  /**
   * Sum of the match's per-frame points, slot-wise (`player1Points` belongs to
   * `player1Id`). `null`/absent means the match has NO per-frame breakdown:
   * non-snooker, aggregate-reported, walkover/technical, or admin-corrected (a
   * correction drops the stale frames). Presence must be null-encoded, never
   * 0-encoded — a player can legitimately score 0 points across a match.
   */
  player1Points?: number | null;
  player2Points?: number | null;
}

export interface PlayerStanding {
  userId: UUID;
  seed: number | null;
  played: number;
  wins: number;
  losses: number;
  framesWon: number;
  framesLost: number;
  frameDiff: number;
  /** Points scored/conceded across the group's frames; 0 when no frame data. */
  pointsWon: number;
  pointsLost: number;
  pointsDiff: number;
  /** 1-based final position within the group (always unique — seed breaks ties). */
  rank: number;
}

/** Players level on wins and how the tiebreak separated them. */
export interface StandingTie extends StandingTieInfo {
  /**
   * Every tied player has played all their group matches, so this order is final
   * (until then it is provisional and not worth explaining to players).
   */
  settled: boolean;
}

export interface GroupStanding {
  groupIndex: number;
  rows: PlayerStanding[]; // sorted best-first
  /** Runs of 2+ players level on wins, top to bottom. */
  ties: StandingTie[];
  /**
   * Some, but not all, real matches carry frame points: the points rule exists
   * for this group but was skipped. Worth telling players about.
   */
  pointsPartial: boolean;
  /**
   * True when every completed non-walkover match of the group carries a frame
   * breakdown, i.e. `pointsDiff` is comparable across the whole group. Only then
   * does the points difference take part in the tiebreak, and only then should a
   * UI show a points column.
   */
  pointsComplete: boolean;
}

/** Lower seed number is better; a missing seed sorts last. */
function seedRank(seed: number | null): number {
  return seed ?? Number.POSITIVE_INFINITY;
}

type Mutable = Omit<PlayerStanding, 'rank'>;

/**
 * Compute the ranked standing of a single group from its completed matches.
 *
 * Tiebreak order (each level only re-orders players still tied above it):
 *   1. match wins
 *   2. head-to-head wins among the currently-tied subset (computed as a per-player
 *      scalar over the subset, so it stays transitive; a cycle like A>B>C>A leaves
 *      everyone equal and falls through)
 *   3. frame difference (framesWon − framesLost)
 *   4. points difference — ONLY when the group's frame data is complete
 *      (see `pointsComplete`); otherwise this level is skipped entirely
 *   5. frames won
 *   6. best seed (decisive — guarantees a total order, never stalls)
 */
export function computeGroupStanding(
  groupIndex: number,
  members: StandingMember[],
  groupMatches: StandingMatch[],
): GroupStanding {
  const stats = new Map<UUID, Mutable>();
  for (const m of members) {
    stats.set(m.userId, {
      userId: m.userId,
      seed: m.seed,
      played: 0,
      wins: 0,
      losses: 0,
      framesWon: 0,
      framesLost: 0,
      frameDiff: 0,
      pointsWon: 0,
      pointsLost: 0,
      pointsDiff: 0,
    });
  }

  // All completed matches count. A match against a walkover (a missing slot) has
  // one null player — it still counts as a win for the real member who is present.
  const completed = groupMatches.filter((m) => m.status === 'completed');

  for (const m of completed) {
    const { player1Id, player2Id } = m;
    const p1 = player1Id != null ? stats.get(player1Id) : undefined;
    const p2 = player2Id != null ? stats.get(player2Id) : undefined;
    const s1 = m.player1Score ?? 0;
    const s2 = m.player2Score ?? 0;
    const q1 = m.player1Points ?? 0;
    const q2 = m.player2Points ?? 0;

    if (p1 && p2) {
      // Real vs real.
      p1.played += 1;
      p2.played += 1;
      p1.framesWon += s1;
      p1.framesLost += s2;
      p2.framesWon += s2;
      p2.framesLost += s1;
      p1.pointsWon += q1;
      p1.pointsLost += q2;
      p2.pointsWon += q2;
      p2.pointsLost += q1;
      if (m.winnerId === player1Id) {
        p1.wins += 1;
        p2.losses += 1;
      } else if (m.winnerId === player2Id) {
        p2.wins += 1;
        p1.losses += 1;
      }
    } else if (p1 && !p2) {
      // Real (player1) vs walkover.
      p1.played += 1;
      p1.framesWon += s1;
      p1.framesLost += s2;
      p1.pointsWon += q1;
      p1.pointsLost += q2;
      if (m.winnerId === player1Id) p1.wins += 1;
      else p1.losses += 1;
    } else if (p2 && !p1) {
      // Real (player2) vs walkover.
      p2.played += 1;
      p2.framesWon += s2;
      p2.framesLost += s1;
      p2.pointsWon += q2;
      p2.pointsLost += q1;
      if (m.winnerId === player2Id) p2.wins += 1;
      else p2.losses += 1;
    }
  }

  for (const s of stats.values()) {
    s.frameDiff = s.framesWon - s.framesLost;
    s.pointsDiff = s.pointsWon - s.pointsLost;
  }

  // Is the points difference comparable across this group?
  //
  // A structural walkover (a missing slot) never has frames and contributes 0 points
  // to everyone; a round-robin hands every real member the same number of them, so it
  // is a constant offset and cannot skew the comparison — exempt it, or every
  // under-filled group would lose the tiebreak for good.
  //
  // A match between two REAL players with no frames (technical winScore-0 result,
  // aggregate-reported score, admin correction — corrections delete the frames) is a
  // different matter: it too contributes 0 to both, but winning a real match normally
  // contributes a *positive* points difference, so that shortfall shifts the player
  // against their group rivals. Such a match therefore closes the gate for the whole
  // group. (It does not distort frameDiff — a 3-0 is a plausible frame score — which is
  // why frames are not gated and points are: the points scale is two orders of
  // magnitude larger, so a single match would outweigh the entire group.)
  const scorable = completed.filter(
    (m) => m.player1Id != null && m.player2Id != null,
  );
  const hasPoints = (m: StandingMatch): boolean =>
    m.player1Points != null && m.player2Points != null;
  const pointsComplete = scorable.length > 0 && scorable.every(hasPoints);
  const pointsPartial = !pointsComplete && scorable.some(hasPoints);

  // Head-to-head wins of `player` against the given tied subset (completed only).
  const h2hWins = (playerId: UUID, subset: Set<UUID>): number =>
    completed.filter((m) => {
      const { player1Id, player2Id } = m;
      if (player1Id == null || player2Id == null) return false;
      if (m.winnerId !== playerId) return false;
      return (
        (player1Id === playerId && subset.has(player2Id)) ||
        (player2Id === playerId && subset.has(player1Id))
      );
    }).length;

  const ordered = [...stats.values()];
  // 1. Primary sort by wins; partition into equal-wins tiers.
  ordered.sort((a, b) => b.wins - a.wins);

  const sorted: Mutable[] = [];
  const ties: StandingTie[] = [];
  let i = 0;
  while (i < ordered.length) {
    let j = i + 1;
    while (j < ordered.length && ordered[j]?.wins === ordered[i]?.wins) j++;
    const tier = ordered.slice(i, j);
    if (tier.length === 1) {
      sorted.push(...tier);
    } else {
      const tierIds = new Set(tier.map((t) => t.userId));
      const h2h = new Map<UUID, number>(
        tier.map((t) => [t.userId, h2hWins(t.userId, tierIds)]),
      );
      // Tiebreak levels in order; each comparator puts the better player first.
      // `|| 0` turns the NaN of two missing seeds (∞ − ∞) into a tie.
      const levels: {
        criterion: TiebreakCriterion;
        cmp: (a: Mutable, b: Mutable) => number;
      }[] = [
        {
          criterion: 'headToHead',
          cmp: (a, b) => (h2h.get(b.userId) ?? 0) - (h2h.get(a.userId) ?? 0),
        },
        { criterion: 'frameDiff', cmp: (a, b) => b.frameDiff - a.frameDiff },
        {
          criterion: 'pointsDiff',
          cmp: (a, b) => (pointsComplete ? b.pointsDiff - a.pointsDiff : 0),
        },
        { criterion: 'framesWon', cmp: (a, b) => b.framesWon - a.framesWon },
        {
          criterion: 'seed',
          cmp: (a, b) => seedRank(a.seed) - seedRank(b.seed) || 0,
        },
      ];
      tier.sort((a, b) => {
        for (const level of levels) {
          const c = level.cmp(a, b);
          if (c !== 0) return c;
        }
        return 0;
      });

      // Record which level separated each adjacent pair, for the UI to explain.
      const decidedBy = tier.slice(1).map((below, k) => {
        const above = tier[k];
        const level = above && levels.find((l) => l.cmp(above, below) !== 0);
        return level ? level.criterion : 'seed';
      });
      const fromRank = sorted.length + 1;
      ties.push({
        fromRank,
        toRank: fromRank + tier.length - 1,
        wins: tier[0]?.wins ?? 0,
        decidedBy,
        settled: tier.every((p) => p.played >= members.length - 1),
      });
      sorted.push(...tier);
    }
    i = j;
  }

  return {
    groupIndex,
    rows: sorted.map((s, idx) => ({ ...s, rank: idx + 1 })),
    pointsComplete,
    pointsPartial,
    ties,
  };
}

/**
 * The set of players who have mathematically **clinched** a top-`qualifiers` spot
 * in their group — guaranteed to qualify no matter how the remaining group matches
 * go. `totalMatches` is how many group matches each player plays in a full group
 * (participantsPerGroup − 1; walkover matches are already completed and counted in
 * `played`).
 *
 * Conservative (safe) by design: a player is marked only when, in their worst case
 * (they lose all remaining and every rival wins all remaining, ties breaking
 * against them), at most `qualifiers − 1` others can finish ahead. Once a group is
 * fully played this reduces to "rank ≤ qualifiers".
 */
export function clinchedUserIds(
  rows: PlayerStanding[],
  totalMatches: number,
  qualifiers: number,
): Set<UUID> {
  const result = new Set<UUID>();

  for (const x of rows) {
    const xFloor = x.wins; // worst case: x loses everything remaining
    const xRemaining = Math.max(0, totalMatches - x.played);

    let couldFinishAbove = 0;
    for (const y of rows) {
      if (y.userId === x.userId) continue;
      const yRemaining = Math.max(0, totalMatches - y.played);
      const yCeiling = y.wins + yRemaining; // best case: y wins everything

      if (yCeiling > xFloor) {
        couldFinishAbove += 1;
      } else if (yCeiling === xFloor) {
        // A win tie is possible. If both totals are already final the tiebreak is
        // decided (use rank); otherwise assume it could swing against x.
        if (yRemaining === 0 && xRemaining === 0) {
          if (y.rank < x.rank) couldFinishAbove += 1;
        } else {
          couldFinishAbove += 1;
        }
      }
    }

    if (couldFinishAbove < qualifiers) result.add(x.userId);
  }

  return result;
}

/**
 * The mirror of `clinchedUserIds`: players who can no longer finish in the top
 * `qualifiers`, however the remaining matches go — at least `qualifiers` others
 * are already guaranteed to finish above them. Conservative like its twin: a
 * possible win tie still counts as hope until both players are done. Once the
 * group is fully played this reduces to "rank > qualifiers". `qualifiers` 0 (no
 * qualification, e.g. round robin) marks nobody.
 */
export function eliminatedUserIds(
  rows: PlayerStanding[],
  totalMatches: number,
  qualifiers: number,
): Set<UUID> {
  const result = new Set<UUID>();
  if (qualifiers <= 0) return result;

  for (const x of rows) {
    const xRemaining = Math.max(0, totalMatches - x.played);
    const xCeiling = x.wins + xRemaining; // best case: x wins everything

    let surelyAbove = 0;
    for (const y of rows) {
      if (y.userId === x.userId) continue;
      const yRemaining = Math.max(0, totalMatches - y.played);
      const yFloor = y.wins; // worst case: y loses everything remaining

      if (yFloor > xCeiling) {
        surelyAbove += 1;
      } else if (
        yFloor === xCeiling &&
        xRemaining === 0 &&
        yRemaining === 0 &&
        y.rank < x.rank
      ) {
        surelyAbove += 1;
      }
    }

    if (surelyAbove >= qualifiers) result.add(x.userId);
  }

  return result;
}

export interface MarkedPlayerStanding extends PlayerStanding {
  /** Guaranteed a qualifying spot (see `clinchedUserIds`). */
  clinched: boolean;
  /** Can no longer qualify (see `eliminatedUserIds`). */
  eliminated: boolean;
}

export interface MarkedGroupStanding extends Omit<GroupStanding, 'rows'> {
  rows: MarkedPlayerStanding[];
}

/**
 * Attach the qualification marks to every row. Only `groups_playoff` has a
 * qualification; a round robin's single table gets no marks.
 */
export function markQualification(
  standings: GroupStanding[],
  tournament: {
    format: string;
    participantsPerGroup: number | null;
    qualifiersPerGroup: number | null;
  },
): MarkedGroupStanding[] {
  const isGroups = tournament.format === 'groups_playoff';
  const totalMatches = (tournament.participantsPerGroup ?? 1) - 1;
  const qualifiers = isGroups ? (tournament.qualifiersPerGroup ?? 0) : 0;

  return standings.map((group) => {
    const clinched = clinchedUserIds(group.rows, totalMatches, qualifiers);
    const eliminated = eliminatedUserIds(group.rows, totalMatches, qualifiers);
    return {
      ...group,
      rows: group.rows.map((r) => ({
        ...r,
        clinched: clinched.has(r.userId),
        eliminated: eliminated.has(r.userId),
      })),
    };
  });
}

/**
 * Compute standings for every group.
 * `membersByGroup[g]` are the members of group g; `matchesByGroup[g]` its matches.
 */
export function computeAllStandings(
  membersByGroup: StandingMember[][],
  matchesByGroup: StandingMatch[][],
): GroupStanding[] {
  return membersByGroup.map((members, g) =>
    computeGroupStanding(g, members, matchesByGroup[g] ?? []),
  );
}

/**
 * Pick the top `qualifiersPerGroup` of each group and return them ORDERED for the
 * playoff bracket (feed straight into generatePlayoffFromQualifiers).
 *
 * Cross-seeding (best-effort): rank-1 finishers occupy the top seeds (so the two
 * strongest group winners land in opposite bracket halves), and each lower rank is
 * rotated by one group so a group's runner-up is kept away from its winner. Full
 * separation is impossible once qualifiersPerGroup is large, by design.
 */
export function selectQualifiers(
  standings: GroupStanding[],
  qualifiersPerGroup: number,
): UUID[] {
  const groupsCount = standings.length;
  const ordered: UUID[] = [];

  for (let rank = 0; rank < qualifiersPerGroup; rank++) {
    for (let g = 0; g < groupsCount; g++) {
      const group = standings[(g + rank) % groupsCount];
      const row = group?.rows[rank];
      if (row) ordered.push(row.userId);
    }
  }

  return ordered;
}
