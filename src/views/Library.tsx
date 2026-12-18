import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ItemFormModal } from '../components/ItemFormModal';
import { Icon } from '../components/Icon';
import { CONTENT_TYPE_LABELS, PLATFORM_LABELS, type Platform, type Relation, type SavedItem } from '../models';
import { formatDate, formatDay, plural } from '../format';
import { fold } from '../services/search';
import { safeHref } from '../services/url';
import { useLibrary } from '../store';

type LibraryView = 'gallery' | 'journal' | 'panel';

function redditDetails(url: string): { community?: string; threadId?: string } {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const communityIndex = parts.indexOf('r');
    const commentsIndex = parts.indexOf('comments');
    return {
      community: communityIndex >= 0 && parts[communityIndex + 1] ? `r/${parts[communityIndex + 1]}` : undefined,
      threadId: commentsIndex >= 0 && parts[commentsIndex + 1] ? parts[commentsIndex + 1] : undefined,
    };
  } catch {
    return {};
  }
}

const PLATFORM_ASSETS: Record<Platform, string> = {
  reddit: '/assets/platform-reddit.svg',
  youtube: '/assets/platform-youtube.svg',
  tiktok: '/assets/platform-tiktok.svg',
  web: '/assets/platform-web.svg',
  x: '/assets/platform-x.svg',
  instagram: '/assets/platform-instagram.svg',
  discord: '/assets/platform-discord.svg',
  facebook: '/assets/platform-facebook.svg',
  snapchat: '/assets/platform-snapchat.svg',
};

function PlatformGlyph({ platform }: { platform: Platform }) {
  return <img className={`platform-glyph platform-glyph-${platform}`} src={PLATFORM_ASSETS[platform]} alt="" aria-hidden="true" />;
}

function PlatformMark({ platform, large = false }: { platform: Platform; large?: boolean }) {
  return (
    <span className={`platform-mark${large ? ' platform-mark-large' : ''}`} data-platform={platform} role="img" aria-label={PLATFORM_LABELS[platform]} title={PLATFORM_LABELS[platform]}>
      <PlatformGlyph platform={platform} />
    </span>
  );
}

function EntryRow({ item, selected, onSelect }: { item: SavedItem; selected: boolean; onSelect: () => void }) {
  const reddit = item.platform === 'reddit' ? redditDetails(item.url) : {};
  const subtitle = reddit.community
    ? `${reddit.community}${reddit.threadId ? ` · ${reddit.threadId}` : ''}`
    : item.platform === 'youtube' && item.highlights[0]?.timestamp
      ? `YouTube · ${item.highlights[0].timestamp}`
      : `${PLATFORM_LABELS[item.platform]} · ${formatDate(item.savedAt)}`;

  return (
    <button type="button" className={`library-entry${selected ? ' is-selected' : ''}`} onClick={onSelect} aria-pressed={selected}>
      <PlatformMark platform={item.platform} />
      <span className="library-entry-copy">
        <strong>{item.title || 'Sans titre'}</strong>
        <small>{subtitle}</small>
      </span>
      <span className="library-entry-status" aria-hidden="true"><Icon name="bookmark" size={14} /></span>
    </button>
  );
}

interface RelatedEntry {
  relation: Relation;
  item: SavedItem;
}

