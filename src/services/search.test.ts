import { describe, expect, it } from 'vitest';
import type { Collection, SavedItem } from '../models';
import { buildItem, findDuplicate, normalizeTags, type ItemInput } from './items';
import { EMPTY_FILTERS, getSuggestions, queryTokens, searchItems } from './search';

function make(url: string, extra: Partial<ItemInput> = {}, now = Date.now()): SavedItem {
  return buildItem(
    {
      url,
      title: '',
      description: '',
      notes: '',
      saveContext: '',
      tags: [],
      collectionId: null,
      discoveredAt: null,
      highlights: [],
      linkStatus: 'unknown',
      ...extra,
    },
    now,
  );
}

const DAY = 24 * 60 * 60 * 1000;
const base = new Date(2026, 5, 10, 12).getTime();

const collections: Collection[] = [
  { id: 'c1', name: 'Programmation', favorite: true, createdAt: 0 },
  { id: 'c2', name: 'Business Ideas', favorite: false, createdAt: 0 },
];

const reddit = make('https://www.reddit.com/r/java/comments/abc123/erreur_nullpointer/', {
  title: 'Erreur NullPointerException expliquée',
  notes: 'Le commentaire de dupont donne la solution avec Optional',
  tags: ['java', 'erreur'],
  collectionId: 'c1',
}, base);
const youtube = make('https://www.youtube.com/watch?v=abc', {
  title: 'Apprendre Java rapidement',
  saveContext: 'Pour réviser avant la soutenance',
  tags: ['java', 'cours'],
  collectionId: 'c1',
}, base + DAY);
const tiktok = make('https://www.tiktok.com/@user/video/1', { title: 'Idée de startup', tags: ['startup'], collectionId: 'c2' }, base + 2 * DAY);
const article = make('https://blog.example.com/serveurs-linux', { title: 'Guide des serveurs Linux', notes: 'Configuration SSH' }, base + 3 * DAY);
const bare = make('https://example.com/12345', {}, base + 4 * DAY);

const items = [reddit, youtube, tiktok, article, bare];

const search = (q: string, filters = EMPTY_FILTERS, sort: 'relevance' | 'date' = 'relevance') =>
  searchItems(items, collections, q, filters, sort);

