// Création et mise à jour des éléments sauvegardés (fonctions pures, faciles à tester).

import { deriveMetadata } from '../integrations/localUrl';
import type { ContentType, Highlight, LinkStatus, Platform, SavedItem, SourceMetadata } from '../models';
import { normalizeUrl } from './url';

/** Données saisies par l'utilisateur dans le formulaire. L'URL doit déjà être validée. */
export interface ItemInput {
  url: string;
  /** Vide = on utilise le titre déduit de l'URL. */
  title: string;
  platform?: Platform;
  contentType?: ContentType;
  description: string;
  sourceMetadata?: SourceMetadata | null;
  notes: string;
  saveContext: string;
  tags: string[];
  collectionId: string | null;
  discoveredAt: string | null;
  highlights: Highlight[];
  linkStatus: LinkStatus;
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const rnd = () => Math.random().toString(16).slice(2, 10);
  return `${Date.now().toString(16)}-${rnd()}-${rnd()}`;
}

const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;

export function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, '').replace(/\s+/g, ' ').toLowerCase().slice(0, MAX_TAG_LENGTH);
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const tag = normalizeTag(raw);
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      result.push(tag);
    }
  }
  return result.slice(0, MAX_TAGS);
}

function cleanHighlights(highlights: Highlight[]): Highlight[] {
  return highlights
    .map((h) => ({ id: h.id || newId(), text: h.text.trim(), timestamp: h.timestamp?.trim() || undefined }))
    .filter((h) => h.text || h.timestamp);
}

function resolveFields(input: ItemInput) {
  const derived = deriveMetadata(input.url);
  const typedTitle = input.title.trim();
  return {
    url: input.url,
    normalizedUrl: normalizeUrl(input.url),
    title: typedTitle || input.sourceMetadata?.title?.trim() || derived.title,
    titleSource: (typedTitle ? 'manual' : input.sourceMetadata?.title?.trim() ? 'extracted' : 'derived') as SavedItem['titleSource'],
    platform: input.platform ?? derived.platform,
    contentType: input.contentType ?? derived.contentType,
    description: input.description.trim(),
    sourceMetadata: input.sourceMetadata ?? undefined,
    notes: input.notes.trim(),
    saveContext: input.saveContext.trim(),
    tags: normalizeTags(input.tags),
    collectionId: input.collectionId,
    discoveredAt: input.discoveredAt || null,
    highlights: cleanHighlights(input.highlights),
    linkStatus: input.linkStatus,
  };
}

export function buildItem(input: ItemInput, now: number = Date.now()): SavedItem {
  return {
    id: newId(),
    ...resolveFields(input),
    savedAt: now,
    updatedAt: now,
    lastViewedAt: null,
    viewCount: 0,
  };
}

export function applyEdit(item: SavedItem, input: ItemInput, now: number = Date.now()): SavedItem {
  return { ...item, ...resolveFields(input), updatedAt: now };
}

export function itemToInput(item: SavedItem): ItemInput {
  return {
    url: item.url,
    title: item.titleSource === 'manual' ? item.title : item.titleSource === 'extracted' ? (item.sourceMetadata?.title ?? '') : '',
    platform: item.platform,
    contentType: item.contentType,
    description: item.description,
    sourceMetadata: item.sourceMetadata,
    notes: item.notes,
    saveContext: item.saveContext,
    tags: item.tags,
    collectionId: item.collectionId,
    discoveredAt: item.discoveredAt,
    highlights: item.highlights,
    linkStatus: item.linkStatus,
  };
}

export function findDuplicate(items: SavedItem[], url: string, excludeId?: string): SavedItem | undefined {
  const key = normalizeUrl(url);
  return items.find((i) => i.id !== excludeId && i.normalizedUrl === key);
}
