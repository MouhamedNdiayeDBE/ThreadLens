import test from 'node:test';
import assert from 'node:assert/strict';
import { getPublicSasPayPlans, handleSasPayApi, isSasPayConfigured } from './saspay.js';

function createDb() {
  const invoices = new Map();
  const entitlements = new Map();
  const consumedPayments = new Map();
  let batchLastChanges = 0;
  function statement(sql, params = []) {
    return {
      bind(...values) { return statement(sql, values); },
      async first() {
        if (sql.includes('FROM workspace_entitlements WHERE workspace_id')) return entitlements.get(params[0]) ?? null;
        if (sql.includes('FROM workspace_payments WHERE workspace_id')) {
          return [...invoices.values()]
            .filter((row) => row.workspace_id === params[0] && ['CREATING', 'PENDING'].includes(row.status) && row.expires_at_ms > params[1])
            .sort((a, b) => b.created_at - a.created_at)[0] ?? null;
        }
        if (sql.includes('FROM workspace_payments WHERE id = ? AND workspace_id = ?')) {
          const row = invoices.get(params[0]);
          return row?.workspace_id === params[1] ? { ...row } : null;
        }
        return null;
      },
      async run() {
        if (sql.startsWith('INSERT INTO workspace_payments')) {
          const [id, workspace_id, plan, amount_xof, currency, status, created_at, expires_at_ms] = params;
          invoices.set(id, { id, workspace_id, plan, amount_xof, currency, status, created_at, expires_at_ms, provider_checkout_session_id: null, provider_transaction_id: null, checkout_url: null, paid_at_ms: null });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE workspace_payments SET status = \'PENDING\'')) {
          const [sessionId, checkoutUrl, id, workspaceId] = params;
          const row = invoices.get(id);
          if (row?.workspace_id === workspaceId && row.status === 'CREATING') {
            Object.assign(row, { status: 'PENDING', provider_checkout_session_id: sessionId, checkout_url: checkoutUrl });
            return { meta: { changes: 1 } };
          }
        }
        if (sql.startsWith("UPDATE workspace_payments SET status = 'FAILED'")) {
          const row = invoices.get(params[0]);
          if (row?.workspace_id === params[1] && row.status === 'CREATING') row.status = 'FAILED';
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith("UPDATE workspace_payments SET status = 'PAID'")) {
          const [transactionId, paidAt, id, workspaceId] = params;
          const row = invoices.get(id);
          if (row?.workspace_id === workspaceId && row.status === 'PENDING') {
            Object.assign(row, { status: 'PAID', provider_transaction_id: transactionId, paid_at_ms: paidAt });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        }
        if (sql.startsWith("UPDATE workspace_payments SET status = ?")) {
          const [status, id, workspaceId, expected] = params;
          const row = invoices.get(id);
          if (row?.workspace_id === workspaceId && row.status === expected) row.status = status;
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith("UPDATE workspace_payments SET status = 'EXPIRED' WHERE workspace_id = ?")) {
          const [workspaceId, now] = params;
          let changes = 0;
          for (const row of invoices.values()) {
            if (row.workspace_id === workspaceId && ['CREATING', 'PENDING'].includes(row.status) && row.expires_at_ms <= now) {
              row.status = 'EXPIRED';
              changes += 1;
            }
          }
          return { meta: { changes } };
        }
        if (sql.startsWith("UPDATE workspace_payments SET status = 'EXPIRED'")) {
          const row = invoices.get(params[0]);
          if (row?.workspace_id === params[1] && row.status === 'PENDING') row.status = 'EXPIRED';
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('INSERT OR IGNORE INTO workspace_consumed_payments')) {
          if (batchLastChanges !== 1) return { meta: { changes: 0 } };
          const [invoice_id, workspace_id, consumed_at_ms] = params;
          if (consumedPayments.has(invoice_id)) return { meta: { changes: 0 } };
          consumedPayments.set(invoice_id, { invoice_id, workspace_id, consumed_at_ms });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('INSERT INTO workspace_entitlements')) {
          if (batchLastChanges !== 1) return { meta: { changes: 0 } };
          const [workspace_id, plan, starts_at_ms, expires_at_ms, status, last_payment_id, created_at, updated_at] = params;
          entitlements.set(workspace_id, { workspace_id, plan, starts_at_ms, expires_at_ms, status, last_payment_id, created_at, updated_at });
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    };
  }
  return {
    prepare(sql) { return statement(sql); },
    async batch(statements) {
      const results = [];
      for (const current of statements) {
        const result = await current.run();
        batchLastChanges = Number(result?.meta?.changes || 0);
        results.push(result);
      }
      return results;
    },
    invoices,
    entitlements,
    consumedPayments,
  };
}

function createEnv(overrides = {}) {
  return {
    DB: createDb(),
    SASPAY_API_KEY: 'sk_test_fake-sandbox-key',
    SASPAY_MODE: 'sandbox',
    SASPAY_PLUS_AMOUNT_XOF: '1500',
    SASPAY_PRO_AMOUNT_XOF: '4500',
    ...overrides,
  };
}

const origin = 'https://threadlens-staging.mn4043607.workers.dev';
const workspace = { id: 'workspace-1' };
const response = (value) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
const jsonResponse = (value, status = 200) => new Response(JSON.stringify(value), { status });
async function readWorkspaceJson(request) { return request.json(); }

test('publishes only the configured XOF catalogue and never exposes the merchant key', () => {
  const env = createEnv();
  const result = getPublicSasPayPlans(env);
  assert.equal(result.currency, 'XOF');
  assert.equal(result.renewal, 'manual');
  assert.equal(result.paymentAvailable, true);
  assert.deepEqual(result.plans.map((plan) => [plan.id, plan.amountXof]), [['plus', 1500], ['pro', 4500]]);
  assert.equal(JSON.stringify(result).includes('sk_test'), false);
  assert.equal(isSasPayConfigured(createEnv({ SASPAY_MODE: 'disabled' })), false);
});

test('creates a single hosted checkout session and reuses the pending invoice', async () => {
  const env = createEnv();
  const originalFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async (url, options) => {
    providerCalls += 1;
    assert.equal(url, 'https://sandbox-api.saspay.me/api/v1/checkout-sessions/');
    assert.equal(options.headers.authorization, 'Bearer sk_test_fake-sandbox-key');
    const body = JSON.parse(options.body);
    assert.equal(body.amount, '1500.00');
    assert.equal(body.currency, 'XOF');
    assert.equal(body.country, 'SN');
    assert.equal(body.metadata.plan, 'plus');
    assert.match(body.return_url, /#\/settings\?billing_checkout=/);
    return response({
      success: true,
      data: {
        id: 'session-12345678',
        checkout_url: 'https://sandbox-checkout.saspay.me/checkout/sample-session',
        status: 'PENDING',
      },
    });
  };
  try {
    const createRequest = () => new Request(origin + '/api/billing/checkout', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ plan: 'plus', customerName: 'Ada Demo', customerEmail: 'ada@example.com' }),
    });
    const handler = () => handleSasPayApi({ request: createRequest(), env, origin, pathname: '/api/billing/checkout', workspace, jsonResponse, readWorkspaceJson });
    const first = await handler();
    const firstBody = await first.json();
    assert.equal(first.status, 201);
    assert.equal(firstBody.payment.status, 'PENDING');
    assert.equal(firstBody.payment.amountXof, 1500);
    assert.match(firstBody.payment.checkoutUrl, /^https:\/\/sandbox-checkout\.saspay\.me\//);
    const second = await handler();
    const secondBody = await second.json();
    assert.equal(second.status, 200);
    assert.equal(secondBody.payment.reused, true);
    assert.equal(providerCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('blocks SasPay checkout from the native Android origin', async () => {
  const env = createEnv();
  const nativeOrigin = 'capacitor://localhost';
  const request = new Request('https://threadlens.scholasync.com/api/billing/checkout', {
    method: 'POST',
    headers: { origin: nativeOrigin, 'content-type': 'application/json' },
    body: JSON.stringify({ plan: 'plus', customerName: 'Ada', customerEmail: 'ada@example.com' }),
  });
  const result = await handleSasPayApi({
    request, env, origin: nativeOrigin, pathname: '/api/billing/checkout', workspace,
    jsonResponse, readWorkspaceJson,
  });
  assert.equal(result.status, 403);
});

test('grants 30 days only after SasPay reports PAID and transaction verify confirms amount and XOF', async () => {
  const env = createEnv();
  const now = Date.now();
  env.DB.invoices.set('4f6f77b1-31b5-47f5-a90a-c85fa5bb1642', {
    id: '4f6f77b1-31b5-47f5-a90a-c85fa5bb1642',
    workspace_id: workspace.id,
    plan: 'plus',
    amount_xof: 1500,
    currency: 'XOF',
    status: 'PENDING',
    provider_checkout_session_id: 'session-12345678',
    provider_transaction_id: null,
    checkout_url: 'https://sandbox-checkout.saspay.me/checkout/sample',
    created_at: now,
    expires_at_ms: now + 1_000_000,
    paid_at_ms: null,
  });
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(String(url));
    if (String(url).endsWith('/checkout-sessions/session-12345678/status/')) {
      return response({ success: true, data: { status: 'PAID', transaction_status: 'SUCCESS', transaction_id: 'txn-12345678' } });
    }
    if (String(url).endsWith('/payments/txn-12345678/verify/')) {
      return response({ success: true, data: { id: 'txn-12345678', status: 'SUCCESS', currency: 'XOF', requested_amount: '1500.00' } });
    }
    throw new Error('Unexpected URL: ' + url);
  };
  try {
    const request = new Request(origin + '/api/billing/confirm', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ checkoutId: '4f6f77b1-31b5-47f5-a90a-c85fa5bb1642' }),
    });
    const result = await handleSasPayApi({
      request, env, origin, pathname: '/api/billing/confirm', workspace, jsonResponse, readWorkspaceJson,
    });
    const body = await result.json();
    assert.equal(result.status, 200);
    assert.equal(body.payment.status, 'PAID');
    assert.equal(body.billing.plan, 'plus');
    assert.equal(body.billing.renewsManually, true);
    assert.equal(body.billing.autoRenewing, false);
    assert.equal(env.DB.entitlements.get(workspace.id).expires_at_ms - env.DB.entitlements.get(workspace.id).starts_at_ms, 30 * 24 * 60 * 60 * 1000);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('does not re-grant an old PAID invoice after a newer invoice replaced its entitlement', async () => {
  const env = createEnv();
  const now = Date.now();
  const invoiceA = '4f6f77b1-31b5-47f5-a90a-c85fa5bb1642';
  const invoiceB = '55555555-5555-4555-8555-555555555555';
  env.DB.invoices.set(invoiceA, {
    id: invoiceA, workspace_id: workspace.id, plan: 'plus', amount_xof: 1500,
    currency: 'XOF', status: 'PAID', provider_checkout_session_id: 'session-a-123456',
    provider_transaction_id: 'txn-a', checkout_url: 'https://sandbox-checkout.saspay.me/checkout/a',
    created_at: now - 60 * 24 * 60 * 60 * 1000, expires_at_ms: now - 30 * 24 * 60 * 60 * 1000,
    paid_at_ms: now - 60 * 24 * 60 * 60 * 1000,
  });
  env.DB.invoices.set(invoiceB, {
    id: invoiceB, workspace_id: workspace.id, plan: 'pro', amount_xof: 4500,
    currency: 'XOF', status: 'PAID', provider_checkout_session_id: 'session-b-123456',
    provider_transaction_id: 'txn-b', checkout_url: 'https://sandbox-checkout.saspay.me/checkout/b',
    created_at: now - 5 * 24 * 60 * 60 * 1000, expires_at_ms: now + 25 * 24 * 60 * 60 * 1000,
    paid_at_ms: now - 5 * 24 * 60 * 60 * 1000,
  });
  const currentExpiry = now + 25 * 24 * 60 * 60 * 1000;
  env.DB.entitlements.set(workspace.id, {
    workspace_id: workspace.id, plan: 'pro', starts_at_ms: now - 5 * 24 * 60 * 60 * 1000,
    expires_at_ms: currentExpiry, status: 'ACTIVE', last_payment_id: invoiceB,
    created_at: now - 5 * 24 * 60 * 60 * 1000, updated_at: now,
  });

  const request = new Request(origin + '/api/billing/confirm', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ checkoutId: invoiceA }),
  });
  const result = await handleSasPayApi({
    request, env, origin, pathname: '/api/billing/confirm', workspace, jsonResponse, readWorkspaceJson,
  });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).billing.plan, 'pro');
  assert.equal(env.DB.entitlements.get(workspace.id).last_payment_id, invoiceB);
  assert.equal(env.DB.entitlements.get(workspace.id).expires_at_ms, currentExpiry);
  assert.equal(env.DB.consumedPayments.has(invoiceA), false);
});

