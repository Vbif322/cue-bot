import type { ReactNode } from 'react';

/** Строка «подпись — значение» для карточек с метаданными. */
export function InfoRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex gap-4">
      <span className="text-sm text-ink-muted w-36 shrink-0">{label}</span>
      <span className="text-sm text-ink">{value}</span>
    </div>
  );
}
