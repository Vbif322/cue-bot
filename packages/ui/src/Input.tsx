import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { cx, fieldClass } from './classes.ts';

/** Текстовый инпут. Пробрасывает нативные props. */
export function Input({
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={fieldClass(className)} {...rest} />;
}

/** Select с той же рамкой/фокусом, что и Input. */
export function Select({
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={fieldClass(className)} {...rest} />;
}

/** Многострочное поле. */
export function Textarea({
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={fieldClass(className)} {...rest} />;
}

/**
 * Поле формы: подпись + контрол (+ подсказка/ошибка). Контрол лежит внутри
 * `<label>`, поэтому подпись связана с ним без id/htmlFor.
 */
export function FormField({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="field-label">{label}</span>
      {children}
      {error ? (
        <span className="field-hint block text-tone-danger-fg">{error}</span>
      ) : (
        hint && <span className="field-hint block">{hint}</span>
      )}
    </label>
  );
}
