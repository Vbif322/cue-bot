import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { cx } from './classes.ts';

/**
 * Модалка: затемнение + панель со стандартной шапкой (заголовок, подзаголовок,
 * слот справа, кнопка закрытия). По умолчанию закрывается по Esc и по клику в
 * затемнение; для форм с вводом это отключается (`dismissible={false}`) — тогда
 * закрывает только кнопка. Тело передаётся через children — отступы задаёт
 * вызывающий.
 *
 * Без `title` шапка не рисуется: её рендерит вызывающий внутри children.
 */
export function Modal({
  title,
  subtitle,
  rightSlot,
  onClose,
  children,
  maxWidth = 448,
  dismissible = true,
  className,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Слот слева от кнопки закрытия (например, статус-бейдж). */
  rightSlot?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Максимальная ширина панели, px. */
  maxWidth?: number;
  /** false — для форм: Esc и клик мимо не должны терять введённое. */
  dismissible?: boolean;
  className?: string;
}) {
  useEffect(() => {
    if (!dismissible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, dismissible]);

  return (
    <div
      className="modal-scrim"
      onClick={dismissible ? onClose : undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={cx('modal-panel', className)}
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        {title !== undefined && (
          <div className="modal-header">
            <div className="flex min-w-0 flex-col gap-0.5">
              <h3 className="modal-title">{title}</h3>
              {subtitle && <div className="modal-subtitle">{subtitle}</div>}
            </div>
            <div className="ml-auto flex items-center gap-2.5">
              {rightSlot}
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="icon-btn"
              >
                ✕
              </button>
            </div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
