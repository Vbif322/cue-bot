import { cx } from './classes.ts';

/**
 * Вкладки с подчёркиванием. На узком экране лента прокручивается вбок.
 * Управляемый компонент: значение и обработчик задаёт вызывающий.
 */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cx('tabs', className)}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={tab.value === value}
          onClick={() => onChange(tab.value)}
          className="tab"
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Сегментированный переключатель вида («Обзор / Настройки»). В отличие от
 * вкладок — компактная плашка, не привязанная к краю контента.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="group" className={cx('segmented', className)}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          aria-pressed={opt.value === value}
          onClick={() => onChange(opt.value)}
          className="segmented-item"
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
