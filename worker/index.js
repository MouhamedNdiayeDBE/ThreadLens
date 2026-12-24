import { extractPageMetadata } from './metadata.js';

const VERSION = '0.3.0';
const MAX_BODY_BYTES = 8_192;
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


const WORKSPACE_BODY_LIMIT = 8_388_608;
const RECORD_TYPES = new Set(['item', 'collection', 'relation', 'settings', 'history']);
const MAX_LIBRARY_RECORDS = 12_000;
const MAX_LIBRARY_RESPONSE_RECORDS = 12_000;
const DEFAULT_LIBRARY_SETTINGS = { viewMode: 'cards', saveSearchHistory: true, theme: 'light' };
const PLAN_LIMITS = {
  free: { items: 100, collections: 3 },
  plus: { items: 1_000, collections: 30 },
  pro: { items: 5_000, collections: 100 },
};
const GOOGLE_PLAY_PRODUCTS = {
  threadlens_plus: 'plus',
  threadlens_pro: 'pro',
};
const GOOGLE_PLAY_DEFAULT_PACKAGE = 'com.scholasync.threadlens';
const GOOGLE_PLAY_BASE_PLAN_ID = 'monthly';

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
  if (!env.METADATA_LIMITER) return false;
  try {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown-client';
    const result = await env.METADATA_LIMITER.limit({ key: 'workspace:' + ip });
    return Boolean(result.success);
  } catch {
    return false;
  }
}

async function getWorkspaceByToken(env, token) {
  if (!env.DB || typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return null;
  const tokenHash = await sha256Hex(token.toLowerCase());
  return env.DB.prepare(
    'SELECT id, created_at, onboarding_completed_at, onboarding_focus, paywall_dismissed_until, plus_interest_at, library_migrated_at FROM workspaces WHERE token_hash = ? LIMIT 1',
  ).bind(tokenHash).first();
}

async function authenticateWorkspace(request, env) {
  const value = request.headers.get('authorization') || '';
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(value);
  if (!match) return null;
  return getWorkspaceByToken(env, match[1]);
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

async function writeRecords(env, workspaceId, upserts, removals = []) {
  const now = Date.now();
  const statements = [];
  for (const record of upserts) {
    statements.push(env.DB.prepare(
      'INSERT INTO library_records (workspace_id, record_type, record_id, payload_json, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(workspace_id, record_type, record_id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at',
    ).bind(workspaceId, record.type, record.id, record.payload, now));
  }
  for (const record of removals) {
    statements.push(env.DB.prepare(
      'DELETE FROM library_records WHERE workspace_id = ? AND record_type = ? AND record_id = ?',
    ).bind(workspaceId, record.type, record.id));
  }
  if (statements.length) await env.DB.batch(statements);
}

async function loadQuotaRows(env, workspaceId) {
  const result = await env.DB.prepare(
    "SELECT record_type, record_id FROM library_records WHERE workspace_id = ? AND record_type IN ('item', 'collection')",
  ).bind(workspaceId).all();
  return result.results || [];
}

async function checkProjectedQuota(env, workspaceId, upserts, removals, limits, allowLegacyMigration = false) {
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
  if (!allowLegacyMigration && (exceedsItems || exceedsCollections)) {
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
    'SELECT plan, product_id, purchase_token_hash, purchase_token_encrypted, subscription_state, expires_at_ms, auto_renewing, order_id FROM workspace_subscriptions WHERE workspace_id = ? LIMIT 1',
  ).bind(workspaceId).first();
}

function billingSummary(env, subscription) {
  const expiry = subscription?.expires_at_ms == null ? null : Number(subscription.expires_at_ms);
  const state = subscription?.subscription_state ?? null;
  const storeConfigured = Boolean(env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON && env.GOOGLE_PLAY_TOKEN_ENCRYPTION_KEY);
  const entitled = Boolean(
    subscription &&
    expiry !== null &&
    expiry > Date.now() &&
    ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED'].includes(state),
  );
  const plan = entitled && (subscription.plan === 'plus' || subscription.plan === 'pro') ? subscription.plan : 'free';
  const limits = PLAN_LIMITS[plan];
  return {
    plan,
    expiresAt: expiry,
    subscriptionState: state,
    autoRenewing: entitled && Boolean(subscription.auto_renewing),
    billingAvailable: storeConfigured,
    maxItems: limits.items,
    maxCollections: limits.collections,
  };
}

function base64Url(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_');
}

function decodeBase64(value) {
  const normalized = String(value).replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function googlePlayTokenEncryptionKey(env) {
  if (!env.GOOGLE_PLAY_TOKEN_ENCRYPTION_KEY) {
    throw Object.assign(new Error('La clé de chiffrement des jetons Google Play n’est pas configurée.'), { statusCode: 503 });
  }
  const raw = decodeBase64(env.GOOGLE_PLAY_TOKEN_ENCRYPTION_KEY);
  if (raw.byteLength !== 32) {
    throw Object.assign(new Error('La clé de chiffrement Google Play doit contenir 32 octets encodés en Base64.'), { statusCode: 503 });
  }
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encryptGooglePlayToken(env, purchaseToken) {
  const key = await googlePlayTokenEncryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(purchaseToken),
  );
  return base64Url(iv) + '.' + base64Url(new Uint8Array(encrypted));
}

async function decryptGooglePlayToken(env, encryptedValue) {
  const [encodedIv, encodedPayload, extra] = String(encryptedValue || '').split('.');
  if (!encodedIv || !encodedPayload || extra) {
    throw Object.assign(new Error('Le jeton Google Play chiffré est invalide.'), { statusCode: 503 });
  }
  const key = await googlePlayTokenEncryptionKey(env);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decodeBase64(encodedIv) },
    key,
    decodeBase64(encodedPayload),
  );
  return new TextDecoder().decode(decrypted);
}

async function getGooglePlayAccessToken(env) {
  if (!env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) {
    throw Object.assign(new Error('La validation Google Play n’est pas configurée côté serveur.'), { statusCode: 503 });
  }
  let account;
  try { account = JSON.parse(env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON); }
  catch { throw Object.assign(new Error('La configuration du compte de service Google Play est invalide.'), { statusCode: 503 }); }
  if (!account?.client_email || !account?.private_key) {
    throw Object.assign(new Error('La configuration du compte de service Google Play est incomplète.'), { statusCode: 503 });
  }

  const privateKey = String(account.private_key)
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\\s/g, '');
  const der = Uint8Array.from(atob(privateKey), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = await base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = await base64Url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: issuedAt,
    exp: issuedAt + 3_600,
  }));
  const unsigned = header + '.' + payload;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + '.' + await base64Url(new Uint8Array(signature));

  let response;
  try {
    response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
  } catch {
    throw Object.assign(new Error('Le service de validation Google Play est injoignable.'), { statusCode: 502 });
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.access_token !== 'string') {
    throw Object.assign(new Error('Google Play n’a pas accepté les identifiants du serveur.'), { statusCode: 502 });
  }
  return result.access_token;
}

