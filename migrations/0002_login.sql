-- One admin account, created by whoever opens the site first.
CREATE TABLE admins (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  username TEXT NOT NULL,
  pass_hash TEXT NOT NULL,          -- PBKDF2-SHA256, hex
  salt TEXT NOT NULL,               -- hex
  iterations INTEGER NOT NULL,
  failed INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,            -- SHA-256 of the cookie value; the cookie itself is never stored
  expires_at INTEGER NOT NULL
);
