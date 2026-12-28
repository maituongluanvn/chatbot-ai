-- Only adds, so the code before custom agents keeps working next to it and ignores it.
-- Assistants that users make themselves (#37). The instructions are the user's own settings,
-- not message text. A deleted agent keeps only its name and icon, so its old chats can say who
-- answered there.
CREATE TABLE agents (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  starters TEXT NOT NULL DEFAULT '[]',
  model_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_agents_user ON agents (user_id, updated_at);
-- Null for a chat without an agent. No foreign key, as with conversations.user_id.
ALTER TABLE conversations ADD COLUMN agent_id TEXT;
