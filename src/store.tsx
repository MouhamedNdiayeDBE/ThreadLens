// État de l'application : charge la bibliothèque depuis IndexedDB, expose des actions,
// et enregistre chaque changement. Si le stockage local est indisponible, l'application
// continue en mémoire et le dit clairement (storageError).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  DEFAULT_SETTINGS,
  type Collection,
  type LibraryExport,
  type Relation,
  type SavedItem,
  type SearchHistoryEntry,
  type Settings,
} from './models';
import { applyEdit, buildItem, findDuplicate, newId, type ItemInput } from './services/items';
import { buildExport, type ParsedBackup } from './storage/backup';
import * as db from './storage/db';
import {
  createWorkspace,
  hasLibraryData,
  loadCloudLibrary,
  loadWorkspaceProfile,
  replaceCloudLibrary,
  updateWorkspaceProfile,
  type CloudLibrary,
  type WorkspaceCredentials,
  type WorkspaceProfile,
} from './services/workspace';

interface State {
  ready: boolean;
  items: SavedItem[];
  collections: Collection[];
  relations: Relation[];
  settings: Settings;
  history: SearchHistoryEntry[];
  storageError: string | null;
  onboardingCompletedAt: number | null;
  onboardingFocus: string | null;
  paywallDismissedUntil: number | null;
  plusInterestAt: number | null;
}

export interface ImportSummary {
  added: number;
  duplicates: number;
  skipped: number;
  collectionsAdded: number;
}

export interface Library extends State {
  addItem(input: ItemInput): Promise<SavedItem>;
  updateItem(id: string, input: ItemInput): Promise<void>;
  patchItem(id: string, patch: Partial<Pick<SavedItem, 'collectionId' | 'linkStatus'>>): Promise<void>;
  deleteItem(id: string): Promise<void>;
  markViewed(id: string): void;
  addCollection(name: string): { ok: true; collection: Collection } | { ok: false; error: string };
  renameCollection(id: string, name: string): { ok: true } | { ok: false; error: string };
  toggleFavorite(id: string): void;
  deleteCollection(id: string): void;
  addRelation(fromId: string, toId: string, explanation: string): { ok: true } | { ok: false; error: string };
  deleteRelation(id: string): void;
  updateSettings(patch: Partial<Settings>): void;
  recordSearch(query: string): void;
  clearHistory(): void;
  exportData(): LibraryExport;
  importBackup(backup: ParsedBackup): Promise<ImportSummary>;
  deleteAllData(): Promise<void>;
  completeOnboarding(focus: string): Promise<void>;
  dismissPaywall(): Promise<void>;
  expressPlusInterest(): Promise<void>;
}

const MAX_HISTORY = 20;

const LibraryContext = createContext<Library | null>(null);

function profileFields(profile: WorkspaceProfile | null) {
  return {
    onboardingCompletedAt: profile?.onboardingCompletedAt ?? null,
    onboardingFocus: profile?.onboardingFocus ?? null,
    paywallDismissedUntil: profile?.paywallDismissedUntil ?? null,
    plusInterestAt: profile?.plusInterestAt ?? null,
  };
}

function asCloudLibrary(data: {
  items: SavedItem[];
  collections: Collection[];
  relations: Relation[];
  settings: Settings;
  history: SearchHistoryEntry[];
}): CloudLibrary {
  return { items: data.items, collections: data.collections, relations: data.relations, settings: data.settings, history: data.history };
}

function hasLocalLibraryData(data: CloudLibrary): boolean {
  return data.items.length > 0 || data.collections.length > 0 || data.relations.length > 0 ||
    data.history.length > 0 || JSON.stringify(data.settings) !== JSON.stringify(DEFAULT_SETTINGS);
}

