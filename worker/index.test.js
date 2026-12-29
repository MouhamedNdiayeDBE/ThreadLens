import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchHandler } from './index.js';
import { isPublicAddress, parseHtmlMetadata } from './metadata.js';



function createWorkspaceDb() {
  const workspaces = new Map();
  const records = new Map();
  const subscriptions = new Map();
  const entitlements = new Map();
  const payments = new Map();

  function recordKey(workspaceId, type, id) {
    return workspaceId + ':' + type + ':' + id;
  }

  function statement(sql, params = []) {
    return {
      bind(...values) {
        return statement(sql, values);
      },
      async first() {
        if (sql.includes('FROM workspaces WHERE token_hash = ?')) {
          return [...workspaces.values()].find((row) => row.token_hash === params[0]) ?? null;
        }
        if (sql.includes('FROM workspaces WHERE id = ?')) return workspaces.get(params[0]) ?? null;
        if (sql.includes('FROM workspace_entitlements WHERE workspace_id = ?')) return entitlements.get(params[0]) ?? null;
        if (sql.includes('FROM workspace_payments WHERE workspace_id = ?')) return [...payments.values()].find((row) => row.workspace_id === params[0]) ?? null;
        if (sql.includes('FROM workspace_subscriptions WHERE workspace_id = ?')) return subscriptions.get(params[0]) ?? null;
        if (sql.includes('FROM workspace_subscriptions WHERE purchase_token_hash = ?')) {
          return [...subscriptions.values()].find((row) => row.purchase_token_hash === params[0]) ?? null;
        }
        return null;
      },
      async all() {
        if (sql.includes('FROM library_records WHERE workspace_id = ?')) {
          let rows = [...records.values()].filter((row) => row.workspace_id === params[0]);
          if (sql.includes("record_type IN ('item', 'collection')")) {
            rows = rows.filter((row) => row.record_type === 'item' || row.record_type === 'collection');
          }
          return {
            results: rows.map(({ record_type, record_id, payload_json }) => ({ record_type, record_id, payload_json })),
          };
        }
        return { results: [] };
      },
      async run() {
        if (sql.startsWith('INSERT INTO workspaces')) {
          const [id, token_hash, created_at, updated_at] = params;
          workspaces.set(id, { id, token_hash, created_at, updated_at, onboarding_completed_at: null, onboarding_focus: null, paywall_dismissed_until: null, plus_interest_at: null, library_migrated_at: null });
          return { success: true };
        }
        if (sql.startsWith('UPDATE workspaces SET ')) {
          const setClause = sql.slice('UPDATE workspaces SET '.length, sql.lastIndexOf(' WHERE'));
          const workspaceId = params[params.length - 1];
          const row = workspaces.get(workspaceId);
          if (!row) return { success: true };
          let index = 0;
          for (const assignment of setClause.split(', ')) {
            const column = assignment.split(' = ')[0];
            const value = params[index++];
            if (column === 'onboarding_completed_at' && row.onboarding_completed_at !== null) continue;
            row[column] = value;
          }
          return { success: true };
        }
        if (sql.startsWith('INSERT INTO workspace_subscriptions')) {
          const [workspace_id, plan, product_id, purchase_token_hash, subscription_state, expires_at_ms, auto_renewing, order_id, created_at, updated_at] = params;
          subscriptions.set(workspace_id, {
            workspace_id, plan, product_id, purchase_token_hash, subscription_state,
            expires_at_ms, auto_renewing, order_id, created_at, updated_at,
          });
          return { success: true };
        }
        if (sql.startsWith('INSERT INTO library_records')) {
          const [workspace_id, record_type, record_id, payload_json, updated_at] = params;
          records.set(recordKey(workspace_id, record_type, record_id), { workspace_id, record_type, record_id, payload_json, updated_at });
          return { success: true };
        }
        if (sql.startsWith('DELETE FROM library_records WHERE workspace_id = ? AND record_type = ? AND record_id = ?')) {
          records.delete(recordKey(params[0], params[1], params[2]));
          return { success: true };
        }
        if (sql.startsWith('DELETE FROM library_records WHERE workspace_id = ?')) {
          for (const [key, value] of records) if (value.workspace_id === params[0]) records.delete(key);
          return { success: true };
        }
        if (sql.startsWith('DELETE FROM workspaces WHERE id = ?')) {
          workspaces.delete(params[0]);
          subscriptions.delete(params[0]);
          return { success: true };
        }
        return { success: true };
      },
    };
  }

  return {
    prepare(sql) { return statement(sql); },
    async batch(statements) {
      const results = [];
      for (const current of statements) results.push(await current.run());
      return results;
    },
    inspect: { workspaces, records, subscriptions, entitlements, payments },
  };
}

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

