import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './components/Icon';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { IncomingShare } from './integrations/capacitor';
import { parseUserUrl } from './services/url';
import { ItemFormModal } from './components/ItemFormModal';
import { Onboarding } from './components/Onboarding';
import { SoftPaywall } from './components/SoftPaywall';
import { WorkspaceAccessCard } from './components/WorkspaceAccessCard';
import { MobileLibrary } from './mobile/MobileLibrary';
import { MobileShell } from './mobile/MobileShell';
import type { Theme } from './models';
import { useRoute } from './router';
import { LibraryProvider, useLibrary } from './store';
import { Collections } from './views/Collections';
import { Connections } from './views/Connections';
import { ItemDetail } from './views/ItemDetail';
import { Library } from './views/Library';
import { Settings } from './views/Settings';
import { SearchView } from './views/SearchView';
import { LandingPage } from './views/LandingPage';\nimport { AdminMetrics } from './views/AdminMetrics';

interface NavEntry {
  to: string;
  key: string;
  label: string;
  icon: IconName;
}

// Deux espaces principaux : les outils d'organisation restent dans la bibliothèque.
const NAV: NavEntry[] = [
  { to: '/library', key: 'library', label: 'Bibliothèque', icon: 'bookmark' },
  { to: '/settings', key: 'settings', label: 'Paramètres', icon: 'sliders' },
];

