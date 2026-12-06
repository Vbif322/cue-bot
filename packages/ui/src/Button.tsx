import type { ButtonHTMLAttributes } from 'react';
import { buttonClass, type ButtonSize, type ButtonVariant } from './classes.ts';

export type { ButtonSize, ButtonVariant };

/**
 * Кнопка. Варианты: primary (главное действие), secondary (нейтральная),
 * ghost (тихая, без рамки), danger (мягкая опасная), danger-solid, warning,
 * brand. Пробрасывает нативные props.
 *
 * Для ссылки с видом кнопки используйте `buttonClass()`:
 *   <Link to="/x" className={buttonClass({ variant: 'secondary' })}>…</Link>
 */
export function Button({
  variant = 'primary',
  size = 'md',
  block = false,
  className,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Растянуть на всю ширину. */
  block?: boolean;
}) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, block }, className)}
      {...rest}
    />
  );
}
