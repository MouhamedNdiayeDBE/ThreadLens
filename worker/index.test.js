import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchHandler } from './index.js';
import { isPublicAddress, parseHtmlMetadata } from './metadata.js';

function createEnv() {
  return {
    METADATA_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: {
      fetch: async (request) => new Response(`asset:${new URL(request.url).pathname}`, {
        status: 200,
        headers: { 'content-type': new URL(request.url).pathname.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/plain' },
      }),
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
  assert.deepEqual(await response.json(), { status: 'ok', service: 'threadlens', version: '0.2.6' });
  assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal(response.headers.get('strict-transport-security'), 'max-age=15552000; includeSubDomains');
});

test('returns the SPA index for root and rewrites the two legal pages', async () => {
  const env = createEnv();
  const root = await fetchHandler(new Request('https://threadlens.scholasync.com/'), env);
  const privacy = await fetchHandler(new Request('https://threadlens.scholasync.com/privacy'), env);
  const support = await fetchHandler(new Request('https://threadlens.scholasync.com/support'), env);
  assert.match(await root.text(), /asset:\//);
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
