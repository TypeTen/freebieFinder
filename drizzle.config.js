import { defineConfig } from 'drizzle-kit';
import { missingDatabaseUrlError, pooledDatabaseUrl } from './lib/db/url.js';

// Local dev reads .env.local; on Vercel the Neon integration provides the env vars.
try {
  process.loadEnvFile('.env.local');
} catch {
  // no .env.local: rely on the environment
}

// The shared *.23.zone app-data database, reached through its pooled DATABASE_URL
// (the same connection the app uses).
const url = pooledDatabaseUrl() ?? '';
// `generate` only diffs the schema files; every other command talks to the database.
if (!url && !process.argv.includes('generate')) throw missingDatabaseUrlError();

export default defineConfig({
  dialect: 'postgresql',
  schema: './lib/db/schema.js',
  out: './lib/db/migrations',
  dbCredentials: { url },
  // The database is shared with other *.23.zone apps. Only ever look at, diff or
  // change the `freebies` schema, and keep drizzle's bookkeeping table in it too
  // (the default `drizzle.__drizzle_migrations` would be shared with other apps).
  schemaFilter: ['freebies'],
  migrations: { schema: 'freebies', table: '__drizzle_migrations' },
  strict: true,
});
