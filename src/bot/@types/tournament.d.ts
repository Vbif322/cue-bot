import type { UUID } from 'crypto';

import type { tournaments, tournamentParticipants } from '../../db/schema.js';
import type { IPrizeSummary } from '../../shared/tournament/prizes.js';
import type { TiebreakCriterion } from '../../shared/tournament/tiebreaks.js';

import type { Serialize } from './helpers.ts';

export type TournamentStatus = (typeof tournaments.$inferSelect)['status'];
export type TournamentFormat = (typeof tournaments.$inferSelect)['format'];
export type TournamentVisibility =
  (typeof tournaments.$inferSelect)['visibility'];
export type TournamentScheduleMode =
  (typeof tournaments.$inferSelect)['scheduleMode'];
export type Tournament = typeof tournaments.$inferSelect;
export type TournamentReadModel = Tournament & {
  venueName: string | null;
  /** City of the venue — the tournament's city (venues created before M8 have none). */
  venueCity: string | null;
  /** Organizer name; null for platform tournaments (`federationId` null). */
  federationName: string | null;
  /** Live count of participants with status 'confirmed' (not the stored snapshot). */
  confirmedCount: number;
  /** Live count of participants with status 'pending'. */
  pendingCount: number;
};

/** Serialized tournament row for JSON responses (timestamps → string), without updatedAt */
export type ApiTournament = Omit<Serialize<Tournament>, 'updatedAt'> & {
  venueName: string | null;
  venueCity: string | null;
  federationName: string | null;
  confirmedCount: number;
  pendingCount: number;
};

/** Bot-facing participant (no status) */
export interface TournamentParticipant {
  userId: UUID;
  username: string | null;
  name: string | null;
  seed: number | null;
}

/** Admin API participant joined with user fields */
export type ApiTournamentParticipant = Pick<
  typeof tournamentParticipants.$inferSelect,
  'userId' | 'seed' | 'status'
> & {
  username: string | null;
  name: string | null;
  /** ISO time the referee marked the player absent (no-show); null = present. */
  absentSince: string | null;
};

/** One row of a groups_playoff group standing, enriched with player display info. */
export interface ApiPlayerStanding {
  userId: UUID;
  rank: number;
  played: number;
  wins: number;
  losses: number;
  framesWon: number;
  framesLost: number;
  frameDiff: number;
  /** Points scored/conceded across the player's group frames; 0 when no frame data. */
  pointsWon: number;
  pointsLost: number;
  pointsDiff: number;
  username: string | null;
  name: string | null;
  /** Mathematically guaranteed a top-`qualifiersPerGroup` finish in the group. */
  clinched: boolean;
  /** Can no longer finish in the top `qualifiersPerGroup`. */
  eliminated: boolean;
  /** Highest break across the player's group matches (snooker); null if none. */
  maxBreak: number | null;
}

export interface ApiGroupStanding {
  groupIndex: number;
  rows: ApiPlayerStanding[];
  /** Every completed non-walkover match of the group has a frame breakdown, so
   *  `pointsDiff` is comparable and worth showing. */
  pointsComplete: boolean;
  /** Some but not all matches carry frame points: the points rule was skipped. */
  pointsPartial: boolean;
  /** Runs of players level on wins and the rule that separated them. */
  ties: ApiStandingTie[];
}

export interface ApiStandingTie {
  fromRank: number;
  toRank: number;
  wins: number;
  decidedBy: TiebreakCriterion[];
  /** All tied players have finished their group matches: the order is final. */
  settled: boolean;
}

/** One row of the prize table: a player (or, in a forecast, just a place). */
export interface ApiPrizeRow {
  placeFrom: number;
  placeTo: number;
  /** Null in a forecast — the tournament is not finished yet. */
  userId: UUID | null;
  username: string | null;
  name: string | null;
  /** Whole rubles; 0 for a place outside the prize split. */
  amount: number;
}

/** Entry fee / prize fund breakdown of a tournament (calculation only). */
export interface ApiPrizeReport {
  /** True once the tournament is completed and rows name the players. */
  isFinal: boolean;
  summary: IPrizeSummary;
  rows: ApiPrizeRow[];
}
