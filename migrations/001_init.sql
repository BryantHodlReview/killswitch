CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at DOUBLE PRECISION NOT NULL,
  created_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  alert_webhook_url TEXT,
  alert_format TEXT NOT NULL DEFAULT 'generic',
  telegram_chat_id TEXT,
  kill_switch_url TEXT,
  kill_switch_secret TEXT NOT NULL,
  alert_cooldown_s INTEGER NOT NULL DEFAULT 900
);

CREATE TABLE IF NOT EXISTS bots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  label TEXT,
  token TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  timeout_s DOUBLE PRECISION NOT NULL DEFAULT 300,
  spam_window_s DOUBLE PRECISION NOT NULL DEFAULT 600,
  spam_threshold INTEGER NOT NULL DEFAULT 3,
  expect_heartbeats BOOLEAN NOT NULL DEFAULT TRUE,
  reported_status TEXT,
  reported_message TEXT,
  last_heartbeat DOUBLE PRECISION,
  registered_at DOUBLE PRECISION NOT NULL,
  spam_active BOOLEAN NOT NULL DEFAULT FALSE,
  kill_switch TEXT NOT NULL DEFAULT 'disarmed',
  kill_switch_reason TEXT,
  kill_switch_at DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'pending',
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS bot_rules (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id),
  rule TEXT NOT NULL,
  op TEXT,
  threshold TEXT,
  expect TEXT,
  severity TEXT NOT NULL DEFAULT 'warning'
);

CREATE TABLE IF NOT EXISTS heartbeats (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id),
  ts DOUBLE PRECISION NOT NULL,
  status TEXT,
  message TEXT,
  source TEXT
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id),
  ts DOUBLE PRECISION NOT NULL,
  kind TEXT,
  message TEXT,
  fingerprint TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rule_results (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL REFERENCES bots(id),
  ts DOUBLE PRECISION NOT NULL,
  rule TEXT NOT NULL,
  severity TEXT,
  passed BOOLEAN NOT NULL,
  observed TEXT,
  expected TEXT,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  bot_id TEXT REFERENCES bots(id),
  bot_name TEXT,
  ts DOUBLE PRECISION NOT NULL,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL,
  message TEXT,
  dedup_key TEXT NOT NULL,
  suppressed BOOLEAN NOT NULL DEFAULT FALSE,
  delivered BOOLEAN NOT NULL DEFAULT FALSE,
  delivery TEXT
);

CREATE TABLE IF NOT EXISTS wallets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  bot_id TEXT REFERENCES bots(id),
  chain TEXT NOT NULL,
  address TEXT NOT NULL,
  max_outflow DOUBLE PRECISION NOT NULL,
  last_check_at DOUBLE PRECISION,
  last_result TEXT,
  created_at DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS ix_bots_user ON bots(user_id);
CREATE INDEX IF NOT EXISTS ix_heartbeats_bot ON heartbeats(bot_id, ts);
CREATE INDEX IF NOT EXISTS ix_events_bot ON events(bot_id, fingerprint, ts);
CREATE INDEX IF NOT EXISTS ix_rules_bot ON rule_results(bot_id, ts);
CREATE INDEX IF NOT EXISTS ix_alerts_user ON alerts(user_id, ts);
CREATE INDEX IF NOT EXISTS ix_alerts_key ON alerts(dedup_key, ts);
CREATE INDEX IF NOT EXISTS ix_wallets_user ON wallets(user_id);
