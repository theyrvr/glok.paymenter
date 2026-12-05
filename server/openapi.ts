// Hand-written OpenAPI 3.1 for the public API — served at /api/openapi.json and linked from the docs.
const ref = (n: string) => ({ $ref: `#/components/schemas/${n}` })
const ok = (schema: object, description = 'OK') => ({ description, content: { 'application/json': { schema } } })
const json = (schema: object) => ({ required: true, content: { 'application/json': { schema } } })
const idParam = [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }]

export const openapi = {
  openapi: '3.1.0',
  info: { title: 'Sarah API', version: '2026-10-01', description: 'Payment Orchestration Platform: one API for Mercado Pago, Asaas, Efí, Stripe, Pagar.me, Appmax, Woovi, Inter, PagBank and AbacatePay. Keys are "full" or "charges" (create and read payments by id only, for sales bots and third-party code).' },
  servers: [{ url: '/api/v1' }],
  security: [{ bearer: [] }],
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'suy_test_... or suy_live_...' } },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'object', properties: { type: { type: 'string' }, message: { type: 'string', description: 'Portuguese, says what to do' }, code: { type: 'string', description: 'Normalized reason, e.g. card_declined, missing_document, invalid_credentials' }, param: { type: 'string' } } } } },
      Customer: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, email: { type: 'string' }, document: { type: 'string', description: 'CPF/CNPJ' }, phone: { type: 'string' }, address: { type: 'object' }, ip: { type: 'string', description: 'Buyer IP; defaults to the IP that called the API' } } },
      NextAction: { type: 'object', properties: { type: { enum: ['pix_qr', 'boleto', 'redirect', 'none'] }, qr_code: { type: 'string' }, qr_code_base64: { type: 'string' }, qr_code_url: { type: 'string', description: 'Public image of the open Pix QR code (Discord embeds, e-mail)' }, due_date: { type: 'string', format: 'date', description: 'CobV due date; distinct from immediate Pix expiry' }, expires_at: { type: 'string', format: 'date-time' }, digitable_line: { type: 'string' }, url: { type: 'string' } } },
      Payment: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'pay_3kXy...' }, object: { const: 'payment' }, mode: { enum: ['test', 'live'] },
          method: { enum: ['pix', 'card', 'boleto'], nullable: true }, status: { enum: ['requires_method', 'pending', 'processing', 'succeeded', 'failed', 'canceled', 'refunded', 'partially_refunded'] },
          amount: { type: 'integer', description: 'cents' }, amount_refunded: { type: 'integer' }, currency: { const: 'BRL' }, fee: { type: 'integer' }, net: { type: 'integer' },
          provider: { type: 'string' }, provider_payment_id: { type: 'string' }, next_action: ref('NextAction'), metadata: { type: 'object' },
          wallet_baas: { type: 'object', description: 'Present only for payments processed through the Carteira BaaS account.', properties: { provider: { const: 'asaas' }, seal_url: { type: ['string', 'null'], format: 'uri' } } },
          pix_due_date: { type: ['string', 'null'], format: 'date', description: 'Due date of a Pix CobV charge; null for immediate Pix' },
          failure_reason: { type: 'string' }, failure_code: { type: 'string' }, end_to_end_id: { type: 'string' }, subscription_id: { type: 'string' },
          payment_methods: { type: ['array', 'null'], items: { enum: ['pix', 'card', 'boleto'] }, description: 'Payment link: the only methods offered; null = every method an account takes' },
          last_error: { type: ['object', 'null'], description: 'Payment link: the last refused attempt (the link reopened). message is what the buyer sees', properties: { method: { type: 'string' }, code: { type: 'string' }, message: { type: 'string' }, at: { type: 'string', format: 'date-time' } } },
          splits: { type: 'array', items: { type: 'object', properties: { subaccount_id: { type: 'string' }, amount: { type: 'integer', description: 'cents' } } }, description: 'Parts sent to subaccounts; the main account keeps the rest and pays the fees' },
          application_fee: { type: 'object', nullable: true, description: 'Fee of the OAuth app that created the payment, split to the developer', properties: { app: { type: 'string' }, app_name: { type: 'string' }, amount: { type: 'integer', description: 'cents' }, status: { type: 'string', enum: ['pending', 'collected', 'refunded', 'canceled', 'skipped'] }, provider: { type: 'string', nullable: true }, via: { type: 'string', nullable: true, enum: ['split', 'pix'], description: 'split: divided in the sale · pix: sent by Pix from the company account after the sale is paid' }, payout: { type: 'string', nullable: true, description: 'The company payout that carried the fee (via pix)' }, skipped_reason: { type: 'string', nullable: true } } },
          payment_url: { type: 'string', description: 'Customer page at checkout.<domain>/<id>. When method is omitted, the customer selects an available method there. Stripe collects card and eligible wallet details in its hosted Checkout.' }, created_at: { type: 'string', format: 'date-time' },
        },
      },
      Subaccount: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'sub_7Qp...' }, object: { const: 'subaccount' }, mode: { enum: ['test', 'live'] },
          status: { enum: ['pending', 'active', 'refused', 'blocked', 'inactive'] }, status_detail: { type: 'string' },
          provider: { type: 'string' }, provider_account_id: { type: 'string' }, provider_subaccount_id: { type: 'string', description: 'Pagar.me recipient id, Asaas account id, Woovi Pix key' },
          type: { enum: ['individual', 'company'] }, name: { type: 'string' }, document: { type: 'string' }, email: { type: 'string' },
          details: { type: 'object', description: 'Masked bank account, login e-mail, wallet id' }, metadata: { type: 'object' }, created_at: { type: 'string', format: 'date-time' },
        },
      },
      Card: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'card_4Fh...' }, object: { const: 'card' }, mode: { enum: ['test', 'live'] }, brand: { type: 'string' }, last4: { type: 'string' },
          exp_month: { type: 'integer' }, exp_year: { type: 'integer' }, holder_name: { type: 'string' }, fingerprint: { type: 'string' }, customer: { type: 'string' },
          cvc_available_until: { type: 'string', format: 'date-time', nullable: true, description: 'Accounts that need the CVC on the first charge can take this card until then' },
          metadata: { type: 'object' }, created_at: { type: 'string', format: 'date-time' },
        },
      },
      Refund: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 're_9Lm...' }, object: { const: 'refund' }, payment_id: { type: 'string' }, amount: { type: 'integer', description: 'cents' },
          status: { enum: ['pending', 'succeeded', 'failed'] }, reason: { type: 'string' },
          source: { enum: ['suypay', 'provider'], description: 'suypay: asked through Sarah · provider: made in the account dashboard, picked up by webhook or sync' },
          provider_refund_id: { type: 'string' }, created_at: { type: 'string', format: 'date-time' }, updated_at: { type: 'string', format: 'date-time' },
        },
      },
      CreatePayment: {
        type: 'object', required: ['amount', 'customer'],
        properties: {
          method: { enum: ['pix', 'card', 'boleto'], description: 'Omit to let the customer choose on payment_url.' }, amount: { type: 'integer', minimum: 1 }, currency: { const: 'BRL' }, description: { type: 'string' },
          customer: ref('Customer'), card: { type: 'object', description: 'One of token or id', properties: {
            token: { type: 'string', description: "Token from the account's own card form: only that account can charge it" },
            id: { type: 'string', description: 'A card saved in Sarah (card_...): any account that takes saved cards can charge it, with failover. Needs a full key.' },
            installments: { type: 'integer' }, brand: { type: 'string' },
          } },
          device: { type: 'object', description: "The buyer's device, for the accounts' anti-fraud (card)", properties: { user_agent: { type: 'string' }, session_id: { type: 'string' }, fingerprints: { type: 'object', description: 'Device ids by account, e.g. { "mercadopago": "<MP_DEVICE_SESSION_ID>" }', additionalProperties: { type: 'string' } } }, additionalProperties: false },
          tracking: { type: 'object', description: 'Where the sale came from. Sent to integrations (Utmify, Meta, TikTok) and to accounts that keep it', properties: Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck', 'fbclid', 'gclid', 'ttclid', 'fbp', 'fbc', 'ttp'].map((k) => [k, { type: 'string', maxLength: 500 }])), additionalProperties: false },
          payment_methods: { type: 'array', items: { enum: ['pix', 'card', 'boleto'] }, description: 'Payment link only (no method): offer just these methods on the page, e.g. ["card"]' },
          expires_in_minutes: { type: 'integer' }, pix_due_date: { type: 'string', format: 'date', description: 'Create a Pix CobV with an ISO date (YYYY-MM-DD); accepts today or future dates, is separate from expires_in_minutes, and limits a payment link to Pix. Supported providers are Asaas, Efí, Inter, Woovi and sandbox. Asaas documents 12 months after due date; Efí, Inter and Woovi are configured for zero additional days. Woovi also requires customer.document and a complete customer.address.' }, metadata: { type: 'object', additionalProperties: { type: 'string', maxLength: 500 }, maxProperties: 50, description: 'Up to 50 keys (40 chars) with string values (500 chars); copied to the account when it keeps metadata' }, provider_account_id: { type: 'string' },
          splits: { type: 'array', maxItems: 20, items: { type: 'object', required: ['subaccount_id'], properties: { subaccount_id: { type: 'string' }, amount: { type: 'integer', description: 'cents of the gross amount' }, percentage: { type: 'number', description: 'of the gross amount, instead of amount' } } }, description: 'Send part of the payment to subaccounts of one connected account. Not allowed for restricted keys.' },
          application_fee_amount: { type: 'integer', minimum: 0, description: 'OAuth apps only: your fee on this sale in cents, at most what the company accepted (default: all of it)' },
        },
      },
      Subscription: {
        type: 'object', description: 'Pix Automático or card subscription',
        properties: {
          id: { type: 'string', example: 'sub_8Hq...' }, object: { const: 'subscription' }, status: { enum: ['pending', 'active', 'past_due', 'canceled', 'refused', 'expired'] },
          method: { enum: ['pix_automatic', 'card'] }, card: { type: ['string', 'null'] }, failed_attempts: { type: 'integer' },
          amount: { type: ['integer', 'null'] }, first_amount: { type: 'integer' }, frequency: { enum: ['weekly', 'monthly', 'quarterly', 'semiannually', 'annually'] },
          start_date: { type: 'string', format: 'date' }, next_charge_date: { type: 'string', format: 'date' }, provider: { type: 'string' },
          approval: { type: ['object', 'null'], properties: { qr_code: { type: 'string' }, qr_code_base64: { type: 'string' }, url: { type: 'string' } } },
        },
      },
      CreateSubscription: {
        type: 'object', required: ['customer', 'frequency'],
        properties: {
          method: { enum: ['pix_automatic', 'card'], default: 'pix_automatic' }, card_id: { type: 'string', description: 'Required for method card' },
          customer: ref('Customer'), frequency: { enum: ['weekly', 'monthly', 'quarterly', 'semiannually', 'annually'] }, amount: { type: 'integer' }, first_amount: { type: 'integer' },
          description: { type: 'string' }, start_date: { type: 'string', format: 'date' }, end_date: { type: 'string', format: 'date' }, retry: { type: 'boolean' },
          metadata: { type: 'object' }, provider_account_id: { type: 'string' },
        },
      },
      Dispute: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'dp_2Kd...' }, object: { const: 'dispute' }, kind: { enum: ['med', 'chargeback'] }, status: { enum: ['open', 'under_review', 'won', 'lost', 'canceled'] },
          amount: { type: 'integer' }, reason: { type: 'string' }, due_at: { type: 'string', format: 'date-time' }, payment_id: { type: 'string' }, provider: { type: 'string' },
        },
      },
      Payout: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'po_7Rt...' }, object: { const: 'payout' }, status: { enum: ['pending', 'processing', 'paid', 'failed', 'canceled'] },
          amount: { type: 'integer', description: 'cents' }, fee: { type: ['integer', 'null'] }, provider: { type: 'string' }, provider_account_id: { type: 'string' },
          destination: { type: 'object', description: '{ type: "account" } or { type: "pix_key", key_type, key (masked), label }' },
          uncertain: { type: 'boolean', description: 'The account did not confirm: do not create another payout, Sarah keeps checking' },
          failure_code: { type: ['string', 'null'] }, failure_reason: { type: ['string', 'null'] }, paid_at: { type: ['string', 'null'], format: 'date-time' },
        },
      },
      Wallet: {
        type: 'object', description: 'A separately provisioned Carteira. It never contains its provider API key or KYC document payload.',
        properties: {
          id: { type: 'string', example: 'wal_7Qp...' }, object: { const: 'wallet' }, mode: { enum: ['test', 'live'] },
          status: { enum: ['draft', 'creating', 'provisioning_uncertain', 'pending_kyc', 'under_review', 'approved', 'refused', 'blocked', 'closed'] },
          kyc_status: { enum: ['not_started', 'pending', 'under_review', 'approved', 'refused', 'expired'] },
          provider: { const: 'asaas' }, display_name: { type: 'string' }, person_type: { enum: ['individual', 'company'] }, document_hint: { type: 'string', description: 'Masked CPF/CNPJ' },
          details: { type: 'object', description: 'Only safe account hints, never an API key or full KYC data' },
          balance: { type: 'object', properties: { available: { type: ['integer', 'null'], description: 'cents' }, held: { type: 'integer', description: 'cents held by recorded protection events' }, blocked: { type: ['integer', 'null'], description: 'cents reported by the institution' }, checked_at: { type: ['string', 'null'], format: 'date-time' } } },
          blocked_at: { type: ['string', 'null'], format: 'date-time' }, blocked_reason: { type: ['string', 'null'] }, created_at: { type: 'string', format: 'date-time' }, updated_at: { type: 'string', format: 'date-time' },
        },
      },
      WalletPayout: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'wpo_7Rt...' }, object: { const: 'wallet_payout' }, status: { enum: ['pending', 'processing', 'paid', 'failed', 'canceled'] },
          amount: { type: 'integer', description: 'cents' }, fee: { type: ['integer', 'null'], description: 'cents' }, destination: { type: 'object', description: 'Masked saved Pix destination' }, destination_id: { type: ['string', 'null'] },
          description: { type: ['string', 'null'] }, uncertain: { type: 'boolean', description: 'The transfer creation was not confirmed. Do not create another payout.' },
          failure_code: { type: ['string', 'null'] }, failure_reason: { type: ['string', 'null'] }, end_to_end_id: { type: ['string', 'null'] }, receipt_url: { type: ['string', 'null'], format: 'uri' }, paid_at: { type: ['string', 'null'], format: 'date-time' }, created_at: { type: 'string', format: 'date-time' }, updated_at: { type: 'string', format: 'date-time' },
        },
      },
      Event: { type: 'object', properties: { id: { type: 'string' }, object: { const: 'event' }, type: { type: 'string' }, created: { type: 'integer' }, data: { type: 'object', properties: { object: {} } } } },
    },
  },
  paths: {
    '/payments': {
      post: { summary: 'Create a payment', parameters: [{ name: 'Idempotency-Key', in: 'header', schema: { type: 'string' } }], requestBody: json(ref('CreatePayment')), responses: { 201: ok(ref('Payment'), 'Created') } },
      get: { summary: 'List payments', parameters: ['status', 'method', 'provider', 'q', 'limit', 'page', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Payment') }, has_more: { type: 'boolean' } } }) } },
    },
    '/payments/{id}': { get: { summary: 'Retrieve a payment (with attempts, refunds and events)', parameters: idParam, responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/refund': { post: { summary: 'Refund (full or partial). Send Idempotency-Key to retry safely.', parameters: idParam, requestBody: json({ type: 'object', properties: { amount: { type: 'integer' }, reason: { type: 'string' } } }), responses: { 201: ok({ type: 'object', properties: { refund: ref('Refund'), payment: ref('Payment') } }) } } },
    '/payments/{id}/cancel': { post: { summary: 'Cancel a payment nobody paid yet (the Pix QR or boleto stops working)', parameters: idParam, responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/sync': { post: { summary: 'Re-fetch status from the provider', parameters: idParam, responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/simulate': { post: { summary: 'Test mode: mark a payment as paid (Sarah Sandbox, or the Asaas, Inter or AbacatePay sandbox)', parameters: idParam, responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/fulfillment': { post: { summary: 'Record the delivery (tracking, delivered_at, access log, invoice): the strongest proof in a MED or chargeback. Sent fields replace the stored ones; access_log entries are appended', parameters: idParam, requestBody: json({ type: 'object', required: ['type'], properties: { type: { enum: ['physical', 'digital', 'service'] }, carrier: { type: 'string' }, tracking_code: { type: 'string' }, tracking_url: { type: 'string', format: 'uri' }, delivered_at: { type: 'string', format: 'date-time' }, delivered_to: { type: 'string' }, access_granted_at: { type: 'string', format: 'date-time' }, access_log: { type: 'array', maxItems: 30, items: { type: 'object', required: ['at', 'what'], properties: { at: { type: 'string', format: 'date-time' }, what: { type: 'string' }, ip: { type: 'string' } } } }, invoice_number: { type: 'string' }, invoice_url: { type: 'string', format: 'uri' }, customer_contact: { type: 'string' }, notes: { type: 'string' }, urls: { type: 'array', maxItems: 10, items: { type: 'string', format: 'uri' } } } }), responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/simulate-dispute': { post: { summary: 'Test mode: open a MED/chargeback on a paid sandbox payment', parameters: idParam, responses: { 201: ok(ref('Dispute')) } } },
    '/cards/config': {
      get: { summary: 'Vault, publishable key and allowed sites for the card fields on your page (this mode)', responses: { 200: ok({ type: 'object', properties: { vault: { type: 'object', nullable: true, properties: { provider: { const: 'suypay' }, url: { type: 'string' }, script: { type: 'string' }, publishable_key: { type: 'string' }, allowed_origins: { type: 'array', items: { type: 'string' } } } } } }) } },
      patch: { summary: 'Only these sites may show your card fields (empty list: any site). The Sarah payment page is always kept', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['allowed_origins'], properties: { allowed_origins: { type: 'array', maxItems: 19, items: { type: 'string', example: 'https://loja.com.br' } } } } } } }, responses: { 200: ok({ type: 'object' }) } },
    },
    '/cards': {
      get: { summary: 'List saved cards', parameters: ['customer_id', 'limit', 'page', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Card') } } }) } },
      post: { summary: 'Save a card from a vault token (within 24 h of it being typed)', requestBody: json({ type: 'object', required: ['vault_token', 'holder_name'], properties: { vault_token: { type: 'string', format: 'uuid' }, holder_name: { type: 'string' }, customer: ref('Customer'), customer_id: { type: 'string' }, metadata: { type: 'object' } } }), responses: { 201: ok(ref('Card'), 'Created') } },
    },
    '/cards/{id}': {
      get: { summary: 'Retrieve a saved card', parameters: idParam, responses: { 200: ok(ref('Card')) } },
      delete: { summary: 'Delete a saved card (also from the vault)', parameters: idParam, responses: { 200: ok(ref('Card')) } },
    },
    '/integration-kinds': { get: { summary: 'Integrations available (Utmify, Meta, TikTok) and the credentials each needs', responses: { 200: ok({ type: 'object' }) } } },
    '/integrations': {
      get: { summary: 'List integrations (secrets masked)', responses: { 200: ok({ type: 'object' }) } },
      post: { summary: 'Connect an integration', requestBody: json({ type: 'object', required: ['kind', 'credentials'], properties: { kind: { enum: ['utmify', 'meta'] }, name: { type: 'string' }, credentials: { type: 'object' }, modes: { type: 'array', items: { enum: ['test', 'live'] } }, enabled: { type: 'boolean' } } }), responses: { 201: ok({ type: 'object' }, 'Created') } },
    },
    '/integrations/{id}': {
      patch: { summary: 'Change an integration (a blank secret keeps the stored one)', parameters: idParam, responses: { 200: ok({ type: 'object' }) } },
      delete: { summary: 'Remove an integration', parameters: idParam, responses: { 200: ok({ type: 'object' }) } },
    },
    '/integrations/{id}/deliveries': { get: { summary: 'Last 50 sends, with the tool answer', parameters: idParam, responses: { 200: ok({ type: 'object' }) } } },
    '/integrations/{id}/test': { post: { summary: 'Send the latest approved sale as a test', parameters: idParam, responses: { 200: ok({ type: 'object' }) } } },
    '/subscriptions': {
      get: { summary: 'List subscriptions (Pix Automático and card)', parameters: ['status', 'limit', 'page', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Subscription') } } }) } },
      post: { summary: 'Create a subscription: Pix Automático (returns the approval QR code) or card (charges the first cycle now)', requestBody: json(ref('CreateSubscription')), responses: { 201: ok(ref('Subscription'), 'Created') } },
    },
    '/subscriptions/{id}': { get: { summary: 'Retrieve a Pix Automático with its cycles', parameters: idParam, responses: { 200: ok(ref('Subscription')) } } },
    '/subscriptions/{id}/charge': { post: { summary: 'Charge one cycle now (variable amount)', parameters: idParam, requestBody: json({ type: 'object', properties: { amount: { type: 'integer' }, due_date: { type: 'string', format: 'date' } } }), responses: { 201: ok(ref('Payment')) } } },
    '/subscriptions/{id}/cancel': { post: { summary: 'Cancel a Pix Automático', parameters: idParam, responses: { 200: ok(ref('Subscription')) } } },
    '/subscriptions/{id}/simulate': { post: { summary: 'Test mode: approve a sandbox Pix Automático', parameters: idParam, responses: { 200: ok(ref('Subscription')) } } },
    '/disputes': { get: { summary: 'List MED and chargebacks', parameters: ['status', 'payment_id', 'limit', 'page'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Dispute') } } }) } } },
    '/disputes/{id}': { get: { summary: 'Retrieve a dispute', parameters: idParam, responses: { 200: ok(ref('Dispute')) } } },
    '/disputes/{id}/proofs': { get: { summary: 'What the sale proves and what is missing (checklist), the ground of the dispute, the Banco Central rule that answers it and the dossier URL sent as proof', parameters: idParam, responses: { 200: ok({ type: 'object' }) } } },
    '/disputes/{id}/evidence': { post: { summary: 'Send your defense (Stripe, Woovi)', parameters: idParam, requestBody: json({ type: 'object', required: ['text'], properties: { text: { type: 'string' }, urls: { type: 'array', items: { type: 'string' } } } }), responses: { 200: ok(ref('Dispute')) } } },
    '/balances': { get: { summary: 'Balance of each active account in the key mode, and which ones pay out by API', responses: { 200: ok({ type: 'object' }) } } },
    '/wallet': { get: { summary: 'Read the separate Carteira state. This does not create a wallet, submit KYC, or expose provider credentials.', responses: { 200: ok({ type: 'object', properties: { wallet: { anyOf: [ref('Wallet'), { type: 'null' }] }, readiness: { type: 'object', description: 'Safe readiness flags only' }, subscription: { type: ['object', 'null'], description: 'Carteira entitlement, when active' } } }) } } },
    '/wallet/balance': { get: { summary: 'Read the Carteira balance. refresh=true asks the institution again; it does not move money.', parameters: [{ name: 'refresh', in: 'query', schema: { type: 'boolean' } }], responses: { 200: ok({ type: 'object', properties: { available: { type: ['integer', 'null'] }, held: { type: 'integer' }, blocked: { type: ['integer', 'null'] }, checked_at: { type: ['string', 'null'], format: 'date-time' } } }) } } },
    '/wallet/payouts': {
      get: { summary: 'List Carteira payouts', parameters: [{ name: 'status', in: 'query', schema: { enum: ['pending', 'processing', 'paid', 'failed', 'canceled'] } }], responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('WalletPayout') } } }) } },
      post: {
        summary: 'Send a Pix from an approved, operational Carteira to a saved destination. Requires Idempotency-Key; API-key calls additionally require Carteira API payouts enabled by the owner.',
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 8, maxLength: 120 } }],
        requestBody: json({ type: 'object', required: ['amount', 'destination'], properties: { amount: { type: 'integer', minimum: 1, description: 'cents' }, destination: { type: 'object', required: ['destination_id'], properties: { destination_id: { type: 'string' } } }, description: { type: 'string', maxLength: 140 } }, additionalProperties: false }),
        responses: { 201: ok(ref('WalletPayout'), 'Created'), 403: ok(ref('Error'), 'wallet_payouts_api_disabled'), 409: ok(ref('Error'), 'Wallet is not approved, entitled, or operational') },
      },
    },
    '/wallet/payouts/{id}/sync': { post: { summary: 'Ask the institution for a Carteira payout state. A payout without a confirmed provider id remains uncertain and is never retried.', parameters: idParam, responses: { 200: ok(ref('WalletPayout')) } } },
    '/wallet/payout-destinations': { get: { summary: 'List saved, masked Pix destinations of the Carteira. Creation and removal are dashboard-only owner actions.', responses: { 200: ok({ type: 'object' }) } } },
    '/wallet/payout-settings': { get: { summary: 'Read Carteira API payout and daily-limit settings. Changing them is dashboard-only for the owner.', responses: { 200: ok({ type: 'object', properties: { api_enabled: { type: 'boolean' }, daily_limit: { type: 'integer', description: 'cents' } } }) } } },
    '/wallet/movements': { get: { summary: 'Immutable Carteira receipts, refunds, payouts, fees, and adjustments', responses: { 200: ok({ type: 'object' }) } } },
    '/wallet/holds': { get: { summary: 'Carteira balance holds and releases', responses: { 200: ok({ type: 'object' }) } } },
    '/wallet/disputes': { get: { summary: 'Carteira MED cases. Saving a draft is dashboard-only and never submits a defense automatically.', responses: { 200: ok({ type: 'object' }) } } },
    '/payouts': {
      get: { summary: 'List payouts', parameters: ['status', 'provider_account_id', 'limit', 'page', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Payout') } } }) } },
      post: {
        summary: 'Pay out to the account registered in the provider or to a saved Pix key. Requires Idempotency-Key and, by API, payouts turned on by the owner.',
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } }],
        requestBody: json({ type: 'object', required: ['provider_account_id', 'amount', 'destination'], properties: {
          provider_account_id: { type: 'string' }, amount: { type: 'integer', minimum: 1 }, description: { type: 'string', maxLength: 140 }, metadata: { type: 'object' },
          destination: { oneOf: [{ type: 'object', properties: { type: { const: 'account' } } }, { type: 'object', properties: { type: { const: 'pix_key' }, destination_id: { type: 'string' } } }] },
        } }),
        responses: { 201: ok(ref('Payout'), 'Created'), 403: ok(ref('Error'), 'payouts_api_disabled or restricted_key'), 422: ok(ref('Error'), 'Daily limit or provider refusal') },
      },
    },
    '/payouts/{id}': { get: { summary: 'Retrieve a payout', parameters: idParam, responses: { 200: ok(ref('Payout')) } } },
    '/payouts/{id}/sync': { post: { summary: 'Ask the account for the payout state now', parameters: idParam, responses: { 200: ok(ref('Payout')) } } },
    '/payout-destinations': { get: { summary: 'Saved Pix keys (masked). Created only by the owner in the dashboard.', responses: { 200: ok({ type: 'object' }) } } },
    '/subaccounts': {
      get: { summary: 'List subaccounts', parameters: ['status', 'provider_account_id', 'q', 'limit', 'page', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Subaccount') } } }) } },
      post: {
        summary: 'Create a subaccount (Pagar.me recipient, Asaas subconta, Woovi subconta). Required fields depend on the provider: see /providers capabilities.subaccounts.requires.',
        requestBody: json({ type: 'object', required: ['provider_account_id', 'name', 'document'], properties: {
          provider_account_id: { type: 'string' }, type: { enum: ['individual', 'company'] }, name: { type: 'string' }, document: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' },
          birthdate: { type: 'string', format: 'date' }, mother_name: { type: 'string' }, occupation: { type: 'string' }, monthly_income: { type: 'integer', description: 'cents' },
          address: { type: 'object' }, bank_account: { type: 'object' }, pix_key: { type: 'object' }, company: { type: 'object' }, partner: { type: 'object' },
          transfer_interval: { enum: ['daily', 'weekly', 'monthly'] }, metadata: { type: 'object' },
        } }),
        responses: { 201: ok(ref('Subaccount'), 'Created'), 400: ok(ref('Error'), 'A field the provider requires is missing (error.param)') },
      },
    },
    '/subaccounts/{id}': { get: { summary: 'Retrieve a subaccount with totals and its recent split payments', parameters: idParam, responses: { 200: ok(ref('Subaccount')) } }, patch: { summary: 'Change name or metadata in Sarah', parameters: idParam, requestBody: json({ type: 'object' }), responses: { 200: ok(ref('Subaccount')) } } },
    '/subaccounts/{id}/sync': { post: { summary: 'Ask the provider for the subaccount status now', parameters: idParam, responses: { 200: ok(ref('Subaccount')) } } },
    '/subaccounts/{id}/onboarding-link': { post: { summary: 'Link where the owner proves identity and sends documents (Pagar.me KYC, Asaas)', parameters: idParam, responses: { 200: ok({ type: 'object', properties: { url: { type: 'string' }, expires_at: { type: 'string' } } }) } } },
    '/subaccounts/{id}/balance': { get: { summary: 'Balance of the subaccount', parameters: idParam, responses: { 200: ok({ type: 'object' }) } } },
    '/subaccounts/{id}/withdrawals': {
      get: { summary: 'Withdrawals of this subaccount', parameters: idParam, responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Payout') } } }) } },
      post: {
        summary: 'Withdraw to the subaccount own registered destination. Requires Idempotency-Key and, by API, payouts turned on.',
        parameters: [...idParam, { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } }],
        requestBody: json({ type: 'object', properties: { amount: { type: 'integer', description: 'cents; ignored where the provider withdraws the whole balance (Woovi)' }, description: { type: 'string' } } }),
        responses: { 201: ok(ref('Payout'), 'Created') },
      },
    },
    '/routing/minimums': { get: { summary: 'Smallest amount some account takes per method, and from which amount failover has a second account', responses: { 200: ok({ type: 'object' }) } } },
    '/routing/simulate': { post: { summary: 'Dry-run routing for a method/amount', requestBody: json({ type: 'object', required: ['method', 'amount'], properties: { method: { type: 'string' }, amount: { type: 'integer' }, metadata: { type: 'object' } } }), responses: { 200: ok({ type: 'object' }) } } },
    '/providers': { get: { summary: 'Supported providers and their credential fields', responses: { 200: ok({ type: 'object' }) } } },
    '/provider-accounts': { get: { summary: 'Connected gateway accounts', responses: { 200: ok({ type: 'object' }) } }, post: { summary: 'Connect a gateway account', requestBody: json({ type: 'object' }), responses: { 201: ok({ type: 'object' }) } } },
    '/provider-accounts/{id}/webhook/status': { get: { summary: 'Check the Pix webhook registered for an Inter account', parameters: idParam, responses: { 200: ok({ type: 'object', properties: { ok: { type: 'boolean' }, registered: { type: 'boolean' } } }) } } },
    '/provider-accounts/{id}/webhook/sync': { post: { summary: 'Register or update the Pix webhook for an Inter account', parameters: idParam, responses: { 200: ok({ type: 'object', properties: { ok: { type: 'boolean' } } }) } } },
    '/routing-rules': { get: { summary: 'List routing rules', responses: { 200: ok({ type: 'object' }) } }, post: { summary: 'Create a routing rule', requestBody: json({ type: 'object' }), responses: { 201: ok({ type: 'object' }) } } },
    '/events': { get: { summary: 'Unified event log', parameters: ['type', 'payment_id', 'limit', 'page', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Event') } } }) } } },
    '/webhook-endpoints': { get: { summary: 'List webhook endpoints', responses: { 200: ok({ type: 'object' }) } }, post: { summary: 'Create a webhook endpoint', requestBody: json({ type: 'object', properties: { url: { type: 'string' }, events: { type: 'array', items: { type: 'string' } } } }), responses: { 201: ok({ type: 'object' }) } } },
    '/analytics/overview': { get: { summary: 'Volume, fees and approval rate by provider', parameters: [{ name: 'days', in: 'query', schema: { type: 'integer' } }], responses: { 200: ok({ type: 'object' }) } } },
    '/reconciliation-runs': { get: { summary: 'List reconciliation runs', parameters: ['limit', 'page', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object' }) } }, post: { summary: 'Run reconciliation for a period', requestBody: json({ type: 'object', properties: { start: { type: 'string' }, end: { type: 'string' } } }), responses: { 201: ok({ type: 'object' }) } } },
  },
}
