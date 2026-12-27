-- Only adds a table, so the M4 code keeps working next to it.
-- "status" is pending (being stored), ready (not sent yet), sent, or expired (being removed).
CREATE TABLE files (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_files_conversation ON files (conversation_id);
CREATE INDEX idx_files_unsent ON files (created_at) WHERE status <> 'sent';