async function verifyGooglePlayPurchase(env, productId, purchaseToken, expectedWorkspaceId, allowInactive = false) {
  const plan = GOOGLE_PLAY_PRODUCTS[productId];
  if (!plan) throw Object.assign(new Error('Identifiant de produit Google Play inconnu.'), { statusCode: 400 });
  if (typeof expectedWorkspaceId !== 'string' || !expectedWorkspaceId) {
    throw Object.assign(new Error('Espace ThreadLens manquant pour associer cet achat.'), { statusCode: 400 });
  }
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 10 || purchaseToken.length > 2_048) {
    throw Object.assign(new Error('Jeton d’achat Google Play invalide.'), { statusCode: 400 });
  }
  const accessToken = await getGooglePlayAccessToken(env);
  const packageName = env.GOOGLE_PLAY_PACKAGE_NAME || GOOGLE_PLAY_DEFAULT_PACKAGE;
  const endpoint = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' +
    encodeURIComponent(packageName) + '/purchases/subscriptionsv2/tokens/' + encodeURIComponent(purchaseToken);
  let response;
  try {
    response = await fetch(endpoint, { headers: { authorization: 'Bearer ' + accessToken, accept: 'application/json' } });
  } catch {
    throw Object.assign(new Error('L’API Google Play est temporairement injoignable.'), { statusCode: 502 });
  }
  const purchase = await response.json().catch(() => ({}));
  if (response.status === 404 || response.status === 400) {
    throw Object.assign(new Error('Jeton d’achat Google Play invalide ou introuvable.'), { statusCode: 400 });
  }
  if (!response.ok) {
    throw Object.assign(new Error('Google Play n’a pas pu confirmer cet achat.'), { statusCode: 502 });
  }

  const accountId = purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId;
  if (accountId !== expectedWorkspaceId) {
    throw Object.assign(new Error('Cet achat Google Play n’est pas associé à cette bibliothèque ThreadLens.'), { statusCode: 403 });
  }
  const lineItem = (Array.isArray(purchase.lineItems) ? purchase.lineItems : [])
    .find((item) => item.productId === productId && item.offerDetails?.basePlanId === GOOGLE_PLAY_BASE_PLAN_ID);
  if (!lineItem) throw Object.assign(new Error('Cet achat ne correspond pas au produit et au forfait mensuel ThreadLens attendus.'), { statusCode: 400 });

  const expiry = Date.parse(lineItem.expiryTime || '');
  const state = purchase.subscriptionState || 'SUBSCRIPTION_STATE_UNSPECIFIED';
  if (!Number.isFinite(expiry)) throw Object.assign(new Error('La date d’expiration fournie par Google Play est invalide.'), { statusCode: 502 });
  const active = ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED'].includes(state) && expiry > Date.now();
  if (!allowInactive && !active) {
    throw Object.assign(new Error('Cet abonnement Google Play n’est pas actif.'), { statusCode: 402 });
  }
  return {
    plan,
    productId,
    purchaseTokenHash: await sha256Hex(purchaseToken),
    subscriptionState: state,
    expiresAt: expiry,
    autoRenewing: active && Boolean(lineItem.autoRenewingPlan?.autoRenewEnabled),
    orderId: lineItem.latestSuccessfulOrderId || purchase.latestOrderId || null,
    active,
  };
}

