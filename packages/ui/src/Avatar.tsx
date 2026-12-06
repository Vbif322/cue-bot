import { cx } from './classes.ts';

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg,#3b82f6,#8b5cf6)',
  'linear-gradient(135deg,#f59e0b,#ef4444)',
  'linear-gradient(135deg,#10b981,#3b82f6)',
  'linear-gradient(135deg,#8b5cf6,#ec4899)',
  'linear-gradient(135deg,#06b6d4,#6366f1)',
  'linear-gradient(135deg,#f43f5e,#f59e0b)',
] as const;

/** Градиент «это вы» — цвета бренда: сукно → шар. */
const YOU_GRADIENT = 'linear-gradient(135deg,#10b981,#9333ea)';

/** Детерминированный градиент по id/строке (стабильная раскраска аватаров). */
export function gradientFor(key: string | null | undefined): string {
  const s = key ?? '';
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) | 0;
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length]!;
}

export interface PersonName {
  name?: string | null;
  surname?: string | null;
  username?: string | null;
}

/** Инициалы: имя+фамилия → первые буквы username → «?». */
export function initials(p: PersonName | null | undefined): string {
  if (!p) return '?';
  if (p.name) {
    const first = p.name.trim()[0] ?? '';
    const second =
      p.surname?.trim()[0] ?? p.name.trim().split(/\s+/)[1]?.[0] ?? '';
    return (first + second).toUpperCase() || '?';
  }
  if (p.username) return p.username.slice(0, 2).toUpperCase();
  return '?';
}

/** Круглый аватар-инициалы с детерминированным градиентом. */
export function Avatar({
  person,
  gradientKey,
  label,
  size = 32,
  you = false,
  className,
}: {
  person?: PersonName | null;
  /** Ключ раскраски (обычно id пользователя); по умолчанию — сами инициалы. */
  gradientKey?: string | null;
  /** Готовый текст вместо инициалов. */
  label?: string;
  size?: number;
  /** Текущий пользователь — фирменный градиент. */
  you?: boolean;
  className?: string;
}) {
  const text = label ?? initials(person);
  return (
    <span
      className={cx('avatar', className)}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.36),
        background: you ? YOU_GRADIENT : gradientFor(gradientKey ?? text),
      }}
    >
      {text}
    </span>
  );
}