describe('recherche', () => {
  it('trouve par titre, sans tenir compte des accents ni de la casse', () => {
    expect(search('EXPLIQUEE').results.map((r) => r.item.id)).toEqual([reddit.id]);
    expect(search('erreur nullpointer').results[0].item.id).toBe(reddit.id);
  });

  it('trouve par note', () => {
    expect(search('optional').results.map((r) => r.item.id)).toEqual([reddit.id]);
    expect(search('ssh').results[0].item.id).toBe(article.id);
  });

  it('trouve par tag', () => {
    expect(search('startup').results.map((r) => r.item.id)).toEqual([tiktok.id]);
    expect(search('', { ...EMPTY_FILTERS, tag: 'java' }).results).toHaveLength(2);
  });

  it('trouve par contexte de sauvegarde', () => {
    expect(search('soutenance').results.map((r) => r.item.id)).toEqual([youtube.id]);
  });

  it('trouve par nom de plateforme et par collection', () => {
    expect(search('reddit').results.map((r) => r.item.id)).toEqual([reddit.id]);
    expect(search('business').results.map((r) => r.item.id)).toEqual([tiktok.id]);
  });

  it('indique où il a trouvé le résultat', () => {
    expect(search('optional').results[0].matched).toContain('notes');
  });

  it('classe le titre avant les notes (pertinence)', () => {
    const r = search('java').results;
    expect(r.map((x) => x.item.id)).toContain(youtube.id);
    expect(r[0].item.id).toBe(youtube.id); // titre + tags
  });

  it('retrouve une vidéo avec une phrase naturelle en ignorant les mots vides', () => {
    expect(queryTokens('la vidéo qui expliquait comment apprendre Java rapidement')).toEqual(['video', 'expliquait', 'apprendre', 'java', 'rapidement']);
    const r = search('la vidéo qui expliquait comment apprendre Java rapidement');
    expect(r.partial).toBe(true);
    expect(r.results[0].item.id).toBe(youtube.id);
  });

  it('ne renvoie rien (et ne ment pas) quand aucun mot ne correspond', () => {
    const r = search('cuisine italienne');
    expect(r.results).toHaveLength(0);
    expect(r.partial).toBe(false);
  });

  it('combine les filtres', () => {
    expect(search('', { ...EMPTY_FILTERS, platform: 'youtube' }).results.map((r) => r.item.id)).toEqual([youtube.id]);
    expect(search('java', { ...EMPTY_FILTERS, collectionId: 'c1', contentType: 'video' }).results.map((r) => r.item.id)).toEqual([youtube.id]);
    expect(search('', { ...EMPTY_FILTERS, collectionId: 'none' }).results).toHaveLength(2);
  });

  it("filtre par date d'enregistrement (bornes incluses)", () => {
    const f = { ...EMPTY_FILTERS, from: '2026-06-11', to: '2026-06-12' };
    expect(search('', f).results.map((r) => r.item.id).sort()).toEqual([tiktok.id, youtube.id].sort());
  });

  it('trie par date', () => {
    const ids = search('', EMPTY_FILTERS, 'date').results.map((r) => r.item.id);
    expect(ids[0]).toBe(bare.id);
    expect(ids[ids.length - 1]).toBe(reddit.id);
  });

  it('filtre les originaux marqués indisponibles', () => {
    const gone = { ...tiktok, linkStatus: 'unavailable' as const };
    const r = searchItems([reddit, gone], collections, '', { ...EMPTY_FILTERS, linkStatus: 'unavailable' }, 'date');
    expect(r.results.map((x) => x.item.id)).toEqual([gone.id]);
  });
});

describe('suggestions', () => {
  it('propose les recherches récentes quand le champ est vide', () => {
    const s = getSuggestions('', items, collections, [{ query: 'linux', at: 1 }]);
    expect(s).toEqual([{ kind: 'history', label: 'linux', value: 'linux' }]);
  });

  it('propose des tags, collections et plateformes qui correspondent', () => {
    const s = getSuggestions('ja', items, collections, []);
    expect(s.some((x) => x.kind === 'tag' && x.value === 'java')).toBe(true);
    const s2 = getSuggestions('prog', items, collections, []);
    expect(s2.some((x) => x.kind === 'collection' && x.value === 'c1')).toBe(true);
    expect(getSuggestions('you', items, collections, []).some((x) => x.kind === 'platform' && x.value === 'youtube')).toBe(true);
  });
});

describe('éléments', () => {
  it('utilise le titre déduit quand aucun titre est saisi, et le garde distinct du titre manuel', () => {
    expect(bare.titleSource).toBe('derived');
    expect(reddit.titleSource).toBe('manual');
  });


  it('utilise les métadonnées publiques comme origine du titre sans le classer comme manuel', () => {
    const extracted = make('https://example.com/article', {
      sourceMetadata: {
        title: 'Titre Open Graph',
        description: 'Description publique',
        siteName: 'Example',
        source: 'open-graph',
        extractedAt: 123,
      },
    });
    expect(extracted.title).toBe('Titre Open Graph');
    expect(extracted.titleSource).toBe('extracted');
    expect(extracted.sourceMetadata?.siteName).toBe('Example');
  });

  it('normalise les tags (minuscules, sans #, sans doublon)', () => {
    expect(normalizeTags(['#Java', 'java', '  Node JS ', '', '#'])).toEqual(['java', 'node js']);
  });

  it('détecte un doublon même avec un autre format de lien', () => {
    expect(findDuplicate(items, 'https://youtu.be/abc?t=10')?.id).toBe(youtube.id);
    expect(findDuplicate(items, 'https://youtu.be/abc', youtube.id)).toBeUndefined();
    expect(findDuplicate(items, 'https://youtu.be/zzz')).toBeUndefined();
  });
});
