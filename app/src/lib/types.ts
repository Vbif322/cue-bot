// Frontend read-model types — модель по фактическим JSON-ответам роутов /api/app/*
// (даты сериализованы в строки).
//
// Enum-типы дублируем локально — как это делает @cue-bot/ui: app-слой
// презентационный и НЕ должен тянуть бэкенд-модели (у них поля-даты `Date` и
// alias `@/`, недоступный в проекте app). Значения держим в синхроне с
// prod-схемой вручную. Структурно совпадают с типами @cue-bot/ui, поэтому
// свободно передаются в StatusBadge-компоненты.
export type TournamentStatus =
  | 'draft'
  | 'registration_open'
  | 'registration_closed'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type TournamentFormat =
  | 'single_elimination'
  | 'double_elimination'
  | 'round_robin'
  | 'groups_playoff';

export type TournamentVisibility = 'public' | 'unlisted' | 'private';

export type TournamentScheduleMode = 'single_day' | 'per_match';

export type MatchStatus =
  | 'scheduled'
  | 'in_progress'
  | 'pending_confirmation'
  | 'completed'
  | 'cancelled';

/** Профиль игрока (services/userService.toAppUser). */
export interface AppUser {
  id: string;
  username: string;
  name: string | null;
  surname: string | null;
  email: string | null;
  /** Город игрока — дефолт фильтра ленты; null, если не указан. */
  city: string | null;
  isAdmin: boolean;
  /** Открыт вход в панель управления: админ или организатор (член федерации). */
  isStaff: boolean;
}

/** Организатор (федерация, клуб) — публичная карточка для фильтра ленты. */
export interface AppFederation {
  id: string;
  name: string;
  city: string;
  description: string | null;
}

/** Статус участия (prod.tournament_participants.status). */
export type ParticipationStatus =
  'pending' | 'confirmed' | 'cancelled' | 'disqualified' | 'invited';

export type Discipline = 'snooker';

/** Турнир (TournamentReadModel, сериализованный). */
export interface AppTournament {
  id: string;
  venueId: string;
  name: string;
  description: string | null;
  discipline: Discipline;
  format: TournamentFormat;
  randomAdvancement: boolean;
  status: TournamentStatus;
  visibility: TournamentVisibility;
  scheduleMode: TournamentScheduleMode;
  startDate: string | null;
  confirmedParticipants: number | null;
  maxParticipants: number;
  winScore: number;
  stageWinScores: Partial<
    Record<'final' | 'semifinal' | 'quarterfinal', number>
  > | null;
  mergeRound: number;
  groupsCount: number | null;
  participantsPerGroup: number | null;
  qualifiersPerGroup: number | null;
  groupDraw: string | null;
  rules: string | null;
  inviteCode: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  venueName: string | null;
  /** Город площадки (null у площадок без города). */
  venueCity: string | null;
  /** Организатор; null = платформенный турнир. */
  federationId: string | null;
  federationName: string | null;
  /** Живой счётчик участников со статусом confirmed. */
  confirmedCount: number;
  /** Живой счётчик участников со статусом pending. */
  pendingCount: number;
}

/** Участник турнира (только подтверждённые), GET /:id/participants. */
export interface AppParticipant {
  userId: string;
  username: string | null;
  name: string | null;
  seed: number | null;
}

