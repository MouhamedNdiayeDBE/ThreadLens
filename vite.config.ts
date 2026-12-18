import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { extractPageMetadata } from './server/metadata.cjs';
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'threadlens-public-metadata-api',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const requestUrl = new URL(req.url ?? '/', 'http://localhost');
          if (requestUrl.pathname === '/healthz') {
            res.statusCode = 200;
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.setHeader('cache-control', 'no-store');
            res.end(JSON.stringify({ status: 'ok', service: 'threadlens', mode: 'development' }));
            return;
          }
          if (requestUrl.pathname !== '/api/metadata') return next();
          const origin = req.headers.origin;
          const allowedOrigins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
          if (origin && !allowedOrigins.has(origin)) {
            res.statusCode = 403;
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Origine non autorisée.' }));
            return;
          }
          if (req.method === 'OPTIONS') {
            if (origin) res.setHeader('access-control-allow-origin', origin);
            res.statusCode = 204;
            res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
            res.setHeader('access-control-allow-headers', 'Content-Type');
            res.setHeader('access-control-max-age', '600');
            res.setHeader('vary', 'Origin');
            res.end();
            return;
          }
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Méthode non autorisée.' }));
            return;
          }
          const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
          if (contentType !== 'application/json') {
            res.statusCode = 415;
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Le corps doit être au format JSON.' }));
            return;
          }
          let body = '';
          let tooLarge = false;
          req.on('data', (chunk) => {
            body += chunk.toString('utf8');
            if (body.length > 8192) tooLarge = true;
          });
          req.on('end', () => {
            if (tooLarge) {
              res.statusCode = 413;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'La requête est trop volumineuse.' }));
              return;
            }
            let payload: { url?: string; platform?: string };
            try { payload = JSON.parse(body) as { url?: string; platform?: string }; }
            catch {
              res.statusCode = 400;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Le JSON envoyé est invalide.' }));
              return;
            }
            const target = typeof payload.url === 'string' ? payload.url.trim() : '';
            const platform = typeof payload.platform === 'string' ? payload.platform : 'web';
            if (!target || target.length > 2048 || /[\u0000-\u001f<>]/.test(target)) {
              res.statusCode = 400;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Adresse manquante, invalide ou trop longue.' }));
              return;
            }
            void extractPageMetadata(target, platform)
            .then((metadata) => {
              res.statusCode = 200;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.setHeader('cache-control', 'no-store');
              res.setHeader('x-content-type-options', 'nosniff');
              res.end(JSON.stringify(metadata));
            })
              .catch((error: unknown) => {
                res.statusCode = 422;
                res.setHeader('content-type', 'application/json; charset=utf-8');
                res.setHeader('cache-control', 'no-store');
                res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Extraction impossible.' }));
              });
          });
        });
      },
    },
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
