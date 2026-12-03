-- D1 schema for ahnafakil.com (apply with: npx wrangler d1 migrations apply ahnafakil --remote)

-- Page views: one row per day (America/Detroit) per page path.
CREATE TABLE IF NOT EXISTS pageviews (
  day   TEXT    NOT NULL,           -- YYYY-MM-DD
  path  TEXT    NOT NULL,           -- e.g. /blog/my-post/
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
) WITHOUT ROWID;

-- Contact form messages (Studio → Messages).
CREATE TABLE IF NOT EXISTS messages (
  id         TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,         -- ISO 8601 UTC
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  subject    TEXT NOT NULL,
  message    TEXT NOT NULL,
  read       INTEGER NOT NULL DEFAULT 0,
  notified   INTEGER NOT NULL DEFAULT 0  -- 1 once the email notification was handed to Email Sending
);
CREATE INDEX IF NOT EXISTS messages_created_at ON messages (created_at);

-- Contact form rate limit: salted hash of visitor IP + day, per hour bucket. No raw IPs.
CREATE TABLE IF NOT EXISTS contact_rate (
  key   TEXT    NOT NULL,
  hour  INTEGER NOT NULL,           -- floor(epoch_ms / 3600000)
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, hour)
) WITHOUT ROWID;

-- Uptime checks from the jobs Worker (every 15 minutes, kept 35 days).
CREATE TABLE IF NOT EXISTS uptime (
  t      TEXT    PRIMARY KEY,       -- ISO 8601 UTC
  ok     INTEGER NOT NULL,
  status INTEGER NOT NULL,
  ms     INTEGER NOT NULL
);

-- Small key/value facts, e.g. key 'ssl' = {"expiresAt": ..., "issuer": ..., "checkedAt": ...}.
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
