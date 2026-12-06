// Профиль игрока (макет profile): обзор со статистикой и историей + настройки
// (email read-only, имя/фамилия, выход). Паролей нет — секция пароля не нужна.
import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Avatar,
  Badge,
  type BadgeTone,
  Button,
  FormField,
  Input,
  Loader,
  Segmented,
  StatTile,
} from '@cue-bot/ui';
import { meApi, appAuth } from '../lib/api.ts';
import { getTelegramInitData } from '../lib/telegram.ts';
import { useMe, useLogout } from '../lib/useAuth.ts';
import { displayName, formatDate } from '../lib/format.ts';
import {
  TelegramLoginButton,
  useTelegramLoginEnabled,
} from '../components/TelegramLoginButton.tsx';

type Tab = 'overview' | 'settings';

const TAB_OPTIONS: { value: Tab; label: string }[] = [
  { value: 'overview', label: 'Обзор' },
  { value: 'settings', label: 'Настройки' },
];

// Сообщения по коду из ?telegram= (редирект бэкенда после OIDC-привязки).
const TELEGRAM_LINK_ERRORS: Record<string, string> = {
  error: 'Не удалось привязать Telegram. Попробуйте ещё раз.',
  cancelled: 'Привязка Telegram отменена.',
  exists: 'Этот Telegram уже привязан к другому аккаунту.',
  has_other: 'К аккаунту уже привязан другой Telegram.',
};

/** Разница выиграно−проиграно со знаком: `+9`, `−3`, `0`. */
function signedDiff(n: number): string {
  if (n > 0) return `+${n}`;
  if (n < 0) return `−${-n}`;
  return '0';
}

