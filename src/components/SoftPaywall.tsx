import { useState } from 'react';
import { Icon } from './Icon';
import { useLibrary } from '../store';

export function SoftPaywall() {
  const {
    items,
    onboardingCompletedAt,
    paywallDismissedUntil,
    plusInterestAt,
    dismissPaywall,
    expressPlusInterest,
  } = useLibrary();
  const [expanded, setExpanded] = useState(false);

  const visible = Boolean(onboardingCompletedAt) &&
    items.length >= 8 &&
    !plusInterestAt &&
    (!paywallDismissedUntil || paywallDismissedUntil <= Date.now());

  if (!visible) return null;

  return (
    <aside className="soft-paywall" aria-label="Découvrir ThreadLens Plus">
      <div className="soft-paywall-mark"><Icon name="sparkles" size={18} /></div>
      <div className="soft-paywall-copy">
        <div className="soft-paywall-kicker">THREADLENS PLUS · EN PRÉPARATION</div>
        <strong>Ta bibliothèque commence à grandir.</strong>
        <p>Une formule avancée se prépare pour celles et ceux qui utilisent ThreadLens au quotidien.</p>
        {expanded && (
          <div className="soft-paywall-details">
            Les fonctionnalités, limites et tarifs seront présentés clairement avant toute souscription. Rien ne sera activé ni facturé sans ton accord.
          </div>
        )}
        <div className="soft-paywall-actions">
          <button type="button" className="button primary small" onClick={() => expanded ? void expressPlusInterest() : setExpanded(true)}>
            {expanded ? 'Me prévenir au lancement' : 'Découvrir Plus'} <Icon name="arrow-right" size={14} />
          </button>
          <button type="button" className="link-button" onClick={() => void dismissPaywall()}>Pas maintenant</button>
        </div>
      </div>
      <button type="button" className="soft-paywall-close" onClick={() => void dismissPaywall()} aria-label="Masquer cette proposition">
        <Icon name="x" size={16} />
      </button>
    </aside>
  );
}
