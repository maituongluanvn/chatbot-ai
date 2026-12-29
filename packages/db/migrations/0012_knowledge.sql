-- Only adds tables and one nullable column, so the code before the knowledge base keeps working.
-- Metadata only: the file, its text and its passages stay in R2 and the index (rule 1).
CREATE TABLE knowledge_bases (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX idx_knowledge_bases_user ON knowledge_bases (user_id, updated_at);
CREATE INDEX idx_knowledge_bases_deleted ON knowledge_bases (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE documents (
  id TEXT PRIMARY KEY NOT NULL,
  knowledge_base_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  -- waiting, indexing, ready or failed.
  status TEXT NOT NULL,
  error TEXT,
  -- How many passages the index holds for it.
  chunks INTEGER NOT NULL DEFAULT 0,
  source_url TEXT,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX idx_documents_base ON documents (knowledge_base_id);
CREATE INDEX idx_documents_user ON documents (user_id);
CREATE INDEX idx_documents_deleted ON documents (deleted_at) WHERE deleted_at IS NOT NULL;

ALTER TABLE conversations ADD COLUMN knowledge_base_id TEXT;
