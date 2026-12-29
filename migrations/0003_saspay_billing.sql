-- SasPay hosted checkout and manually renewed 30-day entitlements.
-- Payment status is always verified server-to-server before quota increases.
CREATE TABLE IF NOT EXISTS workspace_entitlements (
  workspace_id TEXT PRIMARY KEY NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('plus', 'pro')),
  starts_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'EXPIRED')),
  last_payment_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_payments (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('plus', 'pro')),
  amount_xof INTEGER NOT NULL CHECK (amount_xof >= 200),
  currency TEXT NOT NULL CHECK (currency = 'XOF'),
  status TEXT NOT NULL CHECK (status IN ('CREATING', 'PENDING', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED')),
  provider_checkout_session_id TEXT UNIQUE,
  provider_transaction_id TEXT UNIQUE,
  checkout_url TEXT,
  created_at INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  paid_at_ms INTEGER,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workspace_payments_recent
  ON workspace_payments (workspace_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_one_open_payment
  ON workspace_payments (workspace_id)
  WHERE status IN ('CREATING', 'PENDING');
