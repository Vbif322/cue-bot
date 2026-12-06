import type { ReactNode } from 'react';
import { badgeClass, type Tone } from './classes.ts';

export type BadgeTone = Tone;

/** Статус-пилюля. Базовый примитив для всех бейджей статусов. */
export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return <span className={badgeClass(tone, className)}>{children}</span>;
}
