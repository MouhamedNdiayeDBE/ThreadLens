// Stockage local dans IndexedDB. Les données restent dans le navigateur de l'utilisateur.
// Ce fichier est le seul à parler à IndexedDB : le reste de l'application passe par ici.

import {
  DEFAULT_SETTINGS,
  type Collection,
  type Relation,
  type SavedItem,
  type SearchHistoryEntry,
  type Settings,
} from '../models';

const DB_NAME = 'threadlens';
const DB_VERSION = 1;

const ITEMS = 'items';
const COLLECTIONS = 'collections';
const RELATIONS = 'relations';
const META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB est indisponible dans ce navigateur.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ITEMS)) db.createObjectStore(ITEMS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(COLLECTIONS)) db.createObjectStore(COLLECTIONS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(RELATIONS)) db.createObjectStore(RELATIONS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error("Impossible d'ouvrir la base locale."));
    request.onblocked = () => reject(new Error('La base locale est bloquée par un autre onglet.'));
  });
  opening.catch(() => {
    // Une ouverture échouée ne doit pas rester en cache : la prochaine tentative repart de zéro.
    if (dbPromise === opening) dbPromise = null;
  });
  dbPromise = opening;
  return opening;
}

/** Ferme la connexion (utile pour les tests : simule la fermeture de l'application). */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  db?.close();
  dbPromise = null;
}

function wrap<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Exécute une transaction et attend sa validation complète. */
async function transaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction annulée.'));
    Promise.resolve(work(tx)).then(
      (value) => {
        result = value;
      },
      (error) => {
        reject(error);
        try {
          tx.abort();
        } catch {
          // déjà terminée
        }
      },
    );
  });
}

export interface StoredLibrary {
  items: SavedItem[];
  collections: Collection[];
  relations: Relation[];
  settings: Settings;
  history: SearchHistoryEntry[];
}

export async function loadAll(): Promise<StoredLibrary> {
  const stored = await transaction([ITEMS, COLLECTIONS, RELATIONS, META], 'readonly', async (tx) => {
    const [items, collections, relations, settings, history] = await Promise.all([
      wrap(tx.objectStore(ITEMS).getAll() as IDBRequest<SavedItem[]>),
      wrap(tx.objectStore(COLLECTIONS).getAll() as IDBRequest<Collection[]>),
      wrap(tx.objectStore(RELATIONS).getAll() as IDBRequest<Relation[]>),
      wrap(tx.objectStore(META).get('settings') as IDBRequest<Partial<Settings> | undefined>),
      wrap(tx.objectStore(META).get('searchHistory') as IDBRequest<SearchHistoryEntry[] | undefined>),
    ]);
    return { items, collections, relations, settings, history };
  });

  const resolvedSettings: Settings = { ...DEFAULT_SETTINGS, ...(stored.settings ?? {}) };
  // Anciennes versions avaient `system` comme valeur par défaut. Sur un poste sombre,
  // cela faisait apparaître l'application en sombre malgré la nouvelle DA claire.
  // La migration ne touche qu'à la préférence de thème ; les données restent intactes.
  if (resolvedSettings.theme === 'system') {
    resolvedSettings.theme = 'light';
    await saveSettings(resolvedSettings);
  }

  return {
    items: stored.items,
    collections: stored.collections,
    relations: stored.relations,
    settings: resolvedSettings,
    history: stored.history ?? [],
  };
}

export function saveItem(item: SavedItem): Promise<void> {
  return transaction([ITEMS], 'readwrite', (tx) => {
    tx.objectStore(ITEMS).put(item);
  });
}

/** Supprime un contenu et toutes les relations qui le concernent. */
export function deleteItem(id: string): Promise<void> {
  return transaction([ITEMS, RELATIONS], 'readwrite', async (tx) => {
    tx.objectStore(ITEMS).delete(id);
    const relations = await wrap(tx.objectStore(RELATIONS).getAll() as IDBRequest<Relation[]>);
    for (const r of relations) if (r.fromId === id || r.toId === id) tx.objectStore(RELATIONS).delete(r.id);
  });
}

