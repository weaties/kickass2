-- Stage-transition log: the source for time-in-stage, throughput and latency reports.
CREATE TABLE IF NOT EXISTS transitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL,
  issue_number INTEGER,
  title TEXT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor TEXT,
  at TEXT NOT NULL            -- ISO 8601 UTC
);
CREATE INDEX IF NOT EXISTS idx_transitions_item ON transitions (item_id, at);
CREATE INDEX IF NOT EXISTS idx_transitions_at ON transitions (at);
