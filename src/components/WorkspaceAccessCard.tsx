import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from './Icon';
import * as db from '../storage/db';
import { useAuth } from './AuthProvider';
import {
  accessWorkspace,
  loadCloudLibrary,
  loadWorkspaceProfile,
  type WorkspaceCredentials,
} from '../services/workspace';

export function WorkspaceAccessCard() {
  const auth = useAuth();
  const [credentials, setCredentials] = useState<WorkspaceCredentials | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void db.getWorkspaceCredentials().then((value) => {
      if (active) setCredentials(value);
    }).catch(() => {
      if (active) setError('Impossible de lire la clé stockée sur cet appareil.');
    });
    return () => { active = false; };
  }, []);

  async function copyKey() {
    if (!credentials) return;
    try {
      await navigator.clipboard.writeText(credentials.token);
      setMessage('Clé copiée. Conserve-la dans un endroit privé.');
      setError('');
    } catch {
      setMessage('La copie automatique est bloquée. Sélectionne la clé affichée puis copie-la.');
    }
  }

  async function linkExistingWorkspace(event: FormEvent) {
    event.preventDefault();
    const token = tokenInput.trim();
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      setError('La clé doit contenir 64 caractères hexadécimaux.');
      return;
    }
    if (!window.confirm('Associer cette clé remplacera la bibliothèque actuellement ouverte sur cet appareil. Continuer ?')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await accessWorkspace(token);
      await db.saveWorkspaceCredentials(result.credentials);
      if (auth.user && auth.configured) await db.saveWorkspaceSupabaseUserId(auth.user.id);
      await db.saveSyncQueue({ upsert: [], remove: [] });
      const [profile, library] = await Promise.all([
        loadWorkspaceProfile(result.credentials),
        loadCloudLibrary(result.credentials),
      ]);
      await db.replaceAll(library);
      await db.saveWorkspaceProfile(profile);
      setMessage('Bibliothèque associée. Rechargement…');
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’associer cette bibliothèque.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace-access-card" aria-labelledby="workspace-access-title">
      <div className="workspace-access-heading">
        <span className="workspace-access-icon"><Icon name="cloud" size={19} /></span>
        <div>
          <h2 id="workspace-access-title">Ta bibliothèque, sur tes appareils</h2>
          <p>La base ThreadLens conserve tes liens et tes notes. Cette clé permet de retrouver le même espace ailleurs.</p>
        </div>
      </div>

      <div className="workspace-key-panel">
        <div className="workspace-key-label">
          <strong>Clé privée de bibliothèque</strong>
          <span>Stockée dans IndexedDB, jamais dans localStorage.</span>
        </div>
        {auth.configured && auth.user ? (
          <div className="workspace-account-bound">
            <span><Icon name="shield-check" size={16}/> Compte connecté</span>
            <strong>{auth.user.email}</strong>
            <small>Cette bibliothèque est liée à ton identité vérifiée. Connecte-toi avec le même compte sur tes autres appareils.</small>
          </div>
        ) : credentials?.token ? (
          <>
            <div className="workspace-key-value">
              <code>{revealed ? credentials.token : '•'.repeat(28) + '••••'}</code>
              <button type="button" className="button small" onClick={() => setRevealed((value) => !value)}>
                <Icon name={revealed ? 'eye-off' : 'eye'} size={14} /> {revealed ? 'Masquer' : 'Afficher'}
              </button>
              <button type="button" className="button small" onClick={() => void copyKey()}>
                <Icon name="copy" size={14} /> Copier
              </button>
            </div>
            <p className="workspace-key-warning"><Icon name="shield-alert" size={15} /> Toute personne qui possède cette clé peut lire et modifier ta bibliothèque. Ne la publie pas et ne l’envoie pas dans un espace public.</p>
          </>
        ) : <p className="muted small">La clé sera disponible après la création de l’espace cloud.</p>}
      </div>

      <form className="workspace-link-form" onSubmit={(event) => void linkExistingWorkspace(event)}>
        <label htmlFor="workspace-import-key">Retrouver une bibliothèque existante</label>
        <div className="workspace-link-row">
          <input
            id="workspace-import-key"
            type="password"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            value={tokenInput}
            onChange={(event) => setTokenInput(event.target.value)}
            placeholder="Coller une clé de bibliothèque"
            maxLength={64}
          />
          <button type="submit" className="button primary" disabled={busy || tokenInput.trim().length === 0}>
            {busy ? 'Association…' : 'Associer'}
          </button>
        </div>
        <p className="muted small">L’association remplace la copie locale actuelle par les données de la bibliothèque choisie.</p>
      </form>
      {message && <p className="success small" role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
