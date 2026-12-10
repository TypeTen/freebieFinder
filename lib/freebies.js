import * as epic from './sources/epic.js';
import * as steam from './sources/steam.js';
import * as gog from './sources/gog.js';
import * as gamerpower from './sources/gamerpower.js';
import * as twitch from './sources/twitch.js';

const SOURCES = [epic, steam, gog, gamerpower, twitch];
// Stores' own feeds win over the GamerPower aggregator when both list the same item.
const DIRECT = new Set(['epic', 'steam', 'gog']);

export function getConfig(env = process.env) {
  return {
    country: (env.COUNTRY || 'GB').toUpperCase(),
    currency: (env.CURRENCY || 'GBP').toUpperCase(),
    cacheMinutes: Number(env.CACHE_MINUTES) || 15,
    dropsAlertsKey: env.DROPSALERTS_API_KEY || null,
  };
}

/*
 * Per-instance memory cache. Vercel reuses warm function instances, so this
 * avoids re-fetching every source on each cache miss at the CDN, and lets a
 * failing source fall back to its last good result.
 */
const cache = new Map(); // source id -> { items, fetchedAt, error, stale, pending }

async function loadSource(src, config) {
  const id = src.meta.id;
  const entry = cache.get(id);
  if (entry?.pending) return entry.pending;
  const age = entry ? Date.now() - entry.fetchedAt : Infinity;
  const maxAge = Math.max(config.cacheMinutes * 60_000, src.meta.minIntervalMs ?? 0);
  if (entry && !entry.error && age < maxAge) return entry;
  // After a failure, wait a few minutes before trying that source again.
  if (entry?.error && age < 5 * 60_000) return entry;

  const pending = (async () => {
    try {
      const result = { items: await src.fetchItems(config), fetchedAt: Date.now(), error: null };
      cache.set(id, result);
      return result;
    } catch (err) {
      const result = {
        items: entry?.items ?? [],
        fetchedAt: Date.now(),
        error: err.name === 'TimeoutError' ? 'Timed out' : err.message,
        stale: Boolean(entry?.items?.length),
      };
      cache.set(id, result);
      console.warn(`[${id}] ${result.error}`);
      return result;
    }
  })();
  cache.set(id, { ...entry, pending });
  return pending;
}

const norm = (t) =>
  t
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(giveaway|key|free|steam|gog|epic games?)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '');

function dedupe(items) {
  const directKeys = new Map();
  for (const i of items) if (DIRECT.has(i.source)) directKeys.set(`${i.store}|${norm(i.title)}`, i);
  return items.filter((i) => {
    if (DIRECT.has(i.source)) return true;
    const match = directKeys.get(`${i.store}|${norm(i.title)}`);
    if (!match) return true;
    match.worth ??= i.worth;
    match.endsAt ??= i.endsAt;
    match.instructions ??= i.instructions;
    return false;
  });
}

export async function getFreebies(config = getConfig()) {
  const results = await Promise.all(SOURCES.map((s) => loadSource(s, config)));
  const sources = SOURCES.map((s, idx) => ({
    id: s.meta.id,
    name: s.meta.name,
    ok: !results[idx].error,
    error: results[idx].error,
    stale: results[idx].stale ?? false,
    count: results[idx].items.length,
    fetchedAt: new Date(results[idx].fetchedAt).toISOString(),
  }));
  const items = dedupe(results.flatMap((r) => r.items.map((i) => ({ ...i }))));
  return { generatedAt: new Date().toISOString(), country: config.country, sources, items };
}
