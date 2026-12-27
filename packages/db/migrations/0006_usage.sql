-- Only adds tables and a column with a default, so the M5 code keeps working next to it.
-- One row for each answer. "status" is reserved while it runs, then completed, aborted or
-- error, or expired when its turn never reported back. Cost is in millionths of a dollar.
CREATE TABLE usage_events (
  request_id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  day TEXT NOT NULL,
  status TEXT NOT NULL,
  is_fallback INTEGER DEFAULT 0 NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cost_micros INTEGER NOT NULL,
  latency_ms INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_usage_events_open ON usage_events (day, user_id) WHERE status = 'reserved';
CREATE INDEX idx_usage_events_created ON usage_events (created_at);

CREATE TABLE usage_daily (
  day TEXT NOT NULL,
  user_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  messages INTEGER NOT NULL,
  failures INTEGER NOT NULL,
  tokens INTEGER NOT NULL,
  cost_micros INTEGER NOT NULL,
  PRIMARY KEY (day, user_id, model_id)
);

-- Only for users whose limits differ from the settings. Null follows the setting.
CREATE TABLE user_quotas (
  user_id TEXT PRIMARY KEY NOT NULL,
  daily_messages INTEGER,
  daily_tokens INTEGER
);

ALTER TABLE models ADD COLUMN failures INTEGER DEFAULT 0 NOT NULL;
