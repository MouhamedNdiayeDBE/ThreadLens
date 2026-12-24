import { useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Icon } from './Icon';
import { DEFAULT_BILLING_STATUS, PLAN_LIMITS, SUBSCRIPTION_PLANS } from '../billing/plans';
import { useLibrary } from '../store';
import * as db from '../storage/db';
import { verifyGooglePlaySubscription } from '../services/workspace';

export function SubscriptionPlans() {
  const { items, collections, billing, refreshBillingStatus } = useLibrary();
  const [storeProducts, setStoreProducts] = useState<Record<string, { priceString: string; basePlanId: string; offerToken?: string }>>({});
  const [storeReady, setStoreReady] = useState(false);
  const [storeMessage, setStoreMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isAndroid = Capacitor.getPlatform() === 'android';
  const currentPlan = billing?.plan ?? 'free';
  const limits = billing ?? DEFAULT_BILLING_STATUS;

  const loadStore = useCallback(async () => {
    if (!isAndroid || !billing.billingAvailable) return;
    try {
      const { NativePurchases, PURCHASE_TYPE } = await import('@capgo/native-purchases');
      const support = await NativePurchases.isBillingSupported();
      if (!support.isBillingSupported) {
        setStoreMessage('Google Play Billing n’est pas disponible sur cet appareil.');
        return;
      }
      const result = await NativePurchases.getProducts({
        productIdentifiers: SUBSCRIPTION_PLANS.map((plan) => plan.productId),
        productType: PURCHASE_TYPE.SUBS,
      });
      const next: Record<string, { priceString: string; basePlanId: string; offerToken?: string }> = {};
      for (const product of result.products) {
        const record = product as unknown as {
          planIdentifier?: string;
          identifier?: string;
          priceString?: string;
          offerToken?: string;
        };
        if (!record.planIdentifier || !record.identifier || !record.priceString) continue;
        const matchingPlan = SUBSCRIPTION_PLANS.find((plan) =>
          plan.productId === record.planIdentifier && plan.basePlanId === record.identifier,
        );
        if (matchingPlan && !next[record.planIdentifier]) {
          next[record.planIdentifier] = {
            priceString: record.priceString,
            basePlanId: record.identifier,
            ...(record.offerToken ? { offerToken: record.offerToken } : {}),
          };
        }
      }
      setStoreProducts(next);
      setStoreReady(SUBSCRIPTION_PLANS.every((plan) => Boolean(next[plan.productId])));
      setStoreMessage(result.products.length === 0
        ? 'Les abonnements ne sont pas encore publiés ou disponibles dans Google Play.'
        : '');
    } catch (cause) {
      setStoreMessage(cause instanceof Error ? cause.message : 'Impossible de contacter Google Play Billing.');
    }
  }, [billing.billingAvailable, isAndroid]);

  const verifyTransaction = useCallback(async (productId: string, purchaseToken: string) => {
    const credentials = await db.getWorkspaceCredentials();
    if (!credentials) throw new Error('Clé de bibliothèque introuvable sur cet appareil.');
    await verifyGooglePlaySubscription(credentials, productId, purchaseToken);
    const { NativePurchases } = await import('@capgo/native-purchases');
    await NativePurchases.acknowledgePurchase({ purchaseToken });
    await refreshBillingStatus();
  }, [refreshBillingStatus]);

  useEffect(() => {
    void loadStore();
  }, [loadStore]);

  const restore = useCallback(async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { NativePurchases, PURCHASE_TYPE } = await import('@capgo/native-purchases');
      await NativePurchases.configure({ autoFinishTransactions: false });
      await NativePurchases.restorePurchases();
      const result = await NativePurchases.getPurchases({
        productType: PURCHASE_TYPE.SUBS,
        onlyCurrentEntitlements: true,
      });
      let restored = false;
      for (const purchase of result.purchases) {
        const record = purchase as unknown as { productIdentifier?: string; purchaseToken?: string };
        if (!record.productIdentifier || !record.purchaseToken) continue;
        if (!SUBSCRIPTION_PLANS.some((plan) => plan.productId === record.productIdentifier)) continue;
        await verifyTransaction(record.productIdentifier, record.purchaseToken);
        restored = true;
      }
      await refreshBillingStatus();
      setMessage(restored ? 'Abonnement vérifié et restauré.' : 'Aucun abonnement actif trouvé dans ce compte Google Play.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de restaurer les achats Google Play.');
    } finally {
      setBusy(false);
    }
  }, [refreshBillingStatus, verifyTransaction]);

  const manage = useCallback(async () => {
    try {
      const { NativePurchases } = await import('@capgo/native-purchases');
      await NativePurchases.manageSubscriptions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’ouvrir la gestion Google Play.');
    }
  }, []);

  const purchase = useCallback(async (productId: string) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const plan = SUBSCRIPTION_PLANS.find((entry) => entry.productId === productId);
      if (!plan) throw new Error('Formule inconnue.');
      if (!billing.billingAvailable) throw new Error('La validation Google Play n’est pas encore configurée côté serveur.');
      const credentials = await db.getWorkspaceCredentials();
      if (!credentials) throw new Error('Clé de bibliothèque introuvable sur cet appareil.');
      const selectedOffer = storeProducts[plan.productId];
      if (!selectedOffer || selectedOffer.basePlanId !== plan.basePlanId) {
        throw new Error('Cette offre Google Play n’est plus disponible. Actualise les formules puis réessaie.');
      }
      const { NativePurchases, PURCHASE_TYPE } = await import('@capgo/native-purchases');
      await NativePurchases.configure({ autoFinishTransactions: false });

      let replacement: {
        oldPurchaseToken?: string;
        oldProductIdentifier?: string;
        replacementMode?: 'CHARGE_PRORATED_PRICE' | 'DEFERRED';
      } = {};

      if (currentPlan !== 'free') {
        const support = await NativePurchases.isSubscriptionReplacementSupported();
        if (!support.supported) {
          throw new Error('Cette version de Google Play Billing ne permet pas encore de changer de formule. Mets l’application à jour ou gère ton abonnement dans Google Play.');
        }

        const currentProductId = currentPlan === 'plus' ? 'threadlens_plus' : 'threadlens_pro';
        const { purchases } = await NativePurchases.getPurchases({
          productType: PURCHASE_TYPE.SUBS,
          appAccountToken: credentials.id,
          onlyCurrentEntitlements: true,
        });
        const currentPurchase = purchases.find((purchase) =>
          purchase.productIdentifier === currentProductId && Boolean(purchase.purchaseToken),
        );
        if (!currentPurchase?.purchaseToken) {
          throw new Error('Abonnement Google Play introuvable. Restaure d’abord tes achats avant de changer de formule.');
        }

        const isUpgrade = PLAN_LIMITS[plan.id].items > PLAN_LIMITS[currentPlan].items;
        replacement = {
          oldPurchaseToken: currentPurchase.purchaseToken,
          oldProductIdentifier: currentProductId,
          replacementMode: isUpgrade ? 'CHARGE_PRORATED_PRICE' : 'DEFERRED',
        };
      }

      const result = await NativePurchases.purchaseProduct({
        productIdentifier: plan.productId,
        planIdentifier: selectedOffer.basePlanId,
        ...(selectedOffer.offerToken ? { offerToken: selectedOffer.offerToken } : {}),
        productType: PURCHASE_TYPE.SUBS,
        appAccountToken: credentials.id,
        quantity: 1,
        autoAcknowledgePurchases: false,
        ...replacement,
      });
      if (!result.purchaseToken) throw new Error('Google Play n’a pas fourni de jeton d’achat vérifiable.');
      await verifyTransaction(plan.productId, result.purchaseToken);
      setMessage('ThreadLens ' + plan.name + ' est activé pour cet espace.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'L’achat n’a pas pu être finalisé.');
    } finally {
      setBusy(false);
    }
  }, [billing.billingAvailable, storeProducts, verifyTransaction]);

  const activeUntil = useMemo(() => billing.expiresAt
    ? new Date(billing.expiresAt).toLocaleDateString('fr-FR')
    : null, [billing.expiresAt]);

  const itemPercent = Math.min(100, (items.length / limits.maxItems) * 100);
  const collectionPercent = Math.min(100, (collections.length / limits.maxCollections) * 100);

  return (
    <div className="subscription-area">
      <div className="subscription-current">
        <div>
          <span className="subscription-overline">FORMULE ACTUELLE</span>
          <strong>ThreadLens {currentPlan === 'free' ? 'Gratuit' : currentPlan === 'plus' ? 'Plus' : 'Pro'}</strong>
          <span className="subscription-current-meta">
            {currentPlan === 'free'
              ? 'Aucun abonnement payant actif.'
              : 'Valable jusqu’au ' + (activeUntil ?? '—') + (billing.autoRenewing ? ' · renouvellement automatique' : ' · renouvellement non confirmé')}
          </span>
        </div>
        <span className="subscription-current-icon"><Icon name={currentPlan === 'pro' ? 'folder' : currentPlan === 'plus' ? 'check' : 'bookmark'} size={20} /></span>
      </div>

      <div className="subscription-usage" aria-label="Utilisation des quotas">
        <div className="subscription-usage-row">
          <div><strong>Contenus</strong><span>{items.length.toLocaleString('fr-FR')} / {limits.maxItems.toLocaleString('fr-FR')}</span></div>
          <div className="subscription-progress"><span style={{ width: itemPercent + '%' }} /></div>
        </div>
        <div className="subscription-usage-row">
          <div><strong>Collections</strong><span>{collections.length} / {limits.maxCollections}</span></div>
          <div className="subscription-progress"><span style={{ width: collectionPercent + '%' }} /></div>
        </div>
        {(items.length > limits.maxItems || collections.length > limits.maxCollections) && (
          <p className="subscription-quota-warning">
            Tu dépasses la limite de la formule actuelle. Tes données restent intactes, mais les nouvelles créations seront bloquées jusqu’à repasser sous le quota ou à choisir une formule supérieure.
          </p>
        )}
      </div>

      <div className="subscription-shared-benefits">
        <strong>Inclus dans toutes les formules</strong>
        <span>Recherche · notes et passages · tags · collections · export JSON/CSV · synchronisation cloud</span>
      </div>

      <div className="subscription-plans">
        {SUBSCRIPTION_PLANS.map((plan) => {
          const selected = currentPlan === plan.id;
          const targetLimits = PLAN_LIMITS[plan.id];
          const storeProduct = storeProducts[plan.productId];
          const canBuy = isAndroid && billing.billingAvailable && storeReady && Boolean(storeProduct?.priceString) && !busy;
          return (
            <article key={plan.id} className={'subscription-plan' + (plan.highlighted ? ' subscription-plan-highlighted' : '')}>
              <div className="subscription-plan-heading">
                <h3>{'ThreadLens ' + plan.name}</h3>
                {plan.highlighted && <span className="subscription-plan-badge">Grande bibliothèque</span>}
              </div>
              <p className="subscription-plan-price">
                <strong>{storeProduct?.priceString ?? plan.priceLabel}</strong>
                <span>/ mois</span>
              </p>
              <p className="subscription-plan-audience">{plan.audience}</p>
              <div className="subscription-plan-details">
                <span className="subscription-plan-details-label">Limites mensuelles</span>
                <ul>
                  <li>{targetLimits.items.toLocaleString('fr-FR')} contenus maximum</li>
                  <li>{targetLimits.collections} collections maximum</li>
                </ul>
                <span className="subscription-plan-details-label">Avantages</span>
                <ul>{plan.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul>
              </div>
              <button
                type="button"
                className={'button' + (plan.highlighted ? ' primary' : '')}
                disabled={selected ? !isAndroid : !canBuy}
                onClick={() => {
                  if (selected && isAndroid) void manage();
                  else if (!selected) void purchase(plan.productId);
                }}
              >
                {selected
                  ? isAndroid ? 'Gérer mon abonnement' : 'Abonnement géré via Google Play'
                  : busy
                    ? 'Vérification…'
                    : canBuy
                      ? 'Choisir cette formule'
                      : isAndroid
                        ? 'Bientôt disponible sur Google Play'
                        : 'Disponible dans l’application Android'}
              </button>
              <p className="subscription-plan-status">
                {selected ? 'Ton abonnement actuel.' : 'Prix cible USD · tarif Play local affiché avant achat.'}
              </p>
            </article>
          );
        })}
      </div>

      <div className="subscription-actions">
        {isAndroid && (
          <button type="button" className="button" onClick={() => void restore()} disabled={busy || !billing.billingAvailable}>
            Restaurer mes achats
          </button>
        )}
        {!billing.billingAvailable && (
          <p className="subscription-plan-status">
            La validation des achats n’est pas encore configurée côté serveur. Aucun achat ne sera accepté ni débloqué avant cette vérification.
          </p>
        )}
        {storeMessage && <p className="muted small" role="status">{storeMessage}</p>}
        {message && <p className="success small" role="status">{message}</p>}
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    </div>
  );
}
