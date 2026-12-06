import type { CSSProperties, ReactNode } from 'react';
import { alertClass, cx, type AlertTone } from './classes.ts';

/**
 * Алерт: ошибка (по умолчанию), предупреждение, успех или подсказка.
 * Ошибки и предупреждения объявляются скринридеру (role="alert").
 */
export function Alert({
  tone = 'danger',
  className,
  children,
}: {
  tone?: AlertTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={alertClass(tone, className)}
    >
      {children}
    </div>
  );
}

/** Тонкий прогресс-бар заполнения (0–100). */
export function ProgressBar({
  percent,
  className,
}: {
  percent: number;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      className={cx('progress', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
    >
      <span style={{ width: `${String(clamped)}%` }} />
    </div>
  );
}

/** Плейсхолдер загрузки с переливом. Размер задаётся классами/стилем. */
export function Skeleton({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return <span aria-hidden="true" className={cx('skeleton', className)} style={style} />;
}

/** Центрированная надпись загрузки. */
export function Loader({ label = 'Загрузка…' }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex items-center justify-center px-6 py-16 text-sm text-ink-faint"
    >
      {label}
    </div>
  );
}

/** Пустое состояние: значок, заголовок, пояснение и необязательное действие. */
export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3.5 px-6 py-16 text-center">
      <div className="flex size-15 items-center justify-center rounded-[1.125rem] border border-line-subtle bg-inset">
        <span className="size-5.5 rounded-full border-2 border-line-strong" />
      </div>
      <div className="text-lg font-bold text-ink">{title}</div>
      {hint && <div className="max-w-80 text-sm text-ink-faint">{hint}</div>}
      {action}
    </div>
  );
}

/** Крупная стат-карточка (значение + подпись). */
export function StatTile({
  value,
  label,
  color,
}: {
  value: ReactNode;
  label: string;
  /** CSS-цвет значения (токен), по умолчанию — основной текст. */
  color?: string;
}) {
  return (
    <div className="card flex flex-col gap-1 p-4">
      <span
        className="text-[1.75rem] leading-none font-bold tabular-nums text-ink"
        style={color ? { color } : undefined}
      >
        {value}
      </span>
      <span className="text-xs text-ink-faint">{label}</span>
    </div>
  );
}
