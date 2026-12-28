import { useState, type FormEvent } from 'react';
import { Icon } from './Icon';
import { parseUserUrl } from '../services/url';

type OnboardingDestination = 'capture' | 'explore';

export function Onboarding({
  onComplete,
}: {
  onComplete: (destination: OnboardingDestination, initialUrl?: string) => Promise<void>;
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start(destination: OnboardingDestination, initialUrl = '') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onComplete(destination, initialUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de préparer ta bibliothèque. Réessaie.');
      setBusy(false);
    }
  }

  function capture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = url.trim();
    if (!raw) {
      void start('capture');
      return;
    }
    const parsed = parseUserUrl(raw);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    void start('capture', parsed.url);
  }

  return (
    <main className="onboarding-screen" aria-labelledby="onboarding-title">
      <section className="onboarding-shell">
        <header className="onboarding-topbar">
          <a className="onboarding-brand" href="#/library" aria-label="ThreadLens">
            <img src="/assets/threadlens-play-icon-512.png" alt="" />
            <span className="onboarding-brand-wordmark">Thread<span>Lens</span></span>
          </a>
          <span className="onboarding-topnote"><span /> Ta mémoire personnelle du web</span>
        </header>

        <div className="onboarding-content">
          <section className="onboarding-story">
            <p className="onboarding-eyebrow"><span /> GARDE CE QUI COMPTE</p>
            <h1 id="onboarding-title">Les bonnes trouvailles méritent d’être <em>retrouvées.</em></h1>
            <p className="onboarding-lead">
              Une vidéo à revoir, un fil à relire, un article à garder.
              ThreadLens conserve le lien et ce qui le rend important pour toi.
            </p>

            <div className="onboarding-demo" aria-hidden="true">
              <div className="onboarding-demo-top">
                <span className="onboarding-demo-mark"><Icon name="bookmark" size={14} /></span>
                <span>TA BIBLIOTHÈQUE</span>
                <span className="onboarding-demo-live"><i /> PRÊTE À GARDER</span>
              </div>
              <article className="onboarding-demo-card">
                <span className="onboarding-demo-source"><Icon name="globe" size={18} /></span>
                <div className="onboarding-demo-copy">
                  <span className="onboarding-demo-meta">YOUTUBE.COM <i /> VIDÉO</span>
                  <strong>Le détail qui change tout dans une bonne expérience.</strong>
                  <span className="onboarding-demo-note"><Icon name="file-text" size={13} /> À revoir pour mon prochain projet.</span>
                </div>
                <span className="onboarding-demo-check"><Icon name="check" size={15} /></span>
              </article>
              <div className="onboarding-demo-footer">
                <span><i /> DESIGN</span><span><i /> À REVOIR</span>
                <small>Un lien. Son contexte. Toujours retrouvable.</small>
              </div>
            </div>

            <div className="onboarding-promise">
              <span className="onboarding-promise-icon"><Icon name="search" size={16} /></span>
              <p><strong>Tu ne sauvegardes pas juste une adresse.</strong> Tu gardes aussi la raison pour laquelle elle compte.</p>
            </div>
          </section>

          <section className="onboarding-start" aria-label="Commencer avec ThreadLens">
            <div className="onboarding-start-heading">
              <p className="onboarding-step-kicker">TON PREMIER GESTE</p>
              <h2>Qu’aimerais-tu ne plus perdre ?</h2>
              <p>Colle un lien public. ThreadLens préparera l’ajout avec les informations disponibles.</p>
            </div>

            <form className="onboarding-capture-form" onSubmit={capture} noValidate>
              <label htmlFor="onboarding-url">Un lien à garder <span>FACULTATIF</span></label>
              <div className="onboarding-url-field">
                <Icon name="globe" size={18} />
                <input
                  id="onboarding-url"
                  type="text"
                  inputMode="url"
                  autoComplete="url"
                  spellCheck={false}
                  placeholder="https://…"
                  value={url}
                  onChange={(event) => { setUrl(event.target.value); setError(''); }}
                  aria-invalid={Boolean(error)}
                  aria-describedby="onboarding-url-help"
                />
                {url.trim() && <button type="button" aria-label="Effacer le lien" onClick={() => { setUrl(''); setError(''); }}><Icon name="x" size={15} /></button>}
              </div>
              <p id="onboarding-url-help" className="onboarding-url-help">
                YouTube, Instagram, TikTok, Reddit, X ou n’importe quel site.
              </p>
              {error && <p className="onboarding-error" role="alert">{error}</p>}
              <button type="submit" className="button primary onboarding-primary" disabled={busy}>
                {busy ? 'Préparation…' : 'Ajouter mon premier lien'}
                {!busy && <Icon name="arrow-right" size={17} />}
              </button>
            </form>

            <div className="onboarding-divider"><span>OU</span></div>
            <button
              type="button"
              className="onboarding-explore"
              onClick={() => void start('explore')}
              disabled={busy}
            >
              Explorer ma bibliothèque <Icon name="arrow-right" size={16} />
            </button>

            <div className="onboarding-trust">
              <span className="onboarding-trust-icon"><Icon name="lock" size={17} /></span>
              <p><strong>Ton espace est privé.</strong> Il est préparé automatiquement. Sa clé d’accès se trouve dans Paramètres pour retrouver cette bibliothèque sur un autre appareil.</p>
            </div>
          </section>
        </div>

        <footer className="onboarding-bottomline">
          <span>Pas d’inscription par e-mail.</span>
          <span>Pas de carte bancaire pour commencer.</span>
          <span>Tu gardes le contrôle.</span>
        </footer>
      </section>
    </main>
  );
}
