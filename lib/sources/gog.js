import { getJSON, formatMoney } from './http.js';

export const meta = { id: 'gog', name: 'GOG' };

/**
 * GOG's catalogue sorted by discount: anything with a non-zero base price and a
 * final price of zero is a limited-time free offer. (GOG's homepage giveaways
 * are picked up via GamerPower.)
 */
export async function fetchItems({ country, currency }) {
  const url =
    `https://catalog.gog.com/v1/catalog?limit=48&discounted=eq:true&order=desc:discount` +
    `&productType=in:game,pack,dlc&countryCode=${country}&currencyCode=${currency}&locale=en-US`;
  const data = await getJSON(url);
  const items = [];

  for (const p of data?.products ?? []) {
    const final = Number(p.price?.finalMoney?.amount);
    const base = Number(p.price?.baseMoney?.amount);
    if (!(final === 0 && base > 0)) continue;
    items.push({
      id: `gog:${p.id}`,
      source: 'gog',
      store: 'GOG',
      kind: p.productType === 'dlc' ? 'loot' : 'game',
      status: 'active',
      title: p.title,
      description: p.genres?.map((g) => g.name).join(', ') || null,
      image: p.coverHorizontal ?? null,
      url: p.storeLink,
      worth: formatMoney(base, p.price.baseMoney.currency),
      startsAt: null,
      endsAt: null,
    });
  }
  return items;
}
