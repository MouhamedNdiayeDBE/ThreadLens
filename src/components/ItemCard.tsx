import { formatDate } from '../format';
import { useLibrary } from '../store';
import type { SavedItem, ViewMode } from '../models';
import { searchLink } from '../router';
import { safeHref } from '../services/url';
import { PlatformBadge, PlatformIcon, TypeBadge } from './Badges';
import { Icon } from './Icon';

interface ItemCardProps {
  item: SavedItem;
  mode: ViewMode;
  /** Où la recherche a trouvé le contenu (affiché dans les résultats de recherche). */
  matched?: string[];
  onOpen?: () => void;
  showMove?: boolean;
}

export function ItemCard({ item, mode, matched, onOpen, showMove = true }: ItemCardProps) {
  const { collections, patchItem } = useLibrary();
  const collection = collections.find((c) => c.id === item.collectionId);
  const unavailable = item.linkStatus === 'unavailable';

  return (
    <article className={`item item-${mode}`} data-testid="item-card">
      <PlatformIcon platform={item.platform} />
      <div className="item-body">
        <div className="item-main">
          <h3 className="item-title">
            <a href={`#/item/${encodeURIComponent(item.id)}`} onClick={onOpen}>
              {item.title}
            </a>
          </h3>
          <div className="item-meta">
            <PlatformBadge platform={item.platform} />
            <TypeBadge type={item.contentType} />
            {unavailable && <span className="badge warn">Original indisponible</span>}
            <span className="muted">{formatDate(item.savedAt)}</span>
            {collection && (
              <span className="muted item-collection">
                <Icon name="folder" size={13} /> {collection.name}
              </span>
            )}
          </div>
          {mode !== 'compact' && item.saveContext && <p className="item-context">{item.saveContext}</p>}
          {mode === 'cards' && item.notes && <p className="item-notes">{item.notes}</p>}
          {mode !== 'compact' && item.tags.length > 0 && (
            <ul className="chips">
              {item.tags.map((tag) => (
                <li key={tag}>
                  <a className="chip" href={searchLink({ tag })}>
                    #{tag}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {matched && matched.length > 0 && <p className="muted small">Trouvé dans : {matched.join(', ')}</p>}
        </div>
        <div className="item-actions">
          <a className="button small" href={safeHref(item.url)} target="_blank" rel="noopener noreferrer nofollow">
            Ouvrir le lien <Icon name="external" size={14} />
          </a>
          {showMove && mode !== 'compact' && (
            <label className="move">
              <span className="visually-hidden">Déplacer « {item.title} » vers une collection</span>
              <select value={item.collectionId ?? ''} onChange={(e) => void patchItem(item.id, { collectionId: e.target.value || null })}>
                <option value="">Sans collection</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>
    </article>
  );
}
