-- Only adds, so the code before projects keeps working next to it and ignores it.
-- Projects group chats (#34). Metadata only: the instructions and memory of a project live in
-- its own Durable Object (ProjectStore), never here.
CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  uses_memory INTEGER NOT NULL DEFAULT 1,
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  -- Set while a delete is unfinished. The row goes once its Durable Object is clear.
  deleted_at INTEGER
);
CREATE INDEX idx_projects_user ON projects (user_id, updated_at);
CREATE INDEX idx_projects_deleted ON projects (deleted_at) WHERE deleted_at IS NOT NULL;
-- Null for a chat outside any project. No foreign key, as with conversations.user_id.
ALTER TABLE conversations ADD COLUMN project_id TEXT;
CREATE INDEX idx_conversations_project ON conversations (project_id) WHERE project_id IS NOT NULL;
