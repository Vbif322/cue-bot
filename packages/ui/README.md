# Cue DS — дизайн-система Cue Bot (`@cue-bot/ui`)

Единый визуальный язык трёх сайтов: лендинга (`landing/`, Astro), сайта игрока
(`app/`, React) и панели организатора (`admin/`, React). Кнопка, карточка, поле
и цвета берутся отсюда — на сайтах своих цветов и «самодельных» компонентов нет.

Посмотреть всё сразу: `npm run dev:ui` — витрина на <http://localhost:5176>
(токены и компоненты в светлой и тёмной теме, исходник — `showcase/main.tsx`).

## Характер

- **Сукно и шар.** Главный акцент (`primary`) — зелёный бильярдного сукна:
  главное действие, ссылки, активные пункты. Второй акцент (`brand`) —
  фиолетовый шар «8» из логотипа; используется редко.
- **Мягкая форма.** Скруглённые углы (10 / 12 / 16 / 20 px), тонкие линии
  вместо теней, плотная, но спокойная типографика на системном шрифте.
- **Две темы + бумага.** Светлая и тёмная равноправны; тема следует за Telegram
  внутри Mini App и за системой в браузере. Лендинг живёт в третьей теме
  `paper` — тёплая «бумага турнирного протокола» на основе светлой.
- **Сукно.** Токены `felt`, `on-felt`, `on-felt-muted`, `on-felt-faint`,
  `felt-accent` — плоская зелёная поверхность с текстом «мелом», одинаковая
  во всех темах. Для крупных плоскостей, не для мелких акцентов (для них — `primary`).

## Из чего состоит

| Слой                | Где                                    | Что это                                                       |
| ------------------- | -------------------------------------- | ------------------------------------------------------------- |
| Токены              | `src/styles/tokens.css`                | Цвета, радиусы, тени, шрифт; светлая, тёмная и `paper` (лендинг) |
| База                | `src/styles/base.css`                  | Фон страницы, кольцо фокуса, курсор кнопок                    |
| Классы компонентов  | `src/styles/components.css`            | `btn`, `field`, `card`, `badge`, `alert`, `chip`, `tabs`…     |
| Рецепты классов     | `src/classes.ts`                       | `buttonClass()`, `badgeClass()`… — без React, для Astro и `<a>` |
| React-компоненты    | `src/*.tsx`                            | `Button`, `Modal`, `Card`, `Tabs`, `Avatar`, `Logo`…          |
| Тема                | `src/theme.ts`                         | `useThemeSync()` — ставит `data-theme` на `<html>`            |
| Бренд               | `src/brand.ts`                         | Знак-шар (одна разметка для React и Astro)                    |

Классы — контракт системы: React-компонент `Button` и Astro-компонент лендинга
выставляют одни и те же `btn btn-primary`, поэтому выглядят одинаково.

## Подключение

```css
/* index.css сайта */
@import 'tailwindcss';
@import '@cue-bot/ui/styles.css';
```

```tsx
import { Button, Card, useThemeSync } from '@cue-bot/ui'; // React
```

```astro
---
import { buttonClass } from '@cue-bot/ui/classes'; // Astro: без React
import { logoMarkSvg } from '@cue-bot/ui/brand';
---
```

React-сайт один раз вызывает `useThemeSync()` в корне и держит в `index.html`
pre-paint скрипт (копия логики `resolveTheme()`), чтобы страница не мигала.
Лендинг фиксирует тему разметкой: `<html data-theme="paper">`.

## Токены

Имя одно и в классе Tailwind, и в CSS-переменной: `bg-surface-2` ↔
`var(--color-surface-2)`. Стандартная палитра Tailwind отключена — `bg-gray-100`
или `text-blue-600` не существуют.

