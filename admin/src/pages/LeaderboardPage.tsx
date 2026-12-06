import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { leaderboardApi } from '../lib/api.ts';
import type { ApiMaxBreakLeaderboardEntry } from '../lib/api.ts';
import { useFederation } from '../lib/federation.tsx';

const displayName = (u: {
  name: string | null;
  surname: string | null;
  username: string;
}) => [u.name, u.surname].filter(Boolean).join(' ') || u.username;

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('ru-RU') : '—';

function TournamentLink({
  tournament,
}: {
  tournament: ApiMaxBreakLeaderboardEntry['tournament'];
}) {
  if (!tournament) return <>—</>;
  return (
    <Link
      to={`/tournaments/${tournament.id}`}
      onClick={(e) => e.stopPropagation()}
      className="text-primary-fg hover:underline"
    >
      {tournament.name}
    </Link>
  );
}

export default function LeaderboardPage() {
  const navigate = useNavigate();
  const { param } = useFederation();
  const { data: rows, isLoading } = useQuery({
    queryKey: ['leaderboard', 'breaks', param ?? 'all'],
    queryFn: () => leaderboardApi.breaks(param),
  });

  return (
    <div>
      <div className="mb-6">
        <h2 className="page-title">Лучшие брейки</h2>
        <p className="text-sm text-ink-muted mt-1">
          Максимальный брейк каждого игрока — от 20 очков
        </p>
      </div>

      {isLoading ? (
        <div className="text-ink-muted text-sm">Загрузка...</div>
      ) : !rows || rows.length === 0 ? (
        <div className="text-ink-muted text-sm">Брейков от 20 пока нет</div>
      ) : (
        <>
          {/* Mobile card list */}
          <div className="md:hidden space-y-3">
            {rows.map((r) => (
              <div
                key={r.userId}
                onClick={() => navigate(`/users/${r.userId}`)}
                className="card card-interactive p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-ink text-sm">
                      <span className="text-ink-faint mr-2">{r.rank}.</span>
                      {displayName(r)}
                    </p>
                    <p className="text-xs text-ink-muted">@{r.username}</p>
                  </div>
                  <span className="text-lg font-semibold text-ink">
                    {r.maxBreak}
                  </span>
                </div>
                <p className="text-xs text-ink-muted mt-2">
                  <TournamentLink tournament={r.tournament} /> ·{' '}
                  {formatDate(r.achievedAt)}
                </p>
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="card hidden md:block overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-inset">
                  <th className="text-left px-4 py-3 font-medium text-ink-muted w-12">
                    #
                  </th>
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Игрок
                  </th>
                  <th className="text-center px-4 py-3 font-medium text-ink-muted">
                    Брейк
                  </th>
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Турнир
                  </th>
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Дата
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {rows.map((r) => (
                  <tr
                    key={r.userId}
                    onClick={() => navigate(`/users/${r.userId}`)}
                    className="hover:bg-surface-3 transition-colors cursor-pointer"
                  >
                    <td className="px-4 py-3 text-ink-muted font-medium">
                      {r.rank}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{displayName(r)}</p>
                      <p className="text-xs text-ink-muted">@{r.username}</p>
                    </td>
                    <td className="px-4 py-3 text-center font-semibold text-ink">
                      {r.maxBreak}
                    </td>
                    <td className="px-4 py-3 text-ink-2">
                      <TournamentLink tournament={r.tournament} />
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      {formatDate(r.achievedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
