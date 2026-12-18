'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { extractPageMetadata } = require('./metadata.cjs');
const { version } = require('../package.json');

const DIST = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 4178);
// In production this server must remain behind the HTTPS reverse proxy.
const HOST = process.env.HOST || '127.0.0.1';
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 24;
const MAX_BODY_BYTES = 8_192;
const rateBuckets = new Map();
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.otf': 'font/otf', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const DEFAULT_ORIGINS = ['https://threadlens.scholasync.com', 'https://localhost'];
if (process.env.NODE_ENV !== 'production') {
  DEFAULT_ORIGINS.push('http://localhost:5173', 'http://127.0.0.1:5173');
}
const ALLOWED_ORIGINS = new Set(
  (process.env.CORS_ALLOWED_ORIGINS || DEFAULT_ORIGINS.join(','))
    .split(',').map((origin) => origin.trim()).filter(Boolean),
);

function securityHeaders(res) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('cross-origin-opener-policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('strict-transport-security', 'max-age=15552000');
  }
}

function sendJson(res, status, value, origin) {
  securityHeaders(res);
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store, max-age=0');
  res.setHeader('pragma', 'no-cache');
  res.setHeader('vary', 'Origin');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
    res.setHeader('access-control-allow-headers', 'Content-Type');
    res.setHeader('access-control-max-age', '600');
  }
  res.writeHead(status);
  res.end(JSON.stringify(value));
}

function trustedClientAddress(req) {
  const remote = (req.socket.remoteAddress || 'unknown').replace(/^::ffff:/i, '');
  // The production service binds to loopback. Only then is X-Forwarded-For
  // trusted, because the request can only have arrived through the local proxy.
  if (remote === '127.0.0.1' || remote === '::1') {
    // Caddy overwrites X-Real-IP before proxying. Never trust a client-supplied
    // X-Forwarded-For chain as its first entry can be spoofed.
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.length <= 64 && !/[\s,]/.test(realIp)) return realIp;
  }
  return remote;
}

function allowMetadataRequest(ip) {
  const now = Date.now();
  const current = rateBuckets.get(ip);
  if (!current || current.resetAt <= now) {
    if (rateBuckets.size >= 1_000) {
      for (const [key, value] of rateBuckets) if (value.resetAt <= now) rateBuckets.delete(key);
    }
    // Bound memory use when requests arrive with many different source addresses.
    if (rateBuckets.size >= 10_000) return false;
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (current.count >= RATE_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

async function readJsonBody(req) {
  const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw Object.assign(new Error('Le corps doit être au format JSON.'), { statusCode: 415 });
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BODY_BYTES) throw Object.assign(new Error('La requête est trop volumineuse.'), { statusCode: 413 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('La requête est trop volumineuse.'), { statusCode: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Le JSON envoyé est invalide.'), { statusCode: 400 });
  }
}

async function handleMetadata(req, res, origin) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) return sendJson(res, 403, { error: 'Origine non autorisée.' }, origin);
  if (req.method === 'OPTIONS') {
    securityHeaders(res);
    res.setHeader('vary', 'Origin');
    if (origin) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
      res.setHeader('access-control-allow-headers', 'Content-Type');
      res.setHeader('access-control-max-age', '600');
    }
    res.writeHead(204);
    return res.end();
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Méthode non autorisée.' }, origin);
  if (req.url && req.url.includes('?')) return sendJson(res, 400, { error: 'Les paramètres doivent être envoyés dans le corps JSON.' }, origin);
  if (!allowMetadataRequest(trustedClientAddress(req))) {
    res.setHeader('retry-after', '60');
    return sendJson(res, 429, { error: 'Trop de demandes d’extraction. Réessaie dans une minute.' }, origin);
  }
  try {
    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { error: 'Corps de requête invalide.' }, origin);
    }
    const target = typeof body.url === 'string' ? body.url.trim() : '';
    const platform = typeof body.platform === 'string' ? body.platform : 'web';
    if (!target || target.length > 2_048 || /[\u0000-\u001f<>]/.test(target)) {
      return sendJson(res, 400, { error: 'Adresse manquante, invalide ou trop longue.' }, origin);
    }
    const metadata = await extractPageMetadata(target, platform);
    return sendJson(res, 200, metadata, origin);
  } catch (error) {
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 422;
    const message = error instanceof Error ? error.message : 'Extraction impossible.';
    return sendJson(res, status, { error: message }, origin);
  }
}

