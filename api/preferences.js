import { eq } from 'drizzle-orm';
import { authBaseUrl, getUser } from '../lib/auth.js';
import { getDb } from '../lib/db/client.js';
import { hiddenStores, preferences } from '../lib/db/schema.js';

/*
 * GET /api/preferences  -> who is logged in, and their saved hidden stores
 * PUT /api/preferences  -> replace the logged-in user's hidden stores
 *
 * The user id always comes from 23.zone's get-session (lib/auth.js), never from
 * the request body. Responses are per-user, so they must never be cached.
 */

const MAX_STORES = 100;
const MAX_STORE_LENGTH = 64;

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

async function savedStores(db, userId) {
  const [pref, rows] = await Promise.all([
    db.select().from(preferences).where(eq(preferences.userId, userId)).limit(1),
    db.select({ store: hiddenStores.store }).from(hiddenStores).where(eq(hiddenStores.userId, userId)),
  ]);
  return { saved: pref.length > 0, hiddenStores: rows.map((r) => r.store).sort() };
}

async function currentUser(request) {
  try {
    return { user: await getUser(request) };
  } catch (err) {
    console.error(err);
    return { error: json({ error: "Couldn't check your login with 23.zone. Try again shortly.", authBaseUrl: authBaseUrl() }, 503) };
  }
}

export async function GET(request) {
  const { user, error } = await currentUser(request);
  if (error) return error;
  if (!user) return json({ user: null, authBaseUrl: authBaseUrl() });

  try {
    const prefs = await savedStores(getDb(), user.id);
    return json({ user: { name: user.name, image: user.image }, authBaseUrl: authBaseUrl(), ...prefs });
  } catch (err) {
    console.error(err);
    return json({ error: "Couldn't load your saved settings." }, 500);
  }
}

/** Returns the cleaned list, or null if the body isn't { hiddenStores: string[] }. */
function parseStores(body) {
  const list = body?.hiddenStores;
  if (!Array.isArray(list) || list.length > MAX_STORES) return null;
  const out = new Set();
  for (const s of list) {
    if (typeof s !== 'string') return null;
    const store = s.trim();
    if (!store || store.length > MAX_STORE_LENGTH) return null;
    out.add(store);
  }
  return [...out].sort();
}

export async function PUT(request) {
  // Requiring JSON means a cross-origin page can't send this without a CORS
  // preflight, which this endpoint never approves. Also reject foreign origins outright.
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return json({ error: 'Expected application/json' }, 415);
  }
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) {
    return json({ error: 'Cross-origin requests are not allowed' }, 403);
  }

  const { user, error } = await currentUser(request);
  if (error) return error;
  if (!user) return json({ error: 'Log in to save your settings.' }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  const stores = parseStores(body); // any userId in the body is ignored
  if (!stores) {
    return json({ error: `hiddenStores must be an array of up to ${MAX_STORES} store names` }, 400);
  }

  try {
    const db = getDb();
    await db.transaction(async (tx) => {
      await tx.delete(hiddenStores).where(eq(hiddenStores.userId, user.id));
      if (stores.length) {
        await tx.insert(hiddenStores).values(stores.map((store) => ({ userId: user.id, store })));
      }
      await tx
        .insert(preferences)
        .values({ userId: user.id })
        .onConflictDoUpdate({ target: preferences.userId, set: { updatedAt: new Date() } });
    });
    return json({ saved: true, hiddenStores: stores });
  } catch (err) {
    console.error(err);
    return json({ error: "Couldn't save your settings." }, 500);
  }
}
