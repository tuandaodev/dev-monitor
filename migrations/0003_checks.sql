-- One row per check, kept for 7 days (pruned in checkMonitor).
CREATE TABLE checks (
  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  checked_at INTEGER NOT NULL,
  error TEXT,                       -- NULL = passed
  PRIMARY KEY (monitor_id, checked_at)
) WITHOUT ROWID;
