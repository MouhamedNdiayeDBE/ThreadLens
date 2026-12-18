import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { ItemCard } from '../components/ItemCard';
import {
  CONTENT_TYPES,
  CONTENT_TYPE_LABELS,
  PLATFORMS,
  PLATFORM_LABELS,
  type ContentType,
  type Platform,
} from '../models';
import { plural } from '../format';
import type { Route } from '../router';
import { EMPTY_FILTERS, allTags, getSuggestions, searchItems, type SearchFilters, type SortMode, type Suggestion } from '../services/search';
import { useLibrary } from '../store';

export function SearchView({ route }: { route: Route }) {
  const { items, collections, history, settings, recordSearch, clearHistory } = useLibrary();
  const listId = useId();

  const [query, setQuery] = useState(route.query.get('q') ?? '');
  const [filters, setFilters] = useState<SearchFilters>({
    ...EMPTY_FILTERS,
    tag: route.query.get('tag') ?? '',
    collectionId: route.query.get('collection') ?? '',
    platform: (route.query.get('platform') as Platform | null) ?? '',
  });
  const [sort, setSort] = useState<SortMode>('relevance');
  const [focused, setFocused] = useState(false);

  // Quand on arrive depuis un tag, le tableau de bord ou une carte, le lien change l'URL : on resynchronise.
  const routeKey = route.query.toString();
  useEffect(() => {
    setQuery(route.query.get('q') ?? '');
    setFilters({
      ...EMPTY_FILTERS,
      tag: route.query.get('tag') ?? '',
      collectionId: route.query.get('collection') ?? '',
      platform: (route.query.get('platform') as Platform | null) ?? '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  const setFilter = <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  const outcome = useMemo(() => searchItems(items, collections, query, filters, sort), [items, collections, query, filters, sort]);
  const tags = useMemo(() => allTags(items), [items]);
  const suggestions = useMemo(() => getSuggestions(query, items, collections, history), [query, items, collections, history]);

  const activeFilters = Object.values(filters).filter(Boolean).length;
  const hasCriteria = query.trim() !== '' || activeFilters > 0;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    recordSearch(query);
    setFocused(false);
  }

  function applySuggestion(s: Suggestion) {
    if (s.kind === 'history') {
      setQuery(s.value);
      recordSearch(s.value);
    } else if (s.kind === 'tag') setFilter('tag', s.value);
    else if (s.kind === 'collection') setFilter('collectionId', s.value);
    else setFilter('platform', s.value as Platform);
    setFocused(false);
  }

  return (
    <div className="page">
      <h1>Universal Search</h1>

      <form role="search" onSubmit={onSubmit} className="search-form">
        <div className="search-box">
          <label htmlFor="search-input" className="visually-hidden">
            Rechercher dans ta bibliothèque
          </label>
          <input
            id="search-input"
            type="search"
            autoFocus
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 150)}
            placeholder="Ex. « la vidéo sur Java », « erreur linux », #tag…"
            aria-controls={listId}
          />
          {focused && suggestions.length > 0 && (
            <ul id={listId} className="suggestions" aria-label="Suggestions">
              {suggestions.map((s) => (
                <li key={`${s.kind}:${s.value}`}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => applySuggestion(s)}>
                    <span className="muted small">{s.kind === 'history' ? 'Récent' : ''}</span> {s.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </form>

      <p className="muted small">
        Recherche par mots-clés dans les titres, notes, tags, contextes et passages que tu as enregistrés.
      </p>

      <div className="filters" role="group" aria-label="Filtres">
        <label>
          Plateforme
          <select value={filters.platform} onChange={(e) => setFilter('platform', e.target.value as Platform | '')}>
            <option value="">Toutes</option>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Type
          <select value={filters.contentType} onChange={(e) => setFilter('contentType', e.target.value as ContentType | '')}>
            <option value="">Tous</option>
            {CONTENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {CONTENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Collection
          <select value={filters.collectionId} onChange={(e) => setFilter('collectionId', e.target.value)}>
            <option value="">Toutes</option>
            <option value="none">Sans collection</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tag
          <select value={filters.tag} onChange={(e) => setFilter('tag', e.target.value)}>
            <option value="">Tous</option>
            {filters.tag && !tags.includes(filters.tag) && <option value={filters.tag}>{filters.tag}</option>}
            {tags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        </label>
        <label>
          Du
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} />
        </label>
        <label>
          Au
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} />
        </label>
        <label>
          Lien original
          <select value={filters.linkStatus} onChange={(e) => setFilter('linkStatus', e.target.value as SearchFilters['linkStatus'])}>
            <option value="">Peu importe</option>
            <option value="unavailable">Marqué indisponible</option>
          </select>
        </label>
        <label>
          Tri
          <select value={sort} onChange={(e) => setSort(e.target.value as SortMode)}>
            <option value="relevance">Pertinence</option>
            <option value="date">Date d’enregistrement</option>
          </select>
        </label>
        {activeFilters > 0 && (
          <button type="button" className="link-button" onClick={() => setFilters(EMPTY_FILTERS)}>
            Effacer les filtres
          </button>
        )}
      </div>

      {history.length > 0 && !query && settings.saveSearchHistory && (
        <section aria-labelledby="hist-title" className="history">
          <div className="section-head">
            <h2 id="hist-title" className="small-title">
              Recherches récentes
            </h2>
            <button type="button" className="link-button" onClick={clearHistory}>
              Effacer l’historique
            </button>
          </div>
          <ul className="chips">
            {history.slice(0, 8).map((h) => (
              <li key={h.query}>
                <button type="button" className="chip" onClick={() => setQuery(h.query)}>
                  {h.query}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p aria-live="polite" className="muted">
        {items.length === 0
          ? 'Ta bibliothèque est vide : il n’y a encore rien à chercher.'
          : plural(outcome.results.length, 'résultat', 'résultats')}
      </p>

      {outcome.partial && (
        <div className="notice" role="status">
          Aucun contenu ne contient tous ces mots. Voici ceux qui en contiennent une partie.
        </div>
      )}

      {items.length > 0 && outcome.results.length === 0 && hasCriteria && (
        <p className="muted">
          Rien ne correspond. Essaie moins de mots, ou retire un filtre. ThreadLens cherche dans ce que tu as enregistré : si le titre du contenu ne
          contient pas le mot, ajoute-le dans tes notes ou tes tags.
        </p>
      )}

      <div className="items items-list">
        {outcome.results.map(({ item, matched }) => (
          <ItemCard key={item.id} item={item} mode="list" matched={query.trim() ? matched : undefined} onOpen={() => recordSearch(query)} showMove={false} />
        ))}
      </div>
    </div>
  );
}
