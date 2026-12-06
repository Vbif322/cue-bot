import type { ReactNode } from 'react';
import { cx } from './classes.ts';

/** Шапка страницы кабинета: заголовок, пояснение и действия справа. */
export function PageHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cx(
        'mb-6 flex flex-wrap items-center justify-between gap-3',
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="page-title">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
