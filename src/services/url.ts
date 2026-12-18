// Validation, détection de plateforme et normalisation des URL.
// Aucune requête réseau ici : tout est déduit de la forme de l'adresse.

import type { ContentType, Platform } from '../models';

export type UrlCheck = { ok: true; url: string } | { ok: false; error: string };

const MAX_URL_LENGTH = 2048;

function isPrivateIPv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  return a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) ||
      (b === 31 && c === 196) || (b === 52 && c === 193) || (b === 88 && c === 99) || (b === 175 && c === 48))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113) || a >= 224;
}

function isPrivateIPv6(host: string): boolean {
  const value = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!value.includes(':')) return false;
  if (value === '::' || value === '::1' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb')) return true;
  if (value.startsWith('::ffff:')) {
    const mapped = value.slice('::ffff:'.length);
    return mapped.includes('.') ? isPrivateIPv4(mapped) : true;
  }
  // Only globally routable unicast addresses (2000::/3) are accepted.
  const first = Number.parseInt(value.split(':')[0] || '0', 16);
  return !Number.isFinite(first) || (first & 0xe000) !== 0x2000 || value.startsWith('2001:db8:') || value.startsWith('2002:');
}

function isLocalHostname(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return normalized === 'localhost' || normalized.endsWith('.localhost') || normalized.endsWith('.local') || normalized.endsWith('.internal') || isPrivateIPv4(normalized) || isPrivateIPv6(normalized);
}

/** Valide ce que l'utilisateur a collé. Seuls http et https sont acceptés. */
export function parseUserUrl(input: string): UrlCheck {
  let raw = input.trim();
  if (!raw) return { ok: false, error: 'Colle un lien pour continuer.' };
  if (raw.length > MAX_URL_LENGTH) return { ok: false, error: 'Ce lien est trop long (2048 caractères maximum).' };

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  const otherScheme = /^(javascript|data|vbscript|file|blob|mailto|tel|about):/i.test(raw);
  if (!hasScheme && !otherScheme) raw = 'https://' + raw;

  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, error: "Ce lien n'est pas une adresse valide." };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'Seuls les liens http et https sont acceptés.' };
  }
  if (u.username || u.password) {
    return { ok: false, error: 'Le lien ne doit pas contenir d\'identifiants (nom d\'utilisateur ou mot de passe).' };
  }
  const expectedPort = u.protocol === 'https:' ? '443' : '80';
  if (u.port && u.port !== expectedPort) {
    return { ok: false, error: 'Ce lien utilise un port réseau qui n\'est pas pris en charge pour ce protocole.' };
  }
  if (!u.hostname.includes('.') && !u.hostname.includes(':')) {
    return { ok: false, error: "Ce lien n'est pas une adresse valide." };
  }
  if (isLocalHostname(u.hostname)) {
    return { ok: false, error: 'Les adresses locales ou privées ne peuvent pas être ajoutées.' };
  }
  return { ok: true, url: u.href };
}

/** Vérifie qu'une URL déjà stockée est sûre à afficher comme lien cliquable. */
export function isHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** À utiliser dans les attributs href : retourne « # » si l'URL n'est pas sûre. */
export function safeHref(url: string): string {
  return isHttpUrl(url) ? url : '#';
}

const PLATFORM_DOMAINS: Record<Exclude<Platform, 'web'>, string[]> = {
  reddit: ['reddit.com', 'redd.it'],
  discord: ['discord.com', 'discordapp.com', 'discord.gg'],
  youtube: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
  x: ['x.com', 'twitter.com', 't.co'],
  facebook: ['facebook.com', 'fb.com', 'fb.watch', 'fb.me'],
  instagram: ['instagram.com', 'instagr.am'],
  tiktok: ['tiktok.com'],
  snapchat: ['snapchat.com'],
};

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function detectPlatform(url: string): Platform {
  const host = hostOf(url);
  for (const [platform, domains] of Object.entries(PLATFORM_DOMAINS) as [Platform, string[]][]) {
    if (domains.some((d) => hostMatches(host, d))) return platform;
  }
  return 'web';
}

function pathParts(url: string): string[] {
  try {
    return new URL(url).pathname.split('/').filter(Boolean);
  } catch {
    return [];
  }
}

