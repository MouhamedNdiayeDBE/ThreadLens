import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchHandler } from './index.js';
import { isPublicAddress, parseHtmlMetadata } from './metadata.js';

function createEnv() {
  return {
    METADATA_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: {
      fetch: async (request) => {
        const pathname = new URL(request.url).pathname;
        if (pathname === '/privacy' || pathname === '/support') {
          return new Response(null, { status: 307, headers: { location: `${pathname}/` } });
        }
        const assetPath = pathname === '/privacy/' || pathname === '/support/'
          ? `${pathname}index.html`
          : pathname;
        return new Response(`asset:${assetPath}`, {
          status: 200,
          headers: { 'content-type': assetPath.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/plain' },
        });
      },
    },
  };
}

test('rejects non-public IPv4 and IPv6 ranges for outbound metadata requests', () => {
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('127.0.0.1'), false);
  assert.equal(isPublicAddress('192.0.2.10'), false);
  assert.equal(isPublicAddress('10.1.2.3'), false);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
  assert.equal(isPublicAddress('::1'), false);
  assert.equal(isPublicAddress('fc00::1'), false);
});

test('parses Open Graph and title metadata without executing page markup', () => {
  const html = '<html><head><title>Fallback title</title><meta property="og:title" content="ThreadLens test"><meta name="description" content="A public page"></head></html>';
  const parsed = parseHtmlMetadata(html, 'https://example.com/post');
  assert.equal(parsed.title, 'ThreadLens test');
  assert.equal(parsed.description, 'A public page');
  assert.equal(parsed.canonicalUrl, 'https://example.com/post');
});

test('serves a non-cacheable health endpoint', async () => {
  const response = await fetchHandler(new Request('https://threadlens.scholasync.com/healthz'), createEnv());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', service: 'threadlens', version: '0.3.0' });
  assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal(response.headers.get('strict-transport-security'), 'max-age=15552000; includeSubDomains');
});

test('serves legal directory indexes after one canonical trailing-slash redirect', async () => {
  const env = createEnv();
  const root = await fetchHandler(new Request('https://threadlens.scholasync.com/'), env);
  const privacyRedirect = await fetchHandler(new Request('https://threadlens.scholasync.com/privacy'), env);
  const supportRedirect = await fetchHandler(new Request('https://threadlens.scholasync.com/support'), env);
  assert.match(await root.text(), /asset:\//);
  assert.equal(privacyRedirect.status, 307);
  assert.equal(privacyRedirect.headers.get('location'), '/privacy/');
  assert.equal(supportRedirect.status, 307);
  assert.equal(supportRedirect.headers.get('location'), '/support/');

  const privacy = await fetchHandler(new Request('https://threadlens.scholasync.com/privacy/'), env);
  const support = await fetchHandler(new Request('https://threadlens.scholasync.com/support/'), env);
  assert.equal(privacy.status, 200);
  assert.equal(support.status, 200);
  assert.match(await privacy.text(), /asset:\/privacy\/index.html/);
  assert.match(await support.text(), /asset:\/support\/index.html/);
  assert.equal(privacy.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"), true);
});

test('rejects cross-origin API calls and permits the Capacitor localhost origin', async () => {
  const env = createEnv();
  const blocked = await fetchHandler(new Request('https://threadlens.scholasync.com/api/metadata', {
    method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}',
  }), env);
  assert.equal(blocked.status, 403);
  const allowed = await fetchHandler(new Request('https://threadlens.scholasync.com/api/metadata', {
    method: 'OPTIONS', headers: { origin: 'https://localhost' },
  }), env);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://localhost');
});

test('rejects oversized metadata payloads before parsing', async () => {
  const env = createEnv();
  const response = await fetchHandler(new Request('https://threadlens.scholasync.com/api/metadata', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '9000' },
    body: JSON.stringify({ url: 'https://example.com' }),
  }), env);
  assert.equal(response.status, 413);
});

test('fails closed when the production rate-limit binding is missing', async () => {
  const env = createEnv();
  delete env.METADATA_LIMITER;
  const response = await fetchHandler(new Request('https://threadlens.scholasync.com/api/metadata', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://example.com' }),
  }), env);
  assert.equal(response.status, 503);
});

test('does not expose unknown API routes or accept non-GET asset methods', async () => {
  const env = createEnv();
  const api = await fetchHandler(new Request('https://threadlens.scholasync.com/api/private'), env);
  const put = await fetchHandler(new Request('https://threadlens.scholasync.com/', { method: 'PUT' }), env);
  assert.equal(api.status, 404);
  assert.equal(put.status, 405);
});


test('workspace routes require the D1 binding', async () => {
  const response = await fetchHandler(new Request('https://threadlens.scholasync.com/api/library'), createEnv());
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /base de données/i);
});

test('workspace preflight allows GET, PATCH, DELETE and the bearer header', async () => {
  const response = await fetchHandler(new Request('https://threadlens.scholasync.com/api/workspace', {
    method: 'OPTIONS',
    headers: { origin: 'capacitor://localhost' },
  }), createEnv());
  assert.equal(response.status, 204);
  assert.match(response.headers.get('access-control-allow-methods') || '', /GET/);
  assert.match(response.headers.get('access-control-allow-methods') || '', /PATCH/);
  assert.match(response.headers.get('access-control-allow-methods') || '', /DELETE/);
  assert.match(response.headers.get('access-control-allow-headers') || '', /Authorization/i);
});
