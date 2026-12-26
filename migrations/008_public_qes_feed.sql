CREATE TABLE IF NOT EXISTS public_qes_feed (
  id TEXT PRIMARY KEY,
  chain TEXT NOT NULL,
  address_masked TEXT NOT NULL,
  risk_level TEXT NOT NULL,
  pubkey_exposed BOOLEAN NOT NULL,
  summary TEXT NOT NULL,
  scanned_at TEXT NOT NULL,
  created_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS public_qes_feed_stats (
  id INTEGER PRIMARY KEY,
  total_recorded INTEGER NOT NULL DEFAULT 0
);

INSERT INTO public_qes_feed_stats (id, total_recorded)
VALUES (1, 0)
ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS ix_public_qes_feed_created ON public_qes_feed(created_at DESC);
