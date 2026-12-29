import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Collection, type Relation, type SavedItem } from '../models';
import { buildItem } from '../services/items';
import { buildExport, parseBackup, toCsv, toJson } from './backup';
import * as db from './db';

function make(url: string, title = '', extra: Partial<SavedItem> = {}): SavedItem {
  return {
    ...buildItem({
      url,
      title,
      description: '',
      notes: 'note',
      saveContext: 'contexte',
      tags: ['a'],
      collectionId: null,
      discoveredAt: null,
      highlights: [],
      linkStatus: 'unknown',
    }),
    ...extra,
  };
}

beforeEach(async () => {
  await db.clearAll();
});

describe('stockage IndexedDB', () => {
  it('conserve les données après fermeture et réouverture', async () => {
    const item = make('https://example.com/a', 'Titre A');
    const collection: Collection = { id: 'c1', name: 'Prog', favorite: true, createdAt: 1 };
    await db.saveCollection(collection);
    await db.saveItem({ ...item, collectionId: 'c1' });
    await db.saveSettings({ ...DEFAULT_SETTINGS, viewMode: 'list' });
    await db.saveHistory([{ query: 'java', at: 5 }]);

    await db.closeDb(); // « fermer l'application »

    const loaded = await db.loadAll();
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0].title).toBe('Titre A');
    expect(loaded.items[0].collectionId).toBe('c1');
    expect(loaded.collections[0].favorite).toBe(true);
    expect(loaded.settings.viewMode).toBe('list');
    expect(loaded.history).toEqual([{ query: 'java', at: 5 }]);
  });

  it('applique les réglages par défaut sur une base vide', async () => {
    const loaded = await db.loadAll();
    expect(loaded.items).toEqual([]);
    expect(loaded.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('migre le thème automatique historique vers le thème clair sans toucher aux contenus', async () => {
    const item = make('https://example.com/preserve', 'À conserver');
    await db.saveItem(item);
    await db.saveSettings({ ...DEFAULT_SETTINGS, theme: 'system' });
    await db.closeDb();

    const loaded = await db.loadAll();
    expect(loaded.settings.theme).toBe('light');
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0].title).toBe('À conserver');

    await db.closeDb();
    const persisted = await db.loadAll();
    expect(persisted.settings.theme).toBe('light');
  });

  it('supprimer un contenu supprime ses relations', async () => {
    const a = make('https://example.com/a');
    const b = make('https://example.com/b');
    const rel: Relation = { id: 'r1', fromId: a.id, toId: b.id, explanation: 'x', createdAt: 1 };
    await db.addMany({ items: [a, b], collections: [], relations: [rel] });
    await db.deleteItem(a.id);
    const loaded = await db.loadAll();
    expect(loaded.items.map((i) => i.id)).toEqual([b.id]);
    expect(loaded.relations).toEqual([]);
  });

  it("supprimer une collection garde ses contenus, sans collection", async () => {
    const c: Collection = { id: 'c1', name: 'Prog', favorite: false, createdAt: 1 };
    const item = make('https://example.com/a', '', { collectionId: 'c1' });
    await db.addMany({ items: [item], collections: [c], relations: [] });
    await db.deleteCollection('c1');
    const loaded = await db.loadAll();
    expect(loaded.collections).toEqual([]);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0].collectionId).toBeNull();
  });

  it('vide la bibliothèque sans supprimer le workspace ni le profil', async () => {
    const credentials = { id: 'workspace-keep', token: 'a'.repeat(64) };
    const profile = {
      id: 'workspace-keep',
      createdAt: 1,
      onboardingCompletedAt: 2,
      onboardingFocus: 'études',
      paywallDismissedUntil: null,
      plusInterestAt: null,
    };
    await db.saveWorkspaceCredentials(credentials);
    await db.saveWorkspaceProfile(profile);
    await db.saveSyncQueue({
      upsert: [{ type: 'item', id: 'queued', data: { id: 'queued' } }],
      remove: [],
    });
    await db.addMany({
      items: [make('https://example.com/reset')],
      collections: [{ id: 'c-reset', name: 'À vider', favorite: false, createdAt: 1 }],
      relations: [],
    });
    await db.saveHistory([{ query: 'ancienne recherche', at: 3 }]);
    await db.saveSettings({ ...DEFAULT_SETTINGS, viewMode: 'list' });

    await db.clearLibrary();

    const loaded = await db.loadAll();
    expect(loaded.items).toEqual([]);
    expect(loaded.collections).toEqual([]);
    expect(loaded.relations).toEqual([]);
    expect(loaded.history).toEqual([]);
    expect(loaded.settings).toEqual(DEFAULT_SETTINGS);
    expect(await db.getWorkspaceCredentials()).toEqual(credentials);
    expect(await db.getWorkspaceProfile()).toEqual(profile);
    expect(await db.getSyncQueue()).toEqual({ upsert: [], remove: [] });
  });

  it('supprime toutes les données', async () => {
    await db.addMany({ items: [make('https://example.com/a')], collections: [], relations: [] });
    await db.saveHistory([{ query: 'x', at: 1 }]);
    await db.clearAll();
    const loaded = await db.loadAll();
    expect(loaded.items).toEqual([]);
    expect(loaded.history).toEqual([]);
  });
});

