// État de l'application : charge la bibliothèque depuis IndexedDB, expose des actions,
// et enregistre chaque changement. Si le stockage local est indisponible, l'application
// continue en mémoire et le dit clairement (storageError).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_BILLING_STATUS, type BillingStatus } from './billing/plans';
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
  syncCloudRecords,
  deleteCloudLibrary,
  updateWorkspaceProfile,
  type CloudLibrary,
  type CloudRecord,
  type WorkspaceCredentials,
  type WorkspaceProfile,
  loadBillingStatus,
  setWorkspaceInstallationId,
  forgetAnalyticsIdentity,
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
  billing: BillingStatus;
  analyticsConsent: boolean;
  analyticsRemovalPending: boolean;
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
  refreshBillingStatus(): Promise<void>;
  setAnalyticsConsent(enabled: boolean): Promise<void>;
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
    billing: { ...DEFAULT_BILLING_STATUS },
    analyticsConsent: false,
    analyticsRemovalPending: false,
  });
  const ref = useRef(state);
  const credentialsRef = useRef<WorkspaceCredentials | null>(null);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSyncRef = useRef<db.StoredSyncQueue>({ upsert: [], remove: [] });

  const flushPending = useCallback(async (credentials: WorkspaceCredentials) => {
    const task = syncQueueRef.current.catch(() => undefined).then(async () => {
      while (pendingSyncRef.current.upsert.length > 0 || pendingSyncRef.current.remove.length > 0) {
        const sentUpserts = pendingSyncRef.current.upsert.slice(0, 200);
        const sentRemovals = pendingSyncRef.current.remove.slice(0, 250);
        await syncCloudRecords(credentials, sentUpserts as CloudRecord[], sentRemovals);
        const upsertSet = new Set(sentUpserts);
        const removeSet = new Set(sentRemovals);
        pendingSyncRef.current = {
          upsert: pendingSyncRef.current.upsert.filter((record) => !upsertSet.has(record)),
          remove: pendingSyncRef.current.remove.filter((record) => !removeSet.has(record)),
        };
        await db.saveSyncQueue(pendingSyncRef.current);
      }
    });
    syncQueueRef.current = task;
    await task;
  }, []);

  const commit = useCallback((next: State) => {
    ref.current = next;
    setState(next);
  }, []);

  const update = useCallback(
    (patch: Partial<State>) => commit({ ...ref.current, ...patch }),
    [commit],
  );

  /** Conserve localement les opérations puis les synchronise par fiche vers D1. */
  const persist = useCallback(
    async (
      write: () => Promise<void>,
      changes?: { upsert?: CloudRecord[]; remove?: Array<{ type: CloudRecord['type']; id: string }> },
    ) => {
      let localError: string | null = null;
      try {
        await write();
      } catch (error) {
        localError = error instanceof Error ? error.message : 'Erreur inconnue';
      }

      if (changes) {
        for (const record of changes.upsert ?? []) {
          const key = record.type + ':' + record.id;
          pendingSyncRef.current.upsert = pendingSyncRef.current.upsert.filter((item) => item.type + ':' + item.id !== key);
          pendingSyncRef.current.remove = pendingSyncRef.current.remove.filter((item) => item.type + ':' + item.id !== key);
          pendingSyncRef.current.upsert.push(record);
        }
        for (const record of changes.remove ?? []) {
          const key = record.type + ':' + record.id;
          pendingSyncRef.current.upsert = pendingSyncRef.current.upsert.filter((item) => item.type + ':' + item.id !== key);
          pendingSyncRef.current.remove = pendingSyncRef.current.remove.filter((item) => item.type + ':' + item.id !== key);
          pendingSyncRef.current.remove.push(record);
        }
        try {
          await db.saveSyncQueue(pendingSyncRef.current);
        } catch (error) {
          localError = error instanceof Error ? error.message : 'Impossible de garder la file de synchronisation.';
        }
      }

      const credentials = credentialsRef.current;
      let cloudError: string | null = null;
      if (credentials && changes) {
        try {
          await flushPending(credentials);
        } catch (error) {
          cloudError = error instanceof Error ? error.message : 'Erreur de synchronisation inconnue';
        }
      }
      if (cloudError) {
        update({ storageError: 'Copie locale conservée ; synchronisation cloud en attente : ' + cloudError });
      } else if (localError) {
        update({ storageError: 'La synchronisation est en cours, mais le cache local a rencontré une erreur : ' + localError });
      } else if (credentials && pendingSyncRef.current.upsert.length === 0 && pendingSyncRef.current.remove.length === 0) {
        update({ storageError: null });
      }
    },
    [flushPending, update],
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
      let analyticsConsent = false;
      let analyticsRemovalPending = false;
      let pendingAnalyticsInstallationId: string | null = null;
      try {
        local = await db.loadAll();
        analyticsConsent = await db.getAnalyticsConsent();
        pendingAnalyticsInstallationId = await db.getInstallationId();
        if (analyticsConsent) {
          setWorkspaceInstallationId(await db.getOrCreateInstallationId());
          pendingAnalyticsInstallationId = null;
        } else {
          setWorkspaceInstallationId(null);
          analyticsRemovalPending = Boolean(pendingAnalyticsInstallationId);
        }
        localProfile = await db.getWorkspaceProfile();
        pendingSyncRef.current = await db.getSyncQueue();
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : 'Erreur inconnue';
          commit({ ...ref.current, ready: true, analyticsConsent, storageError: 'Le cache local est indisponible : ' + message });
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

        if (!analyticsConsent && pendingAnalyticsInstallationId) {
          try {
            await forgetAnalyticsIdentity(credentials, pendingAnalyticsInstallationId);
            await db.clearInstallationId();
            analyticsRemovalPending = false;
          } catch {
            // Analytics stop locally immediately; the server deletion is retried on the next online event.
          }
        }

        profile = await loadWorkspaceProfile(credentials);
        let billing: BillingStatus = { ...DEFAULT_BILLING_STATUS };
        try { billing = await loadBillingStatus(credentials); } catch { /* Keep the free/offline fallback until the billing API is reachable. */ }
        const remote = await loadCloudLibrary(credentials);
        const localLibrary = asCloudLibrary(local);

        // Import automatique de l'ancienne base locale lors de la première connexion.
        let activeLibrary = remote;
        if (!hasLibraryData(remote) && hasLocalLibraryData(localLibrary)) {
          await replaceCloudLibrary(credentials, localLibrary);
          activeLibrary = localLibrary;
          pendingSyncRef.current = { upsert: [], remove: [] };
          await db.saveSyncQueue(pendingSyncRef.current);
        } else {
          // Les changements effectués hors connexion sont rejoués avant de rafraîchir le cache.
          await flushPending(credentials);
          activeLibrary = await loadCloudLibrary(credentials);
        }
        await db.replaceAll(activeLibrary);
        await db.saveWorkspaceProfile(profile);

        if (!cancelled) {
          commit({
            ...ref.current,
            ...activeLibrary,
            ...profileFields(profile),
            billing,
            analyticsConsent,
            analyticsRemovalPending,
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
          analyticsConsent,
          analyticsRemovalPending,
          ready: true,
          storageError: 'Mode hors connexion : la copie locale reste accessible. Les changements en attente seront rejoués au retour du réseau. ' + message,
        });
      }
    })();
    void navigator.storage?.persist?.().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [commit, flushPending]);


  useEffect(() => {
    let syncing = false;
    const syncWhenOnline = async () => {
      if (syncing) return;
      syncing = true;
      try {
        let credentials = credentialsRef.current;
        if (!credentials) {
          const created = await createWorkspace();
          credentials = created.credentials;
          credentialsRef.current = credentials;
          await db.saveWorkspaceCredentials(credentials);
          const pendingId = !ref.current.analyticsConsent ? await db.getInstallationId().catch(() => null) : null;
          if (pendingId) {
            try {
              await forgetAnalyticsIdentity(credentials, pendingId);
              await db.clearInstallationId();
              update({ analyticsRemovalPending: false });
            } catch {
              update({ analyticsRemovalPending: true });
            }
          }
          await replaceCloudLibrary(credentials, asCloudLibrary(ref.current));
          pendingSyncRef.current = { upsert: [], remove: [] };
          await db.saveSyncQueue(pendingSyncRef.current);

          // Preserve locally completed onboarding and Plus preferences after an offline first run.
          const localProfile = await db.getWorkspaceProfile();
          let profile = created.profile;
          if (localProfile) {
            profile = await updateWorkspaceProfile(credentials, {
              ...(localProfile.onboardingFocus ? { onboardingFocus: localProfile.onboardingFocus } : {}),
              ...(localProfile.onboardingCompletedAt ? { onboardingCompleted: true } : {}),
              ...(localProfile.paywallDismissedUntil ? { paywallDismissedUntil: localProfile.paywallDismissedUntil } : {}),
              ...(localProfile.plusInterestAt ? { plusInterest: true } : {}),
            });
          }
          await db.saveWorkspaceProfile(profile);
          const billing = await loadBillingStatus(credentials).catch(() => ({ ...DEFAULT_BILLING_STATUS }));
          update({ ...profileFields(profile), billing, storageError: null });
        } else {
          const pendingId = !ref.current.analyticsConsent ? await db.getInstallationId().catch(() => null) : null;
          if (pendingId) {
            try {
              await forgetAnalyticsIdentity(credentials, pendingId);
              await db.clearInstallationId();
              update({ analyticsRemovalPending: false });
            } catch {
              update({ analyticsRemovalPending: true });
            }
          }
          await flushPending(credentials);
          const billing = await loadBillingStatus(credentials).catch(() => ({ ...DEFAULT_BILLING_STATUS }));
          update({ billing, storageError: null });
        }

      } catch (error) {
        const message = error instanceof Error ? error.message : 'Erreur inconnue';
        update({ storageError: 'Synchronisation toujours indisponible : ' + message });
      } finally {
        syncing = false;
      }
    };
    window.addEventListener('online', syncWhenOnline);
    return () => window.removeEventListener('online', syncWhenOnline);
  }, [flushPending, update]);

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
        if (ref.current.items.length >= ref.current.billing.maxItems) {
          throw new Error('Limite de contenus atteinte pour le plan ' + ref.current.billing.plan + ' (' + ref.current.billing.maxItems.toLocaleString('fr-FR') + '). Supprime un ancien contenu ou passe à une formule supérieure.');
        }
        const item = buildItem(input);
        update({ items: [item, ...ref.current.items] });
        await persist(() => db.saveItem(item), { upsert: [{ type: 'item', id: item.id, data: item }] });
        return item;
      },

      async updateItem(id, input) {
        const existing = ref.current.items.find((i) => i.id === id);
        if (!existing) return;
        const next = applyEdit(existing, input);
        update({ items: ref.current.items.map((i) => (i.id === id ? next : i)) });
        await persist(() => db.saveItem(next), { upsert: [{ type: 'item', id: next.id, data: next }] });
      },

      async patchItem(id, patch) {
        const existing = ref.current.items.find((i) => i.id === id);
        if (!existing) return;
        const next = { ...existing, ...patch, updatedAt: Date.now() };
        update({ items: ref.current.items.map((i) => (i.id === id ? next : i)) });
        await persist(() => db.saveItem(next), { upsert: [{ type: 'item', id: next.id, data: next }] });
      },

      async deleteItem(id) {
        const removedRelations = ref.current.relations.filter((r) => r.fromId === id || r.toId === id);
        update({
          items: ref.current.items.filter((i) => i.id !== id),
          relations: ref.current.relations.filter((r) => r.fromId !== id && r.toId !== id),
        });
        await persist(() => db.deleteItem(id), {
          remove: [{ type: 'item', id }, ...removedRelations.map((r) => ({ type: 'relation' as const, id: r.id }))],
        });
      },

      markViewed(id) {
        const existing = ref.current.items.find((i) => i.id === id);
        if (!existing) return;
        const next = { ...existing, lastViewedAt: Date.now(), viewCount: existing.viewCount + 1 };
        update({ items: ref.current.items.map((i) => (i.id === id ? next : i)) });
        void persist(() => db.saveItem(next), { upsert: [{ type: 'item', id: next.id, data: next }] });
      },

      addCollection(raw) {
        if (ref.current.collections.length >= ref.current.billing.maxCollections) {
          return { ok: false, error: 'Limite de collections atteinte pour le plan ' + ref.current.billing.plan + ' (' + ref.current.billing.maxCollections + '). Supprime une collection ou passe à une formule supérieure.' };
        }
        const check = validName(raw);
        if (!check.ok) return check;
        const collection: Collection = { id: newId(), name: check.name, favorite: false, createdAt: Date.now() };
        update({ collections: [...ref.current.collections, collection] });
        void persist(() => db.saveCollection(collection), { upsert: [{ type: 'collection', id: collection.id, data: collection }] });
        return { ok: true, collection };
      },

      renameCollection(id, raw) {
        const check = validName(raw, id);
        if (!check.ok) return check;
        const existing = ref.current.collections.find((c) => c.id === id);
        if (!existing) return { ok: false, error: 'Collection introuvable.' };
        const next = { ...existing, name: check.name };
        update({ collections: ref.current.collections.map((c) => (c.id === id ? next : c)) });
        void persist(() => db.saveCollection(next), { upsert: [{ type: 'collection', id: next.id, data: next }] });
        return { ok: true };
      },

      toggleFavorite(id) {
        const existing = ref.current.collections.find((c) => c.id === id);
        if (!existing) return;
        const next = { ...existing, favorite: !existing.favorite };
        update({ collections: ref.current.collections.map((c) => (c.id === id ? next : c)) });
        void persist(() => db.saveCollection(next), { upsert: [{ type: 'collection', id: next.id, data: next }] });
      },

      deleteCollection(id) {
        const detached = ref.current.items.filter((item) => item.collectionId === id).map((item) => ({ ...item, collectionId: null }));
        update({
          collections: ref.current.collections.filter((c) => c.id !== id),
          items: ref.current.items.map((i) => (i.collectionId === id ? { ...i, collectionId: null } : i)),
        });
        void persist(() => db.deleteCollection(id), {
          upsert: detached.map((data) => ({ type: 'item' as const, id: data.id, data })),
          remove: [{ type: 'collection', id }],
        });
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
        void persist(() => db.saveRelation(relation), { upsert: [{ type: 'relation', id: relation.id, data: relation }] });
        return { ok: true };
      },

      deleteRelation(id) {
        update({ relations: ref.current.relations.filter((r) => r.id !== id) });
        void persist(() => db.deleteRelation(id), { remove: [{ type: 'relation', id }] });
      },

      updateSettings(patch) {
        const settings = { ...ref.current.settings, ...patch };
        if (settings.theme === 'system') settings.theme = 'light';
        update({ settings });
        void persist(() => db.saveSettings(settings), { upsert: [{ type: 'settings', id: 'settings', data: settings }] });
      },

      recordSearch(query) {
        const q = query.trim();
        if (!q || !ref.current.settings.saveSearchHistory) return;
        const history = [
          { query: q, at: Date.now() },
          ...ref.current.history.filter((h) => h.query.toLowerCase() !== q.toLowerCase()),
        ].slice(0, MAX_HISTORY);
        update({ history });
        void persist(() => db.saveHistory(history), { upsert: [{ type: 'history', id: 'history', data: history }] });
      },

      clearHistory() {
        update({ history: [] });
        void persist(() => db.saveHistory([]), { upsert: [{ type: 'history', id: 'history', data: [] }] });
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

        const collectionCandidates = backup.collections.filter((c) => !collectionIds.has(c.id) && !collectionNames.has(c.name.toLowerCase()));
        const newCollections = collectionCandidates.slice(0, Math.max(0, ref.current.billing.maxCollections - collections.length));
        const collectionOverflow = collectionCandidates.length - newCollections.length;
        const knownCollectionIds = new Set([...collectionIds, ...newCollections.map((c) => c.id)]);

        let duplicates = 0;
        const pool = [...items];
        const newItems: SavedItem[] = [];
        let quotaSkippedItems = 0;
        for (const raw of backup.items) {
          if (existingIds.has(raw.id) || findDuplicate(pool, raw.url)) {
            duplicates++;
            continue;
          }
          if (items.length + newItems.length >= ref.current.billing.maxItems) {
            quotaSkippedItems++;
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
        await persist(() => db.addMany({ items: newItems, collections: newCollections, relations: newRelations }), { upsert: [...newItems.map((data) => ({ type: 'item' as const, id: data.id, data })), ...newCollections.map((data) => ({ type: 'collection' as const, id: data.id, data })), ...newRelations.map((data) => ({ type: 'relation' as const, id: data.id, data }))] });
        return { added: newItems.length, duplicates, skipped: backup.skipped + quotaSkippedItems + collectionOverflow, collectionsAdded: newCollections.length };
      },

      async deleteAllData() {
        const previous = ref.current;
        const credentials = credentialsRef.current;
        const emptyLibrary: CloudLibrary = {
          items: [],
          collections: [],
          relations: [],
          settings: DEFAULT_SETTINGS,
          history: [],
        };

        update({ ...previous, ...emptyLibrary, storageError: null });

        try {
          // Finish earlier writes before clearing the server, so a queued sync
          // cannot restore records after the reset has completed.
          await syncQueueRef.current.catch(() => undefined);
          if (credentials) await deleteCloudLibrary(credentials);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Erreur inconnue';
          update({
            ...previous,
            storageError: 'Suppression non confirmée : le serveur n’a pas pu vider cette bibliothèque. Réessaie lorsque le réseau sera disponible. ' + message,
          });
          return;
        }

        pendingSyncRef.current = { upsert: [], remove: [] };
        let localError: string | null = null;
        try {
          // Clear only library stores. Keep workspace credentials, onboarding
          // profile and billing identity so an active subscription survives.
          await db.clearLibrary();
        } catch (error) {
          localError = error instanceof Error ? error.message : 'Erreur inconnue';
        }

        const billing = credentials
          ? await loadBillingStatus(credentials).catch(() => previous.billing)
          : previous.billing;
        update({
          ...emptyLibrary,
          onboardingCompletedAt: previous.onboardingCompletedAt,
          onboardingFocus: previous.onboardingFocus,
          paywallDismissedUntil: previous.paywallDismissedUntil,
          plusInterestAt: previous.plusInterestAt,
          billing,
          storageError: localError
            ? 'La bibliothèque distante a été vidée, mais le cache local n’a pas pu être nettoyé. Ferme les autres onglets puis réessaie. ' + localError
            : null,
        });
      },

      async setAnalyticsConsent(enabled) {
        if (enabled === ref.current.analyticsConsent && (!enabled || !ref.current.analyticsRemovalPending)) return;
        if (enabled) {
          const credentials = credentialsRef.current;
          const pendingId = await db.getInstallationId();
          if (pendingId) {
            if (!credentials) throw new Error('Connecte-toi à Internet pour terminer la suppression précédente avant de réactiver les statistiques.');
            // Never reuse an identity after the user asked to opt out.
            await forgetAnalyticsIdentity(credentials, pendingId);
            await db.clearInstallationId();
          }
          const installationId = await db.getOrCreateInstallationId();
          setWorkspaceInstallationId(installationId);
          await db.saveAnalyticsConsent(true);
          update({ analyticsConsent: true, analyticsRemovalPending: false });
          if (credentials) {
            // The first authenticated read registers the explicit opt-in installation.
            await loadWorkspaceProfile(credentials).catch(() => undefined);
          }
          return;
        }

        const credentials = credentialsRef.current;
        const installationId = await db.getInstallationId();
        // Stop sending the analytics identity immediately, even while offline.
        setWorkspaceInstallationId(null);
        await db.saveAnalyticsConsent(false);
        update({ analyticsConsent: false, analyticsRemovalPending: Boolean(installationId) });
        if (installationId && credentials) {
          try {
            await forgetAnalyticsIdentity(credentials, installationId);
            await db.clearInstallationId();
            update({ analyticsRemovalPending: false });
          } catch {
            // The local opt-out is effective now; keep the ID only to retry server deletion later.
            update({ analyticsRemovalPending: true });
          }
        }
      },

      async refreshBillingStatus() {
        const credentials = credentialsRef.current;
        if (!credentials) return;
        const billing = await loadBillingStatus(credentials);
        update({ billing });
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
