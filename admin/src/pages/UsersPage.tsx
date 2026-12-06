import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Input } from '@cue-bot/ui';
import { usersApi } from '../lib/api.ts';
import { useMe } from '../lib/useAuth.ts';
import { useFederation } from '../lib/federation.tsx';

/**
 * Пользователи. Админ видит всех (или ростер выбранной организации);
 * организатор — ростер своих организаций. Поле «@username» находит игрока
 * «со стороны» точным совпадением, чтобы позвать его в турнир.
 */
export default function UsersPage() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const { param, isPlatformAdmin } = useFederation();
  const [search, setSearch] = useState('');
  const handle = search.trim().startsWith('@') ? search.trim() : undefined;
  const { data: users, isLoading } = useQuery({
    queryKey: ['users', param ?? 'all', handle ?? ''],
    queryFn: () =>
      usersApi.list({
        ...(param && param !== 'platform' ? { federationId: param } : {}),
        ...(handle ? { q: handle } : {}),
      }),
  });
  const q = search.trim().toLowerCase();
  const visible = (users ?? []).filter(
    (u) =>
      handle !== undefined ||
      !q ||
      u.username.toLowerCase().includes(q) ||
      (u.name ?? '').toLowerCase().includes(q) ||
      (u.surname ?? '').toLowerCase().includes(q),
  );

  const displayName = (u: {
    name: string | null;
    surname: string | null;
    username: string;
  }) => [u.name, u.surname].filter(Boolean).join(' ') || u.username;

  return (
    <div>
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center gap-3">
        <h2 className="page-title flex-1">Пользователи</h2>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск по имени, или @username для точного поиска"
          className="sm:w-80"
        />
      </div>

      {isLoading ? (
        <div className="text-ink-muted text-sm">Загрузка...</div>
      ) : (
        <>
          {/* Mobile card list */}
          <div className="md:hidden space-y-3">
            {visible.map((u) => {
              const isMe = u.id === me?.user?.id;
              return (
                <div
                  key={u.id}
                  onClick={() => navigate(`/users/${u.id}`)}
                  className="card card-interactive p-4"
                >
                  <div className="flex items-start justify-between mb-1">
                    <div>
                      <p className="font-medium text-ink text-sm">
                        {displayName(u)}
                        {isMe && (
                          <span className="ml-2 text-xs text-ink-faint">
                            (вы)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-ink-muted">@{u.username}</p>
                    </div>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        u.role === 'admin'
                          ? 'bg-tone-accent-bg text-tone-accent-fg'
                          : 'bg-surface-3 text-ink-2'
                      }`}
                    >
                      {u.role === 'admin' ? 'Администратор' : 'Пользователь'}
                    </span>
                  </div>
                  {isPlatformAdmin && (
                    <p className="text-xs text-ink-faint font-mono">
                      ID: {u.telegram_id}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="card hidden md:block overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-inset">
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Пользователь
                  </th>
                  {isPlatformAdmin && (
                    <th className="text-left px-4 py-3 font-medium text-ink-muted">
                      Telegram ID
                    </th>
                  )}
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Роль
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {visible.map((u) => {
                  const isMe = u.id === me?.user?.id;
                  return (
                    <tr
                      key={u.id}
                      onClick={() => navigate(`/users/${u.id}`)}
                      className="hover:bg-surface-3 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-ink">
                          {displayName(u)}
                          {isMe && (
                            <span className="ml-2 text-xs text-ink-faint">
                              (вы)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-ink-muted">@{u.username}</p>
                      </td>
                      {isPlatformAdmin && (
                        <td className="px-4 py-3 text-ink-muted font-mono text-xs">
                          {u.telegram_id}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                            u.role === 'admin'
                              ? 'bg-tone-accent-bg text-tone-accent-fg'
                              : 'bg-surface-3 text-ink-2'
                          }`}
                        >
                          {u.role === 'admin'
                            ? 'Администратор'
                            : 'Пользователь'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
