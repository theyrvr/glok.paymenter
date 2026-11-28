-- Reviewable chargeback records for Sarah's own subscription billing.
-- This creates no dispute with Asaas and never stores raw webhook/payer data.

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
