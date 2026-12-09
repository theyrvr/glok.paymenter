-- Preparation only. Do not run until the password-authentication flow and
-- transactional e-mail delivery have been reviewed together.
SET search_path TO suypay;

BEGIN;

-- Existing GitHub identities remain unique; password-only users have no
-- GitHub identity. This does not link accounts by matching e-mail.
ALTER TABLE users ALTER COLUMN github_id DROP NOT NULL;

CREATE TABLE IF NOT EXISTS email_credentials (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  password_hash text NOT NULL,
  verified_at timestamptz,
  session_version integer NOT NULL DEFAULT 1 CHECK (session_version > 0),
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT email_credentials_normalized_email CHECK (email = lower(btrim(email)))
);

CREATE UNIQUE INDEX IF NOT EXISTS email_credentials_email_unique ON email_credentials (email);

-- Only hashes of high-entropy, single-use bearer tokens are persisted. The
-- eventual endpoint must consume a token and apply its action atomically.
CREATE TABLE IF NOT EXISTS email_credential_tokens (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id text NOT NULL REFERENCES email_credentials(user_id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify', 'reset')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz
);

CREATE INDEX IF NOT EXISTS email_credential_tokens_user_purpose ON email_credential_tokens (user_id, purpose);

COMMIT;
