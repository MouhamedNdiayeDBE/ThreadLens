'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ORIGIN = 'https://threadlens.test';
const WORKER_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');

function createWorkerHarness(fetchImpl) {
  const listeners = new Map();
  const buckets = new Map();
  const absoluteKey = (request) => {
    const value = typeof request === 'string' ? request : request.url;
    return new URL(value, ORIGIN).href;
  };
  const cacheFor = (name) => {
    if (!buckets.has(name)) buckets.set(name, new Map());
    const entries = buckets.get(name);
    return {
      async match(request) {
        const response = entries.get(absoluteKey(request));
        return response ? response.clone() : undefined;
      },
      async put(request, response) {
        entries.set(absoluteKey(request), response.clone());
      },
    };
  };
  const caches = {
    async open(name) { return cacheFor(name); },
    async keys() { return [...buckets.keys()]; },
    async delete(name) { return buckets.delete(name); },
  };
  const self = {
    location: { origin: ORIGIN },
    clients: { async claim() {} },
    async skipWaiting() {},
    addEventListener(type, callback) { listeners.set(type, callback); },
  };
  vm.runInNewContext(WORKER_SOURCE, {
    self,
    caches,
    fetch: fetchImpl,
    URL,
    Response,
    Promise,
  }, { filename: 'public/sw.js' });

  return {
    buckets,
    listeners,
    async fireInstall() {
      let work;
      listeners.get('install')({ waitUntil(promise) { work = promise; } });
      await work;
    },
    async fireFetch(request) {
      let responsePromise;
      listeners.get('fetch')({
        request,
        respondWith(promise) { responsePromise = promise; },
      });
      return responsePromise ? await responsePromise : null;
    },
  };
}

test('pre-caches the app shell, manifest and public legal pages', async () => {
  const harness = createWorkerHarness(async (request) => {
    const url = new URL(typeof request === 'string' ? request : request.url, ORIGIN);
    return new Response(`online:${url.pathname}`, { status: 200 });
  });
  await harness.fireInstall();
  const entries = [...harness.buckets.values()][0];
  for (const route of ['/', '/manifest.webmanifest', '/privacy/', '/support/']) {
    assert.equal(entries.has(new URL(route, ORIGIN).href), true, `${route} should be in the shell cache`);
  }
});

test('never intercepts metadata API or health-check requests', async () => {
  let networkCalls = 0;
  const harness = createWorkerHarness(async () => {
    networkCalls += 1;
    return new Response('{}', { status: 200 });
  });
  const metadata = await harness.fireFetch({ url: `${ORIGIN}/api/metadata`, method: 'POST', mode: 'cors' });
  const health = await harness.fireFetch({ url: `${ORIGIN}/healthz`, method: 'GET', mode: 'cors' });
  assert.equal(metadata, null);
  assert.equal(health, null);
  assert.equal(networkCalls, 0);
});

test('caches static assets and serves them after the network is lost', async () => {
  let online = true;
  const harness = createWorkerHarness(async (request) => {
    if (!online) throw new Error('offline');
    const url = new URL(typeof request === 'string' ? request : request.url, ORIGIN);
    return new Response(`asset:${url.pathname}`, { status: 200 });
  });
  const request = { url: `${ORIGIN}/assets/app-abc123.js`, method: 'GET', mode: 'cors' };
  const onlineResponse = await harness.fireFetch(request);
  assert.equal(await onlineResponse.text(), 'asset:/assets/app-abc123.js');

  online = false;
  const offlineResponse = await harness.fireFetch(request);
  assert.equal(offlineResponse.status, 200);
  assert.equal(await offlineResponse.text(), 'asset:/assets/app-abc123.js');
});

test('falls back to the cached app shell for an offline navigation', async () => {
  let online = true;
  const harness = createWorkerHarness(async (request) => {
    if (!online) throw new Error('offline');
    const url = new URL(typeof request === 'string' ? request : request.url, ORIGIN);
    return new Response(`page:${url.pathname}`, { status: 200 });
  });
  await harness.fireInstall();
  online = false;
  const response = await harness.fireFetch({ url: `${ORIGIN}/`, method: 'GET', mode: 'navigate' });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'page:/');
});

test('uses the public service worker as the single Vite build source', () => {
  const viteConfig = fs.readFileSync(path.join(__dirname, '..', 'vite.config.ts'), 'utf8');
  assert.equal(viteConfig.includes('offlineShellPlugin'), false);
  assert.doesNotMatch(viteConfig, /emitFile[\s\S]{0,300}fileName:\s*['"]sw\.js/);
  assert.doesNotMatch(viteConfig, /publicDir\s*:\s*false/);
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'public', 'sw.js')), true);
});

test('does not intercept URLs with parameters or requests to another origin or the worker itself', async () => {
  let networkCalls = 0;
  const harness = createWorkerHarness(async () => {
    networkCalls += 1;
    return new Response('network', { status: 200 });
  });
  const requests = [
    { url: `${ORIGIN}/assets/image.png?token=private`, method: 'GET', mode: 'cors' },
    { url: 'https://cdn.example.test/library.js', method: 'GET', mode: 'cors' },
    { url: `${ORIGIN}/sw.js`, method: 'GET', mode: 'cors' },
    { url: `${ORIGIN}/api/metadata?url=private`, method: 'GET', mode: 'cors' },
  ];
  for (const request of requests) assert.equal(await harness.fireFetch(request), null);
  assert.equal(networkCalls, 0);
});
