-- Only adds a table, so the M7 code keeps working next to it and ignores it.
-- The AI Gateway connection that the admin site saves. Always exactly one row, which is never
-- deleted: "version" must keep growing, so that a test never counts for a later connection.
-- "environment" follows the values of the deployment. The token is encrypted (connection.ts).
CREATE TABLE ai_connection (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
  mode TEXT DEFAULT 'environment' NOT NULL CHECK (mode IN ('environment', 'binding', 'token')),
  account_id TEXT,
  gateway_id TEXT,
  token_encrypted TEXT,
  token_last4 TEXT,
  version INTEGER DEFAULT 1 NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT INTO ai_connection (id, updated_at) VALUES (1, unixepoch() * 1000);