test('does not grant access when verified amount differs from the invoice', async () => {
  const env = createEnv();
  const now = Date.now();
  env.DB.invoices.set('4f6f77b1-31b5-47f5-a90a-c85fa5bb1642', {
    id: '4f6f77b1-31b5-47f5-a90a-c85fa5bb1642',
    workspace_id: workspace.id,
    plan: 'plus',
    amount_xof: 1500,
    currency: 'XOF',
    status: 'PENDING',
    provider_checkout_session_id: 'session-12345678',
    checkout_url: 'https://sandbox-checkout.saspay.me/checkout/sample',
    created_at: now,
    expires_at_ms: now + 1_000_000,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).endsWith('/status/')
    ? response({ success: true, data: { status: 'PAID', transaction_status: 'SUCCESS', transaction_id: 'txn-12345678' } })
    : response({ success: true, data: { id: 'txn-12345678', status: 'SUCCESS', currency: 'XOF', requested_amount: '1499.00' } });
  try {
    const request = new Request(origin + '/api/billing/confirm', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ checkoutId: '4f6f77b1-31b5-47f5-a90a-c85fa5bb1642' }),
    });
    const result = await handleSasPayApi({
      request, env, origin, pathname: '/api/billing/confirm', workspace, jsonResponse, readWorkspaceJson,
    });
    assert.equal(result.status, 409);
    assert.equal(env.DB.entitlements.has(workspace.id), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('expires abandoned invoices before creating a new checkout', async () => {
  const env = createEnv();
  const oldInvoiceId = '4f6f77b1-31b5-47f5-a90a-c85fa5bb1642';
  env.DB.invoices.set(oldInvoiceId, {
    id: oldInvoiceId,
    workspace_id: workspace.id,
    plan: 'plus',
    amount_xof: 1500,
    currency: 'XOF',
    status: 'PENDING',
    provider_checkout_session_id: 'expired-session-123',
    provider_transaction_id: null,
    checkout_url: 'https://sandbox-checkout.saspay.me/checkout/expired',
    created_at: Date.now() - 60 * 60 * 1000,
    expires_at_ms: Date.now() - 1,
    paid_at_ms: null,
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://sandbox-api.saspay.me/api/v1/checkout-sessions/');
    return response({
      success: true,
      data: {
        id: 'session-fresh-12345',
        checkout_url: 'https://sandbox-checkout.saspay.me/checkout/fresh',
        status: 'PENDING',
      },
    });
  };

  try {
    const request = new Request(origin + '/api/billing/checkout', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ plan: 'plus', customerName: 'Ada Demo', customerEmail: 'ada@example.com' }),
    });
    const result = await handleSasPayApi({
      request, env, origin, pathname: '/api/billing/checkout', workspace, jsonResponse, readWorkspaceJson,
    });
    const body = await result.json();
    assert.equal(result.status, 201);
    assert.equal(body.payment.status, 'PENDING');
    assert.equal(env.DB.invoices.get(oldInvoiceId).status, 'EXPIRED');
    assert.equal([...env.DB.invoices.values()].filter((invoice) => invoice.status === 'PENDING').length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
