import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { Icon } from './Icon';
import { DEFAULT_BILLING_PLANS, DEFAULT_BILLING_STATUS, type BillingCatalogue, type PlanId, type SubscriptionPlan } from '../billing/plans';
import { useLibrary } from '../store';
import * as db from '../storage/db';
import { confirmSasPayCheckout, createSasPayCheckout, getBillingCatalogue } from '../services/workspace';

function formatXof(amount: number): string {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 }).format(amount);
}

function checkoutIdFromHash(): string | null {
  const hash = window.location.hash;
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  return new URLSearchParams(query).get('billing_checkout');
}

function clearCheckoutHash(): void {
  const route = window.location.hash.split('?')[0] || '#/settings';
  window.history.replaceState(null, '', window.location.pathname + window.location.search + route);
}

export function SubscriptionPlans() {
  const { items, collections, billing: rawBilling, refreshBillingStatus } = useLibrary();
  const billing = rawBilling ?? DEFAULT_BILLING_STATUS;
  const isNative = Capacitor.isNativePlatform();
  const [catalogue, setCatalogue] = useState<BillingCatalogue | null>(null);
  const [catalogueError, setCatalogueError] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const plans = catalogue?.plans?.length ? catalogue.plans : DEFAULT_BILLING_PLANS;
  const currentPlan = billing.plan;
  const activeUntil = useMemo(() => billing.expiresAt
    ? new Date(billing.expiresAt).toLocaleDateString('fr-FR')
    : null, [billing.expiresAt]);
  const itemPercent = Math.min(100, (items.length / billing.maxItems) * 100);
  const collectionPercent = Math.min(100, (collections.length / billing.maxCollections) * 100);
  const paymentAvailable = !isNative && Boolean(catalogue?.paymentAvailable && billing.billingAvailable);

  const refreshCatalogue = useCallback(async () => {
    try {
      const data = await getBillingCatalogue();
      setCatalogue(data);
      setCatalogueError('');
    } catch (cause) {
      setCatalogueError(cause instanceof Error ? cause.message : 'Impossible de charger les tarifs.');
    }
  }, []);

  const confirmPayment = useCallback(async (checkoutId: string) => {
    setBusy(true);
    setError('');
    setMessage('Vérification du paiement auprès de SasPay…');
    try {
      const credentials = await db.getWorkspaceCredentials();
      if (!credentials) throw new Error('Clé de bibliothèque introuvable sur cet appareil.');
      const result = await confirmSasPayCheckout(credentials, checkoutId);
      await refreshBillingStatus();
      if (result.payment.status === 'PAID') {
        setMessage('Paiement confirmé. ThreadLens ' + (result.billing?.plan ?? 'Plus') + ' est actif pour 30 jours.');
      } else {
        setMessage('SasPay n’a pas encore confirmé le paiement. Tu peux vérifier à nouveau dans quelques instants.');
      }
      if (result.payment.status === 'PAID' || ['FAILED', 'CANCELLED', 'EXPIRED'].includes(result.payment.status)) {
        clearCheckoutHash();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de vérifier ce paiement.');
    } finally {
      setBusy(false);
    }
  }, [refreshBillingStatus]);

  useEffect(() => {
    void refreshCatalogue();
  }, [refreshCatalogue]);

  useEffect(() => {
    if (isNative) return;
    const checkoutId = checkoutIdFromHash();
    if (checkoutId) void confirmPayment(checkoutId);
  }, [confirmPayment, isNative]);

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPlan || busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const credentials = await db.getWorkspaceCredentials();
      if (!credentials) throw new Error('Clé de bibliothèque introuvable sur cet appareil.');
      const checkout = await createSasPayCheckout(credentials, {
        plan: selectedPlan.id,
        customerName,
        customerEmail,
      });
      window.location.assign(checkout.payment.checkoutUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de démarrer le paiement SasPay.');
      setBusy(false);
    }
  }

  async function verifyPending(): Promise<void> {
    const pending = billing.pendingPayment;
    if (!pending) return;
    await confirmPayment(pending.id);
  }

  return (
    <div className="subscription-area">
      <div className="subscription-current">
        <div>
          <span className="subscription-overline">FORMULE ACTUELLE</span>
          <strong>ThreadLens {currentPlan === 'free' ? 'Gratuit' : currentPlan === 'plus' ? 'Plus' : 'Pro'}</strong>
          <span className="subscription-current-meta">
            {currentPlan === 'free'
              ? 'Aucun accès payant actif.'
              : 'Valable jusqu’au ' + (activeUntil ?? '—') + ' · renouvellement manuel'}
          </span>
        </div>
        <span className="subscription-current-icon"><Icon name={currentPlan === 'pro' ? 'folder' : currentPlan === 'plus' ? 'check' : 'bookmark'} size={20} /></span>
      </div>

      <div className="subscription-usage" aria-label="Utilisation des quotas">
        <div className="subscription-usage-row">
          <div><strong>Contenus</strong><span>{items.length.toLocaleString('fr-FR')} / {billing.maxItems.toLocaleString('fr-FR')}</span></div>
          <div className="subscription-progress"><span style={{ width: itemPercent + '%' }} /></div>
        </div>
        <div className="subscription-usage-row">
          <div><strong>Collections</strong><span>{collections.length} / {billing.maxCollections}</span></div>
          <div className="subscription-progress"><span style={{ width: collectionPercent + '%' }} /></div>
        </div>
        {(items.length > billing.maxItems || collections.length > billing.maxCollections) && (
          <p className="subscription-quota-warning">
            Tu dépasses la limite de ta formule. Tes données restent intactes, mais les nouvelles créations au-delà du quota sont bloquées.
          </p>
        )}
      </div>

      <div className="subscription-shared-benefits">
        <strong>Inclus dans toutes les formules</strong>
        <span>Recherche · notes et passages · tags · collections · export JSON/CSV · synchronisation cloud</span>
      </div>

      {isNative ? (
        <div className="subscription-native-note">
          <Icon name="shield-check" size={18}/>
          <div><strong>Gestion des accès sur Android</strong><p>Cette version Android permet de consulter les accès déjà associés à ta bibliothèque. Les paiements SasPay sont proposés uniquement sur le site Web, pas depuis l’application.</p></div>
        </div>
      ) : (
        <>
          <div className="subscription-plans">
            {plans.map((plan) => {
              const selected = currentPlan === plan.id && Boolean(activeUntil);
              return (
                <article key={plan.id} className={'subscription-plan' + (plan.highlighted ? ' subscription-plan-highlighted' : '')}>
                  <div className="subscription-plan-heading">
                    <h3>ThreadLens {plan.name}</h3>
                    {plan.highlighted && <span className="subscription-plan-badge">Bibliothèque avancée</span>}
                  </div>
                  <p className="subscription-plan-price"><strong>{formatXof(plan.amountXof)}</strong><span>/ 30 jours</span></p>
                  <p className="subscription-plan-audience">{plan.audience}</p>
                  <div className="subscription-plan-details">
                    <span className="subscription-plan-details-label">Capacité incluse</span>
                    <ul><li>{plan.limits.items.toLocaleString('fr-FR')} contenus maximum</li><li>{plan.limits.collections} collections maximum</li></ul>
                    <span className="subscription-plan-details-label">Avantages</span>
                    <ul>{plan.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul>
                  </div>
                  <button
                    type="button"
                    className={'button' + (plan.highlighted ? ' primary' : '')}
                    disabled={selected || !paymentAvailable || busy}
                    onClick={() => { setSelectedPlan(plan); setError(''); setMessage(''); }}
                  >
                    {selected ? 'Formule actuelle' : paymentAvailable ? 'Choisir ' + plan.name : 'Paiement bientôt disponible'}
                  </button>
                  <p className="subscription-plan-status">
                    {selected ? 'Accès actif jusqu’au ' + (activeUntil ?? '—') : 'Accès de 30 jours · renouvellement manuel'}
                  </p>
                </article>
              );
            })}
          </div>

          {selectedPlan && (
            <form className="saspay-checkout-form" onSubmit={(event) => void submitCheckout(event)}>
              <div><span className="subscription-overline">FINALISER LE PAIEMENT</span><h3>ThreadLens {selectedPlan.name} · {formatXof(selectedPlan.amountXof)}</h3><p>Ton accès sera activé pour 30 jours uniquement après confirmation du paiement par SasPay.</p></div>
              <div className="row">
                <div className="field"><label htmlFor="saspay-customer-name">Nom complet</label><input id="saspay-customer-name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} autoComplete="name" required maxLength={120}/></div>
                <div className="field"><label htmlFor="saspay-customer-email">Adresse e-mail</label><input id="saspay-customer-email" type="email" value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} autoComplete="email" required maxLength={254}/></div>
              </div>
              <div className="row-buttons">
                <button type="submit" className="button primary" disabled={busy || !paymentAvailable}>{busy ? 'Préparation du paiement…' : 'Continuer vers SasPay' } <Icon name="arrow-up-right" size={15}/></button>
                <button type="button" className="button" onClick={() => setSelectedPlan(null)} disabled={busy}>Annuler</button>
              </div>
            </form>
          )}

          {billing.pendingPayment && (
            <div className="subscription-pending-payment">
              <div><strong>Un paiement est en attente</strong><p>Commande {billing.pendingPayment.id.slice(0, 8).toUpperCase()} · {formatXof(billing.pendingPayment.amountXof)}</p></div>
              <div className="row-buttons">
                <button className="button" type="button" onClick={() => window.location.assign(billing.pendingPayment!.checkoutUrl)}>Reprendre le paiement</button>
                <button className="button" type="button" onClick={() => void verifyPending()} disabled={busy}>Vérifier le paiement</button>
              </div>
            </div>
          )}

          {!paymentAvailable && (
            <p className="subscription-plan-status">
              {catalogueError || 'Les paiements en ligne ne sont pas encore activés. Aucun montant ne sera débité depuis ThreadLens tant que le compte marchand SasPay et ses clés ne sont pas configurés.'}
            </p>
          )}
          <p className="subscription-plan-status">SasPay traite le paiement sur sa page sécurisée. ThreadLens ne reçoit pas les données de carte ou de portefeuille mobile. Le renouvellement est manuel ; aucun débit automatique n’est programmé.</p>
        </>
      )}

      {message && <p className="success small" role="status">{message}</p>}
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  );
}
