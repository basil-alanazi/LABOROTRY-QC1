-- Wrong-password counters for the login lockout (Worker only; not in schema.txt, so /api/db can't reach it).
CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, fails INTEGER NOT NULL DEFAULT 0, first_at INTEGER NOT NULL, locked_until INTEGER NOT NULL DEFAULT 0);
