// Moteur de recherche de la bibliothèque personnelle.
// Recherche par mots-clés sur les données réellement conservées (titre, notes, tags, contexte…).
// Ce n'est PAS de la recherche sémantique : elle trouve les mots saisis (sans accents ni majuscules),
// pas les synonymes ni le sens.

import {
  CONTENT_TYPE_LABELS,
  PLATFORM_LABELS,
  type Collection,
  type ContentType,
  type LinkStatus,
  type Platform,
  type SavedItem,
  type SearchHistoryEntry,
} from '../models';

/** Retire les accents et met en minuscules. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

const STOP_WORDS = new Set(
  fold(
    `le la les un une des du de d l au aux et ou en dans sur sous pour par avec sans que qui quoi dont
     ce cet cette ces mon ma mes ton ta tes son sa ses notre votre leur est etait etaient avait avais
     j ai je tu il elle on nous vous ils elles me te se y a ne pas plus comment pourquoi
     the a an of to in on for and or is was were with how that which my i`,
  ).split(/\s+/),
);

export function tokenize(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9+#]+/)
    .filter(Boolean);
}

/** Mots de la requête, sans les mots vides (« la », « qui »…) sauf s'il ne reste rien. */
export function queryTokens(query: string): string[] {
  const all = tokenize(query);
  const meaningful = all.filter((t) => !STOP_WORDS.has(t));
  return meaningful.length > 0 ? meaningful : all;
}

export interface SearchFilters {
  platform: Platform | '';
  contentType: ContentType | '';
  /** Identifiant de collection, « none » pour « sans collection », ou vide. */
  collectionId: string;
  tag: string;
  /** AAAA-MM-JJ, date d'enregistrement incluse. */
  from: string;
  to: string;
  linkStatus: LinkStatus | '';
}

export const EMPTY_FILTERS: SearchFilters = {
  platform: '',
  contentType: '',
  collectionId: '',
  tag: '',
  from: '',
  to: '',
  linkStatus: '',
};

export type SortMode = 'relevance' | 'date';

export interface SearchResult {
  item: SavedItem;
  score: number;
  /** Où la recherche a trouvé quelque chose (ex. « titre », « notes »). */
  matched: string[];
}

export interface SearchOutcome {
  results: SearchResult[];
  /** true si aucun contenu ne contenait tous les mots : on montre ceux qui en contiennent une partie. */
  partial: boolean;
}

function parseLocalDate(value: string, endOfDay: boolean): number | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

