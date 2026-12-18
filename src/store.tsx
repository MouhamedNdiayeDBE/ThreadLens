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

interface State {
  ready: boolean;
  items: SavedItem[];
  collections: Collection[];
  relations: Relation[];
  settings: Settings;
  history: SearchHistoryEntry[];
  storageError: string | null;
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
}

const MAX_HISTORY = 20;

const LibraryContext = createContext<Library | null>(null);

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
  });
  const ref = useRef(state);

  const commit = useCallback((next: State) => {
    ref.current = next;
    setState(next);
  }, []);

  const update = useCallback(
    (patch: Partial<State>) => commit({ ...ref.current, ...patch }),
    [commit],
  );

  /** Lance une écriture sur le disque ; en cas d'échec, l'indique sans casser l'interface. */
  const persist = useCallback(
    async (write: () => Promise<void>) => {
      try {
        await write();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Erreur inconnue';
        update({ storageError: `Impossible d'enregistrer sur cet appareil : ${message}` });
      }
    },
    [update],
  );

  useEffect(() => {
    let cancelled = false;
    db.loadAll().then(
      (stored) => {
        if (!cancelled) commit({ ...ref.current, ...stored, ready: true });
      },
      (error) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : 'Erreur inconnue';
        commit({
          ...ref.current,
          ready: true,
          storageError: `Le stockage local est indisponible (${message}). Tes données ne seront pas conservées après la fermeture de cette page.`,
        });
      },
    );
    // Demande au navigateur de ne pas effacer les données automatiquement (sans effet visible si refusé).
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
