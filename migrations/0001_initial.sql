-- ThreadLens durable workspaces and per-library records.
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  onboarding_completed_at INTEGER,
  onboarding_focus TEXT,
  paywall_dismissed_until INTEGER,
  plus_interest_at INTEGER
);

CREATE TABLE IF NOT EXISTS library_records (
  workspace_id TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('item', 'collection', 'relation', 'settings', 'history')),
  record_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, record_type, record_id),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_library_records_workspace_updated
  ON library_records (workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_library_records_workspace_type
  ON library_records (workspace_id, record_type);
