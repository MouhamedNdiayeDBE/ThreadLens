import type { Platform, SourceMetadata } from '../models';

const METADATA_API_BASE_URL = (import.meta.env.VITE_METADATA_API_BASE_URL ?? '').replace(/\/+$/, '');

export async function extractPageMetadata(url: string, platform: Platform, signal?: AbortSignal): Promise<SourceMetadata> {
  const response = await fetch(`${METADATA_API_BASE_URL}/api/metadata`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, platform }),
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  });
  const body = await response.json().catch(() => null) as { error?: string } | SourceMetadata | null;
  if (!response.ok) {
    const message = body && 'error' in body && body.error ? body.error : 'Les métadonnées ne sont pas accessibles pour ce lien.';
    throw new Error(message);
  }
  if (!body || !('extractedAt' in body)) throw new Error('Réponse de métadonnées invalide.');
  return body as SourceMetadata;
}