async function refreshGooglePlaySubscriptionStatus(env, workspaceId, subscription) {
  if (!subscription?.purchase_token_encrypted ||
      !env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON ||
      !env.GOOGLE_PLAY_TOKEN_ENCRYPTION_KEY) return subscription;
  try {
    const purchaseToken = await decryptGooglePlayToken(env, subscription.purchase_token_encrypted);
    const verified = await verifyGooglePlayPurchase(
      env,
      subscription.product_id,
      purchaseToken,
      workspaceId,
      true,
    );
    await env.DB.prepare(
      'UPDATE workspace_subscriptions SET plan = ?, subscription_state = ?, expires_at_ms = ?, auto_renewing = ?, order_id = ?, updated_at = ? WHERE workspace_id = ?',
    ).bind(
      verified.plan,
      verified.subscriptionState,
      verified.expiresAt,
      verified.autoRenewing ? 1 : 0,
      verified.orderId,
      Date.now(),
      workspaceId,
    ).run();
    return getStoredSubscription(env, workspaceId);
  } catch (error) {
    // Invalid/revoked tokens lose entitlement; temporary Google/API errors retain the last verified state.
    if (error?.statusCode === 400 || error?.statusCode === 403 || error?.statusCode === 402) {
      await env.DB.prepare(
        "UPDATE workspace_subscriptions SET subscription_state = 'SUBSCRIPTION_STATE_EXPIRED', expires_at_ms = 0, auto_renewing = 0, updated_at = ? WHERE workspace_id = ?",
      ).bind(Date.now(), workspaceId).run();
      return getStoredSubscription(env, workspaceId);
    }
    return subscription;
  }
}

