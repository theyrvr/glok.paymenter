-- Private platform administration and operational finance.
-- This migration is safe to apply to the pre-existing billing release without
-- replaying schema.sql's historical provider-retirement cleanup.

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS platform_admins (
  user_id       text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role          text NOT NULL CHECK (role IN ('owner','operator','viewer')),
  granted_by    text REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);
CREATE INDEX IF NOT EXISTS platform_admins_active ON platform_admins(role) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS platform_admin_bootstraps (
  id              text PRIMARY KEY CHECK (id = 'initial'),
  claimed_user_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  claimed_at      timestamptz NOT NULL DEFAULT now()
);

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

CREATE TABLE IF NOT EXISTS platform_fiscal_invoices (
  id                      text PRIMARY KEY,
  billing_payment_id      text UNIQUE REFERENCES platform_billing_payments(id) ON DELETE SET NULL,
  provider                text NOT NULL CHECK (provider IN ('asaas')),
  document_type           text NOT NULL CHECK (document_type IN ('nfse')),
  status                  text NOT NULL CHECK (status IN ('draft','review','issuing','submitted','authorized','error','refund_review','cancellation_pending','canceled','cancellation_denied','voided')),
  amount                  bigint NOT NULL CHECK (amount >= 0),
  description             text NOT NULL,
  provider_invoice_id     text UNIQUE,
  provider_number         text,
  document_url            text,
  last_error              text,
  requested_by            text REFERENCES users(id) ON DELETE SET NULL,
  requested_at            timestamptz,
  submitted_at            timestamptz,
  authorized_at           timestamptz,
  refund_review_required  boolean NOT NULL DEFAULT false,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_fiscal_invoices_status ON platform_fiscal_invoices(status, created_at DESC);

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
