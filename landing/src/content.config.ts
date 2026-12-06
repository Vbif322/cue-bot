import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * Инструкции (страницы /<slug>/). Новая инструкция = новый .mdx в
 * src/content/guides — страница, оглавление, sitemap и JSON-LD появятся сами.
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
    cta: z.object({ title: z.string(), text: z.string() }).optional(),
  }),
});

export const collections = { guides };
