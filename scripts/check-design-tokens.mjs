#!/usr/bin/env node
/**
 * Страж дизайн-системы (Cue DS): в коде сайтов цвет берётся только из токенов
 * packages/ui/src/styles/tokens.css. Скрипт падает, если находит:
 *   - класс стандартной палитры Tailwind (`bg-gray-100`, `text-blue-600`) —
 *     палитра отключена, такой класс молча не даст никакого цвета;
 *   - цвет литералом (`#1f2937`, `rgb(…)`, `hsl(…)`) вместо `var(--color-…)`;
 *   - переменную старой темы (`var(--surface-2)`, `var(--text-muted)`).
 *
 * Осознанное исключение помечается в той же строке: `ds-allow: причина`.
 * Запуск: `npm run lint:design` (входит в `npm run lint`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Где ищем: исходники трёх сайтов и самого пакета. */
const SCAN_DIRS = ['admin/src', 'app/src', 'landing/src', 'packages/ui/src'];
const EXTENSIONS = new Set(['.ts', '.tsx', '.astro', '.mdx', '.css']);

/** Источники правды: здесь литералы цветов и должны жить. */
const ALLOWED_FILES = new Set([
  'packages/ui/src/styles/tokens.css', // сами токены
  'packages/ui/src/brand.ts', // логотип (цвета шара зашиты в SVG)
  'packages/ui/src/Avatar.tsx', // градиенты аватаров
]);

const PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const PROPS =
  'bg|text|border|ring|divide|outline|decoration|fill|stroke|from|via|to|shadow|accent|caret|placeholder';

const RULES = [
  {
    name: 'класс палитры Tailwind',
    re: new RegExp(`(?<![\\w-])(?:[\\w\\[\\]=&>-]+:)*(?:${PROPS})-(?:${PALETTE})-\\d{2,3}(?:/\\d+)?(?![\\w-])`, 'g'),
    hint: 'возьмите семантический токен: bg-surface-2, text-ink-muted, border-line, bg-primary…',
  },
  {
    name: 'цвет литералом',
    re: /(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|\b(?:rgba?|hsla?|oklch)\(\s*\d/g,
    hint: 'используйте var(--color-…) или добавьте токен в packages/ui/src/styles/tokens.css',
  },
  {
    name: 'переменная старой темы',
    re: /var\(--(?:surface|text|border|accent|scrim)\b[\w-]*/g,
    hint: 'имена токенов теперь var(--color-…): см. packages/ui/README.md',
  },
];

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      yield* walk(full);
    } else if (EXTENSIONS.has(path.extname(entry.name))) {
      yield full;
    }
  }
}

const problems = [];
for (const dir of SCAN_DIRS) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) continue;
  for (const file of walk(abs)) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (ALLOWED_FILES.has(rel)) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (line.includes('ds-allow')) return;
      for (const rule of RULES) {
        for (const match of line.matchAll(rule.re)) {
          problems.push({ rel, line: i + 1, rule, text: match[0] });
        }
      }
    });
  }
}

if (problems.length === 0) {
  console.log('Cue DS: цвета только из токенов — ок.');
  process.exit(0);
}

console.error(`Cue DS: найдено нарушений — ${String(problems.length)}\n`);
for (const p of problems) {
  console.error(`  ${p.rel}:${String(p.line)}  ${p.rule.name}: ${p.text}`);
}
const hints = new Set(problems.map((p) => `  • ${p.rule.name}: ${p.rule.hint}`));
console.error(`\nКак исправить:\n${[...hints].join('\n')}`);
console.error('  • осознанное исключение — комментарий `ds-allow: причина` в той же строке');
process.exit(1);
