import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const baseUrl = process.env.THREADLENS_STAGING_URL || 'https://threadlens-staging.mn4043607.workers.dev';
const outputDir = process.env.MOBILE_EVIDENCE_DIR || 'mobile-evidence';
await fs.mkdir(outputDir, { recursive: true });

async function readWorkspaceCredentials(page) {
  return page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('threadlens', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(['meta'], 'readonly');
      const request = transaction.objectStore('meta').get('workspaceCredentials');
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  });
}

async function addSevenSeedItems(page, token, viewportWidth) {
  const upsert = Array.from({ length: 7 }, (_, index) => {
    const id = 'mobile-qa-' + viewportWidth + '-' + index;
    return {
      type: 'item',
      id,
      data: {
        id,
        url: 'https://example.com/mobile-qa-' + index,
        normalizedUrl: 'https://example.com/mobile-qa-' + index,
        title: 'Mobile QA item ' + index,
        titleSource: 'manual',
        platform: 'web',
        contentType: 'article',
        description: '',
        notes: '',
        saveContext: '',
        tags: [],
        collectionId: null,
        discoveredAt: null,
        savedAt: Date.now() + index,
        updatedAt: Date.now() + index,
        lastViewedAt: null,
        viewCount: 0,
        highlights: [],
        linkStatus: 'unknown'
      }
    };
  });
  const response = await page.evaluate(async ({ token, upsert }) => {
    const result = await fetch('/api/library/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ upsert, remove: [] })
    });
    return { ok: result.ok, status: result.status, body: await result.text() };
  }, { token, upsert });
  assert.equal(response.ok, true, 'Seed data must be accepted by the staging D1 API (HTTP ' + response.status + '): ' + response.body);
}

