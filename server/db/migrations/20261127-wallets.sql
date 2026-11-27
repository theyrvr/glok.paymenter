-- Carteira SuyPay: isolated BaaS entitlement, KYC, private routing,
-- immutable movements, guarded payouts, MED records and webhook inbox.
-- This migration is additive and intentionally does not reuse the historical
-- full-schema bootstrap in a production database.

CREATE TABLE IF NOT EXISTS wallet_subscriptions (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  status                text NOT NULL CHECK (status IN ('creating','checkout_created','scheduled','active','past_due','canceled','expired','superseded','failed')),
  amount                bigint NOT NULL DEFAULT 1300 CHECK (amount = 1300),
  asaas_checkout_id     text,
  asaas_subscription_id text,
  checkout_url          text,
  external_reference    text,
  created_by            text REFERENCES users(id) ON DELETE SET NULL,
  starts_at             timestamptz,
  ends_at               timestamptz,
  next_charge_at        date,
  grace_until           timestamptz,
  canceled_at           timestamptz,
  checkout_expires_at   timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_subscriptions_org ON wallet_subscriptions(org_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS wallet_subscriptions_checkout_ref ON wallet_subscriptions(asaas_checkout_id) WHERE asaas_checkout_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS wallet_subscriptions_subscription_ref ON wallet_subscriptions(asaas_subscription_id) WHERE asaas_subscription_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS wallet_subscriptions_external_ref ON wallet_subscriptions(external_reference) WHERE external_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS wallet_subscriptions_one_open_checkout
  ON wallet_subscriptions(org_id) WHERE status IN ('creating','checkout_created');
CREATE UNIQUE INDEX IF NOT EXISTS wallet_subscriptions_one_pending
  ON wallet_subscriptions(org_id) WHERE status IN ('creating','checkout_created','scheduled');

CREATE TABLE IF NOT EXISTS wallet_billing_webhook_events (
  id          text PRIMARY KEY,
  event       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wallets (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mode                  text NOT NULL CHECK (mode IN ('test','live')),
  provider              text NOT NULL DEFAULT 'asaas' CHECK (provider = 'asaas'),
  status                text NOT NULL CHECK (status IN ('draft','creating','provisioning_uncertain','pending_kyc','under_review','approved','refused','blocked','closed')),
  kyc_status            text NOT NULL DEFAULT 'not_started' CHECK (kyc_status IN ('not_started','pending','under_review','approved','refused','expired')),
  provider_account_id   text UNIQUE,
  provider_wallet_id    text UNIQUE,
  credentials           text,
  display_name          text NOT NULL,
  person_type           text NOT NULL CHECK (person_type IN ('individual','company')),
  document_hint         text NOT NULL,
  details               jsonb NOT NULL DEFAULT '{}'::jsonb,
  payout_settings       jsonb NOT NULL DEFAULT '{}'::jsonb,
  available_balance     bigint,
  blocked_balance       bigint,
  balance_checked_at    timestamptz,
  blocked_at            timestamptz,
  blocked_reason        text,
  created_by            text REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, mode)
);
CREATE INDEX IF NOT EXISTS wallets_status ON wallets(status, created_at DESC);
CREATE INDEX IF NOT EXISTS wallets_org ON wallets(org_id, mode);

CREATE TABLE IF NOT EXISTS wallet_kyc_snapshots (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  version             int NOT NULL,
  payload             text NOT NULL,
  submitted_by        text REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (wallet_id, version)
);

CREATE TABLE IF NOT EXISTS wallet_kyc_events (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  status              text NOT NULL,
  source              text NOT NULL CHECK (source IN ('customer','provider','system')),
  detail              jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_kyc_events_wallet ON wallet_kyc_events(wallet_id, created_at DESC);

CREATE TABLE IF NOT EXISTS wallet_routing_accounts (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL UNIQUE REFERENCES wallets(id) ON DELETE CASCADE,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mode                text NOT NULL CHECK (mode IN ('test','live')),
  provider            text NOT NULL DEFAULT 'asaas' CHECK (provider = 'asaas'),
  label               text NOT NULL DEFAULT 'Carteira',
  enabled             boolean NOT NULL DEFAULT false,
  priority            int NOT NULL DEFAULT 90,
  methods             text[] NOT NULL DEFAULT '{pix,card,boleto}',
  fees                jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_routing_accounts_org ON wallet_routing_accounts(org_id, mode, enabled, priority);

CREATE TABLE IF NOT EXISTS wallet_movements (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  payment_id          text REFERENCES payments(id) ON DELETE SET NULL,
  kind                text NOT NULL CHECK (kind IN ('receipt','refund','payout','payout_fee','adjustment')),
  amount              bigint NOT NULL CHECK (amount <> 0),
  provider_object_id  text NOT NULL,
  provider_payment_id text,
  source_event_id     text,
  detail              jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at         timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (wallet_id, kind, provider_object_id)
);
CREATE INDEX IF NOT EXISTS wallet_movements_wallet ON wallet_movements(wallet_id, occurred_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS wallet_holds (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  action              text NOT NULL CHECK (action IN ('blocked','released')),
  amount              bigint NOT NULL CHECK (amount > 0),
  reason              text NOT NULL,
  provider_payment_id text,
  source_event_id     text NOT NULL UNIQUE,
  detail              jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at         timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_holds_wallet ON wallet_holds(wallet_id, occurred_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS wallet_payout_destinations (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  label               text NOT NULL,
  key_type            text NOT NULL CHECK (key_type IN ('cpf','cnpj','email','phone','random')),
  pix_key             text NOT NULL,
  holder_name         text,
  holder_document     text,
  created_by          text REFERENCES users(id) ON DELETE SET NULL,
  usable_at           timestamptz NOT NULL,
  disabled_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_payout_destinations_wallet ON wallet_payout_destinations(wallet_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS wallet_payout_destinations_key
  ON wallet_payout_destinations(wallet_id, key_type, pix_key) WHERE disabled_at IS NULL;

CREATE TABLE IF NOT EXISTS wallet_payouts (
  id                    text PRIMARY KEY,
  wallet_id             text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  status                text NOT NULL CHECK (status IN ('pending','processing','paid','failed','canceled')),
  amount                bigint NOT NULL CHECK (amount > 0),
  fee                   bigint,
  provider_transfer_id  text,
  destination           jsonb NOT NULL,
  destination_id        text REFERENCES wallet_payout_destinations(id) ON DELETE SET NULL,
  description           text,
  idempotency_key       text,
  requested_by          text NOT NULL,
  uncertain             boolean NOT NULL DEFAULT false,
  failure_code          text,
  failure_reason        text,
  end_to_end_id         text,
  receipt_url           text,
  paid_at               timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_payouts_wallet ON wallet_payouts(wallet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS wallet_payouts_open ON wallet_payouts(created_at) WHERE status IN ('pending','processing');
CREATE UNIQUE INDEX IF NOT EXISTS wallet_payouts_provider_ref ON wallet_payouts(provider_transfer_id) WHERE provider_transfer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS wallet_payouts_idem ON wallet_payouts(wallet_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS wallet_disputes (
  id                    text PRIMARY KEY,
  wallet_id             text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  payment_id            text REFERENCES payments(id) ON DELETE SET NULL,
  provider_payment_id   text,
  kind                  text NOT NULL CHECK (kind = 'med'),
  status                text NOT NULL CHECK (status IN ('open','hold_released','closed')),
  amount                bigint,
  reason                text,
  opened_by_event_id    text NOT NULL UNIQUE,
  auto_defense          jsonb,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_disputes_wallet ON wallet_disputes(wallet_id, created_at DESC);

CREATE TABLE IF NOT EXISTS wallet_webhook_events (
  id                    text PRIMARY KEY,
  wallet_id             text REFERENCES wallets(id) ON DELETE SET NULL,
  provider_account_id   text,
  event                 text NOT NULL,
  payload               jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at           timestamptz NOT NULL DEFAULT now(),
  processed_at          timestamptz,
  attempts              int NOT NULL DEFAULT 0,
  last_error            text,
  expires_at            timestamptz NOT NULL DEFAULT (now() + interval '90 days')
);
CREATE INDEX IF NOT EXISTS wallet_webhook_events_wallet ON wallet_webhook_events(wallet_id, received_at DESC);
CREATE INDEX IF NOT EXISTS wallet_webhook_events_expiry ON wallet_webhook_events(expires_at);

CREATE TABLE IF NOT EXISTS wallet_audit_log (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  action              text NOT NULL,
  actor               text,
  detail              jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_audit_log_wallet ON wallet_audit_log(wallet_id, created_at DESC);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS wallet_route_id text REFERENCES wallet_routing_accounts(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS wallet_id text REFERENCES wallets(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS payments_wallet_route ON payments(wallet_route_id) WHERE wallet_route_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payments_wallet ON payments(wallet_id) WHERE wallet_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payments_wallet_provider_ref
  ON payments(wallet_id, provider_payment_id) WHERE wallet_id IS NOT NULL AND provider_payment_id IS NOT NULL;
