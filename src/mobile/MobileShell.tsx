import type { ReactNode } from 'react';
import { Icon } from '../components/Icon';

const NAV = [
  { id: 'library', label: 'Bibliothèque', href: '/library', icon: 'bookmark' as const },
  { id: 'collections', label: 'Collections', href: '/collections', icon: 'folder' as const },
  { id: 'search', label: 'Recherche', href: '/search', icon: 'search' as const },
  { id: 'settings', label: 'Réglages', href: '/settings', icon: 'sliders' as const },
];

export function MobileShell({
  section,
  navigate,
  onAdd,
  storageError,
  children,
}: {
  section: string;
  navigate: (to: string) => void;
  onAdd: () => void;
  storageError: string | null;
  children: ReactNode;
}) {
  const activeSection = section === 'item' ? 'library' : section;

  return (
    <div className="mobile-app">
      <header className="mobile-header">
        <a className="mobile-brand" href="#/library" aria-label="ThreadLens — Bibliothèque">
          <img src="/assets/threadlens-play-icon-512.png" alt="" aria-hidden="true" />
          <span className="mobile-brand-wordmark"><span>Thread</span><span>Lens</span></span>
        </a>
        {(section === 'library' || section === 'item') && (
          <button type="button" className="mobile-header-add" onClick={onAdd} aria-label="Enregistrer un lien">
            <Icon name="plus" size={19} />
            <span>Ajouter</span>
          </button>
        )}
      </header>

      <main className="mobile-main">
        {storageError && <div className="mobile-sync-notice" role="status"><Icon name="cloud-off" size={15} /> {storageError}</div>}
        {children}
      </main>

      <nav className="mobile-bottom-nav" aria-label="Navigation principale">
        {NAV.map((item) => (
          <a
            key={item.id}
            href={'#' + item.href}
            aria-current={activeSection === item.id ? 'page' : undefined}
            onClick={(event) => {
              event.preventDefault();
              navigate(item.href);
            }}
          >
            <Icon name={item.icon} size={19} />
            <span>{item.label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}