async function validateViewport(browser, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    screen: { width, height },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: 'fr-FR',
    colorScheme: 'light',
  });
  const page = await context.newPage();
  const errors = [];
  const httpFailures = [];
  let credentials = null;
  let workspaceDeleted = false;
  let simulatedPlan = 'free';
  const testCheckoutId = '4f6f77b1-31b5-47f5-a90a-c85fa5bb1642';

  await page.route('**/api/billing/plans', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      provider: 'saspay', currency: 'XOF', billingPeriodDays: 30, renewal: 'manual', paymentAvailable: true,
      plans: [
        { id: 'plus', name: 'Plus', amountXof: 1500, currency: 'XOF', billingPeriodDays: 30, limits: { items: 1000, collections: 30 }, audience: 'Bibliothèque qui grandit', benefits: [] },
        { id: 'pro', name: 'Pro', amountXof: 4500, currency: 'XOF', billingPeriodDays: 30, limits: { items: 5000, collections: 100 }, audience: 'Usage intensif', benefits: [], highlighted: true }
      ]
    })
  }));
  await page.route('**/api/billing/status', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ billing: {
      plan: simulatedPlan, expiresAt: simulatedPlan === 'free' ? null : Date.now() + 30 * 86400000,
      subscriptionState: simulatedPlan === 'free' ? null : 'ACTIVE', autoRenewing: false, renewsManually: true,
      billingAvailable: true, currency: 'XOF',
      maxItems: simulatedPlan === 'free' ? 100 : 1000,
      maxCollections: simulatedPlan === 'free' ? 3 : 30,
      pendingPayment: null
    }})
  }));
  await page.route('**/api/billing/checkout', (route) => route.fulfill({
    status: 201,
    contentType: 'application/json',
    body: JSON.stringify({ payment: {
      id: testCheckoutId, status: 'PENDING',
      checkoutUrl: 'https://checkout.saspay.test/checkout/demo?return_to=' + encodeURIComponent(baseUrl + '/#/settings?billing_checkout=' + testCheckoutId),
      amountXof: 1500, currency: 'XOF', reused: false
    }})
  }));
  await page.route('https://checkout.saspay.test/**', async (route) => {
    const checkoutUrl = new URL(route.request().url());
    const returnTo = checkoutUrl.searchParams.get('return_to') || baseUrl + '/#/settings';
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><html lang="fr"><meta charset="utf-8"><title>SasPay QA</title><body style="font-family:system-ui;padding:2rem"><h1>Paiement SasPay de test</h1><p>Simulation locale du retour fournisseur ; aucun montant réel n’est débité.</p><button id="simulate-paid">Simuler un paiement confirmé</button><script>document.getElementById('simulate-paid').addEventListener('click',()=>{window.location.href=${JSON.stringify(returnTo)}})</script></body></html>`
    });
  });
  await page.route('**/api/billing/confirm', async (route) => {
    simulatedPlan = 'plus';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        payment: { id: testCheckoutId, status: 'PAID' },
        billing: {
          plan: 'plus', expiresAt: Date.now() + 30 * 86400000, subscriptionState: 'ACTIVE',
          autoRenewing: false, renewsManually: true, billingAvailable: true, currency: 'XOF',
          maxItems: 1000, maxCollections: 30, pendingPayment: null
        }
      })
    });
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', async (response) => {
    if (response.status() < 400) return;
    let body = '';
    try { body = (await response.text()).slice(0, 1_000); } catch { /* response body unavailable */ }
    httpFailures.push({
      status: response.status(),
      url: response.url(),
      body,
    });
  });

  try {
    const response = await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 60_000 });
    assert.equal(response?.status(), 200, 'Staging web app must load');
    await page.getByRole('heading', { name: 'Le lien est facile à garder.' }).waitFor({ timeout: 20_000 });
    await page.screenshot({ path: path.join(outputDir, 'threadlens-' + width + 'x' + height + '-landing.png'), fullPage: true });
    await page.getByRole('button', { name: /Commencer gratuitement/ }).first().tap();
    await page.getByRole('heading', { name: 'Les bonnes trouvailles méritent d’être retrouvées.' }).waitFor({ timeout: 20_000 });
    await page.screenshot({ path: path.join(outputDir, 'threadlens-' + width + 'x' + height + '-onboarding.png'), fullPage: true });
    if (width === 360) {
      const firstLink = 'https://example.com/threadlens-first-save-' + width;
      await page.locator('#onboarding-url').fill(firstLink);
      await page.getByRole('button', { name: /Ajouter mon premier lien/ }).tap();
      await page.getByRole('heading', { name: 'Ajouter un lien' }).waitFor({ timeout: 15_000 });
      assert.equal(await page.getByLabel('Lien *').inputValue(), firstLink, 'The first link should flow directly into the real capture form');
      await page.getByRole('button', { name: 'Annuler' }).tap();
      await page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 10_000 });
    } else {
      await page.getByRole('button', { name: /Explorer ma bibliothèque/ }).tap();
    }
    await page.getByRole('heading', { name: 'Bibliothèque' }).waitFor({ timeout: 20_000 });
    credentials = await readWorkspaceCredentials(page);
    assert.ok(credentials?.token && credentials.token.length === 64, 'A private 256-bit workspace token must exist in IndexedDB');
    await page.screenshot({ path: path.join(outputDir, 'threadlens-' + width + 'x' + height + '-library.png'), fullPage: true });

    const dimensions = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      viewportHeight: window.innerHeight,
    }));
    assert.ok(dimensions.documentWidth <= dimensions.innerWidth + 1, 'No horizontal document overflow');
    assert.ok(dimensions.bodyWidth <= dimensions.innerWidth + 1, 'No horizontal body overflow');

    await page.getByRole('button', { name: 'Enregistrer un lien' }).tap();
    await page.getByRole('heading', { name: 'Ajouter un lien' }).waitFor();
    await page.getByLabel('Lien *').fill('https://example.com/threadlens-mobile-' + width);
    await page.getByLabel('Titre').fill('Validation tactile ' + width + 'px');
    await page.getByLabel('Notes').fill('Note de validation mobile ' + width);
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).tap();
    await page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 15_000 });
    const savedMobileCard = page.locator('.mobile-item-card').filter({ hasText: 'Validation tactile ' + width + 'px' });
    await savedMobileCard.waitFor({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Recherche' }).tap();
    await page.getByRole('heading', { name: 'Universal Search' }).waitFor();
    const search = page.getByLabel('Rechercher dans ta bibliothèque');
    await search.tap();
    await search.fill('Note de validation mobile ' + width);
    await page.getByText('Validation tactile ' + width + 'px').waitFor();

    await page.getByRole('link', { name: 'Réglages' }).tap();
    await page.getByRole('heading', { name: 'Ta bibliothèque, sur tes appareils' }).waitFor();
    await page.getByText('Clé privée de bibliothèque').waitFor();
    credentials = await readWorkspaceCredentials(page);
    assert.ok(credentials?.token && credentials.token.length === 64, 'A private 256-bit workspace token must exist in IndexedDB');
    const localStorageLength = await page.evaluate(() => localStorage.length);
    assert.equal(localStorageLength, 0, 'The app must not write data to localStorage');

    await addSevenSeedItems(page, credentials.token, width);
    // Plus is intentionally rendered on the Library surface, not in Settings.
    await page.locator('.mobile-brand').tap();
    await page.getByRole('heading', { name: 'Bibliothèque', exact: true, level: 1 }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Bibliothèque', exact: true, level: 1 }).waitFor();
    await page.getByText('POUR LES BIBLIOTHÈQUES QUI GRANDISSENT').waitFor({ timeout: 10_000 });
    const paywallButton = page.getByRole('button', { name: /Comparer les formules/ });
    const paywallGeometry = await page.evaluate(() => {
      const button = [...document.querySelectorAll('.soft-paywall button')].find((node) => node.textContent?.includes('Comparer les formules'));
      const nav = document.querySelector('.mobile-bottom-nav');
      if (!button || !nav) return null;
      const buttonRect = button.getBoundingClientRect();
      const navRect = nav.getBoundingClientRect();
      return { buttonBottom: buttonRect.bottom, navTop: navRect.top, fullyAboveNavigation: buttonRect.bottom <= navRect.top };
    });
    assert.ok(paywallGeometry?.fullyAboveNavigation, 'The subscription action must remain above the fixed bottom navigation: ' + JSON.stringify(paywallGeometry));
    await page.screenshot({ path: path.join(outputDir, 'threadlens-' + width + 'x' + height + '-paywall.png'), fullPage: true });
    await paywallButton.tap();
    await page.getByRole('heading', { name: 'Abonnements ThreadLens' }).waitFor();
    await page.getByText(/1.?500/).first().waitFor();
    await page.getByText(/4.?500/).first().waitFor();
    await page.getByText(/1.?000 contenus maximum/).waitFor();
    await page.getByText(/5.?000 contenus maximum/).waitFor();
    await page.getByRole('button', { name: 'Choisir Plus' }).tap();
    await page.locator('#saspay-customer-name').fill('ThreadLens QA');
    await page.locator('#saspay-customer-email').fill('qa@example.com');
    await page.getByRole('button', { name: /Continuer vers SasPay/ }).tap();
    await page.getByRole('heading', { name: 'Paiement SasPay de test' }).waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Simuler un paiement confirmé' }).click();
    await page.getByText(/Paiement confirmé/).waitFor({ timeout: 15_000 });
    await page.getByText('ThreadLens Plus', { exact: false }).first().waitFor();
    assert.equal(simulatedPlan, 'plus', 'The mocked provider confirmation must activate Plus after server verification');
    await page.screenshot({ path: path.join(outputDir, 'threadlens-' + width + 'x' + height + '-paid.png'), fullPage: true });

    const evidence = path.join(outputDir, 'threadlens-' + width + 'x' + height + '.png');
    await page.screenshot({ path: evidence, fullPage: true });

    const deletion = await page.evaluate(async (token) => {
      const response = await fetch('/api/workspace', { method: 'DELETE', headers: { authorization: 'Bearer ' + token } });
      const body = await response.text();
      const request = indexedDB.deleteDatabase('threadlens');
      await new Promise((resolve) => {
        request.onsuccess = resolve;
        request.onerror = resolve;
        request.onblocked = resolve;
      });
      return { status: response.status, body };
    }, credentials.token);
    assert.equal(deletion.status, 200, 'Staging workspace cleanup must succeed: ' + JSON.stringify(deletion));
    workspaceDeleted = true;

    const fatalHttpFailures = httpFailures.filter((failure) => !(failure.status === 422 && new URL(failure.url).pathname === '/api/metadata'));
    assert.deepEqual(errors, [], 'No uncaught page errors during the mobile flow: ' + errors.join(' | '));
    assert.deepEqual(fatalHttpFailures, [], 'Unexpected HTTP failures during the mobile flow: ' + JSON.stringify(httpFailures));
    console.log(JSON.stringify({ viewport: width + 'x' + height, passed: true, dimensions, localStorageLength, evidence }, null, 2));
  } finally {
    await page.screenshot({ path: path.join(outputDir, 'threadlens-' + width + 'x' + height + '-diagnostic.png'), fullPage: true }).catch(() => undefined);
    if (credentials?.token && !workspaceDeleted) {
      await page.evaluate(async (token) => {
        try {
          await fetch('/api/workspace', { method: 'DELETE', headers: { authorization: 'Bearer ' + token } });
        } catch {
          // The staging database is disposable; keep the UI failure as the primary result.
        }
      }, credentials.token).catch(() => undefined);
    }
    await context.close();
  }
}

const browser = await chromium.launch({ headless: true });
try {
  await validateViewport(browser, 360, 800);
  await validateViewport(browser, 390, 844);
} finally {
  await browser.close();
}
