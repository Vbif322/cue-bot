// Доступ к Telegram Mini App SDK (telegram-web-app.js подключён в index.html).
// Здесь — `initData` (подписанная строка для авто-входа). Тему Telegram читает
// общий механизм @cue-bot/ui (theme.ts).

type TelegramColorScheme = 'light' | 'dark';

interface TelegramThemeParams {
  bg_color?: string;
  text_color?: string;
  [key: string]: string | undefined;
}

interface TelegramWebApp {
  initData?: string;
  colorScheme?: TelegramColorScheme;
  themeParams?: TelegramThemeParams;
  version?: string;
  isVersionAtLeast?: (version: string) => boolean;
  ready?: () => void;
  setBackgroundColor?: (color: string) => void;
  setHeaderColor?: (color: string) => void;
  onEvent?: (event: string, handler: () => void) => void;
  offEvent?: (event: string, handler: () => void) => void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

function getTelegramWebApp(): TelegramWebApp | undefined {
  return window.Telegram?.WebApp;
}

/**
 * `initData` из Telegram, если app/ открыт как Mini App внутри Telegram; иначе `null`
 * (обычный браузер — SDK либо не загрузился, либо отдаёт пустую строку).
 */
export function getTelegramInitData(): string | null {
  const initData = getTelegramWebApp()?.initData;
  return initData && initData.length > 0 ? initData : null;
}
