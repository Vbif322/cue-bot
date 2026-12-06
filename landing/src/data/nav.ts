/** Пункты навигации шапки и подвала. Якоря главной — с «/», чтобы работали с любой страницы. */
export const NAV_LINKS = [
  { href: '/#vozmozhnosti', label: 'Возможности' },
  { href: '/#formaty', label: 'Форматы' },
  { href: '/igrokam/', label: 'Игрокам' },
  { href: '/organizatoram/', label: 'Организаторам' },
  { href: '/#faq', label: 'Вопросы' },
] as const;