test('serves real crawler directives and an XML sitemap (not the SPA fallback)', async () => {
  const env = createEnv();
  const robots = await fetchHandler(new Request('https://threadlens.scholasync.com/robots.txt'), env);
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get('content-type') || '', /^text\/plain(?:;|$)/);
  assert.match(await robots.text(), /User-agent: \*/);
  assert.match((await fetchHandler(new Request('https://threadlens.scholasync.com/robots.txt'), env)).headers.get('cache-control') || '', /max-age=3600/);

  const sitemap = await fetchHandler(new Request('https://threadlens.scholasync.com/sitemap.xml'), env);
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type') || '', /^application\/xml(?:;|$)/);
  const xml = await sitemap.text();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<loc>https:\/\/threadlens\.scholasync\.com\/privacy\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/threadlens\.scholasync\.com\/support\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/threadlens\.scholasync\.com\/terms\/<\/loc>/);
  assert.doesNotMatch(xml, /<!doctype html>/i);

  const head = await fetchHandler(new Request('https://threadlens.scholasync.com/sitemap.xml', { method: 'HEAD' }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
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


test('creates isolated anonymous workspaces, syncs records, and deletes only the selected workspace', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  const origin = 'https://threadlens.scholasync.com';
  const jsonHeaders = { origin, 'content-type': 'application/json' };

  const createdResponse = await fetchHandler(new Request('https://threadlens.scholasync.com/api/workspace/create', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({}),
  }), env);
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(created.credentials.token.length, 64);
  assert.equal(created.profile.id, created.credentials.id);
  assert.equal(env.DB.inspect.workspaces.get(created.credentials.id).token_hash.length, 64);
  assert.notEqual(env.DB.inspect.workspaces.get(created.credentials.id).token_hash, created.credentials.token);

  const secondResponse = await fetchHandler(new Request('https://threadlens.scholasync.com/api/workspace/create', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({}),
  }), env);
  const second = await secondResponse.json();
  assert.notEqual(second.credentials.id, created.credentials.id);

  const patchResponse = await fetchHandler(new Request('https://threadlens.scholasync.com/api/workspace', {
    method: 'PATCH',
    headers: { ...jsonHeaders, authorization: 'Bearer ' + created.credentials.token },
    body: JSON.stringify({ onboardingFocus: 'études', onboardingCompleted: true }),
  }), env);
  assert.equal(patchResponse.status, 200);
  assert.equal((await patchResponse.json()).profile.onboardingFocus, 'études');

  const syncResponse = await fetchHandler(new Request('https://threadlens.scholasync.com/api/library/sync', {
    method: 'POST',
    headers: { ...jsonHeaders, authorization: 'Bearer ' + created.credentials.token },
    body: JSON.stringify({
      upsert: [{ type: 'item', id: 'saved-1', data: { id: 'saved-1', title: 'ThreadLens D1' } }],
      remove: [],
    }),
  }), env);
  assert.equal(syncResponse.status, 200);

  const libraryResponse = await fetchHandler(new Request('https://threadlens.scholasync.com/api/library', {
    headers: { origin, authorization: 'Bearer ' + created.credentials.token },
  }), env);
  assert.equal(libraryResponse.status, 200);
  assert.deepEqual((await libraryResponse.json()).library.items, [{ id: 'saved-1', title: 'ThreadLens D1' }]);

  const secondLibraryResponse = await fetchHandler(new Request('https://threadlens.scholasync.com/api/library', {
    headers: { origin, authorization: 'Bearer ' + second.credentials.token },
  }), env);
  assert.deepEqual((await secondLibraryResponse.json()).library.items, []);

  const deleted = await fetchHandler(new Request('https://threadlens.scholasync.com/api/workspace', {
    method: 'DELETE',
    headers: { origin, authorization: 'Bearer ' + created.credentials.token },
  }), env);
  assert.equal(deleted.status, 200);
  assert.equal(env.DB.inspect.workspaces.has(created.credentials.id), false);
  assert.equal(env.DB.inspect.records.size, 0);

  const revoked = await fetchHandler(new Request('https://threadlens.scholasync.com/api/library', {
    headers: { origin, authorization: 'Bearer ' + created.credentials.token },
  }), env);
  assert.equal(revoked.status, 401);
});


