import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  venuesApi,
  tablesApi,
  type ApiVenue,
  type ApiTable,
} from '../lib/api.ts';
import { useFederation } from '../lib/federation.tsx';

type EditState = { name: string; address: string; city: string; image: string };

/**
 * Площадки. Общие (без организации) видят все организаторы, но правит их только
 * платформенный админ; свои площадки организация создаёт и правит сама.
 */
export default function VenuesPage() {
  const qc = useQueryClient();
  const { federations, isPlatformAdmin, writeFederationId, current } =
    useFederation();
  const { data: venues = [], isLoading } = useQuery({
    queryKey: ['venues'],
    queryFn: () => venuesApi.list(),
  });
  const { data: tables = [] } = useQuery({
    queryKey: ['tables'],
    queryFn: () => tablesApi.list(),
  });

  const [form, setForm] = useState({
    name: '',
    address: '',
    city: '',
    image: '',
    federationId: writeFederationId ?? '',
  });
  const [editId, setEditId] = useState<string | null>(null);
  const [editState, setEditState] = useState<EditState>({
    name: '',
    address: '',
    city: '',
    image: '',
  });

  const canEdit = (venue: ApiVenue): boolean =>
    isPlatformAdmin ||
    (venue.federationId !== null &&
      federations.some((f) => f.id === venue.federationId));
  const federationName = (id: string | null): string | null =>
    id === null ? null : (federations.find((f) => f.id === id)?.name ?? null);
  // В режиме конкретной организации показываем общие + её площадки.
  const visibleVenues =
    current === 'all'
      ? venues
      : venues.filter(
          (v) =>
            v.federationId === null ||
            (current !== 'platform' && v.federationId === current),
        );
  const [newTableNames, setNewTableNames] = useState<Record<string, string>>(
    {},
  );
  const [error, setError] = useState('');

  const tablesByVenue = tables.reduce<Record<string, ApiTable[]>>((acc, t) => {
    acc[t.venueId] = [...(acc[t.venueId] ?? []), t];
    return acc;
  }, {});

  const createVenue = useMutation({
    mutationFn: () =>
      venuesApi.create({
        name: form.name.trim(),
        address: form.address.trim(),
        city: form.city.trim(),
        image: form.image.trim() || undefined,
        federationId: form.federationId === '' ? null : form.federationId,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['venues'] });
      setForm((s) => ({ ...s, name: '', address: '', city: '', image: '' }));
      setError('');
    },
    onError: (e: Error) => setError(e.message),
  });

  const updateVenue = useMutation({
    mutationFn: (id: string) =>
      venuesApi.update(id, {
        name: editState.name.trim(),
        address: editState.address.trim(),
        city: editState.city.trim(),
        image: editState.image.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['venues'] });
      setEditId(null);
      setError('');
    },
    onError: (e: Error) => setError(e.message),
  });

  const removeVenue = useMutation({
    mutationFn: (id: string) => venuesApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['venues'] });
      qc.invalidateQueries({ queryKey: ['tables'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const addTable = useMutation({
    mutationFn: ({ name, venueId }: { name: string; venueId: string }) =>
      tablesApi.create(name, venueId),
    onSuccess: (_, { venueId }) => {
      qc.invalidateQueries({ queryKey: ['tables'] });
      setNewTableNames((s) => ({ ...s, [venueId]: '' }));
      setError('');
    },
    onError: (e: Error) => setError(e.message),
  });

  const removeTable = useMutation({
    mutationFn: (id: string) => tablesApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tables'] }),
    onError: (e: Error) => setError(e.message),
  });

  function startEdit(venue: ApiVenue) {
    setEditId(venue.id);
    setEditState({
      name: venue.name,
      address: venue.address,
      city: venue.city ?? '',
      image: venue.image ?? '',
    });
    setError('');
  }

  return (
    <div className="max-w-2xl">
      <h1 className="page-title mb-6">Площадки</h1>

      {error && <div className="alert alert-danger mb-4">{error}</div>}

      {/* Create venue form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (form.name.trim() && form.address.trim() && form.city.trim())
            createVenue.mutate();
        }}
        className="card p-4 mb-6 space-y-3"
      >
        <h2 className="text-sm font-semibold text-ink-2">Новая площадка</h2>
        {(isPlatformAdmin || federations.length > 1) && (
          <select
            aria-label="Организация площадки"
            value={form.federationId}
            onChange={(e) =>
              setForm((s) => ({ ...s, federationId: e.target.value }))
            }
            className="field"
          >
            {isPlatformAdmin && (
              <option value="">Общая площадка (без организации)</option>
            )}
            {federations.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        )}
        <input
          value={form.name}
          onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
          placeholder="Название *"
          className="field"
        />
        <input
          value={form.address}
          onChange={(e) => setForm((s) => ({ ...s, address: e.target.value }))}
          placeholder="Адрес *"
          className="field"
        />
        <input
          value={form.city}
          onChange={(e) => setForm((s) => ({ ...s, city: e.target.value }))}
          placeholder="Город *"
          className="field"
        />
        <input
          value={form.image}
          onChange={(e) => setForm((s) => ({ ...s, image: e.target.value }))}
          placeholder="URL изображения (необязательно)"
          className="field"
        />
        <button
          type="submit"
          disabled={
            !form.name.trim() ||
            !form.address.trim() ||
            !form.city.trim() ||
            (!isPlatformAdmin && form.federationId === '') ||
            createVenue.isPending
          }
          className="btn btn-primary"
        >
          Добавить
        </button>
      </form>

      {/* Venues list */}
      {isLoading ? (
        <div className="text-ink-muted text-sm">Загрузка...</div>
      ) : visibleVenues.length === 0 ? (
        <div className="text-ink-muted text-sm">Площадок пока нет</div>
      ) : (
        <div className="space-y-4">
          {visibleVenues.map((venue) =>
            editId === venue.id ? (
              <div
                key={venue.id}
                className="bg-surface-2 border border-primary-border rounded-lg p-4 space-y-2"
              >
                <input
                  value={editState.name}
                  onChange={(e) =>
                    setEditState((s) => ({ ...s, name: e.target.value }))
                  }
                  placeholder="Название *"
                  className="field"
                />
                <input
                  value={editState.address}
                  onChange={(e) =>
                    setEditState((s) => ({ ...s, address: e.target.value }))
                  }
                  placeholder="Адрес *"
                  className="field"
                />
                <input
                  value={editState.city}
                  onChange={(e) =>
                    setEditState((s) => ({ ...s, city: e.target.value }))
                  }
                  placeholder="Город *"
                  className="field"
                />
                <input
                  value={editState.image}
                  onChange={(e) =>
                    setEditState((s) => ({ ...s, image: e.target.value }))
                  }
                  placeholder="URL изображения (необязательно)"
                  className="field"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => updateVenue.mutate(venue.id)}
                    disabled={
                      !editState.name.trim() ||
                      !editState.address.trim() ||
                      !editState.city.trim() ||
                      updateVenue.isPending
                    }
                    className="btn btn-primary btn-sm"
                  >
                    Сохранить
                  </button>
                  <button
                    onClick={() => setEditId(null)}
                    className="px-3 py-1.5 text-sm link link-muted"
                  >
                    Отмена
                  </button>
                </div>
              </div>
            ) : (
              <div key={venue.id} className="card overflow-hidden">
                {/* Venue header */}
                <div className="p-4 flex gap-3">
                  {venue.image && (
                    <img
                      src={venue.image}
                      alt={venue.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 object-cover rounded-md flex-shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-ink">{venue.name}</div>
                    <div className="text-sm text-ink-muted mt-0.5">
                      {venue.address}
                      {venue.city ? ` · ${venue.city}` : ''}
                    </div>
                    <div className="mt-1 flex gap-1 flex-wrap">
                      {!venue.city && (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-xs bg-tone-warning-bg text-tone-warning-fg">
                          Город не указан
                        </span>
                      )}
                      <span className="inline-flex px-2 py-0.5 rounded-full text-xs bg-surface-3 text-ink-muted">
                        {venue.federationId === null
                          ? 'Общая'
                          : (federationName(venue.federationId) ??
                            'Другая организация')}
                      </span>
                    </div>
                  </div>
                  {canEdit(venue) && (
                    <div className="flex flex-col gap-1 flex-shrink-0">
                      <button
                        onClick={() => startEdit(venue)}
                        className="text-sm link"
                      >
                        Изменить
                      </button>
                      <button
                        onClick={() => removeVenue.mutate(venue.id)}
                        disabled={removeVenue.isPending}
                        className="text-sm link link-danger disabled:opacity-50"
                      >
                        Удалить
                      </button>
                    </div>
                  )}
                </div>

                {/* Tables section */}
                <div className="border-t border-line-subtle px-4 py-3 bg-inset">
                  <div className="text-xs font-semibold text-ink-muted uppercase tracking-wide mb-2">
                    Столы
                  </div>
                  {(tablesByVenue[venue.id] ?? []).length === 0 ? (
                    <div className="text-xs text-ink-faint mb-2">
                      Нет столов
                    </div>
                  ) : (
                    <div className="space-y-1 mb-2">
                      {(tablesByVenue[venue.id] ?? []).map((table) => (
                        <div
                          key={table.id}
                          className="flex items-center justify-between"
                        >
                          <span className="text-sm text-ink-2">
                            {table.name}
                          </span>
                          {canEdit(venue) && (
                            <button
                              onClick={() => removeTable.mutate(table.id)}
                              disabled={removeTable.isPending}
                              className="text-xs link link-danger disabled:opacity-50"
                            >
                              Удалить
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {canEdit(venue) && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const name = newTableNames[venue.id]?.trim();
                        if (name) addTable.mutate({ name, venueId: venue.id });
                      }}
                      className="flex gap-2"
                    >
                      <input
                        value={newTableNames[venue.id] ?? ''}
                        onChange={(e) =>
                          setNewTableNames((s) => ({
                            ...s,
                            [venue.id]: e.target.value,
                          }))
                        }
                        placeholder="Название стола..."
                        className="field flex-1"
                      />
                      <button
                        type="submit"
                        disabled={
                          !newTableNames[venue.id]?.trim() || addTable.isPending
                        }
                        className="btn btn-primary btn-sm"
                      >
                        Добавить
                      </button>
                    </form>
                  )}
                </div>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
