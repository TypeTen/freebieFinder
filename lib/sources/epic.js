import { getJSON, formatMoney } from './http.js';

export const meta = { id: 'epic', name: 'Epic Games Store' };

const FREE_PAGE = 'https://store.epicgames.com/en-US/free-games';

function pickImage(images = []) {
  const order = ['OfferImageWide', 'DieselStoreFrontWide', 'featuredMedia', 'Thumbnail', 'OfferImageTall'];
  for (const type of order) {
    const img = images.find((i) => i.type === type);
    if (img?.url) return img.url;
  }
  return images[0]?.url ?? null;
}

function slugFor(el) {
  return (
    el.offerMappings?.find((m) => m.pageSlug)?.pageSlug ||
    el.catalogNs?.mappings?.find((m) => m.pageSlug)?.pageSlug ||
    (el.productSlug && el.productSlug !== '[]' ? el.productSlug.replace(/\/home$/, '') : null)
  );
}

/** First promotional window that makes the item fully free (discountPercentage 0 => pay 0%). */
function freeWindow(groups = []) {
  for (const g of groups) {
    for (const offer of g.promotionalOffers ?? []) {
      if (offer.discountSetting?.discountPercentage === 0) return offer;
    }
  }
  return null;
}

export async function fetchItems({ country }) {
  const url = `https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=${country}&allowCountries=${country}`;
  const data = await getJSON(url);
  const elements = data?.data?.Catalog?.searchStore?.elements ?? [];
  const now = Date.now();
  const items = [];

  for (const el of elements) {
    const current = freeWindow(el.promotions?.promotionalOffers);
    const upcoming = freeWindow(el.promotions?.upcomingPromotionalOffers);
    const win = current ?? upcoming;
    if (!win) continue;
    if (win.endDate && Date.parse(win.endDate) < now) continue;

    const status = current && Date.parse(current.startDate) <= now ? 'active' : 'upcoming';
    const slug = slugFor(el);
    const isMystery = /mystery game/i.test(el.title);
    const price = el.price?.totalPrice;
    const worth = price ? formatMoney(price.originalPrice / 100, price.currencyCode) : null;

    items.push({
      id: `epic:${el.id}`,
      source: 'epic',
      store: 'Epic Games',
      kind: el.offerType === 'ADD_ON' || el.offerType === 'DLC' ? 'loot' : 'game',
      status,
      title: el.title,
      description: isMystery ? 'Mystery game — revealed when the promotion starts.' : el.description,
      image: pickImage(el.keyImages),
      url: slug && !isMystery ? `https://store.epicgames.com/en-US/p/${slug}` : FREE_PAGE,
      worth,
      startsAt: win.startDate ?? null,
      endsAt: win.endDate ?? null,
    });
  }
  return items;
}
