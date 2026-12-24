import { SUBSCRIPTION_BILLING_ENABLED, SUBSCRIPTION_PLANS } from '../billing/plans';

export function SubscriptionPlans() {
  return (
    <div className="subscription-plans" aria-label="Formules mensuelles ThreadLens">
      {SUBSCRIPTION_PLANS.map((plan) => (
        <article
          key={plan.id}
          className={`subscription-plan${plan.highlighted ? ' subscription-plan-highlighted' : ''}`}
        >
          <div className="subscription-plan-heading">
            <h3>ThreadLens {plan.name}</h3>
            {plan.highlighted && <span className="subscription-plan-badge">Pour les usages intensifs</span>}
          </div>
          <p className="subscription-plan-price">
            <strong>{plan.priceLabel}</strong>
            <span>/ mois</span>
          </p>
          <p className="subscription-plan-audience">{plan.audience}</p>
          <div className="subscription-plan-details">
            <span className="subscription-plan-details-label">Avantages prévus</span>
            <ul>
              {plan.plannedBenefits.map((benefit) => <li key={benefit}>{benefit}</li>)}
            </ul>
          </div>
          <button
            type="button"
            className={`button${plan.highlighted ? ' primary' : ''}`}
            disabled={!SUBSCRIPTION_BILLING_ENABLED}
            aria-disabled={!SUBSCRIPTION_BILLING_ENABLED}
            title={!SUBSCRIPTION_BILLING_ENABLED ? 'La facturation n’est pas encore activée.' : undefined}
          >
            {SUBSCRIPTION_BILLING_ENABLED ? 'Choisir cette formule' : 'Bientôt disponible'}
          </button>
          <p className="subscription-plan-status">Offre en préparation · aucun paiement possible pour le moment</p>
        </article>
      ))}
      <p className="subscription-plans-note">
        Les avantages et les limites définitifs seront confirmés avant l’ouverture des abonnements.
        Les fonctions actuelles restent accessibles gratuitement. Aucun prélèvement ne sera effectué sans activation explicite de la facturation.
      </p>
    </div>
  );
}
