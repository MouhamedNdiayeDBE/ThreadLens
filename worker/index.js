import { extractPageMetadata } from './metadata.js';

const VERSION = '0.2.6';
const MAX_BODY_BYTES = 8_192;
const ALLOWED_ORIGINS = new Set([
  'https://threadlens.scholasync.com',
  'https://localhost',
  'capacitor://localhost',
]);

function securityHeaders(headers = new Headers()) {
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'no-referrer');
  headers.set('x-frame-options', 'DENY');
  headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('cross-origin-opener-policy', 'same-origin');
  headers.set('strict-transport-security', 'max-age=15552000; includeSubDomains');
  return headers;
}

function jsonResponse(value, status, origin = '') {
  const headers = securityHeaders(new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, max-age=0',
    pragma: 'no-cache',
    vary: 'Origin',
  }));
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-methods', 'POST, OPTIONS');
    headers.set('access-control-allow-headers', 'Content-Type');
    headers.set('access-control-max-age', '600');
  }
  return new Response(status === 204 || status === 304 ? null : JSON.stringify(value), { status, headers });
}

async function readLimitedBody(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) throw Object.assign(new Error('La requête est trop volumineuse.'), { statusCode: 413 });
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let value = '';
  try {
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      total += chunk.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw Object.assign(new Error('La requête est trop volumineuse.'), { statusCode: 413 });
      }
      value += decoder.decode(chunk, { stream: true });
    }
    return value + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

async function handleMetadata(request, env, origin) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse({ error: 'Origine non autorisée.' }, 403);
  if (request.method === 'OPTIONS') return jsonResponse({}, 204, origin);
  if (request.method !== 'POST') return jsonResponse({ error: 'Méthode non autorisée.' }, 405, origin);
  const contentType = String(request.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') return jsonResponse({ error: 'Le corps doit être au format JSON.' }, 415, origin);

  // A Cloudflare Rate Limiting binding is required in production. The binding's
  // counters are approximate and scoped to each Cloudflare location.
  if (!env.METADATA_LIMITER) return jsonResponse({ error: 'Service temporairement indisponible.' }, 503, origin);
  try {
    const clientIp = request.headers.get('cf-connecting-ip') || 'unknown-client';
    const limit = await env.METADATA_LIMITER.limit({ key: clientIp });
    if (!limit.success) return jsonResponse({ error: 'Trop de demandes. Réessaie dans une minute.' }, 429, origin);
  } catch {
    return jsonResponse({ error: 'Service temporairement indisponible.' }, 503, origin);
  }

  try {
    const text = await readLimitedBody(request);
    let body;
    try { body = JSON.parse(text); }
    catch { return jsonResponse({ error: 'Le JSON envoyé est invalide.' }, 400, origin); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ error: 'Corps de requête invalide.' }, 400, origin);
    }
    const target = typeof body.url === 'string' ? body.url.trim() : '';
    const platform = typeof body.platform === 'string' ? body.platform : 'web';
    if (!target || target.length > 2_048 || /[\u0000-\u001f<>]/.test(target)) {
      return jsonResponse({ error: 'Adresse manquante, invalide ou trop longue.' }, 400, origin);
    }
    const metadata = await extractPageMetadata(target, platform);
    return jsonResponse(metadata, 200, origin);
  } catch (error) {
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 422;
    const message = error instanceof Error ? error.message : 'Extraction impossible.';
    return jsonResponse({ error: message }, status, origin);
  }
}

function assetHeaders(response, pathname) {
  const headers = securityHeaders(new Headers(response.headers));
  if (pathname === '/sw.js') {
    headers.set('cache-control', 'no-cache, no-store, must-revalidate');
  } else if (pathname === '/' || pathname === '/index.html' || pathname === '/privacy' || pathname.startsWith('/privacy/') || pathname === '/support' || pathname.startsWith('/support/')) {
    headers.set('cache-control', 'no-cache, no-store, must-revalidate');
    headers.set('content-security-policy', [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://threadlens.scholasync.com https://localhost capacitor://localhost",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '));
  } else if (/\.[a-f0-9]{8,}\.(?:js|css|woff2)$/i.test(pathname)) {
    headers.set('cache-control', 'public, max-age=31536000, immutable');
  } else {
    headers.set('cache-control', 'public, max-age=3600');
  }
  return headers;
}

export async function fetchHandler(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin') || '';

  if (url.pathname === '/healthz') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ status: 'method_not_allowed' }, 405);
    }
    return request.method === 'HEAD'
      ? new Response(null, { status: 200, headers: securityHeaders(new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })) })
      : jsonResponse({ status: 'ok', service: 'threadlens', version: VERSION }, 200);
  }
  if (url.pathname === '/api/metadata') return handleMetadata(request, env, origin);
  if (url.pathname.startsWith('/api/')) return jsonResponse({ error: 'Endpoint introuvable.' }, 404);

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: securityHeaders(new Headers({ allow: 'GET, HEAD' })) });
  }

  if (!env.ASSETS) return new Response('Static assets binding is not configured.', { status: 503, headers: securityHeaders(new Headers({ 'cache-control': 'no-store' })) });
  // Resolve the two public legal pages explicitly; the rest of the app uses hash routing.
  if (url.pathname === '/privacy' || url.pathname === '/privacy/') url.pathname = '/privacy/index.html';
  if (url.pathname === '/support' || url.pathname === '/support/') url.pathname = '/support/index.html';
  const assetRequest = new Request(url, request);
  const response = await env.ASSETS.fetch(assetRequest);
  if (response.status === 404 && url.pathname !== '/index.html' && request.headers.get('accept')?.includes('text/html') && !/\.[^/]+$/.test(url.pathname)) {
    const fallback = new URL(request.url);
    fallback.pathname = '/index.html';
    const fallbackResponse = await env.ASSETS.fetch(new Request(fallback, request));
    return new Response(fallbackResponse.body, { status: fallbackResponse.status, headers: assetHeaders(fallbackResponse, '/') });
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: assetHeaders(response, url.pathname) });
}

export default { fetch: fetchHandler };
