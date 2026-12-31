import { useMemo, useState, type FormEvent } from 'react';
import { Icon } from './Icon';
import { parseUserUrl } from '../services/url';

type OnboardingDestination = 'capture' | 'explore';
type Focus = 'personnel' | 'etudes' | 'travail' | 'inspiration';

const FOCUS_OPTIONS: Array<{ id: Focus; label: string; detail: string; icon: 'bookmark' | 'graduation-cap' | 'briefcase' | 'sparkles' }> = [
  { id: 'personnel', label: 'Ma vie perso', detail: 'Tout ce que je veux garder', icon: 'bookmark' },
  { id: 'etudes', label: 'Mes études', detail: 'Cours, méthodes et références', icon: 'graduation-cap' },
  { id: 'travail', label: 'Mon travail', detail: 'Veille, projets et idées', icon: 'briefcase' },
  { id: 'inspiration', label: 'Mon inspiration', detail: 'Design, création et découvertes', icon: 'sparkles' },
];

export function Onboarding({
  onComplete,
}: {
  onComplete: (destination: OnboardingDestination, initialUrl?: string, focus?: Focus, shelfName?: string) => Promise<void>;
}) {
  const [url, setUrl] = useState('');
  const [focus, setFocus] = useState<Focus>('personnel');
  const [shelfName, setShelfName] = useState('Mes trouvailles');
  const [pinned, setPinned] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [tag, setTag] = useState('À revoir');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const progress = useMemo(() => 1 + (focus ? 1 : 0) + (shelfName.trim() ? 1 : 0) + (url.trim() ? 1 : 0), [focus, shelfName, url]);
  const selectedFocus = FOCUS_OPTIONS.find((option) => option.id === focus) ?? FOCUS_OPTIONS[0];

  async function start(destination: OnboardingDestination) {
    if (busy) return;
    const raw = url.trim();
    let parsedUrl: string | undefined;
    if (destination === 'capture' && raw) {
      const parsed = parseUserUrl(raw);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      parsedUrl = parsed.url;
    }
    if (!shelfName.trim()) {
      setError('Donne un nom à ta bibliothèque.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onComplete(destination, parsedUrl, focus, shelfName.trim().slice(0, 50));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de préparer ta bibliothèque. Réessaie.');
      setBusy(false);
    }
  }

  function capture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void start('capture');
  }

  return (
    <main className="onboarding-screen onboarding-hud" aria-labelledby="onboarding-title">
      <section className="onboarding-shell onboarding-hud-shell">
        <header className="onboarding-topbar">
          <a className="onboarding-brand" href="#/library" aria-label="ThreadLens">
            <img src="/assets/threadlens-play-icon-512.png" alt="" />
            <span className="onboarding-brand-wordmark">Thread<span>Lens</span></span>
          </a>
          <div className="onboarding-hud-status"><span className="onboarding-status-dot" /> ESPACE PERSONNEL <span className="onboarding-status-divider" /> CONFIGURATION</div>
        </header>

        <div className="onboarding-content onboarding-hud-content">
          <section className="onboarding-story onboarding-hud-stage">
            <div className="onboarding-hud-stage-top">
              <div><span className="onboarding-hud-overline">WORKSPACE / 001</span><strong>Construis ton espace.</strong></div>
              <span className="onboarding-hud-state"><i /> EN DIRECT</span>
            </div>
            <div className="onboarding-story-copy">
              <p className="onboarding-eyebrow"><span /> GARDE CE QUI COMPTE</p>
              <h1 id="onboarding-title">Les bonnes trouvailles méritent d’être <em>retrouvées.</em></h1>
              <p className="onboarding-lead">Une vidéo à revoir, un fil à relire, un article à garder. Tu gardes le lien et ce qui le rend important.</p>
            </div>

            <div className={'onboarding-object-workbench' + (pinned ? ' object-pinned' : '')}>
              <div className="onboarding-workbench-grid" aria-hidden="true" />
              <div className="onboarding-object-coordinate">OBJET / 0001 <span>42.06.18</span></div>
              <div className={'onboarding-object-card' + (flipped ? ' is-flipped' : '')}>
                {!flipped ? (
                  <div className="onboarding-object-front">
                    <div className="onboarding-object-card-top"><span><Icon name="bookmark" size={14}/> THREADLENS / SAVED</span><span className="onboarding-object-counter">01</span></div>
                    <div className="onboarding-object-source"><Icon name="play" size={17}/></div>
                    <div className="onboarding-object-copy">
                      <small>YOUTUBE.COM <i /> VIDÉO</small>
                      <strong>{url.trim() ? 'Ton prochain lien à retrouver.' : 'Une idée à garder.'}</strong>
                      <span>{shelfName.trim() || 'Ma bibliothèque'}</span>
                    </div>
                    <div className="onboarding-object-card-bottom"><span className={pinned ? 'pin-status active' : 'pin-status'}><Icon name="pin" size={12}/>{pinned ? 'ÉPINGLÉ' : 'OBJET LIBRE'}</span><span>{tag.toUpperCase()}</span></div>
                  </div>
                ) : (
                  <div className="onboarding-object-back">
                    <span>NOTE PRIVÉE / 001</span>
                    <strong>Pourquoi garder ce lien ?</strong>
                    <p>Une trouvaille n’est utile que si tu peux te rappeler pourquoi elle comptait.</p>
                    <span className="onboarding-object-back-foot">TON CONTEXTE RESTE AVEC LE LIEN.</span>
                  </div>
                )}
              </div>
              <div className="onboarding-object-actions">
                <button type="button" className={pinned ? 'object-tool active' : 'object-tool'} onClick={() => setPinned((value) => !value)}><Icon name="pin" size={14}/>{pinned ? 'Désépingler' : 'Épingler'}</button>
                <button type="button" className="object-tool" onClick={() => setFlipped((value) => !value)}><Icon name="rotate-3d" size={14}/>{flipped ? 'Face avant' : 'Voir la note'}</button>
                <div className="object-tag-switch" aria-label="Étiquette de démonstration">
                  {['À revoir', 'Important', 'Inspiration'].map((value) => <button type="button" key={value} className={tag === value ? 'active' : ''} onClick={() => setTag(value)}>{value}</button>)}
                </div>
              </div>
              <div className="onboarding-object-anchor onboarding-anchor-left"><i/> SAUVEGARDE LOCALE</div>
              <div className="onboarding-object-anchor onboarding-anchor-right"><i/> SYNCHRO PRÊTE</div>
            </div>

            <div className="onboarding-hud-readout">
              <div><span>ESPACE</span><strong>{shelfName.trim() || 'Sans nom'}</strong></div>
              <div><span>ORIENTATION</span><strong>{selectedFocus.label}</strong></div>
              <div><span>OBJET</span><strong>{pinned ? 'Épinglé' : 'Manipulable'}</strong></div>
            </div>
            <div className="onboarding-promise">
              <span className="onboarding-promise-icon"><Icon name="search" size={16}/></span>
              <p><strong>Pas une liste de liens de plus.</strong> Une mémoire que tu peux organiser, annoter et retrouver.</p>
            </div>
          </section>

          <section className="onboarding-start onboarding-hud-controls" aria-label="Configurer ma bibliothèque">
            <div className="onboarding-hud-progress">
              <div><span>INITIALISATION</span><strong>{Math.min(3, progress)} / 3</strong></div>
              <div className="onboarding-hud-progress-track"><span style={{ width: Math.min(100, (Math.min(3, progress) / 3) * 100) + '%' }}/></div>
              <div className="onboarding-hud-progress-labels"><span>Identité</span><span>Bibliothèque</span><span>Premier geste</span></div>
            </div>
            <div className="onboarding-start-heading">
              <p className="onboarding-step-kicker">01 / PERSONNALISATION</p>
              <h2>À quoi doit servir ton espace ?</h2>
              <p>Choisis une intention. Tu pourras tout modifier plus tard.</p>
            </div>

            <div className="onboarding-focus-grid" role="group" aria-label="Usage principal">
              {FOCUS_OPTIONS.map((option) => (
                <button type="button" key={option.id} className={'onboarding-focus-option' + (focus === option.id ? ' selected' : '')} aria-pressed={focus === option.id} onClick={() => setFocus(option.id)}>
                  <span className="onboarding-focus-icon"><Icon name={option.icon} size={17}/></span>
                  <span><strong>{option.label}</strong><small>{option.detail}</small></span>
                  <i className="onboarding-focus-check"><Icon name="check" size={12}/></i>
                </button>
              ))}
            </div>

            <div className="onboarding-divider onboarding-hud-divider"><span>02 / TON ESPACE</span></div>
            <div className="onboarding-field-block">
              <label htmlFor="onboarding-shelf-name">Nom de la bibliothèque</label>
              <div className="onboarding-url-field onboarding-shelf-field"><Icon name="folder" size={17}/><input id="onboarding-shelf-name" value={shelfName} onChange={(event) => setShelfName(event.target.value)} maxLength={50} placeholder="Mes trouvailles"/></div>
            </div>

            <form className="onboarding-capture-form onboarding-hud-form" onSubmit={capture} noValidate>
              <label htmlFor="onboarding-url">03 / TON PREMIER LIEN <span>FACULTATIF</span></label>
              <div className="onboarding-url-field">
                <Icon name="globe" size={18}/>
                <input id="onboarding-url" type="text" inputMode="url" autoComplete="url" spellCheck={false} placeholder="https://…" value={url} onChange={(event) => { setUrl(event.target.value); setError(''); }} aria-invalid={Boolean(error)} />
                {url.trim() && <button type="button" aria-label="Effacer le lien" onClick={() => { setUrl(''); setError(''); }}><Icon name="x" size={15}/></button>}
              </div>
              <p className="onboarding-url-help">YouTube, Instagram, TikTok, Reddit, X ou n’importe quel site.</p>
              {error && <p className="onboarding-error" role="alert">{error}</p>}
              <button type="submit" className="button primary onboarding-primary" disabled={busy}>
                {busy ? 'Préparation…' : 'Ajouter mon premier lien'}
                {!busy && <Icon name="arrow-right" size={17}/>}
              </button>
            </form>

            <div className="onboarding-divider onboarding-hud-divider"><span>OU COMMENCER SANS LIEN</span></div>
            <button type="button" className="onboarding-explore" onClick={() => void start('explore')} disabled={busy}>Explorer ma bibliothèque <Icon name="arrow-right" size={16}/></button>
            <div className="onboarding-trust"><span className="onboarding-trust-icon"><Icon name="lock" size={17}/></span><p><strong>Ton espace est privé.</strong> Seul ton compte peut le retrouver sur tes appareils.</p></div>
          </section>
        </div>

        <footer className="onboarding-bottomline">
          <span><Icon name="shield-check" size={13}/> COMPTE PERSONNEL</span>
          <span><Icon name="cloud" size={13}/> SYNCHRONISATION PRIVÉE</span>
          <span><Icon name="sliders" size={13}/> TOUT RESTE MODIFIABLE</span>
        </footer>
      </section>
    </main>
  );
}
