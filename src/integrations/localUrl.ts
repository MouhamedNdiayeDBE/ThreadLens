// Connecteur intégré « Analyse d'URL locale ».
// Il déduit localement la plateforme, le type et un titre de secours à partir de l'adresse.
// L'extraction réelle des métadonnées publiques est effectuée séparément par integrations/metadata.ts.

import type { ContentType, Platform } from '../models';
import { detectContentType, detectPlatform, extractYoutubeTimestamp } from '../services/url';

export interface DerivedMetadata {
  title: string;
  platform: Platform;
  contentType: ContentType;
  /** Secondes de départ trouvées dans le lien (YouTube), sinon null. */
  timestampSeconds: number | null;
}

function prettify(slug: string): string {
  let text = slug;
  try {
    text = decodeURIComponent(slug);
  } catch {
    // on garde le texte tel quel
  }
  text = text.replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function parts(url: URL): string[] {
  return url.pathname.split('/').filter(Boolean);
}

function host(url: URL): string {
  return url.hostname.replace(/^www\./, '');
}

function deriveTitle(url: URL, platform: Platform, contentType: ContentType): string {
  const p = parts(url);
  switch (platform) {
    case 'reddit': {
      const sub = p[0] === 'r' ? p[1] : undefined;
      const i = p.indexOf('comments');
      if (i >= 0) {
        const slug = prettify(p[i + 2] ?? '');
        const base = slug || (sub ? `Discussion sur r/${sub}` : 'Discussion Reddit');
        return contentType === 'comment' ? `Commentaire : ${base}` : base;
      }
      if (sub) return `r/${sub}`;
      return 'Lien Reddit';
    }
    case 'youtube': {
      if (contentType === 'channel') return `Chaîne YouTube ${p[0]?.startsWith('@') ? p[0] : (p[1] ?? '')}`.trim();
      const id = url.hostname.includes('youtu.be') ? p[0] : (url.searchParams.get('v') ?? p[1]);
      return id ? `Vidéo YouTube (${id})` : 'Vidéo YouTube';
    }
    case 'x': {
      const user = p[0];
      return contentType === 'post' && user ? `Publication de @${user} sur X` : user ? `Profil @${user} sur X` : 'Lien X';
    }
    case 'instagram':
      if (contentType === 'reel') return 'Reel Instagram';
      if (contentType === 'post') return 'Publication Instagram';
      return p[0] ? `Profil Instagram @${p[0]}` : 'Lien Instagram';
    case 'tiktok': {
      const user = p.find((s) => s.startsWith('@'));
      return user ? `Vidéo TikTok de ${user}` : 'Vidéo TikTok';
    }
    case 'discord':
      return contentType === 'message' ? 'Message Discord' : 'Lien Discord';
    case 'facebook':
      return 'Publication Facebook';
    case 'snapchat':
      return 'Lien Snapchat';
    default: {
      const last = p[p.length - 1] ?? '';
      const pretty = prettify(last);
      if (pretty.length >= 3 && !/^\d+$/.test(pretty)) return `${pretty} — ${host(url)}`;
      return host(url);
    }
  }
}

export function deriveMetadata(rawUrl: string): DerivedMetadata {
  const platform = detectPlatform(rawUrl);
  const contentType = detectContentType(rawUrl, platform);
  let title = rawUrl;
  try {
    title = deriveTitle(new URL(rawUrl), platform, contentType);
  } catch {
    // URL invalide : on garde l'adresse brute comme titre
  }
  return { title, platform, contentType, timestampSeconds: extractYoutubeTimestamp(rawUrl) };
}
