-- Only adds tables, so the M2 code keeps working next to it.
CREATE TABLE models (
  id TEXT PRIMARY KEY NOT NULL,
  provider_model_id TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  enabled INTEGER DEFAULT 0 NOT NULL,
  supports_tools INTEGER DEFAULT 0 NOT NULL,
  supports_images INTEGER DEFAULT 0 NOT NULL,
  context_tokens INTEGER NOT NULL,
  max_output_tokens INTEGER NOT NULL,
  reasoning_effort TEXT,
  input_price REAL NOT NULL,
  output_price REAL NOT NULL,
  fallback_model_id TEXT REFERENCES models(id),
  health TEXT DEFAULT 'untested' NOT NULL,
  last_tested_at INTEGER,
  last_latency_ms INTEGER,
  last_error TEXT
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  before TEXT,
  after TEXT,
  at INTEGER NOT NULL
);

-- Context sizes and prices (USD for a million tokens) are from each model's page in the
-- Cloudflare docs, read on 2026-12-27. The pages state no output limit, so 8192 is ours.
-- Only the default is enabled: it has answered in production. An admin tests the others
-- first. DeepSeek and GLM need the Workers Paid plan or prepaid AI Gateway credits.
INSERT INTO models (id, provider_model_id, label, description, enabled, supports_tools,
  supports_images, context_tokens, max_output_tokens, reasoning_effort, input_price,
  output_price, fallback_model_id, health) VALUES
  ('gemma-4-26b-a4b-it', '@cf/google/gemma-4-26b-a4b-it', 'Gemma 4 26B',
   'Fast and low cost', 0, 1, 1, 256000, 8192, NULL, 0.10, 0.30, NULL, 'untested'),
  ('gpt-oss-120b', '@cf/openai/gpt-oss-120b', 'GPT-OSS 120B',
   'General purpose', 1, 1, 0, 128000, 8192, 'medium', 0.35, 0.75, 'gemma-4-26b-a4b-it', 'ok'),
  ('qwen3.8-27b', '@cf/qwen/qwen3.8-27b', 'Qwen 3.8 27B',
   'Reasoning and code', 0, 1, 1, 262144, 8192, 'medium', 0.45, 3.20, NULL, 'untested'),
  ('deepseek-v4.1-flash-1214', '@cf/deepseek-ai/deepseek-v4.1-flash-1214', 'DeepSeek V4.1 Flash',
   'Long documents', 0, 1, 1, 1048576, 8192, 'low', 0.30, 1.20, NULL, 'untested'),
  ('glm-5.3', '@cf/zai-org/glm-5.3', 'GLM 5.3',
   'Hard problems', 0, 1, 0, 1048576, 8192, 'low', 1.40, 4.40, NULL, 'untested');

INSERT INTO settings (key, value, updated_at) VALUES
  ('default_model_id', 'gpt-oss-120b', unixepoch() * 1000);