const THEME_CYCLE: Theme[] = ['light', 'dark', 'color'];
const THEME_LABEL: Record<Theme, string> = {
  system: 'automatique',
  light: 'clair',
  dark: 'sombre',
  color: 'coloré',
};
const THEME_ICON: Record<Theme, IconName> = {
  system: 'monitor',
  light: 'sun',
  dark: 'moon',
  color: 'palette',
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function Shell() {
  const route = useRoute();
  const {
    ready,
    storageError,
    settings,
    updateSettings,
    onboardingCompletedAt,
    completeOnboarding,
  } = useLibrary();
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  const [adding, setAdding] = useState<{ url: string } | null>(null);
  const lastSharedUrl = useRef<{ url: string; at: number } | null>(null);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)');
    const updateLayout = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    setIsMobile(media.matches);
    media.addEventListener('change', updateLayout);
    return () => media.removeEventListener('change', updateLayout);
  }, []);

  const section = route.segments[0] ?? 'library';
  const activeKey = section === 'item' || section === 'dashboard' || section === 'search' ? 'library' : section;
  const isSettings = section === 'settings';
  const isPrimaryLibrary = section === 'library' || section === 'dashboard' || section === '';
  const contentClass = isSettings ? 'content-settings' : isPrimaryLibrary ? 'content-library' : 'content-secondary';
  const mainClass = isSettings ? 'main-settings' : isPrimaryLibrary ? 'main-library' : 'main-secondary';

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector('dialog[open]')) return;
      const box = document.getElementById('global-search');
      if (box) {
        e.preventDefault();
        box.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    let shareListener: { remove: () => Promise<void> } | undefined;

    const receive = (raw: string | undefined) => {
      if (!active || !raw) return;
      const candidate = raw.trim();
      if (!candidate) return;
      const previous = lastSharedUrl.current;
      if (previous?.url === candidate && Date.now() - previous.at < 1_500) return;
      const parsed = parseUserUrl(candidate);
      if (!parsed.ok) return;
      lastSharedUrl.current = { url: candidate, at: Date.now() };
      setAdding({ url: parsed.url });
    };

    void (async () => {
      try {
        shareListener = await IncomingShare.addListener('shareReceived', (event) => receive(event.url));
        const pending = await IncomingShare.getPendingShare();
        receive(pending.url);
      } catch {
        // The app remains usable if an Android integration is unavailable.
      }
    })();

    const backListener = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      const dialog = document.querySelector('dialog[open]');
      if (dialog) {
        setAdding(null);
        return;
      }
      if (window.location.hash && window.location.hash !== '#/library' && canGoBack) {
        window.history.back();
      } else if (window.location.hash !== '#/library') {
        window.location.hash = '#/library';
      } else {
        void CapacitorApp.exitApp();
      }
    });

    const openExternal = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(target instanceof HTMLAnchorElement)) return;
      const href = target.href;
      try {
        const url = new URL(href);
        if (!['http:', 'https:'].includes(url.protocol) || url.origin === window.location.origin) return;
        event.preventDefault();
        void IncomingShare.openExternalUrl({ url: url.href });
      } catch {
        // Invalid or non-web hrefs are left to the browser's normal handling.
      }
    };
    document.addEventListener('click', openExternal);

    return () => {
      active = false;
      void shareListener?.remove();
      void backListener.then((listener) => listener.remove());
      document.removeEventListener('click', openExternal);
    };
  }, []);

  if (!ready) {
    return <div className="loading" role="status">Chargement de ta bibliothèque…</div>;
  }

  if (!onboardingCompletedAt) {
    return (
      <Onboarding
        onComplete={async (destination, initialUrl) => {
          await completeOnboarding('personnel');
          if (destination === 'capture') setAdding({ url: initialUrl ?? '' });
        }}
      />
    );
  }

  const openAdd = (url = '') => setAdding({ url });

  function cycleTheme() {
    const current = THEME_CYCLE.indexOf(settings.theme);
    // Les anciens comptes utilisaient `system` par défaut : premier clic = retour au thème clair.
    const next = current < 0 ? 'light' : THEME_CYCLE[(current + 1) % THEME_CYCLE.length];
    updateSettings({ theme: next });
  }

  let view;
  switch (section) {
    case 'settings':
      view = <><Settings /><WorkspaceAccessCard /></>;
      break;
    case 'collections':
      view = <Collections selectedId={route.segments[1]} navigate={route.navigate} />;
      break;
    case 'connections':
      view = <Connections />;
      break;
    case 'item':
      view = route.segments[1]
        ? <ItemDetail id={route.segments[1]} navigate={route.navigate} />
        : <Library onAdd={() => openAdd()} navigate={route.navigate} />;
      break;
    case 'search':
      // Recherche détaillée conservée pour les anciens liens de tags et les filtres partagés.
      view = <SearchView route={route} />;
      break;
    case 'dashboard':
    case 'library':
    default:
      // Les anciennes URL restent compatibles ; le mobile dispose d'une bibliothèque dédiée.
      view = isMobile
        ? <MobileLibrary onAdd={() => openAdd()} navigate={route.navigate} />
        : <Library onAdd={() => openAdd()} navigate={route.navigate} />;
      break;
  }

  if (isMobile) {
    return (
      <MobileShell section={section} navigate={route.navigate} onAdd={() => openAdd()} storageError={storageError}>
        {view}
        {adding && <ItemFormModal key={adding.url} initialUrl={adding.url} onClose={() => setAdding(null)} onSaved={() => setAdding(null)} />}
      </MobileShell>
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <a className="brand" href="#/library" aria-label="ThreadLens, revenir à la bibliothèque" title="ThreadLens — bibliothèque personnelle">
          <img
            className="brand-lockup"
            src="/assets/threadlens-logo-option-2-024.png"
            alt="ThreadLens"
            width="210"
            height="52"
          />
        </a>

        <nav aria-label="Navigation principale" className="primary-nav">
          <ul>
            {NAV.map((entry) => (
              <li key={entry.key}>
                <a
                  href={`#${entry.to}`}
                  className="nav-link"
                  aria-current={activeKey === entry.key ? 'page' : undefined}
                >
                  <Icon name={entry.icon} size={19} />
                  <span>{entry.label}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-storage-card" aria-label="Informations de stockage et de confidentialité">
            <span className="storage-flash"><Icon name="lock" size={16} /></span>
            <div>
              <strong>Sauvegarde ThreadLens</strong>
              <span>Ta bibliothèque est conservée dans un espace privé. Une clé permet de la retrouver sur un autre appareil.</span>
            </div>
          </div>
          <nav className="sidebar-legal-links" aria-label="Informations légales">
            <a href="/privacy">Confidentialité</a>
            <a href="/support">Support</a>
            <a href="/terms/">Conditions</a>
          </nav>
        </div>
      </aside>

      <div className={`content ${contentClass}`}>
        <main id="main" className={mainClass}>
          {storageError && <div className="notice warn banner" role="alert">{storageError}</div>}
          {view}
          {isPrimaryLibrary && <SoftPaywall />}
        </main>
      </div>

      <div className="floating-controls">
        <button
          type="button"
          className="floating-theme-button"
          onClick={cycleTheme}
          aria-label={`Thème ${THEME_LABEL[settings.theme]}. Cliquer pour changer.`}
          title={`Thème ${THEME_LABEL[settings.theme]}`}
        >
          <Icon name={THEME_ICON[settings.theme]} size={19} />
        </button>
      </div>

      {adding && <ItemFormModal key={adding.url} initialUrl={adding.url} onClose={() => setAdding(null)} onSaved={() => setAdding(null)} />}
    </div>
  );
}

function AppRoot() {
  const [showApp, setShowApp] = useState(() => Capacitor.isNativePlatform() || window.location.hash.startsWith('#/'));
  const [showAdminMetrics, setShowAdminMetrics] = useState(() => window.location.hash.startsWith('#/internal/metrics'));

  useEffect(() => {
    const syncRoute = () => {
      setShowAdminMetrics(window.location.hash.startsWith('#/internal/metrics'));
      setShowApp(Capacitor.isNativePlatform() || window.location.hash.startsWith('#/'));
    };
    window.addEventListener('hashchange', syncRoute);
    return () => window.removeEventListener('hashchange', syncRoute);
  }, []);

  const enterApp = () => {
    if (!window.location.hash) window.location.hash = '#/library';
    setShowApp(true);
  };

  // Keep the owner metrics view outside LibraryProvider: opening it must not create a customer workspace.
  if (showAdminMetrics) return <AdminMetrics />;
  if (!showApp) return <LandingPage onStart={enterApp} />;

  return (
    <LibraryProvider>
      <Shell />
    </LibraryProvider>
  );
}

export function App() {
  return <AppRoot />;
}
