// Каркас приложения игрока: десктоп — сайдбар, мобильный — шапка + нижняя
// таб-навигация. Сайдбар собран из тех же элементов Cue DS (Logo, nav-item,
// Avatar), что и в панели организатора.
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useMe } from '../lib/useAuth.ts';
import { useIsDesktop } from '../lib/useMediaQuery.ts';
import { notificationsApi } from '../lib/api.ts';
import { useIsReferee } from '../lib/useReferee.ts';
import { Avatar, Logo, LogoMark } from '@cue-bot/ui';
import { displayName } from '../lib/format.ts';
import AdminSwitch from './AdminSwitch.tsx';

interface NavEntry {
  to: string;
  label: string;
  end?: boolean;
  badge?: boolean;
}

const NAV: NavEntry[] = [
  { to: '/', label: 'Турниры', end: true },
  { to: '/matches', label: 'Матчи' },
  { to: '/my/tournaments', label: 'Мои турниры' },
  { to: '/leaderboard', label: 'Лидеры' },
  // { to: '/notifications', label: 'Уведомления', badge: true },
  { to: '/profile', label: 'Профиль' },
];

/** Пункт пульта — только тем, кто судит (или админам). */
const REFEREE_NAV: NavEntry = { to: '/referee', label: 'Судья' };

function useNav(): NavEntry[] {
  const isReferee = useIsReferee();
  return isReferee ? [...NAV.slice(0, -1), REFEREE_NAV, ...NAV.slice(-1)] : NAV;
}

function titleFor(pathname: string): string {
  if (pathname.startsWith('/referee')) return 'Судья';
  return TITLES[pathname] ?? 'Cue Bot';
}

const TITLES: Record<string, string> = {
  '/': 'Турниры',
  '/matches': 'Матчи',
  '/my/tournaments': 'Мои турниры',
  '/leaderboard': 'Лидеры',
  // '/notifications': 'Уведомления',
  '/profile': 'Профиль',
};

function useUnreadCount(): number {
  const { data: me } = useMe();
  const authed = !!me?.user;
  const { data } = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => notificationsApi.list({ unreadOnly: true, limit: 100 }),
    enabled: authed,
    staleTime: 30_000,
  });
  return data?.length ?? 0;
}

function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="badge badge-primary min-w-4.5 justify-center px-1.5 text-[0.6875rem] font-bold">
      {count > 99 ? '99+' : count}
    </span>
  );
}

function DesktopSidebar({ unread }: { unread: number }) {
  const { data: me } = useMe();
  const user = me?.user;
  const nav = useNav();
  return (
    <aside className="flex w-58 flex-none flex-col gap-1.5 border-r border-line-subtle bg-surface-1 px-3.5 py-5">
      <Logo className="px-2.5 pt-1.5 pb-4.5" />

      {nav.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className="nav-item">
          <span className="flex-1">{item.label}</span>
          {item.badge && <CountBadge count={unread} />}
        </NavLink>
      ))}

      {user && (
        <div className="mt-auto flex items-center gap-2.5 rounded-field bg-inset p-2.5">
          <Avatar person={user} gradientKey={user.id} size={30} />
          <div className="min-w-0">
            <div className="truncate text-[0.8125rem] font-semibold">
              {displayName(user)}
            </div>
            <div className="text-[0.6875rem] text-ink-faint">
              {user.isAdmin
                ? 'Администратор'
                : user.isStaff
                  ? 'Организатор'
                  : 'Игрок'}
            </div>
          </div>
        </div>
      )}
      {user?.isStaff === true && <AdminSwitch block />}
    </aside>
  );
}

function MobileBottomNav({ unread }: { unread: number }) {
  const nav = useNav();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line-subtle bg-overlay px-1.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-sm">
      {nav.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className="group flex flex-1 flex-col items-center gap-1.5 py-1.5 font-medium text-ink-faint no-underline aria-[current=page]:font-semibold aria-[current=page]:text-ink"
        >
          <span className="relative flex">
            <span className="size-1.75 rounded-full border border-line-strong group-aria-[current=page]:border-transparent group-aria-[current=page]:bg-primary" />
            {item.badge && unread > 0 && (
              <span className="absolute -top-1.25 left-2 size-1.75 rounded-full bg-danger" />
            )}
          </span>
          <span className="text-center text-[0.6875rem] leading-tight">
            {item.label}
          </span>
        </NavLink>
      ))}
    </nav>
  );
}

export default function Layout() {
  const isDesktop = useIsDesktop();
  const unread = useUnreadCount();
  const location = useLocation();
  const title = titleFor(location.pathname);

  if (isDesktop) {
    return (
      <div className="flex h-screen bg-canvas">
        <DesktopSidebar unread={unread} />
        <main className="scroll-thin min-h-0 min-w-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-10 flex flex-none items-center gap-2.5 border-b border-line-subtle bg-overlay px-4 py-3.5 backdrop-blur-sm">
        <LogoMark size={24} />
        <span className="text-base font-bold">{title}</span>
        <span className="ml-auto">
          <AdminSwitch />
        </span>
      </header>

      <main className="flex-1 pb-21">
        <Outlet />
      </main>

      <MobileBottomNav unread={unread} />
    </div>
  );
}
