import { extractPageMetadata } from './metadata.js';
import { getPublicSasPayPlans, handleSasPayApi, isSasPayConfigured } from './saspay.js';
import { consumeRateLimit } from './rate-limit.js';

const VERSION = '0.3.0';
const MAX_BODY_BYTES = 8_192;
const ROBOTS_TXT = [
  'User-agent: *',
  'Allow: /',
  'Disallow: /api/',
  'Sitemap: https://threadlens.scholasync.com/sitemap.xml',
  '',
].join('\n');

const SITEMAP_XML = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  '  <url><loc>https://threadlens.scholasync.com/</loc></url>',
  '  <url><loc>https://threadlens.scholasync.com/privacy/</loc></url>',
  '  <url><loc>https://threadlens.scholasync.com/support/</loc></url>',
  '  <url><loc>https://threadlens.scholasync.com/terms/</loc></url>',
  '</urlset>',
].join('\n');


function indexingResponse(request, body, contentType) {
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: securityHeaders(new Headers({
      'content-type': contentType,
      'cache-control': 'public, max-age=3600, s-maxage=3600',
      'x-robots-tag': 'all',
    })),
  });
}

const ALLOWED_ORIGINS = new Set([
  'https://threadlens.scholasync.com',
  'https://threadlens-staging.mn4043607.workers.dev',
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
    headers.set('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    headers.set('access-control-allow-headers', 'Content-Type, Authorization');
    headers.set('access-control-max-age', '600');
  }
  return new Response(status === 204 || status === 304 ? null : JSON.stringify(value), { status, headers });
}

async function readLimitedBody(request, maxBytes = MAX_BODY_BYTES) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) throw Object.assign(new Error('La requête est trop volumineuse.'), { statusCode: 413 });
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
      if (total > maxBytes) {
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

  // Cheap request validation happens before consuming a rate-limit token.
  // Only user-initiated upstream extraction requests count against the quota.
  let body;
  try {
    const text = await readLimitedBody(request);
    try { body = JSON.parse(text); }
    catch { return jsonResponse({ error: 'Le JSON envoyé est invalide.' }, 400, origin); }
  } catch (error) {
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 400;
    return jsonResponse({ error: status >= 500 ? 'Lecture de la requête impossible.' : error.message }, status, origin);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ error: 'Corps de requête invalide.' }, 400, origin);
  }
  const target = typeof body.url === 'string' ? body.url.trim() : '';
  const platform = typeof body.platform === 'string' ? body.platform : 'web';
  if (!target || target.length > 2_048 || /[\u0000-\u001f<>]/.test(target)) {
    return jsonResponse({ error: 'Adresse manquante, invalide ou trop longue.' }, 400, origin);
  }

  // A Cloudflare Rate Limiting binding is required before any outbound request.
  if (!env.METADATA_LIMITER) return jsonResponse({ error: 'Service temporairement indisponible.' }, 503, origin);
  try {
    const clientIp = request.headers.get('cf-connecting-ip') || 'unknown-client';
    const limit = await env.METADATA_LIMITER.limit({ key: clientIp });
    if (!limit.success) return jsonResponse({ error: 'Trop de demandes. Réessaie dans une minute.' }, 429, origin);
  } catch {
    return jsonResponse({ error: 'Service temporairement indisponible.' }, 503, origin);
  }

  try {
    const metadata = await extractPageMetadata(target, platform);
    return jsonResponse(metadata, 200, origin);
  } catch (error) {
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 422;
    const message = error instanceof Error ? error.message : 'Extraction impossible.';
    return jsonResponse({ error: message }, status, origin);
  }
}

const WORKSPACE_BODY_LIMIT = 8_388_608;
const RECORD_TYPES = new Set(['item', 'collection', 'relation', 'settings', 'history']);
const MAX_LIBRARY_RECORDS = 12_000;
const MAX_LIBRARY_RESPONSE_RECORDS = 12_000;
const DEFAULT_LIBRARY_SETTINGS = { viewMode: 'cards', saveSearchHistory: true, theme: 'light' };
// Quota enforcement was introduced by efc8a823 on 2026-12-24 at 22:02:47 UTC.
const LEGACY_QUOTA_POLICY_START_MS = Date.UTC(2026, 11, 24, 22, 2, 47);
const PLAN_LIMITS = {
  free: { items: 100, collections: 3 },
  plus: { items: 1_000, collections: 30 },
  pro: { items: 5_000, collections: 100 },
};

function workspaceProfile(row) {
  return {
    id: row.id,
    createdAt: Number(row.created_at),
    onboardingCompletedAt: row.onboarding_completed_at == null ? null : Number(row.onboarding_completed_at),
    onboardingFocus: row.onboarding_focus ?? null,
    paywallDismissedUntil: row.paywall_dismissed_until == null ? null : Number(row.paywall_dismissed_until),
    plusInterestAt: row.plus_interest_at == null ? null : Number(row.plus_interest_at),
  };
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (part) => part.toString(16).padStart(2, '0')).join('');
}

function makeWorkspaceToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (part) => part.toString(16).padStart(2, '0')).join('');
}

const INSTALLATION_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ANALYTICS_RETENTION_MS = 400 * 24 * 60 * 60 * 1000;

function installationIdFromRequest(request) {
  const value = request.headers.get('x-threadlens-installation-id') || '';
  return INSTALLATION_ID_PATTERN.test(value) ? value.toLowerCase() : null;
}

async function trackWorkspaceActivity(env, request, workspaceId) {
  const installationId = installationIdFromRequest(request);
  if (!installationId || !env.DB) return;
  const now = Date.now();
  const installationHash = await sha256Hex(installationId);
  const activityDate = new Date(now).toISOString().slice(0, 10);
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO analytics_installations (installation_hash, first_seen_at, last_seen_at) VALUES (?, ?, ?) ON CONFLICT(installation_hash) DO UPDATE SET last_seen_at = excluded.last_seen_at',
    ).bind(installationHash, now, now),
    env.DB.prepare(
      'INSERT INTO workspace_installations (workspace_id, installation_hash, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?) ON CONFLICT(workspace_id, installation_hash) DO UPDATE SET last_seen_at = excluded.last_seen_at',
    ).bind(workspaceId, installationHash, now, now),
    env.DB.prepare(
      'INSERT INTO workspace_activity_daily (workspace_id, installation_hash, activity_date, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(workspace_id, installation_hash, activity_date) DO UPDATE SET last_seen_at = excluded.last_seen_at',
    ).bind(workspaceId, installationHash, activityDate, now, now),
  ]);
  await cleanupExpiredAnalyticsIfDue(env).catch(() => undefined);
}