/** Матч с присоединёнными полями игроков (MatchWithPlayers, сериализованный). */
export interface AppMatch {
  id: string;
  tournamentId: string;
  round: number;
  position: number;
  player1Id: string | null;
  player2Id: string | null;
  player1IsWalkover: boolean;
  player2IsWalkover: boolean;
  winnerId: string | null;
  player1Score: number | null;
  player2Score: number | null;
  /** Длина именно этого матча; null — играется до турнирного winScore. */
  winScore: number | null;
  status: MatchStatus;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  reportedBy: string | null;
  confirmedBy: string | null;
  isTechnicalResult: boolean;
  technicalReason: string | null;
  isCorrected: boolean;
  correctionReason: string | null;
  nextMatchId: string | null;
  nextMatchPosition: string | null;
  bracketType: string | null;
  phase: 'group' | 'playoff';
  groupIndex: number | null;
  losersNextMatchPosition: number | null;
  losersNextMatchSlot: string | null;
  tableId: string | null;
  /** Порядок в очереди на столы, заданный судьёй; null — по сетке после заданных. */
  queueOrder: number | null;
  /**
   * Вызов к столу (single_day): матч `scheduled` со столом и `calledAt` ждёт,
   * пока оба игрока подтвердят явку (player*ReadyAt), до `callDeadlineAt`.
   */
  calledAt: string | null;
  callDeadlineAt: string | null;
  player1ReadyAt: string | null;
  player2ReadyAt: string | null;
  /** Метка спора: стоит, пока судья не зафиксирует итог (или матч не завершится). */
  disputedAt: string | null;
  disputedBy: string | null;
  /** Оспоренный счёт для показа, например «3:1 (74:15, …)». */
  disputedScore: string | null;
  createdAt: string;
  updatedAt: string;
  player1Username?: string | null;
  player1Name?: string | null;
  player1Surname?: string | null;
  player2Username?: string | null;
  player2Name?: string | null;
  player2Surname?: string | null;
  winnerUsername?: string | null;
  winnerName?: string | null;
  winnerSurname?: string | null;
  tableName?: string | null;
}

/** Один сохранённый фрейм снукера (для разбивки по фреймам). */
export interface AppMatchFrame {
  frameNumber: number;
  player1Points: number;
  player2Points: number;
  player1Break: number | null;
  player2Break: number | null;
}

export interface PlayerStanding {
  userId: string;
  seed: number | null;
  played: number;
  wins: number;
  losses: number;
  framesWon: number;
  framesLost: number;
  frameDiff: number;
  pointsWon: number;
  pointsLost: number;
  pointsDiff: number;
  rank: number;
  /** Гарантированно вышел из группы. */
  clinched: boolean;
  /** Уже не может выйти из группы. */
  eliminated: boolean;
}

/** Правило тай-брейка; порядок применения — в src/shared/tournament/tiebreaks.ts. */
export type TiebreakCriterion =
  'headToHead' | 'frameDiff' | 'pointsDiff' | 'framesWon' | 'seed';

/** Игроки с равным числом побед и правило, которое их развело. */
export interface StandingTie {
  fromRank: number;
  toRank: number;
  wins: number;
  decidedBy: TiebreakCriterion[];
  /** Все сыграли свои матчи — порядок окончательный. */
  settled: boolean;
}

export interface GroupStanding {
  groupIndex: number;
  rows: PlayerStanding[];
  pointsComplete: boolean;
  /** Очки есть не во всех матчах — правило очков пропущено. */
  pointsPartial: boolean;
  ties: StandingTie[];
}

export interface BracketPlayer {
  username: string | null;
  name: string | null;
  surname: string | null;
  telegramId: string | null;
}

export interface MatchStats {
  total: number;
  completed: number;
  inProgress: number;
  scheduled: number;
}

/** GET /:id/bracket. */
export interface AppBracket {
  tournament: AppTournament;
  matches: AppMatch[];
  stats: MatchStats;
  totalRounds: number;
  standings: GroupStanding[];
  players: Record<string, BracketPlayer>;
}

/** GET /tournaments/:id. */
export interface TournamentDetail {
  tournament: AppTournament;
  isParticipant: boolean;
  isCreator: boolean;
  participationStatus: ParticipationStatus | null;
}

export type NotificationType =
  | 'registration_confirmed'
  | 'registration_rejected'
  | 'bracket_formed'
  | 'match_reminder'
  | 'result_confirmation_request'
  | 'result_confirmed'
  | 'tournament_results'
  | 'new_registration'
  | 'participant_limit_reached'
  | 'result_dispute'
  | 'match_result_pending'
  | 'disqualification'
  | 'tournament_invitation'
  | 'tournament_cancelled'
  | 'match_no_show';

