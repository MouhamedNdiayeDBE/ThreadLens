// Exportation (JSON, CSV) et restauration d'une sauvegarde ThreadLens.

import {
  CONTENT_TYPES,
  CONTENT_TYPE_LABELS,
  DEFAULT_SETTINGS,
  PLATFORMS,
  PLATFORM_LABELS,
  type Collection,
  type ContentType,
  type Highlight,
  type LibraryExport,
  type Platform,
  type Relation,
  type SavedItem,
  type Settings,
} from '../models';
import { deriveMetadata } from '../integrations/localUrl';
import { newId, normalizeTags } from '../services/items';
import { normalizeUrl, parseUserUrl } from '../services/url';

export function buildExport(data: {
  items: SavedItem[];
  collections: Collection[];
  relations: Relation[];
  settings: Settings;
}): LibraryExport {
  return {
    app: 'ThreadLens',
    version: 1,
    exportedAt: new Date().toISOString(),
    items: data.items,
    collections: data.collections,
    relations: data.relations,
    settings: data.settings,
  };
}

export function toJson(data: LibraryExport): string {
  return JSON.stringify(data, null, 2);
}

/** Un tableur peut exécuter une cellule qui commence par = + - @ : on la neutralise. */
function csvCell(value: string): string {
  let text = value;
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(items: SavedItem[], collections: Collection[]): string {
  const names = new Map(collections.map((c) => [c.id, c.name]));
  const header = ['Titre', 'Lien', 'Plateforme', 'Type', 'Collection', 'Tags', 'Contexte de sauvegarde', 'Notes', 'Date de sauvegarde'];
  const rows = items.map((i) =>
    [
      i.title,
      i.url,
      PLATFORM_LABELS[i.platform],
      CONTENT_TYPE_LABELS[i.contentType],
      i.collectionId ? (names.get(i.collectionId) ?? '') : '',
      i.tags.join('; '),
      i.saveContext,
      i.notes,
      new Date(i.savedAt).toISOString(),
    ]
      .map(csvCell)
      .join(','),
  );
  // Le BOM permet à Excel de lire correctement les accents.
  return '﻿' + [header.map(csvCell).join(','), ...rows].join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function exportFilename(extension: string): string {
  const d = new Date();
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `threadlens-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.${extension}`;
}

// --- Restauration ---

export interface ParsedBackup {
  items: SavedItem[];
  collections: Collection[];
  relations: Relation[];
  settings: Settings | null;
  skipped: number;
}

export type ParseResult = { ok: true; backup: ParsedBackup } | { ok: false; error: string };

const MAX_FILE_CHARS = 50_000_000;

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeMetadataUrl(value: string): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}

function sanitizeItem(raw: unknown): SavedItem | null {

  if (!isObject(raw)) return null;
  const check = parseUserUrl(str(raw.url, 2048));
  if (!check.ok) return null;
  const derived = deriveMetadata(check.url);
  const platform = PLATFORMS.includes(raw.platform as Platform) ? (raw.platform as Platform) : derived.platform;
  const contentType = CONTENT_TYPES.includes(raw.contentType as ContentType) ? (raw.contentType as ContentType) : derived.contentType;
  const now = Date.now();
  const savedAt = num(raw.savedAt, now);
  const title = str(raw.title, 300).trim();
  const highlights: Highlight[] = Array.isArray(raw.highlights)
    ? raw.highlights.filter(isObject).map((h) => ({
        id: str(h.id, 100) || newId(),
        text: str(h.text, 1000),
        timestamp: str(h.timestamp, 12) || undefined,
      }))
    : [];
  const discovered = str(raw.discoveredAt, 10);
  const metadataRaw = isObject(raw.sourceMetadata) ? raw.sourceMetadata : null;
  const sourceMetadata = metadataRaw ? {
    title: str(metadataRaw.title, 300) || undefined,
    description: str(metadataRaw.description, 5000) || undefined,
    siteName: str(metadataRaw.siteName, 200) || undefined,
    author: str(metadataRaw.author, 200) || undefined,
    image: safeMetadataUrl(str(metadataRaw.image, 2048)) || undefined,
    publishedAt: str(metadataRaw.publishedAt, 100) || undefined,
    canonicalUrl: safeMetadataUrl(str(metadataRaw.canonicalUrl, 2048)) || undefined,
    source: metadataRaw.source === 'oembed' ? 'oembed' as const : metadataRaw.source === 'open-graph+oembed' ? 'open-graph+oembed' as const : 'open-graph' as const,
    extractedAt: num(metadataRaw.extractedAt, now),
  } : undefined;
  return {

    id: str(raw.id, 100) || newId(),
    url: check.url,
    normalizedUrl: normalizeUrl(check.url),
    title: title || sourceMetadata?.title || derived.title,
    titleSource: raw.titleSource === 'manual' && title ? 'manual' : sourceMetadata?.title ? 'extracted' : 'derived',
    platform,
    contentType,
    description: str(raw.description, 5000),
    sourceMetadata,
    notes: str(raw.notes, 50000),
    saveContext: str(raw.saveContext, 2000),
    tags: normalizeTags(Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : []),
    collectionId: typeof raw.collectionId === 'string' ? raw.collectionId : null,
    discoveredAt: /^\d{4}-\d{2}-\d{2}$/.test(discovered) ? discovered : null,
    savedAt,
    updatedAt: num(raw.updatedAt, savedAt),
    lastViewedAt: typeof raw.lastViewedAt === 'number' ? raw.lastViewedAt : null,
    viewCount: Math.max(0, Math.floor(num(raw.viewCount, 0))),
    highlights,
    linkStatus: raw.linkStatus === 'unavailable' ? 'unavailable' : 'unknown',
  };
}

export function parseBackup(text: string): ParseResult {
  if (text.length > MAX_FILE_CHARS) return { ok: false, error: 'Ce fichier est trop volumineux.' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "Ce fichier n'est pas un JSON valide." };
  }
  if (!isObject(data) || data.app !== 'ThreadLens' || !Array.isArray(data.items)) {
    return { ok: false, error: "Ce fichier n'est pas une sauvegarde ThreadLens." };
  }

  const collections: Collection[] = [];
  if (Array.isArray(data.collections)) {
    for (const c of data.collections) {
      if (!isObject(c)) continue;
      const name = str(c.name, 60).trim();
      if (!name) continue;
      collections.push({
        id: str(c.id, 100) || newId(),
        name,
        favorite: c.favorite === true,
        createdAt: num(c.createdAt, Date.now()),
      });
    }
  }

  const items: SavedItem[] = [];
  let skipped = 0;
  for (const raw of data.items) {
    const item = sanitizeItem(raw);
    if (item) items.push(item);
    else skipped++;
  }

  const ids = new Set(items.map((i) => i.id));
  const relations: Relation[] = [];
  if (Array.isArray(data.relations)) {
    for (const r of data.relations) {
      if (!isObject(r)) continue;
      const fromId = str(r.fromId, 100);
      const toId = str(r.toId, 100);
      if (!ids.has(fromId) || !ids.has(toId) || fromId === toId) continue;
      relations.push({
        id: str(r.id, 100) || newId(),
        fromId,
        toId,
        explanation: str(r.explanation, 1000),
        createdAt: num(r.createdAt, Date.now()),
      });
    }
  }

  let settings: Settings | null = null;
  if (isObject(data.settings)) {
    settings = {
      viewMode: ['cards', 'list', 'compact'].includes(data.settings.viewMode as string)
        ? (data.settings.viewMode as Settings['viewMode'])
        : DEFAULT_SETTINGS.viewMode,
      saveSearchHistory: data.settings.saveSearchHistory !== false,
      theme: data.settings.theme === 'system'
        ? 'light'
        : ['light', 'dark', 'color'].includes(data.settings.theme as string)
          ? (data.settings.theme as Settings['theme'])
          : DEFAULT_SETTINGS.theme,
    };
  }

  return { ok: true, backup: { items, collections, relations, settings, skipped } };
}
