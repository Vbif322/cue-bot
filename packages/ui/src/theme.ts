/**
 * Выбор и синхронизация темы (светлая/тёмная) — общий механизм сайта игрока и
 * панели организатора. Значения цветов живут в styles/tokens.css под
 * `:root[data-theme='…']`; здесь только выставляется сам data-theme.
 *
 * Источник темы:
 *   1) Telegram Mini App — WebApp.colorScheme (и событие themeChanged);
 *   2) обычный браузер — prefers-color-scheme.
 *
 * До монтирования React тему ставит pre-paint скрипт в index.html (иначе страница
 * мигнёт светлой) — он должен повторять логику resolveTheme().
 */
import { useEffect } from 'react';

export type Theme = 'light' | 'dark';

interface TelegramWebAppLike {
  initData?: string;
  colorScheme?: Theme;
  isVersionAtLeast?: (version: string) => boolean;
  ready?: () => void;
  setBackgroundColor?: (color: string) => void;
  setHeaderColor?: (color: string) => void;
  onEvent?: (event: string, handler: () => void) => void;
  offEvent?: (event: string, handler: () => void) => void;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

function telegramWebApp(): TelegramWebAppLike | undefined {
  return (window as { Telegram?: { WebApp?: TelegramWebAppLike } }).Telegram
    ?.WebApp;
}

/**
 * WebApp-объект, только если страница действительно открыта внутри Telegram.
 * Вне Telegram SDK всё равно создаёт объект и отдаёт colorScheme = 'light' —
 * признаком Mini App служит непустая подписанная строка initData.
 */
function activeTelegram(): TelegramWebAppLike | undefined {
  const tg = telegramWebApp();
  return tg?.initData ? tg : undefined;
}

/** Текущая желаемая тема: Telegram → prefers-color-scheme. */
export function resolveTheme(): Theme {
  const tg = activeTelegram()?.colorScheme;
  if (tg) return tg;
  return window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light';
}

/** Проставляет data-theme и синхронизирует нативный хром (meta + Telegram). */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;

  // Цвет фона берём из уже применённого токена — одна точка правды.
  const canvas = getComputedStyle(root).getPropertyValue('--color-canvas').trim();
  if (!canvas) return;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', canvas);
  // setBackgroundColor/setHeaderColor требуют Bot API 6.1+; на 6.0 методы есть,
  // но не поддержаны — вызов лишь пишет предупреждение в консоль.
  const tg = activeTelegram();
  if (tg?.isVersionAtLeast?.('6.1')) {
    tg.setBackgroundColor?.(canvas);
    tg.setHeaderColor?.(canvas);
  }
}

/**
 * Держит data-theme актуальным всё время жизни приложения: слушает и Telegram
 * themeChanged, и смену системной схемы. Вызывается один раз в корне (App).
 */
export function useThemeSync(): void {
  useEffect(() => {
    const tg = activeTelegram();
    tg?.ready?.();

    const sync = (): void => applyTheme(resolveTheme());
    sync();

    if (tg) {
      tg.onEvent?.('themeChanged', sync);
      return () => tg.offEvent?.('themeChanged', sync);
    }
    const mq = window.matchMedia?.(DARK_QUERY);
    mq?.addEventListener('change', sync);
    return () => mq?.removeEventListener('change', sync);
  }, []);
}
