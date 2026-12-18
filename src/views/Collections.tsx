import { useMemo, useState, type FormEvent } from 'react';
import { ItemCard } from '../components/ItemCard';
import { PLATFORM_LABELS } from '../models';
import { formatDate, plural } from '../format';
import { fold } from '../services/search';
import { useLibrary } from '../store';

export function Collections({ selectedId, navigate }: { selectedId?: string; navigate: (to: string) => void }) {
  const { collections, items, addCollection } = useLibrary();
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  if (selectedId) {
    return <CollectionDetail id={selectedId} navigate={navigate} />;
  }

  function onCreate(e: FormEvent) {
    e.preventDefault();
    const result = addCollection(name);
    if (result.ok) {
      setName('');
      setError('');
    } else setError(result.error);
  }

  const sorted = [...collections].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'fr'));
  const unsorted = items.filter((i) => !i.collectionId).length;

  return (
    <div className="page">
      <h1>Collections</h1>

      <form onSubmit={onCreate} className="inline-form" noValidate>
        <label htmlFor="new-collection" className="visually-hidden">
          Nom de la nouvelle collection
        </label>
        <input
          id="new-collection"
          type="text"
          value={name}
          maxLength={60}
          placeholder="Nouvelle collection (ex. À lire plus tard)"
          onChange={(e) => setName(e.target.value)}
          aria-invalid={Boolean(error)}
        />
        <button type="submit" className="button primary">
          Créer
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {collections.length === 0 ? (
        <section className="empty">
          <h2>Aucune collection</h2>
          <p>Les collections regroupent tes contenus par thème. Elles sont facultatives : un contenu peut rester sans collection.</p>
        </section>
      ) : (
        <ul className="collection-grid">
          {sorted.map((c) => {
            const inside = items.filter((i) => i.collectionId === c.id);
            return (
              <li key={c.id} className="collection-card">
                <h2>
                  <a href={`#/collections/${encodeURIComponent(c.id)}`}>
                    {c.favorite ? '★ ' : ''}
                    {c.name}
                  </a>
                </h2>
                <p className="muted">{plural(inside.length, 'contenu', 'contenus')}</p>
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted small">Sans collection : {plural(unsorted, 'contenu', 'contenus')}. Retrouve-les dans My Library.</p>
    </div>
  );
}

function CollectionDetail({ id, navigate }: { id: string; navigate: (to: string) => void }) {
  const { collections, items, renameCollection, toggleFavorite, deleteCollection, settings } = useLibrary();
  const collection = collections.find((c) => c.id === id);
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  const inside = useMemo(() => items.filter((i) => i.collectionId === id), [items, id]);

  const stats = useMemo(() => {
    const platforms = new Map<string, number>();
    for (const i of inside) platforms.set(PLATFORM_LABELS[i.platform], (platforms.get(PLATFORM_LABELS[i.platform]) ?? 0) + 1);
    const last = inside.reduce((max, i) => Math.max(max, i.savedAt), 0);
    return { platforms: [...platforms.entries()].sort((a, b) => b[1] - a[1]), last };
  }, [inside]);

  const shown = useMemo(() => {
    const needle = fold(filter.trim());
    if (!needle) return [...inside].sort((a, b) => b.savedAt - a.savedAt);
    return inside
      .filter((i) => fold([i.title, i.notes, i.saveContext, i.tags.join(' ')].join(' ')).includes(needle))
      .sort((a, b) => b.savedAt - a.savedAt);
  }, [inside, filter]);

  if (!collection) {
    return (
      <div className="page">
        <p>Cette collection n’existe pas ou a été supprimée.</p>
        <a href="#/collections">← Toutes les collections</a>
      </div>
    );
  }

  function onRename(e: FormEvent) {
    e.preventDefault();
    const result = renameCollection(id, draft);
    if (result.ok) {
      setEditing(false);
      setError('');
    } else setError(result.error);
  }

  function onDelete() {
    const message =
      inside.length > 0
        ? `Supprimer la collection « ${collection!.name} » ? Ses ${inside.length} contenus sont conservés, simplement sans collection.`
        : `Supprimer la collection « ${collection!.name} » ?`;
    if (window.confirm(message)) {
      deleteCollection(id);
      navigate('/collections');
    }
  }

  return (
    <div className="page">
      <a href="#/collections">← Toutes les collections</a>
      {editing ? (
        <form onSubmit={onRename} className="inline-form" noValidate>
          <label htmlFor="rename" className="visually-hidden">
            Nouveau nom
          </label>
          <input id="rename" type="text" value={draft} maxLength={60} autoFocus onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="button primary">
            Renommer
          </button>
          <button type="button" className="button" onClick={() => { setEditing(false); setError(''); }}>
            Annuler
          </button>
        </form>
      ) : (
        <div className="page-head">
          <h1>{collection.name}</h1>
          <div className="row-buttons">
            <button type="button" className="button" aria-pressed={collection.favorite} onClick={() => toggleFavorite(id)}>
              {collection.favorite ? '★ Favorite' : '☆ Mettre en favori'}
            </button>
            <button
              type="button"
              className="button"
              onClick={() => {
                setDraft(collection.name);
                setEditing(true);
              }}
            >
              Renommer
            </button>
            <button type="button" className="button danger" onClick={onDelete}>
              Supprimer
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <p className="muted">
        {plural(inside.length, 'contenu', 'contenus')}
        {stats.last > 0 && ` · dernier ajout le ${formatDate(stats.last)}`}
        {stats.platforms.length > 0 && ` · ${stats.platforms.map(([p, n]) => `${p} ${n}`).join(', ')}`}
      </p>

      {inside.length > 0 && (
        <div className="field">
          <label htmlFor="coll-search">Rechercher dans cette collection</label>
          <input id="coll-search" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Titre, note, tag…" />
        </div>
      )}

      {inside.length === 0 ? (
        <p className="muted">Cette collection est vide. Choisis-la lors de l’ajout d’un lien, ou déplace un contenu depuis My Library.</p>
      ) : shown.length === 0 ? (
        <p className="muted">Aucun contenu de cette collection ne correspond.</p>
      ) : (
        <div className={`items items-${settings.viewMode === 'compact' ? 'compact' : 'list'}`}>
          {shown.map((item) => (
            <ItemCard key={item.id} item={item} mode={settings.viewMode === 'compact' ? 'compact' : 'list'} />
          ))}
        </div>
      )}
    </div>
  );
}
