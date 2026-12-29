import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';

type PublicPlan = {
  id: 'plus' | 'pro';
  name: string;
  amountXof: number;
  currency: 'XOF';
  billingPeriodDays: number;
  limits: { items: number; collections: number };
};
type BillingCatalogue = {
  provider: string;
  currency: 'XOF';
  billingPeriodDays: number;
  renewal: 'manual';
  paymentAvailable: boolean;
  plans: PublicPlan[];
};

const FALLBACK_PLANS: PublicPlan[] = [
  { id: 'plus', name: 'Plus', amountXof: 1500, currency: 'XOF', billingPeriodDays: 30, limits: { items: 1000, collections: 30 } },
  { id: 'pro', name: 'Pro', amountXof: 4500, currency: 'XOF', billingPeriodDays: 30, limits: { items: 5000, collections: 100 } },
];

function money(amount: number): string {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 }).format(amount);
}

export function LandingPage({ onStart }: { onStart: () => void }) {
  const [catalogue, setCatalogue] = useState<BillingCatalogue | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/billing/plans', { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Catalogue indisponible');
        return response.json() as Promise<BillingCatalogue>;
      })
      .then((data) => { if (active) setCatalogue(data); })
      .catch(() => { if (active) setCatalogue(null); });
    return () => { active = false; };
  }, []);

  const plans = catalogue?.plans?.length ? catalogue.plans : FALLBACK_PLANS;
  const paymentsOpen = catalogue?.paymentAvailable === true;

  return (
    <div className="marketing-page">
      <header className="marketing-header">
        <a className="marketing-brand" href="/" aria-label="ThreadLens accueil">
          <img src="/assets/threadlens-play-icon-512.png" alt="" />
          <span>Thread<span>Lens</span></span>
        </a>
        <nav aria-label="Navigation du site">
          <a href="#fonctionnement">Comment ça marche</a>
          <a href="#tarifs">Tarifs</a>
          <a href="/support">Aide</a>
        </nav>
        <button className="marketing-header-cta" type="button" onClick={onStart}>Ouvrir ma bibliothèque <Icon name="arrow-up-right" size={16}/></button>
      </header>

      <main>
        <section className="marketing-hero">
          <div className="marketing-hero-copy">
            <p className="marketing-eyebrow"><span/> TA MÉMOIRE PERSONNELLE DU WEB</p>
            <h1>Le lien est facile à garder. <em>Le retrouver, c’est autre chose.</em></h1>
            <p className="marketing-lead">ThreadLens garde tes liens, tes notes et la raison pour laquelle tu les as enregistrés. Une mémoire claire pour tout ce que tu apprends, découvres et construis en ligne.</p>
            <div className="marketing-actions">
              <button className="marketing-button primary" type="button" onClick={onStart}>Commencer gratuitement <Icon name="arrow-right" size={17}/></button>
              <a className="marketing-secondary-link" href="#fonctionnement"><Icon name="play-circle" size={18}/> Voir comment ça marche</a>
            </div>
            <div className="marketing-trust-row">
              <span><Icon name="lock" size={15}/> Espace privé</span>
              <span><Icon name="cloud" size={15}/> Synchronisation cloud</span>
              <span><Icon name="wifi-off" size={15}/> Accès hors connexion</span>
            </div>
          </div>

          <div className="marketing-product-stage" aria-label="Aperçu de la bibliothèque ThreadLens">
            <div className="marketing-stage-glow"/>
            <div className="marketing-app-window">
              <div className="marketing-window-top">
                <div className="marketing-window-brand"><img src="/assets/threadlens-play-icon-512.png" alt=""/> ThreadLens</div>
                <span className="marketing-window-private"><i/> ESPACE PRIVÉ</span>
              </div>
              <div className="marketing-window-body">
                <div className="marketing-window-heading">
                  <div><span>TA BIBLIOTHÈQUE</span><h2>Les idées à retrouver.</h2></div>
                  <span className="marketing-window-count">03 éléments</span>
                </div>
                <div className="marketing-search"><Icon name="search" size={16}/><span>Rechercher un lien, une note, un sujet…</span><kbd>/</kbd></div>
                <article className="marketing-resource">
                  <span className="marketing-resource-icon youtube"><Icon name="youtube" size={19}/></span>
                  <div className="marketing-resource-copy"><small>YOUTUBE · VIDÉO</small><strong>Comprendre les bases d’un bon système de design</strong><p><Icon name="sticky-note" size={13}/> À reprendre pour mon prochain projet.</p><div><b>DESIGN</b><b>À REVOIR</b></div></div>
                  <Icon name="bookmark-check" size={18}/>
                </article>
                <article className="marketing-resource">
                  <span className="marketing-resource-icon article"><Icon name="file-text" size={19}/></span>
                  <div className="marketing-resource-copy"><small>ARTICLE · WEB</small><strong>Construire une habitude d’apprentissage durable</strong><p><Icon name="sticky-note" size={13}/> La méthode en trois étapes.</p><div><b>APPRENTISSAGE</b></div></div>
                  <Icon name="bookmark-check" size={18}/>
                </article>
                <article className="marketing-resource compact">
                  <span className="marketing-resource-icon thread"><Icon name="message-circle" size={19}/></span>
                  <div className="marketing-resource-copy"><small>REDDIT · DISCUSSION</small><strong>Les outils que les développeurs gardent vraiment</strong></div>
                  <Icon name="bookmark-check" size={18}/>
                </article>
                <div className="marketing-window-footer"><span><i/> Tes liens restent à toi</span><span>Notes · Tags · Collections</span></div>
              </div>
            </div>
            <div className="marketing-float-card"><span><Icon name="check" size={15}/></span><div><strong>Contexte conservé</strong><small>Pas seulement le lien.</small></div></div>
          </div>
        </section>

        <section className="marketing-proof-strip" aria-label="Fonctionnalités ThreadLens">
          <div><Icon name="bookmark" size={18}/><span>Enregistre depuis le web</span></div>
          <div><Icon name="notebook-pen" size={18}/><span>Ajoute ton contexte</span></div>
          <div><Icon name="folders" size={18}/><span>Organise par collections</span></div>
          <div><Icon name="scan-search" size={18}/><span>Retrouve avec la recherche</span></div>
        </section>

        <section className="marketing-section" id="fonctionnement">
          <div className="marketing-section-heading">
            <p className="marketing-eyebrow">SIMPLE À UTILISER. UTILE À GARDER.</p>
            <h2>Trois gestes. Une mémoire qui travaille avec toi.</h2>
            <p>Au lieu d’empiler des favoris, transforme tes découvertes en ressources que tu peux vraiment réutiliser.</p>
          </div>
          <div className="marketing-steps">
            <article><span className="marketing-step-no">01</span><div className="marketing-step-icon"><Icon name="share-2" size={21}/></div><h3>Enregistre</h3><p>Colle une adresse ou partage une page depuis ton navigateur, YouTube, Reddit et les autres sites.</p></article>
            <article><span className="marketing-step-no">02</span><div className="marketing-step-icon"><Icon name="notebook-pen" size={21}/></div><h3>Garde le contexte</h3><p>Ajoute une note, des tags ou une collection pour te souvenir de ce qui mérite ton attention.</p></article>
            <article><span className="marketing-step-no">03</span><div className="marketing-step-icon"><Icon name="search-check" size={21}/></div><h3>Retrouve</h3><p>Recherche dans tes titres, notes et contenus enregistrés au lieu de fouiller tes onglets.</p></article>
          </div>
        </section>

        <section className="marketing-quote-section">
          <div><p className="marketing-eyebrow">FAIT POUR LES ESPRITS CURIEUX</p><h2>Apprendre, explorer, construire — sans perdre le fil.</h2></div>
          <div className="marketing-audience-grid">
            <div><Icon name="graduation-cap" size={20}/><strong>Apprendre</strong><span>Cours, tutoriels et références à revoir.</span></div>
            <div><Icon name="radar" size={20}/><strong>Faire sa veille</strong><span>Articles, discussions et actualités utiles.</span></div>
            <div><Icon name="layers" size={20}/><strong>Construire</strong><span>Documentation, idées et inspirations de projet.</span></div>
          </div>
        </section>

        <section className="marketing-section marketing-pricing" id="tarifs">
          <div className="marketing-section-heading">
            <p className="marketing-eyebrow">COMMENCE GRATUITEMENT</p>
            <h2>La bonne capacité pour ta bibliothèque.</h2>
            <p>Les fonctions essentielles restent gratuites. Passe à une formule supérieure quand ta bibliothèque grandit.</p>
          </div>
          <div className="marketing-pricing-grid">
            <article className="marketing-price-card">
              <span className="marketing-price-label">POUR COMMENCER</span><h3>Gratuit</h3><p className="marketing-price-value">0 <small>FCFA</small></p><p>Pour organiser tes premières découvertes.</p>
              <ul><li>100 contenus</li><li>3 collections</li><li>Notes, tags et recherche</li><li>Synchronisation et export</li></ul>
              <button type="button" onClick={onStart}>Créer ma bibliothèque <Icon name="arrow-right" size={16}/></button>
            </article>
            {plans.map((plan) => (
              <article key={plan.id} className={'marketing-price-card'+(plan.id === 'pro' ? ' featured' : '')}>
                {plan.id === 'pro' && <span className="marketing-price-badge">GRANDE BIBLIOTHÈQUE</span>}
                <span className="marketing-price-label">ACCÈS 30 JOURS</span><h3>ThreadLens {plan.name}</h3>
                <p className="marketing-price-value">{money(plan.amountXof)}<small> / 30 jours</small></p>
                <p>{plan.id === 'plus' ? 'Pour une bibliothèque qui grandit.' : 'Pour un usage intensif et de grandes collections.'}</p>
                <ul><li>{plan.limits.items.toLocaleString('fr-FR')} contenus</li><li>{plan.limits.collections} collections</li><li>Toutes les fonctions gratuites</li><li>Accès prolongé 30 jours après paiement</li></ul>
                <button type="button" disabled={!paymentsOpen} onClick={onStart}>
                  {paymentsOpen ? 'Commencer avec ' + plan.name : 'Paiement bientôt disponible'}
                  {paymentsOpen && <Icon name="arrow-right" size={16}/>}
                </button>
              </article>
            ))}
          </div>
          <p className="marketing-pricing-note">Paiement Web via SasPay en XOF lorsque le compte marchand est activé. Chaque paiement ouvre 30 jours d’accès ; le renouvellement est manuel, sans prélèvement automatique. Sur Android, les paiements ne sont pas proposés via ce site.</p>
        </section>

        <section className="marketing-final-cta">
          <div><p className="marketing-eyebrow">LA PROCHAINE BONNE TROUVAILLE T’ATTEND</p><h2>Garde le lien. N’oublie plus pourquoi il compte.</h2><p>Ta bibliothèque personnelle commence gratuitement.</p></div>
          <button className="marketing-button primary" type="button" onClick={onStart}>Commencer gratuitement <Icon name="arrow-right" size={17}/></button>
        </section>
      </main>

      <footer className="marketing-footer">
        <a className="marketing-brand" href="/"><img src="/assets/threadlens-play-icon-512.png" alt=""/><span>Thread<span>Lens</span></span></a>
        <p>Ta mémoire personnelle du web.</p>
        <nav aria-label="Liens légaux"><a href="/privacy">Confidentialité</a><a href="/terms/">Conditions</a><a href="/support">Support</a></nav>
        <small>© {new Date().getFullYear()} ThreadLens</small>
      </footer>
    </div>
  );
}
