'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

async function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForHealth(origin, child) {
  for (let i = 0; i < 80; i += 1) {
    if (child.exitCode !== null) throw new Error(`Serveur arrêté prématurément (code ${child.exitCode}).`);
    try {
      const response = await fetch(`${origin}/healthz`);
      if (response.ok) return response;
    } catch { /* Le serveur n'a pas encore ouvert son port. */ }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Le serveur ne répond pas sur /healthz.');
}

test('API HTTP : healthz, CORS, méthodes, validation, SSRF et limitation de débit', { timeout: 15_000 }, async (t) => {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'threadlens-http-test-'));
  const fixtureServer = path.join(fixtureRoot, 'server');
  const fixtureDist = path.join(fixtureRoot, 'dist');
  fs.mkdirSync(fixtureServer, { recursive: true });
  fs.mkdirSync(path.join(fixtureDist, 'privacy'), { recursive: true });
  fs.mkdirSync(path.join(fixtureDist, 'support'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'index.cjs'), path.join(fixtureServer, 'index.cjs'));
  fs.copyFileSync(path.join(__dirname, 'metadata.cjs'), path.join(fixtureServer, 'metadata.cjs'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'package.json'), path.join(fixtureRoot, 'package.json'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'public', 'sw.js'), path.join(fixtureDist, 'sw.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'public', 'privacy', 'index.html'), path.join(fixtureDist, 'privacy', 'index.html'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'public', 'support', 'index.html'), path.join(fixtureDist, 'support', 'index.html'));
  fs.writeFileSync(path.join(fixtureDist, 'index.html'), '<!doctype html><html><body>ThreadLens test shell</body></html>');
  const child = spawn(process.execPath, [path.join(fixtureServer, 'index.cjs')], {
    cwd: fixtureRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      CORS_ALLOWED_ORIGINS: 'https://threadlens.scholasync.com,https://localhost',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((resolve) => child.once('exit', resolve));
    }
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  });

  const health = await waitForHealth(origin, child);
  const healthBody = await health.json();
  assert.equal(healthBody.status, 'ok');
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.equal(health.headers.get('strict-transport-security'), 'max-age=15552000');

  const worker = await fetch(`${origin}/sw.js`);
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get('content-type') || '', /javascript/);
  assert.equal(worker.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
  assert.match(await worker.text(), /API responses are deliberately never cached/);

  const privacy = await fetch(`${origin}/privacy`);
  const support = await fetch(`${origin}/support`);
  assert.equal(privacy.status, 200);
  assert.equal(support.status, 200);
  assert.match(await privacy.text(), /Politique de confidentialité/);
  assert.match(await support.text(), /Support ThreadLens/);

  const allowedPreflight = await fetch(`${origin}/api/metadata`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(allowedPreflight.status, 204);
  assert.equal(allowedPreflight.headers.get('access-control-allow-origin'), 'https://localhost');

  const deniedOrigin = await fetch(`${origin}/api/metadata`, {
    method: 'POST',
    headers: { Origin: 'https://not-threadlens.example', 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com' }),
  });
  assert.equal(deniedOrigin.status, 403);

  const wrongMethod = await fetch(`${origin}/api/metadata`, { method: 'GET' });
  assert.equal(wrongMethod.status, 405);

  const privateTarget = await fetch(`${origin}/api/metadata`, {
    method: 'POST',
    headers: { Origin: 'https://threadlens.scholasync.com', 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1/admin', platform: 'web' }),
  });
  assert.equal(privateTarget.status, 422);
  assert.match((await privateTarget.json()).error, /privées/);

  const badContentType = await fetch(`${origin}/api/metadata`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'hello',
  });
  assert.equal(badContentType.status, 415);

  // At this point two allowed POSTs have consumed the bucket. Fill it to 24.
  for (let i = 0; i < 22; i += 1) {
    const response = await fetch(`${origin}/api/metadata`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1/' }),
    });
    assert.equal(response.status, 422);
  }
  const limited = await fetch(`${origin}/api/metadata`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1/' }),
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal(limited.headers.get('retry-after'), '60');
  assert.doesNotMatch(output, /127\.0\.0\.1\/admin|threadlens\.scholasync\.com/);
});
