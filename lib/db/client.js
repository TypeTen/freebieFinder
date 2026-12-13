import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.js';
import { missingDatabaseUrlError, pooledDatabaseUrl } from './url.js';

// Cached on globalThis so dev hot-reloads and warm serverless instances reuse one pool.
const cache = globalThis;

/**
 * Plain Postgres driver against Neon's pooled URL. `prepare: false` keeps it
 * compatible with PgBouncer-style poolers.
 */
export function getDb() {
  if (cache.__freebiesDb) return cache.__freebiesDb;
  const url = pooledDatabaseUrl();
  if (!url) throw missingDatabaseUrlError();
  const sql = postgres(url, { prepare: false, max: 3 });
  cache.__freebiesDb = drizzle(sql, { schema });
  return cache.__freebiesDb;
}
