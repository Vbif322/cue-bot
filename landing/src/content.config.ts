import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * Инструкции: src/content/guides/<гайд>/<канал>.mdx. Гайд — папка, канал —
 * вкладка (data/channels.ts): web живёт на /<гайд>/, остальные — на
 * /<гайд>/<канал>/. Страница, вкладки, оглавление, sitemap и JSON-LD появятся
 * сами. h1, navLabel и order берутся из web.mdx гайда.
 */
const guides = defineCollection({
  loader: glob({ pattern: '**/*.mdx', base: './src/content/guides' }),
  schema: z.object({
    /** <title> (без « — Cue Bot», добавится сам). */
    title: z.string(),
    description: z.string().max(200),
    h1: z.string(),
    lead: z.string(),
    /** Подпись в хлебных крошках и навигации. */
    navLabel: z.string(),
    order: z.number(),
    /**
     * Шаги для JSON-LD HowTo. `name` обязан совпадать с текстом заголовка H2
     * в статье — по нему берётся якорь; несовпадение роняет сборку.
     */
    howTo: z.object({
      name: z.string(),
      steps: z.array(z.object({ name: z.string(), text: z.string() })).min(2),
    }),
    /**
     * Полоса в конце. `action` — куда ведёт кнопка: app — сайт, bot — бот,
     * contact — заявка организатора. По умолчанию — по каналу вкладки.
     */
    cta: z
      .object({
        title: z.string(),
        text: z.string(),
        action: z.enum(['app', 'bot', 'contact']).optional(),
      })
      .optional(),
  }),
});

export const collections = { guides };
