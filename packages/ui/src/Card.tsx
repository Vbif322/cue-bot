import type { HTMLAttributes } from 'react';
import { cardClass } from './classes.ts';

/**
 * Карточка — базовая поверхность контента. Отступы задаются утилитами
 * (`className="p-5"`): у карточки-таблицы их нет, у карточки-формы есть.
 */
export function Card({
  interactive = false,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  /** Ховер для кликабельной карточки. */
  interactive?: boolean;
}) {
  return <div className={cardClass({ interactive }, className)} {...rest} />;
}
