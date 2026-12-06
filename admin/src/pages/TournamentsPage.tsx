import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { tournamentsApi } from '../lib/api.ts';
import {
  Button,
  Chip,
  ChipRow,
  PageHeader,
  TournamentStatusBadge,
} from '@cue-bot/ui';
import type { TournamentStatus } from '../lib/api.ts';
import CreateTournamentModal from '../components/CreateTournamentModal.tsx';
import {
  FORMAT_LABELS_SHORT,
  formatParticipants,
} from '../lib/tournamentLabels.ts';
import { useFederation } from '../lib/federation.tsx';

export default function TournamentsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { param, current, federations, isPlatformAdmin } = useFederation();
  const showOrganizer = current === 'all';
  // Без своей организации турнир создать негде (админ создаёт платформенные).
  const canCreate = isPlatformAdmin || federations.length > 0;
  const [filter, setFilter] = useState<TournamentStatus | 'all'>('all');
  const [showCreate, setShowCreate] = useState(false);

  const { data: tournaments, isLoading } = useQuery({
    queryKey: ['tournaments', param ?? 'all'],
    queryFn: () => tournamentsApi.list(param),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => tournamentsApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tournaments'] }),
  });

  const filtered = tournaments?.filter(
    (t) => filter === 'all' || t.status === filter,
  );

  const STATUS_FILTERS: { value: TournamentStatus | 'all'; label: string }[] = [
    { value: 'all', label: 'Все' },
    { value: 'draft', label: 'Черновики' },
    { value: 'registration_open', label: 'Регистрация' },
    { value: 'registration_closed', label: 'Рег. закрыта' },
    { value: 'in_progress', label: 'Идут' },
    { value: 'completed', label: 'Завершены' },
  ];

  return (
    <div>
      <PageHeader
        title="Турниры"
        actions={
          <Button
            onClick={() => setShowCreate(true)}
            disabled={!canCreate}
            title={canCreate ? undefined : 'Сначала создайте организацию'}
          >
            + Новый турнир
          </Button>
        }
      />

      {/* Фильтр по статусу */}
      <ChipRow className="mb-4">
        {STATUS_FILTERS.map((f) => (
          <Chip
            key={f.value}
            active={filter === f.value}
            onClick={() => setFilter(f.value)}
          >
            {f.label}
          </Chip>
        ))}
      </ChipRow>

      {isLoading ? (
        <div className="text-ink-muted text-sm">Загрузка...</div>
      ) : (
        <>
          {/* Mobile card list */}
          <div className="md:hidden space-y-3">
            {filtered?.length === 0 && (
              <div className="text-center text-ink-faint py-8 text-sm">
                Турниры не найдены
              </div>
            )}
            {filtered?.map((t) => (
              <div
                key={t.id}
                onClick={() => navigate(`/tournaments/${t.id}`)}
                className="card card-interactive p-4"
              >
                <div className="flex items-start justify-between mb-2">
                  <span className="font-medium text-primary-fg text-sm leading-snug">
                    {t.name}
                  </span>
                  <TournamentStatusBadge status={t.status} />
                </div>
                <dl className="space-y-1 text-sm">
                  {showOrganizer && (
                    <div className="flex justify-between">
                      <dt className="text-ink-muted">Организатор</dt>
                      <dd className="text-ink-2">
                        {t.federationName ?? 'Платформа'}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">Формат</dt>
                    <dd className="text-ink-2">
                      {FORMAT_LABELS_SHORT[t.format]}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">Участники</dt>
                    <dd className="text-ink-2">{formatParticipants(t)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">Дата начала</dt>
                    <dd className="text-ink-2">
                      {t.startDate
                        ? new Date(t.startDate).toLocaleDateString('ru-RU')
                        : '—'}
                    </dd>
                  </div>
                </dl>
                {(t.status === 'draft' || t.status === 'cancelled') && (
                  <div className="flex gap-3 mt-3 pt-3 border-t border-line-subtle">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm(`Удалить турнир "${t.name}"?`))
                          deleteMutation.mutate(t.id);
                      }}
                      className="text-tone-danger-fg text-xs"
                    >
                      Удалить
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="card hidden md:block overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-inset">
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Название
                  </th>
                  {showOrganizer && (
                    <th className="text-left px-4 py-3 font-medium text-ink-muted">
                      Организатор
                    </th>
                  )}
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Формат
                  </th>
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Статус
                  </th>
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Участники
                  </th>
                  <th className="text-left px-4 py-3 font-medium text-ink-muted">
                    Дата начала
                  </th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {filtered?.length === 0 && (
                  <tr>
                    <td
                      colSpan={showOrganizer ? 7 : 6}
                      className="px-4 py-8 text-center text-ink-faint"
                    >
                      Турниры не найдены
                    </td>
                  </tr>
                )}
                {filtered?.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => navigate(`/tournaments/${t.id}`)}
                    className="hover:bg-surface-3 transition-colors cursor-pointer"
                  >
                    <td className="px-4 py-3">
                      <span className="font-medium text-primary-fg">
                        {t.name}
                      </span>
                    </td>
                    {showOrganizer && (
                      <td className="px-4 py-3 text-ink-muted">
                        {t.federationName ?? 'Платформа'}
                      </td>
                    )}
                    <td className="px-4 py-3 text-ink-muted">
                      {FORMAT_LABELS_SHORT[t.format]}
                    </td>
                    <td className="px-4 py-3">
                      <TournamentStatusBadge status={t.status} />
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      {formatParticipants(t)}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      {t.startDate
                        ? new Date(t.startDate).toLocaleDateString('ru-RU')
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {(t.status === 'draft' || t.status === 'cancelled') && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(`Удалить турнир "${t.name}"?`))
                              deleteMutation.mutate(t.id);
                          }}
                          className="link link-danger text-xs"
                        >
                          Удалить
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {showCreate && (
        <CreateTournamentModal onClose={() => setShowCreate(false)} />
      )}
    </div>
  );
}