function setStaticHeaders(res, filePath, requestPath) {
  securityHeaders(res);
  res.setHeader('content-type', MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
  if (requestPath === '/sw.js') {
    // Browsers must revalidate the worker promptly after a deployment.
    res.setHeader('cache-control', 'no-cache, no-store, must-revalidate');
  } else if (path.extname(filePath).toLowerCase() === '.html') {
    res.setHeader('cache-control', 'no-cache, no-store, must-revalidate');
    res.setHeader('content-security-policy', [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://threadlens.scholasync.com https://localhost",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '));
  } else if (/\/[\w-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2)$/.test(requestPath)) {
    res.setHeader('cache-control', 'public, max-age=31536000, immutable');
  } else {
    res.setHeader('cache-control', 'public, max-age=3600');
  }
}

function resolveStaticFile(requestPath) {
  const decoded = decodeURIComponent(requestPath);
  const normalized = decoded.replace(/\\/g, '/');
  const routePages = {
    '/privacy': '/privacy/index.html', '/privacy/': '/privacy/index.html',
    '/support': '/support/index.html', '/support/': '/support/index.html',
  };
  const actualPath = routePages[normalized] || (normalized === '/' ? '/index.html' : normalized);
  const filePath = path.resolve(DIST, `.${actualPath}`);
  if (filePath !== DIST && !filePath.startsWith(`${DIST}${path.sep}`)) return null;
  return filePath;
}

const server = http.createServer(async (req, res) => {
  securityHeaders(res);
  let requestUrl;
  try { requestUrl = new URL(req.url || '/', 'http://localhost'); }
  catch { res.writeHead(400); return res.end('Bad request'); }

  if (requestUrl.pathname === '/healthz') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { status: 'method_not_allowed' });
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.writeHead(200);
    return res.end(JSON.stringify({ status: 'ok', service: 'threadlens', version }));
  }

  if (requestUrl.pathname === '/api/metadata') {
    return handleMetadata(req, res, req.headers.origin);
  }
  if (requestUrl.pathname.startsWith('/api/')) {
    return sendJson(res, 404, { error: 'Endpoint introuvable.' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    return res.end('Method not allowed');
  }

  let filePath;
  try { filePath = resolveStaticFile(requestUrl.pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  if (!filePath) { res.writeHead(403); return res.end('Forbidden'); }

  let finalPath = filePath;
  try {
    if (!fs.existsSync(finalPath) || !fs.statSync(finalPath).isFile()) {
      // The app uses hash routing; unknown public paths intentionally return the SPA.
      finalPath = path.join(DIST, 'index.html');
    }
    if (!fs.existsSync(finalPath)) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      return res.end('Build not found. Run npm run build first.');
    }
    setStaticHeaders(res, finalPath, requestUrl.pathname);
    res.writeHead(200);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(finalPath).pipe(res);
  } catch {
    res.writeHead(500, { 'cache-control': 'no-store' });
    res.end('Internal server error');
  }
});

server.requestTimeout = 10_000;
server.headersTimeout = 9_000;
server.keepAliveTimeout = 5_000;
server.listen(PORT, HOST, () => {
  // Do not log request URLs, query strings, source URLs or client IP addresses.
  process.stdout.write(`ThreadLens ${version} listening on ${HOST}:${PORT}\n`);
});

function shutdown(signal) {
  process.stdout.write(`ThreadLens received ${signal}; closing HTTP server.\n`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
