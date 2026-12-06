/**
 * Production migration runner: replays the committed SQL in `drizzle/` against
 * DATABASE_URL. Used by the deploy (see deploy/remote.sh) instead of
 * `drizzle-kit migrate`, so the server needs only runtime dependencies.
 *
 * Uses the same journal table as drizzle-kit (`drizzle.__drizzle_migrations`), so
 * the two are interchangeable. Never generates migrations — that stays in dev
 * (`npm run db:generate`).
 *
 * Run: node --env-file=.env build/db/migrate.js
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL не задан');
  process.exit(1);
}

// build/db/migrate.js -> <release>/drizzle (and src/db/migrate.ts -> <repo>/drizzle).
const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../drizzle',
);

const pool = new Pool({ connectionString: url, max: 1 });
try {
  const db = drizzle(pool);
  // The migrations create tables in `prod` but not the schema itself (see prodSchema).
  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS "prod"`);
  await migrate(db, { migrationsFolder });
  console.log(`Миграции применены (${migrationsFolder})`);
} finally {
  await pool.end();
}
