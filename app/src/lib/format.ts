// Презентационные хелперы: имена, даты, подписи форматов. Аватары (инициалы,
// градиенты) — в @cue-bot/ui.
import type { TournamentFormat, Discipline } from './types.ts';

interface NameParts {
  name?: string | null;
  surname?: string | null;
  username?: string | null;
}

/** Отображаемое имя игрока: имя (+фамилия) → @username → «Игрок». */
export function displayName(p: NameParts | null | undefined): string {
  if (!p) return 'Игрок';
  const full = [p.name, p.surname].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (p.username) return `@${p.username}`;
  return 'Игрок';
}

const DATE_FMT = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});
const DATE_ONLY_FMT = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

/** Дата со временем: «12 апреля, 18:00» (UTC — как хранит бот). */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return DATE_FMT.format(d).replace(/ г\.?$/, '');
}

/** Только дата: «12 апреля». */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return DATE_ONLY_FMT.format(d);
}

const DATE_YEAR_FMT = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Дата с годом: «12 апреля 2025». */
export function formatDateWithYear(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return DATE_YEAR_FMT.format(d).replace(/ г\.?$/, '');
}

export const DISCIPLINE_LABELS: Record<Discipline, string> = {
  snooker: 'Снукер',
};

export function disciplineLabel(discipline: string): string {
  return DISCIPLINE_LABELS[discipline as Discipline] ?? discipline;
}

export const FORMAT_LABELS: Record<TournamentFormat, string> = {
  single_elimination: 'Плей-офф, на выбывание',
  double_elimination: 'Двойное выбывание',
  round_robin: 'Круговая (каждый с каждым)',
  groups_playoff: 'Группы + плей-офф',
};

export function formatLabel(format: string): string {
  return FORMAT_LABELS[format as TournamentFormat] ?? format;
}

/** Форматы, у которых сетка — дерево на выбывание. */
export function isEliminationFormat(format: string): boolean {
  return format === 'single_elimination' || format === 'double_elimination';
}

/** Латинская буква группы: 0 → A. */
export function groupLetter(index: number): string {
  return index >= 0 && index < 26
    ? String.fromCharCode(65 + index)
    : `#${index + 1}`;
}

/**
 * Подпись раунда плей-офф от конца сетки: последний — «Финал», предпоследний —
 * «Полуфинал», далее «1/4 финала», «1/8 финала», иначе «Раунд N».
 */
export function roundLabel(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round; // 0 = финал
  if (fromEnd <= 0) return 'Финал';
  if (fromEnd === 1) return 'Полуфинал';
  const size = Math.pow(2, fromEnd);
  return `1/${size} финала`;
}

/**
 * Описание длины закрывающих матчей сетки: «Финал — до 5, Полуфинал — до 4».
 * null, если переопределений нет. Метки держим в синхроне с
 * MATCH_LENGTH_STAGE_LABELS (src/shared/tournament/tournamentOptions.ts) —
 * app-слой презентационный и не тянет бэкенд-модули (см. lib/types.ts).
 */
const STAGE_LABELS_FROM_END: [keyof StageWinScores, string][] = [
  ['final', 'Финал'],
  ['semifinal', 'Полуфинал'],
  ['quarterfinal', '1/4 финала'],
];

type StageWinScores = Partial<
  Record<'final' | 'semifinal' | 'quarterfinal', number>
>;

/** Длина матча: «до 1 победы», «до 3 побед». */
export function formatRaceTo(winScore: number): string {
  const mod10 = winScore % 10;
  const mod100 = winScore % 100;
  const word = mod10 === 1 && mod100 !== 11 ? 'победы' : 'побед';
  return `до ${winScore} ${word}`;
}

export function formatStageWinScores(
  stageWinScores: StageWinScores | null | undefined,
): string | null {
  if (!stageWinScores) return null;
  const parts = STAGE_LABELS_FROM_END.flatMap(([stage, label]) => {
    const value = stageWinScores[stage];
    return value === undefined ? [] : [`${label} — до ${value}`];
  });
  return parts.length > 0 ? parts.join(', ') : null;
}

/** «X / max» участников. */
export function participantsLabel(confirmed: number, max: number): string {
  return `${confirmed} / ${max}`;
}

/** Процент заполнения (0–100). */
export function fillPercent(confirmed: number, max: number): number {
  if (!max) return 0;
  return Math.round(Math.max(0, Math.min(1, confirmed / max)) * 100);
}
