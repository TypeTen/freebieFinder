import { getJSON } from './http.js';

// Anonymous use allows one request per 5 minutes, so never fetch more often than that.
export const meta = { id: 'twitch', name: 'Twitch Drops', minIntervalMs: 5 * 60_000 };

/**
 * Twitch has no public, unauthenticated drops API, so this uses the community
 * mirror at dropsalerts.com (docs: https://dropsalerts.com/docs).
 * Without a key it allows one request per 5 minutes *per IP*, and Vercel functions
 * share outgoing IPs with other sites, so set DROPSALERTS_API_KEY (free) in production.
 * Campaigns are grouped per game.
 */
export async function fetchItems({ dropsAlertsKey } = {}) {
  const res = await getJSON('https://dropsalerts.com/api/twitch/drops', {
    timeout: 30000,
    headers: dropsAlertsKey ? { 'X-API-Key': dropsAlertsKey } : {},
  });
  const data = Array.isArray(res) ? res : res?.games;
  if (!Array.isArray(data)) throw new Error('Unexpected response format');
  const now = Date.now();
  const items = [];

  for (const game of data) {
    const campaigns = (game.rewards ?? []).filter(
      (c) => c.status === 'ACTIVE' && Date.parse(c.endAt) > now,
    );
    if (!campaigns.length) continue;

    const rewards = new Map();
    let restricted = false;
    let linkUrl = null;
    for (const c of campaigns) {
      if (c.allow?.isEnabled && c.allow?.channels?.length) restricted = true;
      linkUrl ??= c.accountLinkURL || null;
      for (const drop of c.timeBasedDrops ?? []) {
        for (const edge of drop.benefitEdges ?? []) {
          const b = edge.benefit;
          if (!b?.name || rewards.has(b.name)) continue;
          rewards.set(b.name, {
            name: b.name,
            image: b.imageAssetURL || null,
            minutes: drop.requiredMinutesWatched || 0,
            subs: drop.requiredSubs || 0,
          });
        }
      }
    }

    const slug = campaigns[0].game?.slug;
    const startsAt = campaigns.map((c) => c.startAt).sort()[0] ?? null;
    const endsAt = campaigns.map((c) => c.endAt).sort().at(-1) ?? null;

    items.push({
      id: `twitch:${game.gameId}`,
      source: 'twitch',
      store: 'Twitch',
      kind: 'drop',
      status: Date.parse(startsAt) > now ? 'upcoming' : 'active',
      title: game.gameDisplayName,
      description: campaigns[0].description || null,
      image: game.gameBoxArtURL?.replace(/-\d+x\d+\.(jpg|png)$/, '-285x380.$1') ?? null,
      url: slug
        ? `https://www.twitch.tv/directory/category/${slug}?filter=drops`
        : 'https://www.twitch.tv/drops/campaigns',
      linkUrl,
      worth: null,
      startsAt,
      endsAt,
      rewards: [...rewards.values()].sort((a, b) => a.minutes - b.minutes),
      campaigns: campaigns.length,
      restricted,
      publisher: campaigns[0].owner?.name ?? null,
    });
  }
  return items;
}