export function saveCollection(collection: Collection): Promise<void> {
  return transaction([COLLECTIONS], 'readwrite', (tx) => {
    tx.objectStore(COLLECTIONS).put(collection);
  });
}

/** Supprime une collection. Ses contenus sont conservés, simplement détachés. */
export function deleteCollection(id: string): Promise<void> {
  return transaction([COLLECTIONS, ITEMS], 'readwrite', async (tx) => {
    tx.objectStore(COLLECTIONS).delete(id);
    const items = await wrap(tx.objectStore(ITEMS).getAll() as IDBRequest<SavedItem[]>);
    for (const item of items) if (item.collectionId === id) tx.objectStore(ITEMS).put({ ...item, collectionId: null });
  });
}

export function saveRelation(relation: Relation): Promise<void> {
  return transaction([RELATIONS], 'readwrite', (tx) => {
    tx.objectStore(RELATIONS).put(relation);
  });
}

export function deleteRelation(id: string): Promise<void> {
  return transaction([RELATIONS], 'readwrite', (tx) => {
    tx.objectStore(RELATIONS).delete(id);
  });
}

export function saveSettings(settings: Settings): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(settings, 'settings');
  });
}

export function saveHistory(history: SearchHistoryEntry[]): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(history, 'searchHistory');
  });
}

/** Ajoute des données en bloc (import), sans toucher à ce qui existe déjà. */
export function addMany(data: { items: SavedItem[]; collections: Collection[]; relations: Relation[] }): Promise<void> {
  return transaction([ITEMS, COLLECTIONS, RELATIONS], 'readwrite', (tx) => {
    for (const c of data.collections) tx.objectStore(COLLECTIONS).put(c);
    for (const i of data.items) tx.objectStore(ITEMS).put(i);
    for (const r of data.relations) tx.objectStore(RELATIONS).put(r);
  });
}

/**
 * Efface uniquement les contenus et la file de synchronisation locale.
 * Les identifiants du workspace et le profil (onboarding) sont conservés.
 */
export function clearLibrary(): Promise<void> {
  return transaction([ITEMS, COLLECTIONS, RELATIONS, META], 'readwrite', (tx) => {
    tx.objectStore(ITEMS).clear();
    tx.objectStore(COLLECTIONS).clear();
    tx.objectStore(RELATIONS).clear();
    const meta = tx.objectStore(META);
    meta.delete('settings');
    meta.delete('searchHistory');
    meta.delete('syncQueue');
  });
}

/** Efface la bibliothèque locale, la file de synchronisation et la clé du workspace. */
export function clearAll(): Promise<void> {
  return transaction([ITEMS, COLLECTIONS, RELATIONS, META], 'readwrite', (tx) => {
    tx.objectStore(ITEMS).clear();
    tx.objectStore(COLLECTIONS).clear();
    tx.objectStore(RELATIONS).clear();
    tx.objectStore(META).delete('settings');
    tx.objectStore(META).delete('searchHistory');
    tx.objectStore(META).delete('syncQueue');
    tx.objectStore(META).delete('workspaceCredentials');
    tx.objectStore(META).delete('workspaceProfile');
  });
}



export type SyncRecordType = 'item' | 'collection' | 'relation' | 'settings' | 'history';
export interface StoredSyncQueue {
  upsert: Array<{ type: SyncRecordType; id: string; data: unknown }>;
  remove: Array<{ type: SyncRecordType; id: string }>;
}

export async function getSyncQueue(): Promise<StoredSyncQueue> {
  const stored = await transaction([META], 'readonly', (tx) =>
    wrap(tx.objectStore(META).get('syncQueue') as IDBRequest<StoredSyncQueue | undefined>),
  );
  return stored ?? { upsert: [], remove: [] };
}

export function saveSyncQueue(queue: StoredSyncQueue): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(queue, 'syncQueue');
  });
}

export interface WorkspaceCredentials {
  id: string;
  token: string;
}

export interface WorkspaceProfile {
  id: string;
  createdAt: number;
  onboardingCompletedAt: number | null;
  onboardingFocus: string | null;
  paywallDismissedUntil: number | null;
  plusInterestAt: number | null;
}

