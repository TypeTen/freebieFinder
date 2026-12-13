import { defineConfig, loadEnv } from 'vite';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/**
 * Serves the Vercel functions in api/ from the Vite dev server, so `pnpm dev`
 * works without the Vercel CLI. Each function file exports one handler per HTTP
 * method (GET(request), PUT(request), ...) taking and returning web Request/Response.
 */
function vercelApiInDev() {
  return {
    name: 'vercel-api-in-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, `http://${req.headers.host}`);
        const name = url.pathname.match(/^\/api\/([a-z0-9-]+)\/?$/)?.[1];
        if (!name) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.js`);
          const handler = METHODS.includes(req.method) ? mod[req.method] : undefined;
          if (typeof handler !== 'function') {
            res.statusCode = 405;
            return res.end();
          }
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
          }
          let body;
          if (req.method !== 'GET') {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            body = Buffer.concat(chunks);
          }
          const response = await handler(new Request(url, { method: req.method, headers, body }));
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Make .env / .env.local values (DATABASE_URL, AUTH_BASE_URL, DROPSALERTS_API_KEY, ...)
  // visible to the API in dev.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    // Set BASE_PATH (e.g. /freebies/) if the site is served under a sub-path.
    base: process.env.BASE_PATH || '/',
    plugins: [vercelApiInDev()],
    // 23.zone's own dev server uses 5173; run this app beside it (cookies ignore ports).
    server: { port: 3000 },
    preview: { port: 3000 },
  };
});