export function useLibrary(): Library {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary doit être utilisé dans <LibraryProvider>.');
  return ctx;
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({
    ready: false,
    items: [],
    collections: [],
    relations: [],
    settings: DEFAULT_SETTINGS,
    history: [],
    storageError: null,
    onboardingCompletedAt: null,
    onboardingFocus: null,
    paywallDismissedUntil: null,
    plusInterestAt: null,
  });
  const ref = useRef(state);
  const credentialsRef = useRef<WorkspaceCredentials | null>(null);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());

  const commit = useCallback((next: State) => {
    ref.current = next;
    setState(next);
  }, []);

  const update = useCallback(
    (patch: Partial<State>) => commit({ ...ref.current, ...patch }),
    [commit],
  );

  /** Met d'abord à jour le cache local, puis synchronise une photo cohérente vers D1. */
  const persist = useCallback(
    async (write: () => Promise<void>) => {
      let localError: string | null = null;
      try {
        await write();
      } catch (error) {
        localError = error instanceof Error ? error.message : 'Erreur inconnue';
      }
      const credentials = credentialsRef.current;
      let cloudError: string | null = null;
      if (credentials) {
        const snapshot = asCloudLibrary(ref.current);
        syncQueueRef.current = syncQueueRef.current.catch(() => undefined).then(() => replaceCloudLibrary(credentials, snapshot));
        try {
          await syncQueueRef.current;
        } catch (error) {
          cloudError = error instanceof Error ? error.message : 'Erreur de synchronisation inconnue';
        }
      }
      if (cloudError) {
        update({ storageError: 'Copie locale conservée, mais la synchronisation cloud est en attente : ' + cloudError });
      } else if (localError) {
        update({ storageError: 'La bibliothèque cloud est à jour, mais le cache local a échoué : ' + localError });
      } else if (credentials) {
        update({ storageError: null });
      }
    },
    [update],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let local = {
        items: [] as SavedItem[],
        collections: [] as Collection[],
        relations: [] as Relation[],
        settings: DEFAULT_SETTINGS,
        history: [] as SearchHistoryEntry[],
      };
      let localProfile: WorkspaceProfile | null = null;
      try {
        local = await db.loadAll();
        localProfile = await db.getWorkspaceProfile();
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : 'Erreur inconnue';
          commit({ ...ref.current, ready: true, storageError: 'Le cache local est indisponible : ' + message });
        }
        return;
      }

      try {
        let credentials = await db.getWorkspaceCredentials();
        let profile = localProfile;
        if (!credentials) {
          const created = await createWorkspace();
          credentials = created.credentials;
          profile = created.profile;
          await db.saveWorkspaceCredentials(credentials);
          await db.saveWorkspaceProfile(profile);
        }
        credentialsRef.current = credentials;

        profile = await loadWorkspaceProfile(credentials);
        const remote = await loadCloudLibrary(credentials);
        const localLibrary = asCloudLibrary(local);

        // Import automatique de l'ancienne base locale lors de la première connexion.
        let activeLibrary = remote;
        if (!hasLibraryData(remote) && hasLocalLibraryData(localLibrary)) {
          await replaceCloudLibrary(credentials, localLibrary);
          activeLibrary = localLibrary;
        }
        await db.replaceAll(activeLibrary);
        await db.saveWorkspaceProfile(profile);

        if (!cancelled) {
          commit({
            ...ref.current,
            ...activeLibrary,
            ...profileFields(profile),
            ready: true,
            storageError: null,
          });
        }
      } catch (error) {
        if (cancelled) return;
        if (localProfile) await db.saveWorkspaceProfile(localProfile).catch(() => undefined);
        const message = error instanceof Error ? error.message : 'Erreur inconnue';
        commit({
          ...ref.current,
          ...local,
          ...profileFields(localProfile),
          ready: true,
          storageError: 'Mode hors connexion : la copie locale reste accessible. La synchronisation cloud reprendra lors d’une prochaine connexion ou modification. ' + message,
        });
      }
    })();
    void navigator.storage?.persist?.().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [commit]);

  const api = useMemo<Library>(() => {
    const nameTaken = (name: string, exceptId?: string) =>
      ref.current.collections.some((c) => c.id !== exceptId && c.name.toLowerCase() === name.toLowerCase());

    const validName = (raw: string, exceptId?: string): { ok: true; name: string } | { ok: false; error: string } => {
      const name = raw.trim().replace(/\s+/g, ' ');
      if (!name) return { ok: false, error: 'Donne un nom à la collection.' };
      if (name.length > 60) return { ok: false, error: '60 caractères maximum.' };
      if (nameTaken(name, exceptId)) return { ok: false, error: 'Une collection porte déjà ce nom.' };
      return { ok: true, name };
    };

    return {
      ...ref.current,

      async addItem(input) {
        const item = buildItem(input);
        update({ items: [item, ...ref.current.items] });
        await persist(() => db.saveItem(item));
        return item;
      },

      async updateItem(id, input) {
        const existing = ref.current.items.find((i) => i.id === id);
        if (!existing) return;
        const next = applyEdit(existing, input);
        update({ items: ref.current.items.map((i) => (i.id === id ? next : i)) });
        await persist(() => db.saveItem(next));
      },

      async patchItem(id, patch) {
        const existing = ref.current.items.find((i) => i.id === id);
        if (!existing) return;
        const next = { ...existing, ...patch, updatedAt: Date.now() };
        update({ items: ref.current.items.map((i) => (i.id === id ? next : i)) });
        await persist(() => db.saveItem(next));
      },

      async deleteItem(id) {
        update({
          items: ref.current.items.filter((i) => i.id !== id),
          relations: ref.current.relations.filter((r) => r.fromId !== id && r.toId !== id),
        });
        await persist(() => db.deleteItem(id));
      },

      markViewed(id) {
        const existing = ref.current.items.find((i) => i.id === id);
        if (!existing) return;
        const next = { ...existing, lastViewedAt: Date.now(), viewCount: existing.viewCount + 1 };
        update({ items: ref.current.items.map((i) => (i.id === id ? next : i)) });
        void persist(() => db.saveItem(next));
      },

      addCollection(raw) {
        const check = validName(raw);
        if (!check.ok) return check;
        const collection: Collection = { id: newId(), name: check.name, favorite: false, createdAt: Date.now() };
        update({ collections: [...ref.current.collections, collection] });
        void persist(() => db.saveCollection(collection));
        return { ok: true, collection };
      },

      renameCollection(id, raw) {
        const check = validName(raw, id);
        if (!check.ok) return check;
        const existing = ref.current.collections.find((c) => c.id === id);
        if (!existing) return { ok: false, error: 'Collection introuvable.' };
        const next = { ...existing, name: check.name };
        update({ collections: ref.current.collections.map((c) => (c.id === id ? next : c)) });
        void persist(() => db.saveCollection(next));
        return { ok: true };
      },

      toggleFavorite(id) {
        const existing = ref.current.collections.find((c) => c.id === id);
        if (!existing) return;
        const next = { ...existing, favorite: !existing.favorite };
        update({ collections: ref.current.collections.map((c) => (c.id === id ? next : c)) });
        void persist(() => db.saveCollection(next));
      },

      deleteCollection(id) {
        update({
          collections: ref.current.collections.filter((c) => c.id !== id),
          items: ref.current.items.map((i) => (i.collectionId === id ? { ...i, collectionId: null } : i)),
        });
        void persist(() => db.deleteCollection(id));
      },

      addRelation(fromId, toId, explanation) {
        if (fromId === toId) return { ok: false, error: 'Choisis deux contenus différents.' };
        const { items, relations } = ref.current;
        if (!items.some((i) => i.id === fromId) || !items.some((i) => i.id === toId)) {
          return { ok: false, error: 'Contenu introuvable.' };
        }
        if (relations.some((r) => (r.fromId === fromId && r.toId === toId) || (r.fromId === toId && r.toId === fromId))) {
          return { ok: false, error: 'Ces deux contenus sont déjà reliés.' };
        }
        const relation: Relation = { id: newId(), fromId, toId, explanation: explanation.trim().slice(0, 1000), createdAt: Date.now() };
        update({ relations: [relation, ...relations] });
        void persist(() => db.saveRelation(relation));
        return { ok: true };
      },

      deleteRelation(id) {
        update({ relations: ref.current.relations.filter((r) => r.id !== id) });
        void persist(() => db.deleteRelation(id));
      },

      updateSettings(patch) {
        const settings = { ...ref.current.settings, ...patch };
        if (settings.theme === 'system') settings.theme = 'light';
        update({ settings });
        void persist(() => db.saveSettings(settings));
      },

      recordSearch(query) {
        const q = query.trim();
        if (!q || !ref.current.settings.saveSearchHistory) return;
        const history = [
          { query: q, at: Date.now() },
          ...ref.current.history.filter((h) => h.query.toLowerCase() !== q.toLowerCase()),
        ].slice(0, MAX_HISTORY);
        update({ history });
        void persist(() => db.saveHistory(history));
      },

      clearHistory() {
        update({ history: [] });
        void persist(() => db.saveHistory([]));
      },

      exportData() {
        const { items, collections, relations, settings } = ref.current;
        return buildExport({ items, collections, relations, settings });
      },

      async importBackup(backup) {
        const { items, collections, relations } = ref.current;
        const existingIds = new Set(items.map((i) => i.id));
        const collectionIds = new Set(collections.map((c) => c.id));
        const collectionNames = new Set(collections.map((c) => c.name.toLowerCase()));

        const newCollections = backup.collections.filter((c) => !collectionIds.has(c.id) && !collectionNames.has(c.name.toLowerCase()));
        const knownCollectionIds = new Set([...collectionIds, ...newCollections.map((c) => c.id)]);

        let duplicates = 0;
        const pool = [...items];
        const newItems: SavedItem[] = [];
        for (const raw of backup.items) {
          if (existingIds.has(raw.id) || findDuplicate(pool, raw.url)) {
            duplicates++;
            continue;
          }
          const item = { ...raw, collectionId: raw.collectionId && knownCollectionIds.has(raw.collectionId) ? raw.collectionId : null };
          newItems.push(item);
          pool.push(item);
        }

        const allIds = new Set([...items.map((i) => i.id), ...newItems.map((i) => i.id)]);
        const existingRelationIds = new Set(relations.map((r) => r.id));
        const newRelations = backup.relations.filter(
          (r) =>
            !existingRelationIds.has(r.id) &&
            allIds.has(r.fromId) &&
            allIds.has(r.toId) &&
            (newItems.some((i) => i.id === r.fromId) || newItems.some((i) => i.id === r.toId)),
        );

        update({
          items: [...newItems, ...items],
          collections: [...collections, ...newCollections],
          relations: [...newRelations, ...relations],
        });
        await persist(() => db.addMany({ items: newItems, collections: newCollections, relations: newRelations }));
        return { added: newItems.length, duplicates, skipped: backup.skipped, collectionsAdded: newCollections.length };
      },

      async deleteAllData() {
        update({ items: [], collections: [], relations: [], history: [], settings: DEFAULT_SETTINGS });
        await persist(() => db.clearAll());
      },

      async completeOnboarding(focus) {
        const now = Date.now();
        const credentials = credentialsRef.current;
        const existing = await db.getWorkspaceProfile().catch(() => null);
        const localProfile: WorkspaceProfile = {
          id: credentials?.id ?? existing?.id ?? 'local',
          createdAt: existing?.createdAt ?? now,
          onboardingCompletedAt: now,
          onboardingFocus: focus,
          paywallDismissedUntil: ref.current.paywallDismissedUntil,
          plusInterestAt: ref.current.plusInterestAt,
        };
        update({ ...profileFields(localProfile), storageError: null });
        await db.saveWorkspaceProfile(localProfile);
        if (!credentials) return;
        try {
          const profile = await updateWorkspaceProfile(credentials, { onboardingFocus: focus, onboardingCompleted: true });
          await db.saveWorkspaceProfile(profile);
          update({ ...profileFields(profile), storageError: null });
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Erreur inconnue';
          update({ storageError: 'Le démarrage est gardé sur cet appareil ; la synchronisation du profil reprendra plus tard. ' + message });
        }
      },

      async dismissPaywall() {
        const until = Date.now() + 30 * 24 * 60 * 60 * 1000;
        update({ paywallDismissedUntil: until });
        const existing = await db.getWorkspaceProfile().catch(() => null);
        if (existing) await db.saveWorkspaceProfile({ ...existing, paywallDismissedUntil: until });
        const credentials = credentialsRef.current;
        if (!credentials) return;
        try {
          const profile = await updateWorkspaceProfile(credentials, { paywallDismissedUntil: until });
          await db.saveWorkspaceProfile(profile);
          update({ ...profileFields(profile), storageError: null });
        } catch {
          // Le choix local reste mémorisé si le réseau est indisponible.
        }
      },

      async expressPlusInterest() {
        const at = Date.now();
        update({ plusInterestAt: at });
        const existing = await db.getWorkspaceProfile().catch(() => null);
        if (existing) await db.saveWorkspaceProfile({ ...existing, plusInterestAt: at });
        const credentials = credentialsRef.current;
        if (!credentials) return;
        try {
          const profile = await updateWorkspaceProfile(credentials, { plusInterest: true });
          await db.saveWorkspaceProfile(profile);
          update({ ...profileFields(profile), storageError: null });
        } catch {
          // L'intérêt reste enregistré localement, sans paiement ni abonnement simulé.
        }
      },
    };
    // `ref.current` est relu à chaque appel : seules les fonctions stables comptent ici.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update, persist]);

  // Applique l'un des trois thèmes ThreadLens. `system` est migré vers `light`.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.settings.theme === 'system' ? 'light' : state.settings.theme);
  }, [state.settings.theme]);

  const value = useMemo<Library>(() => ({ ...api, ...state }), [api, state]);

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}
