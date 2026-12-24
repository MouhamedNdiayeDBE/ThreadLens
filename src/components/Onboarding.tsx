import { useState } from 'react';
import { Icon } from './Icon';

const FOCUSES = [
  { value: 'études', label: 'Apprendre & réviser', detail: 'Cours, tutoriels et explications', icon: 'book-open' as const },
  { value: 'veille', label: 'Faire de la veille', detail: 'Articles, discussions et actualités', icon: 'radar' as const },
  { value: 'projets', label: 'Construire des projets', detail: 'Références, idées et documentation', icon: 'layers' as const },
  { value: 'inspiration', label: 'Garder de l’inspiration', detail: 'Créations, vidéos et découvertes', icon: 'sparkles' as const },
  { value: 'personnel', label: 'Un peu de tout', detail: 'Une mémoire personnelle pour le web', icon: 'bookmark' as const },
];

export function Onboarding({ onComplete }: { onComplete: (focus: string) => Promise<void> }) {
  const [focus, setFocus] = useState('personnel');
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);

  async function finish() {
    if (saving) return;
    setSaving(true);
    try {
      await onComplete(focus);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="onboarding-screen">
      <div className="onboarding-card">
        <a className="onboarding-brand" href="#/library" aria-label="ThreadLens">
          <img src="/assets/threadlens-logo-option-2-024.png" alt="ThreadLens" />
        </a>
        <div className="onboarding-progress" aria-label={step === 0 ? 'Étape 1 sur 2' : 'Étape 2 sur 2'}>
          <span className={step === 0 ? 'is-current' : 'is-done'} />
          <span className={step === 1 ? 'is-current' : ''} />
        </div>

        {step === 0 ? (
          <>
            <p className="onboarding-eyebrow">VOTRE MÉMOIRE DU WEB</p>
            <h1>Qu’aimerais-tu retrouver plus facilement ?</h1>
            <p className="onboarding-lead">ThreadLens garde les liens utiles et le contexte qui te permettra de les comprendre plus tard.</p>
            <div className="onboarding-focus-list">
              {FOCUSES.map((choice) => (
                <button
                  type="button"
                  key={choice.value}
                  className={'onboarding-focus-option' + (focus === choice.value ? ' is-selected' : '')}
                  aria-pressed={focus === choice.value}
                  onClick={() => setFocus(choice.value)}
                >
                  <span className="onboarding-option-icon"><Icon name={choice.icon} size={19} /></span>
                  <span className="onboarding-option-copy"><strong>{choice.label}</strong><small>{choice.detail}</small></span>
                  <span className="onboarding-option-check"><Icon name="check" size={15} /></span>
                </button>
              ))}
            </div>
            <button type="button" className="button primary onboarding-primary" onClick={() => setStep(1)}>
              Continuer <Icon name="arrow-right" size={16} />
            </button>
          </>
        ) : (
          <>
            <p className="onboarding-eyebrow">EN DEUX GESTES</p>
            <h1>Enregistre. Ajoute ton contexte. Retrouve.</h1>
            <div className="onboarding-how-list">
              <div><span>01</span><section><strong>Garde un lien</strong><p>Colle une adresse ou partage-la depuis ton navigateur, YouTube ou une autre application.</p></section></div>
              <div><span>02</span><section><strong>Ajoute ce qui compte</strong><p>Une note, quelques tags ou une collection suffisent pour ne pas perdre le fil.</p></section></div>
              <div><span>03</span><section><strong>Retrouve-le partout</strong><p>Ta bibliothèque est sauvegardée dans ThreadLens. Une clé privée dans les paramètres permet de la retrouver sur un autre appareil.</p></section></div>
            </div>
            <p className="onboarding-privacy"><Icon name="lock" size={15} /> Pas de compte e-mail obligatoire. Ta clé de bibliothèque donne accès à tes contenus : garde-la secrète.</p>
            <div className="onboarding-actions">
              <button type="button" className="button" onClick={() => setStep(0)} disabled={saving}>Retour</button>
              <button type="button" className="button primary" onClick={() => void finish()} disabled={saving}>
                {saving ? 'Préparation…' : 'Entrer dans ma bibliothèque'} <Icon name="arrow-right" size={16} />
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
