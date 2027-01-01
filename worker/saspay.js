const DAY_MS = 24 * 60 * 60 * 1000;
const BILLING_PERIOD_MS = 30 * DAY_MS;
const DEFAULT_AMOUNTS = Object.freeze({ plus: 1500, pro: 4500 });
const PLAN_LIMITS = Object.freeze({
  free: { items: 100, collections: 3 },
  plus: { items: 1000, collections: 30 },
  pro: { items: 5000, collections: 100 },
});
const PLAN_NAMES = Object.freeze({ plus: 'Plus', pro: 'Pro' });
const WEB_CHECKOUT_ORIGINS = new Set([
  'https://threadlens.scholasync.com',
  'https://threadlens-staging.mn4043607.workers.dev',
]);

function amountForPlan(env, plan) {
  const raw = env['SASPAY_' + plan.toUpperCase() + '_AMOUNT_XOF'];
  const amount = raw == null || raw === '' ? DEFAULT_AMOUNTS[plan] : Number(raw);
  if (!Number.isSafeInteger(amount) || amount < 200 || amount > 9_999_999) {
    throw Object.assign(new Error('Le tarif de cette formule n’est pas configuré correctement.'), { statusCode: 503 });
  }
  return amount;
}

export function isSasPayConfigured(env) {
  return Boolean(
    typeof env?.SASPAY_API_KEY === 'string' &&
    env.SASPAY_API_KEY.trim() &&
    (env.SASPAY_MODE === 'sandbox' || env.SASPAY_MODE === 'live'),
  );
}

export function getPublicSasPayPlans(env) {
  const plans = ['plus', 'pro'].map((id) => {
    const amountXof = amountForPlan(env || {}, id);
    return {
      id,
      name: PLAN_NAMES[id],
      amountXof,
      currency: 'XOF',
      billingPeriodDays: 30,
      limits: PLAN_LIMITS[id],
    };
  });
  return {
    provider: 'saspay',
    currency: 'XOF',
    billingPeriodDays: 30,
    renewal: 'manual',
    paymentAvailable: isSasPayConfigured(env),
    plans,
  };
}

function apiBase(env) {
  if (env.SASPAY_MODE === 'sandbox') return 'https://sandbox-api.saspay.me/api/v1';
  if (env.SASPAY_MODE === 'live') return 'https://api.saspay.me/api/v1';
  throw Object.assign(new Error('Le mode SasPay n’est pas configuré.'), { statusCode: 503 });
}

