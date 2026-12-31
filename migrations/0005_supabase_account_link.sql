-- Link existing D1 workspaces to a verified Supabase Auth user.
-- The unique index guarantees one ThreadLens workspace per Supabase user.
ALTER TABLE workspaces ADD COLUMN supabase_user_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspaces_supabase_user_id
  ON workspaces (supabase_user_id)
  WHERE supabase_user_id IS NOT NULL;
