CREATE TABLE IF NOT EXISTS sync_state (
  k TEXT PRIMARY KEY,
  v INTEGER NOT NULL
);
INSERT OR IGNORE INTO sync_state (k, v) VALUES ('seq', 0);

CREATE TABLE IF NOT EXISTS sync_rows (
  entity TEXT NOT NULL,
  id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  device_id TEXT NOT NULL,
  payload_b64 TEXT NOT NULL,
  PRIMARY KEY (entity, id)
);
CREATE INDEX IF NOT EXISTS idx_sync_rows_seq ON sync_rows(seq);

CREATE TABLE IF NOT EXISTS sync_attachments (
  name TEXT PRIMARY KEY,
  chunks INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_attachment_chunks (
  name TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (name, chunk_index)
);
