// Лента турниров (макет tournament-list): фильтр по статусу, сетка карточек,
// скелетоны загрузки, пустые состояния. Доступна гостю.
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { federationsApi, tournamentsApi } from '../lib/api.ts';
import type { TournamentStatus } from '../lib/types.ts';
import { useMe } from '../lib/useAuth.ts';
import TournamentCard from '../components/TournamentCard.tsx';
import { Alert, Chip, ChipRow, EmptyState, Skeleton } from '@cue-bot/ui';

type StatusFilter = TournamentStatus | 'all';

const STATUS_CHIPS: [string, StatusFilter][] = [
  ['Все', 'all'],
  ['Регистрация', 'registration_open'],
  ['Идёт', 'in_progress'],
  ['Завершённые', 'completed'],
];

const GRID: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
  gap: 14,
};

function SkeletonCard() {
  return (
    <div className="card flex flex-col gap-3.5 p-4.5">
      <div className="flex justify-between">
        <Skeleton style={{ width: 74, height: 12 }} />
        <Skeleton className="rounded-full" style={{ width: 88, height: 22 }} />
      </div>
      <Skeleton style={{ width: '78%', height: 18 }} />
      <Skeleton style={{ width: '52%', height: 13 }} />
      <Skeleton
        className="rounded-full"
        style={{ width: '100%', height: 6, marginTop: 4 }}
      />
    </div>
  );
}

export default function FeedPage() {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const { data: me } = useMe();
  const myCity = me?.user?.city ?? null;

  // Город: по умолчанию — город игрока (если задан), иначе все. Явный выбор
  // «Все города» запоминается на время сессии вкладки.
  const [cityMode, setCityMode] = useState<'city' | 'all' | null>(null);
  useEffect(() => {
    if (cityMode === null && me !== undefined)
      setCityMode(myCity ? 'city' : 'all');
  }, [cityMode, me, myCity]);
  const cityApplied = cityMode === 'city' && myCity ? myCity : undefined;

  const [federationId, setFederationId] = useState<string>('');

  const { data: federations = [] } = useQuery({
    queryKey: ['federations', cityApplied ?? 'all'],
    queryFn: () => federationsApi.list(cityApplied),
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['tournaments', cityApplied ?? 'all', federationId],
    queryFn: () =>
      tournamentsApi.list({
        ...(cityApplied ? { city: cityApplied } : {}),
        ...(federationId ? { federationId } : {}),
      }),
    enabled: cityMode !== null,
  });

  const all = data ?? [];
  const filtered =
    filter === 'all' ? all : all.filter((t) => t.status === filter);

  const countLabel =
    isLoading || cityMode === null
      ? 'Загрузка…'
      : all.length === 0
        ? 'Нет доступных турниров'
        : `Найдено турниров: ${filtered.length}`;

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', boxSizing: 'border-box' }}>
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 5,
          boxSizing: 'border-box',
          background: 'var(--color-overlay)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid var(--color-line-subtle)',
          padding: '18px 20px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div
            style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.01em' }}
          >
            Турниры
          </div>
          <div style={{ fontSize: 13, color: 'var(--color-ink-faint)' }}>
            {countLabel}
          </div>
        </div>
        <ChipRow>
          {STATUS_CHIPS.map(([label, value]) => (
            <Chip
              key={value}
              active={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </Chip>
          ))}
        </ChipRow>
        {(myCity || federations.length > 0) && (
          <ChipRow className="items-center">
            {myCity && (
              <>
                <Chip
                  active={cityMode === 'city'}
                  onClick={() => setCityMode('city')}
                >
                  📍 {myCity}
                </Chip>
                <Chip
                  active={cityMode === 'all'}
                  onClick={() => setCityMode('all')}
                >
                  Все города
                </Chip>
              </>
            )}
            {federations.length > 0 && (
              <select
                aria-label="Организатор"
                value={federationId}
                onChange={(e) => setFederationId(e.target.value)}
                className="chip"
                style={{ marginLeft: myCity ? 6 : 0 }}
              >
                <option value="">Все организаторы</option>
                {federations.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}
          </ChipRow>
        )}
      </header>

      <main style={{ padding: '20px', boxSizing: 'border-box' }}>
        {error && <Alert>{error.message}</Alert>}

        {isLoading && (
          <div style={GRID}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        )}

        {!isLoading &&
          cityMode !== null &&
          all.length === 0 &&
          (cityApplied ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                alignItems: 'center',
              }}
            >
              <EmptyState
                title={`В городе ${cityApplied} турниров нет`}
                hint="Посмотрите, что проходит в других городах."
              />
              <Chip active={false} onClick={() => setCityMode('all')}>
                Показать все города
              </Chip>
            </div>
          ) : (
            <EmptyState
              title="Турниров пока нет"
              hint="Скоро здесь появятся новые турниры. Загляните чуть позже."
            />
          ))}

        {!isLoading && all.length > 0 && filtered.length === 0 && (
          <EmptyState
            title="Ничего не найдено"
            hint="Под выбранный фильтр нет турниров. Попробуйте другой статус."
          />
        )}

        {!isLoading && filtered.length > 0 && (
          <div style={GRID}>
            {filtered.map((t) => (
              <TournamentCard key={t.id} tournament={t} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
