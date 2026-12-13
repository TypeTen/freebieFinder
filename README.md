# Freebie Finder

A dashboard that collects currently-free games and loot from several sources, so you don't have to
check each store yourself. It's built with Vite and deployed on Vercel at freebies.23.zone: a static
page plus two serverless functions, `/api/freebies` and `/api/preferences`.

## Develop

```sh
pnpm install
pnpm dev        # http://localhost:3000, with api/ served by the dev server
pnpm build      # static site goes to dist/
```

`pnpm dev` runs the Vercel function inside Vite's dev server (see `vite.config.js`), so you don't
need the Vercel CLI. Changes under `api/` and `lib/` take effect on the next request.

## Deploy (Vercel)

Import the repository as a new Vercel project. `vercel.json` already sets the Vite framework, the
pnpm commands, `dist/` as the output folder, and the function's 60s time limit.

Environment variables (Project → Settings → Environment Variables; for local dev, put them in
`.env.local`):

| Variable              | Default | Purpose                                                        |
| --------------------- | ------- | -------------------------------------------------------------- |
| `DROPSALERTS_API_KEY` | —       | **Recommended.** Free key for the Twitch drops source (see below) |
| `DATABASE_URL`        | —       | Pooled connection string for the shared *.23.zone app-data Neon database |
| `AUTH_BASE_URL`       | `https://23.zone` | Where accounts live (`http://localhost:5173` when running 23.zone locally) |
| `COUNTRY`             | `GB`    | Store region (e.g. `US`, `DE`)                                 |
| `CURRENCY`            | `GBP`   | Currency for GOG prices (e.g. `USD`, `EUR`)                    |
| `CACHE_MINUTES`       | `15`    | How long a warm function instance reuses a source's results   |
| `BASE_PATH`           | `/`     | Build-time only. Set it (e.g. `/freebies/`) if the site is served under a sub-path |

### Hosting next to your other sites

- **Subdomain (simplest):** give this project its own domain in Vercel, e.g. `freebies.example.com`.
- **Sub-path of your main site** (e.g. `example.com/freebies`): set `BASE_PATH=/freebies/` on this
  project. Then add a rewrite to the **main** site's `vercel.json` that forwards the path to this
  project's deployment:

  ```json
  { "rewrites": [{ "source": "/freebies/:path*", "destination": "https://<this-project>.vercel.app/:path*" }] }
  ```

  The page requests `${BASE_URL}api/freebies`, so the API goes through the same rewrite.

### Caching

The function's response carries `Cache-Control: s-maxage=900, stale-while-revalidate=3600`, so
Vercel's CDN serves most visitors without calling any store. If a source failed, the response is
cached for only 2 minutes so it recovers quickly. Warm function instances also keep each source's
last good result in memory, and use it if that source starts failing.

## Accounts and saved settings

Accounts are handled by 23.zone (see `docs/auth-for-subdomain-apps.md` in the TypeTen/23 repo).
This app has no auth library or auth tables. `lib/auth.js` `getUser(request)` forwards the
browser's cookie header to `${AUTH_BASE_URL}/api/auth/get-session`.

- Anyone can hide stores with the store buttons. Logged out, the choice is kept in the browser.
- Logged in, it's saved to the account through `PUT /api/preferences`. The user id always comes
  from `getUser`, never from the request (401 when logged out). Responses are `private, no-store`.
- On a first login, choices made while logged out are uploaded. After that, the account's saved list
  wins.
- Logins only work on real `*.23.zone` hosts, because the cookie is scoped to `.23.zone`. Vercel
  `*.vercel.app` preview URLs always look logged out.
- `https://freebies.23.zone` must be listed in `AUTH_TRUSTED_ORIGINS` in the 23.zone Vercel
  project, or login/logout won't redirect back here.

### Database

Tables live in the `freebies` Postgres schema of the shared app-data database. Drizzle only sees
that schema (`schemaFilter`), and its migrations table is `freebies.__drizzle_migrations`.

| Command            | Does                                                          |
| ------------------ | ------------------------------------------------------------- |
| `pnpm db:generate` | Write a new SQL migration after editing `lib/db/schema.js`    |
| `pnpm db:migrate`  | Apply pending migrations to `DATABASE_URL`                    |

Builds don't migrate the database, since it is shared. After adding a migration, apply it yourself:
`DATABASE_URL='<pooled connection string>' pnpm db:migrate`. drizzle-kit creates the schema
before running migrations, so a newly generated first migration's `CREATE SCHEMA` needs
`IF NOT EXISTS` (already done for `0000`).

Local dev: run 23.zone locally (`pnpm dev` there, on port 5173) and put `AUTH_BASE_URL=http://localhost:5173`
and a `DATABASE_URL` in this app's `.env.local`. Cookies ignore ports, so a login on
localhost:5173 also counts on localhost:3000.

## Sources

| Source       | How                                                                   | Gives                                       |
| ------------ | --------------------------------------------------------------------- | ------------------------------------------- |
| Epic Games   | Official `freeGamesPromotions` endpoint                               | This week's free games and next week's      |
| Steam        | Store search for 100%-off items, plus each store page's end time      | Free-to-keep games and DLC                  |
| GOG          | Catalogue API, items whose price is cut to £0                         | Free-to-keep games                          |
| GamerPower   | [gamerpower.com API](https://www.gamerpower.com/api-read)             | IndieGala, itch.io, Stove, Prime Gaming, GOG giveaways, game loot, betas |
| Twitch drops | [dropsalerts.com](https://dropsalerts.com/docs) community API         | Active drop campaigns, grouped by game      |

When the same game comes from a store's own feed and from GamerPower, the store's own entry is kept.

### Known limits

- **Twitch drops:** without a key, dropsalerts.com allows one request per 5 minutes **per IP**.
  Vercel functions share outgoing IPs with other sites, so you may see 429 errors without a key.
  A free key (sign in at https://dropsalerts.com/dashboard → API keys) is counted per key at one
  request a minute. Set it as `DROPSALERTS_API_KEY`.
- **Steam end times** are read from the store page, which shows Pacific time whatever the region.
- **GamerPower** dates have no time zone and are treated as UTC. Its "worth" values are always in
  US dollars.

## Dashboard features

- Tabs: Free games, Upcoming, Loot & DLC, Betas & playtests, Twitch drops. Each tab can be linked
  directly, e.g. `#drops`.
- Countdowns: red under 24 hours left, amber under 3 days
- **NEW** badges for anything that appeared since your last visit
- **Mark claimed** to grey items out, or hide them with "Hide claimed". This is stored in the
  visitor's browser.
- Hide stores (saved to your 23.zone account when logged in), search, and sort by ending soonest,
  newest, value or name

## Layout

```
index.html           Page shell (Vite entry)
src/                 Dashboard code and styles
api/freebies.js      Vercel function: GET /api/freebies
api/preferences.js   Vercel function: GET/PUT /api/preferences (saved hidden stores)
lib/auth.js          getUser(request) via 23.zone get-session
lib/db/              Drizzle schema, client and migrations (schema `freebies`)
lib/freebies.js      Aggregation: per-source memory cache, de-duplication, config
lib/sources/*.js     One module per source, each exporting meta + fetchItems(config)
vite.config.js       Vite config, plus the dev-server bridge for api/
```

To add a source, create `lib/sources/<name>.js` that exports `meta` and `fetchItems(config)`. Each
item it returns must have the normalised shape the other sources use (`id, source, store, kind,
status, title, image, url, worth, startsAt, endsAt`). Then add the module to `SOURCES` in
`lib/freebies.js`.
