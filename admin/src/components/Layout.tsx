import { useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useMe, useLogout } from '../lib/useAuth.ts';
import { Avatar, Button, Logo, LogoMark, buttonClass } from '@cue-bot/ui';
import { useFederation } from '../lib/federation.tsx';

const navItems = [
  { to: '/tournaments', label: 'Турниры' },
  { to: '/venues', label: 'Площадки' },
  { to: '/users', label: 'Пользователи' },
  { to: '/leaderboard', label: 'Лидеры' },
  { to: '/federations', label: 'Организации' },
];

const ROLE_LABELS = { owner: 'Владелец', organizer: 'Организатор' } as const;

/**
 * Переключатель текущей организации. Платформенный админ выбирает между «Все»,
 * «Платформа» и любой из своих; организатор с одной федерацией видит только её
 * название (переключать нечего).
 */
function FederationSwitcher() {
  const { current, setCurrent, federations, isPlatformAdmin } = useFederation();
  const options: { value: string; label: string }[] = [];
  if (isPlatformAdmin) {
    options.push({ value: 'all', label: 'Все организации' });
    options.push({ value: 'platform', label: 'Платформа (без организации)' });
  }
  for (const f of federations) options.push({ value: f.id, label: f.name });

  if (options.length === 0) return null;
  if (options.length === 1) {
    return (
      <div className="truncate rounded-field bg-inset px-3 py-2 text-sm text-ink-2">
        {options[0]!.label}
      </div>
    );
  }
  return (
    <select
      aria-label="Организация"
      value={current}
      onChange={(e) => setCurrent(e.target.value)}
      className="field"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * Подсказка организатору: ещё нет своей организации (право выдано, но
 * организация не создана) или срок права у владельцев текущей истёк.
 */
function OrganizerNotice() {
  const { isPlatformAdmin, federations, currentFederation } = useFederation();
  if (isPlatformAdmin) return null;
  if (federations.length === 0) {
    return (
      <div className="alert alert-info mb-4">
        Создайте свою организацию в разделе{' '}
        <NavLink to="/federations">«Организации»</NavLink>, чтобы проводить
        турниры.
      </div>
    );
  }
  const until = currentFederation?.activeUntil
    ? new Date(currentFederation.activeUntil)
    : null;
  if (currentFederation && (until === null || until <= new Date())) {
    return (
      <div className="alert alert-warning mb-4">
        Срок права организатора у владельцев «{currentFederation.name}» истёк:
        новые турниры недоступны, текущие можно доиграть. Для продления
        обратитесь к администратору платформы.
      </div>
    );
  }
  return null;
}

export default function Layout({ children }: { children: ReactNode }) {
  const { data } = useMe();
  const { mutate: logout } = useLogout();
  const { currentRole, isPlatformAdmin, federations } = useFederation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const roleLabel = isPlatformAdmin
    ? 'Администратор'
    : currentRole
      ? ROLE_LABELS[currentRole]
      : 'Организатор';
  const user = data?.user;

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Затемнение под выдвижным меню (мобильный) */}
      <div
        onClick={() => setSidebarOpen(false)}
        className={`fixed inset-0 z-20 bg-scrim transition-opacity duration-200 md:hidden ${
          sidebarOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0'
        }`}
      />

      {/* Сайдбар — те же элементы Cue DS, что и на сайте игрока */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-58 flex-col gap-1.5 border-r border-line-subtle bg-surface-1 px-3.5 py-5 transition-transform duration-200 md:sticky md:top-0 md:z-auto md:h-screen md:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between px-2.5 pt-1.5 pb-3">
          <Logo caption="Панель управления" />
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Закрыть меню"
            className="icon-btn md:hidden"
          >
            ✕
          </button>
        </div>

        {(isPlatformAdmin || federations.length > 0) && (
          <div className="shrink-0 pb-2">
            <FederationSwitcher />
          </div>
        )}

        <nav className="scroll-thin flex flex-1 flex-col gap-1.5 overflow-y-auto">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className="nav-item"
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex shrink-0 flex-col gap-1.5">
          {user && (
            <div className="flex items-center gap-2.5 rounded-field bg-inset p-2.5">
              <Avatar
                person={{ username: user.username }}
                gradientKey={user.id}
                size={30}
              />
              <div className="min-w-0">
                <div className="truncate text-[0.8125rem] font-semibold">
                  @{user.username}
                </div>
                <div className="text-[0.6875rem] text-ink-faint">
                  {roleLabel}
                </div>
              </div>
            </div>
          )}
          {data?.playerUrl && (
            <a
              href={data.playerUrl}
              className={buttonClass({ variant: 'secondary', block: true })}
            >
              Сайт игрока
            </a>
          )}
          <Button variant="ghost" block onClick={() => logout()}>
            Выйти
          </Button>
        </div>
      </aside>

      {/* Контент */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center gap-2.5 border-b border-line-subtle bg-overlay px-4 py-3 backdrop-blur-sm md:hidden">
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label="Открыть меню"
            className="icon-btn"
          >
            <svg
              className="size-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>
          <LogoMark size={24} />
          <span className="text-base font-bold">Панель управления</span>
        </header>
        <main className="flex-1 overflow-auto p-4 md:p-6">
          <OrganizerNotice />
          {children}
        </main>
      </div>
    </div>
  );
}
