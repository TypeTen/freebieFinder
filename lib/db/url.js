/**
 * Finds the Postgres connection string for the shared *.23.zone app-data database.
 * Neon's Vercel integration sets DATABASE_URL and POSTGRES_URL (pooled) plus
 * *_UNPOOLED / *_NON_POOLING direct variants; the pooled one is preferred.
 */
const POOLED = ['DATABASE_URL', 'POSTGRES_URL'];
const DIRECT = ['DATABASE_URL_UNPOOLED', 'POSTGRES_URL_NON_POOLING'];

function first(names) {
  for (const name of names) {
    if (process.env[name]) return process.env[name];
  }
  return undefined;
}

/** For the app and for migrations: pooled connection preferred. */
export function pooledDatabaseUrl() {
  return first(POOLED) ?? first(DIRECT);
}

/** Lists database-looking env var NAMES that are present (never values), to debug host setup. */
export function missingDatabaseUrlError() {
  const seen = Object.keys(process.env)
    .filter((k) => /DATABASE|POSTGRES|^PG|NEON/i.test(k))
    .sort();
  return new Error(
    `No database connection string found. Expected one of: ${[...POOLED, ...DIRECT].join(', ')}. ` +
      (seen.length ? `Database-related variables present: ${seen.join(', ')}.` : 'No database-related variables are set.'),
  );
}