export default function ProfilePage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const loc = useLocation();
  const { data: me } = useMe();
  const telegramEnabled = useTelegramLoginEnabled();
  const telegramLinkError =
    TELEGRAM_LINK_ERRORS[new URLSearchParams(loc.search).get('telegram') ?? ''];
  const [tab, setTab] = useState<Tab>('overview');

  const { data: profile, isLoading } = useQuery({
    queryKey: ['me', 'profile'],
    queryFn: () => meApi.get(),
  });
  const { data: stats } = useQuery({
    queryKey: ['me', 'stats'],
    queryFn: () => meApi.stats(),
  });

  const [name, setName] = useState('');
  const [surname, setSurname] = useState('');
  const [city, setCity] = useState('');
  useEffect(() => {
    if (profile) {
      setName(profile.name ?? '');
      setSurname(profile.surname ?? '');
      setCity(profile.city ?? '');
    }
  }, [profile?.name, profile?.surname, profile?.city]);

  const updateMut = useMutation({
    mutationFn: () =>
      meApi.update({
        name: name.trim() || null,
        surname: surname.trim() || null,
        city: city.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['me', 'profile'] });
      qc.invalidateQueries({ queryKey: ['auth', 'me'] });
      qc.invalidateQueries({ queryKey: ['tournaments'] });
    },
  });

  // Подтверждение слияния: сервер перевыпускает сессию на survivor, поэтому
  // инвалидируем и сессию (useMe), и профиль/статистику — данные подтянутся уже
  // для объединённого (Telegram) аккаунта.
  const [mergeDismissed, setMergeDismissed] = useState(false);
  const mergeMut = useMutation({
    mutationFn: () => appAuth.confirmMerge(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['auth', 'me'] });
      qc.invalidateQueries({ queryKey: ['me', 'profile'] });
      qc.invalidateQueries({ queryKey: ['me', 'stats'] });
    },
  });

  // Привязка email к текущему аккаунту (для Telegram-only): отправка кода →
  // подтверждение. Успех обновляет email-identity, поэтому обновляем профиль/сессию.
  const [linkEmail, setLinkEmail] = useState('');
  const [linkCode, setLinkCode] = useState('');
  const [emailCodeSent, setEmailCodeSent] = useState(false);
  const requestEmailMut = useMutation({
    mutationFn: () => appAuth.requestEmailLinkCode(linkEmail.trim()),
    onSuccess: () => setEmailCodeSent(true),
  });
  const verifyEmailMut = useMutation({
    mutationFn: () =>
      appAuth.confirmEmailLink(linkEmail.trim(), linkCode.trim()),
    onSuccess: () => {
      setEmailCodeSent(false);
      setLinkCode('');
      qc.invalidateQueries({ queryKey: ['me', 'profile'] });
      qc.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
  });

  const logoutMut = useLogout();
  const doLogout = async () => {
    await logoutMut.mutateAsync();
    nav('/login', { replace: true });
  };

  if (isLoading || !profile) return <Loader />;

  const user = me?.user ?? profile;
  const played = stats?.matches.played ?? 0;
  const wins = stats?.matches.wins ?? 0;
  const losses = stats?.matches.losses ?? 0;
  const winrate = played > 0 ? Math.round((wins / played) * 100) : 0;
  const framesWon = stats?.matches.framesWon ?? 0;
  const framesLost = stats?.matches.framesLost ?? 0;
  const points = stats?.matches.points ?? null;
  const maxBreak = stats?.matches.maxBreak ?? null;
  const hasFrames = framesWon + framesLost > 0;

  return (
    <div
      style={{
        maxWidth: 720,
        margin: '0 auto',
        padding: '24px 20px 32px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: 22,
      }}
    >
      {/* Шапка профиля */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <Avatar person={profile} gradientKey={profile.id} size={72} />
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            minWidth: 0,
          }}
        >
          <div style={{ fontSize: 24, fontWeight: 700 }}>
            {displayName(profile)}
          </div>
          <div style={{ fontSize: 13, color: 'var(--color-ink-faint)' }}>
            {profile.email ?? 'Игрок'}
          </div>
        </div>
      </div>

      {/* Табы */}
      <Segmented
        options={TAB_OPTIONS}
        value={tab}
        onChange={setTab}
        className="self-start"
      />

      {tab === 'overview' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 12,
            }}
          >
            <StatTile value={played} label="Сыграно" />
            <StatTile
              value={wins}
              label="Победы"
              color="var(--color-tone-success-fg)"
            />
            <StatTile
              value={losses}
              label="Поражения"
              color="var(--color-tone-danger-fg)"
            />
          </div>

          <div
            className="card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '16px 18px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
              }}
            >
              <span style={{ fontSize: 13, color: 'var(--color-ink-muted)' }}>
                Процент побед
              </span>
              <span style={{ fontSize: 15, fontWeight: 700 }}>{winrate}%</span>
            </div>
            <div
              style={{
                display: 'flex',
                height: 8,
                borderRadius: 999,
                overflow: 'hidden',
                background: 'var(--color-line)',
              }}
            >
              <div
                style={{
                  width: `${winrate}%`,
                  background: 'var(--color-primary)',
                }}
              />
              <div
                style={{ flex: 1, background: 'var(--color-tone-danger-bg)' }}
              />
            </div>
          </div>

          {(hasFrames || points || maxBreak != null) && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: 12,
              }}
            >
              {hasFrames && (
                <StatTile
                  value={`${framesWon}–${framesLost}`}
                  label={`Фреймы · ${signedDiff(framesWon - framesLost)}`}
                />
              )}
              {points && (
                <StatTile
                  value={`${points.won}–${points.lost}`}
                  label={`Очки · ${signedDiff(points.won - points.lost)}`}
                />
              )}
              {maxBreak != null && (
                <StatTile value={maxBreak} label="Макс. брейк" />
              )}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'var(--color-ink-faint)',
              }}
            >
              История турниров
            </div>
            {(stats?.tournamentHistory.length ?? 0) === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--color-ink-faint)' }}>
                Завершённых турниров пока нет.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {stats!.tournamentHistory.map((h) => (
                  <div
                    key={h.id}
                    className="card"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '13px 15px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 14,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {h.name}
                      </span>
                      <span
                        style={{
                          fontSize: 12,
                          color: 'var(--color-ink-faint)',
                        }}
                      >
                        {formatDate(h.completedAt)}
                      </span>
                    </div>
                    <Badge
                      tone={(h.isWinner ? 'warning' : 'neutral') as BadgeTone}
                    >
                      {h.isWinner ? '1 место' : 'Участник'}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          {/* Email (read-only) */}
          <div
            className="card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              padding: 18,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 15, fontWeight: 700 }}>
                Электронная почта
              </span>
              <span style={{ fontSize: 12, color: 'var(--color-ink-faint)' }}>
                {profile.emailVerified
                  ? 'Используется для входа. Подтверждена.'
                  : 'Привяжите почту, чтобы входить и по ней.'}
              </span>
            </div>
            {profile.emailVerified ? (
              <FormField label="Email">
                <Input
                  type="email"
                  value={profile.email ?? ''}
                  disabled
                  readOnly
                />
              </FormField>
            ) : (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <FormField label="Email">
                  <Input
                    type="email"
                    value={linkEmail}
                    disabled={emailCodeSent}
                    placeholder="you@example.com"
                    onChange={(e) => setLinkEmail(e.target.value)}
                  />
                </FormField>
                {emailCodeSent && (
                  <FormField label="Код из письма">
                    <Input
                      inputMode="numeric"
                      maxLength={6}
                      value={linkCode}
                      placeholder="000000"
                      onChange={(e) =>
                        setLinkCode(e.target.value.replace(/\D/g, ''))
                      }
                    />
                  </FormField>
                )}
                {requestEmailMut.error && (
                  <Alert>{requestEmailMut.error.message}</Alert>
                )}
                {verifyEmailMut.error && (
                  <Alert>{verifyEmailMut.error.message}</Alert>
                )}
                <div style={{ display: 'flex', gap: 10 }}>
                  {emailCodeSent ? (
                    <>
                      <Button
                        disabled={
                          verifyEmailMut.isPending || linkCode.length !== 6
                        }
                        onClick={() => verifyEmailMut.mutate()}
                      >
                        {verifyEmailMut.isPending ? 'Привязка…' : 'Подтвердить'}
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={verifyEmailMut.isPending}
                        onClick={() => {
                          setEmailCodeSent(false);
                          setLinkCode('');
                        }}
                      >
                        Изменить адрес
                      </Button>
                    </>
                  ) : (
                    <Button
                      disabled={
                        requestEmailMut.isPending ||
                        linkEmail.trim().length === 0
                      }
                      onClick={() => requestEmailMut.mutate()}
                    >
                      {requestEmailMut.isPending
                        ? 'Отправка…'
                        : 'Отправить код'}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Имя/фамилия */}
          <div
            className="card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              padding: 18,
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 700 }}>Профиль</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ flex: '1 1 200px' }}>
                <FormField label="Имя">
                  <Input
                    value={name}
                    maxLength={50}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Имя"
                  />
                </FormField>
              </div>
              <div style={{ flex: '1 1 200px' }}>
                <FormField label="Фамилия">
                  <Input
                    value={surname}
                    maxLength={100}
                    onChange={(e) => setSurname(e.target.value)}
                    placeholder="Фамилия"
                  />
                </FormField>
              </div>
              <div style={{ flex: '1 1 200px' }}>
                <FormField label="Город">
                  <Input
                    value={city}
                    maxLength={100}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Город — лента покажет турниры рядом"
                  />
                </FormField>
              </div>
            </div>
            {updateMut.error && <Alert>{updateMut.error.message}</Alert>}
            {updateMut.isSuccess && !updateMut.isPending && (
              <div
                style={{ fontSize: 13, color: 'var(--color-tone-success-fg)' }}
              >
                Сохранено.
              </div>
            )}
            <Button
              style={{ alignSelf: 'flex-start' }}
              disabled={updateMut.isPending}
              onClick={() => updateMut.mutate()}
            >
              {updateMut.isPending ? 'Сохранение…' : 'Сохранить'}
            </Button>
          </div>

          {/* Telegram — скрываем блок целиком, если вход через Telegram не
              настроен (нет OIDC-клиента) и аккаунт ещё не привязан. */}
          {(telegramEnabled || profile.telegramLinked) && (
            <div
              className="card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
                padding: 18,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>Telegram</span>
                <span style={{ fontSize: 12, color: 'var(--color-ink-faint)' }}>
                  Привяжите Telegram, чтобы входить через него и получать
                  уведомления в боте.
                </span>
              </div>
              {profile.telegramLinked ? (
                <div
                  style={{
                    fontSize: 14,
                    color: 'var(--color-tone-success-fg)',
                  }}
                >
                  Привязан.
                </div>
              ) : profile.pendingMerge && !mergeDismissed ? (
                <div
                  style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
                >
                  <div
                    style={{ fontSize: 14, color: 'var(--color-ink-muted)' }}
                  >
                    Этот Telegram уже связан с другим аккаунтом
                    {' ('}
                    {profile.pendingMerge.survivorTournaments} турниров,{' '}
                    {profile.pendingMerge.survivorMatches} матчей). Объединить
                    ваш текущий аккаунт с ним? Вы продолжите как тот аккаунт, а
                    история сохранится. Действие необратимо.
                  </div>
                  {mergeMut.error && <Alert>{mergeMut.error.message}</Alert>}
                  <div style={{ display: 'flex', gap: 10 }}>
                    <Button
                      disabled={mergeMut.isPending}
                      onClick={() => mergeMut.mutate()}
                    >
                      {mergeMut.isPending ? 'Объединение…' : 'Объединить'}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={mergeMut.isPending}
                      onClick={() => setMergeDismissed(true)}
                    >
                      Отмена
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <TelegramLoginButton link size="medium" />
                  {telegramLinkError && <Alert>{telegramLinkError}</Alert>}
                </>
              )}
            </div>
          )}

          {/* В Mini App выхода нет: сессия привязана к Telegram-аккаунту, и авто-вход
              по initData тут же вернул бы её (useMe) — кнопка была бы самообманом. */}
          {getTelegramInitData() === null && (
            <Button
              variant="danger"
              style={{ alignSelf: 'flex-start' }}
              disabled={logoutMut.isPending}
              onClick={doLogout}
            >
              Выйти из аккаунта
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
