import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { prepareFundCatalog } from './server/bharosa-catalog.mjs';
import { prepareFundHoldings } from './server/holdings.mjs';
import { calculateProjection } from './server/projections.mjs';
import { createFundIllustrationService } from './server/fund-illustrations.mjs';

function sameOrigin(req) {
  if (!req.headers.origin) return true;
  try {
    const expected = `${req.socket?.encrypted ? 'https' : 'http'}://${req.headers.host}`;
    return new URL(req.headers.origin).origin === expected;
  } catch { return false; }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    const cleanup = () => { req.off('data', onData); req.off('end', onEnd); req.off('error', onError); };
    const onError = () => { cleanup(); reject(Object.assign(new Error('Invalid request body.'), { status: 400 })); };
    const onData = chunk => {
      size += Buffer.byteLength(chunk);
      if (size > 4096) {
        cleanup(); req.resume(); reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
      } else chunks.push(Buffer.from(chunk));
    };
    const onEnd = () => {
      cleanup();
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('Provide valid JSON projection inputs.'), { status: 400 })); }
    };
    req.on('data', onData); req.on('end', onEnd); req.on('error', onError);
  });
}

export function createLocalApiMiddleware(apiKey, { getCatalog = prepareFundCatalog,
  getHoldings = prepareFundHoldings, project = calculateProjection, illustrate } = {}) {
  const fundIllustrations = illustrate ?? createFundIllustrationService({ getCatalog });
  let refreshing = null;
  let lastRefresh = 0;
  return async (req, res, next) => {
    const url = new URL(req.url, 'http://localhost');
    const holdingsMatch = url.pathname.match(/^\/api\/funds\/([a-z0-9][a-z0-9_-]{0,99})\/holdings$/i);
    const projection = url.pathname === '/api/projections';
    const fundIllustration = url.pathname === '/api/fund-illustrations';
    if (!['/api/funds', '/api/funds/refresh'].includes(url.pathname) && !holdingsMatch && !projection && !fundIllustration) return next();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    const refresh = url.pathname.endsWith('/refresh');
    if (req.method !== (refresh || projection || fundIllustration ? 'POST' : 'GET')) {
      res.statusCode = 405;
      return res.end(JSON.stringify({ error: 'Method not allowed.' }));
    }
    if ((refresh || projection || fundIllustration) && !sameOrigin(req)) {
      res.statusCode = 403;
      return res.end(JSON.stringify({ error: 'This request must come from the app.' }));
    }
    try {
      if (projection || fundIllustration) {
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
          res.statusCode = 415;
          return res.end(JSON.stringify({ error: 'Use application/json for calculation inputs.' }));
        }
        if (Number(req.headers['content-length']) > 4096) {
          req.resume(); res.statusCode = 413;
          return res.end(JSON.stringify({ error: 'Request body is too large.' }));
        }
        const input = await readJsonBody(req);
        if (fundIllustration) return res.end(JSON.stringify(await fundIllustrations(input, { apiKey })));
        const allowed = new Set(['initialAmount', 'monthlyAmount', 'months', 'annualReturn']);
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.has(key))) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'Send only the four numeric projection inputs.' }));
        }
        return res.end(JSON.stringify(project(input)));
      }
      if (holdingsMatch) return res.end(JSON.stringify(await getHoldings({ schemeId: holdingsMatch[1], apiKey })));
      if (refresh) {
        if (!apiKey) {
          res.statusCode = 503;
          return res.end(JSON.stringify({ error: 'Live refresh is unavailable. The saved Bharosa catalog is still available.' }));
        }
        if (!refreshing && Date.now() - lastRefresh < 60000) {
          res.statusCode = 429;
          return res.end(JSON.stringify({ error: 'The catalog was just refreshed. Please wait a minute before trying again.' }));
        }
        if (!refreshing) {
          lastRefresh = Date.now();
          refreshing = getCatalog({ refresh: true, apiKey }).finally(() => { refreshing = null; });
        }
        return res.end(JSON.stringify(await refreshing));
      }
      res.end(JSON.stringify(await getCatalog({ refresh: false, apiKey })));
    } catch (error) {
      if (projection || fundIllustration) {
        res.statusCode = error?.status === 413 ? 413 : 400;
        return res.end(JSON.stringify({ error: res.statusCode === 413 ? 'Request body is too large.'
          : fundIllustration ? 'Send one to twenty unique scheme IDs with valid numeric monthly amounts.'
            : 'Check the numeric amounts, duration, and return assumption, and send valid JSON.' }));
      }
      res.statusCode = error?.code === 'fund_not_found' ? 404 : 503;
      res.end(JSON.stringify({ error: res.statusCode === 404 ? 'This fund is not in the available catalog.'
        : 'Bharosa data is temporarily unavailable. Please try again.' }));
    }
  };
}

function bharosaApi(apiKey) {
  const middleware = createLocalApiMiddleware(apiKey);
  const attach = server => { server.middlewares.use(middleware); };
  return { name: 'bharosa-public-market-data', configureServer: attach, configurePreviewServer: attach };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), bharosaApi(env.BHAROSA_SECRET_KEY || process.env.BHAROSA_SECRET_KEY)],
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
    preview: { host: '127.0.0.1', port: 4173 },
  };
});
