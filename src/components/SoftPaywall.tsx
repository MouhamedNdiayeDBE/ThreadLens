import { Icon } from './Icon';
import { useLibrary } from '../store';

export function SoftPaywall() {
  const {
    items,
    onboardingCompletedAt,
    paywallDismissedUntil,
    dismissPaywall,
  } = useLibrary();

  const visible = Boolean(onboardingCompletedAt) &&
    items.length >= 8 &&
    (!paywallDismissedUntil || paywallDismissedUntil <= Date.now());

  if (!visible) return null;

  return (
    <aside className="soft-paywall" aria-label="Découvrir les abonnements ThreadLens">
      <div className="soft-paywall-mark"><Icon name="sparkles" size={18} /></div>
      <div className="soft-paywall-copy">
        <div className="soft-paywall-kicker">DEUX FORMULES · BIENTÔT DISPONIBLES</div>
        <strong>Ta bibliothèque prend de l’ampleur ?</strong>
        <p>Plus à 1,99 $US/mois ou Pro à 5,99 $US/mois. Consulte les offres dans les paramètres.</p>
        <div className="soft-paywall-actions">
          <button
            type="button"
            className="button primary small"
            onClick={() => { window.location.hash = '#/settings'; }}
          >
            Voir les formules <Icon name="arrow-right" size={14} />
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
