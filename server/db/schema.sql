-- Sarah — Payment Orchestration Platform
-- Everything lives in its own schema so it never collides with other apps in the same database.
-- The product was called Glok until 2026-10: its schema is renamed once, in place (no data is copied).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'glok') AND NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'suypay') THEN
    ALTER SCHEMA glok RENAME TO suypay;
  END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS suypay;
SET search_path TO suypay;

CREATE TABLE IF NOT EXISTS users (
  id            text PRIMARY KEY,
  github_id     bigint UNIQUE NOT NULL,
  login         text NOT NULL,
  name          text,
  email         text,
  avatar_url    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- Platform administration can only bootstrap from an address GitHub reports as
-- verified. Existing profiles are upgraded on their next OAuth login.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS organizations (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  slug          text UNIQUE NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);

CREATE TABLE IF NOT EXISTS api_keys (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name          text NOT NULL,
  mode          text NOT NULL CHECK (mode IN ('test','live')),
  prefix        text NOT NULL,
  hash          text UNIQUE NOT NULL,
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- A merchant's own account on a gateway (multi-tenant: each org brings its own credentials)
CREATE TABLE IF NOT EXISTS provider_accounts (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider      text NOT NULL,
  label         text NOT NULL,
  environment   text NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox','production')),
  credentials   text NOT NULL,             -- AES-256-GCM encrypted JSON
  methods       text[] NOT NULL,           -- pix | card | boleto
  fees          jsonb NOT NULL DEFAULT '{}'::jsonb, -- { pix: { pct: 0.99, fixed: 0, min?: cents, max?: cents }, card: {...} }
  priority      int NOT NULL DEFAULT 100,
  enabled       boolean NOT NULL DEFAULT true,
  webhook_secret text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS provider_accounts_org ON provider_accounts(org_id);

CREATE TABLE IF NOT EXISTS routing_rules (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name          text NOT NULL,
  position      int NOT NULL DEFAULT 0,
  enabled       boolean NOT NULL DEFAULT true,
  conditions    jsonb NOT NULL DEFAULT '{}'::jsonb, -- { methods?: [], min_amount?, max_amount?, metadata?: {k: v} }
  strategy      text NOT NULL CHECK (strategy IN ('lowest_cost','priority','availability','fixed')),
  accounts      text[] NOT NULL DEFAULT '{}',       -- restrict candidates (empty = all)
  failover      boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS routing_rules_org ON routing_rules(org_id, position);

CREATE TABLE IF NOT EXISTS customers (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name          text NOT NULL,
  email         text,
  document      text,
  phone         text,
  address       jsonb,
  provider_refs jsonb NOT NULL DEFAULT '{}'::jsonb, -- { "<provider_account_id>": "cus_xxx" }
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- unique per (org, mode, document): see "customers belong to one mode" below

CREATE TABLE IF NOT EXISTS payments (
  id                  text PRIMARY KEY,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mode                text NOT NULL DEFAULT 'test',
  method              text CHECK (method IN ('pix','card','boleto')),
  status              text NOT NULL,  -- pending | processing | succeeded | failed | canceled | refunded | partially_refunded
  amount              bigint NOT NULL CHECK (amount > 0),
  currency            text NOT NULL DEFAULT 'BRL',
  amount_refunded     bigint NOT NULL DEFAULT 0,
  fee                 bigint,
  net                 bigint,
  description         text,
  customer_id         text REFERENCES customers(id),
  provider            text,
  provider_account_id text REFERENCES provider_accounts(id) ON DELETE SET NULL,
  provider_payment_id text,
  rule_id             text,
  next_action         jsonb,          -- { type: 'pix_qr', qr_code, qr_code_base64, due_date } | { type: 'boleto', barcode, url } | ...
  metadata            jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_reason      text,
  idempotency_key     text,
  paid_at             timestamptz,
  expires_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_org_created ON payments(org_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_ref ON payments(provider_account_id, provider_payment_id);
CREATE UNIQUE INDEX IF NOT EXISTS payments_idem ON payments(org_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
ALTER TABLE payments ALTER COLUMN method DROP NOT NULL;

-- Every provider tried for a payment (routing + failover audit trail)
CREATE TABLE IF NOT EXISTS payment_attempts (
  id                  text PRIMARY KEY,
  payment_id          text NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  provider_account_id text,
  provider            text NOT NULL,
  status              text NOT NULL CHECK (status IN ('succeeded','failed','skipped')),
  error               text,
  latency_ms          int,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_attempts_payment ON payment_attempts(payment_id);

CREATE TABLE IF NOT EXISTS refunds (
  id                  text PRIMARY KEY,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  payment_id          text NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  amount              bigint NOT NULL CHECK (amount > 0),
  status              text NOT NULL,
  reason              text,
  provider_refund_id  text,
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- Unified event log (normalized from every gateway's webhook format)
CREATE TABLE IF NOT EXISTS events (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  type          text NOT NULL,
  payment_id    text,
  provider      text,
  data          jsonb NOT NULL,
  raw           jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_org_created ON events(org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  url           text NOT NULL,
  description   text,
  events        text[] NOT NULL DEFAULT '{*}',
  secret        text NOT NULL,
  enabled       boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id            text PRIMARY KEY,
  endpoint_id   text NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event_id      text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  status        text NOT NULL CHECK (status IN ('pending','succeeded','failed')),
  attempts      int NOT NULL DEFAULT 0,
  response_code int,
  response_body text,
  next_retry_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_retry ON webhook_deliveries(status, next_retry_at);

CREATE TABLE IF NOT EXISTS reconciliation_runs (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_start  timestamptz NOT NULL,
  period_end    timestamptz NOT NULL,
  status        text NOT NULL,
  summary       jsonb NOT NULL DEFAULT '{}'::jsonb,
  items         jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Invite links: anyone with the link (and a GitHub login) joins the org with the given role
CREATE TABLE IF NOT EXISTS invites (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  token_hash    text UNIQUE NOT NULL,
  role          text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  created_by    text REFERENCES users(id) ON DELETE SET NULL,
  max_uses      int,
  uses          int NOT NULL DEFAULT 0,
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invites_org ON invites(org_id);

-- ── 2026-10: Pix Automático, contestações (MED/chargeback), link de pagamento ──

ALTER TABLE payments ADD COLUMN IF NOT EXISTS end_to_end_id text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS failure_code text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS subscription_id text;
CREATE INDEX IF NOT EXISTS payments_e2e ON payments(end_to_end_id) WHERE end_to_end_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payments_subscription ON payments(subscription_id) WHERE subscription_id IS NOT NULL;

-- Pix Automático: the customer approves once in the bank app; each cycle is debited on the due date
CREATE TABLE IF NOT EXISTS subscriptions (
  id                  text PRIMARY KEY,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mode                text NOT NULL DEFAULT 'test',
  status              text NOT NULL,  -- pending | active | canceled | refused | expired
  customer_id         text REFERENCES customers(id),
  description         text,
  amount              bigint,         -- per cycle, cents; null = variable
  first_amount        bigint NOT NULL,
  frequency           text NOT NULL CHECK (frequency IN ('weekly','monthly','quarterly','semiannually','annually')),
  start_date          date NOT NULL,
  end_date            date,
  next_charge_date    date,
  retry               boolean NOT NULL DEFAULT false,
  provider            text NOT NULL,
  provider_account_id text REFERENCES provider_accounts(id) ON DELETE SET NULL,
  provider_authorization_id text,
  qr_code             text,
  qr_code_base64      text,
  approval_url        text,
  metadata            jsonb NOT NULL DEFAULT '{}'::jsonb,
  canceled_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscriptions_org ON subscriptions(org_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_provider_ref ON subscriptions(provider_account_id, provider_authorization_id);

-- MED (Pix) and card chargebacks, normalized
CREATE TABLE IF NOT EXISTS disputes (
  id                  text PRIMARY KEY,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  payment_id          text REFERENCES payments(id) ON DELETE SET NULL,
  provider            text NOT NULL,
  provider_account_id text REFERENCES provider_accounts(id) ON DELETE SET NULL,
  provider_dispute_id text NOT NULL,
  kind                text NOT NULL CHECK (kind IN ('med','chargeback')),
  status              text NOT NULL,  -- open | under_review | won | lost | canceled
  amount              bigint,
  reason              text,
  due_at              timestamptz,
  evidence            jsonb,
  evidence_sent_at    timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS disputes_org ON disputes(org_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS disputes_provider_ref ON disputes(provider_account_id, provider_dispute_id);

-- ── 2026-10: devoluções feitas no painel da conta, situação das devoluções, página de pagamento da conta ──

-- source: 'suypay' (asked through Sarah) | 'provider' (made in the account's own dashboard, found by webhook/sync)
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'suypay';
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS idempotency_key text;
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS refunds_payment ON refunds(payment_id, created_at);
CREATE INDEX IF NOT EXISTS refunds_pending ON refunds(created_at) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS refunds_provider_ref ON refunds(payment_id, provider_refund_id) WHERE provider_refund_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS refunds_idem ON refunds(org_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Where payment_url points: Sarah's page (default) or the account's own page, customized in the account
ALTER TABLE provider_accounts ADD COLUMN IF NOT EXISTS checkout text NOT NULL DEFAULT 'suypay' CHECK (checkout IN ('suypay','provider'));
-- Provider support is not the same as permission on a connected account.
-- Existing accounts stay unknown until the merchant confirms or a recurring charge succeeds.
ALTER TABLE provider_accounts ADD COLUMN IF NOT EXISTS pix_automatic_status text NOT NULL DEFAULT 'unknown'
  CHECK (pix_automatic_status IN ('unknown', 'available', 'unavailable'));
UPDATE provider_accounts SET pix_automatic_status = 'available' WHERE provider = 'sandbox' AND pix_automatic_status = 'unknown';
-- Duplicate account credentials are compared with keyed HMAC inside a transaction. No new
-- fingerprint column is needed; installations predating that column work without a migration.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS checkout_url text;

-- ── 2026-10: saques e transferências, chaves de API restritas ──

-- Pix keys the owner saved in the dashboard. Payouts by API can only go to one of these (or to the account the merchant
-- registered inside the provider), so a leaked API key can't send money to an address of the attacker's choosing.
CREATE TABLE IF NOT EXISTS payout_destinations (
  id              text PRIMARY KEY,
  org_id          text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  label           text NOT NULL,
  key_type        text NOT NULL CHECK (key_type IN ('cpf','cnpj','email','phone','random')),
  pix_key         text NOT NULL,
  holder_name     text,
  holder_document text,
  created_by      text REFERENCES users(id) ON DELETE SET NULL,
  usable_at       timestamptz NOT NULL,   -- a new key waits before it can receive money (time to notice a stolen login)
  disabled_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payout_destinations_org ON payout_destinations(org_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS payout_destinations_key ON payout_destinations(org_id, key_type, pix_key) WHERE disabled_at IS NULL;

CREATE TABLE IF NOT EXISTS payouts (
  id                  text PRIMARY KEY,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mode                text NOT NULL DEFAULT 'test',
  status              text NOT NULL CHECK (status IN ('pending','processing','paid','failed','canceled')),
  amount              bigint NOT NULL CHECK (amount > 0),
  fee                 bigint,
  provider            text NOT NULL,
  provider_account_id text REFERENCES provider_accounts(id) ON DELETE SET NULL,
  provider_payout_id  text,
  destination         jsonb NOT NULL,     -- { type: 'account' } | { type: 'pix_key', key_type, key (masked), label }
  destination_id      text REFERENCES payout_destinations(id) ON DELETE SET NULL,
  description         text,
  idempotency_key     text,
  requested_by        text NOT NULL,      -- 'user:<id>' | 'key:<id>'
  uncertain           boolean NOT NULL DEFAULT false, -- the account didn't answer: never sent again before it is cleared up
  failure_code        text,
  failure_reason      text,
  end_to_end_id       text,
  metadata            jsonb NOT NULL DEFAULT '{}'::jsonb,
  paid_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payouts_org_created ON payouts(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payouts_open ON payouts(created_at) WHERE status IN ('pending','processing');
CREATE UNIQUE INDEX IF NOT EXISTS payouts_provider_ref ON payouts(provider_account_id, provider_payout_id) WHERE provider_payout_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payouts_idem ON payouts(org_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- { api_enabled: false, daily_limit: <cents> } — off by default: payouts by API key must be turned on by the owner
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS payout_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
-- company logo: key of the file in R2 (public at R2_PUBLIC_URL/<key>); a new logo gets a new key
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_key text;

-- Protection against fraud and money laundering (server/services/risk.ts). The company's own limits, a platform
-- suspension (scripts/org-suspend.ts), the risk seen on each payment, and a blocklist kept only as keyed hashes.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS risk_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS suspended_at timestamptz;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS suspended_reason text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS risk jsonb;
CREATE INDEX IF NOT EXISTS payments_risky_idx ON payments (org_id, mode, created_at DESC) WHERE risk->>'level' IN ('elevated', 'high');
CREATE TABLE IF NOT EXISTS risk_blocks (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('document','email','ip')),
  value_hash    text NOT NULL,
  hint          text NOT NULL,
  note          text,
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, kind, value_hash)
);

-- 'full': everything a key can do · 'charges': create and read charges only, for code you don't control (sales bots,
-- plugins, a freelancer's site). A leaked restricted key can't refund, move money or change accounts.
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'full';
DO $$ BEGIN
  ALTER TABLE api_keys ADD CONSTRAINT api_keys_scope CHECK (scope IN ('full','charges'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 2026-10: subcontas e split ──

-- Sellers, partners or branches the merchant registers under one connected account (Pagar.me recebedores, Asaas
-- subcontas, Woovi subcontas). A payment can then send part of its amount to them (payments.splits).
CREATE TABLE IF NOT EXISTS subaccounts (
  id                      text PRIMARY KEY,
  org_id                  text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mode                    text NOT NULL CHECK (mode IN ('test','live')),
  provider                text NOT NULL,
  provider_account_id     text REFERENCES provider_accounts(id) ON DELETE SET NULL,
  provider_subaccount_id  text NOT NULL,
  split_ref               text NOT NULL,      -- what a split points to (recipient id, walletId, Pix key)
  type                    text NOT NULL CHECK (type IN ('individual','company')),
  name                    text NOT NULL,
  document                text NOT NULL,
  email                   text,
  status                  text NOT NULL CHECK (status IN ('pending','active','refused','blocked','inactive')),
  status_detail           text,
  details                 jsonb NOT NULL DEFAULT '{}'::jsonb, -- masked bank account, login e-mail, wallet id
  credentials             text,               -- AES-256-GCM: a key the provider shows only once (Asaas subaccount apiKey)
  metadata                jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by              text NOT NULL,      -- 'user:<id>' | 'key:<id>'
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subaccounts_org ON subaccounts(org_id, mode, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS subaccounts_provider_ref ON subaccounts(provider_account_id, provider_subaccount_id);

-- [{ subaccount_id, amount }] in cents of the gross amount; the main account keeps the rest and pays the fees
ALTER TABLE payments ADD COLUMN IF NOT EXISTS splits jsonb;
CREATE INDEX IF NOT EXISTS payments_splits ON payments USING gin (splits jsonb_path_ops) WHERE splits IS NOT NULL;

-- A withdrawal from a subaccount to its own registered bank account or Pix key
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS subaccount_id text REFERENCES subaccounts(id) ON DELETE SET NULL;

-- ── 2026-10: cargos, OAuth para apps de terceiros, origem das cobranças, números da Sarah ──

-- Roles: owner (everything) · admin (everything but the owner's money settings) · developer (keys, webhooks, apps;
-- no money out) · finance (refunds, payouts, disputes; no keys or accounts) · member (sells and follows) · viewer (reads)
DO $$ BEGIN
  ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
  ALTER TABLE memberships ADD CONSTRAINT memberships_role_check CHECK (role IN ('owner','admin','developer','finance','member','viewer'));
  ALTER TABLE invites DROP CONSTRAINT IF EXISTS invites_role_check;
  ALTER TABLE invites ADD CONSTRAINT invites_role_check CHECK (role IN ('admin','developer','finance','member','viewer'));
END $$;

-- Who created a charge: 'user:<id>' | 'key:<id>' | 'app:<oauth app id>'. A bot only sees what it created.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS created_by text;
CREATE INDEX IF NOT EXISTS payments_created_by ON payments(org_id, created_by, created_at DESC) WHERE created_by IS NOT NULL;

-- A webhook endpoint that only hears about charges made by one key or app (a bot's own endpoint)
ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS only_source text;
-- Endpoints Sarah keeps for an OAuth app in each company that authorized it (hidden from the company's own list)
ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS oauth_grant_id text;

-- Apps other people build on Sarah (a Discord sales bot, a plugin). Companies authorize them on oauth.<domain>.
CREATE TABLE IF NOT EXISTS oauth_apps (
  id              text PRIMARY KEY,           -- also the client_id
  org_id          text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, -- the developer's company
  name            text NOT NULL,
  description     text,
  website         text,
  redirect_uris   text[] NOT NULL,
  scopes          text[] NOT NULL,            -- the most it may ask for
  client_type     text NOT NULL CHECK (client_type IN ('confidential','public')),
  secret_hash     text,                       -- sha256 of the client secret (confidential apps only)
  secret_prefix   text,
  webhook_url     text,
  webhook_secret  text,                       -- AES-256-GCM, bound to the app row
  created_by      text REFERENCES users(id) ON DELETE SET NULL,
  disabled_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_apps_org ON oauth_apps(org_id, created_at DESC);

-- One company's permission for one app
CREATE TABLE IF NOT EXISTS oauth_grants (
  id            text PRIMARY KEY,
  app_id        text NOT NULL REFERENCES oauth_apps(id) ON DELETE CASCADE,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id       text REFERENCES users(id) ON DELETE SET NULL,   -- who said yes
  scopes        text[] NOT NULL,
  modes         text[] NOT NULL,                                -- test | live
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS oauth_grants_active ON oauth_grants(app_id, org_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS oauth_grants_org ON oauth_grants(org_id) WHERE revoked_at IS NULL;

-- Access tokens (1 h) and refresh tokens (rotated on every use; reusing an old one revokes the whole family)
CREATE TABLE IF NOT EXISTS oauth_tokens (
  hash          text PRIMARY KEY,
  grant_id      text NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('access','refresh')),
  family        text NOT NULL,
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_tokens_grant ON oauth_tokens(grant_id);
CREATE INDEX IF NOT EXISTS oauth_tokens_family ON oauth_tokens(family);

-- Sarah's own numbers: every real sale ever approved, once. No foreign key: a company leaving doesn't erase history.
CREATE TABLE IF NOT EXISTS platform_paid (
  payment_id    text PRIMARY KEY,
  method        text,
  provider      text,
  amount        bigint NOT NULL,
  paid_at       timestamptz NOT NULL
);
INSERT INTO platform_paid (payment_id, method, provider, amount, paid_at)
  SELECT id, method, provider, amount, paid_at FROM payments
  WHERE mode = 'live' AND paid_at IS NOT NULL AND provider IS DISTINCT FROM 'sandbox'
ON CONFLICT DO NOTHING;

-- ── 2026-10: Glok virou SuyPay. Os identificadores persistidos permanecem suypay (marca pública: Sarah). ──
ALTER TABLE provider_accounts DROP CONSTRAINT IF EXISTS provider_accounts_checkout_check;
UPDATE provider_accounts SET checkout = 'suypay' WHERE checkout = 'glok';
ALTER TABLE provider_accounts ALTER COLUMN checkout SET DEFAULT 'suypay';
ALTER TABLE provider_accounts ADD CONSTRAINT provider_accounts_checkout_check CHECK (checkout IN ('suypay', 'provider'));
UPDATE refunds SET source = 'suypay' WHERE source = 'glok';
ALTER TABLE refunds ALTER COLUMN source SET DEFAULT 'suypay';

-- ── 2026-10: cartão salvo no cofre (vale em qualquer conta), assinatura por cartão ──

-- A card the buyer typed into the vault's own fields. Sarah keeps the vault token id and what is safe to show;
-- the number and CVC stay in the vault (PCI SAQ A). The CVC is there only until cvc_until (1 hour).
CREATE TABLE IF NOT EXISTS cards (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mode          text NOT NULL,
  customer_id   text REFERENCES customers(id) ON DELETE SET NULL,
  vault_token   text NOT NULL UNIQUE,         -- claimed once: the same token can't be attached by another company
  brand         text,
  bin           text,
  last4         text NOT NULL,
  exp_month     int NOT NULL,
  exp_year      int NOT NULL,
  holder_name   text NOT NULL,
  fingerprint   text,                         -- the same card number gives the same fingerprint (dedupe, fraud rules)
  cvc_until     timestamptz,
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by    text,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cards_org ON cards(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cards_customer ON cards(customer_id) WHERE customer_id IS NOT NULL;

-- What each account handed back to charge the same card again without the CVC (encrypted, bound to the row)
CREATE TABLE IF NOT EXISTS card_accounts (
  id                  text PRIMARY KEY,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  card_id             text NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  provider_account_id text NOT NULL REFERENCES provider_accounts(id) ON DELETE CASCADE,
  saved               text NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (card_id, provider_account_id)
);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_id text;
CREATE INDEX IF NOT EXISTS payments_card ON payments(card_id) WHERE card_id IS NOT NULL;

-- Subscriptions by card: Sarah charges each cycle itself, through any account that takes the vault card
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'pix_automatic';
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_method_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_method_check CHECK (method IN ('pix_automatic', 'card'));
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS card_id text REFERENCES cards(id) ON DELETE SET NULL;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS failed_attempts int NOT NULL DEFAULT 0;
ALTER TABLE subscriptions ALTER COLUMN provider DROP NOT NULL;

-- ── 2026-10: UTMs e integrações (Utmify, Meta) ──

-- Where the sale came from: utm_*, src/sck and ad click ids. Sent to the accounts that keep them and to integrations.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS tracking jsonb;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS tracking jsonb;
-- The buyer's IP and browser when they paid on Sarah's page (or customer.ip from the API): ad platforms match on it
ALTER TABLE payments ADD COLUMN IF NOT EXISTS client jsonb;

-- A company's connection to a marketing/analytics tool. credentials: encrypted, bound to the row.
CREATE TABLE IF NOT EXISTS integrations (
  id            text PRIMARY KEY,
  org_id        text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind          text NOT NULL,
  name          text NOT NULL,
  credentials   text NOT NULL,
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  modes         text[] NOT NULL DEFAULT '{live}',
  enabled       boolean NOT NULL DEFAULT true,
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS integrations_org ON integrations(org_id) WHERE enabled;

CREATE TABLE IF NOT EXISTS integration_deliveries (
  id              text PRIMARY KEY,
  integration_id  text NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
  event_id        text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  payment_id      text,
  status          text NOT NULL CHECK (status IN ('pending','succeeded','failed','skipped')),
  attempts        int NOT NULL DEFAULT 0,
  response_code   int,
  response_body   text,
  next_retry_at   timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS integration_deliveries_retry ON integration_deliveries(status, next_retry_at);
CREATE INDEX IF NOT EXISTS integration_deliveries_integration ON integration_deliveries(integration_id, created_at DESC);

-- 2026-10-20: a payment link reopens after a refused attempt (another card, another method), keeping why it failed
ALTER TABLE payments ADD COLUMN IF NOT EXISTS last_error jsonb;
ALTER TABLE payment_attempts ADD COLUMN IF NOT EXISTS method text;
-- 2026-10-20: a link can offer only some methods (a card-only charge made in the dashboard)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_methods text[];
-- 2026-10-24: Pix CobV due date; kept separately from the payment-link selection deadline (expires_at)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS pix_due_date date;

-- 2026-10-20: "approval" strategy (the account whose banks approve most of the company's cards)
ALTER TABLE routing_rules DROP CONSTRAINT IF EXISTS routing_rules_strategy_check;
ALTER TABLE routing_rules ADD CONSTRAINT routing_rules_strategy_check CHECK (strategy IN ('lowest_cost','priority','availability','approval','fixed'));
CREATE INDEX IF NOT EXISTS payment_attempts_created ON payment_attempts(created_at);

-- 2026-10-20: phones with the Sarah app, for sale notifications (FCM). One row per app install, per person.
CREATE TABLE IF NOT EXISTS devices (
  id            text PRIMARY KEY,
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token         text NOT NULL UNIQUE,
  platform      text NOT NULL CHECK (platform IN ('android','ios','web')),
  name          text,
  -- what this phone hears about: event types, and whether test-mode sales count
  prefs         jsonb NOT NULL DEFAULT '{"events":["payment.succeeded","dispute.created","payout.failed"],"test":false}'::jsonb,
  -- companies muted on this phone
  muted_orgs    text[] NOT NULL DEFAULT '{}',
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS devices_user ON devices(user_id);

-- 2026-10-20: customers belong to one mode, like payments, cards and subscriptions. Before this a buyer typed in test
-- mode was the same row a real sale updated (name, e-mail, address), and the test list showed real buyers.
-- Rows from before: live when any live payment, subscription or card uses them, test otherwise. One used by both
-- modes stays live and the test side gets its own copy.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS mode text;
-- the old index is unique per (org, document): the test copy below would collide with it
DROP INDEX IF EXISTS customers_org_document;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM customers WHERE mode IS NULL) THEN
    CREATE TEMP TABLE customer_uses AS
      SELECT customer_id, mode FROM payments WHERE customer_id IS NOT NULL
      UNION SELECT customer_id, mode FROM subscriptions WHERE customer_id IS NOT NULL
      UNION SELECT customer_id, mode FROM cards WHERE customer_id IS NOT NULL;
    CREATE TEMP TABLE customer_split AS
      SELECT c.id AS old_id, 'cus_' || substr(md5(random()::text || c.id || clock_timestamp()::text), 1, 24) AS new_id
      FROM customers c
      WHERE c.mode IS NULL
        AND EXISTS (SELECT 1 FROM customer_uses u WHERE u.customer_id = c.id AND u.mode = 'live')
        AND EXISTS (SELECT 1 FROM customer_uses u WHERE u.customer_id = c.id AND u.mode = 'test');
    INSERT INTO customers (id, org_id, mode, name, email, document, phone, address, provider_refs, created_at)
      SELECT s.new_id, c.org_id, 'test', c.name, c.email, c.document, c.phone, c.address, c.provider_refs, c.created_at
      FROM customer_split s JOIN customers c ON c.id = s.old_id;
    UPDATE payments p SET customer_id = s.new_id FROM customer_split s WHERE p.customer_id = s.old_id AND p.mode = 'test';
    UPDATE subscriptions x SET customer_id = s.new_id FROM customer_split s WHERE x.customer_id = s.old_id AND x.mode = 'test';
    UPDATE cards x SET customer_id = s.new_id FROM customer_split s WHERE x.customer_id = s.old_id AND x.mode = 'test';
    UPDATE customers c SET mode = CASE WHEN EXISTS (SELECT 1 FROM customer_uses u WHERE u.customer_id = c.id AND u.mode = 'live') THEN 'live' ELSE 'test' END
      WHERE c.mode IS NULL;
    DROP TABLE customer_split;
    DROP TABLE customer_uses;
  END IF;
END $$;
ALTER TABLE customers ALTER COLUMN mode SET DEFAULT 'test';
ALTER TABLE customers ALTER COLUMN mode SET NOT NULL;
DO $$ BEGIN
  ALTER TABLE customers ADD CONSTRAINT customers_mode CHECK (mode IN ('test','live'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS customers_org_mode_document ON customers(org_id, mode, document) WHERE document IS NOT NULL;
CREATE INDEX IF NOT EXISTS customers_org_mode ON customers(org_id, mode, created_at DESC);

-- The event log in one mode too: the panel's Eventos and the live stream show only the mode on screen. Null for what
-- belongs to the company in both (a reconciliation run). A dispute takes its payment's mode.
ALTER TABLE events ADD COLUMN IF NOT EXISTS mode text;
UPDATE events e SET mode = coalesce(e.data->>'mode', (SELECT p.mode FROM payments p WHERE p.id = e.payment_id))
  WHERE e.mode IS NULL AND (e.data ? 'mode' OR e.payment_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS events_org_mode_created ON events(org_id, mode, created_at DESC);

-- 2026-10-20: more kinds of phone notification (devolução, contestação encerrada, nova assinatura, Proteção...).
-- New phones start with the ones that need someone; each person turns on the rest in Configuração.
ALTER TABLE devices ALTER COLUMN prefs SET DEFAULT '{"events":["payment.succeeded","dispute.created","dispute.closed","payout.failed","subscription.past_due","risk.blocked"],"test":false}'::jsonb;

-- 2026-10-21: the computer app (desktop/, Windows and Linux) is a device too: no FCM token, a random secret of its own,
-- and its notifications through its own stream. New devices also tell about the test mode: someone trying Sarah out
-- in test expects to see the notification of the sale they just simulated (each one turns it off in Configuração).
ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_platform_check;
DO $$ BEGIN
  ALTER TABLE devices ADD CONSTRAINT devices_platform_check CHECK (platform IN ('android','ios','web','desktop'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE devices ALTER COLUMN prefs SET DEFAULT '{"events":["payment.succeeded","dispute.created","dispute.closed","payout.failed","subscription.past_due","risk.blocked"],"test":true}'::jsonb;

-- 2026-10-21: the app's fee (application fee). Whoever builds on Sarah with OAuth (a Discord bot, a store plugin)
-- may take a part of each sale their app creates: fixed cents + a percentage, split by the merchant's own account to
-- the developer's (Asaas walletId; sandbox in test). The company sees and accepts it when authorizing; the grant keeps
-- what was accepted, so raising the fee later only reaches companies that authorize again.
--   oauth_apps.fee:   {"fixed":50,"percent":1.5,"required":true,"receivers":{"asaas":"<walletId>"}}
--   oauth_grants.fee: {"fixed":50,"percent":1.5}   (what the company said yes to)
--   payments.application_fee: {"app_id","grant_id","app_name","amount","status":"pending|collected|skipped|refunded","provider","reason"}
ALTER TABLE oauth_apps ADD COLUMN IF NOT EXISTS fee jsonb;
ALTER TABLE oauth_grants ADD COLUMN IF NOT EXISTS fee jsonb;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS application_fee jsonb;
CREATE INDEX IF NOT EXISTS payments_application_fee_app ON payments((application_fee->>'app_id'), created_at DESC) WHERE application_fee IS NOT NULL;

-- The defense the AI wrote for a MED (services/disputes.ts → autoDefend), sent by itself when the account takes it by
-- API, kept as a draft otherwise: {"text","urls","model","at","sent":bool,"error"}
ALTER TABLE disputes ADD COLUMN IF NOT EXISTS auto_defense jsonb;
CREATE INDEX IF NOT EXISTS disputes_undefended ON disputes(created_at) WHERE kind = 'med' AND status = 'open' AND evidence_sent_at IS NULL;

-- ── 2026-10-21: provas de entrega e comprovante ──

-- The delivery of the sale told by the merchant (POST /v1/payments/:id/fulfillment): tracking, delivered_at, access
-- log, invoice. The strongest proof in a MED or chargeback (services/evidence.ts).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS fulfillment jsonb;

-- ── 2026-10-21: listas paginadas e menos espera ──

-- Every list orders by (created_at, id) and pages with ?page= or ?starting_after= (lib/page.ts). These cover the
-- lookups that read a whole table before: a customer's payments, a payment's events and disputes, a person's
-- companies, an endpoint's failed deliveries, a company's reconciliations.
CREATE INDEX IF NOT EXISTS payments_customer ON payments(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS events_payment ON events(payment_id, created_at) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS disputes_payment ON disputes(payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS memberships_user ON memberships(user_id, created_at);
CREATE INDEX IF NOT EXISTS webhook_deliveries_endpoint ON webhook_deliveries(endpoint_id, status);
CREATE INDEX IF NOT EXISTS reconciliation_runs_org ON reconciliation_runs(org_id, created_at DESC);

-- 2026-10: remove retired gateway accounts and secrets from connected merchants. Keep payment, payout,
-- dispute, event and attempt history; their provider_account_id foreign keys are set to NULL below.
DO $$
DECLARE
  retired_ids text[];
  retired_providers constant text[] := ARRAY[
    'clownpay','pagmaster','evopay','wyvipay','kavropay','tribopay','rivoopay','invictuspay'
  ];
BEGIN
  SELECT COALESCE(array_agg(id), ARRAY[]::text[]) INTO retired_ids
    FROM provider_accounts WHERE provider = ANY(retired_providers);
  IF cardinality(retired_ids) = 0 THEN RETURN; END IF;

  -- A restricted rule must not become unrestricted when its last listed account disappears.
  WITH filtered AS (
    SELECT id, ARRAY(
      SELECT account_id FROM unnest(accounts) AS account_id
      WHERE NOT account_id = ANY(retired_ids)
    ) AS remaining_accounts
    FROM routing_rules
    WHERE accounts && retired_ids
  )
  UPDATE routing_rules r
  SET accounts = f.remaining_accounts,
      enabled = r.enabled AND cardinality(f.remaining_accounts) > 0
  FROM filtered f WHERE r.id = f.id;

  DELETE FROM subaccounts
    WHERE provider = ANY(retired_providers) OR provider_account_id = ANY(retired_ids);

  UPDATE subscriptions
  SET status = 'canceled', canceled_at = COALESCE(canceled_at, now()),
      provider_account_id = NULL, updated_at = now()
  WHERE provider = ANY(retired_providers) AND status NOT IN ('canceled','refused','expired');

  UPDATE customers c
  SET provider_refs = COALESCE((
    SELECT jsonb_object_agg(k, v)
    FROM jsonb_each(c.provider_refs) AS entry(k, v)
    WHERE NOT k = ANY(retired_ids)
  ), '{}'::jsonb)
  WHERE c.provider_refs ?| retired_ids;

  -- Cascades remove saved tokens scoped to these accounts. Historical payments and ledger rows remain.
  DELETE FROM provider_accounts WHERE id = ANY(retired_ids);
END $$;
CREATE INDEX IF NOT EXISTS payments_org_mode_created ON payments(org_id, mode, created_at DESC, id DESC);

-- ── 2026-11: planos da Sarah (a assinatura da plataforma, não a recorrência de cada lojista) ──

CREATE TABLE IF NOT EXISTS billing_subscriptions (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan                  text NOT NULL CHECK (plan IN ('impulso','fluxo','escala')),
  plan_interval         text NOT NULL DEFAULT 'monthly' CHECK (plan_interval IN ('monthly','annual')),
  pending_plan          text CHECK (pending_plan IN ('impulso','fluxo','escala')),
  pending_plan_interval text CHECK (pending_plan_interval IN ('monthly','annual')),
  pending_effective_on  date,
  source                text NOT NULL CHECK (source IN ('asaas','grant')),
  status                text NOT NULL CHECK (status IN ('creating','checkout_created','scheduled','active','past_due','canceled','expired','superseded','failed')),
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
CREATE INDEX IF NOT EXISTS billing_subscriptions_org ON billing_subscriptions(org_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_checkout_ref ON billing_subscriptions(asaas_checkout_id) WHERE asaas_checkout_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_subscription_ref ON billing_subscriptions(asaas_subscription_id) WHERE asaas_subscription_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_external_ref ON billing_subscriptions(external_reference) WHERE external_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_one_grant ON billing_subscriptions(org_id) WHERE source = 'grant';
-- A double click must resume the same hosted checkout, never create two card subscriptions.
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_one_open_checkout
  ON billing_subscriptions(org_id) WHERE status IN ('creating','checkout_created');
-- A company can have its current term plus one confirmed future term, never a
-- stack of unbounded future card subscriptions.
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_one_scheduled
  ON billing_subscriptions(org_id) WHERE status = 'scheduled';

-- The table above may already exist on a live database. Keep the replayable
-- schema migration explicit instead of relying on CREATE TABLE's definition.
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS plan_interval text NOT NULL DEFAULT 'monthly';
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS pending_plan text;
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS pending_plan_interval text;
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS pending_effective_on date;
ALTER TABLE billing_subscriptions DROP CONSTRAINT IF EXISTS billing_subscriptions_plan_interval_check;
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscriptions_plan_interval_check CHECK (plan_interval IN ('monthly','annual'));
ALTER TABLE billing_subscriptions DROP CONSTRAINT IF EXISTS billing_subscriptions_pending_plan_check;
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscriptions_pending_plan_check CHECK (pending_plan IS NULL OR pending_plan IN ('impulso','fluxo','escala'));
ALTER TABLE billing_subscriptions DROP CONSTRAINT IF EXISTS billing_subscriptions_pending_plan_interval_check;
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscriptions_pending_plan_interval_check CHECK (pending_plan_interval IS NULL OR pending_plan_interval IN ('monthly','annual'));
ALTER TABLE billing_subscriptions DROP CONSTRAINT IF EXISTS billing_subscriptions_status_check;
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscriptions_status_check CHECK (status IN ('creating','checkout_created','scheduled','active','past_due','canceled','expired','superseded','failed'));

-- Asaas redelivers a webhook until it sees a 2xx. Keep only the opaque event id and type, never the payer/card payload.
CREATE TABLE IF NOT EXISTS billing_webhook_events (
  id          text PRIMARY KEY,
  event       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Record the one-time launch moment. db:migrate deliberately replays this file,
-- so only organizations that existed when plans first went live get Escala for a
-- year; organizations created in a later migration run do not receive a grant.
CREATE TABLE IF NOT EXISTS billing_plan_launches (
  id           text PRIMARY KEY,
  launched_at  timestamptz NOT NULL DEFAULT now()
);
DO $$
DECLARE launch_at timestamptz;
BEGIN
  INSERT INTO billing_plan_launches (id) VALUES ('initial_plans')
    ON CONFLICT (id) DO NOTHING
    RETURNING launched_at INTO launch_at;
  IF launch_at IS NOT NULL THEN
    INSERT INTO billing_subscriptions (id, org_id, plan, source, status, starts_at, ends_at)
      SELECT
        'bsub_' || substr(md5(o.id || clock_timestamp()::text || random()::text), 1, 24),
        o.id, 'escala', 'grant', 'active', launch_at, launch_at + interval '1 year'
      FROM organizations o
      WHERE o.created_at <= launch_at
      ON CONFLICT (org_id) WHERE source = 'grant' DO NOTHING;
  END IF;
END $$;

-- ── 2026-11: administração privada, faturamento da plataforma e NFS-e ──
-- This is intentionally separate from merchant memberships: a company admin
-- must never become a platform operator just by being an admin in an org.
CREATE TABLE IF NOT EXISTS platform_admins (
  user_id       text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role          text NOT NULL CHECK (role IN ('owner','operator','viewer')),
  granted_by    text REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);
CREATE INDEX IF NOT EXISTS platform_admins_active ON platform_admins(role) WHERE revoked_at IS NULL;

-- One-use bootstrap state: the initial configured address may claim ownership
-- once, but cannot become an owner again merely because all grants were later
-- revoked.
CREATE TABLE IF NOT EXISTS platform_admin_bootstraps (
  id              text PRIMARY KEY CHECK (id = 'initial'),
  claimed_user_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  claimed_at      timestamptz NOT NULL DEFAULT now()
);

-- The token is shown once in the private panel. The invite also requires a
-- GitHub-authenticated account whose verified e-mail matches exactly.
CREATE TABLE IF NOT EXISTS platform_admin_invites (
  id            text PRIMARY KEY,
  email         text NOT NULL,
  role          text NOT NULL CHECK (role IN ('operator','viewer')),
  token_hash    text UNIQUE NOT NULL,
  created_by    text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at    timestamptz NOT NULL,
  accepted_by   text REFERENCES users(id) ON DELETE SET NULL,
  accepted_at   timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_admin_invites_active ON platform_admin_invites(email, created_at DESC)
  WHERE revoked_at IS NULL AND accepted_at IS NULL;

-- One deliberately small, operator-configured profile. Percentage fields are
-- basis points (199 = 1.99%). The reserve is a planning aid, never an
-- automatically calculated tax or a declaration.
CREATE TABLE IF NOT EXISTS platform_finance_settings (
  id                          text PRIMARY KEY CHECK (id = 'primary'),
  asaas_fee_bps               int NOT NULL DEFAULT 199 CHECK (asaas_fee_bps BETWEEN 0 AND 10000),
  tax_reserve_bps             int CHECK (tax_reserve_bps BETWEEN 0 AND 10000),
  fiscal_enabled              boolean NOT NULL DEFAULT false,
  tax_regime                  text NOT NULL DEFAULT 'simples_nacional' CHECK (tax_regime = 'simples_nacional'),
  legal_name                  text,
  legal_document              text,
  municipal_service_id        text,
  municipal_service_code      text,
  municipal_service_name      text,
  fiscal_description          text,
  updated_by                  text REFERENCES users(id) ON DELETE SET NULL,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now()
);

-- Only the minimum platform billing facts needed for reconciliation are kept:
-- no card data, payer address, CPF/CNPJ or raw Asaas payload is copied here.
CREATE TABLE IF NOT EXISTS platform_billing_payments (
  id                      text PRIMARY KEY,
  billing_subscription_id text REFERENCES billing_subscriptions(id) ON DELETE SET NULL,
  org_id                  text REFERENCES organizations(id) ON DELETE SET NULL,
  asaas_payment_id        text UNIQUE NOT NULL,
  provider_status         text NOT NULL CHECK (provider_status IN ('pending','confirmed','received','overdue','refused','refunded','chargeback')),
  gross_amount            bigint NOT NULL CHECK (gross_amount >= 0),
  fee_amount              bigint NOT NULL CHECK (fee_amount >= 0),
  net_amount              bigint NOT NULL CHECK (net_amount >= 0),
  fee_source              text NOT NULL CHECK (fee_source IN ('reported','configured')),
  due_date                date,
  paid_at                 timestamptz,
  last_provider_event_id  text,
  last_provider_event_at  timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_billing_payments_created ON platform_billing_payments(created_at DESC);
CREATE INDEX IF NOT EXISTS platform_billing_payments_subscription ON platform_billing_payments(billing_subscription_id);
ALTER TABLE platform_billing_payments ADD COLUMN IF NOT EXISTS last_provider_event_id text;
ALTER TABLE platform_billing_payments ADD COLUMN IF NOT EXISTS last_provider_event_at timestamptz;

-- Platform-billing chargebacks are internal review records only. No payer
-- payload or evidence submission is stored or created by this table.
CREATE TABLE IF NOT EXISTS platform_billing_disputes (
  id                      text PRIMARY KEY,
  billing_payment_id      text NOT NULL UNIQUE REFERENCES platform_billing_payments(id) ON DELETE CASCADE,
  provider                text NOT NULL CHECK (provider = 'asaas'),
  provider_dispute_id     text NOT NULL,
  kind                    text NOT NULL CHECK (kind = 'chargeback'),
  status                  text NOT NULL CHECK (status IN ('open','under_review','awaiting_reversal','lost','closed')),
  reason                  text,
  opened_by_event_id      text NOT NULL,
  last_provider_event_id  text,
  draft                   jsonb,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_billing_disputes_status
  ON platform_billing_disputes(status, created_at DESC);

-- A row begins as a review item. It is never marked authorized from a payment
-- alone: only an issuer response/webhook may do that.
CREATE TABLE IF NOT EXISTS platform_fiscal_invoices (
  id                        text PRIMARY KEY,
  billing_payment_id        text UNIQUE REFERENCES platform_billing_payments(id) ON DELETE SET NULL,
  provider                  text NOT NULL CHECK (provider IN ('asaas')),
  document_type             text NOT NULL CHECK (document_type IN ('nfse')),
  status                    text NOT NULL CHECK (status IN ('draft','review','issuing','submitted','authorized','error','refund_review','cancellation_pending','canceled','cancellation_denied','voided')),
  amount                    bigint NOT NULL CHECK (amount >= 0),
  description               text NOT NULL,
  provider_invoice_id       text UNIQUE,
  provider_number           text,
  document_url              text,
  last_error                text,
  requested_by              text REFERENCES users(id) ON DELETE SET NULL,
  requested_at              timestamptz,
  submitted_at              timestamptz,
  authorized_at             timestamptz,
  refund_review_required    boolean NOT NULL DEFAULT false,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_fiscal_invoices_status ON platform_fiscal_invoices(status, created_at DESC);
ALTER TABLE platform_fiscal_invoices ADD COLUMN IF NOT EXISTS refund_review_required boolean NOT NULL DEFAULT false;
ALTER TABLE platform_fiscal_invoices DROP CONSTRAINT IF EXISTS platform_fiscal_invoices_status_check;
ALTER TABLE platform_fiscal_invoices ADD CONSTRAINT platform_fiscal_invoices_status_check
  CHECK (status IN ('draft','review','issuing','submitted','authorized','error','refund_review','cancellation_pending','canceled','cancellation_denied','voided'));

-- Human actions in the internal panel are independently auditable. Details
-- contain only safe configuration deltas and identifiers.
CREATE TABLE IF NOT EXISTS platform_audit_log (
  id              text PRIMARY KEY,
  action          text NOT NULL,
  actor_user_id   text REFERENCES users(id) ON DELETE SET NULL,
  target_type     text,
  target_id       text,
  detail          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_audit_log_created ON platform_audit_log(created_at DESC);

-- ── 2026-11: Carteira SuyPay (BaaS) ──
--
-- Carteira is deliberately not a merchant `provider_account` or a generic
-- `subaccount`. A BaaS account has its own entitlement, KYC, webhook inbox,
-- movement ledger and payout safeguards. In particular, its API key never
-- becomes visible through a connected-account endpoint.

-- The R$ 13 monthly Carteira subscription is independent from platform plans
-- and from a merchant's gateway connections. A single entitlement covers the
-- company's sandbox and production wallet records; the BaaS environment still
-- has to match the dashboard mode before an account is provisioned.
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
-- Checkout paid but first payment not yet confirmed is also an in-flight
-- authorization. It must remain singular so a dashboard return cannot start a
-- second recurring card subscription.
CREATE UNIQUE INDEX IF NOT EXISTS wallet_subscriptions_one_pending
  ON wallet_subscriptions(org_id) WHERE status IN ('creating','checkout_created','scheduled');

-- Billing webhooks deliberately retain no payer, card or raw payment payload.
-- A delivery is idempotent by the provider event id and the state is projected
-- from its minimal identifiers in the same transaction.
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
  credentials           text, -- AES-256-GCM, bound to this wallet; never returned by API
  display_name          text NOT NULL,
  person_type           text NOT NULL CHECK (person_type IN ('individual','company')),
  document_hint         text NOT NULL,
  details               jsonb NOT NULL DEFAULT '{}'::jsonb, -- only masked/safe account facts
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

-- The raw KYC request is encrypted and immutable. Provider status changes are
-- recorded as separate events below instead of mutating a historical snapshot.
CREATE TABLE IF NOT EXISTS wallet_kyc_snapshots (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  org_id              text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  version             int NOT NULL,
  payload             text NOT NULL, -- AES-256-GCM, bound to this snapshot
  submitted_by        text REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (wallet_id, version)
);
CREATE TABLE IF NOT EXISTS wallet_kyc_events (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  status              text NOT NULL,
  source              text NOT NULL CHECK (source IN ('customer','provider','system')),
  detail              jsonb NOT NULL DEFAULT '{}'::jsonb, -- no document contents
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_kyc_events_wallet ON wallet_kyc_events(wallet_id, created_at DESC);

-- A routable wallet is a private account abstraction. It is intentionally not
-- stored in provider_accounts, so its credentials cannot leak through merchant
-- connection APIs or be mistaken for a customer-supplied gateway connection.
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

-- Immutable ledger. amount is signed: receipts are positive and money leaving
-- the wallet is negative. Corrections are new rows, never an UPDATE in place.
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

-- Holds are likewise append-only. Active held value is derived from blocks
-- minus releases; no prior hold row is rewritten when Asaas unblocks money.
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

-- Wallet destinations do not reuse payout_destinations. A BaaS balance needs
-- an independently auditable allow-list and a delay before a new key can move
-- real money.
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
  destination           jsonb NOT NULL, -- masked snapshot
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

-- A PIX_INFRACTION hold opens a wallet MED case. Its automatic defense is a
-- draft/evidence bundle until the contracted BaaS dispute submission flow is
-- explicitly available; nothing is represented as sent merely because it was
-- generated.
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

-- Separate BaaS ingress inbox. It stores a normalized, non-sensitive summary
-- only and expires after 90 days; immutable movements, holds and audits carry
-- the durable financial history.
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

-- Customer and operator actions are traceable without copying KYC documents,
-- API keys, webhook bodies, payer data or Pix keys in clear text.
CREATE TABLE IF NOT EXISTS wallet_audit_log (
  id                  text PRIMARY KEY,
  wallet_id           text NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  action              text NOT NULL,
  actor               text,
  detail              jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_audit_log_wallet ON wallet_audit_log(wallet_id, created_at DESC);

-- A payment received through a private wallet route cannot point its
-- provider_account_id at a row in provider_accounts. Keep the route explicit,
-- with a separate uniqueness rule for Asaas payment references.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS wallet_route_id text REFERENCES wallet_routing_accounts(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS wallet_id text REFERENCES wallets(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS payments_wallet_route ON payments(wallet_route_id) WHERE wallet_route_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payments_wallet ON payments(wallet_id) WHERE wallet_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payments_wallet_provider_ref
  ON payments(wallet_id, provider_payment_id) WHERE wallet_id IS NOT NULL AND provider_payment_id IS NOT NULL;
