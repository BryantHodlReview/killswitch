CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  seq INTEGER NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL,
  created_at DOUBLE PRECISION NOT NULL,
  created_at_text TEXT NOT NULL,
  event_type TEXT NOT NULL,
  redacted_summary TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_audit_owner_seq ON audit_logs ((coalesce(user_id, 'system')), seq);
CREATE INDEX IF NOT EXISTS ix_audit_user_created ON audit_logs(user_id, created_at);
