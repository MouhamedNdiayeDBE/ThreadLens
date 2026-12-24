import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { deriveMetadata } from '../integrations/localUrl';
import { extractPageMetadata } from '../integrations/metadata';
import {
  CONTENT_TYPES,
  CONTENT_TYPE_LABELS,
  PLATFORMS,
  PLATFORM_LABELS,
  type ContentType,
  type Highlight,
  type Platform,
  type SavedItem,
  type SourceMetadata,
} from '../models';
import { allTags } from '../services/search';
import { findDuplicate, itemToInput, newId } from '../services/items';
import { formatTimestamp, parseTimestamp, parseUserUrl } from '../services/url';
import { useLibrary } from '../store';
import { Modal } from './Modal';
import { TagInput } from './TagInput';

interface ItemFormModalProps {
  /** Absent = ajout rapide ; présent = modification. */
  item?: SavedItem;
  /** Lien déjà saisi ailleurs (ex. depuis le tableau de bord) pour préremplir l'ajout rapide. */
  initialUrl?: string;
  onClose: () => void;
  onSaved: (item: SavedItem) => void;
}

export function ItemFormModal({ item, initialUrl = '', onClose, onSaved }: ItemFormModalProps) {
  const { items, collections, addItem, updateItem } = useLibrary();
  const editing = Boolean(item);
  const initial = item ? itemToInput(item) : null;

  const [url, setUrl] = useState(initial?.url ?? initialUrl);
  const [title, setTitle] = useState(initial?.title ?? '');
  const titleTouched = useRef(Boolean(item?.titleSource === 'manual'));
  const [sourceMetadata, setSourceMetadata] = useState<SourceMetadata | null>(initial?.sourceMetadata ?? null);
  const [metadataStatus, setMetadataStatus] = useState<'idle' | 'loading' | 'success' | 'partial' | 'unavailable'>(initial?.sourceMetadata ? 'success' : 'idle');
  const [metadataError, setMetadataError] = useState('');
  const [metadataRetry, setMetadataRetry] = useState(0);
  const lastMetadataKey = useRef('');
  const [saveContext, setSaveContext] = useState(initial?.saveContext ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []);
  const [collectionId, setCollectionId] = useState<string>(initial?.collectionId ?? '');
  const [discoveredAt, setDiscoveredAt] = useState(initial?.discoveredAt ?? '');
  const [highlights, setHighlights] = useState<Highlight[]>(initial?.highlights ?? []);
  const [platform, setPlatform] = useState<Platform | null>(initial?.platform ?? null);
  const [contentType, setContentType] = useState<ContentType | null>(initial?.contentType ?? null);
  const [showMore, setShowMore] = useState(editing);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [redditTitleRequired, setRedditTitleRequired] = useState(false);

  const check = useMemo(() => parseUserUrl(url), [url]);
  const derived = useMemo(() => (check.ok ? deriveMetadata(check.url) : null), [check]);
  const duplicate = useMemo(() => (!saving && check.ok ? findDuplicate(items, check.url, item?.id) : undefined), [check, items, item?.id, saving]);
  const knownTags = useMemo(() => allTags(items), [items]);

  const timestampErrors = highlights.map((h) => (h.timestamp && parseTimestamp(h.timestamp) === null ? 'Format attendu : 12:30 ou 1:02:03' : ''));
  const hasTimestampError = timestampErrors.some(Boolean);
  const urlError = submitted && !check.ok ? check.error : '';

  const suggestedStart =
    derived?.timestampSeconds != null && !highlights.some((h) => parseTimestamp(h.timestamp ?? '') === derived.timestampSeconds)
      ? formatTimestamp(derived.timestampSeconds)
      : null;

  const effectivePlatform = platform ?? derived?.platform ?? 'web';
  const effectiveType = contentType ?? derived?.contentType ?? 'article';

  useEffect(() => {
    if (!check.ok) {
      setMetadataStatus('idle');
      setMetadataError('');
      return;
    }
    const controller = new AbortController();
    let active = true;
    const metadataKey = `${check.url}|${effectivePlatform}`;
    if (lastMetadataKey.current !== metadataKey) {
      lastMetadataKey.current = metadataKey;
      setSourceMetadata(null);
      if (!titleTouched.current) setTitle('');
    }
    setMetadataStatus('loading');
    setMetadataError('');
    const timeout = window.setTimeout(() => {
      void extractPageMetadata(check.url, effectivePlatform, controller.signal)
        .then((metadata) => {
          if (!active) return;
          setSourceMetadata(metadata);
          setMetadataStatus(metadata.title || metadata.description || metadata.author || metadata.siteName ? 'success' : 'partial');
          if (!titleTouched.current && metadata.title) setTitle(metadata.title);
        })
        .catch((error: unknown) => {
          if (!active || (error instanceof DOMException && error.name === 'AbortError')) return;
          setMetadataStatus('unavailable');
          setMetadataError(!navigator.onLine
            ? 'Une connexion Internet est nécessaire pour extraire les métadonnées publiques. Tu peux enregistrer le lien et compléter son titre manuellement.'
            : error instanceof TypeError
              ? 'Le serveur de métadonnées est injoignable. Vérifie ta connexion Internet ; tu peux tout de même enregistrer le lien.'
              : error instanceof Error ? error.message : 'Métadonnées indisponibles pour ce lien.');
        });
    }, 500);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [check, metadataRetry, effectivePlatform]);

  const updateHighlight = (id: string, patch: Partial<Highlight>) =>
    setHighlights((list) => list.map((h) => (h.id === id ? { ...h, ...patch } : h)));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!check.ok || hasTimestampError || saving) return;
    if (effectivePlatform === 'reddit' && !title.trim() && !sourceMetadata?.title?.trim()) {
      setRedditTitleRequired(true);
      return;
    }
    setRedditTitleRequired(false);
    setSaving(true);
    setSaveError('');
    const input = {
      url: check.url,
      title: titleTouched.current ? title : '',
      sourceMetadata,
      platform: effectivePlatform,
      contentType: effectiveType,
      description,
      notes,
      saveContext,
      tags,
      collectionId: collectionId || null,
      discoveredAt: discoveredAt || null,
      highlights,
      linkStatus: item?.linkStatus ?? ('unknown' as const),
    };
    try {
      if (item) {
        await updateItem(item.id, input);
        onSaved({
          ...item,
          ...input,
          sourceMetadata: sourceMetadata ?? undefined,
          title: title.trim() || sourceMetadata?.title || (check.ok ? deriveMetadata(check.url).title : item.title),
          titleSource: titleTouched.current && title.trim() ? 'manual' : sourceMetadata?.title ? 'extracted' : 'derived',
        });
      } else {
        onSaved(await addItem(input));
      }
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Impossible d’enregistrer ce contenu.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={editing ? 'Modifier ce contenu' : 'Ajouter un lien'} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="form">
        {saveError && <p className="error" role="alert">{saveError}</p>}
        <div className="field">
          <label htmlFor="f-url">Lien *</label>
          <input
            id="f-url"
            type="text"
            inputMode="url"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="https://…"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setRedditTitleRequired(false);
              setPlatform(null);
              setContentType(null);
              titleTouched.current = false;
              setTitle('');
              setSourceMetadata(null);
            }}
            aria-invalid={Boolean(urlError)}
            aria-describedby="f-url-hint"
          />
          <p id="f-url-hint" className={urlError ? 'error' : 'muted small'} role={urlError ? 'alert' : undefined}>
            {urlError ||
              (check.ok && derived
                ? `Détecté : ${PLATFORM_LABELS[effectivePlatform]} · ${CONTENT_TYPE_LABELS[effectiveType]}`
                : 'Colle l’adresse du contenu à garder.')}
          </p>
          <p className="muted small">Dès que l’adresse est valide, ThreadLens tente automatiquement de lire ses métadonnées publiques : l’URL complète est transmise au serveur. Ta bibliothèque est sauvegardée dans l’espace ThreadLens ; une copie locale accélère son ouverture.</p>
        </div>

        {duplicate && (
          <div className="notice warn" role="status">
            <strong>Ce lien est déjà dans ta bibliothèque :</strong> « {duplicate.title} ».{' '}
            <a href={`#/item/${encodeURIComponent(duplicate.id)}`} onClick={onClose}>
              Ouvrir l’existant
            </a>
            . Tu peux quand même l’enregistrer à nouveau.
          </div>
        )}

        <div className="field">
          <label htmlFor="f-context">Pourquoi tu le gardes</label>
          <input
            id="f-context"
            type="text"
            maxLength={2000}
            placeholder="Ex. explique bien l’erreur NullPointerException"
            value={saveContext}
            onChange={(e) => setSaveContext(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="f-title">Titre</label>
          <input
            id="f-title"
            type="text"
            maxLength={300}
            placeholder={effectivePlatform === 'reddit'
              ? (derived ? `${derived.title} (titre provisoire du slug)` : 'Titre de la publication Reddit')
              : (derived ? `${derived.title} (déduit du lien)` : 'Optionnel : déduit du lien si vide')}
            value={title}
            aria-invalid={redditTitleRequired}
            onChange={(e) => { titleTouched.current = true; setTitle(e.target.value); setRedditTitleRequired(false); }}
          />
          <div className={`metadata-status metadata-status-${metadataStatus}`} role="status" aria-live="polite">
            <span className="metadata-status-dot" />
            <span>
              {metadataStatus === 'loading' && 'Lecture des métadonnées publiques…'}
              {metadataStatus === 'success' && (sourceMetadata?.title
                ? `Titre extrait${sourceMetadata?.siteName ? ` depuis ${sourceMetadata.siteName}` : ''}.`
                : effectivePlatform === 'reddit'
                  ? 'Reddit a répondu, mais le titre de la publication manque dans les métadonnées.'
                  : `Métadonnées récupérées${sourceMetadata?.siteName ? ` depuis ${sourceMetadata.siteName}` : ''}.`)}
              {metadataStatus === 'partial' && (effectivePlatform === 'reddit'
                ? 'Reddit ne fournit pas le titre pour ce lien. Saisis le titre exact avant de sauvegarder.'
                : 'Page analysée, mais peu de métadonnées sont publiées.')}
              {metadataStatus === 'unavailable' && (effectivePlatform === 'reddit'
                ? 'Impossible de récupérer le titre de cette publication Reddit. Le texte du lien reste une estimation.'
                : (metadataError || 'Les métadonnées ne sont pas accessibles ; le titre sera déduit du lien.'))}
              {metadataStatus === 'idle' && (effectivePlatform === 'reddit'
                ? 'Recherche du vrai titre de la publication Reddit via son intégration publique.'
                : (derived ? 'Le titre sera déduit du lien si la page ne fournit pas de métadonnées.' : 'Les métadonnées seront recherchées après validation du lien.'))}
            </span>
          </div>
          {redditTitleRequired && (
            <p className="error small" role="alert">
              Le titre exact n'a pas été fourni par Reddit. Vérifie le titre proposé ou saisis celui de la publication avant de sauvegarder.
            </p>
          )}
          {(sourceMetadata?.description || sourceMetadata?.image || sourceMetadata?.author || sourceMetadata?.siteName) && (
            <div className="metadata-extract-preview">
              <strong>Aperçu extrait de la page</strong>
              <div className="metadata-preview-content">
                {sourceMetadata.image && <img src={sourceMetadata.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                <div>
                  {sourceMetadata.siteName && <b>{sourceMetadata.siteName}</b>}
                  {sourceMetadata.description && <p>{sourceMetadata.description}</p>}
                  {(sourceMetadata.author || sourceMetadata.publishedAt) && (
                    <small>{[sourceMetadata.author, sourceMetadata.publishedAt].filter(Boolean).join(' · ')}</small>
                  )}
                </div>
              </div>
              <small>{sourceMetadata.source === 'oembed' ? 'Source : oEmbed public' : sourceMetadata.source === 'open-graph+oembed' ? 'Sources : Open Graph + oEmbed' : 'Source : Open Graph / HTML public'} · Les notes restent privées et séparées.</small>
            </div>
          )}
          {metadataStatus === 'unavailable' && check.ok && (
            <button type="button" className="link-button metadata-retry" onClick={() => setMetadataRetry((count) => count + 1)}>
              Réessayer l’extraction
            </button>
          )}
        </div>

        <div className="field">
          <label htmlFor="f-notes">Notes</label>
          <textarea id="f-notes" rows={3} maxLength={50000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <div className="field">
          <span className="label">Tags</span>
          <TagInput tags={tags} onChange={setTags} suggestions={knownTags} />
        </div>

        <div className="field">
          <label htmlFor="f-collection">Collection</label>
          <select id="f-collection" value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
            <option value="">Sans collection</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {!editing && (
          <button type="button" className="link-button" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
            {showMore ? 'Moins de détails' : 'Plus de détails'}
          </button>
        )}

        {showMore && (
          <>
            <div className="field">
              <label htmlFor="f-description">Description personnelle</label>
              <textarea id="f-description" rows={2} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>

            <div className="row">
              <div className="field">
                <label htmlFor="f-platform">Plateforme</label>
                <select id="f-platform" value={effectivePlatform} onChange={(e) => setPlatform(e.target.value as Platform)}>
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {PLATFORM_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="f-type">Type de contenu</label>
                <select id="f-type" value={effectiveType} onChange={(e) => setContentType(e.target.value as ContentType)}>
                  {CONTENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {CONTENT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="f-discovered">Date de découverte</label>
              <input
                id="f-discovered"
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={discoveredAt}
                onChange={(e) => setDiscoveredAt(e.target.value)}
              />
            </div>

            <fieldset className="field">
              <legend>Passages importants et timestamps</legend>
              {highlights.map((h, index) => (
                <div className="highlight-row" key={h.id}>
                  <input
                    type="text"
                    aria-label={`Passage ${index + 1}`}
                    placeholder="Le passage ou l’idée à retenir"
                    maxLength={1000}
                    value={h.text}
                    onChange={(e) => updateHighlight(h.id, { text: e.target.value })}
                  />
                  <input
                    type="text"
                    aria-label={`Timestamp du passage ${index + 1}`}
                    placeholder="12:30"
                    className="timestamp"
                    maxLength={8}
                    value={h.timestamp ?? ''}
                    onChange={(e) => updateHighlight(h.id, { timestamp: e.target.value })}
                  />
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Supprimer le passage ${index + 1}`}
                    onClick={() => setHighlights((list) => list.filter((x) => x.id !== h.id))}
                  >
                    ×
                  </button>
                  {timestampErrors[index] && <p className="error">{timestampErrors[index]}</p>}
                </div>
              ))}
              <div className="row-buttons">
                <button type="button" className="button small" onClick={() => setHighlights((list) => [...list, { id: newId(), text: '' }])}>
                  + Ajouter un passage
                </button>
                {suggestedStart && (
                  <button
                    type="button"
                    className="button small"
                    onClick={() => setHighlights((list) => [...list, { id: newId(), text: 'Début indiqué dans le lien', timestamp: suggestedStart }])}
                  >
                    Garder le moment {suggestedStart} du lien
                  </button>
                )}
              </div>
            </fieldset>
          </>
        )}

        <footer className="modal-footer">
          <button type="button" className="button" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="button primary" disabled={saving}>
            {editing ? 'Enregistrer les modifications' : duplicate ? 'Enregistrer quand même' : 'Enregistrer'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