describe('export / restauration', () => {
  it('préserve les métadonnées publiques et leur provenance dans un export', () => {
    const item = make('https://example.com/article', '', {
      title: 'Titre extrait',
      titleSource: 'extracted',
      sourceMetadata: {
        title: 'Titre extrait',
        description: 'Résumé public',
        siteName: 'Example',
        author: 'Ada',
        image: 'https://example.com/cover.jpg',
        publishedAt: '2026-12-14',
        canonicalUrl: 'https://example.com/article',
        source: 'open-graph+oembed',
        extractedAt: 1_765_000_000_000,
      },
    });
    const json = toJson(buildExport({ items: [item], collections: [], relations: [], settings: DEFAULT_SETTINGS }));
    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.items[0].titleSource).toBe('extracted');
    expect(parsed.backup.items[0].sourceMetadata?.author).toBe('Ada');
    expect(parsed.backup.items[0].sourceMetadata?.source).toBe('open-graph+oembed');
  });

  it('fait un aller-retour JSON sans perte', () => {
    const item = make('https://www.youtube.com/watch?v=abc', 'Vidéo', {
      highlights: [{ id: 'h1', text: 'passage', timestamp: '1:30' }],
      discoveredAt: '2026-01-02',
      collectionId: 'c1',
    });
    const c: Collection = { id: 'c1', name: 'Prog', favorite: false, createdAt: 1 };
    const other = make('https://example.com/b');
    const rel: Relation = { id: 'r1', fromId: item.id, toId: other.id, explanation: 'lié', createdAt: 1 };
    const json = toJson(buildExport({ items: [item, other], collections: [c], relations: [rel], settings: DEFAULT_SETTINGS }));

    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.items).toHaveLength(2);
    const back = parsed.backup.items.find((i) => i.id === item.id)!;
    expect(back.title).toBe('Vidéo');
    expect(back.highlights).toEqual(item.highlights);
    expect(back.discoveredAt).toBe('2026-01-02');
    expect(parsed.backup.relations).toHaveLength(1);
    expect(parsed.backup.collections[0].name).toBe('Prog');
  });

  it('restaure le thème coloré', () => {
    const json = toJson(buildExport({ items: [make('https://example.com/theme')], collections: [], relations: [], settings: { ...DEFAULT_SETTINGS, theme: 'color' } }));
    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.settings?.theme).toBe('color');
  });

  it("refuse un fichier qui n'est pas une sauvegarde ThreadLens", () => {
    expect(parseBackup('pas du json').ok).toBe(false);
    expect(parseBackup('{"items": []}').ok).toBe(false);
    expect(parseBackup('[1,2]').ok).toBe(false);
  });

  it('écarte les éléments dangereux ou invalides à la restauration', () => {
    const json = JSON.stringify({
      app: 'ThreadLens',
      version: 1,
      items: [
        { id: 'ok', url: 'https://example.com/ok', title: 'ok' },
        { id: 'js', url: 'javascript:alert(1)', title: 'mauvais' },
        { id: 'nourl', title: 'sans url' },
        'pas un objet',
      ],
    });
    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.items.map((i) => i.id)).toEqual(['ok']);
    expect(parsed.backup.skipped).toBe(3);
  });

  it('exporte un CSV avec BOM et neutralise les formules de tableur', () => {
    const item = make('https://example.com/a', '=HYPERLINK("http://evil")', { notes: 'dit "bonjour"' });
    const csv = toCsv([item], []);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain('"dit ""bonjour"""');
  });
});
