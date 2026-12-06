/**
 * Фирменный знак Cue Bot — фиолетовый шар «8». Один источник разметки для
 * React (`<Logo>`), Astro (лендинг) и фавиконок (public/favicon.svg — та же
 * картинка с бликом).
 */

export const BRAND_NAME = 'Cue Bot';

/**
 * SVG знака. `uid` — уникальный суффикс id градиента: два логотипа на одной
 * странице (шапка и подвал) не должны делить один id.
 */
export function logoMarkSvg(size = 28, uid = 'a'): string {
  const id = `cue-ball-${uid}`;
  return (
    `<svg viewBox="0 0 64 64" width="${String(size)}" height="${String(size)}" aria-hidden="true" focusable="false">` +
    `<defs><radialGradient id="${id}" cx="38%" cy="34%" r="72%">` +
    `<stop offset="0%" stop-color="#c084fc"/><stop offset="45%" stop-color="#9333ea"/><stop offset="100%" stop-color="#7e22ce"/>` +
    `</radialGradient></defs>` +
    `<circle cx="32" cy="32" r="30" fill="url(#${id})"/>` +
    `<circle cx="32" cy="32" r="13.5" fill="#fff"/>` +
    `<text x="32" y="33" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="700" fill="#7e22ce" text-anchor="middle" dominant-baseline="central">8</text>` +
    `</svg>`
  );
}
