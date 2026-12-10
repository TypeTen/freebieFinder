import { getJSON } from './http.js';

export const meta = { id: 'gamerpower', name: 'GamerPower (IndieGala, itch.io, Prime, Stove, …)' };

// Store names GamerPower puts in brackets in its titles, e.g. "Foo (IndieGala) Giveaway".
const TITLE_STORES = {
  steam: 'Steam',
  'epic games': 'Epic Games',
  gog: 'GOG',
  'itch.io': 'itch.io',
  indiegala: 'IndieGala',
  stove: 'Stove',
  'prime gaming': 'Prime Gaming',
  'amazon prime': 'Prime Gaming',
  'amazon luna': 'Prime Gaming',
  ubisoft: 'Ubisoft',
  'ubisoft connect': 'Ubisoft',
  'battle.net': 'Battle.net',
  'ea app': 'EA',
  origin: 'EA',
  rift: 'Meta Quest',
  'meta quest': 'Meta Quest',
  'humble bundle': 'Humble',
  fanatical: 'Fanatical',
  'microsoft store': 'Microsoft Store',
  xbox: 'Xbox',
  playstation: 'PlayStation',
  'nintendo switch': 'Nintendo',
  mobile: 'Mobile',
};

const PLATFORM_STORES = [
  ['Steam', 'Steam'],
  ['Epic Games Store', 'Epic Games'],
  ['GOG', 'GOG'],
  ['Itch.io', 'itch.io'],
  ['Ubisoft', 'Ubisoft'],
  ['Battle.net', 'Battle.net'],
  ['Origin', 'EA'],
  ['VR', 'VR'],
];

function storeFor(g) {
  for (const m of g.title.matchAll(/\(([^)]+)\)/g)) {
    const s = TITLE_STORES[m[1].trim().toLowerCase()];
    if (s) return s;
  }
  const platforms = g.platforms.split(',').map((s) => s.trim());
  for (const [p, s] of PLATFORM_STORES) if (platforms.includes(p)) return s;
  if (platforms.includes('DRM-Free')) return 'DRM-Free';
  if (platforms.every((p) => ['Android', 'iOS'].includes(p))) return 'Mobile';
  if (!platforms.includes('PC')) return 'Console';
  return 'Other PC';
}

/** "Foo (Steam) Key Giveaway" -> "Foo"; the store is shown separately. */
function cleanTitle(t) {
  return t
    .replace(/\s+(Key\s+)?Giveaway$/i, '')
    .replace(/\s*\(([^)]+)\)/g, (m, inner) => (TITLE_STORES[inner.trim().toLowerCase()] ? '' : m))
    .trim();
}

const KIND = { Game: 'game', DLC: 'loot', 'Early Access': 'beta' };

function parseDate(s) {
  if (!s || s === 'N/A') return null;
  const t = Date.parse(s.replace(' ', 'T') + 'Z');
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export async function fetchItems() {
  const data = await getJSON('https://www.gamerpower.com/api/giveaways');
  if (!Array.isArray(data)) return [];
  const now = Date.now();

  return data
    .filter((g) => g.status === 'Active' && KIND[g.type] && !/gamerpower/i.test(g.title))
    .map((g) => ({
      id: `gamerpower:${g.id}`,
      source: 'gamerpower',
      store: storeFor(g),
      kind: KIND[g.type],
      status: 'active',
      title: cleanTitle(g.title),
      description: g.description,
      instructions: g.instructions,
      image: g.image || g.thumbnail,
      url: g.open_giveaway_url,
      infoUrl: g.gamerpower_url,
      worth: g.worth && g.worth !== 'N/A' ? g.worth : null,
      platforms: g.platforms,
      startsAt: parseDate(g.published_date),
      endsAt: parseDate(g.end_date),
    }))
    .filter((i) => !i.endsAt || Date.parse(i.endsAt) > now);
}
