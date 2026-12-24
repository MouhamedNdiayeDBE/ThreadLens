import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { CONTENT_TYPE_LABELS, PLATFORM_LABELS } from '../models';
import { formatDate, plural } from '../format';
import { fold } from '../services/search';
import { useLibrary } from '../store';

const PLATFORM_ASSETS: Record<string, string> = {
  reddit: '/assets/platform-reddit.svg',
  discord: '/assets/platform-discord.svg',
  youtube: '/assets/platform-youtube.svg',
  x: '/assets/platform-x.svg',
  facebook: '/assets/platform-facebook.svg',
  instagram: '/assets/platform-instagram.svg',
  tiktok: '/assets/platform-tiktok.svg',
  snapchat: '/assets/platform-snapchat.svg',
  web: '/assets/platform-web.svg',
};

export function MobileLibrary({ navigate, onAdd }: { navigate: (to: string) => void; onAdd: () => void }) {
  const { items, collections } = useLibrary();
  const [query, setQuery] = useState('');
  const [collectionId, setCollectionId] = useState('all');

  const shown = useMemo(() => {
    const needle = fold(query.trim());
    return [...items]
      .filter((item) => collectionId === 'all' || (collectionId === 'none' ? !item.collectionId : item.collectionId === collectionId))
      .filter((item) => !needle || fold([
        item.title,
        item.description,
        item.notes,
        item.saveContext,
        item.tags.join(' '),
        item.sourceMetadata?.description ?? '',
        PLATFORM_LABELS[item.platform],
        CONTENT_TYPE_LABELS[item.contentType],
      ].join(' ')).includes(needle))
      .sort((a, b) => b.savedAt - a.savedAt);
  }, [items, collectionId, query]);

  return (
    <div className="mobile-library-page">
      <div className="mobile-library-intro">
        <div>
          <p className="mobile-eyebrow">TA MÉMOIRE DU WEB</p>
          <h1>Bibliothèque</h1>
          <p>{plural(items.length, 'contenu conservé', 'contenus conservés')}</p>
        </div>
        <span className="mobile-library-count"><Icon name="bookmark" size={17} /> {items.length}</span>
      </div>

      <label className="mobile-search" htmlFor="mobile-library-search">
        <Icon name="search" size={18} />
        <input
          id="mobile-library-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Rechercher un lien, une note, un tag…"
          autoComplete="off"
        />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Effacer la recherche"><Icon name="x" size={16} /></button>}
      </label>

      {collections.length > 0 && (
        <div className="mobile-collection-filter">
          <label htmlFor="mobile-collection-select"><Icon name="folder" size={15} /> Collection</label>
          <select id="mobile-collection-select" value={collectionId} onChange={(event) => setCollectionId(event.target.value)}>
            <option value="all">Toutes les collections</option>
            <option value="none">Sans collection</option>
            {collections.map((collection) => <option value={collection.id} key={collection.id}>{collection.name}</option>)}
          </select>
        </div>
      )}

      <div className="mobile-results-heading">
        <strong>{query || collectionId !== 'all' ? 'Résultats' : 'Récemment enregistrés'}</strong>
        <span>{shown.length}</span>
      </div>

      {shown.length > 0 ? (
        <div className="mobile-item-list">
          {shown.map((item) => (
            <button type="button" className="mobile-item-card" key={item.id} onClick={() => navigate('/item/' + encodeURIComponent(item.id))}>
              <span className="mobile-item-platform">
                <img src={PLATFORM_ASSETS[item.platform] || PLATFORM_ASSETS.web} alt="" aria-hidden="true" />
              </span>
              <span className="mobile-item-content">
                <span className="mobile-item-meta">{PLATFORM_LABELS[item.platform]} <span>·</span> {formatDate(item.savedAt)}</span>
                <strong>{item.title || 'Contenu sans titre'}</strong>
                {(item.notes || item.saveContext || item.sourceMetadata?.description || item.description) && (
                  <span className="mobile-item-note">{item.notes || item.saveContext || item.sourceMetadata?.description || item.description}</span>
                )}
                <span className="mobile-item-bottom">
                  {item.collectionId && <span><Icon name="folder" size={12} /> {collections.find((c) => c.id === item.collectionId)?.name ?? 'Collection'}</span>}
                  {item.tags.slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}
                </span>
              </span>
              <Icon name="chevron-right" size={17} />
            </button>
          ))}
        </div>
      ) : (
        <section className="mobile-empty-state">
          <span><Icon name="bookmark" size={25} /></span>
          <h2>{items.length === 0 ? 'Rien à retrouver pour le moment' : 'Aucun résultat'}</h2>
          <p>{items.length === 0 ? 'Garde un article, une vidéo ou une discussion pour ne plus la perdre.' : 'Essaie un autre mot ou enlève le filtre de collection.'}</p>
          {items.length === 0 && <button type="button" className="button primary" onClick={onAdd}><Icon name="plus" size={16} /> Enregistrer mon premier lien</button>}
        </section>
      )}
    </div>
  );
}
