-- SuyPay card vault. Its own database (VAULT_DATABASE_URL), never the app's: the cardholder data environment is only
-- this project. Nothing here is readable without the master key, which lives only in the running instance.
CREATE SCHEMA IF NOT EXISTS vault;
SET search_path TO vault;

-- One per SuyPay company and mode. dek_enc: the merchant's data key, wrapped by the master key (AAD dek:<id>).
CREATE TABLE IF NOT EXISTS merchants (
  id               text PRIMARY KEY,
  dek_enc          text NOT NULL,
  publishable_key  text UNIQUE NOT NULL,       -- goes to the buyer's browser; can only create tokens
  allowed_origins  text[] NOT NULL DEFAULT '{}', -- pages allowed to host the card fields (empty: any)
  created_at       timestamptz NOT NULL DEFAULT now(),
  disabled_at      timestamptz
);

-- data_enc: {"number","exp_month","exp_year"} sealed with the merchant DEK (AAD card:<merchant>:<id>).
-- cvc_enc: sealed apart (AAD cvc:<merchant>:<id>) and erased at cvc_expires_at or once the first charge is approved:
-- PCI DSS 3.3.1 forbids keeping it after authorization. Only bin (6), last4, brand and expiry are kept in the clear.
CREATE TABLE IF NOT EXISTS cards (
  id               text PRIMARY KEY,
  merchant_id      text NOT NULL REFERENCES merchants(id),
  data_enc         text,
  cvc_enc          text,
  cvc_expires_at   timestamptz,
  fingerprint      text NOT NULL,             -- HMAC of the number with a key derived from the master key
  bin              text NOT NULL,
  last4            text NOT NULL,
  brand            text,
  exp_month        int NOT NULL,
  exp_year         int NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_used_at     timestamptz,
  deleted_at       timestamptz
);
CREATE INDEX IF NOT EXISTS cards_merchant ON cards(merchant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cards_cvc_expiry ON cards(cvc_expires_at) WHERE cvc_enc IS NOT NULL;

-- Every access to card data (PCI DSS 10.2): who, what, which card, from where, and if it worked. Never card data.
CREATE TABLE IF NOT EXISTS audit (
  id           bigserial PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  action       text NOT NULL,
  actor        text NOT NULL,                 -- app | browser | cron
  merchant_id  text,
  card_id      text,
  ip           text,
  ok           boolean NOT NULL,
  detail       text
);
CREATE INDEX IF NOT EXISTS audit_at ON audit(at DESC);
CREATE INDEX IF NOT EXISTS audit_card ON audit(card_id) WHERE card_id IS NOT NULL;

-- Signed app requests already seen (5-minute window): a captured request can't be played again
CREATE TABLE IF NOT EXISTS nonces (
  signature   text PRIMARY KEY,
  expires_at  timestamptz NOT NULL
);

-- Fixed-window counters for the public tokenization route
CREATE TABLE IF NOT EXISTS rate_limits (
  key          text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count        int NOT NULL
);

-- Keys that must outlive a master key rotation, wrapped by the master key (AAD key:<id>). "fingerprint": card
-- fingerprints stay the same after the master key changes, so the same card is still recognized.
CREATE TABLE IF NOT EXISTS keyring (
  id          text PRIMARY KEY,
  value_enc   text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  rotated_at  timestamptz
);
