CREATE TABLE IF NOT EXISTS drive_sessions (
	session_hash bytea PRIMARY KEY,
	refresh_token bytea NOT NULL,
	expires_at timestamptz NOT NULL
);

ALTER TABLE drive_sessions
	ADD COLUMN IF NOT EXISTS access_token bytea,
	ADD COLUMN IF NOT EXISTS access_expires_at timestamptz,
	ADD COLUMN IF NOT EXISTS refreshing_until timestamptz;

CREATE INDEX IF NOT EXISTS drive_sessions_expires_at ON drive_sessions (expires_at);
