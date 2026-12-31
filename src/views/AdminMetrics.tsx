import { useState, type CSSProperties, type FormEvent } from 'react';

interface Metrics {
  generatedAt: string;
  definitions: {
    installation: string;
    activation: string;
    activity: string;
    paid: string;
    verifiedPeople: string;
  };
  workspaces: {
    gross: number;
    onboarded: number;
    activated: number;
    untracked: number;
  };
  identities: {
    trackedInstallations: number;
    activatedInstallations: number;
    verifiedPeople: null;
  };
  activeUsers: {
    last24Hours: number;
    last7Days: number;
    last30Days: number;
  };
  paying: {
    activeWorkspaces: number;
    linkedInstallations: number;
  };
}

const cardStyle: CSSProperties = {
  border: '1px solid var(--line, #e5e7eb)',
  borderRadius: 16,
  padding: 18,
  background: 'var(--surface, #fff)',
  minWidth: 0,
};

const valueStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 'clamp(1.8rem, 4vw, 2.5rem)',
  lineHeight: 1.1,
  fontWeight: 750,
  letterSpacing: '-.04em',
  marginTop: 8,
  fontVariantNumeric: 'tabular-nums',
};

export function AdminMetrics() {
  const [token, setToken] = useState('');
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function loadMetrics(event?: FormEvent) {
    event?.preventDefault();
    if (!token.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/metrics', {
        method: 'GET',
        headers: { authorization: 'Bearer ' + token.trim(), accept: 'application/json' },
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const payload = await response.json().catch(() => ({})) as { error?: string } & Partial<Metrics>;
      if (!response.ok) {
        if (response.status === 401) throw new Error('Jeton incorrect. Vérifie le secret configuré dans le Worker.');
        if (response.status === 404) throw new Error('Tableau de bord non activé : configure THREADLENS_ANALYTICS_ADMIN_TOKEN dans le Worker.');
        throw new Error(payload.error || 'Impossible de charger les métriques.');
      }
      setMetrics(payload as Metrics);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Erreur de connexion.');
      setMetrics(null);
    } finally {
      setBusy(false);
    }
  }

  function forgetAccess() {
    setToken('');
    setMetrics(null);
    setError('');
  }

  return (
    <main className="page" style={{ width: 'min(1080px, 100%)', margin: '0 auto', padding: '32px clamp(16px, 4vw, 40px)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '.12em', opacity: .65 }}>THREADLENS / INTERNE</p>
          <h1 style={{ margin: '8px 0', fontSize: 'clamp(1.7rem, 4vw, 2.4rem)' }}>Mesure d’adoption</h1>
          <p style={{ margin: 0, opacity: .72, maxWidth: 620 }}>Indicateurs de production agrégés. Aucun contenu de bibliothèque, nom, e-mail ou adresse IP n’est exposé dans ce tableau.</p>
        </div>
        {metrics && <button className="button" type="button" onClick={() => void loadMetrics()}>Actualiser</button>}
      </div>

      {!metrics ? (
        <form onSubmit={(event) => void loadMetrics(event)} style={{ ...cardStyle, marginTop: 28, maxWidth: 560 }}>
          <label htmlFor="metrics-token" style={{ display: 'block', fontWeight: 650, marginBottom: 8 }}>Jeton administrateur</label>
          <input
            id="metrics-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="THREADLENS_ANALYTICS_ADMIN_TOKEN"
            style={{ width: '100%', minHeight: 46, boxSizing: 'border-box' }}
          />
          <p style={{ fontSize: 13, opacity: .7, lineHeight: 1.5 }}>Le jeton reste uniquement dans la mémoire de cet onglet. Il n’est enregistré ni dans le navigateur ni dans la bibliothèque.</p>
          {error && <p role="alert" style={{ color: 'var(--danger, #b42318)', fontSize: 13 }}>{error}</p>}
          <button className="button primary" type="submit" disabled={busy || !token.trim()}>{busy ? 'Vérification…' : 'Ouvrir le tableau de bord'}</button>
        </form>
      ) : (
        <>
          <p style={{ fontSize: 12, opacity: .65, marginTop: 22 }}>Mis à jour le {new Date(metrics.generatedAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</p>
          <section aria-label="Espaces et activation" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 12, marginTop: 16 }}>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Espaces bruts</span>
              <strong style={valueStyle}>{metrics.workspaces.gross.toLocaleString('fr-FR')}</strong>
              <small style={{ opacity: .65 }}>Espaces conservés en production</small>
            </article>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Onboarding terminé</span>
              <strong style={valueStyle}>{metrics.workspaces.onboarded.toLocaleString('fr-FR')}</strong>
              <small style={{ opacity: .65 }}>Espaces ayant fini le parcours</small>
            </article>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Espaces activés</span>
              <strong style={valueStyle}>{metrics.workspaces.activated.toLocaleString('fr-FR')}</strong>
              <small style={{ opacity: .65 }}>Onboarding + premier lien sauvegardé</small>
            </article>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Sans mesure opt-in</span>
              <strong style={valueStyle}>{metrics.workspaces.untracked.toLocaleString('fr-FR')}</strong>
              <small style={{ opacity: .65 }}>Espaces non encore associés à une installation consentante</small>
            </article>
          </section>

          <h2 style={{ margin: '30px 0 12px', fontSize: 18 }}>Identités anonymes d’installation</h2>
          <section aria-label="Identités anonymes" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 12 }}>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Installations suivies</span>
              <strong style={valueStyle}>{metrics.identities.trackedInstallations.toLocaleString('fr-FR')}</strong>
              <small style={{ opacity: .65 }}>Consentement activé</small>
            </article>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Installations activées</span>
              <strong style={valueStyle}>{metrics.identities.activatedInstallations.toLocaleString('fr-FR')}</strong>
              <small style={{ opacity: .65 }}>Au moins un espace activé lié</small>
            </article>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Personnes vérifiées</span>
              <strong style={{ ...valueStyle, fontSize: '1.45rem' }}>Non mesurées</strong>
              <small style={{ opacity: .65 }}>Aucun compte ou passkey commun n’identifie une personne entre appareils</small>
            </article>
          </section>

          <h2 style={{ margin: '30px 0 12px', fontSize: 18 }}>Utilisateurs actifs — installations consentantes</h2>
          <section aria-label="Utilisateurs actifs" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 12 }}>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Actifs · 24 heures</span>
              <strong style={valueStyle}>{metrics.activeUsers.last24Hours.toLocaleString('fr-FR')}</strong>
            </article>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Actifs · 7 jours</span>
              <strong style={valueStyle}>{metrics.activeUsers.last7Days.toLocaleString('fr-FR')}</strong>
            </article>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Actifs · 30 jours</span>
              <strong style={valueStyle}>{metrics.activeUsers.last30Days.toLocaleString('fr-FR')}</strong>
            </article>
          </section>

          <h2 style={{ margin: '30px 0 12px', fontSize: 18 }}>Clients payants</h2>
          <section aria-label="Clients payants" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 12 }}>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Espaces payants actifs</span>
              <strong style={valueStyle}>{metrics.paying.activeWorkspaces.toLocaleString('fr-FR')}</strong>
              <small style={{ opacity: .65 }}>Droits confirmés, non expirés</small>
            </article>
            <article style={cardStyle}>
              <span style={{ fontSize: 13, opacity: .7 }}>Installations liées</span>
              <strong style={valueStyle}>{metrics.paying.linkedInstallations.toLocaleString('fr-FR')}</strong>
              <small style={{ opacity: .65 }}>Ne représente pas des personnes dédupliquées</small>
            </article>
          </section>

          <aside style={{ ...cardStyle, marginTop: 20, lineHeight: 1.6 }}>
            <strong>Définitions et limites</strong>
            <p style={{ marginBottom: 6 }}>{metrics.definitions.installation}</p>
            <p style={{ marginBottom: 6 }}>{metrics.definitions.activation}</p>
            <p style={{ marginBottom: 6 }}>{metrics.definitions.activity}</p>
            <p style={{ marginBottom: 6 }}>{metrics.definitions.paid}</p>
            <p style={{ marginBottom: 0 }}>{metrics.definitions.verifiedPeople}</p>
          </aside>
          {error && <p role="alert" style={{ color: 'var(--danger, #b42318)' }}>{error}</p>}
          <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
            <button className="button" type="button" onClick={forgetAccess}>Fermer et effacer le jeton</button>
          </div>
        </>
      )}

      <p style={{ marginTop: 30, fontSize: 12, opacity: .6 }}>
        Route privée non liée à la navigation : <code>#/internal/metrics</code>. La lecture est protégée côté Worker par un secret serveur.
      </p>
    </main>
  );
}
