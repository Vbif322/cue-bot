// Рендер превью для соцсетей: landing/scripts/og.html → landing/public/og.png (1200×630).
// Запуск из корня репозитория: node landing/scripts/render-og.mjs
// (нужен Chromium для Playwright: npx playwright install chromium).
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const template = new URL('./og.html', import.meta.url);
const output = fileURLToPath(new URL('../public/og.png', import.meta.url));

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
  });
  await page.goto(template.href);
  await page.screenshot({ path: output });
  console.log(`OG-картинка сохранена: ${output}`);
} finally {
  await browser.close();
}
