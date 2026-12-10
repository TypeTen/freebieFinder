import { defineConfig, loadEnv } from 'vite';

/**
 * Serves the Vercel functions in api/ from the Vite dev server, so `pnpm dev`
 * works without the Vercel CLI. Each function file exports a GET(request) handler.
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
          if (typeof mod.GET !== 'function' || req.method !== 'GET') {
            res.statusCode = 405;
            return res.end();
          }
          const response = await mod.GET(new Request(url, { headers: req.headers }));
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
  // Make .env / .env.local values (e.g. DROPSALERTS_API_KEY) visible to the API in dev.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    // Set BASE_PATH (e.g. /freebies/) if the site is served under a sub-path.
    base: process.env.BASE_PATH || '/',
    plugins: [vercelApiInDev()],
  };
});
