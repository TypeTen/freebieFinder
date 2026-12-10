import { getJSON, getText, mapLimit, decodeEntities } from './http.js';

export const meta = { id: 'steam', name: 'Steam' };

// Steam hides some store pages behind an age gate; these cookies skip it.
const AGE_COOKIES = 'birthtime=0; lastagecheckage=1-0-1990; wants_mature_content=1';

function parseSearch(html) {
  const rows = html.split(/<a\s+href="/).slice(1);
  const out = [];
  for (const row of rows) {
    const href = row.slice(0, row.indexOf('"'));
    const idMatch = row.match(/data-ds-(appid|packageid|bundleid)="([^"]+)"/);
    const title = row.match(/<span class="title">([^<]+)</)?.[1];
    const discount = Number(row.match(/data-discount="(\d+)"/)?.[1] ?? 0);
    const original = row.match(/discount_original_price">([^<]+)</)?.[1]?.trim();
    if (!idMatch || !title || discount < 100) continue;
    out.push({
      idType: idMatch[1],
      id: idMatch[2].split(',')[0],
      url: href.replace(/\?snr=[^"]*$/, ''),
      title: decodeEntities(title.trim()),
      worth: original ?? null,
      capsule: row.match(/<img src="([^"]+)"/)?.[1] ?? null,
    });
  }
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Offset (ms) of a time zone from UTC at instant t. */
function tzOffset(t, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(new Date(t)).map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return wall - Math.floor(t / 1000) * 1000;
}

/**
 * Parse Steam's deadline text, e.g. "Dec 11 @ 10:00am" or "11 Dec @ 10:00am",
 * optionally with a year. Logged-out store pages show times in Pacific time
 * whatever the store region.
 */
export function parseSteamDate(text, now = Date.now()) {
  // US stores write "Dec 25 @ 10:00am", UK/EU stores write "25 Dec @ 10:00am".
  const m =
    text.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?\s*@\s*(\d{1,2}):(\d{2})\s*([ap]m)/i) ??
    (() => {
      const r = text.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?(?:,?\s*(\d{4}))?\s*@\s*(\d{1,2}):(\d{2})\s*([ap]m)/i);
      return r && [r[0], r[2], r[1], r[3], r[4], r[5], r[6]];
    })();
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].toLowerCase());
  if (month < 0) return null;
  let hour = Number(m[4]) % 12;
  if (m[6].toLowerCase() === 'pm') hour += 12;
  const nowYear = new Date(now).getUTCFullYear();
  let year = m[3] ? Number(m[3]) : nowYear;
  // No year given and the month is well in the past: it means next year.
  if (!m[3] && month < new Date(now).getUTCMonth() - 6) year += 1;
  const guess = Date.UTC(year, month, Number(m[2]), hour, Number(m[5]));
  const t = guess - tzOffset(guess, 'America/Los_Angeles');
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

async function enrichApp(appid, country) {
  const info = { type: null, image: null, description: null, endsText: null, endsAt: null };
  try {
    const d = await getJSON(
      `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${country}&l=english&filters=basic`,
      { timeout: 15000 },
    );
    const data = d?.[appid]?.data;
    if (data) {
      info.type = data.type;
      info.image = data.header_image;
      info.description = data.short_description ? decodeEntities(data.short_description) : null;
    }
  } catch { /* enrichment is best-effort */ }
  try {
    const html = await getText(`https://store.steampowered.com/app/${appid}/?cc=${country}&l=english`, {
      timeout: 15000,
      headers: { Cookie: AGE_COOKIES },
    });
    const m = html.match(/Free to keep when you get it before ([^.<]+)/i);
    if (m) {
      info.endsText = `Free to keep if claimed before ${m[1].trim()} (Pacific)`;
      info.endsAt = parseSteamDate(m[1]);
    }
  } catch { /* best-effort */ }
  return info;
}

export async function fetchItems({ country }) {
  const url = `https://store.steampowered.com/search/results/?maxprice=free&specials=1&infinite=1&count=100&cc=${country}&l=english`;
  const data = await getJSON(url);
  const rows = parseSearch(data?.results_html ?? '');

  return mapLimit(rows, 4, async (row) => {
    const info = row.idType === 'appid' ? await enrichApp(row.id, country) : {};
    return {
      id: `steam:${row.idType}:${row.id}`,
      source: 'steam',
      store: 'Steam',
      kind: info.type === 'dlc' ? 'loot' : 'game',
      status: 'active',
      title: row.title,
      description: info.description ?? null,
      image:
        info.image ??
        (row.idType === 'appid'
          ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${row.id}/header.jpg`
          : row.capsule),
      url: row.url,
      worth: row.worth,
      startsAt: null,
      endsAt: info.endsAt ?? null,
      endsText: info.endsText ?? null,
    };
  });
}
