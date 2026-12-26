ALTER TABLE users ADD COLUMN IF NOT EXISTS trial_started_at DOUBLE PRECISION;
ALTER TABLE users ADD COLUMN IF NOT EXISTS trial_expires_at DOUBLE PRECISION;
ALTER TABLE users ADD COLUMN IF NOT EXISTS requirements_accepted_at DOUBLE PRECISION;

UPDATE users
SET trial_started_at = created_at,
    trial_expires_at = created_at + 2592000
WHERE is_demo = FALSE
  AND trial_started_at IS NULL;

ALTER TABLE bots ADD COLUMN IF NOT EXISTS host_fingerprint TEXT;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS bound_instance_id TEXT;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS bound_ip TEXT;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS sharing_paused BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS sharing_reason TEXT;

ALTER TABLE heartbeats ADD COLUMN IF NOT EXISTS instance_id TEXT;
ALTER TABLE heartbeats ADD COLUMN IF NOT EXISTS host_fingerprint TEXT;
ALTER TABLE heartbeats ADD COLUMN IF NOT EXISTS source_ip TEXT;

CREATE TABLE IF NOT EXISTS trial_history (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  user_id TEXT,
  created_at DOUBLE PRECISION NOT NULL,
  UNIQUE (kind, value)
);

INSERT INTO trial_history (id, kind, value, user_id, created_at)
SELECT 'email:' || email, 'email', email, id, created_at
FROM users
WHERE is_demo = FALSE
ON CONFLICT (kind, value) DO NOTHING;

INSERT INTO trial_history (id, kind, value, user_id, created_at)
SELECT
  'wallet:' || chain || ':' || CASE
    WHEN chain IN ('base', 'ethereum', 'arbitrum', 'worldchain', 'bnb', 'polygon', 'optimism', 'avalanche') THEN lower(address)
    WHEN chain = 'bitcoin' AND (address LIKE 'bc1%' OR address LIKE 'BC1%') THEN lower(address)
    ELSE address
  END,
  'wallet',
  chain || ':' || CASE
    WHEN chain IN ('base', 'ethereum', 'arbitrum', 'worldchain', 'bnb', 'polygon', 'optimism', 'avalanche') THEN lower(address)
    WHEN chain = 'bitcoin' AND (address LIKE 'bc1%' OR address LIKE 'BC1%') THEN lower(address)
    ELSE address
  END,
  user_id,
  created_at
FROM wallets
ON CONFLICT (kind, value) DO NOTHING;

CREATE INDEX IF NOT EXISTS ix_trial_history_user ON trial_history(user_id);
CREATE INDEX IF NOT EXISTS ix_heartbeats_share ON heartbeats(bot_id, ts);
