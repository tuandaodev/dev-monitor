CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'telegram',
  bot_token TEXT NOT NULL,          -- write-only: never returned by any endpoint
  chat_id TEXT NOT NULL,
  last_error TEXT,
  last_sent_at INTEGER
);

CREATE TABLE monitors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'GET',
  expect TEXT NOT NULL DEFAULT '200',
  keyword TEXT,
  interval_min INTEGER NOT NULL DEFAULT 5,
  fail_threshold INTEGER NOT NULL DEFAULT 3,
  timeout_s INTEGER NOT NULL DEFAULT 10,
  enabled INTEGER NOT NULL DEFAULT 1,
  channel_ids TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  fails INTEGER NOT NULL DEFAULT 0,
  alerted INTEGER NOT NULL DEFAULT 0,
  history TEXT NOT NULL DEFAULT '',   -- last 30 results, one char each: u = up, d = down
  last_checked_at INTEGER,
  last_error TEXT
);

CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  hash TEXT NOT NULL UNIQUE,        -- SHA-256 of the key; the key itself is never stored
  hint TEXT NOT NULL,               -- first 4 and last 4 characters, for display
  channel_ids TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
