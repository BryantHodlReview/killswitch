CREATE TABLE IF NOT EXISTS bot_alert_channels (
  bot_id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  discord_webhook_url TEXT,
  telegram_bot_token TEXT,
  telegram_chat_id TEXT,
  note TEXT,
  updated_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS account_alert_channels (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  discord_webhook_url TEXT,
  telegram_bot_token TEXT,
  telegram_chat_id TEXT,
  note TEXT,
  updated_at DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_bot_alert_channels_user ON bot_alert_channels(user_id);

ALTER TABLE bots ADD COLUMN IF NOT EXISTS drain_velocity_threshold_pct DOUBLE PRECISION NOT NULL DEFAULT 35;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS auto_trip_on_stale BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS auto_trip_on_drain BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS auto_trip_on_threat_graph_critical BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS defense_paused BOOLEAN NOT NULL DEFAULT FALSE;
