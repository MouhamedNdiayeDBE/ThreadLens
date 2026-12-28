import { useState } from 'react';
import { Icon } from './Icon';

const FOCUSES = [
  { value: 'études', label: 'Apprendre', detail: 'Cours, tutoriels et explications', icon: 'book-open' as const },
  { value: 'veille', label: 'Faire de la veille', detail: 'Articles, discussions et actualités', icon: 'radar' as const },
  { value: 'projets', label: 'Construire', detail: 'Références, idées et documentation', icon: 'layers' as const },
  { value: 'inspiration', label: 'Trouver l’inspiration', detail: 'Créations, vidéos et découvertes', icon: 'sparkles' as const },
  { value: 'personnel', label: 'Un peu de tout', detail: 'Ma mémoire personnelle du web', icon: 'bookmark' as const },
];

export function Onboarding({ onComplete }: { onComplete: (focus: string) => Promise<void> }) {
  const [focus, setFocus] = useState('personnel');
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function finish() {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await onComplete(focus);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de préparer ta bibliothèque. Réessaie.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="onboarding-screen">
      <section className="onboarding-layout" aria-label="Bienvenue dans ThreadLens">
        <div className="onboarding-story">
          <a className="onboarding-brand" href="#/library" aria-label="ThreadLens">
            <img src="/assets/threadlens-logo-option-2-024.png" alt="ThreadLens" />
          </a>
          <div className="onboarding-story-copy">
            <p className="onboarding-eyebrow">TA MÉMOIRE DU WEB</p>
            <h1 id="onboarding-title">Le web est immense. <span>Garde le fil.</span></h1>
            <p>Les bonnes idées méritent mieux qu’un onglet oublié. Enregistre ce qui compte, ajoute ton contexte et retrouve-le au bon moment.</p>
          </div>
          <div className="onboarding-preview" aria-hidden="true">
            <div className="onboarding-preview-window">
              <div className="onboarding-preview-top">
                <span className="onboarding-preview-dots"><i /><i /><i /></span>
                <span>Bibliothèque personnelle</span>
                <span className="onboarding-preview-counter">08</span>
              </div>
              <div className="onboarding-preview-resource">
                <span className="onboarding-preview-source"><Icon name="globe" size={18} /></span>
                <div><strong>Une idée à garder</strong><small>youtube.com · Vidéo enregistrée</small></div>
                <Icon name="bookmark" size={17} />
              </div>
              <div className="onboarding-preview-tags">
                <span>À revoir</span><span>Inspiration</span><span>Design</span>
              </div>
              <div className="onboarding-preview-note">
                <Icon name="file-text" size={15} />
                <span>« Le détail qui change tout… »</span>
              </div>
            </div>
            <div className="onboarding-preview-float onboarding-preview-search">
              <Icon name="search" size={16} /><span>Retrouver une idée</span><kbd>⌘ K</kbd>
            </div>
            <div className="onboarding-preview-float onboarding-preview-saved">
              <span className="onboarding-preview-saved-icon"><Icon name="check" size={14} /></span>
              <span><strong>Bien sauvegardé</strong><small>À retrouver quand tu veux</small></span>
            </div>
          </div>
          <div className="onboarding-story-footer">
            <span className="onboarding-story-indicator" />
            <span>Simple à utiliser. Privé par défaut. À toi.</span>
          </div>
        </div>

        <div className="onboarding-panel">
          <div className="onboarding-panel-top">
            <span>BIENVENUE</span><span>0{step + 1} <i>/ 02</i></span>
          </div>
          <div className="onboarding-progress" role="progressbar" aria-label="Progression de l’onboarding" aria-valuemin={1} aria-valuemax={2} aria-valuenow={step + 1} aria-valuetext={step === 0 ? 'Étape 1 sur 2' : 'Étape 2 sur 2'}>
            <span className={step === 0 ? 'is-current' : 'is-done'} />
            <span className={step === 1 ? 'is-current' : ''} />
          </div>

          {step === 0 ? (
            <>
              <div className="onboarding-panel-heading">
                <p className="onboarding-step-kicker">TON ESPACE, TON USAGE</p>
                <h2>Qu’aimerais-tu retrouver plus facilement ?</h2>
                <p>Choisis ce qui te ressemble. Tu pourras tout organiser à ta façon ensuite.</p>
              </div>
              <div className="onboarding-focus-list" role="group" aria-label="Choisir un usage principal">
                {FOCUSES.map((choice) => (
                  <button type="button" key={choice.value} className={'onboarding-focus-option' + (focus === choice.value ? ' is-selected' : '')} aria-pressed={focus === choice.value} onClick={() => setFocus(choice.value)}>
                    <span className="onboarding-option-icon"><Icon name={choice.icon} size={19} /></span>
                    <span className="onboarding-option-copy"><strong>{choice.label}</strong><small>{choice.detail}</small></span>
                    <span className="onboarding-option-check"><Icon name="check" size={14} /></span>
                  </button>
                ))}
              </div>
              <div className="onboarding-panel-footer">
                <span>Personnalisé en moins d’une minute</span>
                <button type="button" className="button primary onboarding-primary" onClick={() => setStep(1)}>Continuer <Icon name="arrow-right" size={16} /></button>
              </div>
            </>
          ) : (
            <>
              <div className="onboarding-panel-heading">
                <p className="onboarding-step-kicker">UN FLUX TOUT SIMPLE</p>
                <h2>Enregistre. Ajoute ton contexte. Retrouve.</h2>
                <p>Pas de configuration interminable. Ta bibliothèque est prête à accueillir tes premières trouvailles.</p>
              </div>
              <div className="onboarding-how-list">
                <div><span className="onboarding-how-number">01</span><section><strong>Capture ce qui t’intéresse</strong><p>Colle un lien ou partage-le depuis ton navigateur, YouTube ou une autre application.</p></section></div>
                <div><span className="onboarding-how-number">02</span><section><strong>Garde le contexte</strong><p>Ajoute une note, quelques tags ou une collection pour te souvenir de l’essentiel.</p></section></div>
                <div><span className="onboarding-how-number">03</span><section><strong>Retrouve au bon moment</strong><p>Recherche, filtres et collections t’aident à remettre la main sur chaque ressource.</p></section></div>
              </div>
              <div className="onboarding-privacy">
                <span><Icon name="lock" size={17} /></span>
                <p><strong>Ta bibliothèque reste privée.</strong> Aucun compte e-mail n’est nécessaire. Ta clé personnelle permet de retrouver ton espace sur un autre appareil : garde-la en lieu sûr.</p>
              </div>
              {error && <p className="onboarding-error" role="alert">{error}</p>}
              <div className="onboarding-panel-footer onboarding-actions">
                <button type="button" className="button onboarding-back" onClick={() => { setStep(0); setError(''); }} disabled={saving}>Retour</button>
                <button type="button" className="button primary onboarding-primary" onClick={() => void finish()} disabled={saving}>
                  {saving ? 'Préparation…' : 'Ouvrir ma bibliothèque'} <Icon name="arrow-right" size={16} />
                </button>
              </div>
            </>
          )}
          <p className="onboarding-panel-legal">Aucune carte bancaire. Aucun compte à créer. Commence simplement.</p>
        </div>
      </section>
    </main>
  );
}