function DetailPanel({
  item,
  collectionName,
  related,
  candidates,
  onEdit,
  onDelete,
  onAddRelation,
  onDeleteRelation,
  onOpenRelated,
}: {
  item: SavedItem;
  collectionName?: string;
  related: RelatedEntry[];
  candidates: SavedItem[];
  onEdit: () => void;
  onDelete: () => void;
  onAddRelation: (targetId: string, explanation: string) => { ok: true } | { ok: false; error: string };
  onDeleteRelation: (id: string) => void;
  onOpenRelated: (id: string) => void;
}) {
  const [showRelationForm, setShowRelationForm] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [explanation, setExplanation] = useState('');
  const [relationError, setRelationError] = useState('');
  const reddit = item.platform === 'reddit' ? redditDetails(item.url) : {};
  const heroText = item.highlights[0]?.text || item.sourceMetadata?.description || item.description || item.notes || 'Un contenu que tu souhaites retrouver.';
  const metadata: Array<{ label: string; value: string; icon: 'globe' | 'bookmark' | 'folder' | 'hash' | 'calendar' | 'user' | 'external' }> = [
    { label: 'Plateforme', value: PLATFORM_LABELS[item.platform], icon: 'globe' },
    { label: 'Type de contenu', value: CONTENT_TYPE_LABELS[item.contentType], icon: 'bookmark' },
  ];
  if (reddit.community) metadata.push({ label: 'Communauté', value: `${reddit.community} (déduite du lien)`, icon: 'hash' });
  if (reddit.threadId) metadata.push({ label: 'Identifiant du fil', value: `${reddit.threadId} (déduit du lien)`, icon: 'hash' });
  if (item.sourceMetadata?.siteName) metadata.push({ label: 'Site source', value: item.sourceMetadata.siteName, icon: 'globe' });
  if (item.sourceMetadata?.author) metadata.push({ label: 'Auteur', value: item.sourceMetadata.author, icon: 'user' });
  if (item.sourceMetadata?.publishedAt) metadata.push({ label: 'Publié le', value: item.sourceMetadata.publishedAt, icon: 'calendar' });
  if (item.sourceMetadata?.canonicalUrl && item.sourceMetadata.canonicalUrl !== item.url) metadata.push({ label: 'URL canonique', value: item.sourceMetadata.canonicalUrl, icon: 'external' });
  metadata.push({
    label: 'Origine du titre',
    value: item.titleSource === 'manual'
      ? 'Saisi par toi'
      : item.titleSource === 'extracted'
        ? (item.platform === 'reddit' ? 'Extrait de Reddit (oEmbed)' : 'Extrait de la page')
        : item.platform === 'reddit' ? 'Slug de l’URL · à confirmer' : 'Déduit du lien',
    icon: 'bookmark',
  });
  if (collectionName) metadata.push({ label: 'Collection', value: collectionName, icon: 'folder' });
  if (item.discoveredAt) metadata.push({ label: 'Découvert le', value: `${formatDay(item.discoveredAt)} (saisi par toi)`, icon: 'calendar' });
  metadata.push({ label: 'Enregistré le', value: formatDate(item.savedAt), icon: 'calendar' });

  function submitRelation(event: FormEvent) {
    event.preventDefault();
    const result = onAddRelation(targetId, explanation);
    if (result.ok) {
      setShowRelationForm(false);
      setTargetId('');
      setExplanation('');
      setRelationError('');
    } else {
      setRelationError(result.error);
    }
  }

  return (
    <article className="library-detail-card">
      <header className="library-detail-hero" data-platform={item.platform}>
        <PlatformMark platform={item.platform} large />
        <div className="library-detail-hero-copy">
          <div className="library-detail-kicker">{PLATFORM_LABELS[item.platform]} · {CONTENT_TYPE_LABELS[item.contentType]}</div>
          <p className="library-detail-quote">« {heroText} »</p>
        </div>
        <a className="library-hero-open" href={safeHref(item.url)} target="_blank" rel="noopener noreferrer nofollow" aria-label="Ouvrir le lien original">
          <Icon name="external" size={16} />
        </a>
      </header>

      <div className="library-detail-body">
        <div className="library-detail-title-row">
          <div>
            <h2>{item.title || 'Contenu sans titre'}</h2>
          </div>
          {item.linkStatus === 'unavailable' && <span className="link-state unavailable">Original indisponible</span>}
        </div>

        {item.sourceMetadata?.description && item.sourceMetadata.description !== heroText && <p className="library-context-note">{item.sourceMetadata.description}</p>}
        {item.sourceMetadata?.image && <figure className="library-source-image"><img src={item.sourceMetadata.image} alt="Aperçu public du contenu" loading="lazy" referrerPolicy="no-referrer" /><figcaption>Image de prévisualisation publique</figcaption></figure>}
        {item.description && item.description !== heroText && <p className="library-context-note">{item.description}</p>}
        {item.saveContext && <p className="library-context-note">{item.saveContext}</p>}
        {item.notes && item.notes !== item.saveContext && <div className="detail-memory-note detail-personal-note"><span>Ta note personnelle</span><p>{item.notes}</p></div>}

        <dl className="library-metadata">
          {metadata.map(({ label, value, icon }) => (
            <div key={label}>
              <dt><Icon name={icon} size={14} /><span>{label}</span></dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        {item.tags.length > 0 && (
          <div className="library-detail-tags" aria-label="Tags">
            {item.tags.map((tag) => <span key={tag}>#{tag}</span>)}
          </div>
        )}

        {item.highlights.length > 1 && (
          <section className="detail-highlights" aria-label="Passages importants">
            <h3>Passages à retenir</h3>
            {item.highlights.map((highlight) => (
              <div className="detail-highlight" key={highlight.id}>
                {highlight.timestamp && <time>{highlight.timestamp}</time>}
                <p>{highlight.text}</p>
              </div>
            ))}
          </section>
        )}

        <div className="library-detail-actions">
          <a className="button primary" href={safeHref(item.url)} target="_blank" rel="noopener noreferrer nofollow">
            Ouvrir le lien <Icon name="external" size={15} />
          </a>
          <button type="button" className="button" onClick={onEdit}>Modifier</button>
          <button type="button" className="library-delete-action" onClick={onDelete}><Icon name="trash" size={15} /> Supprimer</button>
        </div>

        <details className="detail-related" aria-label="Contenus associés">
          <summary>Contenus associés <span>{related.length}</span></summary>
          <div className="detail-section-heading">
            <div><p>Relie les ressources qui parlent du même sujet.</p></div>
            {candidates.length > 0 && (
              <button type="button" className="subtle-action" onClick={() => setShowRelationForm((value) => !value)}>
                <Icon name="plus" size={15} /> {showRelationForm ? 'Fermer' : 'Associer'}
              </button>
            )}
          </div>
          {related.length > 0 ? (
            <div className="related-list">
              {related.map(({ relation, item: relatedItem }) => (
                <div className="related-item" key={relation.id}>
                  <button type="button" className="related-open" onClick={() => onOpenRelated(relatedItem.id)}>
                    <PlatformMark platform={relatedItem.platform} />
                    <span><strong>{relatedItem.title}</strong>{relation.explanation && <small>{relation.explanation}</small>}</span>
                  </button>
                  <button type="button" className="related-remove" onClick={() => onDeleteRelation(relation.id)} aria-label={`Supprimer le lien avec ${relatedItem.title}`}>×</button>
                </div>
              ))}
            </div>
          ) : <p className="related-empty">Aucun contenu associé pour le moment.</p>}
          {showRelationForm && (
            <form className="relation-inline-form" onSubmit={submitRelation}>
              <label htmlFor="relation-target">Choisir un contenu</label>
              <select id="relation-target" value={targetId} onChange={(event) => setTargetId(event.target.value)} required>
                <option value="">Sélectionner dans ta bibliothèque…</option>
                {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.title}</option>)}
              </select>
              <label htmlFor="relation-reason">Pourquoi sont-ils liés ?</label>
              <input id="relation-reason" value={explanation} onChange={(event) => setExplanation(event.target.value)} placeholder="Ex. approfondit la même idée" maxLength={1000} />
              {relationError && <p className="error" role="alert">{relationError}</p>}
              <button className="button primary small" type="submit" disabled={!targetId}>Créer le lien</button>
            </form>
          )}
        </details>
        <p className="source-hint">
          {item.sourceMetadata ? `Métadonnées publiques récupérées via ${item.sourceMetadata.source === 'oembed' ? 'oEmbed' : item.sourceMetadata.source === 'open-graph+oembed' ? 'Open Graph + oEmbed' : 'Open Graph / HTML'}.` : 'Aucune métadonnée distante conservée pour ce lien : les éléments affichés sont locaux ou saisis.'}
        </p>
      </div>
    </article>
  );
}


function EmptyLibraryPreview({ onAdd }: { onAdd: () => void }) {
  return (
    <>
      <section className="library-list-column library-empty-column" aria-label="Bibliothèque vide">
        <div className="library-empty-state">
          <span className="library-empty-icon"><Icon name="bookmark" size={25} /></span>
          <h2>Ta bibliothèque est vide</h2>
          <p>Les liens que tu enregistres apparaîtront ici. Tu peux coller une adresse ou partager un lien depuis une autre application Android.</p>
          <button type="button" className="button primary" onClick={onAdd}><Icon name="plus" size={15} /> Ajouter un lien</button>
        </div>
      </section>
      <section className="library-detail-column library-empty-detail" aria-label="Fiche de contenu">
        <article className="library-detail-card empty-detail-card">
          <div className="empty-detail-inner">
            <span className="library-empty-icon"><Icon name="file-text" size={24} /></span>
            <h2>Fiche de contenu</h2>
            <p>Choisis un lien enregistré pour consulter ses métadonnées, ajouter tes notes et organiser tes tags.</p>
          </div>
        </article>
      </section>
    </>
  );
}

export function Library({ onAdd, navigate }: { onAdd: () => void; navigate: (to: string) => void }) {
  const { items, collections, relations, deleteItem, addRelation, deleteRelation, recordSearch } = useLibrary();
  const [view, setView] = useState<LibraryView>('gallery');
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);
  const [editing, setEditing] = useState<SavedItem | null>(null);
  const [query, setQuery] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('all');

  const shown = useMemo(() => {
    const needle = fold(query.trim());
    return [...items]
      .filter((item) => collectionFilter === 'all' || (collectionFilter === 'none' ? item.collectionId === null : item.collectionId === collectionFilter))
      .filter((item) => {
        if (!needle) return true;
        const collectionName = collections.find((collection) => collection.id === item.collectionId)?.name ?? '';
        const searchable = [
          item.title,
          item.description,
          item.sourceMetadata?.description ?? '',
          item.sourceMetadata?.author ?? '',
          item.sourceMetadata?.siteName ?? '',
          item.notes,
          item.saveContext,
          item.url,
          item.tags.join(' '),
          collectionName,
          PLATFORM_LABELS[item.platform],
          CONTENT_TYPE_LABELS[item.contentType],
          ...item.highlights.map((highlight) => highlight.text),
        ].join(' ');
        return fold(searchable).includes(needle);
      })
      .sort((a, b) => b.savedAt - a.savedAt);
  }, [items, collections, query, collectionFilter]);

  useEffect(() => {
    if (shown.length > 0 && !shown.some((item) => item.id === selectedId)) setSelectedId(shown[0].id);
    if (shown.length === 0 && selectedId && !items.some((item) => item.id === selectedId)) setSelectedId(null);
  }, [items, shown, selectedId]);

  const selected = shown.find((item) => item.id === selectedId) ?? shown[0] ?? null;
  const selectedCollection = selected ? collections.find((collection) => collection.id === selected.collectionId) : undefined;
  const related: RelatedEntry[] = selected
    ? relations
        .filter((relation) => relation.fromId === selected.id || relation.toId === selected.id)
        .map((relation) => ({ relation, item: items.find((item) => item.id === (relation.fromId === selected.id ? relation.toId : relation.fromId))! }))
        .filter((entry) => Boolean(entry.item))
    : [];
  const relatedIds = new Set(related.map((entry) => entry.item.id));
  const candidates = selected ? items.filter((item) => item.id !== selected.id && !relatedIds.has(item.id)) : [];

  function removeSelected() {
    if (!selected) return;
    if (window.confirm(`Supprimer « ${selected.title} » de ta bibliothèque ? Cette action est définitive.`)) {
      void deleteItem(selected.id);
      setSelectedId(shown.find((item) => item.id !== selected.id)?.id ?? null);
    }
  }

  function onSearchChange(value: string) {
    setQuery(value);
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && query.trim().length > 0) recordSearch(query.trim());
  }

  const showVisualPreview = items.length === 0 && view === 'gallery' && !query.trim() && collectionFilter === 'all';

  return (
    <div className="library-page">
      <header className="library-topbar">
        <div className="library-title-row">
          <div>
            <h1>My Library</h1>
          </div>
        </div>

        <div className="library-toolbar-row">
          <label className="library-search" htmlFor="global-search">
            <Icon name="search" size={18} />
            <input
              id="global-search"
              type="search"
              value={query}
              onChange={(event) => onSearchChange(event.target.value)}
              onKeyDown={onSearchKeyDown}
              placeholder="Rechercher dans ta bibliothèque…"
              autoComplete="off"
            />
            <kbd>/</kbd>
          </label>
          <div className="library-toolbar-actions">
            <label className="collection-filter-wrap">
              <span className="visually-hidden">Filtrer par collection</span>
              <Icon name="folder" size={15} />
              <select value={collectionFilter} onChange={(event) => setCollectionFilter(event.target.value)} aria-label="Filtrer par collection">
                <option value="all">Collections</option>
                <option value="none">Sans collection</option>
                {collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
              </select>
            </label>
            <button type="button" className="button library-manage-collections" onClick={() => navigate('/collections')} title="Gérer les collections" aria-label="Gérer les collections">
              <Icon name="folder-plus" size={17} />
            </button>
            <button type="button" className="button primary library-add-button" onClick={onAdd} aria-label="Ajouter un lien" title="Ajouter un lien">
              <Icon name="plus" size={17} />
              <span>Ajouter</span>
            </button>
          </div>
        </div>

        <div className="library-tabs-row">
          <div className="library-view-tabs" role="tablist" aria-label="Mode d’affichage">
            <button type="button" role="tab" aria-selected={view === 'gallery'} onClick={() => setView('gallery')}>Galerie</button>
            <button type="button" role="tab" aria-selected={view === 'journal'} onClick={() => setView('journal')}>Journal</button>
            <button type="button" role="tab" aria-selected={view === 'panel'} onClick={() => setView('panel')}>Panneau</button>
          </div>
          <span className="library-count">{plural(shown.length, 'contenu', 'contenus')}</span>
        </div>
      </header>

      <div className={`library-workspace library-workspace-${view}`}>
        {showVisualPreview ? <EmptyLibraryPreview onAdd={onAdd} /> : <>
        <section className="library-list-column" aria-label="Contenus sauvegardés">
          {view !== 'journal' ? (
            <>
              <div className="library-entry-list">
                {shown.length === 0 ? (
                  <div className="library-list-empty">
                    <span className="library-empty-icon"><Icon name="bookmark" size={21} /></span>
                    <strong>{items.length === 0 ? 'Ta bibliothèque est vide' : 'Aucun résultat'}</strong>
                    <p>{items.length === 0 ? 'Commence par garder un lien que tu aimerais retrouver.' : 'Essaie un autre mot-clé ou une autre collection.'}</p>
                    {items.length === 0 && <button type="button" className="button primary" onClick={onAdd}>Ajouter mon premier lien</button>}
                  </div>
                ) : shown.map((item) => (
                  <EntryRow key={item.id} item={item} selected={selected?.id === item.id} onSelect={() => setSelectedId(item.id)} />
                ))}
              </div>
            </>
          ) : (
            <div className="library-journal">
              {shown.length === 0 ? <p className="muted">Ton journal commencera avec ton prochain lien sauvegardé.</p> : shown.map((item) => (
                <button type="button" key={item.id} className="library-journal-entry" onClick={() => { setSelectedId(item.id); setView('panel'); }}>
                  <time>{formatDate(item.savedAt)}</time>
                  <strong>{item.title}</strong>
                  <small>{PLATFORM_LABELS[item.platform]} · {CONTENT_TYPE_LABELS[item.contentType]}</small>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="library-detail-column" aria-label="Détail du contenu sélectionné">
          {selected ? (
            <DetailPanel
              key={selected.id}
              item={selected}
              collectionName={selectedCollection?.name}
              related={related}
              candidates={candidates}
              onEdit={() => setEditing(selected)}
              onDelete={removeSelected}
              onAddRelation={(targetId, explanation) => addRelation(selected.id, targetId, explanation)}
              onDeleteRelation={deleteRelation}
              onOpenRelated={(id) => { setQuery(''); setCollectionFilter('all'); setSelectedId(id); }}
            />
          ) : (
            <div className="library-detail-empty">
              <div className="empty-orbit"><TelescopeMini /></div>
              <span>BIBLIOTHÈQUE PERSONNELLE</span>
              <h2>{items.length === 0 ? 'Une bonne trouvaille mérite d’être retrouvée.' : view === 'panel' ? 'Ta mémoire est prête.' : 'Explore ta bibliothèque.'}</h2>
              <p>{items.length === 0 ? 'Enregistre un lien, garde la raison pour laquelle il compte et retrouve-le quand tu en as besoin.' : 'Choisis un contenu dans ta liste pour retrouver son contexte et tes notes.'}</p>
              {items.length === 0 && <button type="button" className="button primary" onClick={onAdd}><Icon name="plus" size={16} /> Ajouter un lien</button>}
            </div>
          )}
        </section>
        </>}
      </div>
      {editing && <ItemFormModal item={editing} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />}
    </div>
  );
}

function TelescopeMini() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="m13 27 17-18 7 7-18 17z" fill="currentColor" />
      <path d="m18 31 4 4-7 9M23 29l3 5 2 10M28 24l7 4 7 9" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
