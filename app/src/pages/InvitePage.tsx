// Приглашение по деп-линку /invite/:code: карточка турнира + «Присоединиться».
// Гость → сперва вход (с возвратом на этот же экран).
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TournamentStatusBadge, Button, Alert, ProgressBar, Loader } from '@cue-bot/ui';
import { tournamentsApi } from '../lib/api.ts';
import { useMe } from '../lib/useAuth.ts';
import { disciplineLabel, formatDateTime, fillPercent } from '../lib/format.ts';

export default function InvitePage() {
  const { code = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const authed = !!me?.user;

  const { data: t, isLoading, error } = useQuery({
    queryKey: ['invite', code],
    queryFn: () => tournamentsApi.byInviteCode(code),
  });

  const joinMut = useMutation({
    mutationFn: () => tournamentsApi.joinByInviteCode(code),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['me', 'tournaments'] });
      if (t) {
        qc.invalidateQueries({ queryKey: ['tournament', t.id] });
        nav(`/tournaments/${t.id}`);
      }
    },
  });

  if (isLoading) return <Loader />;
  if (error || !t) {
    return (
      <div style={{ maxWidth: 480, margin: '0 auto', padding: 20 }}>
        <Alert>{error?.message ?? 'Приглашение недействительно'}</Alert>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 480, margin: '0 auto', padding: '24px 20px', boxSizing: 'border-box' }}>
      <div style={{ fontSize: 13, color: 'var(--color-ink-faint)', marginBottom: 14 }}>Вас пригласили в турнир</div>
      <div
        className="card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          padding: 20,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--color-ink-faint)',
            }}
          >
            {disciplineLabel(t.discipline)}
          </span>
          <TournamentStatusBadge status={t.status} />
        </div>
        <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.15 }}>{t.name}</div>
        <div style={{ fontSize: 13, color: 'var(--color-ink-muted)' }}>
          {t.startDate ? formatDateTime(t.startDate) : 'Дата не назначена'}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
            <span style={{ color: 'var(--color-ink-faint)' }}>Участники</span>
            <span style={{ color: 'var(--color-ink-2)', fontWeight: 600 }}>
              {t.confirmedCount} / {t.maxParticipants}
            </span>
          </div>
          <ProgressBar percent={fillPercent(t.confirmedCount, t.maxParticipants)} />
        </div>

        {joinMut.error && <Alert>{joinMut.error.message}</Alert>}

        {authed ? (
          <Button size="lg" block disabled={joinMut.isPending} onClick={() => joinMut.mutate()}>
            {joinMut.isPending ? 'Присоединение…' : 'Присоединиться'}
          </Button>
        ) : (
          <Button size="lg" block onClick={() => nav('/login', { state: { from: `/invite/${code}` } })}>
            Войти, чтобы присоединиться
          </Button>
        )}
      </div>
    </div>
  );
}
