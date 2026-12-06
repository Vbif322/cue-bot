/**
 * Форматы, дисциплины и команды берём из кода бота, а не переписываем руками:
 * лендинг не разойдётся с ботом, когда добавится формат или команда.
 * Все импорты здесь — модули без побочных эффектов (только константы и типы).
 */
import { formats } from '@/shared/tournament/formats.ts';
import { SPORT_DISCIPLINES, sports } from '@/shared/tournament/disciplines.ts';
import {
  DISCIPLINE_LABELS,
  FORMAT_LABELS,
  SPORT_LABELS,
} from '@/utils/constants.ts';
import {
  groupCommands,
  organizerCommands,
  refereeCommands,
  userCommands,
} from '@/bot/commands.ts';

const FORMAT_DESCRIPTIONS: Record<(typeof formats)[number], string> = {
  single_elimination:
    'Классическая сетка на выбывание. Можно включить случайные пары после каждого раунда и играть финал длиннее.',
  double_elimination:
    'Проигравший уходит в нижнюю сетку и получает второй шанс. Раунд объединения сеток настраивается.',
  round_robin:
    'Каждый играет с каждым. Таблица с тай-брейками по личным встречам, разнице фреймов и очков.',
  groups_playoff:
    'Групповой этап с жеребьёвкой змейкой или случайно, лучшие выходят в плей-офф.',
};

export const FORMATS = formats.map((id) => ({
  id,
  label: FORMAT_LABELS[id],
  description: FORMAT_DESCRIPTIONS[id],
}));

export const SPORTS = sports.map((sport) => ({
  id: sport,
  label: SPORT_LABELS[sport] ?? sport,
  disciplines: SPORT_DISCIPLINES[sport].map((d) => DISCIPLINE_LABELS[d] ?? d),
}));

export const DISCIPLINE_COUNT = SPORTS.reduce(
  (n, s) => n + s.disciplines.length,
  0,
);

type Command = { command: string; description: string };

/** Команды, которые добавляются к предыдущему уровню (без повторов). */
function extra(next: readonly Command[], prev: readonly Command[]): Command[] {
  const seen = new Set(prev.map((c) => c.command));
  return next.filter((c) => !seen.has(c.command));
}

export const PLAYER_COMMANDS: Command[] = [...userCommands];
export const REFEREE_COMMANDS: Command[] = extra(refereeCommands, userCommands);
export const ORGANIZER_COMMANDS: Command[] = extra(
  organizerCommands,
  refereeCommands,
);
export const GROUP_COMMANDS: Command[] = [...groupCommands];