test('resets a paid library without deleting its workspace or billing history', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  const origin = 'https://threadlens.scholasync.com';
  const headers = { origin, 'content-type': 'application/json' };
  const createdResponse = await fetchHandler(new Request(origin + '/api/workspace/create', {
    method: 'POST', headers, body: '{}',
  }), env);
  const created = await createdResponse.json();
  const workspaceId = created.credentials.id;
  const authHeaders = { ...headers, authorization: 'Bearer ' + created.credentials.token };

  env.DB.inspect.entitlements.set(workspaceId, {
    workspace_id: workspaceId,
    plan: 'plus',
    starts_at_ms: Date.now() - 1000,
    expires_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1000,
    status: 'ACTIVE',
    last_payment_id: 'payment-1',
  });
  env.DB.inspect.payments.set('payment-1', {
    id: 'payment-1', workspace_id: workspaceId, status: 'PAID',
  });

  const onboarding = await fetchHandler(new Request(origin + '/api/workspace', {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ onboardingFocus: 'études', onboardingCompleted: true }),
  }), env);
  assert.equal(onboarding.status, 200);

  const saved = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      upsert: [{ type: 'item', id: 'to-reset', data: { id: 'to-reset', title: 'À effacer' } }],
      remove: [],
    }),
  }), env);
  assert.equal(saved.status, 200);

  const billingBefore = await fetchHandler(new Request(origin + '/api/billing/status', {
    headers: authHeaders,
  }), env);
  assert.equal((await billingBefore.json()).billing.plan, 'plus');

  const fullWorkspaceDelete = await fetchHandler(new Request(origin + '/api/workspace', {
    method: 'DELETE', headers: authHeaders,
  }), env);
  assert.equal(fullWorkspaceDelete.status, 409);
  assert.equal((await fullWorkspaceDelete.json()).code, 'BILLING_RECORDS_PROTECTED');

  const libraryReset = await fetchHandler(new Request(origin + '/api/library', {
    method: 'DELETE', headers: authHeaders,
  }), env);
  assert.equal(libraryReset.status, 200);
  assert.equal(env.DB.inspect.workspaces.has(workspaceId), true);
  assert.equal(env.DB.inspect.entitlements.has(workspaceId), true);
  assert.equal(env.DB.inspect.payments.has('payment-1'), true);
  assert.equal(env.DB.inspect.records.size, 0);

  const profile = await fetchHandler(new Request(origin + '/api/workspace', {
    headers: authHeaders,
  }), env);
  const profilePayload = await profile.json();
  assert.equal(profilePayload.profile.onboardingCompletedAt > 0, true);
  assert.equal(profilePayload.profile.onboardingFocus, 'études');

  const billingAfter = await fetchHandler(new Request(origin + '/api/billing/status', {
    headers: authHeaders,
  }), env);
  assert.equal((await billingAfter.json()).billing.plan, 'plus');
});

