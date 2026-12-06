import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tournamentsApi, usersApi } from '../../lib/api.ts';
import { Modal, Input, Button, Tabs } from '@cue-bot/ui';

const MODAL_TABS = [
  { value: 'user', label: 'Зарегистрированный участник' },
  { value: 'external', label: 'Внешний участник' },
] as const;

export default function AddParticipantModal({
  tournamentId,
  federationId,
  existingParticipantIds,
  onClose,
}: {
  tournamentId: string;
  /** Организатор турнира — ограничивает список игроков его ростером. */
  federationId: string | null;
  existingParticipantIds: Set<string>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [modalTab, setModalTab] = useState<'user' | 'external'>('user');
  const [userSearch, setUserSearch] = useState('');
  const [externalName, setExternalName] = useState('');
  const [externalUsername, setExternalUsername] = useState('');
  const [addError, setAddError] = useState('');

  // Ростер организации турнира (для админа — все) + точный поиск по @username,
  // чтобы позвать игрока, который ещё не играл у этого организатора.
  const handle = userSearch.trim().startsWith('@')
    ? userSearch.trim()
    : undefined;
  const { data: allUsers } = useQuery({
    queryKey: ['users', federationId ?? 'all', handle ?? ''],
    queryFn: () =>
      usersApi.list({
        ...(federationId ? { federationId } : {}),
        ...(handle ? { q: handle } : {}),
      }),
    enabled: modalTab === 'user',
  });

  const addParticipantMutation = useMutation({
    mutationFn: (body: Parameters<typeof tournamentsApi.addParticipant>[1]) =>
      tournamentsApi.addParticipant(tournamentId, body),
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: ['tournament-participants', tournamentId],
      });
      onClose();
    },
    onError: (e: Error) => setAddError(e.message),
  });

  const q = userSearch.toLowerCase();
  const filteredUsers = (allUsers ?? []).filter(
    (u) =>
      !existingParticipantIds.has(u.id) &&
      (!q ||
        u.username.toLowerCase().includes(q) ||
        (u.name ?? '').toLowerCase().includes(q)),
  );

  return (
    <Modal title="Добавить участника" onClose={onClose} dismissible={false}>
      <Tabs
        className="px-5 pt-2"
        tabs={MODAL_TABS}
        value={modalTab}
        onChange={(t) => {
          setModalTab(t);
          setAddError('');
        }}
      />

      <div className="p-5 space-y-3">
        {modalTab === 'user' && (
          <>
            <Input
              type="text"
              placeholder="Поиск по имени, или @username для точного поиска"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
            />
            <div className="max-h-52 overflow-y-auto divide-y divide-line-subtle border border-line rounded-lg">
              {filteredUsers.length === 0 ? (
                <div className="px-3 py-4 text-center text-ink-faint text-sm">
                  Участники не найдены
                </div>
              ) : (
                filteredUsers.map((u) => (
                  <button
                    key={u.id}
                    onClick={() =>
                      addParticipantMutation.mutate({
                        type: 'user',
                        userId: u.id,
                      })
                    }
                    disabled={addParticipantMutation.isPending}
                    className="w-full text-left px-3 py-2.5 hover:bg-primary-subtle text-sm disabled:opacity-50"
                  >
                    <span className="font-medium">{u.name ?? u.username}</span>
                    <span className="text-ink-faint ml-1.5">@{u.username}</span>
                  </button>
                ))
              )}
            </div>
          </>
        )}

        {modalTab === 'external' && (
          <>
            <div>
              <label className="field-label">Имя участника *</label>
              <Input
                type="text"
                placeholder="Иван Петров"
                value={externalName}
                onChange={(e) => setExternalName(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Username (необязательно)</label>
              <Input
                type="text"
                placeholder="@username"
                value={externalUsername}
                onChange={(e) =>
                  setExternalUsername(e.target.value.replace(/^@/, ''))
                }
              />
            </div>
            <Button
              className="w-full"
              onClick={() => {
                if (!externalName.trim()) {
                  setAddError('Введите имя участника');
                  return;
                }
                addParticipantMutation.mutate({
                  type: 'external',
                  name: externalName.trim(),
                  username: externalUsername.trim() || undefined,
                });
              }}
              disabled={addParticipantMutation.isPending}
            >
              {addParticipantMutation.isPending
                ? 'Добавление...'
                : 'Добавить участника'}
            </Button>
          </>
        )}

        {addError && <p className="text-xs text-tone-danger-fg">{addError}</p>}
      </div>
    </Modal>
  );
}
