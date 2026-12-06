import { useId } from 'react';
import { BRAND_NAME, logoMarkSvg } from './brand.ts';
import { cx } from './classes.ts';

/** Знак — фиолетовый шар «8». Разметка общая с лендингом (brand.ts). */
export function LogoMark({ size = 28 }: { size?: number }) {
  // useId содержит двоеточия — в id градиента оставляем только буквы и цифры.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <span
      className="inline-flex flex-none"
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: logoMarkSvg(size, uid) }}
    />
  );
}

/** Логотип: знак + название, с необязательной подписью раздела. */
export function Logo({
  size = 28,
  caption,
  className,
}: {
  size?: number;
  /** Подпись под названием («Панель управления»). */
  caption?: string;
  className?: string;
}) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={size} />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-base font-bold tracking-tight text-ink">
          {BRAND_NAME}
        </span>
        {caption && (
          <span className="text-[0.6875rem] text-ink-faint">{caption}</span>
        )}
      </span>
    </span>
  );
}
