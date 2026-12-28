CREATE TABLE IF NOT EXISTS source_monitor_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  day TEXT NOT NULL,
  configured INTEGER NOT NULL DEFAULT 1,
  reachable INTEGER NOT NULL DEFAULT 0,
  status_code INTEGER,
  latency_ms INTEGER,
  error TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_source_monitor_day_source ON source_monitor_logs(day, source, checked_at DESC);

ALTER TABLE api_keys ADD COLUMN daily_limit INTEGER;
ALTER TABLE api_keys ADD COLUMN allowed_sources TEXT NOT NULL DEFAULT '[]';
ALTER TABLE api_keys ADD COLUMN allowed_origins TEXT NOT NULL DEFAULT '[]';
ALTER TABLE api_keys ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE api_keys ADD COLUMN request_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE api_keys ADD COLUMN last_used_ip TEXT NOT NULL DEFAULT '';
ALTER TABLE api_keys ADD COLUMN applicant_contact TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS api_key_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_code TEXT NOT NULL UNIQUE,
  applicant_name TEXT NOT NULL,
  contact TEXT NOT NULL,
  website TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL,
  requested_duration_days INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'pending',
  review_note TEXT NOT NULL DEFAULT '',
  issued_key_id INTEGER,
  issued_key_ciphertext TEXT,
  claim_token_hash TEXT NOT NULL,
  claimed_at TEXT,
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_key_apps_status ON api_key_applications(status, created_at DESC);
