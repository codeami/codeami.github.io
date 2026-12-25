-- The online-clients list: one row per email. No IP address, no cookie id, no raw user agent.
CREATE TABLE IF NOT EXISTS online_clients (
  email       TEXT PRIMARY KEY,
  use_for     TEXT,
  country     TEXT,
  city        TEXT,
  device_type TEXT,
  os          TEXT,
  browser     TEXT,
  screen_size TEXT,
  language    TEXT,
  time_zone   TEXT,
  referrer    TEXT,
  page_url    TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS online_clients_created_at ON online_clients (created_at);
