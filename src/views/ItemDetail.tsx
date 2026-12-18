import { useEffect, useState, type FormEvent } from 'react';
import { PlatformBadge, PlatformIcon, TypeBadge } from '../components/Badges';
import { ItemFormModal } from '../components/ItemFormModal';
import { formatDateTime, formatDay } from '../format';
import { searchLink } from '../router';
import { fold } from '../services/search';
import { safeHref, timestampUrl } from '../services/url';
import { useLibrary } from '../store';

export function ItemDetail({ id, navigate }: { id: string; navigate: (to: string) => void }) {
  const { items, collections, relations, markViewed, deleteItem, patchItem, addRelation, deleteRelation } = useLibrary();
  const item = items.find((i) => i.id === id);
  const exists = Boolean(item);

  const [editing, setEditing] = useState(false);
  const [relTarget, setRelTarget] = useState('');
  const [relWhy, setRelWhy] = useState('');
  const [relError, setRelError] = useState('');

  // Compte une consultation à l'ouverture de la fiche (pas à chaque modification).
  useEffect(() => {
    if (exists) markViewed(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, exists]);

  if (!item) {
    return (
      <div className="page">
        <p>Ce contenu n’existe pas ou a été supprimé.</p>
        <a href="#/library">← My Library</a>
      </div>
    );
  }

  const collection = collections.find((c) => c.id === item.collectionId);
  const related = relations
    .filter((r) => r.fromId === id || r.toId === id)
    .map((r) => ({ relation: r, other: items.find((i) => i.id === (r.fromId === id ? r.toId : r.fromId)) }))
    .filter((x): x is { relation: typeof x.relation; other: NonNullable<typeof x.other> } => Boolean(x.other));
  const relatedIds = new Set(related.map((x) => x.other.id));
  const candidates = items.filter((i) => i.id !== id && !relatedIds.has(i.id)).sort((a, b) => fold(a.title).localeCompare(fold(b.title)));
  const unavailable = item.linkStatus === 'unavailable';

  function onDelete() {
    if (window.confirm(`Supprimer « ${item!.title} » de ta bibliothèque ? Cette action est définitive.`)) {
      void deleteItem(id);
      navigate('/library');
    }
  }

  function onRelate(e: FormEvent) {
    e.preventDefault();
    if (!relTarget) {
      setRelError('Choisis un contenu à relier.');
      return;
    }
    const result = addRelation(id, relTarget, relWhy);
    if (result.ok) {
      setRelTarget('');
      setRelWhy('');
      setRelError('');
    } else setRelError(result.error);
  }

  return (
    <div className="page detail">
      <a href="#/library">← My Library</a>
      <header className="detail-head">
        <PlatformIcon platform={item.platform} />
        <h1>{item.title}</h1>
        <div className="item-meta">
          <PlatformBadge platform={item.platform} />
          <TypeBadge type={item.contentType} />
          {unavailable && <span className="badge warn">Original indisponible</span>}
        </div>
        {item.titleSource === 'derived' && (
          <p className="muted small">
            {item.platform === 'reddit'
              ? 'Titre provisoire issu du slug de l’URL, pas du texte officiel de la publication. Utilise « Modifier » pour relancer l’extraction Reddit ou saisir le titre exact.'
              : 'Titre déduit de l’adresse du lien. Le vrai titre n’était pas publiquement accessible.'}
          </p>
        )}
        {item.titleSource === 'extracted' && (
          <p className="muted small">Titre extrait des métadonnées publiques de la page.</p>
        )}
        <div className="row-buttons">
          <a className="button primary" href={safeHref(item.url)} target="_blank" rel="noopener noreferrer nofollow">
            Ouvrir le lien original ↗
          </a>
          <button type="button" className="button" onClick={() => setEditing(true)}>
            Modifier
          </button>
          <button type="button" className="button danger" onClick={onDelete}>
            Supprimer
          </button>
        </div>
        <p className="url-line">{item.url}</p>
      </header>

      {unavailable ? (
        <div className="notice warn" role="status">
          <strong>Tu as marqué l’original comme indisponible.</strong> ThreadLens ne peut pas le restaurer : seule ta copie personnelle (titre, contexte, notes,
          passages) est conservée ici.{' '}
          <button type="button" className="link-button" onClick={() => void patchItem(id, { linkStatus: 'unknown' })}>
            Remarquer comme « non vérifié »
          </button>
        </div>
      ) : (
        <p className="muted small">
          Statut du lien : non vérifié. Les métadonnées publiques peuvent avoir été lues à l’enregistrement ; cela ne garantit pas que le contenu original est toujours accessible.{' '}
          <button type="button" className="link-button" onClick={() => void patchItem(id, { linkStatus: 'unavailable' })}>
            Marquer comme indisponible
          </button>
        </p>
      )}


      {item.sourceMetadata && (
        <section aria-labelledby="source-meta-heading">
          <h2 id="source-meta-heading">Métadonnées de la page</h2>
          {item.sourceMetadata.description && <p>{item.sourceMetadata.description}</p>}
          {item.sourceMetadata.image && <img className="source-metadata-image" src={item.sourceMetadata.image} alt="Aperçu public du contenu" loading="lazy" referrerPolicy="no-referrer" />}
          <dl className="source-metadata-list">
            {item.sourceMetadata.siteName && <div><dt>Site</dt><dd>{item.sourceMetadata.siteName}</dd></div>}
            {item.sourceMetadata.author && <div><dt>Auteur</dt><dd>{item.sourceMetadata.author}</dd></div>}
            {item.sourceMetadata.publishedAt && <div><dt>Publication</dt><dd>{item.sourceMetadata.publishedAt}</dd></div>}
            {item.sourceMetadata.canonicalUrl && item.sourceMetadata.canonicalUrl !== item.url && <div><dt>URL canonique</dt><dd><a href={safeHref(item.sourceMetadata.canonicalUrl)} target="_blank" rel="noopener noreferrer nofollow">Ouvrir l’adresse canonique</a></dd></div>}
            <div><dt>Extraction</dt><dd>{item.sourceMetadata.source === 'oembed' ? 'oEmbed' : item.sourceMetadata.source === 'open-graph+oembed' ? 'Open Graph + oEmbed' : 'Open Graph / HTML'} · {formatDateTime(item.sourceMetadata.extractedAt)}</dd></div>
          </dl>
        </section>
      )}

      <section aria-labelledby="ctx">
        <h2 id="ctx">Pourquoi je l’ai gardé</h2>
        {item.saveContext ? <p>{item.saveContext}</p> : <p className="muted">Aucun contexte noté. Utilise « Modifier » pour l’ajouter.</p>}
      </section>

      {item.description && (
        <section aria-labelledby="desc">
          <h2 id="desc">Description</h2>
          <p className="pre">{item.description}</p>
        </section>
      )}

      <section aria-labelledby="notes">
        <h2 id="notes">Notes</h2>
        {item.notes ? <p className="pre">{item.notes}</p> : <p className="muted">Aucune note.</p>}
      </section>

      {item.highlights.length > 0 && (
        <section aria-labelledby="hl">
          <h2 id="hl">Passages importants</h2>
          <ul className="plain-list">
            {item.highlights.map((h) => {
              const link = h.timestamp ? timestampUrl(item.url, h.timestamp) : null;
              return (
                <li key={h.id}>
                  {h.timestamp &&
                    (link ? (
                      <a href={safeHref(link)} target="_blank" rel="noopener noreferrer nofollow" className="timestamp-link">
                        {h.timestamp}
                      </a>
                    ) : (
                      <span className="timestamp-link">{h.timestamp}</span>
                    ))}{' '}
                  {h.text}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="org">
        <h2 id="org">Organisation</h2>
        <p>
          Collection :{' '}
          {collection ? <a href={`#/collections/${encodeURIComponent(collection.id)}`}>{collection.name}</a> : <span className="muted">aucune</span>}
        </p>
        {item.tags.length > 0 ? (
          <ul className="chips">
            {item.tags.map((tag) => (
              <li key={tag}>
                <a className="chip" href={searchLink({ tag })}>
                  #{tag}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Aucun tag.</p>
        )}
      </section>

      <section aria-labelledby="rel">
        <h2 id="rel">Contenus associés</h2>
        {related.length === 0 ? (
          <p className="muted">Aucun contenu associé.</p>
        ) : (
          <ul className="relations">
            {related.map(({ relation, other }) => (
              <li key={relation.id} className="card">
                <div className="relation-pair">
                  <a href={`#/item/${encodeURIComponent(other.id)}`}>{other.title}</a>
                  <PlatformBadge platform={other.platform} />
                </div>
                {relation.explanation && <p>{relation.explanation}</p>}
                <button type="button" className="link-button" onClick={() => deleteRelation(relation.id)}>
                  Retirer l’association
                </button>
              </li>
            ))}
          </ul>
        )}
        {candidates.length > 0 && (
          <form onSubmit={onRelate} className="form" noValidate>
            <div className="row">
              <div className="field">
                <label htmlFor="rel-target">Associer à un autre contenu</label>
                <select id="rel-target" value={relTarget} onChange={(e) => setRelTarget(e.target.value)}>
                  <option value="">Choisir…</option>
                  {candidates.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="rel-explain">Pourquoi (facultatif)</label>
                <input id="rel-explain" type="text" maxLength={1000} value={relWhy} onChange={(e) => setRelWhy(e.target.value)} />
              </div>
            </div>
            {relError && (
              <p className="error" role="alert">
                {relError}
              </p>
            )}
            <div>
              <button type="submit" className="button">
                Associer
              </button>
            </div>
          </form>
        )}
      </section>

      <section aria-labelledby="hist">
        <h2 id="hist">Historique</h2>
        <ul className="plain-list muted">
          <li>Enregistré le {formatDateTime(item.savedAt)}</li>
          {item.discoveredAt && <li>Découvert le {formatDay(item.discoveredAt)}</li>}
          {item.updatedAt > item.savedAt && <li>Modifié le {formatDateTime(item.updatedAt)}</li>}
          <li>
            Consulté {item.viewCount} fois dans ThreadLens
            {item.lastViewedAt ? ` (dernière fois : ${formatDateTime(item.lastViewedAt)})` : ''}
          </li>
        </ul>
      </section>

      {editing && <ItemFormModal item={item} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
    </div>
  );
}
