-- Schema for the ticketing database.
--
-- The constraints here are part of the fix, not decoration. CHECK (sold >= 0 AND
-- sold <= capacity) is the database's own promise that a seat count can never be
-- nonsense, no matter what the application does.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT,
  -- Unique, so a second signup with the same address is refused by the database
  -- and not just by a check in application code that could be raced.
  email         TEXT UNIQUE COLLATE NOCASE,
  role          TEXT CHECK (role IS NULL OR role IN ('attendee', 'organizer', 'staff')),
  -- Only ever a salt and a scrypt hash. Never a password.
  password_salt TEXT,
  password_hash TEXT,
  created_at    TEXT
);

CREATE TABLE IF NOT EXISTS events (
  id           TEXT PRIMARY KEY,
  organizer_id TEXT NOT NULL REFERENCES users(id),
  title        TEXT NOT NULL,
  city         TEXT NOT NULL,
  venue        TEXT NOT NULL DEFAULT '',
  starts_at    TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'draft'
                 CHECK (status IN ('draft', 'published', 'cancelled'))
);

CREATE TABLE IF NOT EXISTS ticket_tiers (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id),
  name        TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  capacity    INTEGER NOT NULL CHECK (capacity >= 1),
  -- The seat count can never go negative, and can never exceed what exists.
  sold        INTEGER NOT NULL DEFAULT 0
                CHECK (sold >= 0 AND sold <= capacity)
);

CREATE TABLE IF NOT EXISTS bookings (
  id           TEXT PRIMARY KEY,
  reference    TEXT NOT NULL UNIQUE,
  user_id      TEXT NOT NULL REFERENCES users(id),
  tier_id      TEXT NOT NULL REFERENCES ticket_tiers(id),
  event_id     TEXT NOT NULL REFERENCES events(id),
  quantity     INTEGER NOT NULL CHECK (quantity >= 1),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'checked_in')),
  created_at   TEXT NOT NULL,
  paid_at      TEXT,
  cancelled_at TEXT,
  -- What was actually given back. Zero is a real answer (no refund due), so
  -- null means "not refunded" and 0 means "refunded nothing".
  refunded_cents INTEGER,
  charge_id    TEXT,
  -- When the ticket was used at the door, and by which staff member.
  checked_in_at TEXT,
  checked_in_by TEXT
);

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id         TEXT PRIMARY KEY,
  tier_id    TEXT NOT NULL REFERENCES ticket_tiers(id),
  user_id    TEXT NOT NULL,
  quantity   INTEGER NOT NULL CHECK (quantity >= 1),
  position   INTEGER NOT NULL,
  joined_at  TEXT NOT NULL
);

-- Supports the search path: published events by city and date.
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);
CREATE INDEX IF NOT EXISTS idx_events_city ON events(city);
CREATE INDEX IF NOT EXISTS idx_tiers_event ON ticket_tiers(event_id);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_reference ON bookings(reference);
CREATE INDEX IF NOT EXISTS idx_waitlist_tier ON waitlist_entries(tier_id, position);

-- One open waitlist offer per tier (Build 8).
-- An offer holds seats, so two open offers on one tier would hold them twice.
-- The PRIMARY KEY on tier_id is what enforces "one at a time".
CREATE TABLE IF NOT EXISTS waitlist_offers (
  tier_id    TEXT PRIMARY KEY REFERENCES ticket_tiers(id),
  user_id    TEXT NOT NULL,
  quantity   INTEGER NOT NULL CHECK (quantity >= 1),
  entry_id   TEXT,
  expires_at INTEGER NOT NULL
);
