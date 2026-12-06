/**
 * Рецепты классов Cue DS — без React, чтобы их могли использовать и
 * React-компоненты пакета, и Astro-компоненты лендинга, и любой `<a>`/`<Link>`,
 * которому нужен вид кнопки. Сами стили — в styles/components.css.
 */

/** Склеивает классы, пропуская пустые значения. */
export function cx(
  ...parts: (string | false | null | undefined)[]
): string {
  return parts.filter(Boolean).join(' ');
}

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'danger-solid'
  | 'warning'
  | 'brand';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonStyle {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Растянуть на всю ширину контейнера. */
  block?: boolean;
}

/** Классы кнопки. Подходит для `<button>`, `<a>`, `<Link>`. */
export function buttonClass(
  { variant = 'primary', size = 'md', block = false }: ButtonStyle = {},
  className?: string,
): string {
  return cx(
    'btn',
    `btn-${variant}`,
    size !== 'md' && `btn-${size}`,
    block && 'btn-block',
    className,
  );
}

export type Tone =
  | 'neutral'
  | 'muted'
  | 'success'
  | 'warning'
  | 'info'
  | 'accent'
  | 'danger'
  | 'primary';

/** Классы статус-пилюли. */
export function badgeClass(tone: Tone = 'neutral', className?: string): string {
  return cx('badge', tone !== 'neutral' && `badge-${tone}`, className);
}

export type AlertTone = 'danger' | 'warning' | 'success' | 'info' | 'neutral';

/** Классы алерта (ошибка, предупреждение, подсказка). */
export function alertClass(tone: AlertTone = 'danger', className?: string): string {
  return cx('alert', tone !== 'neutral' && `alert-${tone}`, className);
}

/** Классы карточки. `interactive` — ховер для кликабельной карточки. */
export function cardClass(
  { interactive = false }: { interactive?: boolean } = {},
  className?: string,
): string {
  return cx('card', interactive && 'card-interactive', className);
}

/** Классы чип-фильтра. */
export function chipClass(active: boolean, className?: string): string {
  return cx('chip', active && 'chip-active', className);
}

/** Классы поля ввода. */
export function fieldClass(className?: string): string {
  return cx('field', className);
}
