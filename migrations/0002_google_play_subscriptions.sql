-- Server-verified Google Play subscriptions and one-time legacy library migration tracking.
ALTER TABLE workspaces ADD COLUMN library_migrated_at INTEGER;

CREATE TABLE IF NOT EXISTS workspace_subscriptions (
  workspace_id TEXT PRIMARY KEY NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('plus', 'pro')),
  product_id TEXT NOT NULL,
  purchase_token_hash TEXT NOT NULL UNIQUE,
  purchase_token_encrypted TEXT NOT NULL,
  subscription_state TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  auto_renewing INTEGER NOT NULL DEFAULT 0,
  order_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_expiry
  ON workspace_subscriptions (expires_at_ms);
