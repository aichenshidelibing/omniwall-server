-- Recreate recent_images with composite primary key (mode, url)
-- so different query/source modes do not overwrite each other's dedup records.
CREATE TABLE IF NOT EXISTS recent_images_v2 (
  mode TEXT NOT NULL DEFAULT 'random',
  url TEXT NOT NULL,
  source TEXT,
  query TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (mode, url)
);
INSERT OR IGNORE INTO recent_images_v2 (mode, url, source, query, created_at, expires_at)
  SELECT mode, url, source, query, created_at, expires_at FROM recent_images;
DROP TABLE recent_images;
ALTER TABLE recent_images_v2 RENAME TO recent_images;
CREATE INDEX IF NOT EXISTS idx_recent_images_expiry ON recent_images(expires_at);
CREATE INDEX IF NOT EXISTS idx_recent_images_mode_expiry ON recent_images(mode, expires_at);
