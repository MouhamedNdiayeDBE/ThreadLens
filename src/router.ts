// Mini-routeur basé sur le hash de l'URL (#/library, #/item/abc…).
// Pas de dépendance, fonctionne sans configuration serveur.

import { useCallback, useEffect, useState } from 'react';

export interface Route {
  segments: string[];
  query: URLSearchParams;
}

function parseHash(): Route {
  const hash = window.location.hash.replace(/^#/, '');
  const raw = !hash || hash === '/' ? '/library' : hash;
  const [path, search = ''] = raw.split('?');
  return {
    segments: path.split('/').filter(Boolean).map((s) => decodeURIComponent(s)),
    query: new URLSearchParams(search),
  };
}

export function useRoute(): Route & { navigate: (to: string) => void } {
  const [route, setRoute] = useState<Route>(parseHash);

  useEffect(() => {
    const onChange = () => setRoute(parseHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const navigate = useCallback((to: string) => {
    window.location.hash = to.startsWith('/') ? to : `/${to}`;
  }, []);

  return { ...route, navigate };
}

export function searchLink(params: { q?: string; tag?: string; collection?: string; platform?: string }): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) sp.set(key, value);
  const s = sp.toString();
  return `#/search${s ? '?' + s : ''}`;
}
