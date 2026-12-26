ALTER TABLE payments ADD COLUMN IF NOT EXISTS chain TEXT NOT NULL DEFAULT 'solana';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer TEXT;

CREATE TABLE IF NOT EXISTS payment_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  chain TEXT NOT NULL,
  tx_id TEXT NOT NULL,
  payer TEXT NOT NULL,
  message TEXT NOT NULL,
  tier TEXT NOT NULL,
  asset TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  usd_price DOUBLE PRECISION,
  expires_at DOUBLE PRECISION NOT NULL,
  used_at DOUBLE PRECISION
);

CREATE INDEX IF NOT EXISTS ix_payment_challenges_user ON payment_challenges(user_id, expires_at);
