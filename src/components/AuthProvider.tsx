import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  loadOrCreateThreadLensAccount,
  supabase,
  updateThreadLensAccount,
  type ThreadLensAccount,
} from '../services/supabase';

interface AuthContextValue {
  configured: boolean;
  ready: boolean;
  accountReady: boolean;
  isRecoveringPassword: boolean;
  session: Session | null;
  user: User | null;
  account: ThreadLensAccount | null;
  error: string;
  clearError(): void;
  signUp(email: string, password: string): Promise<{ confirmationRequired: boolean }>;
  signIn(email: string, password: string): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  signOut(): Promise<void>;
  updateAccount(patch: Partial<Pick<ThreadLensAccount, 'display_name' | 'onboarding_focus' | 'shelf_name' | 'onboarding_completed_at'>>): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<ThreadLensAccount | null>(null);
  const [ready, setReady] = useState(!isSupabaseConfigured);
  const [accountReady, setAccountReady] = useState(!isSupabaseConfigured);
  const [isRecoveringPassword, setIsRecoveringPassword] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) {
      setReady(true);
      setAccountReady(true);
      return;
    }

    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') setIsRecoveringPassword(true);
      if (event === 'SIGNED_OUT') setIsRecoveringPassword(false);
      setSession(nextSession);
      if (!nextSession) {
        setAccount(null);
        setAccountReady(true);
      } else {
        setAccountReady(false);
      }
    });

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError('Impossible de restaurer la session. Reconnecte-toi.');
      setSession(data.session);
      setReady(true);
      setAccountReady(!data.session);
    }).catch(() => {
      if (!active) return;
      setSession(null);
      setReady(true);
      setAccountReady(true);
      setError('La session sécurisée n’a pas pu être restaurée.');
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user) {
      setAccount(null);
      setAccountReady(true);
      return;
    }

    let active = true;
    setAccountReady(false);
    void loadOrCreateThreadLensAccount(
      session.user.id,
      String(session.user.user_metadata?.display_name || session.user.email || ''),
    ).then((profile) => {
      if (!active) return;
      setAccount(profile);
      setAccountReady(true);
      setError('');
    }).catch((cause: unknown) => {
      if (!active) return;
      setAccountReady(true);
      setError(cause instanceof Error
        ? 'Compte connecté, mais le profil ThreadLens est inaccessible : ' + cause.message
        : 'Impossible de charger le profil ThreadLens.');
    });

    return () => { active = false; };
  }, [session?.user?.id]);

  const value = useMemo<AuthContextValue>(() => ({
    configured: isSupabaseConfigured,
    ready,
    accountReady,
    isRecoveringPassword,
    session,
    user: session?.user ?? null,
    account,
    error,
    clearError: () => setError(''),
    async signUp(email, password) {
      if (!supabase) throw new Error('Supabase n’est pas configuré.');
      const { data, error: authError } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: { emailRedirectTo: window.location.origin + '/' },
      });
      if (authError) throw authError;
      return { confirmationRequired: !data.session };
    },
    async signIn(email, password) {
      if (!supabase) throw new Error('Supabase n’est pas configuré.');
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (authError) throw authError;
      setError('');
    },
    async sendPasswordReset(email) {
      if (!supabase) throw new Error('Supabase n’est pas configuré.');
      const { error: authError } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        { redirectTo: window.location.origin + '/#/reset-password' },
      );
      if (authError) throw authError;
    },
    async updatePassword(password) {
      if (!supabase) throw new Error('Supabase n’est pas configuré.');
      const { error: authError } = await supabase.auth.updateUser({ password });
      if (authError) throw authError;
      setIsRecoveringPassword(false);
    },
    async signOut() {
      if (!supabase) return;
      const { error: authError } = await supabase.auth.signOut();
      if (authError) throw authError;
      setSession(null);
      setAccount(null);
      setIsRecoveringPassword(false);
    },
    async updateAccount(patch) {
      if (!session?.user) throw new Error('Connecte-toi pour modifier ton compte.');
      const updated = await updateThreadLensAccount(session.user.id, patch);
      setAccount(updated);
    },
  }), [ready, accountReady, isRecoveringPassword, session, account, error]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth doit être utilisé dans <AuthProvider>.');
  return context;
}