async function forgetInstallationAnalytics(env, request) {
  const installationId = installationIdFromRequest(request);
  if (!installationId) {
    throw Object.assign(new Error('Identifiant d’installation manquant ou invalide.'), { statusCode: 400 });
  }
  const installationHash = await sha256Hex(installationId);
  await env.DB.prepare(
    'DELETE FROM analytics_installations WHERE installation_hash = ?',
  ).bind(installationHash).run();
}

function secretMatches(expected, supplied) {
  if (typeof expected !== 'string' || typeof supplied !== 'string' || expected.length < 32 || expected.length !== supplied.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= expected.charCodeAt(index) ^ supplied.charCodeAt(index);
  }
  return difference === 0;
}

async function handleAdminMetrics(request, env, origin) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse({ error: 'Origine non autorisée.' }, 403, origin);
  if (request.method !== 'GET') return jsonResponse({ error: 'Méthode non autorisée.' }, 405, origin);
  if (!env.THREADLENS_ANALYTICS_ADMIN_TOKEN) return jsonResponse({ error: 'Endpoint introuvable.' }, 404, origin);
  const supplied = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!secretMatches(env.THREADLENS_ANALYTICS_ADMIN_TOKEN, supplied)) {
    return jsonResponse({ error: 'Accès administrateur refusé.' }, 401, origin);
  }
  if (!env.DB) return jsonResponse({ error: 'La base de données ThreadLens n’est pas configurée.' }, 503, origin);

  try {
    await cleanupExpiredAnalyticsIfDue(env).catch(() => undefined);
    const now = Date.now();
    const [gross, onboarded, activatedWorkspaces, untracked, tracked, activatedInstallations,
      active24h, active7d, active30d, payingWorkspaces, payingInstallations] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS total FROM workspaces').first(),
      env.DB.prepare('SELECT COUNT(*) AS total FROM workspaces WHERE onboarding_completed_at IS NOT NULL').first(),
      env.DB.prepare('SELECT COUNT(*) AS total FROM workspaces WHERE onboarding_completed_at IS NOT NULL AND first_item_saved_at IS NOT NULL').first(),
      env.DB.prepare('SELECT COUNT(*) AS total FROM workspaces w WHERE NOT EXISTS (SELECT 1 FROM workspace_installations wi WHERE wi.workspace_id = w.id)').first(),
      env.DB.prepare('SELECT COUNT(DISTINCT installation_hash) AS total FROM workspace_installations').first(),
      env.DB.prepare("SELECT COUNT(DISTINCT wi.installation_hash) AS total FROM workspace_installations wi INNER JOIN workspaces w ON w.id = wi.workspace_id WHERE w.onboarding_completed_at IS NOT NULL AND w.first_item_saved_at IS NOT NULL").first(),
      env.DB.prepare('SELECT COUNT(DISTINCT installation_hash) AS total FROM workspace_activity_daily WHERE last_seen_at >= ?').bind(now - 24 * 60 * 60 * 1000).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT installation_hash) AS total FROM workspace_activity_daily WHERE last_seen_at >= ?').bind(now - 7 * 24 * 60 * 60 * 1000).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT installation_hash) AS total FROM workspace_activity_daily WHERE last_seen_at >= ?').bind(now - 30 * 24 * 60 * 60 * 1000).first(),
      env.DB.prepare("SELECT COUNT(DISTINCT workspace_id) AS total FROM (SELECT workspace_id FROM workspace_entitlements WHERE status = 'ACTIVE' AND expires_at_ms > ? UNION SELECT workspace_id FROM workspace_subscriptions WHERE subscription_state IN ('ACTIVE', 'SUBSCRIPTION_STATE_ACTIVE') AND expires_at_ms > ?)").bind(now, now).first(),
      env.DB.prepare("SELECT COUNT(DISTINCT wi.installation_hash) AS total FROM workspace_installations wi WHERE wi.workspace_id IN (SELECT workspace_id FROM workspace_entitlements WHERE status = 'ACTIVE' AND expires_at_ms > ? UNION SELECT workspace_id FROM workspace_subscriptions WHERE subscription_state IN ('ACTIVE', 'SUBSCRIPTION_STATE_ACTIVE') AND expires_at_ms > ?)").bind(now, now).first(),
    ]);

    const number = (row) => Number(row?.total || 0);
    return jsonResponse({
      generatedAt: new Date(now).toISOString(),
      definitions: {
        installation: 'Identité aléatoire de première partie, conservée dans IndexedDB après consentement ; son SHA-256 uniquement est conservé côté serveur. Elle représente une installation, pas une personne garantie.',
        activation: 'Un espace est activé lorsque son onboarding est terminé et qu’au moins un premier lien a été sauvegardé. Les installations activées sont les identités consentantes liées à un espace activé.',
        activity: 'Actif = au moins une requête authentifiée sur un espace dans la fenêtre glissante indiquée. Seules les installations ayant accepté les statistiques sont comptées.',
        paid: 'Espaces avec un droit SasPay ou Google Play confirmé, actif et non expiré. Les checkouts en attente et paiements non vérifiés sont exclus.',
        verifiedPeople: 'Le nombre exact de personnes n’est pas mesurable sans une identité volontaire commune (compte ou passkey). Aucun rapprochement par IP ou empreinte d’appareil n’est utilisé.',
      },
      workspaces: {
        gross: number(gross),
        onboarded: number(onboarded),
        activated: number(activatedWorkspaces),
        untracked: number(untracked),
      },
      identities: {
        trackedInstallations: number(tracked),
        activatedInstallations: number(activatedInstallations),
        verifiedPeople: null,
      },
      activeUsers: {
        last24Hours: number(active24h),
        last7Days: number(active7d),
        last30Days: number(active30d),
      },
      paying: {
        activeWorkspaces: number(payingWorkspaces),
        linkedInstallations: number(payingInstallations),
      },
    }, 200, origin);
  } catch {
    return jsonResponse({ error: 'Les métriques ne sont pas disponibles. Vérifie que la migration analytics est appliquée.' }, 503, origin);
  }
}

