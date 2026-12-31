import type { Collection, Relation, SavedItem, SearchHistoryEntry, Settings } from '../models';
import type { BillingCatalogue, BillingStatus } from '../billing/plans';

export interface WorkspaceCredentials {
  id: string;
  token: string;
}

export interface WorkspaceProfile {
  id: string;
  createdAt: number;
  onboardingCompletedAt: number | null;
  onboardingFocus: string | null;
  paywallDismissedUntil: number | null;
  plusInterestAt: number | null;
}

export interface CloudLibrary {
  items: SavedItem[];
  collections: Collection[];
  relations: Relation[];
  settings: Settings;
  history: SearchHistoryEntry[];
}

export type CloudRecordType = 'item' | 'collection' | 'relation' | 'settings' | 'history';

export interface CloudRecord {
  type: CloudRecordType;
  id: string;
  data: SavedItem | Collection | Relation | Settings | SearchHistoryEntry[];
}

const API_BASE = (import.meta.env.VITE_METADATA_API_BASE_URL || '').replace(/\/+$/, '');

let workspaceInstallationId: string | null = null;
let workspaceAuthToken: string | null = null;

/** Session JWT takes precedence over legacy per-workspace tokens. */
export function setWorkspaceAuthToken(value: string | null): void {
  workspaceAuthToken = value;
}

/** Configure uniquement un identifiant aléatoire de première partie après consentement. */
export function setWorkspaceInstallationId(value: string | null): void {
  workspaceInstallationId = value;
}

async function request<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; credentials?: WorkspaceCredentials; body?: unknown; installationId?: string | null } = {},
): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set('content-type', 'application/json');
  const bearerToken = workspaceAuthToken || options.credentials?.token;
  if (bearerToken) headers.set('authorization', 'Bearer ' + bearerToken);
  const installationId = options.installationId === undefined ? workspaceInstallationId : options.installationId;
  if (installationId) headers.set('x-threadlens-installation-id', installationId);

  let response: Response;
  try {
    response = await fetch(API_BASE + path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new Error('Le serveur ThreadLens est injoignable. Vérifie ta connexion puis réessaie.');
  }

  let payload: Record<string, unknown> = {};
  try { payload = await response.json() as Record<string, unknown>; } catch { /* réponse sans JSON */ }
  if (!response.ok) {
    const message = typeof payload.error === 'string' ? payload.error : 'La synchronisation ThreadLens a échoué.';
    throw new Error(message);
  }
  return payload as T;
}

export async function linkWorkspaceToSupabase(legacyToken: string): Promise<{ credentials: WorkspaceCredentials; profile: WorkspaceProfile }> {
  return request<{ credentials: WorkspaceCredentials; profile: WorkspaceProfile }>('/api/workspace/link', {
    method: 'POST',
    body: { legacyToken: legacyToken.trim() },
  });
}

export async function createWorkspace(): Promise<{ credentials: WorkspaceCredentials; profile: WorkspaceProfile }> {
  return request<{ credentials: WorkspaceCredentials; profile: WorkspaceProfile }>('/api/workspace/create', { method: 'POST', body: {} });
}

export async function accessWorkspace(token: string): Promise<{ credentials: WorkspaceCredentials; profile: WorkspaceProfile }> {
  return request<{ credentials: WorkspaceCredentials; profile: WorkspaceProfile }>('/api/workspace/access', { method: 'POST', body: { token: token.trim() } });
}

export async function loadWorkspaceProfile(credentials: WorkspaceCredentials): Promise<WorkspaceProfile> {
  const result = await request<{ profile: WorkspaceProfile }>('/api/workspace', { credentials });
  return result.profile;
}

export async function updateWorkspaceProfile(
  credentials: WorkspaceCredentials,
  patch: { onboardingFocus?: string; onboardingCompleted?: boolean; paywallDismissedUntil?: number; plusInterest?: boolean },
): Promise<WorkspaceProfile> {
  const result = await request<{ profile: WorkspaceProfile }>('/api/workspace', { method: 'PATCH', credentials, body: patch });
  return result.profile;
}

export async function loadCloudLibrary(credentials: WorkspaceCredentials): Promise<CloudLibrary> {
  const result = await request<{ library: CloudLibrary }>('/api/library', { credentials });
  return result.library;
}

export async function replaceCloudLibrary(credentials: WorkspaceCredentials, library: CloudLibrary): Promise<void> {
  await request('/api/library/replace', { method: 'POST', credentials, body: library });
}

export async function syncCloudRecords(
  credentials: WorkspaceCredentials,
  upsert: CloudRecord[] = [],
  remove: Array<{ type: CloudRecordType; id: string }> = [],
): Promise<void> {
  if (upsert.length === 0 && remove.length === 0) return;
  await request('/api/library/sync', { method: 'POST', credentials, body: { upsert, remove } });
}

export async function deleteCloudLibrary(credentials: WorkspaceCredentials): Promise<void> {
  await request('/api/library', { method: 'DELETE', credentials });
}

export async function deleteCloudWorkspace(credentials: WorkspaceCredentials): Promise<void> {
  await request('/api/workspace', { method: 'DELETE', credentials });
}

export async function loadBillingStatus(credentials: WorkspaceCredentials): Promise<BillingStatus> {
  const result = await request<{ billing: BillingStatus }>('/api/billing/status', { credentials });
  return result.billing;
}

export async function getBillingCatalogue(): Promise<BillingCatalogue> {
  return request<BillingCatalogue>('/api/billing/plans');
}

export async function createSasPayCheckout(
  credentials: WorkspaceCredentials,
  details: { plan: 'plus' | 'pro'; customerName: string; customerEmail: string },
): Promise<{ payment: { id: string; status: string; checkoutUrl: string; amountXof: number; currency: 'XOF'; reused: boolean } }> {
  return request('/api/billing/checkout', { method: 'POST', credentials, body: details });
}

export async function confirmSasPayCheckout(
  credentials: WorkspaceCredentials,
  checkoutId: string,
): Promise<{ payment: { id: string; status: string }; billing?: BillingStatus }> {
  return request('/api/billing/confirm', { method: 'POST', credentials, body: { checkoutId } });
}

export function hasLibraryData(library: CloudLibrary): boolean {
  return library.items.length > 0 || library.collections.length > 0 || library.relations.length > 0 ||
    library.history.length > 0 || JSON.stringify(library.settings) !== JSON.stringify({ viewMode: 'cards', saveSearchHistory: true, theme: 'light' });
}

export function recordsForLibrary(library: CloudLibrary): CloudRecord[] {
  return [
    ...library.items.map((data) => ({ type: 'item' as const, id: data.id, data })),
    ...library.collections.map((data) => ({ type: 'collection' as const, id: data.id, data })),
    ...library.relations.map((data) => ({ type: 'relation' as const, id: data.id, data })),
    { type: 'settings', id: 'settings', data: library.settings },
    { type: 'history', id: 'history', data: library.history },
  ];
}

/** Efface côté serveur toute la mesure associée à cette installation consentante. */
export async function forgetAnalyticsIdentity(credentials: WorkspaceCredentials, installationId: string): Promise<void> {
  await request('/api/analytics/consent', { method: 'DELETE', credentials, installationId });
}
