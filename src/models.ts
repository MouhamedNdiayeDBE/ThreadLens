// Modèles de données de ThreadLens.
// Tout ce qui est stocké dans la bibliothèque est décrit ici.

export type Platform =
  | 'reddit'
  | 'discord'
  | 'youtube'
  | 'x'
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'snapchat'
  | 'web';

export type ContentType =
  | 'post'
  | 'comment'
  | 'video'
  | 'channel'
  | 'reel'
  | 'message'
  | 'article'
  | 'community'
  | 'other';

/** Le lien original n'est jamais vérifié automatiquement : c'est l'utilisateur qui le marque. */
export type LinkStatus = 'unknown' | 'unavailable';

/** Métadonnées publiques réellement récupérées sur la page source. */
export interface SourceMetadata {
  title?: string;
  description?: string;
  siteName?: string;
  author?: string;
  image?: string;
  publishedAt?: string;
  canonicalUrl?: string;
  source: 'oembed' | 'open-graph' | 'open-graph+oembed';
  extractedAt: number;
}

/** Un passage important, avec un timestamp optionnel (ex. « 12:30 » pour une vidéo). */
export interface Highlight {

  id: string;
  text: string;
  timestamp?: string;
}

export interface SavedItem {
  id: string;
  url: string;
  /** Forme normalisée de l'URL, utilisée pour détecter les doublons. */
  normalizedUrl: string;
  title: string;
  /** Origine réelle du titre affiché. */
  titleSource: 'derived' | 'extracted' | 'manual';
  platform: Platform;
  contentType: ContentType;
  description: string;
  /** Métadonnées publiques extraites à l'enregistrement, indépendantes des notes personnelles. */
  sourceMetadata?: SourceMetadata;
  notes: string;
  /** Pourquoi l'utilisateur a sauvegardé ce contenu. */
  saveContext: string;
  tags: string[];
  collectionId: string | null;
  /** Date de découverte (AAAA-MM-JJ), si l'utilisateur la connaît. */
  discoveredAt: string | null;
  savedAt: number;
  updatedAt: number;
  lastViewedAt: number | null;
  viewCount: number;
  highlights: Highlight[];
  linkStatus: LinkStatus;
}

export interface Collection {
  id: string;
  name: string;
  favorite: boolean;
  createdAt: number;
}

/** Relation entre deux contenus, avec une explication de l'utilisateur. */
export interface Relation {
  id: string;
  fromId: string;
  toId: string;
  explanation: string;
  createdAt: number;
}

export type ViewMode = 'cards' | 'list' | 'compact';

/** « system » suit le réglage du système (clair ou sombre). */
export type Theme = 'system' | 'light' | 'dark' | 'color';

export interface Settings {
  viewMode: ViewMode;
  saveSearchHistory: boolean;
  theme: Theme;
}

export const DEFAULT_SETTINGS: Settings = {
  viewMode: 'cards',
  saveSearchHistory: true,
  theme: 'light',
};

export interface SearchHistoryEntry {
  query: string;
  at: number;
}

/** Format du fichier d'exportation JSON. */
export interface LibraryExport {
  app: 'ThreadLens';
  version: 1;
  exportedAt: string;
  items: SavedItem[];
  collections: Collection[];
  relations: Relation[];
  settings: Settings;
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  reddit: 'Reddit',
  discord: 'Discord',
  youtube: 'YouTube',
  x: 'X',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  snapchat: 'Snapchat',
  web: 'Site web',
};

export const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  post: 'Publication',
  comment: 'Commentaire',
  video: 'Vidéo',
  channel: 'Chaîne / profil',
  reel: 'Reel',
  message: 'Message',
  article: 'Article / page',
  community: 'Communauté',
  other: 'Autre',
};

export const PLATFORMS = Object.keys(PLATFORM_LABELS) as Platform[];
export const CONTENT_TYPES = Object.keys(CONTENT_TYPE_LABELS) as ContentType[];
