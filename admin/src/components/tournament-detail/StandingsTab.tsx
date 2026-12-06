import { useQuery } from '@tanstack/react-query';
import { tournamentsApi } from '../../lib/api.ts';
import type { ApiTournament, ApiPlayerStanding } from '../../lib/api.ts';
import { sportOfDiscipline } from '@server/apiTypes';
import { groupLetter } from '../../lib/tournamentLabels.ts';

function playerName(row: ApiPlayerStanding): string {
  return row.name ?? (row.username ? `@${row.username}` : '—');
}

function diff(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}

export default function StandingsTab({
  tournament,
}: {
  tournament: ApiTournament;
}) {
  const qualifiers = tournament.qualifiersPerGroup ?? 0;
  const isSnooker = sportOfDiscipline(tournament.discipline) === 'snooker';
  // Round robin is a single table with no qualification out of it.
  const isRoundRobin = tournament.format === 'round_robin';

  const { data: standings, isLoading } = useQuery({
    queryKey: ['tournament-standings', tournament.id],
    queryFn: () => tournamentsApi.standings(tournament.id),
  });

  if (isLoading) {
    return <div className="text-ink-muted text-sm">Загрузка...</div>;
  }

  if (!standings || standings.length === 0) {
    return (
      <div className="text-ink-muted text-sm">
        {isRoundRobin
          ? 'Нет подтверждённых участников.'
          : 'Групповой этап ещё не сформирован.'}
      </div>
    );
  }

  return (
    <div
      className={
        standings.length > 1 ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4'
      }
    >
      {standings.map((group) => (
        <div
          key={group.groupIndex}
          className="rounded-lg border border-line overflow-hidden"
        >
          <div className="bg-inset px-3 py-2 text-sm font-medium text-ink-2">
            {isRoundRobin ? (
              'Таблица турнира'
            ) : (
              <>
                Группа {groupLetter(group.groupIndex)}{' '}
                <span className="text-ink-faint">(выходят {qualifiers})</span>
              </>
            )}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-ink-muted text-xs">
                <th className="px-3 py-1 text-left font-medium">#</th>
                <th className="px-3 py-1 text-left font-medium">Игрок</th>
                <th className="px-2 py-1 text-center font-medium">М</th>
                <th className="px-2 py-1 text-center font-medium">В</th>
                <th className="px-2 py-1 text-center font-medium">П</th>
                <th
                  className="px-2 py-1 text-center font-medium"
                  title="Разница фреймов"
                >
                  ±
                </th>
                {group.pointsComplete && (
                  <th
                    className="px-2 py-1 text-center font-medium"
                    title="Разница очков"
                  >
                    Очки
                  </th>
                )}
                {isSnooker && (
                  <th
                    className="px-2 py-1 text-center font-medium"
                    title="Макс. брейк"
                  >
                    Брейк
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {group.rows.map((row) => {
                // Highlight only players who have mathematically clinched a spot,
                // not just whoever currently sits in a qualifying rank.
                return (
                  <tr
                    key={row.userId}
                    className={
                      row.clinched
                        ? 'bg-tone-success-bg'
                        : 'border-t border-line-subtle'
                    }
                  >
                    <td className="px-3 py-1.5 text-ink-muted">{row.rank}</td>
                    <td className="px-3 py-1.5">{playerName(row)}</td>
                    <td className="px-2 py-1.5 text-center text-ink-muted">
                      {row.played}
                    </td>
                    <td className="px-2 py-1.5 text-center text-ink-muted">
                      {row.wins}
                    </td>
                    <td className="px-2 py-1.5 text-center text-ink-muted">
                      {row.losses}
                    </td>
                    <td className="px-2 py-1.5 text-center text-ink-muted">
                      {diff(row.frameDiff)}
                    </td>
                    {group.pointsComplete && (
                      <td
                        className="px-2 py-1.5 text-center text-ink-muted"
                        title={`${row.pointsWon}:${row.pointsLost}`}
                      >
                        {diff(row.pointsDiff)}
                      </td>
                    )}
                    {isSnooker && (
                      <td className="px-2 py-1.5 text-center text-ink-muted">
                        {row.maxBreak ?? '—'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
