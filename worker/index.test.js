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
  const installations = new Map();
  const workspaceInstallations = new Map();
  const dailyActivity = new Map();
  const rateLimits = new Map();
  let batchLock = Promise.resolve();

  function recordKey(workspaceId, type, id) {
    return workspaceId + ':' + type + ':' + id;
  }

  function statement(sql, params = []) {
    return {
      bind(...values) {
        return statement(sql, values);
      },
      async first() {
        if (sql.startsWith('INSERT INTO api_rate_limits')) {
          const [rateKey, windowStartedAt, expiresAt] = params;
          const current = rateLimits.get(rateKey);
          const request_count = current?.window_started_at_ms === windowStartedAt
            ? current.request_count + 1
            : 1;
          rateLimits.set(rateKey, { rate_key: rateKey, window_started_at_ms: windowStartedAt, request_count, expires_at_ms: expiresAt });
          return { request_count };
        }
        if (sql.includes('COUNT(DISTINCT installation_hash) AS total FROM workspace_activity_daily')) {
          return { total: new Set([...dailyActivity.values()].filter((row) => row.last_seen_at >= params[0]).map((row) => row.installation_hash)).size };
        }
        if (sql.includes('COUNT(DISTINCT wi.installation_hash) AS total FROM workspace_installations wi WHERE wi.workspace_id IN')) {
          const paid = new Set([
            ...[...entitlements.values()].filter((row) => row.status === 'ACTIVE' && Number(row.expires_at_ms) > params[0]).map((row) => row.workspace_id),
            ...[...subscriptions.values()].filter((row) => ['ACTIVE', 'SUBSCRIPTION_STATE_ACTIVE'].includes(row.subscription_state) && Number(row.expires_at_ms) > params[1]).map((row) => row.workspace_id),
          ]);
          return { total: new Set([...workspaceInstallations.values()].filter((row) => paid.has(row.workspace_id)).map((row) => row.installation_hash)).size };
        }
        if (sql.includes('COUNT(DISTINCT workspace_id) AS total FROM (SELECT workspace_id FROM workspace_entitlements')) {
          const paid = new Set([
            ...[...entitlements.values()].filter((row) => row.status === 'ACTIVE' && Number(row.expires_at_ms) > params[0]).map((row) => row.workspace_id),
            ...[...subscriptions.values()].filter((row) => ['ACTIVE', 'SUBSCRIPTION_STATE_ACTIVE'].includes(row.subscription_state) && Number(row.expires_at_ms) > params[1]).map((row) => row.workspace_id),
          ]);
          return { total: paid.size };
        }
        if (sql.includes('COUNT(DISTINCT wi.installation_hash) AS total FROM workspace_installations wi INNER JOIN workspaces')) {
          const activeSpaces = new Set([...workspaces.values()].filter((row) => row.onboarding_completed_at && row.first_item_saved_at).map((row) => row.id));
          return { total: new Set([...workspaceInstallations.values()].filter((row) => activeSpaces.has(row.workspace_id)).map((row) => row.installation_hash)).size };
        }
        if (sql.includes('COUNT(*) AS total FROM workspaces WHERE onboarding_completed_at IS NOT NULL AND first_item_saved_at IS NOT NULL')) {
          return { total: [...workspaces.values()].filter((row) => row.onboarding_completed_at && row.first_item_saved_at).length };
        }
        if (sql.includes('COUNT(*) AS total FROM workspaces WHERE onboarding_completed_at IS NOT NULL')) {
          return { total: [...workspaces.values()].filter((row) => row.onboarding_completed_at).length };
        }
        if (sql.includes('COUNT(*) AS total FROM workspaces w WHERE NOT EXISTS')) {
          return { total: [...workspaces.values()].filter((row) => ![...workspaceInstallations.values()].some((link) => link.workspace_id === row.id)).length };
        }
        if (sql.includes('COUNT(DISTINCT installation_hash) AS total FROM workspace_installations')) {
          return { total: new Set([...workspaceInstallations.values()].map((row) => row.installation_hash)).size };
        }
        if (sql.includes('COUNT(*) AS total FROM analytics_installations')) {
          return { total: installations.size };
        }
        if (sql.includes('COUNT(*) AS total FROM workspaces')) {
          return { total: workspaces.size };
        }
        if (sql.includes('FROM workspaces WHERE token_hash = ?')) {
          return [...workspaces.values()].find((row) => row.token_hash === params[0]) ?? null;
        }
        if (sql.includes('FROM workspaces WHERE supabase_user_id = ?')) {
          return [...workspaces.values()].find((row) => row.supabase_user_id === params[0]) ?? null;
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
        if (sql.startsWith('DELETE FROM api_rate_limits WHERE expires_at_ms <= ?')) {
          const now = params[0];
          for (const [key, row] of rateLimits) if (row.expires_at_ms <= now) rateLimits.delete(key);
          return { meta: { changes: 1 } };
        }
        if (sql.includes('projected_items') && sql.includes('UPDATE workspaces')) {
          const [upsertsJson, removalsJson, scopedWorkspaceId, token, workspaceId, itemLimit, collectionLimit] = params;
          const row = workspaces.get(workspaceId);
          if (!row) return { meta: { changes: 0 } };
          const upserts = JSON.parse(upsertsJson);
          const removals = JSON.parse(removalsJson);
          const current = new Map([...records.values()]
            .filter((record) => record.workspace_id === scopedWorkspaceId && ['item', 'collection'].includes(record.record_type))
            .map((record) => [record.record_type + ':' + record.record_id, record.record_type]));
          const projected = new Map(current);
          for (const record of upserts) if (['item', 'collection'].includes(record.type)) projected.set(record.type + ':' + record.id, record.type);
          for (const record of removals) if (['item', 'collection'].includes(record.type)) projected.delete(record.type + ':' + record.id);
          const count = (map, type) => [...map.values()].filter((value) => value === type).length;
          const beforeItems = count(current, 'item');
          const beforeCollections = count(current, 'collection');
          const allowed = (count(projected, 'item') <= itemLimit || count(projected, 'item') <= beforeItems) &&
            (count(projected, 'collection') <= collectionLimit || count(projected, 'collection') <= beforeCollections);
          if (allowed) row.quota_guard_token = token;
          return { meta: { changes: allowed ? 1 : 0 } };
        }
        if (sql.includes('SET quota_guard_token = ?')) {
          const [token, workspaceId, cutoff, legacyWorkspaceId,
            incomingItems, itemLimit, incomingItemsCurrent, itemWorkspaceId,
            incomingCollections, collectionLimit, incomingCollectionsCurrent, collectionWorkspaceId] = params;
          const row = workspaces.get(workspaceId);
          if (!row) return { meta: { changes: 0 } };
          const currentItems = [...records.values()].filter((record) => record.workspace_id === itemWorkspaceId && record.record_type === 'item').length;
          const currentCollections = [...records.values()].filter((record) => record.workspace_id === collectionWorkspaceId && record.record_type === 'collection').length;
          const currentQuotaRecords = currentItems + currentCollections;
          const legacyAllowed = Number(row.created_at) < cutoff && row.library_migrated_at == null &&
            currentQuotaRecords === 0 && legacyWorkspaceId === workspaceId;
          const withinQuota = (incomingItems <= itemLimit || incomingItems <= currentItems) &&
            (incomingCollections <= collectionLimit || incomingCollections <= currentCollections);
          const allowed = legacyAllowed || withinQuota;
          if (allowed) row.quota_guard_token = token;
          return { meta: { changes: allowed ? 1 : 0 } };
        }
        if (sql.startsWith('INSERT INTO analytics_installations')) {
          const [installation_hash, first_seen_at, last_seen_at] = params;
          const existing = installations.get(installation_hash);
          installations.set(installation_hash, { installation_hash, first_seen_at: existing?.first_seen_at ?? first_seen_at, last_seen_at });
          return { success: true };
        }
        if (sql.startsWith('INSERT INTO workspace_installations')) {
          const [workspace_id, installation_hash, first_seen_at, last_seen_at] = params;
          const key = workspace_id + ':' + installation_hash;
          const existing = workspaceInstallations.get(key);
          workspaceInstallations.set(key, { workspace_id, installation_hash, first_seen_at: existing?.first_seen_at ?? first_seen_at, last_seen_at });
          return { success: true };
        }
        if (sql.startsWith('INSERT INTO workspace_activity_daily')) {
          const [workspace_id, installation_hash, activity_date, first_seen_at, last_seen_at] = params;
          const key = workspace_id + ':' + installation_hash + ':' + activity_date;
          const existing = dailyActivity.get(key);
          dailyActivity.set(key, { workspace_id, installation_hash, activity_date, first_seen_at: existing?.first_seen_at ?? first_seen_at, last_seen_at });
          return { success: true };
        }
        if (sql.startsWith('DELETE FROM analytics_installations WHERE installation_hash = ?')) {
          const hash = params[0];
          installations.delete(hash);
          for (const [key, row] of workspaceInstallations) if (row.installation_hash === hash) workspaceInstallations.delete(key);
          for (const [key, row] of dailyActivity) if (row.installation_hash === hash) dailyActivity.delete(key);
          return { success: true };
        }
        if (sql.startsWith('UPDATE workspaces SET first_item_saved_at = ?')) {
          const [first_item_saved_at, workspaceId, quotaToken] = params;
          const row = workspaces.get(workspaceId);
          if (row && row.first_item_saved_at == null &&
              (!quotaToken || row.quota_guard_token === quotaToken)) {
            row.first_item_saved_at = first_item_saved_at;
          }
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (sql.startsWith('INSERT INTO workspaces')) {
          const [id, token_hash, created_at, updated_at, supabase_user_id] = params;
          workspaces.set(id, { id, token_hash, created_at, updated_at, supabase_user_id: supabase_user_id ?? null, onboarding_completed_at: null, onboarding_focus: null, paywall_dismissed_until: null, plus_interest_at: null, library_migrated_at: null, first_item_saved_at: null, quota_guard_token: null });
          return { success: true };
        }
        if (sql.includes('SET supabase_user_id = ?')) {
          const [supabase_user_id, updated_at, workspace_id] = params;
          const row = workspaces.get(workspace_id);
          if (row) {
            row.supabase_user_id = supabase_user_id;
            row.updated_at = updated_at;
          }
          return { success: true };
        }
        if (sql.startsWith('UPDATE workspaces SET ')) {
          const setClause = sql.slice('UPDATE workspaces SET '.length, sql.lastIndexOf(' WHERE'));
          const workspaceId = sql.includes('quota_guard_token = ?') ? params[params.length - 2] : params[params.length - 1];
          const row = workspaces.get(workspaceId);
          if (!row) return { success: true };
          if (sql.includes('quota_guard_token = ?') && row.quota_guard_token !== params[params.length - 1]) {
            return { meta: { changes: 0 } };
          }
          let index = 0;
          for (const assignment of setClause.split(', ')) {
            const column = assignment.split(' = ')[0];
            const value = params[index++];
            if (column === 'onboarding_completed_at' && row.onboarding_completed_at !== null) continue;
            if (column === 'library_migrated_at' && row.library_migrated_at !== null) continue;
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
          const [workspace_id, record_type, record_id, payload_json, updated_at, gateWorkspaceId, gateToken] = params;
          if (gateToken && workspaces.get(gateWorkspaceId)?.quota_guard_token !== gateToken) {
            return { meta: { changes: 0 } };
          }
          records.set(recordKey(workspace_id, record_type, record_id), { workspace_id, record_type, record_id, payload_json, updated_at });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('DELETE FROM library_records WHERE workspace_id = ? AND record_type = ? AND record_id = ?')) {
          if (params[4] && workspaces.get(params[3])?.quota_guard_token !== params[4]) return { meta: { changes: 0 } };
          records.delete(recordKey(params[0], params[1], params[2]));
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('DELETE FROM library_records WHERE workspace_id = ?')) {
          if (params[2] && workspaces.get(params[1])?.quota_guard_token !== params[2]) return { meta: { changes: 0 } };
          for (const [key, value] of records) if (value.workspace_id === params[0]) records.delete(key);
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('DELETE FROM workspaces WHERE id = ?')) {
          workspaces.delete(params[0]);
          for (const [key, row] of workspaceInstallations) if (row.workspace_id === params[0]) workspaceInstallations.delete(key);
          for (const [key, row] of dailyActivity) if (row.workspace_id === params[0]) dailyActivity.delete(key);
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
      const previous = batchLock;
      let release;
      batchLock = new Promise((resolve) => { release = resolve; });
      await previous;
      try {
        const results = [];
        for (const current of statements) results.push(await current.run());
        return results;
      } finally {
        release();
      }
    },
    inspect: { workspaces, records, subscriptions, entitlements, payments, installations, workspaceInstallations, dailyActivity, rateLimits },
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

test('blocks fresh workspaces from legacy imports and grandfathers only pre-policy spaces once', async () => {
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

  const freshImport = await fetchHandler(new Request(origin + '/api/library/replace', {
    method: 'POST', headers: authHeaders, body: JSON.stringify(library),
  }), env);
  assert.equal(freshImport.status, 409);
  assert.equal((await freshImport.json()).code, 'QUOTA_EXCEEDED');
  assert.equal(env.DB.inspect.records.size, 0);
  assert.equal(env.DB.inspect.workspaces.get(created.credentials.id).library_migrated_at, null);

  // Simulate an existing workspace created before quota enforcement began.
  env.DB.inspect.workspaces.get(created.credentials.id).created_at = Date.UTC(2026, 11, 24, 22, 2, 46);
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

test('serializes concurrent quota writes so only one request can consume the final free slot', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  const origin = 'https://threadlens.scholasync.com';
  const headers = { origin, 'content-type': 'application/json' };
  const createdResponse = await fetchHandler(new Request(origin + '/api/workspace/create', {
    method: 'POST', headers, body: '{}',
  }), env);
  const created = await createdResponse.json();
  const authHeaders = { ...headers, authorization: 'Bearer ' + created.credentials.token };

  const initial = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      upsert: Array.from({ length: 99 }, (_, index) => ({
        type: 'item', id: 'seed-' + index, data: { id: 'seed-' + index },
      })),
      remove: [],
    }),
  }), env);
  assert.equal(initial.status, 200);

  const makeWrite = (id) => fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ upsert: [{ type: 'item', id, data: { id } }], remove: [] }),
  }), env);
  const results = await Promise.all([makeWrite('race-a'), makeWrite('race-b')]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  const storedItems = [...env.DB.inspect.records.values()].filter((record) => record.record_type === 'item');
  assert.equal(storedItems.length, 100);
});

