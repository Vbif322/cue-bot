import type { ReactNode } from 'react';
import { Logo } from './Logo.tsx';

/**
 * Экран входа: карточка по центру страницы с логотипом. Общая оболочка логина
 * сайта игрока и панели организатора — формы внутри у каждого свои.
 */
export function AuthCard({
  caption,
  children,
}: {
  /** Подпись под логотипом («Панель управления»). */
  caption?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-5">
      <div className="card flex w-full max-w-95 flex-col gap-4.5 rounded-panel p-7">
        <Logo size={30} caption={caption} />
        {children}
      </div>
    </div>
  );
}

/** Заголовок шага формы входа с пояснением. */
export function AuthHeading({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="text-[1.1875rem] leading-snug font-bold text-ink">
        {title}
      </h1>
      {children && (
        <p className="text-[0.8125rem] leading-normal text-ink-muted">
          {children}
        </p>
      )}
    </div>
  );
}
