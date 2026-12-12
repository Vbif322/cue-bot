/**
 * Каналы, через которые работают с Cue Bot. У инструкции (src/content/guides/<гайд>/)
 * на каждый канал свой файл <канал>.mdx и своя вкладка; канал по умолчанию живёт
 * на /<гайд>/, остальные — на /<гайд>/<канал>/.
 *
 * Новый канал (WhatsApp, WeChat…) = строка здесь + <канал>.mdx в папках гайдов,
 * где он нужен. Вкладка появляется только у гайдов, где есть его файл.
 */
export const CHANNELS = [
  { id: 'web', label: 'Сайт' },
  { id: 'telegram', label: 'Telegram' },
] as const;

export type ChannelId = (typeof CHANNELS)[number]['id'];

/** Канал вкладки по умолчанию: его файл обязателен в каждом гайде. */
export const DEFAULT_CHANNEL: ChannelId = 'web';

export function isChannel(id: string): id is ChannelId {
  return CHANNELS.some((c) => c.id === id);
}

/** Адрес страницы гайда в канале: /igrokam/ или /igrokam/telegram/. */
export function guidePath(guide: string, channel: ChannelId): string {
  return channel === DEFAULT_CHANNEL ? `/${guide}/` : `/${guide}/${channel}/`;
}