test('enforces the free-plan quotas in D1 and allows edits or swaps at the limit', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  const origin = 'https://threadlens.scholasync.com';
  const headers = { origin, 'content-type': 'application/json' };

  const createdResponse = await fetchHandler(new Request(origin + '/api/workspace/create', {
    method: 'POST', headers, body: '{}',
  }), env);
  const created = await createdResponse.json();
  const authHeaders = { ...headers, authorization: 'Bearer ' + created.credentials.token };

  const firstHundred = Array.from({ length: 100 }, (_, index) => ({
    type: 'item',
    id: 'item-' + index,
    data: { id: 'item-' + index, title: 'Saved ' + index },
  }));
  const initial = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ upsert: firstHundred, remove: [] }),
  }), env);
  assert.equal(initial.status, 200);

  const overLimit = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ upsert: [{ type: 'item', id: 'item-100', data: { id: 'item-100' } }], remove: [] }),
  }), env);
  assert.equal(overLimit.status, 409);
  assert.equal((await overLimit.json()).code, 'QUOTA_EXCEEDED');

  const editAtLimit = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ upsert: [{ type: 'item', id: 'item-0', data: { id: 'item-0', title: 'Edited' } }], remove: [] }),
  }), env);
  assert.equal(editAtLimit.status, 200);

  const swapAtLimit = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      upsert: [{ type: 'item', id: 'item-100', data: { id: 'item-100', title: 'Replacement' } }],
      remove: [{ type: 'item', id: 'item-1' }],
    }),
  }), env);
  assert.equal(swapAtLimit.status, 200);

  const fourCollections = Array.from({ length: 4 }, (_, index) => ({
    type: 'collection',
    id: 'collection-' + index,
    data: { id: 'collection-' + index, name: 'Collection ' + index },
  }));
  const collectionsRejected = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ upsert: fourCollections, remove: [] }),
  }), env);
  assert.equal(collectionsRejected.status, 409);
});

test('allows a one-time legacy library migration above free quotas without deleting records', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  const origin = 'https://threadlens.scholasync.com';
  const headers = { origin, 'content-type': 'application/json' };
  const createdResponse = await fetchHandler(new Request(origin + '/api/workspace/create', {
    method: 'POST', headers, body: '{}',
  }), env);
  const created = await createdResponse.json();
  const authHeaders = { ...headers, authorization: 'Bearer ' + created.credentials.token };

  const library = {
    items: Array.from({ length: 105 }, (_, index) => ({ id: 'legacy-' + index, title: 'Legacy ' + index })),
    collections: Array.from({ length: 4 }, (_, index) => ({ id: 'legacy-collection-' + index, name: 'Legacy ' + index })),
    relations: [],
    settings: { viewMode: 'cards', saveSearchHistory: true, theme: 'light' },
    history: [],
  };
  const migrated = await fetchHandler(new Request(origin + '/api/library/replace', {
    method: 'POST', headers: authHeaders, body: JSON.stringify(library),
  }), env);
  assert.equal(migrated.status, 200);
  assert.equal(env.DB.inspect.records.size, 111);
  assert.ok(env.DB.inspect.workspaces.get(created.credentials.id).library_migrated_at);

  const laterAddition = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ upsert: [{ type: 'item', id: 'new-after-migration', data: { id: 'new-after-migration' } }], remove: [] }),
  }), env);
  assert.equal(laterAddition.status, 409);

  const read = await fetchHandler(new Request(origin + '/api/library', {
    headers: { origin, authorization: 'Bearer ' + created.credentials.token },
  }), env);
  const responseLibrary = (await read.json()).library;
  assert.equal(responseLibrary.items.length, 105);
  assert.equal(responseLibrary.collections.length, 4);
});

test('returns free billing by default and rejects Play verification without service credentials', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  const origin = 'https://threadlens.scholasync.com';
  const headers = { origin, 'content-type': 'application/json' };
  const createdResponse = await fetchHandler(new Request(origin + '/api/workspace/create', {
    method: 'POST', headers, body: '{}',
  }), env);
  const created = await createdResponse.json();
  const authHeaders = { ...headers, authorization: 'Bearer ' + created.credentials.token };

  const status = await fetchHandler(new Request(origin + '/api/billing/status', {
    headers: { origin, authorization: authHeaders.authorization },
  }), env);
  assert.equal(status.status, 200);
  assert.deepEqual((await status.json()).billing, {
    plan: 'free',
    expiresAt: null,
    subscriptionState: null,
    autoRenewing: false,
    renewsManually: true,
    billingAvailable: false,
    currency: 'XOF',
    maxItems: 100,
    maxCollections: 3,
    pendingPayment: null,
  });

  const verification = await fetchHandler(new Request(origin + '/api/billing/google/verify', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ productId: 'threadlens_plus', purchaseToken: 'valid-looking-token-123' }),
  }), env);
  assert.equal(verification.status, 404);
  const rejected = await verification.json();
  assert.equal(rejected.error, 'Endpoint de facturation introuvable.');
  const stillFree = await fetchHandler(new Request(origin + '/api/billing/status', {
    headers: { origin, authorization: authHeaders.authorization },
  }), env);
  assert.equal((await stillFree.json()).billing.plan, 'free');
});
