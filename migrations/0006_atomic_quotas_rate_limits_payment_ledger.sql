-- Atomic library quota gates, bounded request throttling, and exactly-once SasPay grants.
-- Quota policy began at 2026-12-24T22:02:47Z (commit efc8a8232113921744591a5c132ce8cc324ed1ad).
ALTER TABLE workspaces ADD COLUMN quota_guard_token TEXT;

CREATE TABLE IF NOT EXISTS api_rate_limits (
  rate_key TEXT PRIMARY KEY NOT NULL CHECK (length(rate_key) = 64),
  window_started_at_ms INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 1),
  expires_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limits_expiry
  ON api_rate_limits (expires_at_ms);

CREATE TABLE IF NOT EXISTS workspace_consumed_payments (
  invoice_id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL,
  consumed_at_ms INTEGER NOT NULL,
  FOREIGN KEY (invoice_id) REFERENCES workspace_payments(id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);

-- Existing PAID invoices were already processed by the previous grant path.
-- Mark them consumed so an old confirmation URL can never extend access again.
INSERT OR IGNORE INTO workspace_consumed_payments (invoice_id, workspace_id, consumed_at_ms)
SELECT id, workspace_id, COALESCE(paid_at_ms, created_at)
FROM workspace_payments
WHERE status = 'PAID';
