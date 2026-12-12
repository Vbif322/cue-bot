// @ts-check
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// Лендинг читает тот же корневой .env, что и сервер (а не landing/.env), чтобы
// адреса сайтов и имя бота задавались в одном месте.
const isBuild = process.argv.includes('build');
const env = loadEnv(
  isBuild ? 'production' : 'development',
  fileURLToPath(new URL('..', import.meta.url)),
  '',
);

// В сборке без адреса лендинга и имени бота в canonical/sitemap/CTA утекли бы
// заглушки — падаем громко. В dev подставляем локальные значения.
const required = ['LANDING_BASE_URL', 'BOT_USERNAME'];
const missing = required.filter((key) => !env[key]?.trim());
if (isBuild && missing.length > 0) {
  throw new Error(
    `Лендинг: не заданы переменные окружения ${missing.join(', ')} (см. .env.example)`,
  );
}

const site = (env.LANDING_BASE_URL?.trim() || 'http://localhost:5175').replace(
  /\/+$/,
  '',
);

/** Значения, которые страницы берут через `import.meta.env` (см. src/config.ts). */
const publicEnv = {
  BOT_USERNAME: env.BOT_USERNAME?.trim() || 'cue_bot',
  APP_URL: (env.PUBLIC_BASE_URL?.trim() || 'http://localhost:5174').replace(
    /\/+$/,
    '',
  ),
  CONTACT_URL: env.LANDING_CONTACT_URL?.trim() || '',
  ADMIN_URL: (env.ADMIN_BASE_URL?.trim() || 'http://localhost:5173').replace(
    /\/+$/,
    '',
  ),
};

export default defineConfig({
  site,
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/404'),
      changefreq: 'weekly',
      lastmod: new Date(),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    define: Object.fromEntries(
      Object.entries(publicEnv).map(([key, value]) => [
        `import.meta.env.LANDING_${key}`,
        JSON.stringify(value),
      ]),
    ),
    resolve: {
      // Общий код бота (команды, форматы, дисциплины) — единый источник правды.
      alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
    },
  },
});
