/**
 * Внешние адреса лендинга. Значения подставляются при сборке из корневого .env
 * (см. astro.config.mjs): BOT_USERNAME, PUBLIC_BASE_URL, LANDING_CONTACT_URL.
 */
const botUsername = import.meta.env.LANDING_BOT_USERNAME;

export const SITE_NAME = 'Cue Bot';

/** Ссылка на бота; `start` — необязательный deep-link параметр. */
export function botUrl(start?: string): string {
  const base = `https://t.me/${botUsername}`;
  return start ? `${base}?start=${encodeURIComponent(start)}` : base;
}

export const BOT_HANDLE = `@${botUsername}`;

/** Сайт игрока: лента турниров, сетки, личный кабинет. */
export const APP_URL = import.meta.env.LANDING_APP_URL;

/** Панель организатора: организации, площадки, турниры. */
export const ADMIN_URL = import.meta.env.LANDING_ADMIN_URL;

/**
 * Заявка на право организатора. Если контакт не задан — ведём в бота: там
 * `/new_federation` объяснит, что это платная опция, и к кому обратиться.
 */
export const CONTACT_URL = import.meta.env.LANDING_CONTACT_URL || botUrl();