export async function getWorkspaceCredentials(): Promise<WorkspaceCredentials | null> {
  const stored = await transaction([META], 'readonly', (tx) =>
    wrap(tx.objectStore(META).get('workspaceCredentials') as IDBRequest<WorkspaceCredentials | undefined>),
  );
  return stored ?? null;
}

export function saveWorkspaceCredentials(credentials: WorkspaceCredentials): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(credentials, 'workspaceCredentials');
  });
}

export async function getWorkspaceProfile(): Promise<WorkspaceProfile | null> {
  const stored = await transaction([META], 'readonly', (tx) =>
    wrap(tx.objectStore(META).get('workspaceProfile') as IDBRequest<WorkspaceProfile | undefined>),
  );
  return stored ?? null;
}

export function saveWorkspaceProfile(profile: WorkspaceProfile): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(profile, 'workspaceProfile');
  });
}

/** Remplace le cache local sans effacer les identifiants de bibliothèque ni le profil. */
export function replaceAll(data: StoredLibrary): Promise<void> {
  return transaction([ITEMS, COLLECTIONS, RELATIONS, META], 'readwrite', (tx) => {
    tx.objectStore(ITEMS).clear();
    tx.objectStore(COLLECTIONS).clear();
    tx.objectStore(RELATIONS).clear();
    for (const item of data.items) tx.objectStore(ITEMS).put(item);
    for (const collection of data.collections) tx.objectStore(COLLECTIONS).put(collection);
    for (const relation of data.relations) tx.objectStore(RELATIONS).put(relation);
    tx.objectStore(META).put(data.settings, 'settings');
    tx.objectStore(META).put(data.history, 'searchHistory');
  });
}


/** Identifiant aléatoire de cette installation, créé uniquement après consentement. */
export async function getOrCreateInstallationId(): Promise<string> {
  const existing = await transaction([META], 'readonly', (tx) =>
    wrap(tx.objectStore(META).get('analyticsInstallationId') as IDBRequest<string | undefined>),
  );
  if (typeof existing === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existing)) {
    return existing;
  }
  const id = crypto.randomUUID();
  await transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(id, 'analyticsInstallationId');
  });
  return id;
}

export async function getInstallationId(): Promise<string | null> {
  const value = await transaction([META], 'readonly', (tx) =>
    wrap(tx.objectStore(META).get('analyticsInstallationId') as IDBRequest<string | undefined>),
  );
  return typeof value === 'string' ? value : null;
}

export function clearInstallationId(): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).delete('analyticsInstallationId');
  });
}

export async function getAnalyticsConsent(): Promise<boolean> {
  const value = await transaction([META], 'readonly', (tx) =>
    wrap(tx.objectStore(META).get('analyticsConsent') as IDBRequest<boolean | undefined>),
  );
  return value === true;
}

export function saveAnalyticsConsent(consent: boolean): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(consent, 'analyticsConsent');
  });
}



/** Stockage des sessions Supabase dans IndexedDB, jamais dans localStorage. */
export async function getSupabaseAuthStorageItem(key: string): Promise<string | null> {
  const value = await transaction([META], 'readonly', (tx) =>
    wrap(tx.objectStore(META).get('supabase:' + key) as IDBRequest<string | undefined>),
  );
  return typeof value === 'string' ? value : null;
}

export function setSupabaseAuthStorageItem(key: string, value: string): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(value, 'supabase:' + key);
  });
}

export function removeSupabaseAuthStorageItem(key: string): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).delete('supabase:' + key);
  });
}


/** Supabase user currently bound to this local workspace (prevents cross-account imports). */
export async function getWorkspaceSupabaseUserId(): Promise<string | null> {
  const value = await transaction([META], 'readonly', (tx) =>
    wrap(tx.objectStore(META).get('workspaceSupabaseUserId') as IDBRequest<string | undefined>),
  );
  return typeof value === 'string' ? value : null;
}

export function saveWorkspaceSupabaseUserId(userId: string): Promise<void> {
  return transaction([META], 'readwrite', (tx) => {
    tx.objectStore(META).put(userId, 'workspaceSupabaseUserId');
  });
}