async function cleanupExpiredAnalyticsIfDue(env) {
  if (!env.DB) return;
  const now = Date.now();
  const claim = await env.DB.prepare(
    "UPDATE analytics_maintenance SET last_run_at = ? WHERE maintenance_key = 'retention' AND last_run_at < ?",
  ).bind(now, now - 24 * 60 * 60 * 1000).run();
  if (Number(claim?.meta?.changes || 0) < 1) return;
  const cutoff = now - ANALYTICS_RETENTION_MS;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM workspace_activity_daily WHERE last_seen_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM workspace_installations WHERE last_seen_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM analytics_installations WHERE last_seen_at < ?').bind(cutoff),
  ]);
}

async function readWorkspaceJson(request) {
  const contentType = String(request.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    throw Object.assign(new Error('Le corps doit être au format JSON.'), { statusCode: 415 });
  }
  const text = await readLimitedBody(request, WORKSPACE_BODY_LIMIT);
  try {
    const value = JSON.parse(text || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Objet JSON attendu.');
    return value;
  } catch {
    throw Object.assign(new Error('Le JSON envoyé est invalide.'), { statusCode: 400 });
  }
}

async function enforceWorkspaceRateLimit(request, env) {
  if (!env.METADATA_LIMITER || !env.DB) return false;
  try {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown-client';
    const [cloudflare, database] = await Promise.all([
      env.METADATA_LIMITER.limit({ key: 'workspace:' + ip }),
      consumeRateLimit(env.DB, 'workspace-auth', ip, 12, 60_000),
    ]);
    return Boolean(cloudflare?.success && database);
  } catch {
    return false;
  }
}

async function getWorkspaceByToken(env, token) {
  if (!env.DB || typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return null;
  const tokenHash = await sha256Hex(token.toLowerCase());
  return env.DB.prepare(
    'SELECT id, created_at, onboarding_completed_at, onboarding_focus, paywall_dismissed_until, plus_interest_at, library_migrated_at, supabase_user_id FROM workspaces WHERE token_hash = ? LIMIT 1',
  ).bind(tokenHash).first();
}

async function verifySupabaseAccessToken(token, env) {
  const supabaseUrl = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const publishableKey = String(env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  if (!supabaseUrl || !publishableKey || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;

  const response = await fetch(supabaseUrl + '/auth/v1/user', {
    method: 'GET',
    headers: {
      apikey: publishableKey,
      authorization: 'Bearer ' + token,
      accept: 'application/json',
    },
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!response || !response.ok) return null;
  const user = await response.json().catch(() => null);
  if (!user || typeof user.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(user.id)) return null;
  return { id: user.id };
}

async function getWorkspaceBySupabaseUserId(env, userId) {
  if (!env.DB || typeof userId !== 'string') return null;
  return env.DB.prepare(
    'SELECT id, created_at, onboarding_completed_at, onboarding_focus, paywall_dismissed_until, plus_interest_at, library_migrated_at, supabase_user_id FROM workspaces WHERE supabase_user_id = ? LIMIT 1',
  ).bind(userId).first();
}

async function authenticateWorkspace(request, env) {
  const value = request.headers.get('authorization') || '';
  const match = /^Bearer (.+)$/.exec(value);
  if (!match) return null;
  const token = match[1];
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    const user = await verifySupabaseAccessToken(token, env);
    return user ? getWorkspaceBySupabaseUserId(env, user.id) : null;
  }
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  return getWorkspaceByToken(env, token);
}

function validateRecord(record) {
  if (!record || typeof record !== 'object' || !RECORD_TYPES.has(record.type)) return null;
  if (typeof record.id !== 'string' || !record.id.trim() || record.id.length > 200) return null;
  let payload;
  try { payload = JSON.stringify(record.data); } catch { return null; }
  if (typeof payload !== 'string' || new TextEncoder().encode(payload).byteLength > 150_000) return null;
  return { type: record.type, id: record.id, payload };
}

function recordsFromLibrary(library) {
  const records = [];
  for (const item of Array.isArray(library.items) ? library.items : []) records.push({ type: 'item', id: item.id, data: item });
  for (const collection of Array.isArray(library.collections) ? library.collections : []) records.push({ type: 'collection', id: collection.id, data: collection });
  for (const relation of Array.isArray(library.relations) ? library.relations : []) records.push({ type: 'relation', id: relation.id, data: relation });
  records.push({ type: 'settings', id: 'settings', data: library.settings || DEFAULT_LIBRARY_SETTINGS });
  records.push({ type: 'history', id: 'history', data: Array.isArray(library.history) ? library.history : [] });
  return records;
}

function libraryFromRows(rows) {
  const library = { items: [], collections: [], relations: [], settings: DEFAULT_LIBRARY_SETTINGS, history: [] };
  for (const row of rows) {
    let payload;
    try { payload = JSON.parse(row.payload_json); } catch { continue; }
    if (row.record_type === 'item') library.items.push(payload);
    else if (row.record_type === 'collection') library.collections.push(payload);
    else if (row.record_type === 'relation') library.relations.push(payload);
    else if (row.record_type === 'settings') library.settings = { ...DEFAULT_LIBRARY_SETTINGS, ...payload };
    else if (row.record_type === 'history' && Array.isArray(payload)) library.history = payload;
  }
  library.items.sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0));
  return library;
}

async function buildSyncQuotaGuard(env, workspaceId, upserts, removals, limits, token) {
  const upsertKeys = JSON.stringify(upserts.map(({ type, id }) => ({ type, id })));
  const removalKeys = JSON.stringify(removals.map(({ type, id }) => ({ type, id })));
  return env.DB.prepare(`
    WITH
      input AS (SELECT ? AS upserts_json, ? AS removals_json, ? AS workspace_id),
      upserted AS (
        SELECT json_extract(u.value, '$.type') AS record_type,
               json_extract(u.value, '$.id') AS record_id
        FROM input AS i, json_each(i.upserts_json) AS u
      ),
      removed AS (
        SELECT json_extract(d.value, '$.type') AS record_type,
               json_extract(d.value, '$.id') AS record_id
        FROM input AS i, json_each(i.removals_json) AS d
      ),
      current_items AS (
        SELECT COUNT(*) AS total
        FROM library_records AS r, input AS i
        WHERE r.workspace_id = i.workspace_id AND r.record_type = 'item'
      ),
      current_collections AS (
        SELECT COUNT(*) AS total
        FROM library_records AS r, input AS i
        WHERE r.workspace_id = i.workspace_id AND r.record_type = 'collection'
      ),
      projected_items AS (
        SELECT r.record_id
        FROM library_records AS r, input AS i
        WHERE r.workspace_id = i.workspace_id
          AND r.record_type = 'item'
          AND NOT EXISTS (
            SELECT 1 FROM upserted AS u
            WHERE u.record_type = 'item' AND u.record_id = r.record_id
          )
          AND NOT EXISTS (
            SELECT 1 FROM removed AS d
            WHERE d.record_type = 'item' AND d.record_id = r.record_id
          )
        UNION
        SELECT u.record_id FROM upserted AS u
        WHERE u.record_type = 'item'
          AND NOT EXISTS (SELECT 1 FROM removed AS d WHERE d.record_type = 'item' AND d.record_id = u.record_id)
      ),
      projected_collections AS (
        SELECT r.record_id
        FROM library_records AS r, input AS i
        WHERE r.workspace_id = i.workspace_id
          AND r.record_type = 'collection'
          AND NOT EXISTS (
            SELECT 1 FROM upserted AS u
            WHERE u.record_type = 'collection' AND u.record_id = r.record_id
          )
          AND NOT EXISTS (
            SELECT 1 FROM removed AS d
            WHERE d.record_type = 'collection' AND d.record_id = r.record_id
          )
        UNION
        SELECT u.record_id FROM upserted AS u
        WHERE u.record_type = 'collection'
          AND NOT EXISTS (SELECT 1 FROM removed AS d WHERE d.record_type = 'collection' AND d.record_id = u.record_id)
      )
    UPDATE workspaces
    SET quota_guard_token = ?
    WHERE id = ?
      AND (
        (SELECT COUNT(*) FROM projected_items) <= ?
        OR (SELECT COUNT(*) FROM projected_items) <= (SELECT total FROM current_items)
      )
      AND (
        (SELECT COUNT(*) FROM projected_collections) <= ?
        OR (SELECT COUNT(*) FROM projected_collections) <= (SELECT total FROM current_collections)
      )
  `).bind(upsertKeys, removalKeys, workspaceId, token, workspaceId, limits.items, limits.collections);
}

async function writeRecords(env, workspaceId, upserts, removals = [], limits) {
  const now = Date.now();
  const quotaGuardToken = crypto.randomUUID();
  const statements = [
    await buildSyncQuotaGuard(env, workspaceId, upserts, removals, limits, quotaGuardToken),
  ];
  for (const record of upserts) {
    statements.push(env.DB.prepare(
      'INSERT INTO library_records (workspace_id, record_type, record_id, payload_json, updated_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workspaces WHERE id = ? AND quota_guard_token = ?) ON CONFLICT(workspace_id, record_type, record_id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at',
    ).bind(workspaceId, record.type, record.id, record.payload, now, workspaceId, quotaGuardToken));
  }
  for (const record of removals) {
    statements.push(env.DB.prepare(
      'DELETE FROM library_records WHERE workspace_id = ? AND record_type = ? AND record_id = ? AND EXISTS (SELECT 1 FROM workspaces WHERE id = ? AND quota_guard_token = ?)',
    ).bind(workspaceId, record.type, record.id, workspaceId, quotaGuardToken));
  }
  if (upserts.some((record) => record.type === 'item')) {
    statements.push(env.DB.prepare(
      'UPDATE workspaces SET first_item_saved_at = ? WHERE id = ? AND first_item_saved_at IS NULL AND quota_guard_token = ?',
    ).bind(now, workspaceId, quotaGuardToken));
  }
  const result = await env.DB.batch(statements);
  return Number(result?.[0]?.meta?.changes || 0) > 0;
}

async function loadQuotaRows(env, workspaceId) {
  const result = await env.DB.prepare(
    "SELECT record_type, record_id FROM library_records WHERE workspace_id = ? AND record_type IN ('item', 'collection')",
  ).bind(workspaceId).all();
  return result.results || [];
}

async function checkProjectedQuota(env, workspaceId, upserts, removals, limits) {
  const currentRows = await loadQuotaRows(env, workspaceId);
  const current = new Map(currentRows.map((row) => [row.record_type + ':' + row.record_id, row.record_type]));
  const projected = new Map(current);
  for (const record of upserts) {
    if (record.type === 'item' || record.type === 'collection') projected.set(record.type + ':' + record.id, record.type);
  }
  for (const record of removals) {
    if (record.type === 'item' || record.type === 'collection') projected.delete(record.type + ':' + record.id);
  }
  const count = (map, type) => [...map.values()].filter((value) => value === type).length;
  const before = { items: count(current, 'item'), collections: count(current, 'collection') };
  const after = { items: count(projected, 'item'), collections: count(projected, 'collection') };
  const exceedsItems = after.items > limits.items && after.items > before.items;
  const exceedsCollections = after.collections > limits.collections && after.collections > before.collections;
  if (exceedsItems || exceedsCollections) {
    return {
      allowed: false,
      before,
      after,
      limits,
      error: exceedsItems
        ? 'Limite de contenus atteinte pour cette formule. Supprime un ancien contenu ou passe à une formule supérieure.'
        : 'Limite de collections atteinte pour cette formule. Supprime une collection ou passe à une formule supérieure.',
    };
  }
  return { allowed: true, before, after, limits };
}

async function getStoredSubscription(env, workspaceId) {
  return env.DB.prepare(
    'SELECT workspace_id, plan, starts_at_ms, expires_at_ms, status, last_payment_id FROM workspace_entitlements WHERE workspace_id = ? LIMIT 1',
  ).bind(workspaceId).first();
}

function billingSummary(env, entitlement) {
  const expiry = entitlement?.expires_at_ms == null ? null : Number(entitlement.expires_at_ms);
  const active = Boolean(
    entitlement &&
    expiry !== null &&
    expiry > Date.now() &&
    entitlement.status === 'ACTIVE' &&
    (entitlement.plan === 'plus' || entitlement.plan === 'pro'),
  );
  const plan = active ? entitlement.plan : 'free';
  const limits = PLAN_LIMITS[plan];
  return {
    plan,
    expiresAt: expiry,
    subscriptionState: active ? 'ACTIVE' : entitlement ? 'EXPIRED' : null,
    autoRenewing: false,
    renewsManually: true,
    billingAvailable: isSasPayConfigured(env),
    currency: 'XOF',
    maxItems: limits.items,
    maxCollections: limits.collections,
  };
}

async function handleWorkspaceApi(request, env, origin, pathname) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse({ error: 'Origine non autorisée.' }, 403, origin);
  if (request.method === 'OPTIONS') return jsonResponse({}, 204, origin);
  if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'PATCH' && request.method !== 'DELETE') {
    return jsonResponse({ error: 'Méthode non autorisée.' }, 405, origin);
  }
  if (!env.DB) return jsonResponse({ error: 'La base de données ThreadLens n’est pas configurée.' }, 503, origin);

  try {
    if (pathname === '/api/workspace/create' || pathname === '/api/workspace/access' || pathname === '/api/workspace/link') {
      if (request.method !== 'POST') return jsonResponse({ error: 'Méthode non autorisée.' }, 405, origin);
      if (!(await enforceWorkspaceRateLimit(request, env))) {
        return jsonResponse({ error: 'Trop de demandes. Réessaie dans une minute.' }, 429, origin);
      }
      const body = await readWorkspaceJson(request);
      const authorization = request.headers.get('authorization') || '';
      const bearer = /^Bearer (.+)$/.exec(authorization)?.[1] || '';
      const supabaseUser = await verifySupabaseAccessToken(bearer, env);
      if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(bearer) && !supabaseUser) {
        return jsonResponse({ error: 'Session Supabase invalide ou expirée. Reconnecte-toi.' }, 401, origin);
      }

      if (pathname === '/api/workspace/link') {
        if (!supabaseUser) return jsonResponse({ error: 'Connecte-toi avec ton compte ThreadLens avant de rattacher une bibliothèque.' }, 401, origin);
        const legacyToken = typeof body.legacyToken === 'string' ? body.legacyToken.toLowerCase() : '';
        const legacyWorkspace = await getWorkspaceByToken(env, legacyToken);
        if (!legacyWorkspace) return jsonResponse({ error: 'Clé de bibliothèque invalide.' }, 401, origin);
        if (legacyWorkspace.supabase_user_id && legacyWorkspace.supabase_user_id !== supabaseUser.id) {
          return jsonResponse({ error: 'Cette bibliothèque est déjà liée à un autre compte. Aucun contenu n’a été déplacé.' }, 409, origin);
        }
        try {
          await env.DB.prepare(
            'UPDATE workspaces SET supabase_user_id = ?, updated_at = ? WHERE id = ? AND (supabase_user_id IS NULL OR supabase_user_id = ?)',
          ).bind(supabaseUser.id, Date.now(), legacyWorkspace.id, supabaseUser.id).run();
        } catch {
          return jsonResponse({ error: 'Cette bibliothèque ne peut pas être rattachée à ce compte. Vérifie le compte propriétaire.' }, 409, origin);
        }
        const linked = await getWorkspaceBySupabaseUserId(env, supabaseUser.id);
        if (!linked || linked.id !== legacyWorkspace.id) {
          return jsonResponse({ error: 'Cette bibliothèque est déjà liée à un autre compte. Aucun contenu n’a été déplacé.' }, 409, origin);
        }
        await trackWorkspaceActivity(env, request, linked.id).catch(() => undefined);
        return jsonResponse({ credentials: { id: linked.id, token: '' }, profile: workspaceProfile(linked) }, 200, origin);
      }

      if (pathname.endsWith('/create')) {
        if (supabaseUser) {
          let row = await getWorkspaceBySupabaseUserId(env, supabaseUser.id);
          if (!row) {
            const id = crypto.randomUUID();
            const inaccessibleLegacyToken = makeWorkspaceToken();
            const tokenHash = await sha256Hex(inaccessibleLegacyToken);
            const now = Date.now();
            try {
              await env.DB.prepare(
                'INSERT INTO workspaces (id, token_hash, created_at, updated_at, supabase_user_id) VALUES (?, ?, ?, ?, ?)',
              ).bind(id, tokenHash, now, now, supabaseUser.id).run();
            } catch {
              // Another login tab may have provisioned the same user's workspace.
            }
            row = await getWorkspaceBySupabaseUserId(env, supabaseUser.id);
          }
          if (!row) return jsonResponse({ error: 'Impossible de créer ta bibliothèque. Réessaie.' }, 503, origin);
          await trackWorkspaceActivity(env, request, row.id).catch(() => undefined);
          return jsonResponse({ credentials: { id: row.id, token: '' }, profile: workspaceProfile(row) }, 200, origin);
        }

        const id = crypto.randomUUID();
        const token = makeWorkspaceToken();
        const tokenHash = await sha256Hex(token);
        const now = Date.now();
        await env.DB.prepare(
          'INSERT INTO workspaces (id, token_hash, created_at, updated_at) VALUES (?, ?, ?, ?)',
        ).bind(id, tokenHash, now, now).run();
        const row = await env.DB.prepare(
          'SELECT id, created_at, onboarding_completed_at, onboarding_focus, paywall_dismissed_until, plus_interest_at, library_migrated_at, supabase_user_id FROM workspaces WHERE id = ?',
        ).bind(id).first();
        await trackWorkspaceActivity(env, request, id).catch(() => undefined);
        return jsonResponse({ credentials: { id, token }, profile: workspaceProfile(row) }, 201, origin);
      }

      const token = typeof body.token === 'string' ? body.token.toLowerCase() : '';
      const row = await getWorkspaceByToken(env, token);
      if (!row) return jsonResponse({ error: 'Clé de bibliothèque invalide.' }, 401, origin);
      if (supabaseUser) {
        if (row.supabase_user_id && row.supabase_user_id !== supabaseUser.id) {
          return jsonResponse({ error: 'Cette bibliothèque est déjà liée à un autre compte. Aucun contenu n’a été déplacé.' }, 409, origin);
        }
        try {
          await env.DB.prepare(
            'UPDATE workspaces SET supabase_user_id = ?, updated_at = ? WHERE id = ? AND (supabase_user_id IS NULL OR supabase_user_id = ?)',
          ).bind(supabaseUser.id, Date.now(), row.id, supabaseUser.id).run();
        } catch {
          return jsonResponse({ error: 'Cette bibliothèque ne peut pas être rattachée à ce compte.' }, 409, origin);
        }
        const linked = await getWorkspaceBySupabaseUserId(env, supabaseUser.id);
        if (!linked || linked.id !== row.id) return jsonResponse({ error: 'Cette bibliothèque est déjà liée à un autre compte.' }, 409, origin);
        return jsonResponse({ credentials: { id: linked.id, token: '' }, profile: workspaceProfile(linked) }, 200, origin);
      }
      await trackWorkspaceActivity(env, request, row.id).catch(() => undefined);
      return jsonResponse({ credentials: { id: row.id, token }, profile: workspaceProfile(row) }, 200, origin);
    }

    const workspace = await authenticateWorkspace(request, env);
    if (!workspace) return jsonResponse({ error: 'Clé de bibliothèque manquante ou invalide.' }, 401, origin);

    const clientIp = request.headers.get('cf-connecting-ip') || 'unknown-client';
    if ((pathname === '/api/library/sync' || pathname === '/api/library/replace') && request.method === 'POST') {
      const workspaceAllowed = await consumeRateLimit(env.DB, 'library-write-workspace', workspace.id, 60, 60_000);
      const ipAllowed = workspaceAllowed && await consumeRateLimit(env.DB, 'library-write-ip', clientIp, 180, 60_000);
      if (!workspaceAllowed || !ipAllowed) {
        return jsonResponse({ error: 'Trop de modifications. Réessaie dans une minute.' }, 429, origin);
      }
    }
    if ((pathname === '/api/billing/checkout' || pathname === '/api/billing/confirm') && request.method === 'POST') {
      const workspaceAllowed = await consumeRateLimit(env.DB, 'billing-workspace', workspace.id, 6, 60_000);
      const ipAllowed = workspaceAllowed && await consumeRateLimit(env.DB, 'billing-ip', clientIp, 20, 60_000);
      if (!workspaceAllowed || !ipAllowed) {
        return jsonResponse({ error: 'Trop de demandes de paiement. Réessaie dans une minute.' }, 429, origin);
      }
    }

    if (pathname === '/api/analytics/consent' && request.method === 'DELETE') {
      try {
        await forgetInstallationAnalytics(env, request);
        return jsonResponse({ ok: true }, 200, origin);
      } catch (error) {
        const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
        return jsonResponse({ error: status >= 500 ? 'Suppression de la mesure impossible pour le moment.' : error.message }, status, origin);
      }
    }

    await trackWorkspaceActivity(env, request, workspace.id).catch(() => undefined);

    if (pathname.startsWith('/api/billing/')) {
      return handleSasPayApi({ request, env, origin, pathname, workspace, jsonResponse, readWorkspaceJson });
    }

    if (pathname === '/api/workspace' && request.method === 'GET') {
      return jsonResponse({ profile: workspaceProfile(workspace) }, 200, origin);
    }

    if (pathname === '/api/workspace' && request.method === 'DELETE') {
      const [entitlement, payment] = await Promise.all([
        env.DB.prepare('SELECT workspace_id FROM workspace_entitlements WHERE workspace_id = ? LIMIT 1').bind(workspace.id).first(),
        env.DB.prepare('SELECT id FROM workspace_payments WHERE workspace_id = ? LIMIT 1').bind(workspace.id).first(),
      ]);
      if (entitlement || payment) {
        return jsonResponse({
          error: 'Cet espace possède un abonnement ou un historique de paiement. Utilise la réinitialisation de la bibliothèque pour effacer les contenus sans perdre tes droits.',
          code: 'BILLING_RECORDS_PROTECTED',
        }, 409, origin);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM library_records WHERE workspace_id = ?').bind(workspace.id),
        env.DB.prepare('DELETE FROM workspaces WHERE id = ?').bind(workspace.id),
      ]);
      return jsonResponse({ ok: true }, 200, origin);
    }

    if (pathname === '/api/workspace' && request.method === 'PATCH') {
      const body = await readWorkspaceJson(request);
      const assignments = ['updated_at = ?'];
      const params = [Date.now()];
      if (Object.prototype.hasOwnProperty.call(body, 'onboardingFocus')) {
        const focus = typeof body.onboardingFocus === 'string' ? body.onboardingFocus.trim().slice(0, 60) : '';
        assignments.push('onboarding_focus = ?');
        params.push(focus || null);
      }
      if (body.onboardingCompleted === true) {
        assignments.push('onboarding_completed_at = COALESCE(onboarding_completed_at, ?)');
        params.push(Date.now());
      }
      if (Number.isFinite(body.paywallDismissedUntil)) {
        assignments.push('paywall_dismissed_until = ?');
        params.push(Math.max(0, Math.floor(body.paywallDismissedUntil)));
      }
      if (body.plusInterest === true) {
        assignments.push('plus_interest_at = COALESCE(plus_interest_at, ?)');
        params.push(Date.now());
      }
      params.push(workspace.id);
      await env.DB.prepare('UPDATE workspaces SET ' + assignments.join(', ') + ' WHERE id = ?').bind(...params).run();
      const row = await env.DB.prepare(
        'SELECT id, created_at, onboarding_completed_at, onboarding_focus, paywall_dismissed_until, plus_interest_at FROM workspaces WHERE id = ?',
      ).bind(workspace.id).first();
      return jsonResponse({ profile: workspaceProfile(row) }, 200, origin);
    }

    if (pathname === '/api/library' && request.method === 'GET') {
      const result = await env.DB.prepare(
        'SELECT record_type, record_id, payload_json FROM library_records WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT ' + MAX_LIBRARY_RESPONSE_RECORDS,
      ).bind(workspace.id).all();
      return jsonResponse({ library: libraryFromRows(result.results || []) }, 200, origin);
    }

    if (pathname === '/api/library/sync' && request.method === 'POST') {
      const body = await readWorkspaceJson(request);
      const rawUpserts = Array.isArray(body.upsert) ? body.upsert : [];
      const rawRemovals = Array.isArray(body.remove) ? body.remove : [];
      if (rawUpserts.length > 250 || rawRemovals.length > 300) {
        return jsonResponse({ error: 'Trop de modifications dans une seule synchronisation.' }, 413, origin);
      }
      const upserts = rawUpserts.map(validateRecord);
      const removals = rawRemovals.map((r) => r && RECORD_TYPES.has(r.type) && typeof r.id === 'string' && r.id.length <= 200
        ? { type: r.type, id: r.id } : null);
      if (upserts.some((r) => !r) || removals.some((r) => !r)) {
        return jsonResponse({ error: 'Une ou plusieurs données sont invalides.' }, 400, origin);
      }
      const subscription = await getStoredSubscription(env, workspace.id);
      const currentBilling = billingSummary(env, subscription);
      const quota = await checkProjectedQuota(env, workspace.id, upserts, removals, PLAN_LIMITS[currentBilling.plan]);
      if (!quota.allowed) {
        return jsonResponse({
          error: quota.error,
          code: 'QUOTA_EXCEEDED',
          plan: currentBilling.plan,
          limits: quota.limits,
          usage: quota.after,
        }, 409, origin);
      }
      const written = await writeRecords(env, workspace.id, upserts, removals, PLAN_LIMITS[currentBilling.plan]);
      if (!written) {
        return jsonResponse({
          error: 'Les quotas ont changé pendant cette synchronisation. Supprime un contenu ou passe à une formule supérieure.',
          code: 'QUOTA_EXCEEDED',
          plan: currentBilling.plan,
          limits: PLAN_LIMITS[currentBilling.plan],
          usage: quota.after,
        }, 409, origin);
      }
      return jsonResponse({ ok: true, saved: upserts.length, removed: removals.length }, 200, origin);
    }

    if (pathname === '/api/library/replace' && request.method === 'POST') {
      const body = await readWorkspaceJson(request);
      const rawLibrary = {
        items: Array.isArray(body.items) ? body.items : [],
        collections: Array.isArray(body.collections) ? body.collections : [],
        relations: Array.isArray(body.relations) ? body.relations : [],
        settings: body.settings || DEFAULT_LIBRARY_SETTINGS,
        history: Array.isArray(body.history) ? body.history : [],
      };
      const records = recordsFromLibrary(rawLibrary).map(validateRecord);
      if (records.length > MAX_LIBRARY_RECORDS || records.some((r) => !r)) {
        return jsonResponse({ error: 'La bibliothèque dépasse la limite de migration ou contient une donnée invalide.' }, 413, origin);
      }
      const existingQuotaRows = await loadQuotaRows(env, workspace.id);
      const isFirstLocalMigration = Number(workspace.created_at) < LEGACY_QUOTA_POLICY_START_MS && workspace.library_migrated_at == null && existingQuotaRows.length === 0;
      const subscription = await getStoredSubscription(env, workspace.id);
      const currentBilling = billingSummary(env, subscription);
      const currentUsage = {
        items: existingQuotaRows.filter((row) => row.record_type === 'item').length,
        collections: existingQuotaRows.filter((row) => row.record_type === 'collection').length,
      };
      const incomingUsage = {
        items: records.filter((record) => record.type === 'item').length,
        collections: records.filter((record) => record.type === 'collection').length,
      };
      const activeLimits = PLAN_LIMITS[currentBilling.plan];
      const overItemQuota = incomingUsage.items > activeLimits.items && incomingUsage.items > currentUsage.items;
      const overCollectionQuota = incomingUsage.collections > activeLimits.collections && incomingUsage.collections > currentUsage.collections;
      if (!isFirstLocalMigration && (overItemQuota || overCollectionQuota)) {
        return jsonResponse({
          error: overItemQuota
            ? 'Limite de contenus atteinte pour cette formule. Supprime un ancien contenu ou passe à une formule supérieure.'
            : 'Limite de collections atteinte pour cette formule. Supprime une collection ou passe à une formule supérieure.',
          code: 'QUOTA_EXCEEDED',
          plan: currentBilling.plan,
          limits: activeLimits,
          usage: incomingUsage,
        }, 409, origin);
      }
      const quotaGuardToken = crypto.randomUUID();
      const replacedAt = Date.now();
      const guard = env.DB.prepare(`
        UPDATE workspaces
        SET quota_guard_token = ?
        WHERE id = ?
          AND (
            (
              created_at < ?
              AND library_migrated_at IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM library_records
                WHERE workspace_id = ? AND record_type IN ('item', 'collection')
              )
            )
            OR (
              (? <= ? OR ? <= (
                SELECT COUNT(*) FROM library_records
                WHERE workspace_id = ? AND record_type = 'item'
              ))
              AND
              (? <= ? OR ? <= (
                SELECT COUNT(*) FROM library_records
                WHERE workspace_id = ? AND record_type = 'collection'
              ))
            )
          )
      `).bind(
        quotaGuardToken, workspace.id, LEGACY_QUOTA_POLICY_START_MS, workspace.id,
        incomingUsage.items, activeLimits.items, incomingUsage.items, workspace.id,
        incomingUsage.collections, activeLimits.collections, incomingUsage.collections, workspace.id,
      );
      const statements = [
        guard,
        env.DB.prepare(
          'DELETE FROM library_records WHERE workspace_id = ? AND EXISTS (SELECT 1 FROM workspaces WHERE id = ? AND quota_guard_token = ?)',
        ).bind(workspace.id, workspace.id, quotaGuardToken),
        ...records.map((record) => env.DB.prepare(
          'INSERT INTO library_records (workspace_id, record_type, record_id, payload_json, updated_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workspaces WHERE id = ? AND quota_guard_token = ?)',
        ).bind(workspace.id, record.type, record.id, record.payload, replacedAt, workspace.id, quotaGuardToken)),
        env.DB.prepare(
          'UPDATE workspaces SET updated_at = ?, library_migrated_at = COALESCE(library_migrated_at, ?) WHERE id = ? AND quota_guard_token = ?',
        ).bind(replacedAt, replacedAt, workspace.id, quotaGuardToken),
      ];
      if (incomingUsage.items > 0) {
        statements.push(env.DB.prepare(
          'UPDATE workspaces SET first_item_saved_at = ? WHERE id = ? AND first_item_saved_at IS NULL AND quota_guard_token = ?',
        ).bind(replacedAt, workspace.id, quotaGuardToken));
      }
      const results = await env.DB.batch(statements);
      if (Number(results?.[0]?.meta?.changes || 0) < 1) {
        return jsonResponse({
          error: 'La bibliothèque dépasse le quota autorisé ou a déjà été migrée. Conserve les contenus existants ou passe à une formule supérieure.',
          code: 'QUOTA_EXCEEDED',
          plan: currentBilling.plan,
          limits: activeLimits,
          usage: incomingUsage,
        }, 409, origin);
      }
      return jsonResponse({ ok: true, saved: records.length }, 200, origin);
    }

    if (pathname === '/api/library' && request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM library_records WHERE workspace_id = ?').bind(workspace.id).run();
      await env.DB.prepare('UPDATE workspaces SET updated_at = ? WHERE id = ?').bind(Date.now(), workspace.id).run();
      return jsonResponse({ ok: true }, 200, origin);
    }

    return jsonResponse({ error: 'Endpoint introuvable.' }, 404, origin);
  } catch (error) {
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
    const message = error instanceof Error ? error.message : 'Erreur de traitement.';
    return jsonResponse({ error: status >= 500 ? 'Service temporairement indisponible.' : message }, status, origin);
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

  if (url.pathname === '/api/billing/plans') {
    if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse({ error: 'Origine non autorisée.' }, 403);
    if (request.method === 'OPTIONS') return jsonResponse({}, 204, origin);
    if (request.method !== 'GET') return jsonResponse({ error: 'Méthode non autorisée.' }, 405, origin);
    try {
      return jsonResponse(getPublicSasPayPlans(env), 200, origin);
    } catch {
      return jsonResponse({ error: 'Les tarifs ne sont pas disponibles pour le moment.' }, 503, origin);
    }
  }

  if (url.pathname === '/robots.txt' || url.pathname === '/sitemap.xml') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', {
        status: 405,
        headers: securityHeaders(new Headers({ allow: 'GET, HEAD' })),
      });
    }
    return url.pathname === '/robots.txt'
      ? indexingResponse(request, ROBOTS_TXT, 'text/plain; charset=utf-8')
      : indexingResponse(request, SITEMAP_XML, 'application/xml; charset=utf-8');
  }

  if (url.pathname === '/readyz') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ status: 'method_not_allowed' }, 405);
    }
    if (!env.DB) return jsonResponse({ status: 'not_ready', service: 'threadlens', reason: 'database_unavailable' }, 503);
    if (!env.METADATA_LIMITER) return jsonResponse({ status: 'not_ready', service: 'threadlens', reason: 'metadata_limiter_unavailable' }, 503);
    try {
      const limiterProbe = await env.METADATA_LIMITER.limit({ key: 'readiness:' + crypto.randomUUID() });
      if (!limiterProbe?.success) {
        return jsonResponse({ status: 'not_ready', service: 'threadlens', reason: 'metadata_limiter_unavailable' }, 503);
      }
    } catch {
      return jsonResponse({ status: 'not_ready', service: 'threadlens', reason: 'metadata_limiter_unavailable' }, 503);
    }
    try {
      await env.DB.prepare('SELECT first_item_saved_at, supabase_user_id, quota_guard_token, library_migrated_at FROM workspaces LIMIT 0').all();
      await env.DB.prepare('SELECT rate_key, window_started_at_ms, request_count, expires_at_ms FROM api_rate_limits LIMIT 0').all();
      await env.DB.prepare('SELECT invoice_id, workspace_id, consumed_at_ms FROM workspace_consumed_payments LIMIT 0').all();
      await env.DB.prepare('SELECT installation_hash FROM analytics_installations LIMIT 0').all();
      await env.DB.prepare('SELECT last_seen_at FROM workspace_activity_daily LIMIT 0').all();
      return jsonResponse({ status: 'ready', service: 'threadlens', schema: 6 }, 200);
    } catch {
      return jsonResponse({ status: 'not_ready', service: 'threadlens', reason: 'schema_mismatch' }, 503);
    }
  }

  if (url.pathname === '/healthz') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ status: 'method_not_allowed' }, 405);
    }
    return request.method === 'HEAD'
      ? new Response(null, { status: 200, headers: securityHeaders(new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })) })
      : jsonResponse({ status: 'ok', service: 'threadlens', version: VERSION }, 200);
  }
  if (url.pathname === '/api/metadata') return handleMetadata(request, env, origin);
  if (url.pathname === '/api/admin/metrics') return handleAdminMetrics(request, env, origin);
  if (url.pathname.startsWith('/api/workspace') || url.pathname.startsWith('/api/library') || url.pathname.startsWith('/api/billing') || url.pathname === '/api/analytics/consent') {
    return handleWorkspaceApi(request, env, origin, url.pathname);
  }
  if (url.pathname.startsWith('/api/')) return jsonResponse({ error: 'Endpoint introuvable.' }, 404, origin);

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: securityHeaders(new Headers({ allow: 'GET, HEAD' })) });
  }

  if (!env.ASSETS) return new Response('Static assets binding is not configured.', { status: 503, headers: securityHeaders(new Headers({ 'cache-control': 'no-store' })) });
  // Let the Workers Assets binding handle directory indexes and canonical trailing-slash redirects.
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
