-- ThreadLens account profile storage.
-- This migration belongs to a dedicated ThreadLens Supabase project.
-- Never apply it to the shared EcoleOS production project.

CREATE TABLE IF NOT EXISTS public.threadlens_accounts (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '',
  onboarding_focus TEXT,
  shelf_name TEXT,
  onboarding_completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT threadlens_accounts_display_name_length
    CHECK (char_length(display_name) <= 80),
  CONSTRAINT threadlens_accounts_focus_length
    CHECK (onboarding_focus IS NULL OR char_length(onboarding_focus) <= 60),
  CONSTRAINT threadlens_accounts_shelf_name_length
    CHECK (shelf_name IS NULL OR char_length(shelf_name) <= 50)
);

ALTER TABLE public.threadlens_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.threadlens_accounts FORCE ROW LEVEL SECURITY;

-- Explicit Data API exposure is required for projects with automatic table
-- exposure disabled. RLS remains the row-level boundary.
REVOKE ALL ON TABLE public.threadlens_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.threadlens_accounts TO authenticated;

DROP POLICY IF EXISTS threadlens_accounts_select_own ON public.threadlens_accounts;
CREATE POLICY threadlens_accounts_select_own
  ON public.threadlens_accounts
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS threadlens_accounts_insert_own ON public.threadlens_accounts;
CREATE POLICY threadlens_accounts_insert_own
  ON public.threadlens_accounts
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS threadlens_accounts_update_own ON public.threadlens_accounts;
CREATE POLICY threadlens_accounts_update_own
  ON public.threadlens_accounts
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS idx_threadlens_accounts_updated_at
  ON public.threadlens_accounts (updated_at DESC);

COMMENT ON TABLE public.threadlens_accounts IS
  'ThreadLens-only account profile and onboarding preferences. One row per Supabase Auth user; no library URLs or saved content.';
