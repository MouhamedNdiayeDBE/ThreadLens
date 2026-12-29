import { Icon } from './Icon';
import { Capacitor } from '@capacitor/core';
import { useLibrary } from '../store';

export function SoftPaywall() {
  const { items, onboardingCompletedAt, paywallDismissedUntil, dismissPaywall } = useLibrary();
  const visible = Boolean(onboardingCompletedAt) &&
    items.length >= 8 &&
    (!paywallDismissedUntil || paywallDismissedUntil <= Date.now());

  if (!visible || Capacitor.isNativePlatform()) return null;

  return (
    <aside className="soft-paywall" aria-labelledby="soft-paywall-title">
      <div className="soft-paywall-main">
        <span className="soft-paywall-mark"><Icon name="sparkles" size={19} /></span>
        <div className="soft-paywall-copy">
          <p className="soft-paywall-kicker">POUR LES BIBLIOTHÈQUES QUI GRANDISSENT</p>
          <h2 id="soft-paywall-title">Ta mémoire du web prend de l’ampleur.</h2>
          <p>Tu as déjà {items.length.toLocaleString('fr-FR')} contenus. Garde tout ton univers au même endroit, sans perdre ce que tu as déjà enregistré.</p>
          <div className="soft-paywall-benefits" aria-label="Limites des formules">
            <span><strong>1 000</strong><small>contenus · Plus</small></span>
            <span><strong>5 000</strong><small>contenus · Pro</small></span>
            <span><strong>100</strong><small>collections · Pro</small></span>
          </div>
          <div className="soft-paywall-actions">
            <button type="button" className="button primary small" onClick={() => { window.location.hash = '#/settings'; }}>
              Comparer les formules <Icon name="arrow-right" size={14} />
            </button>
            <button type="button" className="link-button" onClick={() => void dismissPaywall()}>Pas maintenant</button>
          </div>
          <p className="soft-paywall-note">Les formules supérieures sont proposées sur le site Web via SasPay. Chaque paiement ouvre 30 jours d’accès, sans prélèvement automatique. Tes contenus existants ne sont jamais supprimés.</p>
        </div>
      </div>
      <button type="button" className="soft-paywall-close" onClick={() => void dismissPaywall()} aria-label="Masquer cette proposition"><Icon name="x" size={16} /></button>
    </aside>
  );
}
