import { useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { ItemCard } from '../components/ItemCard';
import { PLATFORM_LABELS, type Platform } from '../models';
import { plural } from '../format';
import { useLibrary } from '../store';

interface DashboardProps {
  onAdd: (url?: string) => void;
  navigate: (to: string) => void;
}

type Mode = 'search' | 'save';

const WEEK = 7 * 24 * 60 * 60 * 1000;

export function Dashboard({ onAdd, navigate }: DashboardProps) {
  const { items, collections, settings } = useLibrary();
  const [mode, setMode] = useState<Mode>('search');
  const [text, setText] = useState('');

  const stats = useMemo(() => {
    const byPlatform = new Map<Platform, number>();
    for (const i of items) byPlatform.set(i.platform, (byPlatform.get(i.platform) ?? 0) + 1);
    const now = Date.now();
    return {
      total: items.length,
      thisWeek: items.filter((i) => now - i.savedAt < WEEK).length,
      withContext: items.filter((i) => i.notes || i.saveContext).length,
      unsorted: items.filter((i) => !i.collectionId).length,
      platforms: [...byPlatform.entries()].sort((a, b) => b[1] - a[1]),
    };
  }, [items]);

  const latest = [...items].sort((a, b) => b.savedAt - a.savedAt).slice(0, 6);
  const recent = items
    .filter((i) => i.lastViewedAt !== null)
    .sort((a, b) => (b.lastViewedAt ?? 0) - (a.lastViewedAt ?? 0))
    .slice(0, 5);
  const favorites = collections.filter((c) => c.favorite);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (mode === 'save') {
      onAdd(value);
      setText('');
    } else {
      navigate(value ? `/search?q=${encodeURIComponent(value)}` : '/search');
    }
  }

  return (
    <div className="page dashboard">
      <section className="hero" aria-labelledby="hero-title">
        <h1 id="hero-title">Retrouve ce que tu as déjà découvert</h1>
        <p className="lead">Sauvegarde un lien avec la raison de le garder. Retrouve-le avec quelques mots.</p>

        <form onSubmit={onSubmit} role="search" className="omni">
          <div className="omni-modes" role="group" aria-label="Que veux-tu faire ?">
            <button type="button" aria-pressed={mode === 'search'} onClick={() => setMode('search')}>
              Rechercher
            </button>
            <button type="button" aria-pressed={mode === 'save'} onClick={() => setMode('save')}>
              Sauvegarder
            </button>
          </div>
          <div className="omni-field">
            <Icon name={mode === 'search' ? 'search' : 'plus'} size={20} />
            <label htmlFor="dash-search" className="visually-hidden">
              {mode === 'search' ? 'Rechercher dans ta bibliothèque' : 'Lien à sauvegarder'}
            </label>
            <input
              id="dash-search"
              type={mode === 'search' ? 'search' : 'text'}
              inputMode={mode === 'save' ? 'url' : undefined}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder={mode === 'search' ? 'Titre, note, tag… ex. discussion reddit bases de données' : 'Colle un lien : Reddit, YouTube, article…'}
            />
            <button type="submit" className="button primary">
              {mode === 'search' ? 'Rechercher' : 'Continuer'}
            </button>
          </div>
        </form>
      </section>

      {items.length === 0 ? (
        <section className="empty" aria-labelledby="empty-title">
          <h2 id="empty-title">Ta bibliothèque est vide</h2>
          <p>Commence par un lien que tu aimerais pouvoir retrouver dans six mois.</p>
          <ol className="steps">
            <li>
              <strong>Colle un lien</strong>
              <span>Reddit, YouTube, TikTok, un article… ThreadLens reconnaît la plateforme.</span>
            </li>
            <li>
              <strong>Note pourquoi</strong>
              <span>Une phrase suffit : « explique bien l’erreur Java ».</span>
            </li>
            <li>
              <strong>Retrouve-le</strong>
              <span>Par un mot du titre, de ta note, un tag ou la plateforme.</span>
            </li>
          </ol>
          <button type="button" className="button primary" onClick={() => onAdd()}>
            <Icon name="plus" size={17} /> Ajouter mon premier lien
          </button>
        </section>
      ) : (
        <>
          <section className="overview" aria-labelledby="stats-title">
            <h2 id="stats-title" className="visually-hidden">
              Vue d’ensemble
            </h2>
            <dl className="stat-strip">
              <div>
                <dt>Contenus</dt>
                <dd>{stats.total}</dd>
              </div>
              <div>
                <dt>Cette semaine</dt>
                <dd>{stats.thisWeek}</dd>
              </div>
              <div>
                <dt>Avec contexte ou notes</dt>
                <dd>{stats.withContext}</dd>
              </div>
              <div>
                <dt>Sans collection</dt>
                <dd>{stats.unsorted}</dd>
              </div>
            </dl>
            <div className="distribution">
              <div className="dist-bar" role="img" aria-label={`Répartition par plateforme : ${stats.platforms.map(([p, n]) => `${PLATFORM_LABELS[p]} ${n}`).join(', ')}`}>
                {stats.platforms.map(([p, n]) => (
                  <span key={p} data-platform={p} style={{ flexGrow: n }} />
                ))}
              </div>
              <ul className="dist-legend">
                {stats.platforms.map(([p, n]) => (
                  <li key={p}>
                    <span className="dot" data-platform={p} aria-hidden="true" />
                    {PLATFORM_LABELS[p]} <span className="muted">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section aria-labelledby="latest-title">
            <div className="section-head">
              <h2 id="latest-title">Derniers enregistrés</h2>
              <a href="#/library">Voir toute la bibliothèque</a>
            </div>
            <div className={`items items-${settings.viewMode}`}>
              {latest.map((item) => (
                <ItemCard key={item.id} item={item} mode={settings.viewMode} />
              ))}
            </div>
          </section>

          <div className="two-col">
            <section className="panel" aria-labelledby="fav-title">
              <h2 id="fav-title">Collections favorites</h2>
              {favorites.length === 0 ? (
                <p className="muted">Aucune pour l’instant. Marque une collection avec l’étoile depuis « Collections ».</p>
              ) : (
                <ul className="plain-list">
                  {favorites.map((c) => (
                    <li key={c.id}>
                      <Icon name="star" size={15} />
                      <a href={`#/collections/${encodeURIComponent(c.id)}`}>{c.name}</a>
                      <span className="muted">{plural(items.filter((i) => i.collectionId === c.id).length, 'contenu', 'contenus')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="panel" aria-labelledby="recent-title">
              <h2 id="recent-title">Consultés récemment</h2>
              {recent.length === 0 ? (
                <p className="muted">Rien consulté pour l’instant. Ouvre une fiche et elle apparaîtra ici.</p>
              ) : (
                <ul className="plain-list">
                  {recent.map((i) => (
                    <li key={i.id}>
                      <a href={`#/item/${encodeURIComponent(i.id)}`}>{i.title}</a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