export interface AppNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  tournamentId: string | null;
  matchId: string | null;
  isRead: boolean;
  isSent: boolean;
  sentAt: string | null;
  createdAt: string;
}

/** GET /api/app/me. */
export interface MeProfile extends AppUser {
  emailVerified: boolean;
  telegramLinked: boolean;
  /**
   * Присутствует, когда привязываемый Telegram уже занят другим аккаунтом и
   * доступно слияние текущего (email) аккаунта в него. Счётчики — история survivor'а.
   */
  pendingMerge?: {
    survivorTournaments: number;
    survivorMatches: number;
  };
}

export interface UserMatchStats {
  played: number;
  wins: number;
  losses: number;
  /** Фреймы (партии) по счёту матчей; техрезультаты не учитываются. */
  framesWon: number;
  framesLost: number;
  /** Очки снукера по по-фреймовому вводу; null, если таких матчей нет. */
  points: { won: number; lost: number } | null;
  maxBreak: number | null;
}

export interface UserTournamentHistoryItem {
  id: string;
  name: string;
  completedAt: string;
  isWinner: boolean;
}

export interface MeStats {
  matches: UserMatchStats;
  tournamentHistory: UserTournamentHistoryItem[];
}

/** Строка таблицы лидеров по брейкам (GET /api/app/leaderboard/breaks). */
export interface AppMaxBreakEntry {
  /** Место; при равных брейках общее (1, 1, 3). */
  rank: number;
  userId: string;
  name: string | null;
  surname: string | null;
  username: string;
  maxBreak: number;
  achievedAt: string | null;
  /** null — турнир приватный. */
  tournament: { id: string; name: string } | null;
}

/** Результат register/join. */
export interface RegisterResult {
  status: 'pending' | 'confirmed';
}

// ── Судейский пульт (/api/app/referee/*) ─────────────────────────────────────

/** Поля турнира, нужные экранам судьи. */
export interface RefereeTournamentInfo {
  id: string;
  name: string;
  status: TournamentStatus;
  format: TournamentFormat;
  discipline: string;
  scheduleMode: TournamentScheduleMode;
  winScore: number;
}

export interface RefereeTournamentCounts {
  inProgress: number;
  pending: number;
  /** Ждут стол: оба игрока известны, стола нет. */
  queued: number;
  /** Вызваны к столу, явка не подтверждена обоими. */
  called: number;
  overdueCalls: number;
  disputed: number;
}

export interface RefereeTournamentSummary extends RefereeTournamentInfo {
  counts: RefereeTournamentCounts;
}

export interface RefereeAttentionItem {
  reason: 'disputed' | 'overdue_call';
  tournamentName: string;
  match: AppMatch;
}

/** GET /referee/tournaments. Пустой список турниров — пользователь не судья. */
export interface RefereeOverview {
  tournaments: RefereeTournamentSummary[];
  attention: RefereeAttentionItem[];
}

export interface RefereeTable {
  id: string;
  name: string;
}

export interface RefereeAbsentPlayer {
  userId: string;
  username: string;
  name: string | null;
  surname: string | null;
  absentSince: string;
}

export interface RefereeBusyElsewhere {
  userId: string;
  tournamentId: string;
  tournamentName: string;
}

/** GET /referee/tournaments/:id/board. */
export interface RefereeBoard {
  tournament: RefereeTournamentInfo;
  /** Незавершённые матчи (scheduled / in_progress / pending_confirmation). */
  matches: AppMatch[];
  /** Последние завершённые, новые первыми. */
  recent: AppMatch[];
  tables: RefereeTable[];
  absent: RefereeAbsentPlayer[];
  busyElsewhere: RefereeBusyElsewhere[];
}

/** GET /referee/matches/:id. */
export interface RefereeMatchDetail {
  match: AppMatch;
  tournament: RefereeTournamentInfo;
  winScore: number;
  frames: AppMatchFrame[];
  tables: RefereeTable[];
}
