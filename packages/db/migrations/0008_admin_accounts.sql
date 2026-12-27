-- Only adds a table, so the M8 code keeps working next to it and ignores it.
-- The people who can sign in to the admin site, next to the built-in "admin", which has no row and
-- is always an owner. They are not users of the chat app. The server makes every password at
-- random, which is why a fast hash is enough here (admin-accounts.ts).
CREATE TABLE admin_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'support', 'viewer')),
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
