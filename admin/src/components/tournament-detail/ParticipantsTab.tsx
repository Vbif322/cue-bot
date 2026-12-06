import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tournamentsApi } from '../../lib/api.ts';
import type { ApiTournament } from '../../lib/api.ts';
import { ParticipantStatusBadge, Button } from '@cue-bot/ui';
import AddParticipantModal from './AddParticipantModal.tsx';

export default function ParticipantsTab({
  tournamentId,
  tournament,
}: {
  tournamentId: string;
  tournament: ApiTournament;
}) {
  const qc = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [actionError, setActionError] = useState('');

  const { data: participants } = useQuery({
    queryKey: ['tournament-participants', tournamentId],
    queryFn: () => tournamentsApi.participants(tournamentId),
  });

  const invalidateParticipants = () =>
    qc.invalidateQueries({
      queryKey: ['tournament-participants', tournamentId],
    });

  const confirmParticipantMutation = useMutation({
    mutationFn: (userId: string) =>
      tournamentsApi.confirmParticipant(tournamentId, userId),
    onSuccess: invalidateParticipants,
    onError: (e: Error) => setActionError(e.message),
  });

  const rejectParticipantMutation = useMutation({
    mutationFn: (userId: string) =>
      tournamentsApi.rejectParticipant(tournamentId, userId),
    onSuccess: invalidateParticipants,
    onError: (e: Error) => setActionError(e.message),
  });

  const removeParticipantMutation = useMutation({
    mutationFn: (userId: string) =>
      tournamentsApi.removeParticipant(tournamentId, userId),
    onSuccess: invalidateParticipants,
    onError: (e: Error) => setActionError(e.message),
  });

  const setSeedMutation = useMutation({
    mutationFn: ({ userId, seed }: { userId: string; seed: number | null }) =>
      tournamentsApi.setParticipantSeed(tournamentId, userId, seed),
    onSuccess: invalidateParticipants,
    onError: (e: Error) => setActionError(e.message),
  });

  const randomizeSeedsMutation = useMutation({
    mutationFn: () => tournamentsApi.randomizeSeeds(tournamentId),
    onSuccess: invalidateParticipants,
    onError: (e: Error) => setActionError(e.message),
  });

  const confirmedParticipants =
    participants?.filter((p) => p.status === 'confirmed') ?? [];
  const confirmedCount = confirmedParticipants.length;
  const seedCounts = new Map<number, number>();
  for (const p of confirmedParticipants) {
    if (p.seed != null) {
      seedCounts.set(p.seed, (seedCounts.get(p.seed) ?? 0) + 1);
    }
  }
  const seedIsInvalid = (seed: number | null): boolean =>
    seed != null &&
    (seed < 1 || seed > confirmedCount || (seedCounts.get(seed) ?? 0) > 1);
  const hasInvalidSeeds = confirmedParticipants.some((p) =>
    seedIsInvalid(p.seed),
  );
  const freeSeeds: number[] = [];
  if (confirmedCount > 0) {
    for (let s = 1; s <= confirmedCount; s++) {
      if (!seedCounts.has(s)) freeSeeds.push(s);
    }
  }
  const isRegistrationStatus =
    tournament.status === 'registration_open' ||
    tournament.status === 'registration_closed';
  const seedsEditable =
    isRegistrationStatus && tournament.format !== 'round_robin';

  const participantIds = new Set(participants?.map((p) => p.userId) ?? []);

  return (
    <div>
      {actionError && (
        <div className="alert alert-danger mb-4">{actionError}</div>
      )}

      <div className="flex justify-end gap-2 mb-3">
        {seedsEditable && confirmedCount > 0 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (confirm('Перезаписать все сиды случайными значениями?')) {
                randomizeSeedsMutation.mutate();
              }
            }}
            disabled={randomizeSeedsMutation.isPending}
          >
            {randomizeSeedsMutation.isPending
              ? 'Перемешивание...'
              : 'Случайные сиды'}
          </Button>
        )}
        <Button size="sm" onClick={() => setShowModal(true)}>
          + Добавить участника
        </Button>
      </div>

      {seedsEditable && confirmedCount > 0 && (
        <div className="mb-3 space-y-1">
          {freeSeeds.length > 0 && (
            <div className="text-xs text-ink-muted">
              Свободные сиды: {freeSeeds.join(', ')}
            </div>
          )}
          {hasInvalidSeeds && (
            <div className="text-xs text-tone-danger-fg bg-tone-danger-bg border border-tone-danger-fg/30 rounded px-2 py-1.5">
              Есть некорректные сиды (дубликаты или вне диапазона 1..
              {confirmedCount}). Запуск турнира заблокирован.
            </div>
          )}
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line bg-inset">
              <th className="text-left px-4 py-3 font-medium text-ink-muted">
                №
              </th>
              <th className="text-left px-4 py-3 font-medium text-ink-muted">
                Сид
              </th>
              <th className="text-left px-4 py-3 font-medium text-ink-muted">
                Игрок
              </th>
              <th className="text-left px-4 py-3 font-medium text-ink-muted">
                Статус
              </th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {participants?.map((p, i) => (
              <tr key={p.userId}>
                <td className="px-4 py-3 font-medium">{i + 1}</td>
                <td className="px-4 py-3">
                  <SeedCell
                    seed={p.seed}
                    editable={seedsEditable && p.status === 'confirmed'}
                    maxSeed={confirmedCount}
                    invalid={p.status === 'confirmed' && seedIsInvalid(p.seed)}
                    saving={
                      setSeedMutation.isPending &&
                      setSeedMutation.variables?.userId === p.userId
                    }
                    onSave={(newSeed) =>
                      setSeedMutation.mutate({
                        userId: p.userId,
                        seed: newSeed,
                      })
                    }
                  />
                </td>
                <td className="px-4 py-3 font-medium">
                  <Link
                    to={`/users/${p.userId}`}
                    className="link hover:underline"
                  >
                    {p.name ?? p.username ?? p.userId}
                  </Link>
                  {p.username && (
                    <span className="text-ink-faint font-normal ml-1">
                      @{p.username}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <ParticipantStatusBadge status={p.status} />
                </td>
                <td className="px-4 py-3 text-right">
                  {isRegistrationStatus && (
                    <div className="flex gap-2 justify-end">
                      {p.status === 'pending' && (
                        <>
                          <button
                            onClick={() =>
                              confirmParticipantMutation.mutate(p.userId)
                            }
                            disabled={
                              (confirmParticipantMutation.isPending &&
                                confirmParticipantMutation.variables ===
                                  p.userId) ||
                              (rejectParticipantMutation.isPending &&
                                rejectParticipantMutation.variables ===
                                  p.userId)
                            }
                            className="btn btn-primary btn-xs"
                          >
                            Подтвердить
                          </button>
                          <button
                            onClick={() =>
                              rejectParticipantMutation.mutate(p.userId)
                            }
                            disabled={
                              (confirmParticipantMutation.isPending &&
                                confirmParticipantMutation.variables ===
                                  p.userId) ||
                              (rejectParticipantMutation.isPending &&
                                rejectParticipantMutation.variables ===
                                  p.userId)
                            }
                            className="btn btn-danger btn-xs"
                          >
                            Отклонить
                          </button>
                        </>
                      )}
                      {p.status === 'confirmed' && (
                        <button
                          onClick={() =>
                            removeParticipantMutation.mutate(p.userId)
                          }
                          disabled={
                            removeParticipantMutation.isPending &&
                            removeParticipantMutation.variables === p.userId
                          }
                          className="btn btn-danger btn-xs"
                        >
                          Снять
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {!participants?.length && (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-6 text-center text-ink-faint"
                >
                  Нет участников
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showModal && (
        <AddParticipantModal
          tournamentId={tournamentId}
          federationId={tournament.federationId}
          existingParticipantIds={participantIds}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}

function SeedCell({
  seed,
  editable,
  maxSeed,
  invalid,
  saving,
  onSave,
}: {
  seed: number | null;
  editable: boolean;
  maxSeed: number;
  invalid: boolean;
  saving: boolean;
  onSave: (seed: number | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<string>(seed != null ? String(seed) : '');

  if (!editable) {
    return (
      <span
        className={
          invalid ? 'text-tone-danger-fg font-semibold' : 'text-ink-muted'
        }
      >
        {seed ?? '—'}
      </span>
    );
  }

  const commit = () => {
    setEditing(false);
    const trimmed = value.trim();
    const next = trimmed === '' ? null : Number(trimmed);
    if (next != null && (!Number.isInteger(next) || next < 1)) {
      return;
    }
    if (next === seed) return;
    onSave(next);
  };

  if (editing) {
    return (
      <input
        type="number"
        min={1}
        max={maxSeed || undefined}
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setValue(seed != null ? String(seed) : '');
            setEditing(false);
          }
        }}
        disabled={saving}
        aria-invalid={invalid}
        className="field field-sm w-16"
      />
    );
  }

  return (
    <button
      onClick={() => {
        setValue(seed != null ? String(seed) : '');
        setEditing(true);
      }}
      disabled={saving}
      className={`min-w-[2rem] px-2 py-0.5 text-left rounded hover:bg-surface-3 disabled:opacity-50 ${
        invalid
          ? 'text-tone-danger-fg font-semibold bg-tone-danger-bg border border-tone-danger-fg/30'
          : 'text-ink-2'
      }`}
    >
      {saving ? '…' : (seed ?? '—')}
    </button>
  );
}