async function providerRequest(env, path, options = {}) {
  if (!isSasPayConfigured(env)) {
    throw Object.assign(new Error('Le paiement SasPay n’est pas encore configuré.'), { statusCode: 503 });
  }
  let response;
  try {
    response = await fetch(apiBase(env) + path, {
      method: options.method || 'GET',
      headers: {
        authorization: 'Bearer ' + env.SASPAY_API_KEY,
        accept: 'application/json',
        ...(options.body ? { 'content-type': 'application/json' } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      // Never follow a provider redirect while carrying the merchant secret.
      redirect: 'error',
    });
  } catch {
    throw Object.assign(new Error('SasPay est temporairement injoignable. Réessaie dans quelques instants.'), { statusCode: 502 });
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.success === false) {
    const status = response.status === 401 || response.status === 403 ? 503 : 502;
    throw Object.assign(new Error('SasPay n’a pas pu traiter cette demande. Vérifie la configuration du compte marchand.'), { statusCode: status });
  }
  return payload.data ?? payload;
}

function checkoutHostAllowed(url, mode) {
  try {
    const parsed = new URL(url);
    const expectedHost = mode === 'sandbox' ? 'sandbox-checkout.saspay.me' : 'pay.saspay.me';
    return parsed.protocol === 'https:' && parsed.hostname === expectedHost && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function isBrowserCheckoutRequest(request, origin) {
  const requestHost = new URL(request.url).hostname;
  const webHost = requestHost === 'threadlens.scholasync.com' ||
    requestHost === 'threadlens-staging.mn4043607.workers.dev';
  if (!webHost) return false;
  return !origin || WEB_CHECKOUT_ORIGINS.has(origin);
}

function formatBilling(env, entitlement, pendingPayment = null) {
  const now = Date.now();
  const expiry = entitlement?.expires_at_ms == null ? null : Number(entitlement.expires_at_ms);
  const active = Boolean(
    entitlement &&
    expiry !== null &&
    expiry > now &&
    entitlement.status === 'ACTIVE' &&
    (entitlement.plan === 'plus' || entitlement.plan === 'pro'),
  );
  const plan = active ? entitlement.plan : 'free';
  return {
    plan,
    expiresAt: active ? expiry : expiry,
    subscriptionState: active ? 'ACTIVE' : entitlement ? 'EXPIRED' : null,
    autoRenewing: false,
    renewsManually: true,
    billingAvailable: isSasPayConfigured(env),
    currency: 'XOF',
    maxItems: PLAN_LIMITS[plan].items,
    maxCollections: PLAN_LIMITS[plan].collections,
    pendingPayment,
  };
}

async function readEntitlement(env, workspaceId) {
  return env.DB.prepare(
    'SELECT workspace_id, plan, starts_at_ms, expires_at_ms, status, last_payment_id FROM workspace_entitlements WHERE workspace_id = ? LIMIT 1',
  ).bind(workspaceId).first();
}

async function readPendingPayment(env, workspaceId) {
  return env.DB.prepare(
    "SELECT id, plan, amount_xof, currency, status, checkout_url, created_at, expires_at_ms FROM workspace_payments WHERE workspace_id = ? AND status IN ('CREATING', 'PENDING') AND expires_at_ms > ? ORDER BY created_at DESC LIMIT 1",
  ).bind(workspaceId, Date.now()).first();
}

async function loadBilling(env, workspaceId) {
  const [entitlement, pending] = await Promise.all([
    readEntitlement(env, workspaceId),
    readPendingPayment(env, workspaceId),
  ]);
  const pendingPayment = pending && pending.status === 'PENDING' && pending.checkout_url
    ? {
        id: pending.id,
        plan: pending.plan,
        amountXof: Number(pending.amount_xof),
        currency: pending.currency,
        checkoutUrl: pending.checkout_url,
        createdAt: Number(pending.created_at),
      }
    : null;
  return formatBilling(env, entitlement, pendingPayment);
}

async function createCheckout(env, workspace, origin, body, jsonResponse) {
  if (!isSasPayConfigured(env)) {
    return jsonResponse({ error: 'Les paiements ne sont pas encore ouverts. Réessaie plus tard.' }, 503, origin);
  }

  const plan = body.plan === 'plus' || body.plan === 'pro' ? body.plan : '';
  const name = typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 120) : '';
  const email = typeof body.customerEmail === 'string' ? body.customerEmail.trim().toLowerCase().slice(0, 254) : '';
  if (!plan || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: 'Choisis une formule et renseigne un nom ainsi qu’une adresse e-mail valides.' }, 400, origin);
  }

  const amountXof = amountForPlan(env, plan);
  const now = Date.now();
  const entitlement = await readEntitlement(env, workspace.id);
  if (entitlement?.status === 'ACTIVE' && Number(entitlement.expires_at_ms) > now && entitlement.plan !== plan) {
    return jsonResponse({
      error: 'Tu peux changer de formule à la fin de ton accès actuel. La formule active reste disponible jusqu’à sa date d’expiration.',
    }, 409, origin);
  }

  // Close stale open invoices before inserting a new one. The partial unique
  // index covers statuses, not expires_at_ms, so filtering alone is not enough.
  await env.DB.prepare(
    "UPDATE workspace_payments SET status = 'EXPIRED' WHERE workspace_id = ? AND status IN ('CREATING', 'PENDING') AND expires_at_ms <= ?",
  ).bind(workspace.id, now).run();

  // SasPay's hosted checkout endpoint does not accept Idempotency-Key.
  // Reuse one pending invoice per workspace instead of creating another session on retries.
  const pending = await readPendingPayment(env, workspace.id);
  if (pending) {
    if (pending.status === 'CREATING') {
      return jsonResponse({ error: 'Une demande de paiement est déjà en cours de préparation. Réessaie dans quelques secondes.' }, 409, origin);
    }
    if (pending.plan !== plan) {
      return jsonResponse({ error: 'Un paiement est déjà en attente. Termine-le ou attends son expiration avant de choisir une autre formule.' }, 409, origin);
    }
    return jsonResponse({
      payment: {
        id: pending.id,
        status: 'PENDING',
        checkoutUrl: pending.checkout_url,
        amountXof: Number(pending.amount_xof),
        currency: 'XOF',
        reused: true,
      },
    }, 200, origin);
  }

  const invoiceId = crypto.randomUUID();
  const expiresAtMs = now + 30 * 60 * 1000;
  await env.DB.prepare(
    'INSERT INTO workspace_payments (id, workspace_id, plan, amount_xof, currency, status, created_at, expires_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(invoiceId, workspace.id, plan, amountXof, 'XOF', 'CREATING', now, expiresAtMs).run();

  const appOrigin = new URL(origin || new URL('https://threadlens.scholasync.com').origin).origin;
  const returnUrl = appOrigin + '/#/settings?billing_checkout=' + encodeURIComponent(invoiceId);
  try {
    const session = await providerRequest(env, '/checkout-sessions/', {
      method: 'POST',
      body: {
        amount: amountXof.toFixed(2),
        currency: 'XOF',
        description: 'ThreadLens ' + PLAN_NAMES[plan] + ' — accès de 30 jours',
        country: 'SN',
        customer_email: email,
        customer_name: name,
        return_url: returnUrl,
        expires_at: new Date(expiresAtMs).toISOString(),
        metadata: {
          product: 'threadlens',
          invoice_id: invoiceId,
          plan,
        },
      },
    });

    if (typeof session.id !== 'string' || session.id.length < 8 || session.id.length > 160 ||
        !checkoutHostAllowed(session.checkout_url, env.SASPAY_MODE)) {
      throw Object.assign(new Error('Réponse checkout SasPay invalide.'), { statusCode: 502 });
    }
    await env.DB.prepare(
      "UPDATE workspace_payments SET status = 'PENDING', provider_checkout_session_id = ?, checkout_url = ? WHERE id = ? AND workspace_id = ? AND status = 'CREATING'",
    ).bind(session.id, session.checkout_url, invoiceId, workspace.id).run();

    return jsonResponse({
      payment: {
        id: invoiceId,
        status: 'PENDING',
        checkoutUrl: session.checkout_url,
        amountXof,
        currency: 'XOF',
        reused: false,
      },
    }, 201, origin);
  } catch (error) {
    await env.DB.prepare(
      "UPDATE workspace_payments SET status = 'FAILED' WHERE id = ? AND workspace_id = ? AND status = 'CREATING'",
    ).bind(invoiceId, workspace.id).run().catch(() => undefined);
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : 502;
    return jsonResponse({ error: status >= 500 ? 'Le paiement n’a pas pu être initialisé. Aucun montant n’a été débité.' : error.message }, status, origin);
  }
}

async function grantEntitlement(env, invoice, transactionId, now = Date.now()) {
  // Compute the next period from the current entitlement. A workspace can
  // have only one open invoice; the payment transition below serializes
  // duplicate confirmations for the same invoice.
  const existing = await readEntitlement(env, invoice.workspace_id);
  const previousExpiry = Number(existing?.expires_at_ms || 0);
  const startsAt = existing?.plan === invoice.plan && existing?.status === 'ACTIVE' && previousExpiry > now
    ? previousExpiry
    : now;
  const expiresAt = startsAt + BILLING_PERIOD_MS;

  // D1 batch is transactional. The grant is reached only when this invoice
  // makes the unique PENDING -> PAID transition. A second confirmation,
  // including a replay after a newer invoice, cannot consume it again.
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE workspace_payments SET status = 'PAID', provider_transaction_id = ?, paid_at_ms = ? WHERE id = ? AND workspace_id = ? AND status = 'PENDING'",
    ).bind(transactionId, now, invoice.id, invoice.workspace_id),
    env.DB.prepare(
      'INSERT OR IGNORE INTO workspace_consumed_payments (invoice_id, workspace_id, consumed_at_ms) SELECT ?, ?, ? WHERE changes() = 1',
    ).bind(invoice.id, invoice.workspace_id, now),
    env.DB.prepare(
      'INSERT INTO workspace_entitlements (workspace_id, plan, starts_at_ms, expires_at_ms, status, last_payment_id, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1 ON CONFLICT(workspace_id) DO UPDATE SET plan = excluded.plan, starts_at_ms = excluded.starts_at_ms, expires_at_ms = excluded.expires_at_ms, status = excluded.status, last_payment_id = excluded.last_payment_id, updated_at = excluded.updated_at',
    ).bind(invoice.workspace_id, invoice.plan, startsAt, expiresAt, 'ACTIVE', invoice.id, existing?.created_at ?? now, now),
  ]);
  return readEntitlement(env, invoice.workspace_id);
}

