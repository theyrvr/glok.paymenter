-- Proposal only: do not apply until the handler, key management, permissions,
-- cleanup and isolated PostgreSQL concurrency tests are reviewed together.
SET search_path TO suypay;
BEGIN;
-- Sequence orders enqueue and reset without relying on wall-clock precision.
CREATE SEQUENCE password_auth_event_seq AS bigint CACHE 1 NO CYCLE;
ALTER TABLE email_credentials ADD COLUMN password_reset_sequence bigint NOT NULL DEFAULT 0;
CREATE TABLE password_auth_queue (
  id uuid PRIMARY KEY,
  payload text NOT NULL CHECK (length(payload) <= 8192),
  -- Populated in the same transaction as the token hash, bound to this id.
  token_sealed text CHECK (length(token_sealed) <= 1024),
  prepared boolean NOT NULL DEFAULT false,
  request_sequence bigint NOT NULL DEFAULT nextval('password_auth_event_seq'),
  created_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  preflight_failures integer NOT NULL DEFAULT 0 CHECK (preflight_failures BETWEEN 0 AND 5),
  lease uuid,
  leased_until timestamptz,
  failed_at timestamptz,
  CHECK ((lease IS NULL) = (leased_until IS NULL)),
  CHECK (failed_at IS NULL OR ((attempts = 5 OR preflight_failures = 5) AND lease IS NULL))
);
CREATE INDEX password_auth_queue_ready ON password_auth_queue (available_at, created_at, id);
CREATE INDEX password_auth_queue_failed ON password_auth_queue (failed_at) WHERE failed_at IS NOT NULL;
CREATE INDEX email_credential_tokens_expiry ON email_credential_tokens (expires_at, token_hash);
CREATE INDEX email_credential_tokens_consumed ON email_credential_tokens (expires_at, token_hash) WHERE consumed_at IS NOT NULL;
-- UTC fixed-window accounting; rows contain only aggregate counters.
CREATE TABLE password_auth_mail_budget (
  period text NOT NULL CHECK (period IN ('minute', 'day', 'month')),
  bucket timestamptz NOT NULL,
  used integer NOT NULL CHECK (used > 0),
  PRIMARY KEY (period, bucket)
);
COMMIT;
