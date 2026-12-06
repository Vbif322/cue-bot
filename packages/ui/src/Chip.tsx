import type { ReactNode } from 'react';
import { chipClass, cx } from './classes.ts';

/** Чип-фильтр (переключатель в ленте чипов). */
export function Chip({
  active,
  children,
  onClick,
  className,
}: {
  active: boolean;
  children: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={chipClass(active, className)}
    >
      {children}
    </button>
  );
}

/** Горизонтальная лента чипов: прокручивается вбок, скроллбар скрыт. */
export function ChipRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cx('chip-row', className)}>{children}</div>;
}
