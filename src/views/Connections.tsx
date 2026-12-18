import { useState, type FormEvent } from 'react';
import { PlatformBadge } from '../components/Badges';
import { plural } from '../format';
import { fold } from '../services/search';
import { useLibrary } from '../store';

export function Connections() {
  const { items, relations, addRelation, deleteRelation } = useLibrary();
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [explanation, setExplanation] = useState('');
  const [error, setError] = useState('');

  const sorted = [...items].sort((a, b) => fold(a.title).localeCompare(fold(b.title)));
  const byId = new Map(items.map((i) => [i.id, i]));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!fromId || !toId) {
      setError('Choisis deux contenus à relier.');
      return;
    }
    const result = addRelation(fromId, toId, explanation);
    if (result.ok) {
      setFromId('');
      setToId('');
      setExplanation('');
      setError('');
    } else setError(result.error);
  }

  return (
    <div className="page">
      <h1>Knowledge Connections</h1>
      <p className="muted">
        Relie des contenus qui parlent du même sujet (une vidéo, une discussion, un article) et explique pourquoi. Les liens apparaissent aussi dans la fiche
        de chaque contenu. Les groupes thématiques ne sont pas encore disponibles.
      </p>

      {items.length < 2 ? (
        <section className="empty">
          <h2>Il faut au moins deux contenus</h2>
          <p>Sauvegarde d’autres liens pour pouvoir les relier.</p>
        </section>
      ) : (
        <form onSubmit={onSubmit} className="form card" noValidate>
          <div className="row">
            <div className="field">
              <label htmlFor="rel-from">Premier contenu</label>
              <select id="rel-from" value={fromId} onChange={(e) => setFromId(e.target.value)}>
                <option value="">Choisir…</option>
                {sorted.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="rel-to">Second contenu</label>
              <select id="rel-to" value={toId} onChange={(e) => setToId(e.target.value)}>
                <option value="">Choisir…</option>
                {sorted
                  .filter((i) => i.id !== fromId)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.title}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="rel-why">Pourquoi ils sont liés</label>
            <input
              id="rel-why"
              type="text"
              maxLength={1000}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="Ex. la vidéo explique la théorie, la discussion donne des exemples"
            />
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div>
            <button type="submit" className="button primary">
              Relier
            </button>
          </div>
        </form>
      )}

      <h2>{plural(relations.length, 'relation', 'relations')}</h2>
      {relations.length === 0 ? (
        <p className="muted">Aucune relation pour l’instant.</p>
      ) : (
        <ul className="relations">
          {relations.map((r) => {
            const from = byId.get(r.fromId);
            const to = byId.get(r.toId);
            if (!from || !to) return null;
            return (
              <li key={r.id} className="card">
                <div className="relation-pair">
                  <a href={`#/item/${encodeURIComponent(from.id)}`}>{from.title}</a>
                  <PlatformBadge platform={from.platform} />
                  <span aria-hidden="true">↔</span>
                  <a href={`#/item/${encodeURIComponent(to.id)}`}>{to.title}</a>
                  <PlatformBadge platform={to.platform} />
                </div>
                {r.explanation && <p>{r.explanation}</p>}
                <button type="button" className="link-button" onClick={() => deleteRelation(r.id)}>
                  Supprimer la relation
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
