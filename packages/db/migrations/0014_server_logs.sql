-- Only adds a table, so the old code keeps working next to the new code (#87).
-- Server log events for the admin Logs page. IDs, model, tokens, latency and error names
-- only; never message text or secrets.
CREATE TABLE server_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  event TEXT NOT NULL,
  request_id TEXT,
  fields TEXT NOT NULL
);
CREATE INDEX idx_server_logs_at ON server_logs (at);
CREATE INDEX idx_server_logs_request ON server_logs (request_id);
CREATE INDEX idx_server_logs_level_at ON server_logs (level, at);
CREATE INDEX idx_server_logs_event_at ON server_logs (event, at);
