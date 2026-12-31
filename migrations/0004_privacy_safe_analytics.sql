-- First-party, opt-in, privacy-minimised usage counters.
-- Installation IDs are random client-generated UUIDs. Only their SHA-256 hashes
-- are stored. No IP address, URL, saved content, email or name is recorded here.

ALTER TABLE workspaces ADD COLUMN first_item_saved_at INTEGER;

UPDATE workspaces
SET first_item_saved_at = (
  SELECT MIN(updated_at)
  FROM library_records
  WHERE library_records.workspace_id = workspaces.id
    AND library_records.record_type = 'item'
)
WHERE first_item_saved_at IS NULL
  AND EXISTS (
    SELECT 1 FROM library_records
    WHERE library_records.workspace_id = workspaces.id
      AND library_records.record_type = 'item'
  );

CREATE TABLE IF NOT EXISTS analytics_installations (
  installation_hash TEXT PRIMARY KEY NOT NULL CHECK (length(installation_hash) = 64),
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_installations (
  workspace_id TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, installation_hash),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  FOREIGN KEY (installation_hash) REFERENCES analytics_installations(installation_hash) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_activity_daily (
  workspace_id TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  activity_date TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, installation_hash, activity_date),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  FOREIGN KEY (installation_hash) REFERENCES analytics_installations(installation_hash) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workspace_installations_identity
  ON workspace_installations (installation_hash);

CREATE INDEX IF NOT EXISTS idx_workspace_activity_recent
  ON workspace_activity_daily (last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_activity_installation
  ON workspace_activity_daily (installation_hash, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS analytics_maintenance (
  maintenance_key TEXT PRIMARY KEY NOT NULL,
  last_run_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO analytics_maintenance (maintenance_key, last_run_at)
VALUES ('retention', 0);