export function applyFilters(items: SavedItem[], filters: SearchFilters): SavedItem[] {
  const from = filters.from ? parseLocalDate(filters.from, false) : null;
  const to = filters.to ? parseLocalDate(filters.to, true) : null;
  const tag = fold(filters.tag.trim().replace(/^#/, ''));
  return items.filter((item) => {
    if (filters.platform && item.platform !== filters.platform) return false;
    if (filters.contentType && item.contentType !== filters.contentType) return false;
    if (filters.collectionId === 'none' && item.collectionId !== null) return false;
    if (filters.collectionId && filters.collectionId !== 'none' && item.collectionId !== filters.collectionId) return false;
    if (tag && !item.tags.some((t) => fold(t) === tag)) return false;
    if (from !== null && item.savedAt < from) return false;
    if (to !== null && item.savedAt > to) return false;
    if (filters.linkStatus && item.linkStatus !== filters.linkStatus) return false;
    return true;
  });
}

interface Field {
  label: string;
  weight: number;
  text: string;
  words: Set<string>;
}

function makeField(label: string, weight: number, value: string): Field {
  const text = fold(value);
  return { label, weight, text, words: new Set(tokenize(value)) };
}

function buildFields(item: SavedItem, collectionName: string): Field[] {
  return [
    makeField('titre', 6, item.title),
    makeField('tags', 5, item.tags.join(' ')),
    makeField('plateforme', 4, `${PLATFORM_LABELS[item.platform]} ${item.platform}`),
    makeField('contexte de sauvegarde', 3, item.saveContext),
    makeField('notes', 3, item.notes),
    makeField('passages', 3, item.highlights.map((h) => h.text).join(' ')),
    makeField('collection', 3, collectionName),
    makeField('type', 3, `${CONTENT_TYPE_LABELS[item.contentType]} ${item.contentType}`),
    makeField('description', 2, item.description),
    makeField('description de la page', 2, item.sourceMetadata?.description ?? ''),
    makeField('auteur', 2, item.sourceMetadata?.author ?? ''),
    makeField('site source', 2, item.sourceMetadata?.siteName ?? ''),
    makeField('lien', 1, item.url),
  ];
}

function tokenMatches(field: Field, token: string): { hit: boolean; whole: boolean } {
  if (!field.text) return { hit: false, whole: false };
  if (field.words.has(token)) return { hit: true, whole: true };
  if (token.length >= 3) return { hit: field.text.includes(token), whole: false };
  for (const w of field.words) if (w.startsWith(token)) return { hit: true, whole: false };
  return { hit: false, whole: false };
}

export function searchItems(
  items: SavedItem[],
  collections: Collection[],
  query: string,
  filters: SearchFilters,
  sort: SortMode,
): SearchOutcome {
  const names = new Map(collections.map((c) => [c.id, c.name]));
  const filtered = applyFilters(items, filters);
  const tokens = queryTokens(query);

  const byDate = (a: SearchResult, b: SearchResult) => b.item.savedAt - a.item.savedAt;

  if (tokens.length === 0) {
    return { results: filtered.map((item) => ({ item, score: 0, matched: [] })).sort(byDate), partial: false };
  }

  const scored: (SearchResult & { tokensMatched: number })[] = [];
  for (const item of filtered) {
    const fields = buildFields(item, item.collectionId ? (names.get(item.collectionId) ?? '') : '');
    let score = 0;
    let tokensMatched = 0;
    const matched = new Set<string>();
    for (const token of tokens) {
      let tokenHit = false;
      for (const field of fields) {
        const { hit, whole } = tokenMatches(field, token);
        if (hit) {
          tokenHit = true;
          score += field.weight * (whole ? 1.5 : 1);
          matched.add(field.label);
        }
      }
      if (tokenHit) tokensMatched++;
    }
    if (tokensMatched > 0) scored.push({ item, score, matched: [...matched], tokensMatched });
  }

  const full = scored.filter((r) => r.tokensMatched === tokens.length);
  const order = (a: SearchResult, b: SearchResult) =>
    sort === 'date' ? byDate(a, b) : b.score - a.score || byDate(a, b);

  if (full.length > 0 || tokens.length === 1) {
    return { results: full.sort(order), partial: false };
  }

  const minTokens = Math.ceil(tokens.length / 2);
  const partialResults = scored
    .filter((r) => r.tokensMatched >= minTokens)
    .sort((a, b) => (sort === 'date' ? byDate(a, b) : b.tokensMatched - a.tokensMatched || b.score - a.score || byDate(a, b)));
  return { results: partialResults, partial: partialResults.length > 0 };
}

// --- Suggestions ---

export type SuggestionKind = 'history' | 'tag' | 'collection' | 'platform';

export interface Suggestion {
  kind: SuggestionKind;
  label: string;
  /** Valeur à appliquer (requête, tag, identifiant de collection ou de plateforme). */
  value: string;
}

export function getSuggestions(
  input: string,
  items: SavedItem[],
  collections: Collection[],
  history: SearchHistoryEntry[],
  limit = 6,
): Suggestion[] {
  const needle = fold(input.trim());
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  const push = (s: Suggestion) => {
    const key = `${s.kind}:${s.value}`;
    if (!seen.has(key) && out.length < limit) {
      seen.add(key);
      out.push(s);
    }
  };

  if (!needle) {
    for (const h of history.slice(0, limit)) push({ kind: 'history', label: h.query, value: h.query });
    return out;
  }

  for (const h of history) {
    const f = fold(h.query);
    if (f !== needle && f.startsWith(needle)) push({ kind: 'history', label: h.query, value: h.query });
  }
  const tagCounts = new Map<string, number>();
  for (const item of items) for (const t of item.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .filter(([t]) => fold(t).startsWith(needle))
    .forEach(([t]) => push({ kind: 'tag', label: `#${t}`, value: t }));
  for (const c of collections) {
    if (fold(c.name).includes(needle)) push({ kind: 'collection', label: `Collection : ${c.name}`, value: c.id });
  }
  for (const p of Object.keys(PLATFORM_LABELS) as Platform[]) {
    if (fold(PLATFORM_LABELS[p]).startsWith(needle)) push({ kind: 'platform', label: `Plateforme : ${PLATFORM_LABELS[p]}`, value: p });
  }
  return out;
}

export function allTags(items: SavedItem[]): string[] {
  const counts = new Map<string, number>();
  for (const item of items) for (const t of item.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
}