| Группа       | Токены                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------- |
| Поверхности  | `canvas` (страница), `surface-1` (сайдбар, шапка), `surface-2` (карточки), `surface-3` (ховер), `inset`, `field`, `overlay`, `scrim` |
| Текст        | `ink`, `ink-2`, `ink-muted`, `ink-faint`, `ink-disabled`                                 |
| Линии        | `line-subtle`, `line`, `line-strong`                                                     |
| Primary      | `primary`, `primary-hover`, `on-primary`, `primary-fg` (текст), `primary-subtle`, `primary-border`, `primary-wash`, `primary-deep`, `ring` |
| Brand        | `brand`, `brand-hover`, `on-brand`, `brand-fg`, `brand-subtle`                           |
| Состояния    | `danger`, `danger-hover`, `on-danger`, `warning`, `warning-hover`, `on-warning`          |
| Тоны         | `tone-{neutral,muted,success,warning,info,accent,danger}-{bg,fg}` — бейджи и алерты      |
| Радиусы      | `rounded-field` (10), `rounded-btn` (12), `rounded-card` (16), `rounded-panel` (20)      |
| Тени         | `shadow-card`, `shadow-pop`, `shadow-modal`, `shadow-glow`                               |

Текст на цветной заливке — всегда парный `on-*` (`bg-primary text-on-primary`):
в тёмной теме зелёный светлее, и белый текст на нём не читается.

## Компоненты

| Компонент                                   | Назначение                                                        |
| ------------------------------------------- | ----------------------------------------------------------------- |
| `Button`                                    | `variant`: primary · secondary · ghost · danger · danger-solid · warning · brand; `size`: xs · sm · md · lg; `block` |
| `Input`, `Select`, `Textarea`, `FormField`  | Поля ввода и поле с подписью/подсказкой/ошибкой                   |
| `Modal`                                     | Диалог с шапкой; `dismissible={false}` для форм                   |
| `Card`                                      | Поверхность контента; `interactive` — кликабельная                |
| `Badge`, `*StatusBadge`                     | Статус-пилюли; статусы турнира/матча/участника с русскими подписями |
| `Alert`                                     | Ошибка, предупреждение, успех, подсказка                          |
| `Chip`, `ChipRow`                           | Фильтры-переключатели                                             |
| `Tabs`, `Segmented`                         | Вкладки раздела и переключатель вида                              |
| `PageHeader`                                | Заголовок страницы кабинета с действиями                          |
| `Avatar`, `ProgressBar`, `StatTile`         | Инициалы с градиентом, заполнение, крупная цифра                  |
| `EmptyState`, `Loader`, `Skeleton`          | Пусто, загрузка, плейсхолдер                                      |
| `Logo`, `LogoMark`, `AuthCard`, `AuthHeading` | Знак и оболочка страницы входа                                  |
| `InfoRow`, `Chevron`                        | Строка «подпись — значение», шеврон сворачивания                  |

Классы без React-обёртки: `link` (+ `link-danger`, `link-muted`), `well`,
`nav-item`, `data-table`, `icon-btn`, `eyebrow`, `label-caps`, `page-title`,
`kbd`, `scroll-thin`, `scroll-none`, `pulse`.

## Правила

1. **Цвет — только токен.** Ни hex, ни `rgb()`, ни классов палитры Tailwind в
   коде сайтов. Нужен новый цвет — добавьте семантический токен в
   `tokens.css` сразу для обеих тем.
2. **Сначала компонент, потом классы.** Кнопка — это `<Button>` (или
   `buttonClass()` для ссылки), а не набор утилит. Утилитами Tailwind задаётся
   раскладка: отступы, сетка, ширина.
3. **Повторилось дважды — в пакет.** Элемент, нужный второму сайту, переезжает
   сюда и появляется на витрине (`showcase/main.tsx`).
4. **Пакет ничего не знает о продукте.** Никаких запросов к API, роутера и
   бизнес-логики — только отображение. Исключение — словари статусов в
   `StatusBadge.tsx`, которые дублируют enum'ы БД.
5. **Обе темы.** Любой новый экран проверяется в светлой и тёмной теме.

`npm run lint:design` (входит в `npm run lint` и CI) падает на цвете мимо
токенов. Осознанное исключение помечается в строке: `// ds-allow: причина`.
