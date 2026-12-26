CREATE TABLE IF NOT EXISTS threat_graph_edges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  counterparty_address TEXT NOT NULL,
  chain TEXT NOT NULL,
  direction TEXT NOT NULL,
  last_seen_at DOUBLE PRECISION NOT NULL,
  tx_count INTEGER NOT NULL DEFAULT 1,
  UNIQUE (user_id, wallet_id, counterparty_address, chain)
);

CREATE TABLE IF NOT EXISTS flagged_counterparties (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  chain TEXT NOT NULL,
  address TEXT NOT NULL,
  reason TEXT,
  flagged_at DOUBLE PRECISION NOT NULL,
  UNIQUE (user_id, chain, address)
);

CREATE INDEX IF NOT EXISTS ix_threat_graph_edges_user ON threat_graph_edges(user_id, chain);
CREATE INDEX IF NOT EXISTS ix_threat_graph_edges_wallet ON threat_graph_edges(wallet_id);
CREATE INDEX IF NOT EXISTS ix_flagged_counterparties_user ON flagged_counterparties(user_id, chain);

ALTER TABLE bots ADD COLUMN IF NOT EXISTS threat_paused BOOLEAN NOT NULL DEFAULT FALSE;