export function detectContentType(url: string, platform: Platform = detectPlatform(url)): ContentType {
  const parts = pathParts(url);
  const host = hostOf(url);
  switch (platform) {
    case 'reddit': {
      if (hostMatches(host, 'redd.it')) return 'post';
      const i = parts.indexOf('comments');
      if (i >= 0) return parts.length > i + 3 ? 'comment' : 'post';
      if (parts[0] === 'r' || parts[0] === 'user' || parts[0] === 'u') return 'community';
      return 'other';
    }
    case 'youtube': {
      if (hostMatches(host, 'youtu.be')) return 'video';
      const first = parts[0] ?? '';
      if (['watch', 'shorts', 'live', 'embed'].includes(first)) return 'video';
      if (first.startsWith('@') || ['channel', 'c', 'user'].includes(first)) return 'channel';
      if (first === 'playlist') return 'other';
      return 'other';
    }
    case 'x':
      return parts.includes('status') || parts.includes('statuses') ? 'post' : parts.length === 1 ? 'channel' : 'other';
    case 'instagram': {
      const first = parts[0] ?? '';
      if (first === 'reel' || first === 'reels') return 'reel';
      if (first === 'p' || first === 'tv') return 'post';
      return parts.length === 1 ? 'channel' : 'other';
    }
    case 'tiktok':
      return parts.includes('video') || hostMatches(host, 'vm.tiktok.com') ? 'video' : parts.length === 1 && parts[0].startsWith('@') ? 'channel' : 'video';
    case 'discord':
      return parts[0] === 'channels' && parts.length >= 4 ? 'message' : parts[0] === 'channels' ? 'community' : 'other';
    case 'facebook':
      return 'post';
    case 'snapchat':
      return 'other';
    default:
      return 'article';
  }
}

// --- Normalisation (détection des doublons) ---

const GENERIC_TRACKING = /^(utm_.+|fbclid|gclid|igshid|igsh|mc_cid|mc_eid|ref|ref_src|ref_url|_hsenc|_hsmi|yclid|msclkid)$/i;

const HOST_PREFIXES = ['www.', 'm.', 'mobile.', 'old.', 'new.', 'np.', 'amp.'];

function cleanHost(host: string): string {
  let h = host.toLowerCase();
  for (const prefix of HOST_PREFIXES) {
    if (h.startsWith(prefix) && h.split('.').length > 2) {
      h = h.slice(prefix.length);
    }
  }
  if (h === 'twitter.com') return 'x.com';
  if (h === 'fb.com') return 'facebook.com';
  return h;
}

/**
 * Transforme une URL en une forme stable : deux liens menant au même contenu
 * donnent (autant que possible) la même chaîne.
 * Exemples : youtu.be/ID et youtube.com/watch?v=ID&t=30 → youtube.com/watch?v=ID
 */
export function normalizeUrl(input: string): string {
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return input.trim().toLowerCase();
  }
  const platform = detectPlatform(u.href);
  const host = cleanHost(u.hostname);
  let path = u.pathname.replace(/\/+$/, '');
  const params = new URLSearchParams(u.search);

  if (platform === 'youtube') {
    const parts = path.split('/').filter(Boolean);
    let id: string | null = null;
    if (host === 'youtu.be') id = parts[0] ?? null;
    else if (['shorts', 'embed', 'live'].includes(parts[0] ?? '')) id = parts[1] ?? null;
    else if (parts[0] === 'watch') id = params.get('v');
    if (id) return `youtube.com/watch?v=${id}`;
    const keep = new URLSearchParams();
    const list = params.get('list');
    if (list) keep.set('list', list);
    const q = keep.toString();
    return `${host}${path}${q ? '?' + q : ''}`;
  }

  if (platform === 'reddit') {
    const m = path.match(/^\/r\/[^/]+\/comments\/([a-z0-9]+)(?:\/[^/]*)?(?:\/([a-z0-9]+))?/i);
    if (m) return `reddit.com/comments/${m[1].toLowerCase()}${m[2] ? '/' + m[2].toLowerCase() : ''}`;
    return `${host}${path}`;
  }

  if (platform === 'x' || platform === 'instagram' || platform === 'tiktok') {
    return `${host}${path}`;
  }

  for (const key of [...params.keys()]) {
    if (GENERIC_TRACKING.test(key)) params.delete(key);
  }
  params.sort();
  const q = params.toString();
  return `${host}${path}${q ? '?' + q : ''}`;
}

// --- Timestamps (YouTube) ---

/** Lit le paramètre t= ou start= d'un lien YouTube. Retourne des secondes, ou null. */
export function extractYoutubeTimestamp(url: string): number | null {
  if (detectPlatform(url) !== 'youtube') return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const raw = u.searchParams.get('t') ?? u.searchParams.get('start');
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return parseInt(raw, 10);
  const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return (parseInt(m[1] ?? '0', 10) * 3600) + (parseInt(m[2] ?? '0', 10) * 60) + parseInt(m[3] ?? '0', 10);
}

export function formatTimestamp(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** « 1:30 » ou « 1:02:03 » → secondes. Retourne null si le format est invalide. */
export function parseTimestamp(text: string): number | null {
  const m = text.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = m[1] ? parseInt(m[1], 10) : 0;
  const min = parseInt(m[2], 10);
  const sec = parseInt(m[3], 10);
  if (sec > 59 || (m[1] && min > 59)) return null;
  return h * 3600 + min * 60 + sec;
}

/** Lien YouTube pointant directement vers un moment de la vidéo. null pour les autres plateformes. */
export function timestampUrl(url: string, timestamp: string): string | null {
  if (detectPlatform(url) !== 'youtube') return null;
  const seconds = parseTimestamp(timestamp);
  if (seconds === null) return null;
  try {
    const u = new URL(url);
    u.searchParams.delete('start');
    u.searchParams.set('t', `${seconds}s`);
    return u.href;
  } catch {
    return null;
  }
}
