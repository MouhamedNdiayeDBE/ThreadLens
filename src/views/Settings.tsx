import { useEffect, useRef, useState } from 'react';
import { CONNECTORS, STATUS_LABELS } from '../integrations/connectors';
import { PLATFORM_LABELS, type Theme, type ViewMode } from '../models';
import { exportFilename, parseBackup, toCsv, toJson } from '../storage/backup';
import { exportTextFile } from '../integrations/nativeFiles';
import { useLibrary, type ImportSummary } from '../store';
import { SubscriptionPlans } from '../components/SubscriptionPlans';
import { AccountSettings } from '../components/AccountSettings';

const CONFIRM_WORD = 'SUPPRIMER';

export function Settings() {
  const lib = useLibrary();
  const { settings, updateSettings, items, collections, history, clearHistory, exportData, importBackup, deleteAllData, analyticsConsent, analyticsRemovalPending, setAnalyticsConsent } = lib;
  const fileRef = useRef<HTMLInputElement>(null);
  const [importMsg, setImportMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleted, setDeleted] = useState(false);
  const [analyticsSaving, setAnalyticsSaving] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const [storage, setStorage] = useState<{ persisted: boolean | null; usage: number | null }>({ persisted: null, usage: null });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const persisted = (await navigator.storage?.persisted?.().catch(() => null)) ?? null;
      const estimate = (await navigator.storage?.estimate?.().catch(() => null)) ?? null;
      if (!cancelled) setStorage({ persisted, usage: estimate?.usage ?? null });
    })();
    return () => {
      cancelled = true;
    };
  }, [items.length]);

  async function onExportJson() {
    await exportTextFile(exportFilename('json'), toJson(exportData()), 'application/json');
  }

  async function onExportCsv() {
    await exportTextFile(exportFilename('csv'), toCsv(items, collections), 'text/csv');
  }

  async function onImportFile(file: File | undefined) {
    if (!file) return;
    setImportMsg(null);
    // Reject before File.text() allocates the entire file in WebView memory.
    if (file.size > 50 * 1024 * 1024) {
      setImportMsg({ kind: 'error', text: 'Ce fichier dépasse la limite de 50 Mo.' });
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    try {
      const parsed = parseBackup(await file.text());
      if (!parsed.ok) {
        setImportMsg({ kind: 'error', text: parsed.error });
      } else {
        const summary: ImportSummary = await importBackup(parsed.backup);
        const parts = [`${summary.added} contenu(s) ajouté(s)`];
        if (summary.duplicates) parts.push(`${summary.duplicates} déjà présent(s), ignoré(s)`);
        if (summary.skipped) parts.push(`${summary.skipped} invalide(s), ignoré(s)`);
        if (summary.collectionsAdded) parts.push(`${summary.collectionsAdded} collection(s) ajoutée(s)`);
        setImportMsg({ kind: 'ok', text: parts.join(' · ') + '.' });
      }
    } catch {
      setImportMsg({ kind: 'error', text: 'Impossible de lire ce fichier. Vérifie qu’il est accessible et qu’il s’agit d’une sauvegarde JSON ThreadLens.' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function onDeleteAll() {
    await deleteAllData();
    setConfirming(false);
    setConfirmText('');
    setDeleted(true);
  }

  return (
    <div className="page settings">
      <h1>Paramètres</h1>
      <p className="lead">Préférences, confidentialité et gestion de tes données.</p>

      <AccountSettings />

      <section aria-labelledby="prefs">
        <h2 id="prefs">Préférences</h2>
        <div className="field">
          <label htmlFor="pref-theme">Thème</label>
          <select id="pref-theme" value={settings.theme} onChange={(e) => updateSettings({ theme: e.target.value as Theme })}>
            <option value="light">Clair</option>
            <option value="dark">Sombre</option>
            <option value="color">Coloré</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="pref-view">Affichage des collections</label>
          <select id="pref-view" value={settings.viewMode} onChange={(e) => updateSettings({ viewMode: e.target.value as ViewMode })}>
            <option value="cards">Cartes</option>
            <option value="list">Liste</option>
            <option value="compact">Compact</option>
          </select>
        </div>
      </section>

      <section aria-labelledby="subscriptions" id="subscriptions">
        <h2 id="subscriptions">Abonnements ThreadLens</h2>
        <p>Les formules payantes ouvrent 30 jours d’accès supplémentaires. Le renouvellement est manuel, sans prélèvement automatique.</p>
        <SubscriptionPlans />
      </section>

      <section aria-labelledby="privacy">
        <h2 id="privacy">Confidentialité</h2>
        <p>
          Ta bibliothèque (liens, notes, tags, collections, relations, passages, préférences et historique) est sauvegardée dans la base ThreadLens. Une copie IndexedDB sur cet appareil sert de cache et garde les changements hors connexion en attente de synchronisation. Aucun compte e-mail n’est requis : une clé privée donne accès à cet espace et se gère plus bas. Lorsqu’une URL valide est saisie, l’URL complète et le nom de la plateforme sont aussi envoyés par HTTPS au serveur pour récupérer les métadonnées publiques. Évite les URL contenant des jetons d’accès, codes privés ou identifiants de session.
        </p>
        <div className="field" style={{ marginTop: 18 }}>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={analyticsConsent}
              disabled={analyticsSaving}
              onChange={(event) => {
                const enabled = event.target.checked;
                setAnalyticsSaving(true);
                setAnalyticsError('');
                void setAnalyticsConsent(enabled)
                  .catch((error) => setAnalyticsError(error instanceof Error ? error.message : 'Impossible de modifier ce choix.'))
                  .finally(() => setAnalyticsSaving(false));
              }}
            />
            Partager des statistiques d’usage anonymes {analyticsSaving ? '…' : ''}
          </label>
          <p className="muted small">
            Désactivé par défaut. Si tu l’actives, ThreadLens utilise un identifiant aléatoire propre à cette installation ; seul son hash est conservé sur le serveur pour compter les installations activées et actives. Aucun lien, titre, note, e-mail, numéro ou adresse IP n’est ajouté à ces statistiques. Une installation n’est pas une personne vérifiée.
          </p>
          {analyticsRemovalPending && (
            <p className="muted small" role="status">
              Statistiques désactivées sur cet appareil. La suppression des anciennes données sera réessayée dès le retour de la connexion.
            </p>
          )}
          {analyticsError && <p className="error small" role="alert">{analyticsError}</p>}
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={settings.saveSearchHistory} onChange={(e) => updateSettings({ saveSearchHistory: e.target.checked })} />
          Garder l’historique de mes recherches
        </label>
        <p><a href="/privacy">Lire la politique de confidentialité</a> · <a href="/terms/">Conditions de paiement</a> · <a href="/support">Contacter le support</a></p>
        <button type="button" className="button" onClick={clearHistory} disabled={history.length === 0}>
          Effacer l’historique de recherche ({history.length})
        </button>
        <p className="muted small">
          Cache local persistant :{' '}
          {storage.persisted === null ? 'inconnu' : storage.persisted ? 'accordé par le navigateur' : 'non accordé (le navigateur pourrait libérer de l’espace en cas de manque de place)'}
          {storage.usage !== null && ` · espace utilisé par ce site : ${(storage.usage / 1024).toFixed(0)} Ko`}
        </p>
      </section>

      <section aria-labelledby="data">
        <h2 id="data">Tes données</h2>
        <p>
          {items.length} contenu(s), {collections.length} collection(s). Tu peux retrouver ton espace sur un autre appareil avec la clé privée affichée dans la section « Ta bibliothèque, sur tes appareils ».
        </p>
        <div className="row-buttons">
          <button type="button" className="button primary" onClick={() => void onExportJson()}>
            Exporter en JSON (complet)
          </button>
          <button type="button" className="button" onClick={() => void onExportCsv()} disabled={items.length === 0}>
            Exporter en CSV (tableur)
          </button>
        </div>
        <div className="field">
          <label htmlFor="import-file">Restaurer une sauvegarde ThreadLens (.json)</label>
          <input id="import-file" ref={fileRef} type="file" accept="application/json,.json" onChange={(e) => void onImportFile(e.target.files?.[0])} />
          <p className="muted small">
            Le sélecteur de documents Android s'ouvre sans permission de stockage étendue. L'import ajoute ce qui manque sans remplacer les données existantes ; seuls les fichiers JSON ThreadLens sont acceptés.
          </p>
          {importMsg && (
            <p className={importMsg.kind === 'error' ? 'error' : 'success'} role="status">
              {importMsg.text}
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="integrations">
        <h2 id="integrations">Intégrations</h2>
        <p className="muted">Statut réel de chaque intégration. Rien n’est simulé : ce qui n’est pas actif n’existe pas encore ou n’est pas configuré.</p>
        <ul className="connectors">
          {CONNECTORS.map((c) => (
            <li key={c.id} className="card">
              <div className="connector-head">
                <strong>{c.name}</strong>
                <span className={`badge ${c.status === 'active' ? 'ok' : ''}`}>{STATUS_LABELS[c.status]}</span>
              </div>
              <p>{c.description}</p>
              <p className="muted small">
                Plateformes : {c.platforms === 'all' ? 'toutes' : c.platforms.map((p) => PLATFORM_LABELS[p]).join(', ')}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="danger" className="danger-zone">
        <h2 id="danger">Réinitialiser la bibliothèque</h2>
        <p>Efface définitivement la bibliothèque, ses notes, collections, relations, préférences et l’historique sur le serveur et sur cet appareil. Ton espace privé, ton parcours d’onboarding et ton abonnement ou historique de paiement restent conservés. Exporte d’abord une copie si tu souhaites conserver tes données.</p>
        {deleted && (
          <p className="success" role="status">
            La bibliothèque distante et la copie locale ont été vidées. Ton espace privé et tes droits d’abonnement sont conservés.
          </p>
        )}
        {!confirming ? (
          <button type="button" className="button danger" onClick={() => { setConfirming(true); setDeleted(false); }}>
            Réinitialiser la bibliothèque…
          </button>
        ) : (
          <div className="form">
            <div className="field">
              <label htmlFor="confirm-delete">Écris {CONFIRM_WORD} pour confirmer la réinitialisation</label>
              <input id="confirm-delete" type="text" value={confirmText} autoComplete="off" onChange={(e) => setConfirmText(e.target.value)} />
            </div>
            <div className="row-buttons">
              <button type="button" className="button danger" disabled={confirmText !== CONFIRM_WORD} onClick={() => void onDeleteAll()}>
                Vider la bibliothèque définitivement
              </button>
              <button type="button" className="button" onClick={() => { setConfirming(false); setConfirmText(''); }}>
                Annuler
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