async function confirmCheckout(env, workspace, origin, body, jsonResponse) {
  if (!isBrowserCheckoutRequest(body.request, origin)) {
    return jsonResponse({ error: 'La confirmation de paiement est disponible uniquement sur le site Web.' }, 403, origin);
  }
  const invoiceId = typeof body.checkoutId === 'string' ? body.checkoutId : '';
  if (!/^[0-9a-f-]{36}$/i.test(invoiceId)) {
    return jsonResponse({ error: 'Référence de paiement invalide.' }, 400, origin);
  }

  let invoice = await env.DB.prepare(
    'SELECT id, workspace_id, plan, amount_xof, currency, status, provider_checkout_session_id, provider_transaction_id, checkout_url, created_at, expires_at_ms, paid_at_ms FROM workspace_payments WHERE id = ? AND workspace_id = ? LIMIT 1',
  ).bind(invoiceId, workspace.id).first();
  if (!invoice) return jsonResponse({ error: 'Paiement introuvable pour cette bibliothèque.' }, 404, origin);
  if (invoice.status === 'PAID') {
    // PAID is terminal. Never grant access again from a confirmation URL.
    return jsonResponse({ payment: { id: invoiceId, status: 'PAID' }, billing: await loadBilling(env, workspace.id) }, 200, origin);
  }
  if (invoice.status !== 'PENDING' || !invoice.provider_checkout_session_id) {
    return jsonResponse({ payment: { id: invoiceId, status: invoice.status } }, 200, origin);
  }
  if (Number(invoice.expires_at_ms || 0) && Number(invoice.expires_at_ms) < Date.now()) {
    await env.DB.prepare(
      "UPDATE workspace_payments SET status = 'EXPIRED' WHERE id = ? AND workspace_id = ? AND status = 'PENDING'",
    ).bind(invoiceId, workspace.id).run();
    return jsonResponse({ payment: { id: invoiceId, status: 'EXPIRED' }, billing: await loadBilling(env, workspace.id) }, 200, origin);
  }

  try {
    const session = await providerRequest(
      env,
      '/checkout-sessions/' + encodeURIComponent(invoice.provider_checkout_session_id) + '/status/',
    );
    const sessionStatus = String(session.status || '').toUpperCase();
    const transactionStatus = String(session.transaction_status || '').toUpperCase();
    if (sessionStatus === 'FAILED' || sessionStatus === 'CANCELLED' || sessionStatus === 'EXPIRED') {
      await env.DB.prepare(
        'UPDATE workspace_payments SET status = ? WHERE id = ? AND workspace_id = ? AND status = ?',
      ).bind(sessionStatus, invoiceId, workspace.id, 'PENDING').run();
      return jsonResponse({ payment: { id: invoiceId, status: sessionStatus }, billing: await loadBilling(env, workspace.id) }, 200, origin);
    }
    if (sessionStatus !== 'PAID' || transactionStatus !== 'SUCCESS' || typeof session.transaction_id !== 'string') {
      return jsonResponse({ payment: { id: invoiceId, status: 'PENDING' }, billing: await loadBilling(env, workspace.id) }, 200, origin);
    }

    const transaction = await providerRequest(
      env,
      '/payments/' + encodeURIComponent(session.transaction_id) + '/verify/',
    );
    const verifiedAmount = Number(transaction.requested_amount ?? transaction.amount);
    if (
      String(transaction.id || '') !== session.transaction_id ||
      String(transaction.status || '').toUpperCase() !== 'SUCCESS' ||
      String(transaction.currency || '').toUpperCase() !== 'XOF' ||
      !Number.isFinite(verifiedAmount) ||
      Math.round(verifiedAmount * 100) !== Number(invoice.amount_xof) * 100
    ) {
      return jsonResponse({ error: 'Le montant ou le statut confirmé par SasPay ne correspond pas à cette commande. Contacte le support avant de recommencer.' }, 409, origin);
    }

    const now = Date.now();
    await grantEntitlement(env, invoice, session.transaction_id, now);
    return jsonResponse({
      payment: { id: invoiceId, status: 'PAID' },
      billing: await loadBilling(env, workspace.id),
    }, 200, origin);
  } catch {
    return jsonResponse({ error: 'Impossible de vérifier le paiement auprès de SasPay pour le moment. Ton accès ne sera activé qu’après confirmation du paiement.' }, 502, origin);
  }
}

export async function handleSasPayApi({ request, env, origin, pathname, workspace, jsonResponse, readWorkspaceJson }) {
  if (pathname === '/api/billing/status' && request.method === 'GET') {
    return jsonResponse({ billing: await loadBilling(env, workspace.id) }, 200, origin);
  }

  if (pathname === '/api/billing/checkout' && request.method === 'POST') {
    if (!isBrowserCheckoutRequest(request, origin)) {
      return jsonResponse({ error: 'Les paiements SasPay ne sont pas proposés dans l’application Android.' }, 403, origin);
    }
    const body = await readWorkspaceJson(request);
    return createCheckout(env, workspace, origin, body, jsonResponse);
  }

  if (pathname === '/api/billing/confirm' && request.method === 'POST') {
    const body = await readWorkspaceJson(request);
    return confirmCheckout(env, workspace, origin, { ...body, request }, jsonResponse);
  }

  return jsonResponse({ error: 'Endpoint de facturation introuvable.' }, 404, origin);
}