async function handleWorkspaceApi(request, env, origin, pathname) {
  if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse({ error: 'Origine non autorisée.' }, 403, origin);
  if (request.method === 'OPTIONS') return jsonResponse({}, 204, origin);
  if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'PATCH' && request.method !== 'DELETE') {
    return jsonResponse({ error: 'Méthode non autorisée.' }, 405, origin);
  }
  if (!env.DB) return jsonResponse({ error: 'La base de données ThreadLens n’est pas configurée.' }, 503, origin);

  try {
    if (pathname === '/api/workspace/create' || pathname === '/api/workspace/access') {
      if (request.method !== 'POST') return jsonResponse({ error: 'Méthode non autorisée.' }, 405, origin);
      if (!(await enforceWorkspaceRateLimit(request, env))) {
        return jsonResponse({ error: 'Trop de demandes. Réessaie dans une minute.' }, 429, origin);
      }
      const body = await readWorkspaceJson(request);
      if (pathname.endsWith('/create')) {
        const id = crypto.randomUUID();
        const token = makeWorkspaceToken();
        const tokenHash = await sha256Hex(token);
        const now = Date.now();
        await env.DB.prepare(
          'INSERT INTO workspaces (id, token_hash, created_at, updated_at) VALUES (?, ?, ?, ?)',
        ).bind(id, tokenHash, now, now).run();
        const row = await env.DB.prepare(
          'SELECT id, created_at, onboarding_completed_at, onboarding_focus, paywall_dismissed_until, plus_interest_at, library_migrated_at FROM workspaces WHERE id = ?',
        ).bind(id).first();
        return jsonResponse({ credentials: { id, token }, profile: workspaceProfile(row) }, 201, origin);
      }

      const token = typeof body.token === 'string' ? body.token.toLowerCase() : '';
      const row = await getWorkspaceByToken(env, token);
      if (!row) return jsonResponse({ error: 'Clé de bibliothèque invalide.' }, 401, origin);
      return jsonResponse({ credentials: { id: row.id, token }, profile: workspaceProfile(row) }, 200, origin);
    }

    const workspace = await authenticateWorkspace(request, env);
    if (!workspace) return jsonResponse({ error: 'Clé de bibliothèque manquante ou invalide.' }, 401, origin);

    if (pathname === '/api/billing/status' && request.method === 'GET') {
      let subscription = await getStoredSubscription(env, workspace.id);
      if (subscription) subscription = await refreshGooglePlaySubscriptionStatus(env, workspace.id, subscription);
      return jsonResponse({ billing: billingSummary(env, subscription) }, 200, origin);
    }

    if (pathname === '/api/billing/google/verify' && request.method === 'POST') {
      const body = await readWorkspaceJson(request);
      const productId = typeof body.productId === 'string' ? body.productId : '';
      const purchaseToken = typeof body.purchaseToken === 'string' ? body.purchaseToken : '';
      const verified = await verifyGooglePlayPurchase(env, productId, purchaseToken, workspace.id);
      const existingOwner = await env.DB.prepare(
        'SELECT workspace_id FROM workspace_subscriptions WHERE purchase_token_hash = ? LIMIT 1',
      ).bind(verified.purchaseTokenHash).first();
      if (existingOwner && existingOwner.workspace_id !== workspace.id) {
        return jsonResponse({ error: 'Cet achat est déjà associé à une autre bibliothèque.' }, 409, origin);
      }
      const encryptedToken = await encryptGooglePlayToken(env, purchaseToken);
      const now = Date.now();
      await env.DB.prepare(
        'INSERT INTO workspace_subscriptions (workspace_id, plan, product_id, purchase_token_hash, purchase_token_encrypted, subscription_state, expires_at_ms, auto_renewing, order_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(workspace_id) DO UPDATE SET plan = excluded.plan, product_id = excluded.product_id, purchase_token_hash = excluded.purchase_token_hash, purchase_token_encrypted = excluded.purchase_token_encrypted, subscription_state = excluded.subscription_state, expires_at_ms = excluded.expires_at_ms, auto_renewing = excluded.auto_renewing, order_id = excluded.order_id, updated_at = excluded.updated_at',
      ).bind(workspace.id, verified.plan, verified.productId, verified.purchaseTokenHash, encryptedToken, verified.subscriptionState, verified.expiresAt, verified.autoRenewing ? 1 : 0, verified.orderId, now, now).run();
      const subscription = await getStoredSubscription(env, workspace.id);
      return jsonResponse({ billing: billingSummary(env, subscription) }, 200, origin);
    }

    if (pathname === '/api/workspace' && request.method === 'GET') {
      return jsonResponse({ profile: workspaceProfile(workspace) }, 200, origin);
    }

    if (pathname === '/api/workspace' && request.method === 'DELETE') {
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
      await writeRecords(env, workspace.id, upserts, removals);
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
      const isFirstLocalMigration = workspace.library_migrated_at == null && existingQuotaRows.length === 0;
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
      const statements = [
        env.DB.prepare('DELETE FROM library_records WHERE workspace_id = ?').bind(workspace.id),
        ...records.map((record) => env.DB.prepare(
          'INSERT INTO library_records (workspace_id, record_type, record_id, payload_json, updated_at) VALUES (?, ?, ?, ?, ?)',
        ).bind(workspace.id, record.type, record.id, record.payload, Date.now())),
      ];
      await env.DB.batch(statements);
      await env.DB.prepare('UPDATE workspaces SET updated_at = ?, library_migrated_at = COALESCE(library_migrated_at, ?) WHERE id = ?').bind(Date.now(), Date.now(), workspace.id).run();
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

  if (url.pathname === '/healthz') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ status: 'method_not_allowed' }, 405);
    }
    return request.method === 'HEAD'
      ? new Response(null, { status: 200, headers: securityHeaders(new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })) })
      : jsonResponse({ status: 'ok', service: 'threadlens', version: VERSION }, 200);
  }
  if (url.pathname === '/api/metadata') return handleMetadata(request, env, origin);
  if (url.pathname.startsWith('/api/workspace') || url.pathname.startsWith('/api/library') || url.pathname.startsWith('/api/billing')) {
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