test('rate-limits repeated workspace creation by hashed client IP', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  const origin = 'https://threadlens.scholasync.com';
  const headers = { origin, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' };
  const statuses = [];
  for (let index = 0; index < 13; index += 1) {
    const response = await fetchHandler(new Request(origin + '/api/workspace/create', {
      method: 'POST', headers, body: '{}',
    }), env);
    statuses.push(response.status);
  }
  assert.equal(statuses.slice(0, 12).every((status) => status === 201), true);
  assert.equal(statuses[12], 429);
  assert.equal(env.DB.inspect.rateLimits.size, 1);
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


test('tracks opt-in anonymous installations, activation, active use and verified paid workspaces', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  env.THREADLENS_ANALYTICS_ADMIN_TOKEN = 'a'.repeat(64);
  const origin = 'https://threadlens.scholasync.com';
  const installationId = '72b6ca8d-8b1e-4e81-9a0a-8d1b56e95a77';
  const commonHeaders = {
    origin,
    'content-type': 'application/json',
    'x-threadlens-installation-id': installationId,
  };

  const createdResponse = await fetchHandler(new Request(origin + '/api/workspace/create', {
    method: 'POST', headers: commonHeaders, body: '{}',
  }), env);
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  const workspaceId = created.credentials.id;
  const authHeaders = { ...commonHeaders, authorization: 'Bearer ' + created.credentials.token };

  assert.equal(env.DB.inspect.installations.size, 1);
  const storedHash = [...env.DB.inspect.installations.keys()][0];
  assert.equal(storedHash.length, 64);
  assert.notEqual(storedHash, installationId);

  const onboarding = await fetchHandler(new Request(origin + '/api/workspace', {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ onboardingFocus: 'personnel', onboardingCompleted: true }),
  }), env);
  assert.equal(onboarding.status, 200);

  const save = await fetchHandler(new Request(origin + '/api/library/sync', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      upsert: [{ type: 'item', id: 'first-link', data: { id: 'first-link', title: 'Private title must not be captured' } }],
      remove: [],
    }),
  }), env);
  assert.equal(save.status, 200);
  assert.ok(env.DB.inspect.workspaces.get(workspaceId).first_item_saved_at);

  env.DB.inspect.entitlements.set(workspaceId, {
    workspace_id: workspaceId,
    status: 'ACTIVE',
    plan: 'plus',
    expires_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1000,
  });

  const unauthorized = await fetchHandler(new Request(origin + '/api/admin/metrics', {
    headers: { origin, authorization: 'Bearer wrong-token' },
  }), env);
  assert.equal(unauthorized.status, 401);

  const response = await fetchHandler(new Request(origin + '/api/admin/metrics', {
    headers: { origin, authorization: 'Bearer ' + env.THREADLENS_ANALYTICS_ADMIN_TOKEN },
  }), env);
  assert.equal(response.status, 200);
  const metrics = await response.json();
  assert.equal(metrics.workspaces.gross, 1);
  assert.equal(metrics.workspaces.onboarded, 1);
  assert.equal(metrics.workspaces.activated, 1);
  assert.equal(metrics.identities.trackedInstallations, 1);
  assert.equal(metrics.identities.activatedInstallations, 1);
  assert.equal(metrics.activeUsers.last24Hours, 1);
  assert.equal(metrics.paying.activeWorkspaces, 1);
  assert.equal(metrics.identities.verifiedPeople, null);
  assert.match(metrics.definitions.verifiedPeople, /passkey/);

  const forgotten = await fetchHandler(new Request(origin + '/api/analytics/consent', {
    method: 'DELETE',
    headers: authHeaders,
  }), env);
  assert.equal(forgotten.status, 200);
  assert.equal(env.DB.inspect.installations.size, 0);
  assert.equal(env.DB.inspect.workspaceInstallations.size, 0);
  assert.equal(env.DB.inspect.dailyActivity.size, 0);
  assert.equal(env.DB.inspect.workspaces.has(workspaceId), true);
  assert.equal(env.DB.inspect.records.size, 1);
});

