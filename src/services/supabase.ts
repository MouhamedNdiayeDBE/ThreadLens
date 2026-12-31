import { createClient } from '@supabase/supabase-js';
import * as db from '../storage/db';

const url = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const publishableKey = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();

export const isSupabaseConfigured = Boolean(
  url.startsWith('https://') &&
  url.endsWith('.supabase.co') &&
  publishableKey.startsWith('sb_publishable_'),
);

export const supabase = isSupabaseConfigured
  ? createClient(url, publishableKey, {
      auth: {
        storage: {
          getItem: db.getSupabaseAuthStorageItem,
          setItem: db.setSupabaseAuthStorageItem,
          removeItem: db.removeSupabaseAuthStorageItem,
        },
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;

export interface ThreadLensAccount {
  user_id: string;
  display_name: string;
  onboarding_focus: string | null;
  shelf_name: string | null;
  onboarding_completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function loadOrCreateThreadLensAccount(
  userId: string,
  suggestedName: string,
): Promise<ThreadLensAccount> {
  if (!supabase) throw new Error('Supabase n’est pas configuré pour ThreadLens.');
  const existing = await supabase
    .from('threadlens_accounts')
    .select('user_id, display_name, onboarding_focus, shelf_name, onboarding_completed_at, created_at, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return existing.data as ThreadLensAccount;

  const created = await supabase
    .from('threadlens_accounts')
    .insert({
      user_id: userId,
      display_name: suggestedName.trim().slice(0, 80),
    })
    .select('user_id, display_name, onboarding_focus, shelf_name, onboarding_completed_at, created_at, updated_at')
    .single();

  if (!created.error && created.data) return created.data as ThreadLensAccount;

  // A parallel tab may have created the account row first. Re-read rather than
  // treating a unique-constraint race as an authentication failure.
  if (created.error?.code === '23505') {
    const retry = await supabase
      .from('threadlens_accounts')
      .select('user_id, display_name, onboarding_focus, shelf_name, onboarding_completed_at, created_at, updated_at')
      .eq('user_id', userId)
      .single();
    if (!retry.error && retry.data) return retry.data as ThreadLensAccount;
  }
  throw created.error ?? new Error('Impossible de créer le profil ThreadLens.');
}

export async function updateThreadLensAccount(
  userId: string,
  patch: Partial<Pick<ThreadLensAccount, 'display_name' | 'onboarding_focus' | 'shelf_name' | 'onboarding_completed_at'>>,
): Promise<ThreadLensAccount> {
  if (!supabase) throw new Error('Supabase n’est pas configuré pour ThreadLens.');
  const result = await supabase
    .from('threadlens_accounts')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .select('user_id, display_name, onboarding_focus, shelf_name, onboarding_completed_at, created_at, updated_at')
    .single();
  if (result.error || !result.data) throw result.error ?? new Error('Impossible de sauvegarder le profil.');
  return result.data as ThreadLensAccount;
}