test('does not collect analytics until an installation identifier is sent and hides the metrics endpoint without its secret', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  const origin = 'https://threadlens.scholasync.com';
  const created = await fetchHandler(new Request(origin + '/api/workspace/create', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: '{}',
  }), env);
  assert.equal(created.status, 201);
  assert.equal(env.DB.inspect.installations.size, 0);

  const hidden = await fetchHandler(new Request(origin + '/api/admin/metrics'), env);
  assert.equal(hidden.status, 404);
});


test('binds D1 workspaces to verified Supabase users and rejects cross-account access', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  env.SUPABASE_URL = 'https://threadlens-test.supabase.co';
  env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  const originalFetch = globalThis.fetch;
  const firstUser = '11111111-1111-4111-8111-111111111111';
  const secondUser = '22222222-2222-4222-8222-222222222222';
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url !== env.SUPABASE_URL + '/auth/v1/user') return originalFetch(input, init);
    const authorization = new Headers(init?.headers).get('authorization') || '';
    const token = authorization.replace(/^Bearer /, '');
    const id = token === 'second.header.signature' ? secondUser
      : token === 'first.header.signature' ? firstUser : null;
    return id
      ? new Response(JSON.stringify({ id }), { status: 200, headers: { 'content-type': 'application/json' } })
      : new Response(JSON.stringify({ message: 'invalid token' }), { status: 401, headers: { 'content-type': 'application/json' } });
  };

  try {
    const origin = 'https://threadlens.scholasync.com';
    const headers = { origin, 'content-type': 'application/json' };

    const legacyResponse = await fetchHandler(new Request(origin + '/api/workspace/create', {
      method: 'POST', headers, body: '{}',
    }), env);
    assert.equal(legacyResponse.status, 201);
    const legacy = await legacyResponse.json();

    const linkedResponse = await fetchHandler(new Request(origin + '/api/workspace/link', {
      method: 'POST',
      headers: { ...headers, authorization: 'Bearer first.header.signature' },
      body: JSON.stringify({ legacyToken: legacy.credentials.token }),
    }), env);
    assert.equal(linkedResponse.status, 200);
    const linked = await linkedResponse.json();
    assert.equal(linked.credentials.id, legacy.credentials.id);
    assert.equal(linked.credentials.token, '');
    assert.equal(env.DB.inspect.workspaces.get(legacy.credentials.id).supabase_user_id, firstUser);

    const libraryWrite = await fetchHandler(new Request(origin + '/api/library/sync', {
      method: 'POST',
      headers: { ...headers, authorization: 'Bearer first.header.signature' },
      body: JSON.stringify({
        upsert: [{ type: 'item', id: 'private-link', data: { id: 'private-link', title: 'Private' } }],
        remove: [],
      }),
    }), env);
    assert.equal(libraryWrite.status, 200);

    const crossAccount = await fetchHandler(new Request(origin + '/api/workspace/link', {
      method: 'POST',
      headers: { ...headers, authorization: 'Bearer second.header.signature' },
      body: JSON.stringify({ legacyToken: legacy.credentials.token }),
    }), env);
    assert.equal(crossAccount.status, 409);

    const otherWorkspace = await fetchHandler(new Request(origin + '/api/workspace/create', {
      method: 'POST',
      headers: { ...headers, authorization: 'Bearer second.header.signature' },
      body: '{}',
    }), env);
    assert.equal(otherWorkspace.status, 200);
    const other = await otherWorkspace.json();
    assert.notEqual(other.credentials.id, legacy.credentials.id);
    assert.equal(env.DB.inspect.workspaces.get(other.credentials.id).supabase_user_id, secondUser);

    const invalidToken = await fetchHandler(new Request(origin + '/api/workspace/create', {
      method: 'POST',
      headers: { ...headers, authorization: 'Bearer invalid.header.signature' },
      body: '{}',
    }), env);
    assert.equal(invalidToken.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('metadata API rejects loopback targets before making an outbound request', async () => {
  const env = createEnv();
  const origin = 'https://threadlens.scholasync.com';
  const response = await fetchHandler(new Request(origin + '/api/metadata', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1/admin', platform: 'web' }),
  }), env);
  assert.equal(response.status, 422);
  const payload = await response.json();
  assert.match(payload.error, /adresses réseau privées/i);
});


test('rejects malformed metadata payloads before consuming the rate limit', async () => {
  const env = createEnv();
  delete env.METADATA_LIMITER;
  const origin = 'https://threadlens.scholasync.com';
  const response = await fetchHandler(new Request(origin + '/api/metadata', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ url: '', platform: 'web' }),
  }), env);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Adresse manquante/i);
});

test('readiness fails closed when the metadata rate limiter binding is missing', async () => {
  const env = createEnv();
  env.DB = createWorkspaceDb();
  delete env.METADATA_LIMITER;
  const response = await fetchHandler(new Request('https://threadlens.scholasync.com/readyz'), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).reason, 'metadata_limiter_unavailable');
});
